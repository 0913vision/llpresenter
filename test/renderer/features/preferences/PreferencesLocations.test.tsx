import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {LlpApi} from '@contracts/ipc/api';
import type {
  BackUpNowResult,
  ChooseLocationResult,
  LocationsView,
} from '@core/schema/app/libraryLocations';
import {
  parseSettingsDocument,
  type SettingsDocument,
} from '@core/schema/app/settingsDocuments';
import {themes as sampleThemes} from '@fixtures/core/themeOutput';
import {defaultPreferences} from '@core/schema/app/preferences';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {emptyLiveState} from '@core/schema/live/live';
import {useLive} from '@renderer/session/live';
import {shownText} from '@fixtures/core/liveSlide';
import {
  hoverForTooltip,
  pointAway,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {PreferencesHarness} from '@fixtures/renderer/features/preferences/PreferencesHarness';

const SONGS = 'C:\\data\\Songs';
const MEDIA = 'C:\\data\\Media';
const BACKUPS = 'C:\\data\\Backups';
const VIEW: LocationsView = {
  songs: {path: SONGS, pending: false},
  media: {path: MEDIA, pending: true},
  backup: {path: BACKUPS, pending: false},
  lastBackup: null,
  backingUp: false,
};

const onProblem = vi.fn();
const onDismiss = vi.fn();

function install(parts: {
  readonly view?: LocationsView;
  readonly choose?: LlpApi['locations']['choose'];
  readonly backUpNow?: LlpApi['locations']['backUpNow'];
  readonly zoom?: number;
}) {
  const document: SettingsDocument = {
    name: 'preferences',
    value: {format: defaultPreferences.format, schemaVersion: 1},
    revision: 1,
    access: 'editable',
  };
  const stopLocations = vi.fn();
  const stopZoom = vi.fn();
  let pushLocations: (view: LocationsView) => void = () => undefined;
  let pushZoom: (percent: number) => void = () => undefined;
  const changeZoom = vi.fn(() => Promise.resolve(100));
  const defaults = mockLlpApi();
  const extra = new Map<string, SettingsDocument>();
  for (const [name, value] of [
    ['themes', sampleThemes()],
    ['props', {format: 'llsettings.props', schemaVersion: 1, props: []}],
    [
      'macros',
      {
        format: 'llsettings.macros',
        schemaVersion: 1,
        macros: [],
        collections: [],
      },
    ],
    [
      'shortcuts',
      {format: 'llsettings.shortcuts', schemaVersion: 1, bindings: {}},
    ],
    [
      'bible',
      {
        format: 'llsettings.bible',
        schemaVersion: 1,
        translations: [],
        recents: [],
      },
    ],
  ] as const) {
    const parsed = parseSettingsDocument({
      name,
      value,
      revision: 1,
      access: 'editable',
    });
    if (!parsed.ok) throw new Error(`Invalid ${name} fixture`);
    extra.set(name, parsed.value);
  }
  window.llp = mockLlpApi({
    settings: {
      get: request => {
        if (request.name === 'preferences') return Promise.resolve(document);
        const found = extra.get(request.name);
        return found === undefined
          ? defaults.settings.get(request)
          : Promise.resolve(found);
      },
    },
    locations: {
      get: () => Promise.resolve(parts.view ?? VIEW),
      subscribe: listener => {
        pushLocations = listener;
        return stopLocations;
      },
      ...(parts.choose === undefined ? {} : {choose: parts.choose}),
      ...(parts.backUpNow === undefined ? {} : {backUpNow: parts.backUpNow}),
    },
    ui: {
      getZoom: () => Promise.resolve(parts.zoom ?? 100),
      onZoomChanged: listener => {
        pushZoom = listener;
        return stopZoom;
      },
      changeZoom,
    },
  });
  return {
    stopLocations,
    stopZoom,
    changeZoom,
    pushLocations: (view: LocationsView) => pushLocations(view),
    pushZoom: (percent: number) => pushZoom(percent),
  };
}

async function mount(page?: string) {
  const view = render(
    <PreferencesHarness onProblem={onProblem} onDismiss={onDismiss} />,
  );
  await screen.findByRole('checkbox', {name: 'Windows 시작할 때 실행'});
  if (page !== undefined) {
    await userEvent.click(screen.getByRole('option', {name: page}));
  }
  return view;
}

async function changeButtons(): Promise<HTMLElement[]> {
  return screen.findAllByRole('button', {name: '바꾸기'});
}

afterEach(() => {
  cleanup();
  useLive.setState({state: null});
  resetTooltips();
  onProblem.mockReset();
  onDismiss.mockReset();
  delete window.llp;
});

it('keeps the current page until its preloaded location data arrives', async () => {
  install({});
  let answer: (view: LocationsView) => void = () => undefined;
  if (window.llp === undefined) throw new Error('Missing API');
  vi.spyOn(window.llp.locations, 'get').mockImplementationOnce(
    () =>
      new Promise(resolve => {
        answer = resolve;
      }),
  );
  await mount();
  await userEvent.click(screen.getByRole('option', {name: '저장'}));
  expect(screen.getByRole('region', {name: '일반'})).toBeTruthy();
  await act(async () => {
    answer(VIEW);
  });
  expect(await screen.findByRole('region', {name: '저장'})).toBeTruthy();
  expect(screen.getByDisplayValue(BACKUPS)).toBeTruthy();
});

describe('일반 > 화면 확대', () => {
  it('shows the stored zoom, sets a chosen step, and follows other windows', async () => {
    const api = install({zoom: 120});
    await mount();
    const row = await screen.findByRole('button', {name: /화면 확대/});
    await waitFor(() => expect(row.textContent).toContain('120%'));

    await userEvent.click(row);
    await userEvent.click(
      await screen.findByRole('menuitemradio', {name: '140%'}),
    );
    expect(api.changeZoom).toHaveBeenCalledExactlyOnceWith({
      type: 'ui.zoomSet',
      percent: 140,
    });

    api.pushZoom(100);
    await waitFor(() => expect(row.textContent).toContain('100%'));
  });

  it('lists every step of the zoom', async () => {
    install({});
    await mount();
    await userEvent.click(
      await screen.findByRole('button', {name: /화면 확대/}),
    );

    const steps = (await screen.findAllByRole('menuitemradio')).map(
      item => item.textContent,
    );
    expect(steps).toEqual(
      Array.from({length: 11}, (_, index) => `${100 + index * 10}%`),
    );
  });

  it('stops following the zoom when the window closes', async () => {
    const api = install({});
    const view = await mount();

    view.unmount();

    expect(api.stopZoom).toHaveBeenCalledOnce();
  });
});

describe('저장 > 폴더 and 백업', () => {
  it('shows the full paths in read-only fields and tooltips', async () => {
    install({});
    await mount('저장');

    expect(await screen.findByDisplayValue(SONGS)).toHaveProperty(
      'readOnly',
      true,
    );
    expect(screen.getByDisplayValue(BACKUPS)).toBeDefined();
    expect(await changeButtons()).toHaveLength(3);
    expect(
      (
        await hoverForTooltip(
          screen.getByDisplayValue(MEDIA).parentElement ?? document.body,
        )
      )?.textContent,
    ).toBe(MEDIA);
  });

  it.each([
    [0, 'songsPath'],
    [1, 'mediaPath'],
    [2, 'backupPath'],
  ])('asks main to change folder %i with %s', async (index, field) => {
    const choose = vi.fn<LlpApi['locations']['choose']>(() =>
      Promise.resolve<ChooseLocationResult>({ok: true, value: undefined}),
    );
    install({choose});
    await mount('저장');
    const button = (await changeButtons())[index];
    if (button === undefined) throw new Error('Missing 바꾸기 button');

    await userEvent.click(button);

    expect(choose).toHaveBeenCalledExactlyOnceWith({field});
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('shows a warning for a refused folder and nothing for a canceled dialog', async () => {
    const choose = vi
      .fn<LlpApi['locations']['choose']>()
      .mockResolvedValueOnce({ok: false, error: {reason: 'canceled'}})
      .mockResolvedValueOnce({
        ok: false,
        error: {reason: 'not-writable', detail: 'EACCES'},
      });
    install({choose});
    await mount('저장');
    const [first] = await changeButtons();
    if (first === undefined) throw new Error('Missing 바꾸기 button');

    await userEvent.click(first);
    await userEvent.click(first);

    await waitFor(() => expect(onProblem).toHaveBeenCalledOnce());
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({title: '이 폴더에 파일을 저장할 수 없습니다.'}),
    );
  });

  it('shows the overlap reason on 바꾸기 and keeps the full path on the field', async () => {
    const choose = vi.fn<LlpApi['locations']['choose']>(() =>
      Promise.resolve<ChooseLocationResult>({
        ok: false,
        error: {reason: 'overlaps-backup'},
      }),
    );
    install({choose});
    await mount('저장');
    const buttons = await changeButtons();
    const backup = buttons[2];
    if (backup === undefined) throw new Error('Missing 바꾸기 button');

    await userEvent.click(backup);

    await waitFor(() => expect(onProblem).toHaveBeenCalledOnce());
    expect((await hoverForTooltip(backup))?.textContent).toBe(
      '폴더를 지정하지 못했습니다. 백업 폴더와 겹치지 않는 폴더를 선택하십시오.',
    );
    pointAway(backup);
    expect(
      (
        await hoverForTooltip(
          screen.getByDisplayValue(BACKUPS).parentElement ?? document.body,
        )
      )?.textContent,
    ).toBe(BACKUPS);
  });

  it('shows 없음 when there is no backup', async () => {
    install({});
    await mount('저장');

    expect(
      await within(screen.getByRole('group', {name: '백업'})).findByText(
        '없음',
      ),
    ).toBeDefined();
  });

  it('shows the time of the last backup', async () => {
    install({view: {...VIEW, lastBackup: Date.now()}});
    await mount('저장');

    expect(await screen.findByText(/^오늘 \d\d:\d\d$/)).toBeDefined();
  });

  it('runs one backup, is disabled while it runs, and follows the pushes', async () => {
    const backUpNow = vi.fn<LlpApi['locations']['backUpNow']>(
      () => new Promise<BackUpNowResult>(() => undefined),
    );
    const api = install({backUpNow});
    await mount('저장');
    const button = await screen.findByRole('button', {name: '지금 백업'});

    await userEvent.click(button);
    expect(backUpNow).toHaveBeenCalledOnce();
    api.pushLocations({...VIEW, backingUp: true});
    await waitFor(() =>
      expect(button.getAttribute('aria-disabled')).toBe('true'),
    );

    api.pushLocations({...VIEW, lastBackup: Date.now()});
    await waitFor(() =>
      expect(button.getAttribute('aria-disabled')).not.toBe('true'),
    );
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('disables backup while a slide is on screen and explains how to retry', async () => {
    install({});
    const state = {...emptyLiveState(), outputs: {main: true}};
    useLive.setState({state});
    await mount('저장');
    const button = await screen.findByRole('button', {name: '지금 백업'});
    await waitFor(() =>
      expect(button.getAttribute('aria-disabled')).not.toBe('true'),
    );
    const slide = {itemId: 'song', position: 0, ...shownText('Verse')};
    act(() =>
      useLive.setState({state: {...state, layers: {...state.layers, slide}}}),
    );
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect((await hoverForTooltip(button))?.textContent).toBe(
      '화면의 내용을 지운 뒤 다시 시도하십시오.',
    );
    act(() => useLive.setState({state}));
    expect(button.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('explains a service refusal when the output changes during the request', async () => {
    install({
      backUpNow: () =>
        Promise.resolve({ok: false, error: {reason: 'output-on'}}),
    });
    await mount('저장');
    await userEvent.click(
      await screen.findByRole('button', {name: '지금 백업'}),
    );
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({
          title:
            '백업하지 못했습니다. 화면의 내용을 지운 뒤 다시 시도하십시오.',
        }),
      ),
    );
  });

  it('shows the warning of a failed backup', async () => {
    install({
      backUpNow: () => Promise.resolve({ok: false, error: {reason: 'failed'}}),
    });
    await mount('저장');

    await userEvent.click(
      await screen.findByRole('button', {name: '지금 백업'}),
    );

    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({title: '백업하지 못했습니다.'}),
      ),
    );
  });

  it('dismisses a failed manual backup warning only after success', async () => {
    const backUpNow = vi
      .fn<LlpApi['locations']['backUpNow']>()
      .mockResolvedValueOnce({ok: false, error: {reason: 'failed'}})
      .mockResolvedValue({ok: true, value: undefined});
    install({backUpNow});
    await mount('저장');
    const button = await screen.findByRole('button', {name: '지금 백업'});
    await userEvent.click(button);
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({key: 'preferences:backup'}),
      ),
    );
    expect(onDismiss).not.toHaveBeenCalled();
    await userEvent.click(button);
    await waitFor(() =>
      expect(onDismiss).toHaveBeenCalledWith('preferences:backup'),
    );
  });

  it('stops following the folders when the window closes', async () => {
    const api = install({});
    const view = await mount('저장');

    view.unmount();

    expect(api.stopLocations).toHaveBeenCalledOnce();
  });
});
