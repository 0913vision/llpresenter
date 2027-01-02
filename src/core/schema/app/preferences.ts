import {folderSortsSchema} from '../songs/libraryFolders';
import {SCREEN_KIND_ORDER} from '../screens/screens';
import type {ScreenKind} from '../screens/theme';
import * as v from 'valibot';
import {isRecord} from '@core/common/guards';
import type {Result} from '@core/common/result';
import {
  checkPart,
  parseFile,
  serializeFile,
  type DroppedValue,
  type FileError,
  type FileFormat,
  type LoadedFile,
  type PrunedContent,
  type ReadonlyKnown,
} from '../common/fileFormat';
import type {MigrationStep} from '../common/migration';
import {jsonObject, positiveInteger} from '../common/primitives';
import type {PayloadError} from '../common/payload';
import {pictureFitSchema} from '../media/picturePlace';
import {clearFadeSchema} from '../live/clearFade';
import {
  slideTransitionSchema,
  type SlideTransition,
} from '../slides/slideTransition';
import {youtubeStreamNameSchema} from '../youtube/youtubeIpc';

const screenKinds = v.pipe(
  v.array(v.picklist(SCREEN_KIND_ORDER)),
  v.minLength(1),
  v.maxLength(SCREEN_KIND_ORDER.length),
  v.check(kinds => new Set(kinds).size === kinds.length),
);
const targetDefaultsSchema = jsonObject({
  message: v.exactOptional(screenKinds),
  graphic: v.exactOptional(screenKinds),
  macro: v.exactOptional(screenKinds),
});

/** Screen kinds selected when each creation dialog opens. */
export interface TargetDefaults {
  readonly message: readonly ScreenKind[];
  readonly graphic: readonly ScreenKind[];
  readonly macro: readonly ScreenKind[];
}

const DEFAULT_TARGETS: TargetDefaults = {
  message: SCREEN_KIND_ORDER,
  graphic: ['audience', 'broadcast'],
  macro: SCREEN_KIND_ORDER,
};

const PREFERENCES_FORMAT = 'llsettings.preferences';

/** The counts 환경설정 allows (`docs/spec/10-shortcuts-and-settings.md`). */
export const PREFERENCE_LIMITS = {
  backupIntervalMinutes: {min: 1, max: 60},
  backupCopies: {min: 3, max: 100},
  backupKeep: {min: 1, max: 365},
} as const;

/** The most characters of an audio device id or label that is kept. */
export const AUDIO_DEVICE_LIMIT = 200;

/**
 * The audio output device a choice names: the browser's device id and the
 * label it had when chosen, so a device that comes back under another id is
 * found by its label. An empty id is the Windows default device.
 */
export const audioDeviceSchema = jsonObject({
  id: v.pipe(v.string(), v.maxLength(AUDIO_DEVICE_LIMIT)),
  label: v.pipe(v.string(), v.maxLength(AUDIO_DEVICE_LIMIT)),
});

/** The kinds of slide that have their own default transition in 환경설정. */
export const transitionDefaultKinds = [
  'songTitle',
  'song',
  'blank',
  'ad',
  'section',
  'sermonTitle',
  'creed',
  'prayer',
  'bible',
] as const;
/** One kind of slide that has a default transition. */
export type TransitionDefaultKind = (typeof transitionDefaultKinds)[number];
/** The default transition of every slide kind. */
export type SlideTransitionDefaults = Readonly<
  Record<TransitionDefaultKind, SlideTransition>
>;
/** The default transitions that ship with the app. */
export const defaultSlideTransitions: SlideTransitionDefaults = {
  songTitle: {kind: 'wipe', dir: 'left', sec: 4},
  song: {kind: 'none', sec: 1},
  blank: {kind: 'none', sec: 1},
  ad: {kind: 'none', sec: 1},
  section: {kind: 'wipe', dir: 'left', sec: 1},
  sermonTitle: {kind: 'wipe', dir: 'left', sec: 1},
  creed: {kind: 'wipe', dir: 'left', sec: 0.7},
  prayer: {kind: 'wipe', dir: 'left', sec: 0.7},
  bible: {kind: 'wipe', dir: 'left', sec: 0.7},
};

/** The seconds the 오디오 rows allow (spec 10, 진행 page). */
export const AUDIO_LIMITS = {
  transition: {min: 0, max: 5, step: 0.1},
  fadeOut: {min: 0.5, max: 10, step: 0.5},
} as const;

function secondsWithin({min, max}: {min: number; max: number}) {
  return v.pipe(v.number(), v.finite(), v.minValue(min), v.maxValue(max));
}

