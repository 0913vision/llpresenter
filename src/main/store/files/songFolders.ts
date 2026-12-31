import {mkdir, readdir, lstat} from 'node:fs/promises';
import {extname, join} from 'node:path';
import type {Result} from '@core/common/result';
import {ioFailureDetails} from '@core/common/ioFailure';
import type {FileError} from '@core/schema/common/fileFormat';
import {
  HYMN_FOLDER,
  isHymnFolder,
  LIBRARY_FOLDER_LIMIT,
  libraryFolderNameFault,
} from '@core/schema/songs/libraryFolders';
import {isMissingFile} from '../../base/files/fsErrors';

export const SONG_EXTENSION = '.llsong';

/** Reads the song root followed by its immediate, real subdirectories. */
export async function listSongFolders(root: string) {
  const problems: FileError[] = [];
  try {
    await mkdir(join(root, HYMN_FOLDER), {recursive: true});
    if (!(await lstat(join(root, HYMN_FOLDER))).isDirectory()) {
      throw new Error('The fixed hymn folder is not a real directory');
    }
  } catch (error: unknown) {
    problems.push({
      kind: 'read' as const,
      file: join(root, HYMN_FOLDER),
      field: '',
      message: error instanceof Error ? error.message : String(error),
      ...ioFailureDetails(error),
    });
  }
  return scanSongFolders(root, problems);
}

/** Lists an existing library without creating the fixed folder in a backup. */
export async function scanSongFolders(
  root: string,
  problems: FileError[] = [],
  filename?: string,
) {
  const top = await readDirectory(root);
  const folders: string[] = [];
  const files: string[] = [];
  if (!top.ok) return {folders, files, problems: [...problems, top.error]};
  files.push(...songFiles(root, top.value, filename));
  for (const entry of [...top.value].sort(
    (a, b) => Number(isHymnFolder(b.name)) - Number(isHymnFolder(a.name)),
  )) {
    if (
      !entry.isDirectory() ||
      libraryFolderNameFault(entry.name) !== undefined
    ) {
      continue;
    }
    if (folders.length === LIBRARY_FOLDER_LIMIT) {
      problems.push({
        kind: 'read',
        file: root,
        field: '',
        message: 'The song library has too many folders',
      });
      break;
    }
    const folder = join(root, entry.name);
    const listed = await readDirectory(folder);
    if (!listed.ok) {
      problems.push(listed.error);
      continue;
    }
    folders.push(entry.name);
    for (const file of songFiles(folder, listed.value, filename)) {
      files.push(file);
    }
    await nestedSongs(folder, listed.value, {files, problems, filename});
  }
  return {folders, files, problems};
}

async function nestedSongs(
  root: string,
  entries: readonly NamedEntry[],
  result: {
    files: string[];
    problems: FileError[];
    filename: string | undefined;
  },
): Promise<void> {
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = join(root, entry.name);
    const listed = await readDirectory(folder);
    if (!listed.ok) {
      result.problems.push(listed.error);
      continue;
    }
    result.files.push(...songFiles(folder, listed.value, result.filename));
    await nestedSongs(folder, listed.value, result);
  }
}

type NamedEntry = Awaited<ReturnType<typeof readEntries>>[number];

function songFiles(
  folder: string,
  entries: readonly NamedEntry[],
  filename?: string,
): string[] {
  return entries
    .filter(
      entry =>
        entry.isFile() &&
        (filename === undefined
          ? extname(entry.name) === SONG_EXTENSION
          : entry.name === filename),
    )
    .map(entry => join(folder, entry.name));
}

async function readEntries(folder: string) {
  return (await readdir(folder, {withFileTypes: true})).sort((a, b) =>
    a.name < b.name ? -1 : Number(a.name !== b.name),
  );
}

async function readDirectory(
  folder: string,
): Promise<Result<readonly NamedEntry[], FileError>> {
  try {
    return {ok: true, value: await readEntries(folder)};
  } catch (error: unknown) {
    if (isMissingFile(error)) return {ok: true, value: []};
    return {
      ok: false,
      error: {
        kind: 'read',
        file: folder,
        field: '',
        message: error instanceof Error ? error.message : String(error),
        ...ioFailureDetails(error),
      },
    };
  }
}
