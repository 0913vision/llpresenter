import * as v from 'valibot';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {Activity} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {
  SettingsDocument,
  SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import {
  defaultPreferences,
  type PreferencesFile,
} from '@core/schema/app/preferences';
import {translationIdSchema} from '@core/schema/common/ids';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {MISSING_DEVICE_REASON} from '@renderer/features/preferences/DeviceRow';
import {PreferencesHarness} from '@fixtures/renderer/features/preferences/PreferencesHarness';
import {PreferencesView} from '@renderer/features/preferences/PreferencesView';
import styles from '@renderer/features/preferences/pages/PrepPage.module.css';
import rowStyles from '@renderer/features/preferences/PreferenceRows.module.css';
import {MenuBar} from '@renderer/app/shell/menubar/MenuBar';
import {renderWithScreenSummaries} from '@fixtures/renderer/platform/screenSummaries';

const UNKNOWN_FIELDS = {unknownField: 'kept'};
const STORED: PreferencesFile = {
  format: defaultPreferences.format,
  schemaVersion: 1,
  backup: {keep: 30},
  ...UNKNOWN_FIELDS,
};

const edit = vi.fn<(request: SettingsEdit) => Promise<EditResult>>();
const onProblem = vi.fn();

const BIBLE_FILE = {
  format: 'llsettings.bible',
  schemaVersion: 1,
  translations: [
    {
      id: v.parse(translationIdSchema, 'krv'),
      name: '개역한글',
      lang: '한국어',
      file: 'krv.llbible',
      default: true,
    },
    {
      id: v.parse(translationIdSchema, 'kjv'),
      name: 'KJV',
      lang: 'English',
      file: 'kjv.llbible',
      default: false,
    },
  ],
  recents: [],
  ...UNKNOWN_FIELDS,
} as const;

const listeners = new Set<(document: SettingsDocument) => void>();

function pushed(document: SettingsDocument): void {
  for (const listener of listeners) listener(document);
}

function install(
  options: {
    readonly access?: 'editable' | 'readOnly';
    readonly stored?: PreferencesFile;
    readonly window?: Parameters<typeof mockLlpApi>[0] extends infer T
      ? T extends {window?: infer W}
        ? W
        : never
      : never;
  } = {},
) {
  const access = options.access ?? 'editable';
  const documents: Record<'preferences' | 'bible', SettingsDocument> = {
    preferences: {
      name: 'preferences',
      value: options.stored ?? STORED,
      revision: 5,
      access,
    },
    bible: {name: 'bible', value: BIBLE_FILE, revision: 3, access},
  };
  const extra: readonly SettingsDocument[] = [
    {
      name: 'shortcuts',
      revision: 1,
      access,
      value: {format: 'llsettings.shortcuts', schemaVersion: 1, bindings: {}},
    },
    {
      name: 'themes',
      revision: 1,
      access,
      value: {
        format: 'llsettings.themes',
        schemaVersion: 1,
        themes: [],
        defaults: {},
        titles: [],
      },
    },
    {
      name: 'props',
      revision: 1,
      access,
      value: {format: 'llsettings.props', schemaVersion: 1, props: []},
    },
    {
      name: 'macros',
      revision: 1,
      access,
      value: {
        format: 'llsettings.macros',
        schemaVersion: 1,
        macros: [],
        collections: [],
      },
    },
    {
      name: 'timers',
      revision: 1,
      access,
      value: {format: 'llsettings.timers', schemaVersion: 1, timers: []},
    },
    {
      name: 'screens',
      revision: 1,
      access,
      value: {format: 'llsettings.screens', schemaVersion: 1, screens: []},
    },
  ];
  window.llp = mockLlpApi({
    settings: {
      get: ({name}) => {
        const document =
          name === 'bible'
            ? documents.bible
            : (extra.find(document => document.name === name) ??
              documents.preferences);
        return Promise.resolve(document);
      },
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      edit: request => edit(request),
    },
    ...(options.window === undefined ? {} : {window: options.window}),
  });
}

async function mount(options?: Parameters<typeof install>[0]) {
  install(options);
  const view = render(<PreferencesHarness onProblem={onProblem} />);
  await screen.findByRole('checkbox', {name: 'Windows 시작할 때 실행'});
  return view;
}

function written(): PreferencesFile {
  const request = edit.mock.calls.at(-1)?.[0];
  if (request?.type !== 'settings.update' || request.name !== 'preferences') {
    throw new Error('Expected a preferences update');
  }
  return request.value;
}

const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

beforeEach(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {ready: Promise.resolve()},
  });
  edit.mockReset();
  edit.mockResolvedValue({ok: true, value: {id: 'preferences', revision: 6}});
  onProblem.mockReset();
});

