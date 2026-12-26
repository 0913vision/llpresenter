import * as v from 'valibot';
import {createSongId} from '@core/schema/common/ids';
import {parseContentEdit} from '@core/schema/services/contentEdit';
import {
  folderSortsSchema,
  libraryFolderNameFault,
  parseLibraryFolders,
  readLibrarySongsDrag,
} from '@core/schema/songs/libraryFolders';
import {describe, expect, it} from 'vitest';

describe('library folder payloads', () => {
  it.each(['title', 'hymn'])(
    'accepts %s as the creation and sort choice',
    sort => {
      expect(
        parseContentEdit({type: 'library.folder.create', name: 'Folder', sort})
          .ok,
      ).toBe(true);
      expect(
        parseContentEdit({type: 'library.folder.sort', folder: 'Folder', sort})
          .ok,
      ).toBe(true);
    },
  );
  it('validates the saved relative paths and sort choices', () => {
    expect(
      v.safeParse(folderSortsSchema, [{folder: 'Folder', sort: 'hymn'}])
        .success,
    ).toBe(true);
    expect(
      v.safeParse(folderSortsSchema, [{folder: '../outside', sort: 'hymn'}])
        .success,
    ).toBe(false);
    expect(
      v.safeParse(folderSortsSchema, [{folder: 'Folder', sort: 'unknown'}])
        .success,
    ).toBe(false);
    expect(
      v.safeParse(folderSortsSchema, [
        {folder: 'Folder', sort: 'title'},
        {folder: 'Folder', sort: 'hymn'},
      ]).success,
    ).toBe(false);
  });
  it('rejects invalid sort choices', () => {
    expect(
      parseContentEdit({
        type: 'library.folder.create',
        name: 'Folder',
        sort: 'unknown',
      }).ok,
    ).toBe(false);
    expect(
      parseContentEdit({
        type: 'library.folder.sort',
        folder: 'Folder',
        sort: 'unknown',
      }).ok,
    ).toBe(false);
  });
  it.each(['찬양 2', ' 이름', '중간 공백', 'COM10'])(
    'preserves the valid Windows name %s',
    name => {
      expect(libraryFolderNameFault(name)).toBeUndefined();
      expect(parseLibraryFolders([name])).toEqual({ok: true, value: [name]});
      expect(
        parseContentEdit({type: 'library.folder.create', name}),
      ).toMatchObject({ok: true, value: {name}});
    },
  );

  it.each([
    '',
    '곡 ',
    '곡.',
    'a/b',
    'a\\b',
    '../other',
    'C:other',
    'NUL.txt',
    'COM¹',
    '.deleted',
    'a\n',
    'a'.repeat(256),
  ])('refuses the invalid folder name %s', name => {
    expect(libraryFolderNameFault(name)).toBeDefined();
    expect(parseLibraryFolders([name]).ok).toBe(false);
    expect(
      parseContentEdit({
        type: 'library.folder.rename',
        folder: 'Existing',
        name,
      }).ok,
    ).toBe(false);
  });

  it('validates the batch for drag and move, including moves to the root', () => {
    const id = createSongId('00000000-0000-4000-8000-000000000001');
    const restore = {
      type: 'library.folder.restore',
      name: 'Folder',
      sort: 'title',
      songs: [id],
    };
    const distribute = {
      type: 'library.folder.distribute',
      moves: [{id, folder: null}],
    };
    expect(parseContentEdit(restore).ok).toBe(true);
    expect(parseContentEdit({...restore, songs: [id, id]}).ok).toBe(false);
    expect(parseContentEdit(distribute).ok).toBe(true);
    expect(
      parseContentEdit({
        ...distribute,
        moves: [...distribute.moves, ...distribute.moves],
      }).ok,
    ).toBe(false);
    const move = {type: 'library.folder.move', folder: null, songs: [id]};
    expect(parseContentEdit(move)).toEqual({ok: true, value: move});
    expect(readLibrarySongsDrag(JSON.stringify([id]))).toEqual({
      ok: true,
      value: [id],
    });
    for (const songs of [[], [id, id], ['wrong id']]) {
      expect(parseContentEdit({...move, songs}).ok).toBe(false);
      expect(readLibrarySongsDrag(JSON.stringify(songs)).ok).toBe(false);
    }
    expect(readLibrarySongsDrag('{').ok).toBe(false);
    expect(
      parseContentEdit({type: 'library.folder.delete', folder: 'Existing'}).ok,
    ).toBe(false);
  });
});
