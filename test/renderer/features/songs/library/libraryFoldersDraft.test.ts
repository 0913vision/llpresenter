import {expect, it} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import {
  fixtureSong,
  libraryFixture,
} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {
  addDraftFolder,
  draftLibraryRows,
  fileDraftSong,
  type DraftFolder,
  type FolderDraftMode,
} from '@renderer/features/songs/library/libraryFoldersDraft';

const folders: readonly DraftFolder[] = [
  {id: 'first', name: 'Folder 2', songs: new Set()},
  {id: 'second', name: 'Folder 10', songs: new Set()},
];

const rows = libraryFixture([
  fixtureSong(1, 'Evening'),
  fixtureSong(2, 'Morning'),
])
  .list()
  .map(song => ({song}));
const firstSong = fixtureSong(1, 'Evening').song.id;
const secondSong = fixtureSong(2, 'Morning').song.id;

it('keeps existing folders and assignments when their capacity is reached', () => {
  const manyFolders = Array.from({length: 50}, (_, index) => ({
    id: String(index),
    name: `Folder ${index}`,
    songs: new Set<ReturnType<typeof createSongId>>(),
  }));
  expect(
    addDraftFolder('a', manyFolders, {id: 'new', name: 'New'}),
  ).toBeUndefined();

  const songs = new Set(
    Array.from({length: 10_000}, (_, index) =>
      createSongId(
        `00000000-0000-4000-8000-${String(index + 3).padStart(12, '0')}`,
      ),
    ),
  );
  const full = [
    {id: 'first', name: 'First', songs: new Set([firstSong])},
    {id: 'second', name: 'Second', songs},
  ];
  expect(
    fileDraftSong('a', full, {folderId: 'second', songId: firstSong}),
  ).toBe(full);
});

function addToFirst(mode: FolderDraftMode) {
  return fileDraftSong(mode, folders, {folderId: 'first', songId: firstSong});
}

it('trims folder names and sorts them numerically', () => {
  const added = addDraftFolder('a', folders, {id: 'third', name: ' Folder 3 '});
  expect(added?.map(folder => folder.name)).toEqual([
    'Folder 2',
    'Folder 3',
    'Folder 10',
  ]);
});

it.each([
  ' ',
  'folder 2',
  'Path/Subfolder',
  'CON.txt',
  'Folder.',
  'x'.repeat(65),
])('refuses the invalid folder name %s', name => {
  expect(addDraftFolder('a', folders, {id: 'new', name})).toBeUndefined();
});

it('allows a slash in a collection name and refuses an existing collection name', () => {
  expect(
    addDraftFolder('b', folders, {id: 'new', name: 'Quiet/Slow'}),
  ).toHaveLength(3);
  expect(
    addDraftFolder('b', folders, {id: 'new', name: 'Folder 2'}),
  ).toBeUndefined();
});

it('moves a song from its previous folder, ignoring an unknown destination or repeat drop', () => {
  const filed = addToFirst('a');
  expect(
    fileDraftSong('a', filed, {folderId: 'missing', songId: firstSong}),
  ).toBe(filed);
  expect(
    fileDraftSong('a', filed, {folderId: 'first', songId: firstSong}),
  ).toBe(filed);
  const moved = fileDraftSong('a', filed, {
    folderId: 'second',
    songId: firstSong,
  });
  expect(moved.map(folder => [...folder.songs])).toEqual([[], [firstSong]]);
});

it('adds the same song reference to two collections', () => {
  const filed = fileDraftSong('b', addToFirst('b'), {
    folderId: 'second',
    songId: firstSong,
  });
  expect(filed.map(folder => [...folder.songs])).toEqual([
    [firstSong],
    [firstSong],
  ]);
});

it('shows folders first, an open folder’s songs inside it, and unfiled songs at root', () => {
  const filed = addToFirst('a');
  const input = {
    mode: 'a',
    folders: filed,
    rows,
    collection: undefined,
    searching: false,
  } as const;
  const names = draftLibraryRows({...input, open: new Set(['first'])}).map(
    row =>
      'folder' in row
        ? row.folder.name
        : row.nested === true
          ? `  ${row.song.title}`
          : row.song.title,
  );
  expect(names).toEqual(['Folder 2', '  Evening', 'Folder 10', 'Morning']);
  expect(draftLibraryRows({...input, open: new Set()})).toHaveLength(3);
});

it('returns search matches in their input order with locations, including closed folders', () => {
  const filed = fileDraftSong('a', addToFirst('a'), {
    folderId: 'second',
    songId: secondSong,
  });
  expect(
    draftLibraryRows({
      mode: 'a',
      rows,
      folders: filed,
      open: new Set(['first']),
      collection: undefined,
      searching: true,
    }),
  ).toEqual([
    {...rows[0], folderName: 'Folder 2'},
    {...rows[1], folderName: 'Folder 10'},
  ]);
});

it('filters collection browsing and searches globally, including with a collection selected', () => {
  const input = {
    mode: 'b',
    rows,
    folders: addToFirst('b'),
    open: new Set<string>(),
    collection: 'first',
  } as const;
  expect(draftLibraryRows({...input, searching: false})).toEqual([rows[0]]);
  expect(draftLibraryRows({...input, searching: true})).toBe(rows);
  expect(
    draftLibraryRows({...input, collection: undefined, searching: false}),
  ).toBe(rows);
});

it('leaves existing songs at root without any folders or without the switch', () => {
  const input = {
    rows,
    open: new Set<string>(),
    collection: undefined,
    searching: false,
  };
  expect(draftLibraryRows({...input, mode: 'a', folders: []})).toBe(rows);
  expect(draftLibraryRows({...input, mode: undefined, folders})).toBe(rows);
});
