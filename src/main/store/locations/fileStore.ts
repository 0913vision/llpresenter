import {mkdir} from 'node:fs/promises';
import {ioFailureDetails} from '@core/common/ioFailure';
import {PartCounter, type OnProgress} from '../../base/launchTracker';
import type {Result} from '@core/common/result';
import type {FileError, LoadedFile} from '@core/schema/common/fileFormat';
import {parseMediaList} from '@core/schema/media/mediaList';
import {
  parseService,
  parseTemplate,
  type Service,
  type Template,
} from '@core/schema/services/service';
import {parseSong, type Song} from '@core/schema/songs/song';
import type {LibraryScanResult} from '@core/schema/songs/libraryScan';
import type {AppConfigFile} from './appConfigFile';
import {EMPTY_MEDIA_LIST} from '../settings/defaults';
import {listFiles, loadFiles, type StoredFile} from '../files/library';
import {listSongFolders} from '../files/songFolders';
import {
  buildMediaLibrary,
  type MediaLibrary,
  type MediaLibraryRead,
} from '../media/mediaLibrary';
import {
  confineLocations,
  resolveLocations,
  type DataLocations,
  type LocationContext,
} from './locations';
import {readSettingsFile, settingsLocation} from '../settings/settingsFile';

const MEDIA_AREA = 'media';
export const SERVICE_EXTENSION = '.llservice';
const IGNORED_FOLDER_MESSAGE =
  'Ignored: the folder is not absolute, or it is outside LLP_USER_DATA';

/** What the data store reads of `app.json`, which it opened once at launch. */
export type AppConfigView = Pick<
  AppConfigFile,
  'file' | 'locationFields' | 'lastServiceId'
>;

/** The default folders plus the view of `app.json`. */
export interface StoreContext extends LocationContext {
  readonly appConfig: AppConfigView;
}

/** Everything the app read at launch, and what it couldn't read. */
export interface LoadedStore {
  readonly locations: DataLocations;
  /** The `LLP_USER_DATA` folder every data folder stays inside, or `null`. */
  readonly developmentFolder: string | null;
  /**
   * The song library, by song id. A song from a newer app version is
   * read-only (`access`).
   */
  readonly songs: ReadonlyMap<string, StoredFile<Song>>;
  readonly songFolders?: readonly string[] | undefined;
  /** The 예배 순서, by service id, read-only like the songs. */
  readonly services: ReadonlyMap<string, StoredFile<Service>>;
  /** The 템플릿, by template id, read-only like the songs. */
  readonly templates: ReadonlyMap<string, StoredFile<Template>>;
  /** The file of each media id from `media.json`, and the media folders. */
  readonly media: MediaLibrary;
  /**
   * The service 진행 opens: the last opened one when it loaded, otherwise the
   * first by name, or `null` when there is none.
   */
  readonly openServiceId: string | null;
  /** Files that were skipped, or parts of files that were dropped. */
  readonly problems: readonly FileError[];
}

type DataRead = Pick<
  LoadedStore,
  'songs' | 'songFolders' | 'services' | 'templates' | 'media' | 'problems'
>;

/**
 * Reads the data the app needs at launch. In development, it first checks that
 * no data folder leads outside `LLP_USER_DATA`, and reads nothing when one
 * does. Never throws.
 *
 * @returns The data, or why no data folder may be used.
 */
export async function loadStore(
  context: StoreContext,
  onProgress: OnProgress = () => undefined,
  scanned: (result: LibraryScanResult) => void = () => undefined,
): Promise<Result<LoadedStore, FileError>> {
  const {appConfig} = context;
  const {locations, ignored} = resolveLocations(
    appConfig.locationFields,
    context,
  );
  const confined = await confineLocations(locations, context.developmentFolder);
  if (!confined.ok) {
    return confined;
  }
  const data = await readData(confined.value, onProgress, scanned);
  return {
    ok: true,
    value: {
      ...data,
      locations,
      developmentFolder: context.developmentFolder,
      openServiceId: chooseOpenService(data.services, appConfig.lastServiceId),
      problems: [
        ...ignored.map(field => ignoredProblem(appConfig.file, field)),
        ...data.problems,
      ],
    },
  };
}