afterEach(() => {
  if (originalFonts === undefined) Reflect.deleteProperty(document, 'fonts');
  else Object.defineProperty(document, 'fonts', originalFonts);
  cleanup();
  delete window.llp;
});

async function openPage(name: string): Promise<void> {
  await userEvent.click(screen.getByRole('option', {name}));
}

describe('PreferencesView', () => {
  it('announces the requested page when the font API is unavailable', async () => {
    const original = Object.getOwnPropertyDescriptor(document, 'fonts');
    Reflect.deleteProperty(document, 'fonts');
    const onReady = vi.fn();
    const request = {requestId: 1, page: 'general'} as const;
    try {
      render(
        <PreferencesView
          onProblem={onProblem}
          onReady={onReady}
          request={request}
          onPageSelect={vi.fn()}
        />,
      );
      await waitFor(() => expect(onReady).toHaveBeenCalledWith(request));
    } finally {
      if (original !== undefined) {
        Object.defineProperty(document, 'fonts', original);
      }
    }
  });
  it('uses the current shared-window request after the view resumes', async () => {
    install();
    const onReady = vi.fn();
    const request = {requestId: 2, page: 'shortcuts'} as const;
    const view = render(
      <Activity mode="visible">
        <PreferencesView
          onProblem={onProblem}
          onReady={onReady}
          request={request}
          onPageSelect={vi.fn()}
        />
      </Activity>,
    );
    await waitFor(() => expect(onReady).toHaveBeenCalledWith(request));
    view.rerender(
      <Activity mode="hidden">
        <PreferencesView
          onProblem={onProblem}
          onReady={onReady}
          request={request}
          onPageSelect={vi.fn()}
        />
      </Activity>,
    );
    const next = {requestId: 4, page: 'bible'} as const;
    onReady.mockClear();
    view.rerender(
      <Activity mode="visible">
        <PreferencesView
          onProblem={onProblem}
          onReady={onReady}
          request={next}
          onPageSelect={vi.fn()}
        />
      </Activity>,
    );
    await waitFor(() => expect(onReady).toHaveBeenCalledWith(next));
    expect(screen.getByRole('heading', {name: '성경'})).toBeTruthy();
  });
  // NOTE(0913vision): The 단축키 page reads no 테마: no shortcut changes the
  // live theme.
  it.each([
    'bible',
    'shortcuts',
    'props',
    'macros',
    'timers',
    'screens',
  ] as const)(
    'waits for the requested page data when %s is deferred',
    async name => {
      const page = name === 'bible' ? 'bible' : 'shortcuts';
      const request = {requestId: 7, page} as const;
      install();
      const api = window.llp;
      if (api === undefined) throw new Error('Missing API');
      const get = api.settings.get;
      const document = await get({name});
      let release: (value: SettingsDocument) => void = () => undefined;
      const pending = new Promise<SettingsDocument>(resolve => {
        release = resolve;
      });
      vi.spyOn(api.settings, 'get').mockImplementation(query =>
        query.name === name ? pending : get(query),
      );
      const onReady = vi.fn();
      render(
        <PreferencesHarness
          onProblem={onProblem}
          onReady={onReady}
          first={request}
        />,
      );
      await screen.findByRole('heading', {
        name: page === 'bible' ? '성경' : '단축키',
      });
      await act(async () => {
        await new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      });
      expect(onReady).not.toHaveBeenCalled();
      await act(async () => release(document));
      await waitFor(() =>
        expect(onReady).toHaveBeenCalledExactlyOnceWith(request),
      );
    },
  );
  it('reports readiness after settings, the requested page, and fonts have drawn', async () => {
    const onReady = vi.fn();
    let finishFonts: () => void = () => undefined;
    const ready = new Promise<void>(resolve => {
      finishFonts = resolve;
    });
    const original = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {ready},
    });
    try {
      install();
      render(
        <PreferencesHarness
          onProblem={onProblem}
          onReady={onReady}
          first={{requestId: 1, page: 'output'}}
        />,
      );
      await screen.findByRole('heading', {name: '출력'});
      expect(onReady).not.toHaveBeenCalled();
      await act(async () => finishFonts());
      await waitFor(() => expect(onReady).toHaveBeenCalledOnce());
    } finally {
      cleanup();
      if (original === undefined) Reflect.deleteProperty(document, 'fonts');
      else Object.defineProperty(document, 'fonts', original);
    }
  });
  it('saves the Bible auto-open setting from the new-passage group', async () => {
    await mount();
    await openPage('성경');
    const toggle = screen.getByRole('checkbox', {
      name: '나눌 자리 확인',
    });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(written().bible?.splitEditorAutoOpen).toBe(false),
    );
    expect(written()).toMatchObject(UNKNOWN_FIELDS);
  });
  it('lists the pages and opens the 단축키 page', async () => {
    await mount();

    expect(screen.getAllByRole('option').map(row => row.textContent)).toEqual([
      '일반',
      '진행',
      '준비',
      '출력',
      '저장',
      '이름표',
      '미디어',
      '성경',
      '유튜브',
      '플러그인',
      '단축키',
      '정보',
    ]);
    await openPage('단축키');
    expect(screen.getByRole('heading').textContent).toBe('단축키');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('opens the YouTube account and defaults from the preferences list', async () => {
    await mount();
    await openPage('유튜브');
    expect(screen.getByRole('heading', {name: '유튜브'})).toBeDefined();
    expect(
      screen.getByLabelText('클라이언트 보안 비밀번호').getAttribute('type'),
    ).toBe('password');
  });

  it('locks the last graphic screen and saves only that row', async () => {
    await mount({
      stored: {
        ...STORED,
        show: {targetDefaults: {graphic: ['stage'], message: ['audience']}},
      },
    });
    await openPage('진행');
    const row = within(screen.getByRole('group', {name: '그래픽'}));
    const stage = row.getByRole('checkbox', {name: '무대 화면'});
    expect(stage.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(stage);
    expect(edit).not.toHaveBeenCalled();
    await userEvent.click(row.getByRole('checkbox', {name: '방송 화면'}));
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({
      show: {
        targetDefaults: {
          graphic: ['stage', 'broadcast'],
          message: ['audience'],
        },
      },
    });
  });

  it('saves the clear fade duration for the selected target', async () => {
    await mount();
    await openPage('진행');
    const duration = screen.getByRole('spinbutton', {name: '모두 지우기 시간'});
    fireEvent.change(duration, {target: {value: '1.5'}});
    fireEvent.blur(duration);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({
      clearKeys: {all: {fade: true, durationMs: 1500}},
    });
  });

  it('saves past-row dimming immediately while preserving other show settings', async () => {
    await mount({
      stored: {...STORED, show: {atLastSlide: 'nextItem'}},
    });
    await openPage('진행');
    const checkbox = screen.getByRole('checkbox', {name: '지난 순서 흐리게'});
    expect(checkbox.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(checkbox);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({
      ...UNKNOWN_FIELDS,
      show: {dimPastItems: true, atLastSlide: 'nextItem'},
    });
    act(() =>
      pushed({
        name: 'preferences',
        value: written(),
        revision: 6,
        access: 'editable',
      }),
    );
    await waitFor(() =>
      expect(checkbox.getAttribute('aria-checked')).toBe('true'),
    );
    await userEvent.click(checkbox);
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    expect(written()).toMatchObject({show: {dimPastItems: false}});
  });

  it('keeps the last-slide choice and menu check in sync in both directions', async () => {
    await mount();
    renderWithScreenSummaries(<MenuBar title="" />);
    await openPage('진행');
    const choice = screen.getByRole('radiogroup', {
      name: '마지막 슬라이드에서',
    });
    const stop = within(choice).getByRole('radio', {name: '멈춤'});
    const next = within(choice).getByRole('radio', {name: '다음 항목으로'});
    expect(stop.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(next);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({show: {atLastSlide: 'nextItem'}});
    act(() =>
      pushed({
        name: 'preferences',
        value: written(),
        revision: 6,
        access: 'editable',
      }),
    );
    await userEvent.click(screen.getByRole('menuitem', {name: '진행'}));
    const row = screen.getByRole('menuitemcheckbox', {
      name: '마지막 슬라이드에서 다음 항목으로',
    });
    await waitFor(() => expect(row.getAttribute('aria-checked')).toBe('true'));
    await userEvent.click(row);
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    expect(written()).toMatchObject({show: {atLastSlide: 'stop'}});
    act(() =>
      pushed({
        name: 'preferences',
        value: written(),
        revision: 7,
        access: 'editable',
      }),
    );
    await waitFor(() => expect(stop.getAttribute('aria-checked')).toBe('true'));
  });

  it('loads saved past-row dimming and locks it for a newer preferences file', async () => {
    await mount({
      access: 'readOnly',
      stored: {...STORED, show: {dimPastItems: true}},
    });
    await openPage('진행');
    const checkbox = screen.getByRole('checkbox', {name: '지난 순서 흐리게'});
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(checkbox);
    expect(edit).not.toHaveBeenCalled();
  });

  it('shows zoom and startup choices on the general page', async () => {
    await mount();

    expect(screen.getByRole('button', {name: /화면 확대/})).toBeTruthy();
    expect(
      screen
        .getByRole('checkbox', {name: 'Windows 시작할 때 실행'})
        .getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      screen
        .getByRole('checkbox', {name: '시작할 때 최대화'})
        .getAttribute('aria-checked'),
    ).toBe('true');
    for (const gone of ['언어', '복구 사본', '지우기 되돌리기']) {
      expect(screen.queryByText(new RegExp(`^${gone}`))).toBeNull();
    }
    expect(
      screen.getByRole('spinbutton', {name: '원격 제어 포트'}),
    ).toHaveProperty('value', '52301');
    expect(
      screen
        .getByRole('checkbox', {name: '원격 제어'})
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('shows a saved remote opt-out', async () => {
    await mount({stored: {...STORED, remote: {enabled: false}}});
    const row = screen.getByRole('checkbox', {name: '원격 제어'});
    expect(row.getAttribute('aria-checked')).toBe('false');
  });

  it('saves disabling remote control immediately', async () => {
    await mount();
    const row = screen.getByRole('checkbox', {name: '원격 제어'});
    await userEvent.click(row);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written().remote).toMatchObject({enabled: false});
  });

  it('defaults to the toolbar clock and saves the bottom choice', async () => {
    await mount();
    const clock = screen.getByRole('button', {name: '시계'});
    expect(clock.textContent).toContain('위쪽 도구 줄');
    await userEvent.click(clock);
    await userEvent.click(
      screen.getByRole('menuitemradio', {name: '왼쪽 아래'}),
    );
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written().general).toMatchObject({clockPosition: 'bottom'});
  });

  it('shows Windows 시작할 때 실행 off by default and saves it under general at once', async () => {
    await mount();
    const row = screen.getByRole('checkbox', {name: 'Windows 시작할 때 실행'});
    expect(row.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(row);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written().general).toEqual({launchAtLogin: true});
    expect(written()).toMatchObject(UNKNOWN_FIELDS);
  });

  it('saves a switch at once against the file revision and keeps unknown fields', async () => {
    await mount();
    await userEvent.click(
      screen.getByRole('checkbox', {name: 'Windows 시작할 때 실행'}),
    );

    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(edit.mock.calls[0]?.[0]).toMatchObject({baseRevision: 5});
    expect(written()).toMatchObject({
      general: {launchAtLogin: true},
      backup: {keep: 30},
      unknownField: 'kept',
    });
  });

  it('writes 앱을 켤 때 출력', async () => {
    await mount();
    await openPage('출력');
    await userEvent.click(
      screen.getByRole('checkbox', {name: '앱을 켤 때 출력'}),
    );

    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({showOnLaunch: true});
  });

  it('opens 화면 설정 from the 모니터 row', async () => {
    const openScreens = vi.fn();
    await mount({window: {openScreens}});
    await openPage('출력');
    await userEvent.click(screen.getByRole('button', {name: '화면 설정…'}));

    expect(openScreens).toHaveBeenCalledOnce();
    expect(edit).not.toHaveBeenCalled();
  });

  it('builds the next write on the revision and value of the one before', async () => {
    edit
      .mockResolvedValueOnce({
        ok: true,
        value: {id: 'preferences', revision: 6},
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {id: 'preferences', revision: 7},
      });
    await mount();
    await openPage('출력');
    await userEvent.click(
      screen.getByRole('checkbox', {name: '앱을 켤 때 출력'}),
    );
    await openPage('저장');
    await userEvent.click(screen.getByRole('checkbox', {name: '자동 백업'}));

    await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    expect(edit.mock.calls[0]?.[0]).toMatchObject({baseRevision: 5});
    expect(edit.mock.calls[1]?.[0]).toMatchObject({baseRevision: 6});
    expect(written()).toMatchObject({
      showOnLaunch: true,
      backup: {auto: false, keep: 30},
    });
    expect(onProblem).not.toHaveBeenCalled();
  });

  describe('the 소리 time rows of the 미디어 page', () => {
    it('shows 0.5 s and 3 s by default', async () => {
      await mount();
      await openPage('미디어');
      expect(
        screen.getByRole('spinbutton', {name: '오디오 겹치기'}),
      ).toHaveProperty('value', '0.5');
      expect(
        screen.getByRole('spinbutton', {name: '페이드 아웃'}),
      ).toHaveProperty('value', '3.0');
    });

    it('writes a committed time, kept within its range, and the other fields', async () => {
      await mount();
      await openPage('미디어');
      const fade = screen.getByRole('spinbutton', {name: '페이드 아웃'});
      fireEvent.change(fade, {target: {value: '99'}});
      fireEvent.keyDown(fade, {key: 'Enter'});
      await waitFor(() => expect(edit).toHaveBeenCalledOnce());
      expect(written().show?.audio).toEqual({fadeOutSeconds: 10});
      expect(written()).toMatchObject(UNKNOWN_FIELDS);
    });
  });

  describe('the 정보 page', () => {
    const clipboard = vi.fn(() => Promise.resolve());
    beforeEach(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {writeText: clipboard},
      });
      clipboard.mockClear();
    });
    afterEach(() => Reflect.deleteProperty(navigator, 'clipboard'));

    const developer = {...STORED, general: {developerMode: true}};
    it('hides troubleshooting by default and saves the general switch', async () => {
      await mount();
      const mode = screen.getByRole('checkbox', {name: '개발자 모드'});
      expect(mode.getAttribute('aria-checked')).toBe('false');
      await openPage('정보');
      expect(screen.queryByText('문제 해결')).toBeNull();
      expect(screen.queryByText('자세한 기록')).toBeNull();
      await openPage('일반');
      await userEvent.click(
        screen.getByRole('checkbox', {name: '개발자 모드'}),
      );
      await waitFor(() =>
        expect(written().general).toMatchObject({developerMode: true}),
      );
    });
    it('shows the version, opens the log folder, copies the diagnostics, and turns 자세한 기록 on', async () => {
      const openLogFolder = vi.fn();
      const setVerboseLogging = vi.fn();
      await mount({
        stored: developer,
        window: {
          openLogFolder,
          setVerboseLogging,
          appInfo: () => Promise.resolve({name: 'LoveLight', version: '9.8.7'}),
          diagnostics: () => Promise.resolve('LoveLight 9.8.7'),
        },
      });
      if (!window.llp) throw new Error('Missing mock API');
      const check = vi.spyOn(window.llp.update, 'check');
      await openPage('정보');
      expect(await screen.findByText('9.8.7')).toBeDefined();
      expect(check).not.toHaveBeenCalled();
      await userEvent.click(
        screen.getByRole('button', {name: '업데이트 확인'}),
      );
      expect(check).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', {name: '폴더 열기'}));
      expect(openLogFolder).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', {name: '복사'}));
      await waitFor(() =>
        expect(clipboard).toHaveBeenCalledExactlyOnceWith('LoveLight 9.8.7'),
      );
      expect(await screen.findByText('복사했습니다.')).toBeDefined();
      const verbose = screen.getByRole('checkbox', {name: '자세한 기록'});
      expect(verbose.getAttribute('aria-checked')).toBe('false');
      await userEvent.click(verbose);
      expect(setVerboseLogging).toHaveBeenCalledExactlyOnceWith(true);
      expect(edit).not.toHaveBeenCalled();
    });

    it('shows 자세한 기록 on when main says it is on, so a reopened page matches the logger', async () => {
      await mount({
        stored: developer,
        window: {verboseLogging: () => Promise.resolve(true)},
      });
      await openPage('정보');
      await waitFor(() =>
        expect(
          screen
            .getByRole('checkbox', {name: '자세한 기록'})
            .getAttribute('aria-checked'),
        ).toBe('true'),
      );
    });

    it('says when the diagnostics could not be copied', async () => {
      await mount({
        stored: developer,
        window: {diagnostics: () => Promise.reject(new Error('no'))},
      });
      await openPage('정보');
      await userEvent.click(screen.getByRole('button', {name: '복사'}));
      expect(await screen.findByText('복사할 수 없습니다.')).toBeDefined();
    });
  });

  it('saves the plugin switch independently of the general switch', async () => {
    await mount({stored: {...STORED, general: {developerMode: true}}});
    await openPage('플러그인');
    const mode = screen.getByRole('checkbox', {name: '개발자 모드'});
    expect(mode.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(mode);
    await waitFor(() =>
      expect(written().general).toMatchObject({
        developerMode: true,
        pluginDeveloperMode: true,
      }),
    );
  });
  it('does not offer global slide transitions in output settings', async () => {
    await mount();
    await openPage('출력');
    expect(screen.queryByRole('group', {name: '전환'})).toBeNull();
  });

  it('aligns all nine slide defaults without shrinking the direction buttons', async () => {
    await mount();
    await openPage('준비');
    const effects = screen.getAllByRole('button', {name: / 효과$/});
    expect(effects).toHaveLength(9);
    for (const effect of effects) {
      expect(effect.classList.contains(styles.effect ?? 'effect')).toBe(true);
    }
    const directions = screen.getAllByRole('button', {name: / 방향$/});
    expect(directions).toHaveLength(9);
    for (const direction of directions) {
      expect(direction.style.flexShrink).toBe('0');
    }
  });

  it('edits a new-slide default without writing the other kinds', async () => {
    await mount();
    await openPage('준비');
    await userEvent.click(screen.getByRole('button', {name: '성경 구절 효과'}));
    await userEvent.click(screen.getByRole('menuitemradio', {name: '디졸브'}));
    await waitFor(() =>
      expect(written().show?.slideDefaults?.bible).toEqual({
        kind: 'dissolve',
        sec: 0.7,
      }),
    );
    expect(written().show?.slideDefaults?.section).toBeUndefined();
  });

  it('shows preparation transition defaults and saves a direction', async () => {
    await mount();
    await openPage('준비');
    expect(screen.getByRole('button', {name: '곡 제목 효과'})).toBeDefined();
    expect(
      screen
        .getByRole('button', {name: '곡 방향'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await userEvent.click(screen.getByRole('button', {name: '곡 제목 방향'}));
    await userEvent.click(screen.getByRole('menuitemradio', {name: '→'}));
    await waitFor(() =>
      expect(written().show?.slideDefaults?.songTitle).toEqual({
        kind: 'wipe',
        dir: 'right',
        sec: 4,
      }),
    );
  });

  it('shows 끝 제목 on by default and saves it off with the other show settings', async () => {
    await mount({stored: {...STORED, show: {atLastSlide: 'nextItem'}}});
    await openPage('준비');
    const checkbox = screen.getByRole('checkbox', {name: '끝 제목'});
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(checkbox);
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(written()).toMatchObject({
      ...UNKNOWN_FIELDS,
      show: {closingSongTitle: false, atLastSlide: 'nextItem'},
    });
  });

  it.each([
    ['저장', '마지막 백업', '지금 백업'],
    ['정보', '버전', '업데이트 확인'],
  ])(
    'extends the %s value action to the right edge',
    async (page, label, action) => {
      await mount();
      await openPage(page);
      const group = screen.getByRole('group', {name: label});
      const button = within(group).getByRole('button', {name: action});
      expect(
        button.classList.contains(rowStyles.valueAction ?? 'valueAction'),
      ).toBe(true);
    },
  );

  it('locks both backup schedules when automatic backup is off', async () => {
    await mount();
    await openPage('저장');
    const fields = screen.getAllByRole('spinbutton');
    expect(fields).toHaveLength(3);
    expect(fields.map(field => field.hasAttribute('readonly'))).toEqual([
      false,
      false,
      false,
    ]);
    await userEvent.click(screen.getByRole('checkbox', {name: '자동 백업'}));
    await waitFor(() =>
      expect(written()).toMatchObject({backup: {auto: false, keep: 30}}),
    );
    act(() =>
      pushed({
        name: 'preferences',
        value: written(),
        revision: 6,
        access: 'editable',
      }),
    );
    expect(
      screen
        .getAllByRole('spinbutton')
        .map(field => field.hasAttribute('readonly')),
    ).toEqual([true, true, true]);
  });

  it.each([
    {
      name: '수정 중 백업 간격',
      min: 1,
      max: 60,
      initial: 10,
      key: 'backupIntervalMinutes',
    },
    {
      name: '수정 중 백업 개수',
      min: 3,
      max: 100,
      initial: 30,
      key: 'backupCopies',
    },
  ] as const)(
    'limits $name to its backup range',
    async ({name, min, max, initial, key}) => {
      await mount();
      await openPage('저장');
      const field = screen.getByRole('spinbutton', {name});
      expect(field.getAttribute('aria-valuemin')).toBe(String(min));
      expect(field.getAttribute('aria-valuemax')).toBe(String(max));
      expect(field.getAttribute('aria-valuenow')).toBe(String(initial));
      fireEvent.change(field, {target: {value: '101'}});
      fireEvent.keyDown(field, {key: 'Enter'});

      await waitFor(() => expect(written()).toMatchObject({[key]: max}));
    },
  );

  it('saves the daily backup count', async () => {
    await mount();
    await openPage('저장');
    const keep = screen.getByRole('spinbutton', {name: '매일'});
    fireEvent.change(keep, {target: {value: '12'}});
    fireEvent.keyDown(keep, {key: 'Enter'});
    await waitFor(() => expect(written()).toMatchObject({backup: {keep: 12}}));
  });

  it('shows the save failure when the write is refused or throws', async () => {
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'changed'},
    });
    await mount();
    await userEvent.click(
      screen.getByRole('checkbox', {name: 'Windows 시작할 때 실행'}),
    );
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({title: '환경설정을 저장할 수 없습니다.'}),
      ),
    );

    onProblem.mockClear();
    edit.mockRejectedValueOnce(new Error('ipc down'));
    await userEvent.click(
      screen.getByRole('checkbox', {name: 'Windows 시작할 때 실행'}),
    );
    await waitFor(() => expect(onProblem).toHaveBeenCalledOnce());
  });

  it('writes nothing for a file of a newer version', async () => {
    await mount({access: 'readOnly'});
    await userEvent.click(
      screen.getByRole('checkbox', {name: 'Windows 시작할 때 실행'}),
    );

    expect(edit).not.toHaveBeenCalled();
  });

  it('lists the installed translations with the default tagged', async () => {
    await mount();
    await openPage('성경');

    expect(await screen.findByText('개역한글')).toBeTruthy();
    expect(screen.getByText('KJV')).toBeTruthy();
    expect(screen.getAllByText('기본')).toHaveLength(1);
  });

  it('makes a translation the only default and keeps unknown fields', async () => {
    await mount();
    await openPage('성경');
    await userEvent.click(
      await screen.findByRole('button', {name: 'KJV 메뉴'}),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', {name: '기본으로'}),
    );

    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    const request = edit.mock.calls[0]?.[0];
    if (request?.type !== 'settings.update' || request.name !== 'bible') {
      throw new Error('Expected a bible update');
    }
    expect(request.baseRevision).toBe(3);
    expect(
      request.value.translations.map(item => [item.id, item.default]),
    ).toEqual([
      ['krv', false],
      ['kjv', true],
    ]);
    expect(request.value).toMatchObject(UNKNOWN_FIELDS);
  });

  it('disables 기본으로 on the default translation', async () => {
    await mount();
    await openPage('성경');
    await userEvent.click(
      await screen.findByRole('button', {name: '개역한글 메뉴'}),
    );

    expect(
      (await screen.findByRole('menuitem', {name: '기본으로'})).getAttribute(
        'aria-disabled',
      ),
    ).toBe('true');
  });

  it('shows a failed default change and writes 절 번호 into the preferences', async () => {
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'changed'},
    });
    await mount();
    await openPage('성경');
    await userEvent.click(
      await screen.findByRole('button', {name: 'KJV 메뉴'}),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', {name: '기본으로'}),
    );
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({title: '기본 역본을 저장할 수 없습니다.'}),
      ),
    );

    edit.mockClear();
    await userEvent.click(screen.getByRole('checkbox', {name: '절 번호'}));
    await waitFor(() =>
      expect(written()).toMatchObject({
        bible: {defaults: {verseNumbers: false}},
      }),
    );
  });

  it('never replaces a newer pushed document with an older reply', async () => {
    let answer: (result: EditResult) => void = () => undefined;
    edit.mockImplementationOnce(
      () =>
        new Promise<EditResult>(resolve => {
          answer = resolve;
        }),
    );
    await mount();
    await openPage('출력');
    await userEvent.click(
      screen.getByRole('checkbox', {name: '앱을 켤 때 출력'}),
    );
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    act(() =>
      pushed({
        name: 'preferences',
        value: {...STORED, showOnLaunch: true},
        revision: 9,
        access: 'editable',
      }),
    );
    answer({ok: true, value: {id: 'preferences', revision: 6}});
    await openPage('저장');
    await userEvent.click(screen.getByRole('checkbox', {name: '자동 백업'}));

    await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    expect(edit.mock.calls[1]?.[0]).toMatchObject({baseRevision: 9});
  });

  it('sends no queued write once the close gate has stopped writing', async () => {
    await mount();
    await openPage('출력');
    const api = window.llp;
    if (api === undefined) throw new Error('Missing api');
    await pendingWritesOf(api).flush();
    await userEvent.click(
      screen.getByRole('checkbox', {name: '앱을 켤 때 출력'}),
    );

    expect(edit).not.toHaveBeenCalled();
    pendingWritesOf(api).resume();
  });

  describe('the 미디어 page, 소리 rows', () => {
    const MIXER = {id: 'hall-1', label: 'Mixer (USB)'};

    function connect(...labels: Array<{id: string; label: string}>) {
      const list = labels.map(device => ({
        kind: 'audiooutput',
        deviceId: device.id,
        label: device.label,
      }));
      const devices = Object.assign(new EventTarget(), {
        enumerateDevices: vi.fn(() => Promise.resolve(list)),
      });
      const watch = vi.spyOn(devices, 'addEventListener');
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: devices,
      });
      return {enumerate: devices.enumerateDevices, watch};
    }
    afterEach(() => Reflect.deleteProperty(navigator, 'mediaDevices'));

    it('shows Windows 기본 장치 for both rows by default and lists each connected device', async () => {
      const discovery = connect(MIXER);
      await mount();
      await openPage('미디어');
      expect(screen.getByRole('heading').textContent).toBe('미디어');
      const output = screen.getByRole('button', {name: /출력 장치/});
      expect(output.textContent).toContain('Windows 기본 장치');
      expect(
        screen.getByRole('button', {name: /미리 듣기 장치/}).textContent,
      ).toContain('Windows 기본 장치');
      await waitFor(() => expect(discovery.enumerate).toHaveBeenCalled());
      expect(discovery.watch).toHaveBeenCalled();
      await userEvent.click(output);
      await screen.findByRole('menuitemradio', {name: 'Mixer (USB)'});
      expect(discovery.enumerate.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole('menuitemradio').map(row => row.textContent),
      ).toContain('Mixer (USB)');
    });

    it('keeps an open device menu stable while devices change', async () => {
      const discovery = connect(MIXER);
      await mount();
      await openPage('미디어');
      await waitFor(() => expect(discovery.enumerate).toHaveBeenCalled());
      await userEvent.click(screen.getByRole('button', {name: /출력 장치/}));
      await screen.findByRole('menuitemradio', {name: 'Mixer (USB)'});
      discovery.enumerate.mockResolvedValue([
        {kind: 'audiooutput', deviceId: 'new', label: 'New device'},
      ]);
      await act(async () => {
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
      });
      await waitFor(() =>
        expect(discovery.enumerate.mock.calls.length).toBeGreaterThan(1),
      );
      expect(
        screen.queryByRole('menuitemradio', {name: 'New device'}),
      ).toBeNull();
      await userEvent.keyboard('{Escape}');
      await userEvent.click(screen.getByRole('button', {name: /출력 장치/}));
      expect(
        await screen.findByRole('menuitemradio', {name: 'New device'}),
      ).toBeDefined();
    });

    it('saves a chosen device with its label at once and keeps the other media settings', async () => {
      connect(MIXER);
      await mount();
      await openPage('미디어');
      await userEvent.click(screen.getByRole('button', {name: /출력 장치/}));
      await userEvent.click(
        await screen.findByRole('menuitemradio', {name: 'Mixer (USB)'}),
      );
      expect(written().media).toMatchObject({audioOutput: MIXER});
      expect(written()).toMatchObject(UNKNOWN_FIELDS);
    });

    it('keeps the previous devices visible while an open refresh is pending', async () => {
      const discovery = connect(MIXER);
      await mount();
      await openPage('미디어');
      await waitFor(() => expect(discovery.enumerate).toHaveBeenCalled());
      await Promise.resolve();
      discovery.enumerate.mockImplementationOnce(() => new Promise(() => {}));
      await userEvent.click(screen.getByRole('button', {name: /출력 장치/}));
      expect(
        screen.getByRole('menuitemradio', {name: 'Mixer (USB)'}),
      ).toBeDefined();
    });

    it('saves the Windows default with an empty id and an empty label, no wording', async () => {
      connect(MIXER);
      await mount({
        stored: {...STORED, media: {audioOutput: MIXER}},
      });
      await openPage('미디어');
      await userEvent.click(screen.getByRole('button', {name: /출력 장치/}));
      await userEvent.click(
        await screen.findByRole('menuitemradio', {name: 'Windows 기본 장치'}),
      );
      await waitFor(() => expect(edit).toHaveBeenCalledOnce());
      expect(written().media?.audioOutput).toEqual({id: '', label: ''});
    });

    it('marks a saved device that is not connected with the warning and keeps the choice', async () => {
      connect(MIXER);
      await mount({
        stored: {
          ...STORED,
          media: {previewOutput: {id: 'gone', label: 'Unplugged phones'}},
        },
      });
      await openPage('미디어');
      expect(
        screen.getByRole('button', {name: /미리 듣기 장치/}).textContent,
      ).toContain('Unplugged phones');
      expect(
        screen.getByRole('img', {name: MISSING_DEVICE_REASON}),
      ).toBeDefined();
      expect(edit).not.toHaveBeenCalled();
    });
  });

  describe('the 미디어 page, 새 미디어 rows', () => {
    it('shows 반복, 채우기, and the sound off by default', async () => {
      await mount();
      await openPage('미디어');
      expect(
        screen.getByRole('radio', {name: '반복'}).getAttribute('aria-checked'),
      ).toBe('true');
      expect(
        screen
          .getByRole('radio', {name: '채우기'})
          .getAttribute('aria-checked'),
      ).toBe('true');
      expect(
        screen
          .getByRole('checkbox', {name: '영상 소리'})
          .getAttribute('aria-checked'),
      ).toBe('false');
    });

    it('saves each default at once under media.defaults and keeps the other media fields', async () => {
      await mount({
        stored: {
          ...STORED,
          media: {previewOutput: {id: 'kept', label: 'Kept'}},
        },
      });
      await openPage('미디어');
      await userEvent.click(screen.getByRole('radio', {name: '정지'}));
      await waitFor(() => expect(edit).toHaveBeenCalledOnce());
      expect(written().media).toEqual({
        previewOutput: {id: 'kept', label: 'Kept'},
        defaults: {end: 'stop'},
      });
      expect(written()).toMatchObject(UNKNOWN_FIELDS);
    });
  });
});
