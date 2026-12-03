import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import {pastDocument} from '@fixtures/core/serviceList';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PowerPointImagesFlow} from '@renderer/app/PowerPointImagesFlow';
import {insertItems} from '@renderer/session/service/serviceOrderEdits';
import {useShow} from '@renderer/session/show/showStore';
import type {Notice} from '@renderer/ui/popups/notices';
import type {PowerPointOwnedImagesResult} from '@core/schema/songs/powerpointImport';

vi.mock('@renderer/session/service/serviceOrderEdits', () => ({
  insertItems: vi.fn(),
}));

const SELECTED = '00000000-0000-4000-8000-000000000801';
const first = createMediaId('00000000-0000-4000-8000-000000000811');
const second = createMediaId('00000000-0000-4000-8000-000000000812');
const slides = [
  {path: 'C:/temp/slide1.png', number: 1},
  {path: 'C:/temp/slide2.png', number: 2},
];

beforeEach(() => {
  vi.mocked(insertItems).mockReset();
  useShow.setState({
    serviceId: pastDocument.service.id,
    readOnly: false,
    openItemId: SELECTED,
    rows: [{kind: 'song', id: SELECTED, title: '은혜로다'}],
  });
});

function setUp(
  storeImages = async (): Promise<PowerPointOwnedImagesResult> => ({
    ok: true,
    value: [first, second],
  }),
) {
  const release = vi.fn(async () => true);
  const write = vi.fn();
  const api = mockLlpApi({
    powerpoint: {
      images: async () => ({
        ok: true,
        value: {fileName: '광고 슬라이드.pptx', slides},
      }),
      storeImages,
      release,
    },
    log: {write},
  });
  const report = vi.fn<(notice: Notice) => void>();
  const onDone = vi.fn();
  const {unmount} = render(
    <PowerPointImagesFlow
      api={api}
      onDone={() => {
        onDone();
        unmount();
      }}
      onProblem={report}
    />,
  );
  return {release, write, report, onDone};
}

function inserted(call = 0): {item: ServiceItem | undefined; after: unknown} {
  const [items, after] = vi.mocked(insertItems).mock.calls[call] ?? [];
  return {item: items?.[0], after};
}

it('puts one item of the pictures after the open one, named after the file, and frees the drawn files', async () => {
  vi.mocked(insertItems).mockResolvedValue({ok: true, value: true});
  const {release, report, onDone} = setUp();
  expect(
    await screen.findByText(
      '‘광고 슬라이드’ 항목을 ‘은혜로다’ 다음에 추가했습니다.',
    ),
  ).toBeDefined();
  expect(screen.getByText('이미지 2장')).toBeDefined();
  expect(report).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
  const {item, after} = inserted();
  expect(after).toBe(SELECTED);
  expect(item?.name).toBe('광고 슬라이드');
  expect(
    item !== undefined && 'slides' in item ? item.slides : [],
  ).toHaveLength(2);
  expect(release).toHaveBeenCalledTimes(2);
  if (item === undefined) throw new Error('Missing image item');
  const row = document.createElement('div');
  row.dataset['orderId'] = item.id;
  row.scrollIntoView = vi.fn();
  document.body.append(row);
  try {
    act(() =>
      useShow.setState(view => ({
        rows: [...view.rows, {kind: 'blank', id: item.id, title: item.name}],
      })),
    );
    expect(useShow.getState().openItemId).toBe(item.id);
    fireEvent.click(screen.getByRole('button', {name: '확인'}));
    await waitFor(() =>
      expect(row.scrollIntoView).toHaveBeenCalledWith({block: 'nearest'}),
    );
    expect(onDone).toHaveBeenCalledOnce();
  } finally {
    row.remove();
  }
});

it('puts the item at the end when the open one left the order meanwhile', async () => {
  vi.mocked(insertItems)
    .mockResolvedValueOnce({
      ok: false,
      error: {reason: 'not-found', message: 'The paste target is gone'},
    })
    .mockResolvedValueOnce({ok: true, value: true});
  setUp();
  expect(
    await screen.findByText(
      '‘광고 슬라이드’ 항목을 예배 순서 맨 끝에 추가했습니다.',
    ),
  ).toBeDefined();
  expect(inserted(0).after).toBe(SELECTED);
  expect(inserted(1).after).toBeNull();
});

it('keeps a background success notice and opens the added item', async () => {
  const pending = Promise.withResolvers<PowerPointOwnedImagesResult>();
  vi.mocked(insertItems).mockImplementation(async ([item]) => {
    if (item === undefined) throw new Error('Missing image item');
    useShow.setState({rows: [{kind: 'blank', id: item.id, title: item.name}]});
    return {ok: true, value: true};
  });
  const {report, onDone} = setUp(() => pending.promise);
  fireEvent.click(
    await screen.findByRole('button', {name: '백그라운드에서 계속'}),
  );
  await act(async () => pending.resolve({ok: true, value: [first, second]}));
  expect(report).toHaveBeenLastCalledWith(
    expect.objectContaining({
      key: 'powerpoint:images',
      persistent: true,
      title: '‘광고 슬라이드’ 항목을 ‘은혜로다’ 다음에 추가했습니다.',
      meta: ['PowerPoint 이미지 2장'],
    }),
  );
  expect(useShow.getState().openItemId).toBe(inserted().item?.id);
  expect(onDone).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('says where it stopped when the order refuses the item, and logs why', async () => {
  vi.mocked(insertItems).mockResolvedValue({
    ok: false,
    error: {
      reason: 'read-only',
      message: 'A newer app version wrote this file',
    },
  });
  const {write, release} = setUp();
  expect(
    await screen.findByText('PowerPoint 이미지를 가져오지 못했습니다.'),
  ).toBeDefined();
  expect(screen.getByText('예배 순서에 넣지 못했습니다.')).toBeDefined();
  expect(JSON.stringify(write.mock.calls)).toContain('read-only');
  expect(release).toHaveBeenCalledTimes(2);
});

it('asks for an open service it can change before it draws anything', async () => {
  useShow.setState({readOnly: true});
  const {report, onDone} = setUp();
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({title: '슬라이드 그림을 가져오지 못했습니다.'}),
  );
  expect(insertItems).not.toHaveBeenCalled();
});
