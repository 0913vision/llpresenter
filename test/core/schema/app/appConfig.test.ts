import {describe, expect, it} from 'vitest';
import {parseAppConfig, serializeAppConfig} from '@core/schema/app/appConfig';
import {MAX_PLUGINS} from '@core/schema/plugins/manifest';
import {expectFailure, expectSuccess} from '@fixtures/core/schema/testHelpers';

const FILE = 'C:\\data\\app.json';
const SERVICE_ID = 'a41e0c52-7e1f-4a2b-8c3d-4e5f60718293';
const SCREEN_ID = '9e8d7c6b-5a49-4382-b170-6f5e4d3c2b1a';
const COLLECTION_ID = '1a2b3c4d-5e6f-4a0b-9c1d-2e3f4a5b6c7d';

function fullConfig() {
  return {
    format: 'llapp',
    schemaVersion: 1,
    dataRoot: 'C:\\data\\LoveLight',
    songsPath: '',
    mediaPath: 'E:\\data\\media',
    backupPath: '',
    lastServiceId: SERVICE_ID,
    layout: {
      narrow: {left: 220, right: 360, thumbnailScalePercent: 123},
      normal: {left: 312.5, right: 480, leftCollapsed: true},
      wide: {},
    },
    previewBig: SCREEN_ID,
    previewBigVisible: false,
    macroView: 'grid',
    macroCollection: COLLECTION_ID,
    mediaStrip: true,
    mediaImportFolder: 'C:\\data\\imports',
    lastBackupAt: '2026-10-24T09:00:00+09:00',
  };
}

function parse(json: unknown) {
  return parseAppConfig(JSON.stringify(json), FILE);
}

const pluginWindow = {
  id: 'clock',
  x: -500,
  y: 40,
  width: 480,
  height: 343,
  maximized: false,
};

it('round trips independent plugin placements and their future fields', () => {
  const pluginWindows = [
    {...pluginWindow, alwaysOnTop: true, futureField: true},
    {...pluginWindow, id: 'timer', x: 500, alwaysOnTop: false},
  ];
  const loaded = expectSuccess(parse({...fullConfig(), pluginWindows}));
  const saved = expectSuccess(serializeAppConfig(loaded.data, FILE));
  expect(expectSuccess(parseAppConfig(saved, FILE)).data.pluginWindows).toEqual(
    pluginWindows,
  );
});

it.each(
  [
    [{...pluginWindow, id: 'host'}],
    [{...pluginWindow, width: 0}],
    [{...pluginWindow, alwaysOnTop: 'true'}],
    [pluginWindow, pluginWindow],
    Array.from({length: MAX_PLUGINS + 1}, (_, index) => ({
      ...pluginWindow,
      id: `plugin-${index}`,
    })),
  ].map(pluginWindows => ({pluginWindows})),
)(
  'rejects invalid plugin window placement lists ($pluginWindows.length entries)',
  ({pluginWindows}) => {
    expectFailure(parse({...fullConfig(), pluginWindows}));
  },
);

