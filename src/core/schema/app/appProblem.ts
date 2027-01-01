import {MACRO_TARGET_KINDS, type MacroTargetKind} from '../tools/macroTargets';
import * as v from 'valibot';
import {IO_FAILURE_KINDS, type IoFailureKind} from '@core/common/ioFailure';
import {
  serviceIdSchema,
  songIdSchema,
  themeIdSchema,
  macroIdSchema,
  type MacroId,
} from '../common/ids';
import {LAUNCH_TASK_IDS, launchTaskIdSchema} from './launch';
import {parsePayload, plainObject} from '../common/payload';
import {NAME_LIMIT} from '../common/primitives';

/**
 * Bounds for the problems that main reports to the windows. `listed` is well
 * above the startup file problems that settings and content can report.
 */
export const APP_PROBLEM_LIMITS = {nameCharacters: 200, listed: 64} as const;

const nameSchema = v.pipe(
  v.string(),
  v.maxLength(APP_PROBLEM_LIMITS.nameCharacters),
);
const reasonKind = v.exactOptional(v.picklist(IO_FAILURE_KINDS));

export const PLAYLIST_NOTICE_LIMIT = 3;
const playlistName = v.pipe(v.string(), v.maxLength(NAME_LIMIT));
const positiveCount = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const playlistFilesMissing = v.pipe(
  v.object({
    kind: v.literal('playlist-files-missing'),
    revision: positiveCount,
    playlists: v.pipe(
      v.array(
        v.object({
          name: playlistName,
          first: playlistName,
          count: positiveCount,
        }),
      ),
      v.minLength(1),
      v.maxLength(PLAYLIST_NOTICE_LIMIT),
    ),
    total: positiveCount,
  }),
  v.check(({playlists, total}) => total >= playlists.length),
);

const appProblemSchema = v.pipe(
  plainObject,
  v.variant('kind', [
    playlistFilesMissing,
    v.object({kind: v.literal('ndi-runtime-missing')}),
    v.object({kind: v.literal('ndi-failed')}),
    v.object({kind: v.literal('ndi-gpu-fallback')}),
    v.object({
      kind: v.literal('macro-missing-target'),
      macroId: macroIdSchema,
      name: nameSchema,
      targets: v.pipe(
        v.array(v.picklist(MACRO_TARGET_KINDS)),
        v.minLength(1),
        v.maxLength(MACRO_TARGET_KINDS.length),
      ),
    }),
    v.object({
      kind: v.literal('macro-dropped'),
      macroId: macroIdSchema,
      name: nameSchema,
    }),
    v.object({
      kind: v.literal('save-failed'),
      name: v.pipe(nameSchema, v.nonEmpty()),
      count: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
      reasonKind,
    }),
    v.object({kind: v.literal('save-recovered')}),
    v.object({kind: v.literal('backup-recovered')}),
    v.object({
      kind: v.literal('protection-write'),
      target: v.picklist(['record', 'copies']),
      failed: v.boolean(),
    }),
    v.object({
      kind: v.literal('launch-failed'),
      tasks: v.pipe(
        v.array(launchTaskIdSchema),
        v.minLength(1),
        v.maxLength(LAUNCH_TASK_IDS.length),
      ),
    }),
    v.object({kind: v.literal('remote-port-failed')}),
    v.object({kind: v.literal('control-reloaded')}),
    v.object({kind: v.literal('graphics-recovered')}),
    v.object({
      kind: v.literal('backup-failed'),
      name: v.pipe(nameSchema, v.nonEmpty()),
      reasonKind,
    }),
    v.object({
      kind: v.literal('file-skipped'),
      backup: v.exactOptional(
        v.variant('kind', [
          v.object({kind: v.literal('service'), id: serviceIdSchema}),
          v.object({kind: v.literal('theme'), id: themeIdSchema}),
          v.object({kind: v.picklist(['song', 'score']), id: songIdSchema}),
        ]),
      ),
      fileId: v.pipe(
        v.number(),
        v.integer(),
        v.minValue(1),
        v.maxValue(APP_PROBLEM_LIMITS.listed),
      ),
      name: v.pipe(nameSchema, v.nonEmpty()),
      reasonKind,
    }),
  ]),
);

const appProblemListSchema = v.pipe(
  v.array(appProblemSchema),
  v.maxLength(APP_PROBLEM_LIMITS.listed),
);

