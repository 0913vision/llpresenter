import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {BIBLE_VERSE_COUNTS} from '@core/bible/bibleVerseCounts';
import {makeTempDir} from '@fixtures/tempDir';
import {readLiveChapter, writeLiveChapter} from '@main/bible/liveChapterDisk';

function versesOf(book: number, chapter: number): string[] {
  const count = BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1];
  if (count === undefined) throw Error('No such chapter');
  return Array.from({length: count}, (_, index) => `Verse ${index + 1}`);
}

describe('the disk copy of a live Bible chapter', () => {
  it('keeps different edition numbering in its own folder', async () => {
    const folder = await makeTempDir();
    const address = {book: 29, chapter: 4, translation: 'bsk-cog'};
    const verses = Array.from({length: 21}, (_, index) => `Verse ${index + 1}`);
    await writeLiveChapter(folder, {...address, verses});
    expect(await readLiveChapter(folder, address)).toEqual(verses);
    expect(await readdir(join(folder, 'live-cog'))).toEqual(['29-4.json']);
    expect(await readLiveChapter(folder, {book: 29, chapter: 4})).toBeNull();
    expect(await readLiveChapter(folder, {...address, book: 39})).toBeNull();
  });

  it('rejects a one-slot Song of Songs cache and accepts its replacement', async () => {
    const folder = await makeTempDir();
    const address = {book: 22, chapter: 1, translation: 'bsk-sae'};
    const directory = join(folder, 'live-sae');
    const file = join(directory, '22-1.json');
    await mkdir(directory);
    await writeFile(file, '["Old heading"]');
    expect(await readLiveChapter(folder, address)).toBeNull();

    await writeLiveChapter(folder, {...address, verses: ['Another heading']});
    expect(await readFile(file, 'utf8')).toBe('["Old heading"]');

    const verses = versesOf(22, 1);
    await writeLiveChapter(folder, {...address, verses});
    expect(await readLiveChapter(folder, address)).toEqual(verses);
  });

  it('keeps a chapter under live as its book and chapter, and reads it back', async () => {
    const folder = await makeTempDir();
    const verses = versesOf(43, 3);
    await writeLiveChapter(folder, {book: 43, chapter: 3, verses});
    expect(
      JSON.parse(await readFile(join(folder, 'live', '43-3.json'), 'utf8')),
    ).toEqual(verses);
    expect(await readLiveChapter(folder, {book: 43, chapter: 3})).toEqual(
      verses,
    );
    expect(await readdir(join(folder, 'live'))).toEqual(['43-3.json']);
  });

  it('reads a pre-existing plain string array', async () => {
    const folder = await makeTempDir();
    const verses = versesOf(45, 9);
    await mkdir(join(folder, 'live'));
    await writeFile(join(folder, 'live', '45-9.json'), JSON.stringify(verses));
    expect(await readLiveChapter(folder, {book: 45, chapter: 9})).toEqual(
      verses,
    );
  });

  it('round-trips a joined range with a blank continuation slot', async () => {
    const folder = await makeTempDir();
    const verses = [
      {text: 'Joined', endVerse: 2},
      '',
      ...versesOf(45, 9).slice(2),
    ];
    await writeLiveChapter(folder, {book: 45, chapter: 9, verses});
    expect(await readLiveChapter(folder, {book: 45, chapter: 9})).toEqual(
      verses,
    );
  });

  it.each([
    [{text: 'Joined', endVerse: 1}, ''],
    [{text: 'Joined', endVerse: 40001}, ''],
    [{text: 'Joined', endVerse: 2}, 'Conflicting text'],
    [
      {text: 'Joined', endVerse: 2},
      {text: 'Overlapping', endVerse: 3},
    ],
    [{text: '', endVerse: 2}, ''],
  ])('rejects invalid joined cache slots %#', async (first, second) => {
    const folder = await makeTempDir();
    await mkdir(join(folder, 'live'));
    const verses = [first, second, ...versesOf(45, 9).slice(2)];
    await writeFile(join(folder, 'live', '45-9.json'), JSON.stringify(verses));
    expect(await readLiveChapter(folder, {book: 45, chapter: 9})).toBeNull();
  });

  it('reads nothing from a missing, broken or wrong-length copy', async () => {
    const folder = await makeTempDir();
    expect(await readLiveChapter(folder, {book: 1, chapter: 1})).toBeNull();
    await writeLiveChapter(folder, {
      book: 1,
      chapter: 1,
      verses: versesOf(1, 1),
    });
    await writeFile(join(folder, 'live', '1-1.json'), '{bad');
    expect(await readLiveChapter(folder, {book: 1, chapter: 1})).toBeNull();
    await writeFile(join(folder, 'live', '1-1.json'), '["one"]');
    expect(await readLiveChapter(folder, {book: 1, chapter: 1})).toBeNull();
  });

  it('keeps nothing that does not fit the chapter, or a chapter the Bible does not have', async () => {
    const folder = await makeTempDir();
    await writeLiveChapter(folder, {book: 1, chapter: 1, verses: ['one']});
    await writeLiveChapter(folder, {
      book: 1,
      chapter: 1,
      verses: versesOf(1, 1).map(() => ' '),
    });
    await writeLiveChapter(folder, {book: 1, chapter: 51, verses: ['one']});
    expect(await readdir(folder)).toEqual([]);
    expect(await readLiveChapter(folder, {book: 0, chapter: 1})).toBeNull();
    expect(await readLiveChapter(folder, {book: 1, chapter: 51})).toBeNull();
  });
});
