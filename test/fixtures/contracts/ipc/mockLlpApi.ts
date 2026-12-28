import type {LlpApi} from '@contracts/ipc/api';
import type {EditResult} from '@core/schema/services/contentEdit';
import {emptyLiveState} from '@core/schema/live/live';
import {UI_ZOOM, UI_ZOOM_FACTOR} from '@core/schema/app/uiZoom';
import {defaultPreferences} from '@core/schema/app/preferences';
import type {MediaDocument} from '@core/schema/media/mediaEdit';
import {
  parseSettingsDocument,
  type SettingsDocument,
  type SettingsName,
} from '@core/schema/app/settingsDocuments';
import type {DocumentApi} from '@contracts/ipc/content';

const EMPTY_SHOW_SETTINGS = new Map<SettingsName, SettingsDocument>();
for (const [name, value] of [
  ['preferences', defaultPreferences],
  ['quick', {format: 'llsettings.quick', schemaVersion: 1, items: []}],
  ['screens', {format: 'llsettings.screens', schemaVersion: 1, screens: []}],
  ['timers', {format: 'llsettings.timers', schemaVersion: 1, timers: []}],
  [
    'messages',
    {
      format: 'llsettings.messages',
      schemaVersion: 1,
      templates: [],
    },
  ],
] as const) {
  const parsed = parseSettingsDocument({
    name,
    value,
    revision: 1,
    access: 'editable',
  });
  if (!parsed.ok) throw new Error('Invalid empty show settings fixture');
  EMPTY_SHOW_SETTINGS.set(name, parsed.value);
}

/** The members a test replaces, part by part. */
export type MockLlpApiParts = {
  readonly [Part in keyof LlpApi]?: Partial<LlpApi[Part]>;
};

/**
 * A complete `window.llp` for tests, where every member does nothing. Pass only
 * the members a test needs; the rest of each part keeps its default, so new
 * channels never break existing tests.
 */
