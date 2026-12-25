import {expect, it} from 'vitest';
import {
  parseMediaFolderRequest,
  pictureFileName,
  validMediaName,
  mediaStem,
} from '@core/schema/media/mediaPath';
import {
  parseMediaDocument,
  parseMediaImportRequest,
} from '@core/schema/media/mediaEdit';
import {parseMediaImportJournal} from '@core/schema/media/mediaImportJournal';

it.each(['A/B', '배경/사진 1'])('accepts a local folder %s', folder => {
  expect(parseMediaFolderRequest({folder}).ok).toBe(true);
  expect(
    parseMediaImportRequest({source: {kind: 'dialog'}, playlist: null, folder})
      .ok,
  ).toBe(true);
  expect(
    parseMediaImportJournal({
      version: 1,
      mediaId: '00000000-0000-4000-8000-000000000001',
      file: 'a.jpg',
      folder,
    }).ok,
  ).toBe(true);
});
it.each([
  '',
  '../A',
  'A/.deleted',
  'C:/X',
  'A\\B',
  'A//B',
  'A/CON',
  '1/2/3/4/5/6/7/8/9',
  'A'.repeat(256),
])('rejects an unsafe folder %s', folder => {
  expect(parseMediaFolderRequest({folder}).ok).toBe(false);
  expect(
    parseMediaImportRequest({source: {kind: 'dialog'}, playlist: null, folder})
      .ok,
  ).toBe(false);
  expect(
    parseMediaImportJournal({
      version: 1,
      mediaId: '00000000-0000-4000-8000-000000000001',
      file: 'a.jpg',
      folder,
    }).ok,
  ).toBe(false);
});
it('bounds the folder snapshot and rejects invalid paths', () => {
  const document = {
    name: 'media',
    revision: 1,
    access: 'editable',
    value: {
      format: 'llmedia',
      schemaVersion: 1,
      items: [],
      playlists: [],
      audioPlaylists: [],
    },
  };
  expect(parseMediaDocument({...document, folders: ['A', 'A/B']}).ok).toBe(
    true,
  );
  expect(parseMediaDocument({...document, folders: ['A/..']}).ok).toBe(false);
  expect(
    parseMediaDocument({
      ...document,
      folders: Array.from({length: 10001}, () => 'A'),
    }).ok,
  ).toBe(false);
});

it('keeps the base name and replaces illegal characters for generated pictures', () => {
  expect(mediaStem('A/B/사진.2.jpg')).toBe('사진.2');
  expect(pictureFileName('  A:B?  ')).toBe('A B');
  expect(validMediaName(pictureFileName('CON'))).toBe(true);
  expect(validMediaName('NUL.png')).toBe(false);
});