interface CountLimits {
  readonly min: number;
  readonly max: number;
}

const optionalBoolean = v.exactOptional(v.boolean());

const mediaDefaultsSchema = jsonObject({
  end: v.exactOptional(v.picklist(['loop', 'stop'])),
  fit: v.exactOptional(pictureFitSchema),
  audio: optionalBoolean,
});
const remotePortSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(1024),
  v.maxValue(65535),
);
const backupIntervalSchema = countWithin(
  PREFERENCE_LIMITS.backupIntervalMinutes,
);
const backupCopiesSchema = countWithin(PREFERENCE_LIMITS.backupCopies);
const backupKeepSchema = countWithin(PREFERENCE_LIMITS.backupKeep);

const topLevelRanges = {
  backupIntervalMinutes: backupIntervalSchema,
  backupCopies: backupCopiesSchema,
};

const groupRanges = {
  backup: {keep: backupKeepSchema},
  remote: {port: remotePortSchema},
};

/** What the next-슬라이드 key does on the last 슬라이드 of an item. */
export const atLastSlideSchema = v.picklist(['stop', 'nextItem']);

/**
 * Where a text file import starts a new slide: at a blank line, at every line
 * break, or at a symbol line.
 */
export const textImportSplitSchema = v.picklist([
  'blankLine',
  'lineBreak',
  'symbol',
]);
/**
 * Whether a text file import takes a bracketed line as the 이름표 of the slide
 * (`bracketLine`) or not (`off`).
 */
export const textImportLabelsSchema = v.picklist(['bracketLine', 'off']);
/**
 * Whether the first line of an imported text file is the song title or the
 * first lyrics line.
 */
export const textImportFirstLineSchema = v.picklist(['title', 'lyrics']);
/**
 * The character encoding of an imported text file: detected from the file or
 * fixed.
 */
export const textImportEncodingSchema = v.picklist(['auto', 'utf-8', 'cp949']);

/**
 * The content of `preferences.json`. Every field is optional, and a missing one
 * has the default of `defaultPreferences`.
 */
export const preferencesSchema = jsonObject({
  format: v.literal(PREFERENCES_FORMAT),
  schemaVersion: positiveInteger,
  libraryFolderSorts: v.exactOptional(folderSortsSchema),
  youtubeStreamId: v.exactOptional(v.pipe(v.string(), v.maxLength(256))),
  youtubeStreamName: v.exactOptional(youtubeStreamNameSchema),
  general: v.exactOptional(
    jsonObject({
      launchAtLogin: optionalBoolean,
      developerMode: optionalBoolean,
      pluginDeveloperMode: optionalBoolean,
      startMaximized: optionalBoolean,
      clockPosition: v.exactOptional(v.picklist(['toolbar', 'bottom'])),
    }),
  ),
  remote: v.exactOptional(
    jsonObject({
      enabled: optionalBoolean,
      port: v.exactOptional(remotePortSchema),
    }),
  ),
  backupIntervalMinutes: v.exactOptional(backupIntervalSchema),
  backupCopies: v.exactOptional(backupCopiesSchema),
  showOnLaunch: optionalBoolean,
  clearKeys: v.exactOptional(
    jsonObject({
      all: v.exactOptional(clearFadeSchema),
      slide: v.exactOptional(clearFadeSchema),
      media: v.exactOptional(clearFadeSchema),
      prop: v.exactOptional(clearFadeSchema),
      audio: v.exactOptional(clearFadeSchema),
      message: v.exactOptional(clearFadeSchema),
    }),
  ),
  show: v.exactOptional(
    jsonObject({
      atLastSlide: v.exactOptional(atLastSlideSchema),
      continuousGrid: v.exactOptional(v.boolean()),
      /** 준비, 끝 제목: a song added to the 예배 순서 also ends with its title. */
      closingSongTitle: v.exactOptional(v.boolean()),
      dimPastItems: v.exactOptional(v.boolean()),
      /** 진행, a double click on an item or a 슬라이드 opens it in 준비. */
      doubleClickPrep: v.exactOptional(v.boolean()),
      targetDefaults: v.exactOptional(targetDefaultsSchema),
      slideDefaults: v.exactOptional(
        jsonObject({
          songTitle: v.exactOptional(slideTransitionSchema),
          song: v.exactOptional(slideTransitionSchema),
          blank: v.exactOptional(slideTransitionSchema),
          ad: v.exactOptional(slideTransitionSchema),
          section: v.exactOptional(slideTransitionSchema),
          sermonTitle: v.exactOptional(slideTransitionSchema),
          creed: v.exactOptional(slideTransitionSchema),
          prayer: v.exactOptional(slideTransitionSchema),
          bible: v.exactOptional(slideTransitionSchema),
        }),
      ),
      audio: v.exactOptional(
        jsonObject({
          transitionSeconds: v.exactOptional(
            secondsWithin(AUDIO_LIMITS.transition),
          ),
          fadeOutSeconds: v.exactOptional(secondsWithin(AUDIO_LIMITS.fadeOut)),
        }),
      ),
    }),
  ),
  backup: v.exactOptional(
    jsonObject({
      auto: optionalBoolean,
      keep: v.exactOptional(backupKeepSchema),
    }),
  ),
  media: v.exactOptional(
    jsonObject({
      defaults: v.exactOptional(mediaDefaultsSchema),
      audioOutput: v.exactOptional(audioDeviceSchema),
      previewOutput: v.exactOptional(audioDeviceSchema),
    }),
  ),
  bible: v.exactOptional(
    jsonObject({
      defaults: v.exactOptional(
        jsonObject({
          verseNumbers: optionalBoolean,
        }),
      ),
      splitEditorAutoOpen: optionalBoolean,
    }),
  ),
  import: v.exactOptional(
    jsonObject({
      txt: v.exactOptional(
        jsonObject({
          split: v.exactOptional(textImportSplitSchema),
          labels: v.exactOptional(textImportLabelsSchema),
          firstLine: v.exactOptional(textImportFirstLineSchema),
          encoding: v.exactOptional(textImportEncodingSchema),
        }),
      ),
    }),
  ),
});

