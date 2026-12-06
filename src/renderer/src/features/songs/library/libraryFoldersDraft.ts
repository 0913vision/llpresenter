import type {SongId} from '@core/schema/common/ids';
import type {LibraryRow} from './librarySearch';

export type FolderDraftMode = 'a' | 'b';

export interface DraftFolder {
  readonly id: string;
  readonly name: string;
  readonly songs: ReadonlySet<SongId>;
}

export interface DraftFolderRow {
  readonly folder: DraftFolder;
  readonly expanded: boolean;
}

interface DraftSongRow extends LibraryRow {
  readonly folderName?: string;
  readonly nested?: boolean;
}

export type DraftLibraryRow = DraftSongRow | DraftFolderRow;

export const DRAFT_FOLDER_NAME_LIMIT = 64;
const DRAFT_FOLDER_LIMIT = 50;
const DRAFT_FOLDER_SONG_LIMIT = 10_000;
const WINDOWS_DEVICE_NAME =
  /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu;
const FOLDER_ORDER = new Intl.Collator('ko', {numeric: true});

export function draftFolderFull(folder: DraftFolder): boolean {
  return folder.songs.size >= DRAFT_FOLDER_SONG_LIMIT;
}

export function draftFolderNameProblem(
  mode: FolderDraftMode,
  folders: readonly DraftFolder[],
  value: string,
): string | undefined {
  const name = value.trim();
  if (name.length === 0 || name.length > DRAFT_FOLDER_NAME_LIMIT) {
    return '이름 길이를 확인하십시오.';
  }
  if (
    mode === 'a' &&
    (['<', '>', ':', '"', '/', '\\', '|', '?', '*'].some(character =>
      name.includes(character),
    ) ||
      name.endsWith('.') ||
      Array.from(name).some(character => character.charCodeAt(0) < 32) ||
      WINDOWS_DEVICE_NAME.test(name))
  ) {
    return '폴더 이름에 사용할 수 없는 문자가 있거나 예약된 이름입니다.';
  }
  if (
    folders.some(folder => folder.name.toLowerCase() === name.toLowerCase())
  ) {
    return '같은 이름이 이미 있습니다.';
  }
  return folders.length >= DRAFT_FOLDER_LIMIT
    ? '더 이상 추가할 수 없습니다.'
    : undefined;
}

export function addDraftFolder(
  mode: FolderDraftMode,
  folders: readonly DraftFolder[],
  {id, name}: {readonly id: string; readonly name: string},
): readonly DraftFolder[] | undefined {
  if (draftFolderNameProblem(mode, folders, name) !== undefined) {
    return undefined;
  }
  return [...folders, {id, name: name.trim(), songs: new Set<SongId>()}].sort(
    (a, b) => FOLDER_ORDER.compare(a.name, b.name),
  );
}

export function fileDraftSong(
  mode: FolderDraftMode,
  folders: readonly DraftFolder[],
  {folderId, songId}: {readonly folderId: string; readonly songId: SongId},
): readonly DraftFolder[] {
  const target = folders.find(folder => folder.id === folderId);
  if (
    target === undefined ||
    target.songs.has(songId) ||
    draftFolderFull(target)
  ) {
    return folders;
  }
  return folders.map(folder => {
    if (folder === target) {
      return {...folder, songs: new Set([...folder.songs, songId])};
    }
    if (mode === 'b' || !folder.songs.has(songId)) return folder;
    const songs = new Set(folder.songs);
    songs.delete(songId);
    return {...folder, songs};
  });
}

export function draftLibraryRows({
  mode,
  rows,
  folders,
  open,
  collection,
  searching,
}: {
  readonly mode: FolderDraftMode | undefined;
  readonly rows: readonly LibraryRow[];
  readonly folders: readonly DraftFolder[];
  readonly open: ReadonlySet<string>;
  readonly collection: string | undefined;
  readonly searching: boolean;
}): readonly DraftLibraryRow[] {
  if (mode === undefined || folders.length === 0) return rows;
  if (mode === 'b') {
    const selected = folders.find(folder => folder.id === collection);
    return searching || selected === undefined
      ? rows
      : rows.filter(row => selected.songs.has(row.song.id));
  }
  const foldersBySong = new Map<SongId, DraftFolder>();
  for (const folder of folders) {
    for (const id of folder.songs) foldersBySong.set(id, folder);
  }
  if (searching) {
    return rows.map(row => ({
      ...row,
      folderName: foldersBySong.get(row.song.id)?.name ?? '최상위',
    }));
  }
  const nested = new Map<string, DraftSongRow[]>();
  const root: LibraryRow[] = [];
  for (const row of rows) {
    const folder = foldersBySong.get(row.song.id);
    if (folder === undefined) {
      root.push(row);
    } else if (open.has(folder.id)) {
      const children = nested.get(folder.id) ?? [];
      children.push({...row, nested: true});
      nested.set(folder.id, children);
    }
  }
  return [
    ...folders.flatMap(folder => [
      {folder, expanded: open.has(folder.id)},
      ...(nested.get(folder.id) ?? []),
    ]),
    ...root,
  ];
}