/**
 * The last opened service when it loaded, otherwise the first by name.
 */
export function chooseOpenService(
  services: ReadonlyMap<string, LoadedFile<Service>>,
  lastServiceId: string | undefined,
): string | null {
  if (lastServiceId !== undefined && services.has(lastServiceId)) {
    return lastServiceId;
  }
  return (
    [...services.values()].sort((a, b) =>
      a.data.name.localeCompare(b.data.name, 'ko'),
    )[0]?.data.id ?? null
  );
}

async function readData(
  locations: DataLocations,
  onProgress: OnProgress,
  scanned: (result: LibraryScanResult) => void,
): Promise<DataRead> {
  const counter = new PartCounter(onProgress);
  const [songFiles, serviceFiles, templateFiles, scoreFiles] =
    await Promise.all([
      listSongFolders(locations.songs),
      listFiles(locations.services, SERVICE_EXTENSION),
      listTemplates(locations.templates),
      listFiles(locations.scores, '.llsong'),
    ]);
  const scorePaths = new Set(scoreFiles.ok ? scoreFiles.value : []);
  counter.expect(
    songFiles.files.length +
      (scoreFiles.ok ? scoreFiles.value.length : 0) +
      (serviceFiles.ok ? serviceFiles.value.length : 0) +
      (templateFiles.ok ? templateFiles.value.length : 0),
  );
  const [songs, services, templates, media] = await Promise.all([
    loadFiles(
      {
        ok: true,
        value: [...songFiles.files, ...(scoreFiles.ok ? scoreFiles.value : [])],
      },
      {
        parse: (text, file) => {
          const parsed = parseSong(text, file);
          if (
            !parsed.ok ||
            Boolean(parsed.value.data.score) === scorePaths.has(file)
          ) {
            return parsed;
          }
          return {
            ok: false,
            error: {
              kind: 'invalid',
              reasonKind: 'invalid-content',
              file,
              field: 'score',
              message: 'The score marker does not match the library folder',
            },
          };
        },
        counter,
      },
    ).then(loaded => {
      scanned(
        songFiles.problems.length === 0 && scoreFiles.ok ? 'done' : 'failed',
      );
      return loaded;
    }),
    loadFiles(serviceFiles, {
      parse: parseService,
      counter,
      includeSaveTime: true,
    }),
    loadFiles(templateFiles, {
      parse: parseTemplate,
      counter,
      includeSaveTime: true,
    }),
    readMedia(locations),
  ]);
  return {
    songs: songs.items,
    songFolders: songFiles.folders,
    services: services.items,
    templates: templates.items,
    media: media.library,
    problems: [
      ...songFiles.problems,
      ...(scoreFiles.ok ? [] : [scoreFiles.error]),
      ...songs.problems,
      ...services.problems,
      ...templates.problems,
      ...media.problems,
    ],
  };
}

async function listTemplates(
  folder: string,
): Promise<Result<readonly string[], FileError>> {
  try {
    await mkdir(folder, {recursive: true});
  } catch (error: unknown) {
    return {
      ok: false,
      error: {
        kind: 'invalid',
        file: folder,
        field: '',
        message: error instanceof Error ? error.message : String(error),
        ...ioFailureDetails(error),
      },
    };
  }
  return listFiles(folder, SERVICE_EXTENSION);
}

async function readMedia(locations: DataLocations): Promise<MediaLibraryRead> {
  const location = settingsLocation(locations, MEDIA_AREA);
  const {data, problems} = await readSettingsFile(location, parseMediaList);
  const built = buildMediaLibrary({
    items: (data ?? EMPTY_MEDIA_LIST).items,
    mediaFolder: locations.media,
    listFile: location.file,
  });
  return {library: built.library, problems: [...problems, ...built.problems]};
}

function ignoredProblem(file: string, field: string): FileError {
  return {kind: 'invalid', file, field, message: IGNORED_FOLDER_MESSAGE};
}
