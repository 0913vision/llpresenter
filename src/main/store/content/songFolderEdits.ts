import {mainStall} from '../../base/mainStall';
import {lstat, mkdir, readdir, rename, rmdir} from 'node:fs/promises';
import type {Stats} from 'node:fs';
import {basename, dirname, join, relative} from 'node:path';
import {
  isHymnFolder,
  LIBRARY_FOLDER_LIMIT,
  libraryFolderNameFault,
} from '@core/schema/songs/libraryFolders';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import type {Song} from '@core/schema/songs/song';
import {isMissingFile} from '../../base/files/fsErrors';
import type {DocumentCollection, StoredDocument} from '../files/documents';
import {isInside} from '../locations/locations';
import {refuse} from './contentWriteCoordinator';

export type SongFolderEdit = Extract<
  ContentEdit,
  {type: `library.folder.${string}`}
>;

const FOLDER_NAMES = new Intl.Collator('ko', {numeric: true});

interface SongPaths {
  readonly song: StoredDocument<Song>;
  readonly to: string;
}

/** Tracks the library's disk folders and applies their edits inside the content queue. */
export class SongFolderEdits {
  private folders: Set<string>;

  follow(folders: readonly string[]): void {
    this.folders = new Set(folders);
  }

  constructor(
    private readonly root: string,
    private readonly songs: DocumentCollection<Song>,
    folders: readonly string[],
  ) {
    this.folders = new Set(folders);
  }

  list(): readonly string[] {
    return [...this.folders].sort(
      (a, b) =>
        Number(isHymnFolder(b)) - Number(isHymnFolder(a)) ||
        FOLDER_NAMES.compare(a, b),
    );
  }

  async apply(
    edit: SongFolderEdit,
    pending: readonly string[],
  ): Promise<EditResult> {
    const finish = mainStall.busy('library');
    try {
      return await this.applyEdit(edit, pending);
    } finally {
      finish();
    }
  }

  private async applyEdit(
    edit: SongFolderEdit,
    pending: readonly string[],
  ): Promise<EditResult> {
    switch (edit.type) {
      case 'library.folder.distribute': {
        const moves: SongPaths[] = [];
        for (const {id, folder} of edit.moves) {
          const song = this.songs.get(id);
          if (!song || song.data.score) {
            return refuse('invalid', 'Cannot move this song');
          }
          const destination =
            folder === null ? this.root : await this.directory(folder);
          if (relative(dirname(song.file), destination) !== '') {
            moves.push({song, to: join(destination, basename(song.file))});
          }
        }
        await this.applyMoves(moves, pending);
        return done('songs');
      }
      case 'library.folder.restore':
      case 'library.folder.create':
        if (isHymnFolder(edit.name)) {
          return refuse('invalid', 'The hymn folder is fixed');
        }
        if (this.folders.size >= LIBRARY_FOLDER_LIMIT) {
          return refuse('invalid', 'The song library has too many folders');
        }
        await this.checkName(edit.name);
        await mkdir(this.root, {recursive: true});
        await mkdir(join(this.root, edit.name));
        this.folders.add(edit.name);
        if (edit.type === 'library.folder.restore') {
          try {
            const songs = edit.songs.map(id => {
              const song = this.songs.get(id);
              if (
                !song ||
                song.data.score ||
                relative(this.root, dirname(song.file)) !== ''
              ) {
                throw new Error(
                  'A displaced song is no longer at the library root',
                );
              }
              return song;
            });
            await this.moveSongs(songs, join(this.root, edit.name), pending);
          } catch (error: unknown) {
            await rmdir(join(this.root, edit.name));
            this.folders.delete(edit.name);
            throw error;
          }
        }
        return done(edit.name);
      case 'library.folder.sort':
        if (isHymnFolder(edit.folder)) {
          return refuse('invalid', 'The hymn folder has a fixed sort');
        }
        await this.directory(edit.folder);
        return done(edit.folder);
      case 'library.folder.rename':
        if (isHymnFolder(edit.folder) || isHymnFolder(edit.name)) {
          return refuse('invalid', 'The hymn folder is fixed');
        }
        return this.renameFolder(edit.folder, edit.name, pending);
      case 'library.folder.delete':
        if (isHymnFolder(edit.folder)) {
          return refuse('invalid', 'The hymn folder is fixed');
        }
        return this.deleteFolder(edit.folder, edit.confirmed, pending);
      case 'library.folder.move': {
        const to =
          edit.folder === null ? this.root : await this.directory(edit.folder);
        const songs = edit.songs.map(id => this.songs.get(id));
        if (songs.some(song => song === undefined)) {
          return refuse('not-found', 'A song to move is missing');
        }
        if (songs.some(song => song?.data.score)) {
          return refuse('invalid', 'Scores cannot move to song folders');
        }
        await this.moveSongs(
          songs.filter(song => song !== undefined),
          to,
          pending,
        );
        return done(edit.folder ?? 'songs');
      }
    }
  }

