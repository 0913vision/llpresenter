import {readFile} from 'node:fs/promises';
import {loadBibleChapterLibrary} from '@main/bible/chapterLibrary';
import {bibleFolder} from '@fixtures/main/bible/mockBibleFolder';
import {BIBLE_VERSE_COUNTS} from '@core/bible/bibleVerseCounts';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  fetchLiveChapter,
  parseLiveChapter,
} from '../../../src/main/bible/liveChapter';
import {BibleChapterLibrary} from '../../../src/main/bible/chapterLibrary';
import {BibleChapterCache} from '../../../src/main/bible/chapterCache';
import {BibleLibrary} from '../../../src/main/bible/library';
import {LIVE_BIBLE_ID} from '../../../src/core/schema/common/ids';

vi.mock('@main/bible/liveChapterDisk', async () => ({
  ...(await import('@fixtures/main/bible/mockBibleFolder')),
}));

const html =
  '<div id="tdBible1"><f><span><b class="number">1</b>alpha<font class="name">beta</font>gamma<div>heading</div><font size="2">footnote</font>&amp;delta</span><span><b class="number">3</b>last</span></f></div>';
afterEach(() => vi.unstubAllGlobals());
describe('live Bible chapters', () => {
  it('keeps the joined number from the Romans 9 page', async () => {
    const page = await readFile(
      new URL('../../fixtures/main/bible/romans9.html.txt', import.meta.url),
      'utf8',
    );
    expect(parseLiveChapter(page)).toEqual([
      {text: 'Joined text', endVerse: 2},
      '',
      'Third verse',
      'Fourth verse',
    ]);
  });
  it('accepts spacing and a Unicode dash in a joined number', () => {
    expect(
      parseLiveChapter(
        '<div id="tdBible1"><span><b class="number"> 1 &#x2013; 3 </b>one block</span></div>',
      ),
    ).toEqual([{text: 'one block', endVerse: 3}, '', '']);
  });
  it.each(['3-1', '1-1', '1-40001', '1~2', '2-3'])(
    'rejects malformed or overlapping verse numbers (%s)',
    number => {
      expect(
        parseLiveChapter(
          `<div id="tdBible1"><span><b class="number">1-2</b>one block</span><span><b class="number">${number}</b>another text</span></div>`,
        ),
      ).toBeNull();
    },
  );
  it.each([
    ['4~5', '4-5', [4]],
    ['5', '4-5', [4]],
    ['3~6', '3~6', [3, 4, 6]],
    ['3~4', '3~5', [3, 4]],
    ['5~6', '4~6', [4, 6]],
  ])(
    'resolves %s with the entire joined text exactly once',
    async (range, shown, numbers) => {
      const page =
        '<div id="tdBible1"><span><b class="number">3</b>Third</span><span><b class="number">4-5</b>Joined</span><span><b class="number">6</b>Sixth</span></div>';
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ok: true, text: async () => page}),
      );
      const library = new BibleLibrary(new BibleChapterLibrary([], () => {}));
      const result = await library.resolve(LIVE_BIBLE_ID, `로마서 9:${range}`);
      if (!result.ok) throw Error(result.error.message);
      expect(result.value.displayRef).toBe(`로마서 9:${shown}`);
      expect(result.value.verses.map(verse => verse.verse)).toEqual(numbers);
      expect(result.value.verses.find(verse => verse.verse === 4)).toEqual({
        chapter: 9,
        verse: 4,
        endVerse: 5,
        text: 'Joined',
      });
    },
  );
  it('cleans wrapped verses without adding spaces and preserves missing verse slots', () => {
    expect(parseLiveChapter(html)).toEqual([
      'alphabetagamma&delta',
      '',
      'last',
    ]);
    expect(
      parseLiveChapter(
        '<div id="tdBible1"><span><b class="number">1</b>one</span></div>',
      ),
    ).toEqual(['one']);
  });
  it('parses the site structure after malformed earlier markup', () => {
    const html =
      '<!doctype html><html><head><title>Example</title></head><body><a><div>heading</div></a><div id="tdBible1"><span><b class="number">1</b>alpha<font class="name">beta</font>gamma</span></div></body></html>';
    expect(parseLiveChapter(html)).toEqual(['alphabetagamma']);
  });
  it('handles HTTP, network and missing verse failures', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ok: false, status: 503})
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ok: true, text: async () => '<html></html>'});
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLiveChapter(43, 15)).toEqual({
      ok: false,
      reason: 'HTTP 503',
    });
    expect(await fetchLiveChapter(43, 15)).toEqual({
      ok: false,
      reason: 'Error: offline',
    });
    expect(await fetchLiveChapter(43, 15)).toEqual({
      ok: false,
      reason: 'the page has no verses',
    });
    expect(await fetchLiveChapter(99, 1)).toEqual({
      ok: false,
      reason: 'no such book or chapter',
    });
    expect(fetch.mock.calls[0]?.[0]).toContain('book=jhn&chap=15');
  });
  it('retries failures and caches successful chapters only for the session', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ok: true, text: async () => html});
    vi.stubGlobal('fetch', fetch);
    const onFetchProblem = vi.fn();
    const library = new BibleChapterLibrary([], () => {}, {onFetchProblem});
    expect(await library.chapter(LIVE_BIBLE_ID, 43, 15)).toBeNull();
    expect(onFetchProblem).toHaveBeenCalledWith({
      book: 43,
      chapter: 15,
      reason: 'Error: offline',
    });
    expect(await library.chapter(LIVE_BIBLE_ID, 43, 15)).toEqual([
      'alphabetagamma&delta',
      '',
      'last',
    ]);
    expect(await library.chapter(LIVE_BIBLE_ID, 43, 15)).toEqual([
      'alphabetagamma&delta',
      '',
      'last',
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    library.clear();
  });
  it('reads only cached live chapters during service refresh', async () => {
    const fetch = vi.fn().mockResolvedValue({ok: true, text: async () => html});
    vi.stubGlobal('fetch', fetch);
    const library = new BibleLibrary(new BibleChapterLibrary([], () => {}));
    const input = '요한복음 15:1';
    expect((await library.resolve(LIVE_BIBLE_ID, input, true)).ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect((await library.resolve(LIVE_BIBLE_ID, input)).ok).toBe(true);
    expect((await library.resolve(LIVE_BIBLE_ID, input, true)).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    library.clear();
  });
  it('keeps a fetched chapter on disk for the next launch, and fetches again when the disk has none', async () => {
    const folder = bibleFolder.create();
    const count = BIBLE_VERSE_COUNTS[0]?.[0];
    if (count === undefined) throw Error('Missing bounds');
    const page = `<div id="tdBible1">${Array.from(
      {length: count},
      (_, index) =>
        `<span><b class="number">${index + 1}</b>Verse ${index + 1}</span>`,
    ).join('')}</div>`;
    const fetch = vi.fn().mockResolvedValue({ok: true, text: async () => page});
    vi.stubGlobal('fetch', fetch);
    const first = await loadBibleChapterLibrary({
      folder,
      translations: [],
      onProblem: vi.fn(),
    });
    expect(await first.chapter(LIVE_BIBLE_ID, 1, 1)).toHaveLength(count);
    expect(bibleFolder.liveChapter(folder, 1, 1)).toHaveLength(count);
    first.clear();
    const next = await loadBibleChapterLibrary({
      folder,
      translations: [],
      onProblem: vi.fn(),
    });
    expect(await next.cachedLiveChapter(1, 1)).toHaveLength(count);
    expect(fetch).toHaveBeenCalledTimes(1);
    next.clear();
    bibleFolder.removeLiveChapter(folder, 1, 1);
    const emptied = await loadBibleChapterLibrary({
      folder,
      translations: [],
      onProblem: vi.fn(),
    });
    expect(await emptied.cachedLiveChapter(1, 1)).toBeNull();
    expect(await emptied.chapter(LIVE_BIBLE_ID, 1, 1)).toHaveLength(count);
    expect(fetch).toHaveBeenCalledTimes(2);
    emptied.clear();
  });
  it('keeps fetched live chapters across cache pressure and library refresh', async () => {
    const fetch = vi.fn().mockResolvedValue({ok: true, text: async () => html});
    vi.stubGlobal('fetch', fetch);
    const cache = new BibleChapterCache();
    const first = new BibleChapterLibrary([], () => {}, {cache});
    for (let chapter = 1; chapter <= 33; chapter++) {
      expect(await first.chapter(LIVE_BIBLE_ID, 1, chapter)).not.toBeNull();
    }
    first.clear(true);
    const second = new BibleChapterLibrary([], () => {}, {cache});
    expect(second.cachedChapter(LIVE_BIBLE_ID, 1, 1)).not.toBeNull();
    expect(await second.chapter(LIVE_BIBLE_ID, 1, 1)).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(33);
    second.clear();
  });
});