const preferencesMigrations: readonly MigrationStep[] = [];

const preferencesFormat: FileFormat<typeof preferencesSchema> = {
  format: PREFERENCES_FORMAT,
  schema: preferencesSchema,
  migrations: preferencesMigrations,
  prune: dropValuesOutOfRange,
};

/**
 * `preferences.json` as stored: 환경설정, where an absent field means its
 * default. Use {@link withPreferenceDefaults} to read values.
 */
export type PreferencesFile = ReadonlyKnown<
  v.InferOutput<typeof preferencesSchema>
>;

type Complete<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? {readonly [Key in keyof T]-?: Complete<T[Key]>}
    : T;

/** 환경설정 with every field present. */
export type Preferences = Omit<
  Complete<PreferencesFile>,
  'clearKeys' | 'show' | 'youtubeStreamName'
> &
  Pick<PreferencesFile, 'youtubeStreamName'> & {
    readonly clearKeys: NonNullable<PreferencesFile['clearKeys']>;
    readonly show: Omit<
      Complete<NonNullable<PreferencesFile['show']>>,
      'slideDefaults' | 'targetDefaults'
    > & {
      readonly targetDefaults: TargetDefaults;
      readonly slideDefaults: SlideTransitionDefaults;
    };
  };

/**
 * The Windows default output device, which every audio choice starts as. The
 * label stays empty: the page shows its own text for an empty id, so the file
 * holds no wording.
 */
export const DEFAULT_AUDIO_DEVICE = {id: '', label: ''} as const;

/** Every 환경설정 default of `docs/spec/02-data.md`, as a complete file. */
export const defaultPreferences: Preferences = {
  youtubeStreamId: '',
  libraryFolderSorts: [],
  clearKeys: {},
  format: PREFERENCES_FORMAT,
  schemaVersion: 1,
  general: {
    launchAtLogin: false,
    developerMode: false,
    pluginDeveloperMode: false,
    startMaximized: true,
    clockPosition: 'toolbar',
  },
  remote: {enabled: true, port: 52301},
  backupIntervalMinutes: 10,
  backupCopies: 30,
  showOnLaunch: false,
  show: {
    atLastSlide: 'stop',
    continuousGrid: false,
    closingSongTitle: true,
    dimPastItems: false,
    doubleClickPrep: false,
    targetDefaults: DEFAULT_TARGETS,
    slideDefaults: defaultSlideTransitions,
    audio: {transitionSeconds: 0.5, fadeOutSeconds: 3},
  },
  backup: {auto: true, keep: 30},
  media: {
    defaults: {end: 'loop', fit: 'fill', audio: false},
    audioOutput: DEFAULT_AUDIO_DEVICE,
    previewOutput: DEFAULT_AUDIO_DEVICE,
  },
  bible: {
    defaults: {
      verseNumbers: true,
    },
    splitEditorAutoOpen: true,
  },
  import: {
    txt: {
      split: 'blankLine',
      labels: 'bracketLine',
      firstLine: 'title',
      encoding: 'auto',
    },
  },
};