describe('parseAppConfig', () => {
  it('loads the saved layout of 0.262.0 with retired fit fields', () => {
    const config = fullConfig();
    const layout = {
      ...config.layout,
      normal: {
        ...config.layout.normal,
        thumbnailScalePercent: 108,
        detailsSlideScalePercent: 70,
        editorSlideScalePercent: 123,
        editorSlideView: 'grid',
        thumbnailFitColumns: 4,
        detailsSlideFitColumns: null,
        editorSlideFitColumns: 5,
      },
    };
    expect(expectSuccess(parse({...config, layout})).data.layout).toEqual(
      layout,
    );
  });

  it('retains slide notes window bounds on a monitor left of the primary', () => {
    const notesWindow = {
      x: -650,
      y: 30,
      width: 480,
      height: 360,
      maximized: false,
      alwaysOnTop: true,
    };
    const loaded = expectSuccess(parse({...fullConfig(), notesWindow}));
    const serialized = expectSuccess(serializeAppConfig(loaded.data, FILE));
    expect(
      expectSuccess(parseAppConfig(serialized, FILE)).data.notesWindow,
    ).toEqual(notesWindow);
    expectFailure(
      parse({...fullConfig(), notesWindow: {...notesWindow, alwaysOnTop: 1}}),
    );
  });

  it('round trips the notes pane height and collapse state', () => {
    const config = {
      ...fullConfig(),
      notesPaneCollapsed: true,
      layout: {normal: {rows: {'prep.notes': 224}}},
    };
    const loaded = expectSuccess(parse(config));
    const serialized = expectSuccess(serializeAppConfig(loaded.data, FILE));
    const saved = expectSuccess(parseAppConfig(serialized, FILE)).data;
    expect(saved.notesPaneCollapsed).toBe(true);
    expect(saved.layout?.normal?.rows?.['prep.notes']).toBe(224);
    expectFailure(parse({...config, notesPaneCollapsed: 'collapsed'}));
  });

  it('rejects an invalid slide notes window size', () => {
    expectFailure(
      parse({
        ...fullConfig(),
        notesWindow: {x: 10, y: 20, width: -1, height: 360, maximized: false},
      }),
    );
  });

  it.each([680, 0])(
    'loads a 0.263.0 config with a retired template help window width of %i',
    width => {
      const config = {
        ...fullConfig(),
        youtubeTemplateHelpWindow: {
          x: -650,
          y: 30,
          width,
          height: 780,
          maximized: false,
        },
      };
      const loaded = expectSuccess(parse(config));
      expect(loaded.data).toEqual(config);
      expect(
        JSON.parse(expectSuccess(serializeAppConfig(loaded.data, FILE))),
      ).toEqual(config);
    },
  );

  it('round trips remembered panel heights while preserving future row fields', () => {
    const rows = {'media.bin': 220, 'show.preview': 280, 'future.panel': 7};
    const loaded = expectSuccess(
      parse({...fullConfig(), layout: {normal: {rows}}}),
    );
    expect(loaded.data.layout?.normal?.rows).toEqual(rows);
    const serialized = expectSuccess(serializeAppConfig(loaded.data, FILE));
    expect(
      expectSuccess(parseAppConfig(serialized, FILE)).data.layout?.normal?.rows,
    ).toEqual(rows);
  });
  it('round trips the screen settings window placement', () => {
    const screensWindow = {
      x: -1400,
      y: 20,
      width: 1400,
      height: 800,
      maximized: false,
    };
    const loaded = expectSuccess(parse({...fullConfig(), screensWindow}));
    expect(loaded.data.screensWindow).toEqual(screensWindow);
    expect(expectSuccess(serializeAppConfig(loaded.data, FILE))).toContain(
      'screensWindow',
    );
  });

  it.each([
    {x: 'left'},
    {width: 0},
    {height: 40000},
    {y: Infinity},
    {maximized: 'yes'},
  ])('rejects an invalid screen window placement %j', change => {
    expectFailure(
      parse({
        ...fullConfig(),
        screensWindow: {
          x: 0,
          y: 0,
          width: 1400,
          height: 800,
          maximized: false,
          ...change,
        },
      }),
    );
  });
  it('keeps an old song editor placement and other fields when loading', () => {
    const songEditorWindow = {
      x: 10,
      y: 20,
      width: 900,
      height: 700,
      maximized: false,
      future: 'kept',
    };
    const original = {...fullConfig(), songEditorWindow, prepMedia: true};
    const loaded = expectSuccess(parse(original));
    expect(loaded.data).toMatchObject(original);
    const serialized = expectSuccess(serializeAppConfig(loaded.data, FILE));
    expect(expectSuccess(parseAppConfig(serialized, FILE)).data).toMatchObject(
      original,
    );
  });

  it.each([null, 42, {}, []])(
    'rejects an invalid import folder %j',
    mediaImportFolder => {
      expect(
        expectFailure(parse({...fullConfig(), mediaImportFolder})),
      ).toMatchObject({field: 'mediaImportFolder'});
    },
  );

  it('opens the first 진행 도구 tab for a remembered tab the app no longer has, as 무대, and keeps the rest of the file', () => {
    const config = expectSuccess(
      parse({...fullConfig(), showToolTab: 'stage'}),
    ).data;
    expect(config.showToolTab).toBe('message');
    expect(config.mediaPath).toBe(fullConfig().mediaPath);
  });

  it('reads a file with every field', () => {
    expect(expectSuccess(parse(fullConfig())).data).toEqual(fullConfig());
  });

  it('defaults an invalid broadcast description height without losing other settings', () => {
    const config = expectSuccess(
      parse({...fullConfig(), broadcastDescriptionHeight: 'large'}),
    ).data;
    expect(config).toEqual({...fullConfig(), broadcastDescriptionHeight: 260});
  });

  it('defaults an invalid Kakao message height without losing the description height', () => {
    const config = expectSuccess(
      parse({
        ...fullConfig(),
        broadcastDescriptionHeight: 190,
        kakaoMessageHeight: 'large',
      }),
    ).data;
    expect(config).toEqual({
      ...fullConfig(),
      broadcastDescriptionHeight: 190,
      kakaoMessageHeight: undefined,
    });
  });

  it('reads a new file with only the header', () => {
    const config = {format: 'llapp', schemaVersion: 1};

    expect(expectSuccess(parse(config)).data).toEqual(config);
  });

  it('round-trips a layout without adding a scale', () => {
    const config = {
      format: 'llapp',
      schemaVersion: 1,
      layout: {narrow: {}, normal: {left: 300, right: 500}, wide: {}},
    };
    const loaded = expectSuccess(parse(config));

    expect(loaded.data).toEqual(config);
    expect(
      JSON.parse(expectSuccess(serializeAppConfig(loaded.data, FILE))),
    ).toEqual(config);
  });

  it.each([50, 100, 123, 200, 1, 201, 999])(
    'preserves a positive scale of %i for the shell to clamp on read',
    thumbnailScalePercent => {
      const config = {
        ...fullConfig(),
        layout: Object.fromEntries(
          ['narrow', 'normal', 'wide'].map(sizeClass => [
            sizeClass,
            {thumbnailScalePercent, future: {enabled: true}},
          ]),
        ),
      };
      const loaded = expectSuccess(parse(config));

      expect(loaded.data).toEqual(config);
      expect(
        JSON.parse(expectSuccess(serializeAppConfig(loaded.data, FILE))),
      ).toEqual(config);
    },
  );

  it.each([0, -1, 50.5, '100', null])(
    'rejects an invalid stored thumbnail scale %j',
    thumbnailScalePercent => {
      const error = expectFailure(
        parse({
          ...fullConfig(),
          layout: {normal: {thumbnailScalePercent}},
        }),
      );
      expect(error).toMatchObject({
        kind: 'invalid',
        file: FILE,
        field: 'layout.normal.thumbnailScalePercent',
      });
    },
  );

  it('keeps unknown fields in the file and in each size class', () => {
    const config = fullConfig();
    const withUnknown = {
      ...config,
      window: {x: 0, y: 0},
      layout: {...config.layout, narrow: {left: 200, collapsed: true}},
    };

    const loaded = expectSuccess(parse(withUnknown));
    const text = expectSuccess(serializeAppConfig(loaded.data, FILE));

    expect(JSON.parse(text)).toEqual(withUnknown);
  });

  it.each([
    ['a layout that is an array', {layout: []}, 'layout'],
    ['a size class that is an array', {layout: {normal: []}}, 'layout.normal'],
    ['a negative width', {layout: {normal: {left: -1}}}, 'layout.normal.left'],
    [
      'a width that is text',
      {layout: {wide: {right: '480'}}},
      'layout.wide.right',
    ],
    [
      'a screen name for the large preview',
      {previewBig: '회중 화면'},
      'previewBig',
    ],
    [
      'an invalid preview visibility',
      {previewBigVisible: 'yes'},
      'previewBigVisible',
    ],
    ['an unknown macro view', {macroView: 'tiles'}, 'macroView'],
    [
      'a backup time without an offset',
      {lastBackupAt: '2026-10-24T09:00:00'},
      'lastBackupAt',
    ],
    ['a folder that is not text', {dataRoot: null}, 'dataRoot'],
  ])('rejects %s', (_name, change, field) => {
    const error = expectFailure(parse({...fullConfig(), ...change}));

    expect(error).toMatchObject({kind: 'invalid', file: FILE, field});
  });
});

it.each(['true', 0, null, [], {}])(
  'rejects an invalid stored sidebar state %j',
  leftCollapsed => {
    const error = expectFailure(
      parse({...fullConfig(), layout: {narrow: {leftCollapsed}}}),
    );
    expect(error).toMatchObject({field: 'layout.narrow.leftCollapsed'});
  },
);

it.each([
  ['show', 'show'],
  ['serviceOrder', 'general'],
  ['unknown', 'general'],
])(
  'opens the saved page %s as %s and keeps the other settings',
  (preferencesPage, expected) => {
    const config = fullConfig();
    const loaded = expectSuccess(parse({...config, preferencesPage}));
    expect(loaded.data.preferencesPage).toBe(expected);
    expect(loaded.data.dataRoot).toBe(config.dataRoot);
  },
);
