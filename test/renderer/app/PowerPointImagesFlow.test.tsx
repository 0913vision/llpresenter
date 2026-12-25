import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import type {
  PowerPointImageExportProgress,
  PowerPointImageExportResult,
} from '@core/schema/songs/powerpointImport';
import {pastDocument} from '@fixtures/core/serviceList';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PowerPointImagesFlow} from '@renderer/app/PowerPointImagesFlow';
import type {Notice} from '@renderer/ui/popups/notices';
import {useShow} from '@renderer/session/show/showStore';

const mediaId = createMediaId('00000000-0000-4000-8000-000000000011');
const slide = {path: 'C:/temp/slide.png', number: 1};
const fileName = 'deck.pptx';
const exported = {
  ok: true,
  value: {fileName, slides: [slide]},
} satisfies PowerPointImageExportResult;

beforeEach(() => {
  useShow.setState({
    serviceId: pastDocument.service.id,
    readOnly: false,
    openItemId: null,
  });
});

function setUp(
  powerpoint: NonNullable<Parameters<typeof mockLlpApi>[0]>['powerpoint'] = {},
) {
  let progress: (value: PowerPointImageExportProgress) => void = () =>
    undefined;
  let chosen: (value: {fileName: string}) => void = () => undefined;
  const stopProgress = vi.fn();
  const stopReading = vi.fn();
  const cancelImages = vi.fn(async () => true);
  const write = vi.fn();
  const api = mockLlpApi({
    powerpoint: {
      subscribeReading: listener => {
        chosen = listener;
        return stopReading;
      },
      subscribeImageProgress: listener => {
        progress = listener;
        return stopProgress;
      },
      cancelImages,
      ...powerpoint,
    },
    log: {write},
  });
  const report = vi.fn<(notice: Notice) => void>();
  const onDone = vi.fn();
  render(<PowerPointImagesFlow api={api} onDone={onDone} onProblem={report} />);
  return {
    cancelImages,
    report,
    onDone,
    stopProgress,
    stopReading,
    write,
    choose: () => chosen({fileName}),
    progress: (value: PowerPointImageExportProgress) =>
      act(() => progress(value)),
  };
}

function dialog() {
  return within(
    screen.getByRole('dialog', {name: 'PowerPoint 이미지로 가져오기'}),
  );
}