/** Fills every absent field of a stored file with its default. */
export function withPreferenceDefaults(stored: PreferencesFile): Preferences {
  return {
    ...defaultPreferences,
    ...stored,
    general: {...defaultPreferences.general, ...stored.general},
    remote: {...defaultPreferences.remote, ...stored.remote},
    show: {
      ...defaultPreferences.show,
      ...stored.show,
      targetDefaults: {...DEFAULT_TARGETS, ...stored.show?.targetDefaults},
      slideDefaults: {
        ...defaultSlideTransitions,
        ...stored.show?.slideDefaults,
      },
      audio: {...defaultPreferences.show.audio, ...stored.show?.audio},
    },
    backup: {...defaultPreferences.backup, ...stored.backup},
    media: {
      ...defaultPreferences.media,
      ...stored.media,
      defaults: {
        ...defaultPreferences.media.defaults,
        ...stored.media?.defaults,
      },
    },
    bible: {
      ...defaultPreferences.bible,
      ...stored.bible,
      defaults: {
        ...defaultPreferences.bible.defaults,
        ...stored.bible?.defaults,
      },
    },
    import: {
      ...stored.import,
      txt: {...defaultPreferences.import.txt, ...stored.import?.txt},
    },
  };
}

/** Checks a preferences read reply and fills the same defaults as main. */
export function parsePreferencesValue(
  value: unknown,
): Result<Preferences, PayloadError> {
  const parsed = checkPart(preferencesSchema, value);
  return parsed.ok
    ? {ok: true, value: withPreferenceDefaults(parsed.value)}
    : parsed;
}

/**
 * Reads the text of `preferences.json`; `file` names it in errors. A count
 * outside its range is dropped and listed in `dropped`.
 */
export function parsePreferences(
  text: string,
  file: string,
): Result<LoadedFile<PreferencesFile>, FileError> {
  return parseFile(preferencesFormat, text, file);
}

/** Writes `preferences.json` as text; `file` names it in errors. */
export function serializePreferences(
  preferences: PreferencesFile,
  file: string,
): Result<string, FileError> {
  return serializeFile(preferencesFormat, preferences, file);
}

function countWithin({min, max}: CountLimits) {
  return v.pipe(positiveInteger, v.minValue(min), v.maxValue(max));
}

// NOTE(0913vision): A count outside its range drops alone and falls back to
// its default, so one bad number never runs the whole of 환경설정 from a
// recovery copy. Writing still refuses it, through the schema.
function dropValuesOutOfRange(
  content: Readonly<Record<string, unknown>>,
): PrunedContent {
  const top = withoutInvalid(content, topLevelRanges, '');
  let kept = top.content;
  const dropped = [...top.dropped];
  for (const [group, ranges] of Object.entries(groupRanges)) {
    const part = kept[group];
    if (isRecord(part)) {
      const inner = withoutInvalid(part, ranges, `${group}.`);
      kept = {...kept, [group]: inner.content};
      dropped.push(...inner.dropped);
    }
  }
  const show = kept['show'];
  const audio = isRecord(show) ? show['audio'] : undefined;
  if (isRecord(show) && isRecord(audio)) {
    const inner = withoutInvalid(
      audio,
      {
        transitionSeconds: secondsWithin(AUDIO_LIMITS.transition),
        fadeOutSeconds: secondsWithin(AUDIO_LIMITS.fadeOut),
      },
      'show.audio.',
    );
    kept = {...kept, show: {...show, audio: inner.content}};
    dropped.push(...inner.dropped);
  }
  return {content: kept, dropped};
}

// NOTE(0913vision): Only the range table's own names are looked up, so an
// unknown field named like an Object member, such as `constructor`, is kept as
// it is. `Object.fromEntries` keeps every field an own data property.
function withoutInvalid(
  part: Readonly<Record<string, unknown>>,
  ranges: Readonly<Record<string, v.GenericSchema>>,
  prefix: string,
): PrunedContent {
  const kept: Array<[string, unknown]> = [];
  const dropped: DroppedValue[] = [];
  for (const [key, value] of Object.entries(part)) {
    const schema = Object.hasOwn(ranges, key) ? ranges[key] : undefined;
    const checked = schema === undefined ? null : checkPart(schema, value);
    if (checked === null || checked.ok) {
      kept.push([key, value]);
    } else {
      dropped.push({field: `${prefix}${key}`, message: checked.error.message});
    }
  }
  return {content: Object.fromEntries(kept), dropped};
}
