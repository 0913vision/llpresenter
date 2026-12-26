import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {TEXT_AREA_HEIGHT} from '@core/common/textAreaHeight';
import {
  parseFile,
  serializeFile,
  type FileError,
  type FileFormat,
  type LoadedFile,
  type ReadonlyKnown,
} from '../common/fileFormat';
import {
  macroCollectionIdSchema,
  screenIdSchema,
  serviceIdSchema,
} from '../common/ids';
import type {MigrationStep} from '../common/migration';
import {UI_ZOOM, uiZoomPercentSchema} from './uiZoom';
import {mediaBrowserSchema} from '../media/mediaBrowser';
import {panelRowsSchema} from './panelRows';
import {launchTimesSchema} from './launch';
import {PREFERENCE_PAGE_IDS} from './preferencePages';
import {canvasGridSchema} from './canvasGrid';
import {slideColumnsSchema} from '../slides/slideColumns';
import {MAX_PLUGINS, pluginId} from '../plugins/manifest';
import {
  jsonObject,
  nonNegativeNumber,
  positiveInteger,
  timestamp,
} from '../common/primitives';

const columnLayoutSchema = jsonObject({
  rows: v.exactOptional(panelRowsSchema),
  leftCollapsed: v.exactOptional(v.boolean()),
  left: v.exactOptional(nonNegativeNumber),
  right: v.exactOptional(nonNegativeNumber),
  prepRight: v.exactOptional(nonNegativeNumber),
  thumbnailScalePercent: v.exactOptional(positiveInteger),
  detailsSlideScalePercent: v.exactOptional(positiveInteger),
  editorSlideView: v.exactOptional(v.picklist(['list', 'grid'])),
  editorSlideScalePercent: v.exactOptional(positiveInteger),
});

const sizeClassLayout = v.exactOptional(columnLayoutSchema);

const windowPlacementEntries = {
  x: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(-1_000_000),
    v.maxValue(1_000_000),
  ),
  y: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(-1_000_000),
    v.maxValue(1_000_000),
  ),
  width: v.pipe(positiveInteger, v.maxValue(32_768)),
  height: v.pipe(positiveInteger, v.maxValue(32_768)),
  maximized: v.boolean(),
};

const windowPlacementSchema = jsonObject(windowPlacementEntries);

const toolWindowPlacementEntries = {
  ...windowPlacementEntries,
  alwaysOnTop: v.exactOptional(v.boolean()),
};

const notesWindowPlacementSchema = jsonObject(toolWindowPlacementEntries);

const pluginWindowPlacementSchema = jsonObject({
  id: pluginId,
  ...toolWindowPlacementEntries,
});
const pluginWindowsSchema = v.pipe(
  v.array(pluginWindowPlacementSchema),
  v.maxLength(MAX_PLUGINS),
  v.check(
    windows =>
      new Set(windows.map(window => window.id)).size === windows.length,
    'Duplicate plugin window ID',
  ),
);

/** The window size classes of the design system `Layout`. */
export const sizeClasses = ['narrow', 'normal', 'wide'] as const;

/** The column layouts of the size classes, as `app.json` and `ui:get` hold them. */
export const appLayoutSchema = jsonObject({
  narrow: sizeClassLayout,
  normal: sizeClassLayout,
  wide: sizeClassLayout,
});

/** The tabs of the 진행 tools panel (no 무대 tab). */
export const SHOW_TOOL_TABS = [
  'message',
  'timer',
  'audio',
  'prop',
  'macro',
  'youtube',
] as const;
/** How the 매크로 panel shows its macros. */
export const MACRO_VIEWS = ['grid', 'list'] as const;

export const BROADCAST_DESCRIPTION_DEFAULT_HEIGHT = 260;

export const broadcastDescriptionHeightSchema = v.pipe(
  positiveInteger,
  v.minValue(TEXT_AREA_HEIGHT.min),
  v.maxValue(TEXT_AREA_HEIGHT.max),
);

/**
 * The views the windows remember, as `app.json` keeps them and `ui:get`
 * gives them to the control window.
 */
