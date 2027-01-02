import {describe, expect, it} from 'vitest';
import {
  AUDIO_DEVICE_LIMIT,
  DEFAULT_AUDIO_DEVICE,
  defaultPreferences,
  parsePreferences,
  parsePreferencesValue,
  serializePreferences,
  withPreferenceDefaults,
} from '@core/schema/app/preferences';
import {
  expectInvalidField,
  expectRoundTrip,
  expectSuccess,
} from '@fixtures/core/schema/testHelpers';

const codec = {parse: parsePreferences, serialize: serializePreferences};
const HEADER = {format: 'llsettings.preferences', schemaVersion: 1} as const;

function parse(json: unknown) {
  return expectSuccess(
    parsePreferences(JSON.stringify(json), 'preferences.json'),
  ).data;
}

describe('parsePreferences', () => {
  it.each(['developerMode', 'pluginDeveloperMode'])(
    'defaults %s off and accepts only booleans',
    field => {
      expect(withPreferenceDefaults(parse(HEADER)).general).toMatchObject({
        [field]: false,
      });
      expectRoundTrip(codec, {...HEADER, general: {[field]: true}});
      expectInvalidField(
        codec,
        {...HEADER, general: {[field]: 'true'}},
        'general.' + field,
      );
    },
  );
  it('fills missing screen defaults independently and preserves selected kinds', () => {
    const stored = parse({
      ...HEADER,
      show: {targetDefaults: {message: ['stage']}},
    });
    expect(withPreferenceDefaults(stored).show.targetDefaults).toEqual({
      message: ['stage'],
      graphic: ['audience', 'broadcast'],
      macro: ['audience', 'stage', 'broadcast'],
    });
  });

  it.each(
    [
      [],
      ['other'],
      ['stage', 'stage'],
      ['audience', 'stage', 'broadcast', 'stage'],
    ].map(kinds => ({kinds})),
  )('rejects invalid screen defaults %j', ({kinds}) => {
    expect(
      parsePreferencesValue({
        ...HEADER,
        show: {targetDefaults: {graphic: kinds}},
      }).ok,
    ).toBe(false);
  });

  it('defaults the clock to the toolbar and validates both positions', () => {
    expect(withPreferenceDefaults(parse(HEADER)).general.clockPosition).toBe(
      'toolbar',
    );
    for (const clockPosition of ['toolbar', 'bottom'] as const) {
      const stored = {...HEADER, general: {clockPosition}};
      expectRoundTrip(codec, stored);
      expect(withPreferenceDefaults(parse(stored)).general.clockPosition).toBe(
        clockPosition,
      );
    }
    expectInvalidField(
      codec,
      {...HEADER, general: {clockPosition: 'hidden'}},
      'general.clockPosition',
    );
  });

  it('defaults the remote interface on and preserves an explicit opt-out', () => {
    expect(defaultPreferences.remote).toEqual({enabled: true, port: 52301});
    expect(withPreferenceDefaults(parse(HEADER)).remote).toEqual({
      enabled: true,
      port: 52301,
    });
    expect(
      withPreferenceDefaults(parse({...HEADER, remote: {port: 53421}})).remote,
    ).toEqual({enabled: true, port: 53421});
    const disabled = {...HEADER, remote: {enabled: false}};
    expectRoundTrip(codec, disabled);
    expect(withPreferenceDefaults(parse(disabled)).remote).toEqual({
      enabled: false,
      port: 52301,
    });
  });

  it('validates remote settings and bounds the port', () => {
    expectRoundTrip(codec, {...HEADER, remote: {enabled: true, port: 1024}});
    expectRoundTrip(codec, {...HEADER, remote: {enabled: true, port: 65535}});
    expectInvalidField(
      codec,
      {...HEADER, remote: {enabled: 'yes'}},
      'remote.enabled',
    );
    for (const port of [1023, 65536]) {
      const loaded = expectSuccess(
        parsePreferences(
          JSON.stringify({...HEADER, remote: {port}}),
          'preferences.json',
        ),
      );
      expect(loaded.dropped.map(value => value.field)).toContain('remote.port');
      expect(withPreferenceDefaults(loaded.data).remote.port).toBe(52301);
      expect(
        serializePreferences({...HEADER, remote: {port}}, 'preferences.json')
          .ok,
      ).toBe(false);
    }
  });
  it('defaults and validates the startup maximization choice', () => {
    expect(withPreferenceDefaults(parse(HEADER)).general.startMaximized).toBe(
      true,
    );
    const stored = {...HEADER, general: {startMaximized: false}};
    expectRoundTrip(codec, stored);
    expect(withPreferenceDefaults(parse(stored)).general.startMaximized).toBe(
      false,
    );
    expectInvalidField(
      codec,
      {...HEADER, general: {startMaximized: 'false'}},
      'general.startMaximized',
    );
  });

  it('uses bounded per-kind defaults and preserves custom choices', () => {
    const defaults = withPreferenceDefaults(parse(HEADER)).show.slideDefaults;
    expect(defaults.songTitle).toEqual({kind: 'wipe', dir: 'left', sec: 4});
    expect(defaults.song.kind).toBe('none');
    expect(defaults.blank.kind).toBe('none');
    expect(defaults.ad.kind).toBe('none');
    expect(defaults.section).toEqual({kind: 'wipe', dir: 'left', sec: 1});
    expect(defaults.sermonTitle).toEqual({kind: 'wipe', dir: 'left', sec: 1});
    for (const kind of ['creed', 'prayer', 'bible'] as const) {
      expect(defaults[kind]).toEqual({kind: 'wipe', dir: 'left', sec: 0.7});
    }
    const custom = {
      ...HEADER,
      show: {slideDefaults: {bible: {kind: 'dissolve', sec: 2}}},
    };
    expectRoundTrip(codec, custom);
    expect(
      withPreferenceDefaults(parse(custom)).show.slideDefaults.bible,
    ).toEqual({kind: 'dissolve', sec: 2});
    expect(
      withPreferenceDefaults(parse(custom)).show.slideDefaults.section,
    ).toEqual(defaults.section);
    expectInvalidField(
      codec,
      {...HEADER, show: {slideDefaults: {bible: {kind: 'wipe', sec: 20}}}},
      'show.slideDefaults.bible.sec',
    );
  });
  it('defaults Bible review on and round-trips an explicit false without dropping unknown fields', () => {
    expect(
      withPreferenceDefaults(parse(HEADER)).bible.splitEditorAutoOpen,
    ).toBe(true);
    const stored = {
      ...HEADER,
      bible: {splitEditorAutoOpen: false, future: 'keep'},
    };
    expectRoundTrip(codec, stored);
    expect(
      withPreferenceDefaults(parse(stored)).bible.splitEditorAutoOpen,
    ).toBe(false);
    expectInvalidField(
      codec,
      {...HEADER, bible: {splitEditorAutoOpen: 'false'}},
      'bible.splitEditorAutoOpen',
    );
  });
  it('reads a file with only the header', () => {
    expectRoundTrip(codec, HEADER);
  });

  it('writes and reads back the full defaults', () => {
    const text = expectSuccess(
      serializePreferences(defaultPreferences, 'preferences.json'),
    );

    expect(parse(JSON.parse(text))).toEqual(defaultPreferences);
  });

  it('keeps unknown fields at every level', () => {
    expectRoundTrip(codec, {
      ...HEADER,
      theme: 'dark',
      backup: {auto: false, location: 'E:'},
      import: {txt: {split: 'symbol', symbol: '#'}, pptx: {notes: true}},
    });
  });

  it.each([
    ['a backup group that is an array', {backup: []}, 'backup'],
    [
      'an unknown text encoding',
      {import: {txt: {encoding: 'euc-kr'}}},
      'import.txt.encoding',
    ],
  ])('rejects %s', (_name, change, field) => {
    expectInvalidField(codec, {...HEADER, ...change}, field);
  });
});

