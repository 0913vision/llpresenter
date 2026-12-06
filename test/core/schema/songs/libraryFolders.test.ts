import {createSongId} from '@core/schema/common/ids';
import {parseContentEdit} from '@core/schema/services/contentEdit';
import {
  libraryFolderNameFault,
  parseLibraryFolders,
  readLibrarySongsDrag,
} from '@core/schema/songs/libraryFolders';
import {describe, expect, it} from 'vitest';

describe('library folder payloads', () => {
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
