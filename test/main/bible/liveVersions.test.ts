import {readFile} from 'node:fs/promises';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {BibleChapterLibrary} from '@main/bible/chapterLibrary';
import {BibleLibrary} from '@main/bible/library';
import {fetchLiveChapter, parseLiveChapter} from '@main/bible/liveChapter';
import {
  isMovedVerse,
  numberedBibleVerses,
} from '@core/schema/bible/liveBibleChapter';
import {
  cogJoel,
  hanChapter,
  saeChapter,
} from '../../fixtures/main/bible/liveVersions';

afterEach(() => vi.unstubAllGlobals());

function cogPage(name: string) {
  return readFile(
    new URL(`../../fixtures/main/bible/cog-${name}.html.txt`, import.meta.url),
    'utf8',
  );
}

describe('live translation sources', () => {
  it.each([
    {name: 'num-17', book: 4, chapter: 17, count: 28, moved: []},
    {name: 'jdg-17', book: 7, chapter: 17, count: 13, moved: []},
    {name: '1ch-6', book: 13, chapter: 6, count: 66, moved: ['9:33']},
    {name: 'pro-5', book: 20, chapter: 5, count: 23, moved: ['6:22']},
    {name: 'isa-40', book: 23, chapter: 40, count: 31, moved: ['41:6', '41:7']},
    {name: 'hos-14', book: 28, chapter: 14, count: 10, moved: ['13:14']},
    {name: 'isa-10', book: 23, chapter: 10, count: 34, moved: []},
    {name: 'amo-1', book: 30, chapter: 1, count: 15, moved: []},
    {name: 'amo-2', book: 30, chapter: 2, count: 16, moved: []},
    {name: 'act-13', book: 44, chapter: 13, count: 52, moved: []},
  ])(
    'reads the full 공동번역 source page $name',
    async ({name, book, chapter, count, moved}) => {
      const html = await cogPage(name);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(html)));
      const result = await fetchLiveChapter(book, chapter, 'bsk-cog');
      if (!result.ok) throw Error(result.reason);
      const numbered = numberedBibleVerses(result.verses);
      expect(numbered).toHaveLength(count);
      expect(
        numbered.every(verse => typeof verse === 'string' && verse !== ''),
      ).toBe(true);
      expect(
        result.verses.filter(isMovedVerse).map(verse => verse.label),
      ).toEqual(moved);
    },
  );

  it.each([
    ['jdg-17', 3],
    ['isa-10', 18],
  ] as const)(
    'restores upper and lower text order for %s verse %i',
    async (name, verse) => {
      expect(parseLiveChapter(await cogPage(name))?.[verse - 1]).toMatch(
        /^Upper\b.*\bLower\b/u,
      );
    },
  );

  it.each([
    ['0:33', '9:34'],
    ['151:33', '9:34'],
    ['9:40001', '9:34'],
    ['9:33', '9:33'],
  ])(
    'rejects malformed or duplicate moved labels %s and %s',
    (first, second) => {
      expect(
        parseLiveChapter(`<div id="tdBible1">
      <span><b class="number">${first}</b>First</span>
      <span><b class="number">${second}</b>Second</span>
    </div>`),
      ).toBeNull();
    },
  );

  it('preserves the source order and resolves moved text at its printed address', async () => {
    const source = await cogPage('pro-5');
    const slot = parseLiveChapter(source)?.[6];
    if (slot === undefined || !isMovedVerse(slot)) {
      throw Error('Missing moved verse');
    }
    expect(slot.label).toBe('6:22');
    const target = `<div id="tdBible1">${Array.from(
      {length: 35},
      (_, index) => {
        const verse = index + 1;
        return verse === 22
          ? ''
          : `<span><b class="number">${verse}</b>Regular verse ${verse}</span>`;
      },
    ).join('')}</div>`;
    const fetch = vi
      .fn()
      .mockImplementation(
        async (url: string) =>
          new Response(url.endsWith('chap=5') ? source : target),
      );
    vi.stubGlobal('fetch', fetch);
    const library = new BibleLibrary(new BibleChapterLibrary([], () => {}));
    expect(await library.resolve('bsk-cog', '잠언 6:21')).toMatchObject({
      ok: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const result = await library.resolve('bsk-cog', '잠언 6:21-23');
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.verses).toEqual([
      {chapter: 6, verse: 21, text: 'Regular verse 21'},
      {chapter: 6, verse: 22, text: slot.text},
      {chapter: 6, verse: 23, text: 'Regular verse 23'},
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await library.resolve('bsk-cog', '잠언 6:22', true)).toMatchObject({
      ok: true,
      value: {displayRef: '잠언 6:22'},
    });
  });

  it.each(['klb', 'tkv'])(
    'does not fetch an unconfigured edition (%s)',
    async id => {
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      const result = await fetchLiveChapter(43, 3, id);
      expect(result.ok).toBe(false);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('reads each Korean Bible Society fixture', () => {
    expect(parseLiveChapter(hanChapter)).toEqual(['첫 절', '둘째 절']);
    expect(parseLiveChapter(saeChapter)).toEqual([
      '첫 절',
      {text: '이어진 본문', endVerse: 3},
      '',
    ]);
    expect(parseLiveChapter(cogJoel)).toHaveLength(21);
  });

  it.each([
    ['saeSong1', 17, 4],
    ['saeSong2', 17, 10],
    ['saeGenesis1', 31, 0],
  ])('reads the full chapter from %s', async (fixture, count, inlineLabel) => {
    const html = await readFile(
      new URL(`../../fixtures/main/bible/${fixture}.html.txt`, import.meta.url),
      'utf8',
    );
    const verses = parseLiveChapter(html);
    expect(verses).toHaveLength(count);
    expect(
      verses?.every(verse => typeof verse === 'string' && verse !== ''),
    ).toBe(true);
    expect(
      verses?.filter(verse => typeof verse === 'string').join(' '),
    ).not.toMatch(/\((?:여자|남자|친구들)\)/u);
    if (inlineLabel !== 0) {
      expect(verses?.[inlineLabel - 1]).toContain('. Sample');
    }
  });

  it.each([
    {book: 22, chapter: 1, translation: 'bsk-sae', label: '1', ok: false},
    {book: 22, chapter: 1, translation: 'bsk-sae', label: '17', ok: false},
    {book: 22, chapter: 1, translation: 'bsk-sae', label: '1-8', ok: false},
    {book: 22, chapter: 1, translation: 'bsk-sae', label: '1-9', ok: true},
    {book: 22, chapter: 1, translation: 'bsk-sae', label: '1-35', ok: false},
    {book: 29, chapter: 3, translation: 'bsk-cog', label: '1-5', ok: true},
    {book: 29, chapter: 3, translation: 'bsk-cog', label: '1-4', ok: false},
    {book: 29, chapter: 3, translation: 'bsk-han', label: '1-5', ok: false},
    {book: 29, chapter: 4, translation: 'bsk-cog', label: '1-21', ok: true},
  ])(
    'checks the count of book $book chapter $chapter in $translation with verse label $label',
    async ({book, chapter, translation, label, ok}) => {
      const html = `<div id="tdBible1"><span><b class="number">${label}</b>Sample text</span></div>`;
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(html)));
      expect(await fetchLiveChapter(book, chapter, translation)).toMatchObject(
        ok
          ? {ok: true}
          : {ok: false, reason: 'the page has an unexpected verse count'},
      );
    },
  );

  it('combines 공동번역 half-verses under their printed verse number', () => {
    const page = `<div id="tdBible1">
      <span><b class="number">1상</b>앞부분</span>
      <span><b class="number">1하</b>뒷부분</span>
      <span><b class="number">2</b>다음 절</span>
      </div>`;
    expect(parseLiveChapter(page)).toEqual(['앞부분 뒷부분', '다음 절']);
    expect(parseLiveChapter(page.replace('1상', '1'))).toBeNull();
  });

  it('uses the 공동번역 chapter and verse numbers for lookups', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(cogJoel));
    vi.stubGlobal('fetch', fetch);
    const library = new BibleLibrary(new BibleChapterLibrary([], () => {}));
    expect((await library.resolve('bsk-cog', '요엘 4:21')).ok).toBe(true);
    expect(await library.resolve('bsk-cog', '요엘 4:22')).toMatchObject({
      ok: false,
      error: {code: 'verse'},
    });
    expect(await library.resolve('bsk-cog', '말라기 4:1')).toMatchObject({
      ok: false,
      error: {code: 'chapter'},
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('version=COG&book=jol&chap=4'),
      expect.anything(),
    );
  });
});