export function mockLlpApi(overrides: MockLlpApiParts = {}): LlpApi {
  return {
    remote: {
      ready: () => undefined,
      subscribe: () => () => undefined,
      reply: () => undefined,
      ...overrides.remote,
    },
    plugins: {
      state: async () => ({entries: [], panel: null}),
      command: async () => ({}),
      subscribe: () => () => undefined,
      subscribeUi: () => () => undefined,
      ...overrides.plugins,
    },
    youtube: {
      openTemplateHelp: () => undefined,
      refreshBroadcast: () => undefined,
      hideBroadcast: () => undefined,
      state: () =>
        Promise.resolve({signedIn: false, streams: [], health: 'noData'}),
      command: () =>
        Promise.resolve({
          ok: false,
          state: {signedIn: false, streams: [], health: 'noData'},
        }),
      subscribe: () => () => undefined,
      ...overrides.youtube,
    },
    powerpoint: {
      storeImages: () => Promise.resolve({ok: false, message: 'not available'}),
      pickScores: () => Promise.resolve(0),
      nextScore: () => Promise.resolve({ok: true, value: null}),
      images: () => Promise.resolve({ok: true, value: null}),
      cancelImages: () => Promise.resolve(false),
      subscribeImageProgress: () => () => undefined,
      read: () => Promise.resolve({ok: true, value: null}),
      subscribeReading: () => () => undefined,
      cancelRead: () => Promise.resolve(false),
      backgrounds: () => Promise.resolve(null),
      previewImage: () => Promise.resolve(null),
      release: () => Promise.resolve(true),
      ...overrides.powerpoint,
    },
    update: {
      get: () =>
        Promise.resolve({
          revision: 0,
          status: {kind: 'idle'},
          visible: false,
          outputsOn: false,
          busy: false,
        }),
      check: () => undefined,
      act: () => undefined,
      subscribe: () => () => undefined,
      ...overrides.update,
    },
    bible: {
      getTranslations: async () => {
        const document = await overrides.settings?.get?.({name: 'bible'});
        return document?.name === 'bible' ? document.value.translations : [];
      },
      search: request => Promise.resolve({...request, count: 0, hits: []}),
      getIndex: request =>
        Promise.resolve({translation: request.translation, books: []}),
      lookup: request =>
        Promise.resolve({
          ...request,
          suggestions: [],
          result: {
            ok: false,
            error: {code: 'translation', message: '역본을 사용할 수 없습니다.'},
          },
        }),
      ...overrides.bible,
    },
    app: {
      savePending: () => Promise.resolve(true),
      flushProgress: () => undefined,
      subscribeFlushRequests: () => () => undefined,
      flushDone: () => undefined,
      closeAnyway: () => undefined,
      ...overrides.app,
    },
    problems: {
      list: () => Promise.resolve([]),
      subscribe: () => () => undefined,
      retrySaves: () => undefined,
      ...overrides.problems,
    },
    live: {
      get: () => Promise.resolve(emptyLiveState()),
      send: () => undefined,
      subscribe: () => () => undefined,
      controlFrameReady: () => undefined,
      clock: () => Promise.resolve(performance.timeOrigin + performance.now()),
      wallClock: () =>
        Promise.resolve({
          wall: Date.now(),
          monotonic: performance.timeOrigin + performance.now(),
          timeZone: 'UTC',
        }),
      subscribeWallClock: () => () => undefined,
      mediaProgress: () => Promise.resolve(null),
      subscribeMediaProgress: () => () => undefined,
      ...overrides.live,
    },
    window: {
      settingsRequest: async () => ({
        requestId: 0,
        view: 'preferences',
        page: 'general',
        preparing: false,
      }),
      onSettingsRequest: () => () => undefined,
      beginSettingsRequest: async () => true,
      rejectSettingsRequest: () => undefined,
      settingsReady: () => undefined,
      control: () => undefined,
      fullScreen: () => Promise.resolve(false),
      onFullScreen: () => () => undefined,
      minimized: () => Promise.resolve(false),
      visible: () => Promise.resolve(false),
      onShown: () => () => undefined,
      onMinimized: () => () => undefined,
      editText: () => undefined,
      openScreens: () => undefined,
      openPreferences: () => undefined,
      openSlideNotes: () => undefined,
      tearOffSlideNotes: () => undefined,
      beginSlideNotesTearOff: () => undefined,
      slideNotesReady: () => undefined,
      dockSlideNotes: () => undefined,
      slideNotesDockedReady: () => undefined,
      setSlideNotesDockZone: () => undefined,
      dragSlideNotes: () => undefined,
      onSlideNotesDockHover: () => () => undefined,
      notesDetached: async () => false,
      onNotesDetached: () => () => undefined,
      slideNotes: async () => ({current: null, next: null}),
      setSlideNotes: () => undefined,
      onSlideNotes: () => () => undefined,
      openManual: () => undefined,
      openLogFolder: () => undefined,
      diagnostics: () => Promise.resolve('diagnostics'),
      setVerboseLogging: () => undefined,
      verboseLogging: () => Promise.resolve(false),
      toolAlwaysOnTop: () => Promise.resolve(false),
      setToolAlwaysOnTop: () => undefined,
      appInfo: () => Promise.resolve({name: 'LoveLight', version: '0.0.0'}),
      ...overrides.window,
    },
    ui: {
      get: () => Promise.resolve({}),
      setLayout: () => undefined,
      setRememberedView: () => undefined,
      getZoom: () => Promise.resolve(UI_ZOOM.defaultPercent),
      getZoomFactor: () => UI_ZOOM_FACTOR.default,
      changeZoom: () => Promise.resolve(UI_ZOOM.defaultPercent),
      onZoomChanged: () => () => undefined,
      ...overrides.ui,
    },
    log: {write: () => undefined, ...overrides.log},
    monitors: {
      get: () => Promise.resolve([]),
      subscribe: () => () => undefined,
      ...overrides.monitors,
    },
    fonts: {
      get: () => Promise.resolve([]),
      snapshot: () =>
        overrides.fonts?.get === undefined
          ? Promise.resolve({families: [], verified: true})
          : overrides.fonts
              .get()
              .then(families => ({families, verified: true})),
      subscribe: () => () => undefined,
      ...overrides.fonts,
    },
    output: {
      previewSource: () => Promise.resolve(null),
      previewControl: () => undefined,
      subscribePreviewFrame: () => () => undefined,
      publishPreview: () => undefined,
      subscribePreviewRelay: () => () => undefined,
      reportPlaybackProblems: () => undefined,
      getPlaybackProblems: () => Promise.resolve([]),
      subscribePlaybackProblems: () => () => undefined,
      retryPlayback: () => undefined,
      reportReady: () => Promise.resolve(false),
      presentTransition: () => undefined,
      reportFrameRate: () => undefined,
      reportHealth: () => undefined,
      getStatus: () => Promise.resolve({}),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      findMonitors: () => undefined,
      showWindow: () => undefined,
      ...overrides.output,
    },
    launch: {
      preparing: () => undefined,
      ready: () => undefined,
      ...overrides.launch,
    },
    service: {
      versions: async () => ({kind: 'failed'}),
      bundle: async () => ({kind: 'cancelled'}),
      get: () => Promise.resolve(null),
      open: () => Promise.resolve({ok: false, error: {reason: 'missing'}}),
      subscribe: () => () => undefined,
      ...overrides.service,
    },
    content: {edit: () => Promise.resolve(NOT_FOUND), ...overrides.content},
    songs: {...emptyDocuments(), ...overrides.songs},
    services: {...emptyDocuments(), ...overrides.services},
    templates: {...emptyDocuments(), ...overrides.templates},
    preferences: {
      get: () => Promise.resolve(defaultPreferences),
      subscribe: () => () => undefined,
      ...overrides.preferences,
    },
    settings: {
      previewLabelColor: () => Promise.resolve(true),
      subscribeLabelColorPreview: () => () => undefined,
      get: request => {
        const document = EMPTY_SHOW_SETTINGS.get(request.name);
        return document === undefined
          ? Promise.reject(new Error('mockLlpApi has no settings documents'))
          : Promise.resolve(document);
      },
      edit: () => Promise.resolve(NOT_FOUND),
      subscribe: () => () => undefined,
      ...overrides.settings,
    },
    media: {
      pathForFile: () => '',
      get: () => Promise.resolve(EMPTY_MEDIA),
      edit: () => Promise.resolve(NOT_FOUND),
      import: () => Promise.resolve({ok: true, value: []}),
      subscribe: () => () => undefined,
      subscribeImports: () => () => undefined,
      subscribeThumbnailWork: () => () => undefined,
      missing: () => Promise.resolve([]),
      subscribeMissing: () => () => undefined,
      stamps: () => Promise.resolve({}),
      subscribeStamps: () => () => undefined,
      check: () => undefined,
      refresh: () => Promise.resolve(true as const),
      revealFolder: () => undefined,
      reveal: () => undefined,
      ...overrides.media,
    },
    library: {
      versions: async () => ({kind: 'failed'}),
      scan: () => Promise.resolve('done'),
      folders: () => Promise.resolve([]),
      subscribeFolders: () => () => undefined,
      showSong: () => Promise.resolve(null),
      revealSong: () => undefined,
      search: ({query}) => Promise.resolve({query, matches: []}),
      ...overrides.library,
    },
    textImport: {
      clipboardAvailable: () => Promise.resolve(false),
      read: () => Promise.resolve({ok: true, value: null}),
      preview: () =>
        Promise.resolve({
          ok: false,
          error: {reason: 'empty', message: 'mockLlpApi has no text'},
        }),
      subscribeReading: () => () => undefined,
      ...overrides.textImport,
    },
    recovery: {
      summary: () => Promise.resolve(null),
      apply: () =>
        Promise.resolve({
          ok: false,
          error: {
            reason: 'unavailable',
            message: 'mockLlpApi has no recovery record',
          },
        }),
      startFresh: () => Promise.resolve({ok: true, value: null}),
      ...overrides.recovery,
    },
    locations: {
      get: () =>
        Promise.resolve({
          songs: {path: String.raw`C:\data\Songs`, pending: false},
          media: {path: String.raw`C:\data\Media`, pending: false},
          backup: {path: String.raw`C:\data\Backups`, pending: false},
          lastBackup: null,
          backingUp: false,
        }),
      subscribe: () => () => undefined,
      choose: () => Promise.resolve({ok: false, error: {reason: 'canceled'}}),
      backUpNow: () => Promise.resolve({ok: true, value: undefined}),
      ...overrides.locations,
    },
  };
}

const NOT_FOUND: EditResult = {
  ok: false,
  error: {
    reason: 'not-found',
    message: 'mockLlpApi has no data',
  },
};

const EMPTY_MEDIA: MediaDocument = {
  name: 'media',
  revision: 1,
  access: 'editable',
  value: {
    format: 'llmedia',
    schemaVersion: 1,
    items: [],
    playlists: [],
    audioPlaylists: [],
  },
};

function emptyDocuments<TEntry, TDocument, TChange>(): DocumentApi<
  TEntry,
  TDocument,
  TChange
> {
  return {
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(null),
    subscribeList: () => () => undefined,
    subscribe: () => () => undefined,
  };
}