describe('the ranges of 환경설정', () => {
  it.each([
    ['zero minutes', {backupIntervalMinutes: 0}, 'backupIntervalMinutes'],
    [
      'fractional minutes',
      {backupIntervalMinutes: 1.5},
      'backupIntervalMinutes',
    ],
    ['61 minutes', {backupIntervalMinutes: 61}, 'backupIntervalMinutes'],
    ['zero recovery copies', {backupCopies: 0}, 'backupCopies'],
    ['101 recovery copies', {backupCopies: 101}, 'backupCopies'],
    ['366 kept backups', {backup: {auto: false, keep: 366}}, 'backup.keep'],
  ])('drops %s alone and keeps the rest', (_name, change, field) => {
    const loaded = expectSuccess(
      parsePreferences(
        JSON.stringify({...HEADER, showOnLaunch: true, ...change}),
        'preferences.json',
      ),
    );

    expect(loaded.dropped).toEqual([expect.objectContaining({field})]);
    expect(loaded.data.showOnLaunch).toBe(true);
    expect(withPreferenceDefaults(loaded.data)).toMatchObject({
      backupIntervalMinutes: 10,
      backupCopies: 30,
      backup: {keep: defaultPreferences.backup.keep},
    });
  });

  it('defaults the interval without changing a saved count', () => {
    expect(withPreferenceDefaults({...HEADER, backupCopies: 10})).toMatchObject(
      {
        backupIntervalMinutes: 10,
        backupCopies: 10,
      },
    );
  });

  it('accepts both ends of every range', () => {
    for (const ends of [
      {
        backupIntervalMinutes: 1,
        backupCopies: 3,
        backup: {keep: 1},
      },
      {
        backupIntervalMinutes: 60,
        backupCopies: 100,
        backup: {keep: 365},
      },
    ]) {
      const loaded = expectSuccess(
        parsePreferences(JSON.stringify({...HEADER, ...ends}), 'p.json'),
      );

      expect(loaded.dropped).toEqual([]);
      expect(loaded.data).toMatchObject(ends);
    }
  });

  it('keeps unknown fields named like Object members, at every level', () => {
    const json: unknown = JSON.parse(
      JSON.stringify({
        ...HEADER,
        constructor: 'root',
        toString: 1,
        backup: {keep: 5, constructor: true, hasOwnProperty: 'x'},
        bible: {maxLines: 4, toString: ['a'], valueOf: null},
      }).replace('"toString":1', '"toString":1,"__proto__":{"a":1}'),
    );

    expectRoundTrip(codec, json);
  });

  it('refuses to write a count outside its range', () => {
    const written = serializePreferences(
      {...defaultPreferences, backupCopies: 101},
      'preferences.json',
    );

    expect(written.ok ? null : written.error.field).toBe('backupCopies');
  });
});

