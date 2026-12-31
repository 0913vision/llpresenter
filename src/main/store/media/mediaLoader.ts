import {defaultPreferences} from '@core/schema/app/preferences';
import type {BundledPicture} from '../pictures/bundledPicture';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import {basename} from 'node:path';
import type {FileAccess, LoadedFile} from '@core/schema/common/fileFormat';
import {
  parseMediaDocument,
  type MediaDocument,
} from '@core/schema/media/mediaEdit';
import {
  parseMediaList,
  serializeMediaList,
  type MediaList,
} from '@core/schema/media/mediaList';
import type {Logger} from '../../base/log';
import {EMPTY_MEDIA_LIST} from '../settings/defaults';
import {documentFiles} from '../files/documentFiles';
import type {LoadedStore} from '../locations/fileStore';
import {RecoveryCopies} from '../files/recoveryCopies';
import {Saver} from '../files/saver';
import {
  readSettingsFile,
  settingsLocation,
  type SettingsLocation,
} from '../settings/settingsFile';
import {MediaStore, type MediaStoreOptions} from './mediaStore';
import {recoverMediaImports} from './mediaImportJournal';
import type {SaveFailureSink} from '../files/saveFailures';
import type {SettingsProblem} from '../settings/settingsLoader';
import type {DeletionHold} from '../files/heldDeletions';

/** What the media list opens with besides the loaded data. */
export interface MediaStoreContext {
  readonly report?: MediaStoreOptions['report'];
  readonly settings: SettingsReader | null;
  readonly pictures?: readonly BundledPicture[] | undefined;
  readonly inUse?: ((id: string) => boolean) | undefined;
  readonly held?: DeletionHold | undefined;
  readonly log: Logger;
  /** Hears the files that couldn't be written, for 저장할 수 없음. */
  readonly failures?: SaveFailureSink | undefined;
}

/** Loads the media list independently and creates only a missing file. */
export async function openMediaStore(
  store: LoadedStore,
  {settings, log, failures, pictures, held, inUse, report}: MediaStoreContext,
): Promise<{
  readonly store: MediaStore;
  readonly problems: readonly SettingsProblem[];
}> {
  const location = settingsLocation(store.locations, 'media');
  const copies = new RecoveryCopies({
    folder: store.locations.recovery,
    keep: () =>
      settings?.preferences().backupCopies ?? defaultPreferences.backupCopies,
    auto: () =>
      settings?.preferences().backup.auto ?? defaultPreferences.backup.auto,
    intervalMinutes: () =>
      settings?.preferences().backupIntervalMinutes ??
      defaultPreferences.backupIntervalMinutes,
  });
  const saver = new Saver({
    copies,
    onCopyResult: (file, ok) => failures?.copyResult?.(file, ok),
    reportCopyProblem: error =>
      log.warn('could not keep a recovery copy', error),
  });
  const {document, problems} = await readMediaDocument(location, saver);
  const opened = new MediaStore({
    report,
    document,
    pictures,
    file: location.file,
    mediaFolder: store.locations.media,
    held,
    inUse,
    files: documentFiles({saver, copies, log, failures}),
    log,
  });
  if (problems.length === 0 && opened.startupProblems.length === 0) {
    await recoverMediaImports(store.locations.media, document.value, log);
  }
  const [pathProblem] = opened.startupProblems;
  if (pathProblem !== undefined) {
    problems.push({
      file: basename(location.file),
      error: {
        ...pathProblem,
        message: `${pathProblem.message} (${opened.startupProblems.length} refused paths)`,
      },
    });
  }
  for (const problem of problems) {
    log.warn('skipped a data file or a part of one', problem.error);
  }
  return {store: opened, problems};
}

async function readMediaDocument(
  location: SettingsLocation,
  saver: Saver,
): Promise<{
  readonly document: MediaDocument;
  readonly problems: SettingsProblem[];
}> {
  const empty = parseMediaDocument({
    name: 'media',
    value: EMPTY_MEDIA_LIST,
    access: 'editable',
    revision: 1,
  });
  if (!empty.ok) throw new Error(empty.error.message);
  let access: FileAccess = 'editable';
  try {
    const read = await readSettingsFile<LoadedFile<MediaList>>(
      location,
      (text, file) => {
        const parsed = parseMediaList(text, file);
        return parsed.ok
          ? {ok: true, value: {...parsed.value, data: parsed.value}}
          : parsed;
      },
      saver,
    );
    access = read.problems.some(problem => problem.kind === 'newer')
      ? 'readOnly'
      : (read.data?.access ?? 'editable');
    const document = parseMediaDocument({
      name: 'media',
      value: read.data?.data ?? EMPTY_MEDIA_LIST,
      access,
      revision: 1,
    });
    if (!document.ok) {
      throw new Error(`${document.error.field}: ${document.error.message}`);
    }
    const problems = read.problems.map(error => ({
      file: basename(location.file),
      error,
    }));
    if (read.data === null && problems.length === 0) {
      const problem = await createMediaFile(
        document.value,
        location.file,
        saver,
      );
      if (problem !== null) problems.push(problem);
    }
    return {document: document.value, problems};
  } catch (error: unknown) {
    return {
      document: {...empty.value, access},
      problems: [
        {
          file: basename(location.file),
          error: {
            kind: 'invalid',
            file: location.file,
            field: '',
            message: error instanceof Error ? error.message : String(error),
          },
        },
      ],
    };
  }
}

async function createMediaFile(
  document: MediaDocument,
  file: string,
  saver: Saver,
): Promise<SettingsProblem | null> {
  const text = serializeMediaList(document.value, file);
  if (!text.ok) return {file: basename(file), error: text.error};
  const saved = await saver.save({
    target: {file, kind: 'settings', id: 'media'},
    text: text.value,
  });
  if (!saved.ok) throw new Error(saved.error.message);
  return null;
}