describe('PowerPoint image progress', () => {
  it('shows the chosen file and slide count without a notice or Esc cancellation', async () => {
    const pending = Promise.withResolvers<PowerPointImageExportResult>();
    const images = vi.fn(() => pending.promise);
    const {choose, progress, cancelImages, report} = setUp({images});
    await waitFor(() => expect(images).toHaveBeenCalledOnce());
    expect(screen.queryByRole('dialog')).toBeNull();
    act(choose);
    expect(dialog().getByText(fileName)).toBeDefined();
    expect(dialog().getByText('준비 중')).toBeDefined();
    expect(
      dialog().getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBeNull();
    progress({done: 0, total: 4, readingLyrics: true, loadingModel: true});
    expect(dialog().getByText('모델 불러오는 중')).toBeDefined();
    progress({done: 0, total: 4, readingLyrics: true});
    expect(dialog().getByText('가사 인식 중 (0 / 4)')).toBeDefined();
    progress({done: 2, total: 4});
    expect(dialog().getByText('2 / 4장')).toBeDefined();
    expect(
      dialog().getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBe('50');
    fireEvent.keyDown(screen.getByRole('dialog'), {key: 'Escape'});
    expect(cancelImages).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeDefined();
    await act(async () => pending.resolve({ok: true, value: null}));
  });

  it('moves progress and cancellation to one notice when sent to the background', async () => {
    const pending = Promise.withResolvers<PowerPointImageExportResult>();
    const images = vi.fn(() => pending.promise);
    const {
      choose,
      progress,
      report,
      cancelImages,
      onDone,
      stopReading,
      stopProgress,
    } = setUp({images});
    await waitFor(() => expect(images).toHaveBeenCalledOnce());
    act(choose);
    progress({done: 1, total: 4});
    fireEvent.click(
      dialog().getByRole('button', {name: '백그라운드에서 계속'}),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: 'powerpoint:images',
        title: 'PowerPoint 이미지를 가져오고 있습니다. (1 / 4)',
        persistent: true,
      }),
    );
    progress({done: 2, total: 4});
    const next = report.mock.lastCall?.[0];
    expect(next).toMatchObject({
      key: 'powerpoint:images',
      title: 'PowerPoint 이미지를 가져오고 있습니다. (2 / 4)',
    });
    const cancel = next?.actions?.find(action => action.label === '취소');
    if (cancel === undefined) throw new Error('Missing cancel action');
    act(cancel.onSelect);
    expect(cancelImages).toHaveBeenCalledOnce();
    await act(async () => pending.resolve({ok: true, value: null}));
    expect(report).toHaveBeenLastCalledWith(
      expect.objectContaining({
        key: 'powerpoint:images',
        title: 'PowerPoint 이미지 가져오기를 취소했습니다.',
      }),
    );
    expect(onDone).toHaveBeenCalledOnce();
    expect(stopReading).toHaveBeenCalledOnce();
    expect(stopProgress).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PowerPoint image cancellation', () => {
  it('releases exported files if cancellation races a successful export', async () => {
    const pending = Promise.withResolvers<PowerPointImageExportResult>();
    const images = vi.fn(() => pending.promise);
    const release = vi.fn(async () => true);
    const storeImages = vi.fn();
    const {choose, cancelImages, onDone, report} = setUp({
      images,
      release,
      storeImages,
    });
    await waitFor(() => expect(images).toHaveBeenCalledOnce());
    act(choose);
    fireEvent.click(dialog().getByRole('button', {name: '취소'}));
    expect(cancelImages).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(exported));
    expect(release).toHaveBeenCalledExactlyOnceWith({path: slide.path});
    expect(storeImages).not.toHaveBeenCalled();
    expect(
      dialog().getByText('PowerPoint 이미지 가져오기를 취소했습니다.'),
    ).toBeDefined();
    expect(report).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(dialog().getByRole('button', {name: '확인'}));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('releases temporary exports when cancellation races storage', async () => {
    const pending = Promise.withResolvers<{
      ok: true;
      value: Array<typeof mediaId>;
    }>();
    const storeImages = vi.fn(() => pending.promise);
    const release = vi.fn(async () => true);
    const {report} = setUp({
      images: async () => exported,
      storeImages,
      release,
    });
    await waitFor(() => expect(storeImages).toHaveBeenCalledOnce());
    fireEvent.click(dialog().getByRole('button', {name: '취소'}));
    await act(async () => pending.resolve({ok: true, value: [mediaId]}));
    expect(release).toHaveBeenCalledOnce();
    expect(
      dialog().getByText('PowerPoint 이미지 가져오기를 취소했습니다.'),
    ).toBeDefined();
    expect(report).not.toHaveBeenCalled();
  });
});

describe('PowerPoint image failures', () => {
  it('says the pictures could not be stored, and logs why', async () => {
    const {write, report} = setUp({
      images: async () => exported,
      storeImages: async () => ({ok: false, message: 'Copy failed'}),
      release: async () => true,
    });
    expect(
      await screen.findByText('PowerPoint 이미지를 가져오지 못했습니다.'),
    ).toBeDefined();
    expect(
      dialog().getByText('그림을 미디어에 저장하지 못했습니다.'),
    ).toBeDefined();
    expect(report).not.toHaveBeenCalled();
    expect(JSON.stringify(write.mock.calls)).toContain('Copy failed');
  });

  it('names the PowerPoint failure and what to do when the slides could not be drawn', async () => {
    const pending = Promise.withResolvers<PowerPointImageExportResult>();
    const images = vi.fn(() => pending.promise);
    const {choose, onDone} = setUp({images});
    await waitFor(() => expect(images).toHaveBeenCalledOnce());
    act(choose);
    await act(async () =>
      pending.resolve({
        ok: false,
        message: 'PowerPoint가 응답하지 않습니다.',
        failure: 'unresponsive',
      }),
    );
    expect(
      dialog().getByText('슬라이드 그림을 가져오지 못했습니다.'),
    ).toBeDefined();
    expect(
      dialog().getByText(
        'PowerPoint가 응답하지 않습니다. PowerPoint를 닫은 뒤 다시 가져오십시오.',
      ),
    ).toBeDefined();
    fireEvent.click(dialog().getByRole('button', {name: '확인'}));
    expect(onDone).toHaveBeenCalledOnce();
  });
});