  /** Restores a deleted song at the root if its original folder has gone. */
  restorePath(file: string): string {
    const folder = songFolderOf(this.root, file);
    return folder === undefined || this.folders.has(folder)
      ? file
      : join(this.root, basename(file));
  }

  private async directory(name: string): Promise<string> {
    const path = join(this.root, name);
    if (
      !this.folders.has(name) ||
      (await entry(path))?.isDirectory() !== true
    ) {
      throw new Error('The song folder is missing');
    }
    return path;
  }

  private async checkName(name: string, except?: string): Promise<void> {
    if (libraryFolderNameFault(name) !== undefined) {
      throw new Error('Invalid song folder name');
    }
    const names = await rootNames(this.root);
    if (names.some(other => other !== except && sameName(other, name))) {
      throw new Error('The song folder name is taken');
    }
  }

  private async renameFolder(
    folder: string,
    name: string,
    pending: readonly string[],
  ): Promise<EditResult> {
    const from = await this.directory(folder);
    if (folder === name) return done(name);
    const to = join(this.root, name);
    await this.checkName(name, folder);
    checkPending([from, to], pending);
    await rename(from, to);
    for (const song of this.songsIn(folder)) {
      this.songs.relocate(song, join(to, basename(song.file)));
    }
    this.folders.delete(folder);
    this.folders.add(name);
    return done(name);
  }

  private async deleteFolder(
    folder: string,
    confirmed: boolean,
    pending: readonly string[],
  ): Promise<EditResult> {
    const path = await this.directory(folder);
    checkPending([path], pending);
    const songs = this.songsIn(folder);
    if (songs.length > 0 && !confirmed) {
      return refuse(
        'stale',
        'Confirm moving the folder songs to the library root',
      );
    }
    const files = new Set(songs.map(song => basename(song.file)));
    if ((await readdir(path)).some(name => !files.has(name))) {
      return refuse(
        'invalid',
        'The folder contains files or folders outside the library',
      );
    }
    await this.moveSongs(songs, this.root, pending);
    await rmdir(path);
    this.folders.delete(folder);
    return done(folder);
  }

  private songsIn(folder: string): ReadonlyArray<StoredDocument<Song>> {
    return this.songs
      .all()
      .filter(song => songFolderOf(this.root, song.file) === folder);
  }

  private async moveSongs(
    songs: ReadonlyArray<StoredDocument<Song>>,
    destination: string,
    pending: readonly string[],
  ): Promise<void> {
    const moves = songs
      .filter(song => relative(dirname(song.file), destination) !== '')
      .map(song => ({song, to: join(destination, basename(song.file))}));
    await this.applyMoves(moves, pending);
  }

  private async applyMoves(
    moves: readonly SongPaths[],
    pending: readonly string[],
  ): Promise<void> {
    checkPending(
      moves.flatMap(({song, to}) => [song.file, to]),
      pending,
    );
    await this.checkMoves(moves);
    const completed: SongPaths[] = [];
    try {
      for (const {song, to} of moves) {
        await checkDestination(to);
        await rename(song.file, to);
        completed.push({song, to});
      }
    } catch (error: unknown) {
      for (const {song, to} of completed.reverse()) {
        await rename(to, song.file);
      }
      throw error;
    }
    for (const {song, to} of completed) this.songs.relocate(song, to);
  }

  private async checkMoves(moves: readonly SongPaths[]): Promise<void> {
    const destinations = new Set<string>();
    for (const {song, to} of moves) {
      const parent = songFolderOf(this.root, song.file);
      if (parent !== undefined) await this.directory(parent);
      if ((await entry(song.file))?.isFile() !== true) {
        throw new Error('A song file is missing');
      }
      const key = to.toUpperCase();
      if (destinations.has(key)) {
        throw new Error('Two songs have the same file name');
      }
      destinations.add(key);
      await checkDestination(to);
    }
  }
}

export function songFolderOf(root: string, file: string): string | undefined {
  const folder = relative(root, dirname(file));
  return folder !== '' && libraryFolderNameFault(folder) === undefined
    ? folder
    : undefined;
}

async function rootNames(root: string): Promise<readonly string[]> {
  try {
    return await readdir(root);
  } catch (error: unknown) {
    if (isMissingFile(error)) return [];
    throw error;
  }
}

async function entry(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error: unknown) {
    if (isMissingFile(error)) return undefined;
    throw error;
  }
}

async function checkDestination(path: string): Promise<void> {
  if ((await entry(path)) !== undefined) {
    throw new Error('A file already exists at the song destination');
  }
}

function sameName(left: string, right: string): boolean {
  return left.toUpperCase() === right.toUpperCase();
}

function checkPending(
  paths: readonly string[],
  pending: readonly string[],
): void {
  if (paths.some(path => pending.some(file => isInside(file, path)))) {
    throw new Error('Save the affected songs before moving them');
  }
}

function done(id: string): EditResult {
  return {ok: true, value: {id, revision: null}};
}