describe('continuous grid preference', () => {
  it('defaults off and is independent of last-slide navigation', () => {
    expect(withPreferenceDefaults(parse(HEADER)).show.continuousGrid).toBe(
      false,
    );
    const value = withPreferenceDefaults(
      parse({...HEADER, show: {continuousGrid: true, atLastSlide: 'stop'}}),
    );
    expect(value.show).toMatchObject({
      continuousGrid: true,
      atLastSlide: 'stop',
    });
  });
});

describe('withPreferenceDefaults', () => {
  it.each([
    [{}, false],
    [{show: {}}, false],
    [{show: {dimPastItems: false}}, false],
    [{show: {dimPastItems: true}}, true],
  ] as const)('defaults past-row dimming to off: %j', (fields, expected) => {
    const config = {...HEADER, ...fields};
    expectRoundTrip(codec, config);
    expect(withPreferenceDefaults(parse(config)).show.dimPastItems).toBe(
      expected,
    );
  });
  it.each([
    [{}, 'stop'],
    [{show: {}}, 'stop'],
    [{show: {atLastSlide: 'stop'}}, 'stop'],
    [{show: {atLastSlide: 'nextItem'}}, 'nextItem'],
  ] as const)(
    'defaults what next does on the last slide to stop: %j',
    (fields, expected) => {
      const stored = parse({...HEADER, ...fields});
      expect(withPreferenceDefaults(stored).show.atLastSlide).toBe(expected);
    },
  );

  it('preserves unknown show fields in storage and after normalization', () => {
    const config = {...HEADER, show: {future: {enabled: true}}};
    expectRoundTrip(codec, config);
    expect(withPreferenceDefaults(parse(config))).toMatchObject({
      show: {atLastSlide: 'stop', future: {enabled: true}},
    });
  });

  it('fills a file with only the header with every default', () => {
    expect(withPreferenceDefaults(parse(HEADER))).toEqual(defaultPreferences);
  });

  it('keeps stored values and fills the rest of each group', () => {
    const stored = parse({
      ...HEADER,
      showOnLaunch: true,
      backup: {keep: 5},
      import: {txt: {firstLine: 'lyrics'}},
    });

    const preferences = withPreferenceDefaults(stored);

    expect(preferences.showOnLaunch).toBe(true);
    expect(preferences.backup).toEqual({auto: true, keep: 5});
    expect(preferences.import.txt).toEqual({
      ...defaultPreferences.import.txt,
      firstLine: 'lyrics',
    });
    expect(preferences.bible).toEqual(defaultPreferences.bible);
  });

  it('keeps unknown fields of the stored file', () => {
    const stored = parse({...HEADER, theme: 'dark', import: {pptx: {a: 1}}});

    expect(withPreferenceDefaults(stored)).toMatchObject({
      theme: 'dark',
      import: {pptx: {a: 1}},
    });
  });
});

