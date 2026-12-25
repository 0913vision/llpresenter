import {createTranslationId} from '@core/schema/common/ids';
import {join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import type {Translation} from '@core/schema/bible/bible';
import type {FileError} from '@core/schema/common/fileFormat';
import * as chapterFile from '@main/bible/chapterFile';
import {loadBibleLibrary} from '@main/bible/library';
import {
  parsedTranslation,
  translationFile,
} from '@fixtures/core/bible/testFiles';
import {bibleFolder} from '@fixtures/main/bible/mockBibleFolder';

vi.mock('@main/bible/chapterFile', async () => ({
  ...(await import('@fixtures/main/bible/mockBibleFolder')),
}));

function installed(file = 'sample.llbible', id = 'sample'): Translation {
  return {
    id: parsedTranslation({...translationFile([]), id}).id,
    name: 'Invented translation',
    lang: 'ko',
    file,
    default: false,
  };
}

async function setup(
  translation: ReturnType<typeof translationFile> | 'broken' = translationFile([
    43, 57,
  ]),
) {
  const folder = bibleFolder.create();
  const file = join(folder, 'sample.llbible');
  if (translation === 'broken') bibleFolder.breakFile(file);
  else bibleFolder.put(file, translation);
  const onProblem = vi.fn<(problem: FileError) => void>();
  const library = await loadBibleLibrary({
    folder,
    translations: [installed()],
    onProblem,
  });
  return {folder, file, library, onProblem};
}

describe('indexed Bible passage library', () => {
  it('loads partial translation headers and resolves cached passages', async () => {
    const translation = {...translationFile([43, 57]), extension: {kept: true}};
    const {file, library, onProblem} = await setup(translation);
    expect(library.translations).toHaveLength(1);
    expect(library.translations[0]).toMatchObject({extension: {kept: true}});
    const result = await library.resolve('sample', 'John3:16-18');
    expect(result).toMatchObject({
      ok: true,
      value: {verses: [{verse: 16}, {verse: 17}, {verse: 18}]},
    });
    expect(await library.resolve('sample', 'Philemon1:1')).toMatchObject({
      ok: true,
    });
    bibleFolder.remove(file);
    expect(await library.resolve('sample', 'John3:16-18')).toEqual(result);
    expect(await library.resolve('missing', 'John3:16')).toMatchObject({
      ok: false,
      error: {code: 'translation'},
    });
    expect(onProblem).not.toHaveBeenCalled();
    library.clear();
    expect(library.translations).toEqual([]);
    expect(await library.resolve('sample', 'John3:16')).toMatchObject({
      ok: false,
      error: {code: 'translation'},
    });
  });

  it.each([
    ['John22:1', 'chapter'],
    ['John3:40', 'verse'],
    ['John3:16-99', 'verse'],
    ['John3:35-4:9', 'verse'],
    ['John4:2-3:16', 'reversed'],
    ['Genesis1:1', 'missingBook'],
    ['John', 'syntax'],
  ])(
    'rejects %s from the header without reading any chapter',
    async (input, code) => {
      const {library} = await setup();
      const read = vi.spyOn(chapterFile, 'readBibleChapter');
      expect(await library.resolve('sample', input)).toMatchObject({
        ok: false,
        error: {code},
      });
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('reads only the requested chapters and preserves omitted slots across a boundary', async () => {
    const value = translationFile();
    value.books[0]?.chapters[2]?.splice(34, 2, '', 'Invented final sentence.');
    value.books[0]?.chapters[3]?.splice(0, 2, '', 'Invented next sentence.');
    const {library} = await setup(value);
    const read = vi.spyOn(chapterFile, 'readBibleChapter');
    expect(await library.resolve('sample', 'John3:35-4:2')).toMatchObject({
      ok: true,
      value: {
        verses: [
          {chapter: 3, verse: 36, text: 'Invented final sentence.'},
          {chapter: 4, verse: 2, text: 'Invented next sentence.'},
        ],
      },
    });
    expect(read.mock.calls.map(([, book, chapter]) => [book, chapter])).toEqual(
      [
        [43, 3],
        [43, 4],
      ],
    );
    expect(await library.resolve('sample', 'John3:35')).toMatchObject({
      ok: false,
      error: {code: 'omitted'},
    });
  });

  it('allows the verse-count limit and rejects a larger range before any reads', async () => {
    const value = translationFile();
    const first = Array<string>(20_000).fill('');
    const second = [...first];
    first[0] = 'Invented first sentence.';
    second[0] = 'Invented second sentence.';
    value.books[0]?.chapters.splice(0, 2, first, second);
    const {library} = await setup(value);
    const read = vi.spyOn(chapterFile, 'readBibleChapter');
    expect(await library.resolve('sample', 'John1:1-3:1')).toMatchObject({
      ok: false,
      error: {code: 'verse'},
    });
    expect(read).not.toHaveBeenCalled();
    expect(await library.resolve('sample', 'John1:1-2:20000')).toMatchObject({
      ok: true,
      value: {
        verses: [
          {chapter: 1, verse: 1},
          {chapter: 2, verse: 1},
        ],
      },
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('returns a translation error and warns once after an uncached read fails', async () => {
    const {file, library, onProblem} = await setup();
    await library.resolve('sample', 'John3:16');
    bibleFolder.remove(file);
    expect(await library.resolve('sample', 'John4:1')).toMatchObject({
      ok: false,
      error: {code: 'translation'},
    });
    expect(await library.resolve('sample', 'John3:16')).toMatchObject({
      ok: false,
      error: {code: 'translation'},
    });
    expect(onProblem).toHaveBeenCalledOnce();
  });

  it('skips a file it cannot read and says so once', async () => {
    const {library, onProblem} = await setup('broken');
    expect(library.translations).toEqual([]);
    expect(onProblem).toHaveBeenCalledOnce();
  });
});

it('shares a first read, cancels the older query and releases the index on a translation change', async () => {
  const {library} = await setup(translationFile([57]));
  const request = {
    translation: createTranslationId('sample'),
    input: 'Invented',
    limit: 2,
  };
  const older = library.search(request);
  const newer = library.search({...request, input: 'verse8'});
  expect((await older).count).toBe(0);
  expect(await newer).toMatchObject({count: 1, hits: [{ref: '빌레몬서 1:8'}]});
  expect((await library.search(request)).count).toBe(8);
  expect(await library.search({...request, input: '몬 1'})).toMatchObject({
    count: 1,
    hits: [{ref: '빌레몬서 1'}],
  });
  expect(
    (
      await library.search({
        ...request,
        translation: createTranslationId('missing'),
      })
    ).count,
  ).toBe(0);
  expect((await library.search(request)).count).toBe(8);
  library.clear();
});