/**
 * A problem that main reports to the windows for a notification card, one
 * kind at a time.
 *
 * - `macro-missing-target`: a committed run skipped actions with missing targets.
 * - `macro-dropped`: a dispatch that ran this 매크로 was dropped whole,
 *   because its result would break the live state limits (spec 08, 매크로
 *   적용 실패); `name` is the 매크로's name when it ran.
 * - `save-failed`: files wait in memory because they couldn't be written
 *   (spec 02 and 08, 저장할 수 없음); `name` names the next one to retry,
 *   and `count` is how many wait. Main pushes it again whenever either changes.
 * - `save-recovered`: every waiting file is written now.
 * - `backup-failed`: the backup at launch could not be made; `name` is the
 *   backup location's folder name without the path (spec 08, "Backup
 *   location unavailable").
 * - `launch-failed`: tasks of the launch failed or did not end in time.
 * - `control-reloaded`: the control window's renderer process died and the
 *   window loaded again (spec 08, "Control window crash").
 * - `file-skipped`: a data file could not be read and was skipped
 *   (spec 08, "File can't be read"); `fileId` tells the skipped files apart
 *   for as long as the app runs, and `name` is the file name without the
 *   folder, which two files can share.
 */
export type AppProblem = Readonly<v.InferOutput<typeof appProblemSchema>>;

/** The problems of one kind. */
export type AppProblemOf<TKind extends AppProblem['kind']> = Extract<
  AppProblem,
  {readonly kind: TKind}
>;

export type SkippedBackup = NonNullable<AppProblemOf<'file-skipped'>['backup']>;

/** Checks an `app:problem` push. Unknown fields are dropped. Never throws. */
export function parseAppProblem(value: unknown) {
  return parsePayload(appProblemSchema, value);
}

/** Checks an `app:problem:list` reply. Never throws. */
export function parseAppProblems(value: unknown) {
  return parsePayload(appProblemListSchema, value);
}

function clipped(text: string, length: number): string {
  let kept = '';
  for (const character of text) {
    if (kept.length + character.length > length) break;
    kept += character;
  }
  return kept;
}

/**
 * The problem for files that wait for a save retry. A name over the limit is
 * cut at a whole character.
 */
export function saveFailedProblem(
  name: string,
  count: number,
  reasonKind?: IoFailureKind,
): AppProblemOf<'save-failed'> {
  return {
    kind: 'save-failed',
    name: clipped(name, APP_PROBLEM_LIMITS.nameCharacters),
    count,
    ...(reasonKind === undefined ? {} : {reasonKind}),
  };
}

/**
 * The problem for a 매크로 in a dropped dispatch. A name over the limit is cut
 * at a whole character.
 */
export function macroDroppedProblem(
  macroId: MacroId,
  name: string,
): AppProblemOf<'macro-dropped'> {
  return {
    kind: 'macro-dropped',
    macroId,
    name: clipped(name, APP_PROBLEM_LIMITS.nameCharacters),
  };
}

export function macroMissingTargetProblem(
  macroId: MacroId,
  name: string,
  targets: MacroTargetKind[],
): AppProblemOf<'macro-missing-target'> {
  return {
    kind: 'macro-missing-target',
    macroId,
    name: clipped(name, APP_PROBLEM_LIMITS.nameCharacters),
    targets,
  };
}

const FOLDER_SEPARATOR = /[\\/]/;

/**
 * The problem for a skipped file, with its backup name or its file name
 * without the folder. A name over the limit is cut at a
 * whole character.
 */
export function fileSkippedProblem(
  fileId: number,
  file: string | {readonly name: string; readonly backup: SkippedBackup},
  reasonKind?: IoFailureKind,
): AppProblemOf<'file-skipped'> {
  const name =
    typeof file === 'string'
      ? (file.split(FOLDER_SEPARATOR).at(-1) ?? file)
      : file.name;
  return {
    kind: 'file-skipped',
    ...(typeof file === 'string' ? {} : {backup: file.backup}),
    fileId,
    name: clipped(name, APP_PROBLEM_LIMITS.nameCharacters),
    ...(reasonKind === undefined ? {} : {reasonKind}),
  };
}

/**
 * The problem for a launch backup that failed, with the name of the backup
 * folder without its path. A name over the limit is cut at a whole character.
 */
export function backupFailedProblem(
  folder: string,
  reasonKind?: IoFailureKind,
): AppProblemOf<'backup-failed'> {
  const name = folder.split(FOLDER_SEPARATOR).filter(Boolean).at(-1) ?? folder;
  return {
    kind: 'backup-failed',
    ...(reasonKind === undefined ? {} : {reasonKind}),
    name: clipped(
      name === '' ? '백업' : name,
      APP_PROBLEM_LIMITS.nameCharacters,
    ),
  };
}