describe('preferences read boundary', () => {
  it('keeps unknown media fields', () => {
    const value = {...HEADER, media: {future: {enabled: true}}};
    expectRoundTrip(codec, value);
    expect(expectSuccess(parsePreferencesValue(value)).media).toMatchObject(
      value.media,
    );
    expect(
      withPreferenceDefaults(parse({...HEADER, media: {future: 'invented'}})),
    ).toHaveProperty('media', expect.objectContaining({future: 'invented'}));
  });
  it('defaults launching with Windows off and keeps an explicit choice and unknown general fields', () => {
    expect(
      expectSuccess(parsePreferencesValue(HEADER)).general.launchAtLogin,
    ).toBe(false);
    const value = {...HEADER, general: {launchAtLogin: true, future: 1}};
    expectRoundTrip(codec, value);
    expect(expectSuccess(parsePreferencesValue(value)).general).toMatchObject(
      value.general,
    );
    expect(
      parsePreferencesValue({...HEADER, general: {launchAtLogin: 'yes'}}).ok,
    ).toBe(false);
  });

  it('defaults the new media choices to 반복, 채우기, and sound off and fills the missing ones', () => {
    expect(expectSuccess(parsePreferencesValue(HEADER)).media.defaults).toEqual(
      {end: 'loop', fit: 'fill', audio: false},
    );
    const value = {...HEADER, media: {defaults: {fit: 'stretch', audio: true}}};
    expectRoundTrip(codec, value);
    expect(expectSuccess(parsePreferencesValue(value)).media.defaults).toEqual({
      end: 'loop',
      fit: 'stretch',
      audio: true,
    });
  });

  it.each([{end: 'pause'}, {fit: 'crop'}, {audio: 'on'}])(
    'rejects a new media choice that is not one of its choices: %j',
    defaults => {
      expect(parsePreferencesValue({...HEADER, media: {defaults}}).ok).toBe(
        false,
      );
    },
  );

  it('returns a normalized value for a valid sparse file-shaped reply', () => {
    expect(expectSuccess(parsePreferencesValue(HEADER))).toEqual(
      defaultPreferences,
    );
  });

  it.each([
    null,
    [],
    {},
    {...HEADER, show: []},
    {...HEADER, show: {atLastSlide: 'next'}},
    {...HEADER, show: {atLastSlide: true}},
    {...HEADER, show: {atLastSlide: null}},
    {...HEADER, show: {dimPastItems: 'true'}},
    {...HEADER, show: {dimPastItems: 1}},
    {...HEADER, show: {dimPastItems: null}},
  ])('rejects malformed preferences %j', value => {
    expect(parsePreferencesValue(value).ok).toBe(false);
  });
});

describe('audio output choices', () => {
  const DEVICE = {id: 'hall-1', label: 'Mixer (USB)'};

  it('starts both choices on the Windows default device', () => {
    const preferences = expectSuccess(parsePreferencesValue(HEADER));
    expect(preferences.media.audioOutput).toEqual(DEFAULT_AUDIO_DEVICE);
    expect(preferences.media.previewOutput).toEqual(DEFAULT_AUDIO_DEVICE);
    expect(DEFAULT_AUDIO_DEVICE).toEqual({id: '', label: ''});
  });

  it('keeps both stored choices and unknown fields', () => {
    const value = {
      ...HEADER,
      media: {
        audioOutput: DEVICE,
        previewOutput: {id: '', label: 'Windows 기본 장치'},
        future: 1,
      },
    };
    expectRoundTrip(codec, value);
    expect(expectSuccess(parsePreferencesValue(value)).media).toMatchObject(
      value.media,
    );
  });

  it('fills the other choice with its default when only one is stored', () => {
    const media = expectSuccess(
      parsePreferencesValue({...HEADER, media: {audioOutput: DEVICE}}),
    ).media;
    expect(media.audioOutput).toEqual(DEVICE);
    expect(media.previewOutput).toEqual(DEFAULT_AUDIO_DEVICE);
  });

  it('accepts an id and a label up to the cap', () => {
    const long = 'x'.repeat(AUDIO_DEVICE_LIMIT);
    expectRoundTrip(codec, {
      ...HEADER,
      media: {audioOutput: {id: long, label: long}},
    });
  });

  it.each([
    [
      'an id over the cap',
      {id: 'x'.repeat(AUDIO_DEVICE_LIMIT + 1), label: 'a'},
      'id',
    ],
    [
      'a label over the cap',
      {id: 'a', label: 'x'.repeat(AUDIO_DEVICE_LIMIT + 1)},
      'label',
    ],
    ['a choice without a label', {id: 'a'}, 'label'],
    ['an id that is not text', {id: 3, label: 'a'}, 'id'],
  ])('rejects %s', (_name, audioOutput, field) => {
    expectInvalidField(
      codec,
      {...HEADER, media: {audioOutput}},
      `media.audioOutput.${field}`,
    );
  });
});

