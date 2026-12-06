import {readFile} from 'node:fs/promises';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {BibleChapterLibrary} from '@main/bible/chapterLibrary';
import {BibleLibrary} from '@main/bible/library';
import {fetchLiveChapter, parseLiveChapter} from '@main/bible/liveChapter';
import {
  cogJoel,
  hanChapter,
  saeChapter,
} from '../../fixtures/main/bible/liveVersions';

afterEach(() => vi.unstubAllGlobals());

describe('live translation sources', () => {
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
