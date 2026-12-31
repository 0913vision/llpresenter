import * as v from 'valibot';
import {monitorIdentitySchema} from './monitorIdentity';
import type {Result} from '@core/common/result';
import {
  parseFile,
  serializeFile,
  type FileError,
  type FileFormat,
  type LoadedFile,
  type ReadonlyKnown,
} from '../common/fileFormat';
import {messageStyleIdSchema, screenIdSchema} from '../common/ids';
import type {MigrationStep} from '../common/migration';
import {
  jsonObject,
  hexColor,
  listWithUniqueIds,
  NAME_LIMIT,
  percent,
  pixelCount,
  pixelPosition,
  pixelSize,
  positiveInteger,
  positiveNumber,
  wholePixelPosition,
} from '../common/primitives';

/** Whole reference pixels for a screen's message text. */
export const MESSAGE_SIZE_LIMITS = {min: 24, max: 200} as const;

const displaySchema = jsonObject({
  identity: v.exactOptional(monitorIdentitySchema),
  id: v.pipe(v.number(), v.integer()),
  name: v.string(),
  number: positiveInteger,
  bounds: jsonObject({
    x: wholePixelPosition,
    y: wholePixelPosition,
    width: pixelCount,
    height: pixelCount,
  }),
  scaleFactor: positiveNumber,
});

/** Default name advertised by the broadcast sender. */
export const NDI_DEFAULT_SOURCE_NAME = 'LOVELIGHT 방송 화면';

/** Default for an NDI screen without a stored acceleration preference. */
export const NDI_DEFAULT_HARDWARE_ACCELERATION = true;

/** Supported NDI frame rates and the default for existing screens. */
export const NDI_FRAME_RATES = [29.97, 30, 59.94, 60] as const;
/** The frame rate of an NDI screen that has none saved. */
export const NDI_DEFAULT_FPS = 30;

/** Maximum NDI source-name length in characters. */
export const NDI_SOURCE_NAME_MAX = 64;

const ndiSchema = jsonObject({
  sourceName: v.exactOptional(
    v.pipe(v.string(), v.maxLength(NDI_SOURCE_NAME_MAX)),
  ),
  resolution: v.exactOptional(pixelSize),
  fps: v.exactOptional(v.picklist(NDI_FRAME_RATES)),
  alpha: v.exactOptional(v.boolean()),
  hardwareAcceleration: v.exactOptional(v.boolean()),
  networkInterface: v.exactOptional(v.string()),
  group: v.exactOptional(v.string()),
});

/**
 * The canvas every screen is drawn on: themes, overlays and messages are laid
 * out on it, and a capture window and an NDI picture have its size, one to one.
 */
export const THEME_CANVAS = {width: 1920, height: 1080} as const;

/** The kinds of screens in the order every list shows them: 회중, 무대, 방송. */
export const SCREEN_KIND_ORDER = ['audience', 'stage', 'broadcast'] as const;

/** Screens in the order of their kinds, keeping the saved order in a kind. */
export function inScreenOrder<
  T extends {readonly kind: (typeof SCREEN_KIND_ORDER)[number]},
>(screens: readonly T[]): readonly T[] {
  return screens.toSorted(
    (a, b) =>
      SCREEN_KIND_ORDER.indexOf(a.kind) - SCREEN_KIND_ORDER.indexOf(b.kind),
  );
}

/**
 * One output screen of `screens.json`: its name, kind, how it shows (full
 * screen, window, capture or NDI), the monitor it uses, and its picture
 * settings.
 */
export const screenSchema = jsonObject({
  id: screenIdSchema,
  name: v.pipe(v.string(), v.maxLength(NAME_LIMIT)),
  kind: v.picklist(SCREEN_KIND_ORDER),
  messageSize: v.exactOptional(
    v.pipe(
      positiveInteger,
      v.minValue(MESSAGE_SIZE_LIMITS.min),
      v.maxValue(MESSAGE_SIZE_LIMITS.max),
    ),
  ),
  messageStyleId: v.exactOptional(messageStyleIdSchema),
  method: v.picklist(['fullscreen', 'window', 'capture', 'ndi']),
  emptyColor: v.exactOptional(hexColor),
  display: v.exactOptional(displaySchema),
  resolution: v.exactOptional(pixelSize),
  onDisconnect: v.exactOptional(v.picklist(['window', 'off'])),
  alwaysOnTop: v.exactOptional(v.boolean()),
  edgeMargin: v.exactOptional(percent),
  offset: v.exactOptional(jsonObject({x: pixelPosition, y: pixelPosition})),
  previewBackground: v.exactOptional(v.picklist(['green', 'black', 'checker'])),
  ndi: v.exactOptional(ndiSchema),
});

/**
 * The contents of `screens.json`: the output screens in list order, each id
 * once.
 */
export const screensSchema = jsonObject({
  format: v.literal('llsettings.screens'),
  schemaVersion: positiveInteger,
  screens: listWithUniqueIds(screenSchema),
});

const screensMigrations: readonly MigrationStep[] = [];

const screensFormat: FileFormat<typeof screensSchema> = {
  format: 'llsettings.screens',
  schema: screensSchema,
  migrations: screensMigrations,
};

/** `screens.json`: the output screens in list order. */
export type ScreensFile = ReadonlyKnown<v.InferOutput<typeof screensSchema>>;

/**
 * One output screen. An absent optional field means its default: 창으로
 * 바꾸기 for `onDisconnect`, off for `alwaysOnTop`, no edge margin or offset,
 * a green preview background, and 1920 x 1080 for a capture window. A full
 * screen without `display` is unassigned.
 */
export type Screen = ScreensFile['screens'][number];

/** Reads the text of `screens.json`; `file` names the file in errors. */
export function parseScreens(
  text: string,
  file: string,
): Result<LoadedFile<ScreensFile>, FileError> {
  return parseFile(screensFormat, text, file);
}

/**
 * Writes the screens as the text of `screens.json`; `file` names the file in
 * errors.
 */
export function serializeScreens(
  screens: ScreensFile,
  file: string,
): Result<string, FileError> {
  return serializeFile(screensFormat, screens, file);
}