export const rememberedViewEntries = {
  layout: v.exactOptional(appLayoutSchema),
  previewBig: v.exactOptional(screenIdSchema),
  previewBigVisible: v.exactOptional(v.boolean()),
  macroView: v.exactOptional(v.picklist(MACRO_VIEWS)),
  macroCollection: v.exactOptional(macroCollectionIdSchema),
  // NOTE(0913vision): A remembered tab the app no longer has, as 무대, opens
  // the first tab instead of making the whole file fail its check.
  showToolTab: v.exactOptional(
    v.fallback(v.picklist(SHOW_TOOL_TABS), SHOW_TOOL_TABS[0]),
  ),
  broadcastDescriptionHeight: v.exactOptional(
    v.fallback(
      broadcastDescriptionHeightSchema,
      BROADCAST_DESCRIPTION_DEFAULT_HEIGHT,
    ),
  ),
  kakaoMessageHeight: v.exactOptional(
    v.fallback(v.optional(broadcastDescriptionHeightSchema), undefined),
  ),
  slideColumns: v.exactOptional(slideColumnsSchema),
  canvasGrid: v.exactOptional(canvasGridSchema),
  notesPaneCollapsed: v.exactOptional(v.boolean()),
  mediaStrip: v.exactOptional(v.boolean()),
  mediaBrowser: v.exactOptional(mediaBrowserSchema),
};

const appConfigSchema = jsonObject({
  format: v.literal('llapp'),
  schemaVersion: positiveInteger,
  dataRoot: v.exactOptional(v.string()),
  songsPath: v.exactOptional(v.string()),
  mediaPath: v.exactOptional(v.string()),
  backupPath: v.exactOptional(v.string()),
  lastServiceId: v.exactOptional(serviceIdSchema),
  uiZoomPercent: v.exactOptional(
    v.fallback(uiZoomPercentSchema, UI_ZOOM.defaultPercent),
  ),
  screensWindow: v.exactOptional(windowPlacementSchema),
  preferencesWindow: v.exactOptional(windowPlacementSchema),
  notesWindow: v.exactOptional(notesWindowPlacementSchema),
  pluginWindows: v.exactOptional(pluginWindowsSchema),
  preferencesPage: v.exactOptional(
    v.fallback(v.picklist(PREFERENCE_PAGE_IDS), 'general'),
  ),
  ...rememberedViewEntries,
  mediaImportFolder: v.exactOptional(v.string()),
  mediaRelinkFolder: v.exactOptional(v.string()),
  textImportFolder: v.exactOptional(v.string()),
  powerpointImportFolder: v.exactOptional(v.string()),
  lastBackupAt: v.exactOptional(timestamp),
  launchTimes: v.exactOptional(v.fallback(launchTimesSchema, {})),
});

const appConfigMigrations: readonly MigrationStep[] = [];

const appConfigFormat: FileFormat<typeof appConfigSchema> = {
  format: 'llapp',
  schema: appConfigSchema,
  migrations: appConfigMigrations,
};

/**
 * `app.json` in the app data folder: the data locations, which the app needs
 * before it reads any data, and the window state. Empty paths mean the default
 * folders.
 */
export type AppConfig = ReadonlyKnown<v.InferOutput<typeof appConfigSchema>>;

/** A plugin control window's last normal bounds in `app.json`. */
export type PluginWindowPlacement = NonNullable<
  AppConfig['pluginWindows']
>[number];

/**
 * The column layouts of all three size classes, the `layout` field of
 * `app.json`.
 */
export type AppLayout = NonNullable<AppConfig['layout']>;

/** One window size class of the design system: narrow, normal, or wide. */
export type SizeClass = (typeof sizeClasses)[number];

/**
 * The sidebar state, column widths (px), and thumbnail scale (%) saved for one
 * size class. An absent value means the class default. The
 * shell clamps the values to their ranges when reading them.
 */
export type ColumnLayout = NonNullable<AppLayout[SizeClass]>;

/** Reads the text of `app.json`; `file` names it in errors. */
export function parseAppConfig(
  text: string,
  file: string,
): Result<LoadedFile<AppConfig>, FileError> {
  return parseFile(appConfigFormat, text, file);
}

/** Writes `app.json` as text; `file` names it in errors. */
export function serializeAppConfig(
  config: AppConfig,
  file: string,
): Result<string, FileError> {
  return serializeFile(appConfigFormat, config, file);
}