describe('removed preference fields', () => {
  it('preserves old fields without validating them', () => {
    expectRoundTrip(codec, {
      ...HEADER,
      output: {transition: {between: {kind: 'old'}, media: {seconds: 10}}},
      bible: {sourcePosition: 'topLeft', defaults: {split: 'fit'}},
    });
  });
});

describe('오디오 times', () => {
  it('starts at 0.5 s and 3 s', () => {
    expect(expectSuccess(parsePreferencesValue(HEADER)).show.audio).toEqual({
      transitionSeconds: 0.5,
      fadeOutSeconds: 3,
    });
  });

  it.each([
    ['transitionSeconds', 0],
    ['transitionSeconds', 5],
    ['fadeOutSeconds', 0.5],
    ['fadeOutSeconds', 10],
  ])('accepts %s %s and keeps unknown fields', (key, seconds) => {
    expectRoundTrip(codec, {
      ...HEADER,
      show: {audio: {[key]: seconds, future: 1}},
    });
  });

  it.each([
    ['transitionSeconds', -0.1, 0.5],
    ['transitionSeconds', 5.1, 0.5],
    ['fadeOutSeconds', 0.4, 3],
    ['fadeOutSeconds', 10.5, 3],
  ])('drops %s %s on read and falls back to %s', (key, seconds, fallback) => {
    const loaded = parse({...HEADER, show: {audio: {[key]: seconds}}});
    expect(
      withPreferenceDefaults(loaded).show.audio[
        key === 'transitionSeconds' ? 'transitionSeconds' : 'fadeOutSeconds'
      ],
    ).toBe(fallback);
  });

  it('refuses to write a time out of range', () => {
    const written = serializePreferences(
      {
        ...defaultPreferences,
        show: {audio: {fadeOutSeconds: 11}},
      },
      'preferences.json',
    );
    expect(written.ok).toBe(false);
  });
});

describe('the fields 환경설정 no longer has', () => {
  const REMOVED = [
    'language',
    'onLaunch',
    'hardwareAcceleration',
    'previewFps',
    'preventSleep',
    'alwaysOnTop',
    'onDisconnect',
  ] as const;

  it('leaves them out of the defaults and out of a read file', () => {
    for (const name of REMOVED) {
      expect(defaultPreferences).not.toHaveProperty(name);
      expect(defaultPreferences.show).not.toHaveProperty(name);
    }
    expect(defaultPreferences.bible).not.toHaveProperty('maxLines');
    expect(defaultPreferences.show).not.toHaveProperty('showClearUndoButton');
    expect(withPreferenceDefaults(parse(HEADER))).toEqual(defaultPreferences);
  });

  it('no longer checks a value stored under a removed name', () => {
    const loaded = expectSuccess(
      parsePreferences(
        JSON.stringify({...HEADER, language: 'en', previewFps: 24}),
        'p.json',
      ),
    );
    expect(loaded.dropped).toEqual([]);
  });
});

describe('성경 새 구절 defaults', () => {
  it('keeps stored defaults, fills the rest, and keeps unknown fields', () => {
    const value = {
      ...HEADER,
      bible: {
        defaults: {split: 'fit', reference: 'last', future: 1},
      },
    };
    expectRoundTrip(codec, value);
    const bible = expectSuccess(parsePreferencesValue(value)).bible;
    expect(bible.defaults).toEqual({
      split: 'fit',
      reference: 'last',
      verseNumbers: true,
      future: 1,
    });
  });
});
