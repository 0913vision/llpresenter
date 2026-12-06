import {parse, type DefaultTreeAdapterTypes} from 'parse5';
import {BIBLE_BOOKS, liveBibleOf, liveChapterCount} from '@core/bible';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {
  MOVED_VERSE_LABEL,
  isMovedVerse,
  parseLiveBibleChapter,
  type LiveBibleChapter,
} from '@core/schema/bible/liveBibleChapter';
import {BIBLE_LOOKUP_LIMITS} from '@core/schema/bible/bibleLookup';
import {matchesLiveVerseCount} from './liveVerseCount';

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
const VERSE_NUMBER = /^(\d+)(?:\s*\p{Dash}\s*(\d+))?$/u;
const SPLIT_VERSE_NUMBER = /^(\d+)([상하])$/u;

function element(node: Node): node is Element {
  return 'tagName' in node;
}

function attribute(node: Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}

function findElement(
  node: Node,
  predicate: (value: Element) => boolean,
): Element | undefined {
  if (element(node) && predicate(node)) return node;
  if (!('childNodes' in node)) return undefined;
  for (const child of node.childNodes) {
    const result = findElement(child, predicate);
    if (result) return result;
  }
  return undefined;
}

function content(node: Node, clean = false): string {
  if (
    element(node) &&
    clean &&
    (node.tagName === 'div' ||
      (node.tagName === 'font' && attribute(node, 'size') === '2'))
  ) {
    return '';
  }
  if (node.nodeName === '#text' && 'value' in node) return node.value;
  return 'childNodes' in node
    ? node.childNodes.map(child => content(child, clean)).join('')
    : '';
}

/**
 * The verse texts of one chapter, in order, read from the HTML of the live
 * Bible site, or `null` when the page holds no chapter.
 */
export function parseLiveChapter(html: string): LiveBibleChapter | null {
  // NOTE(0913vision): The site opens headings with <H VAL=1.0> or <H VAL=1.1> and closes
  // them with </font>. Balance the tag so it cannot swallow later verses.
  const container = findElement(
    parse(html.replace(/<h\s+val=1\.[01]>/giu, '<font size="2">')),
    node => attribute(node, 'id') === 'tdBible1',
  );
  if (!container) return null;
  const direct = container.childNodes.filter(
    node => element(node) && node.tagName === 'span',
  );
  const elements = direct.length
    ? direct
    : container.childNodes.flatMap(node =>
        element(node) && node.tagName === 'f'
          ? node.childNodes.filter(
              child => element(child) && child.tagName === 'span',
            )
          : [],
      );
  if (elements.length === 0) return null;
  const verses: Array<LiveBibleChapter[number]> = [];
  let numberedCount = 0;
  let previousHalf: string | undefined;
  for (const verse of elements) {
    const numberElement = findElement(verse, node =>
      (attribute(node, 'class') ?? '').split(/\s+/u).includes('number'),
    );
    const numberText = numberElement ? content(numberElement) : '';
    const label = numberText.trim();
    const text = content(verse, true).replace(numberText, '').trim();
    if (MOVED_VERSE_LABEL.test(label)) {
      verses.push({label, text});
      previousHalf = undefined;
      continue;
    }
    const split = SPLIT_VERSE_NUMBER.exec(label);
    const half = split?.[2];
    const [, start, end] = VERSE_NUMBER.exec(split?.[1] ?? label) ?? [];
    const number = Number(start);
    const endVerse = end === undefined ? number : Number(end);
    if (
      half &&
      previousHalf &&
      previousHalf !== half &&
      number === numberedCount
    ) {
      const previous = verses.at(-1);
      if (typeof previous !== 'string') return null;
      const halves = half === '하' ? [previous, text] : [text, previous];
      verses[verses.length - 1] = halves.filter(Boolean).join(' ');
      previousHalf = undefined;
      continue;
    }
    if (
      !Number.isSafeInteger(number) ||
      !Number.isSafeInteger(endVerse) ||
      number <= numberedCount ||
      (end !== undefined && endVerse <= number) ||
      endVerse > BIBLE_LOOKUP_LIMITS.verses
    ) {
      return null;
    }
    for (let missing = numberedCount + 1; missing < number; missing++) {
      verses.push('');
    }
    verses.push(end === undefined ? text : {text, endVerse});
    for (let continuation = number; continuation < endVerse; continuation++) {
      verses.push('');
    }
    numberedCount = endVerse;
    previousHalf = half;
  }
  return parseLiveBibleChapter(verses);
}

/** One chapter from the web: its verses, or why it could not be had. */
export type LiveChapterFetch =
  | {readonly ok: true; readonly verses: LiveBibleChapter}
  | {readonly ok: false; readonly reason: string};

async function fetchHtml(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/**
 * Downloads one chapter from the Korean Bible Society site and returns its
 * verse texts, or why not: a book or chapter that does not exist, a failed or
 * slow request (10 seconds), or a page that cannot be read.
 */
export async function fetchLiveChapter(
  book: number,
  chapter: number,
  translation: string = LIVE_BIBLE_ID,
): Promise<LiveChapterFetch> {
  const metadata = BIBLE_BOOKS[book - 1];
  const source = liveBibleOf(translation);
  if (
    !metadata ||
    !source ||
    !Number.isSafeInteger(chapter) ||
    chapter < 1 ||
    chapter > (liveChapterCount(translation, book) ?? 0)
  ) {
    return {ok: false, reason: 'no such book or chapter'};
  }
  const codes: Record<number, string> = {
    26: 'ezk',
    29: 'jol',
    32: 'jnh',
    34: 'nam',
    41: 'mrk',
    43: 'jhn',
    50: 'php',
  };
  const code = codes[book] ?? metadata.englishShort;
  const url = `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=${source.code}&book=${code}&chap=${chapter}`;
  try {
    const signal = AbortSignal.timeout(10000);
    const html = await fetchHtml(url, signal);
    let verses = parseLiveChapter(html);
    if (source.code === 'COG' && book === 18 && chapter === 24 && verses) {
      // NOTE(0913vision): The site's chapter selector puts Job 24:18–24 on a second page.
      const inset = parseLiveChapter(
        await fetchHtml(url.replace('chap=24', 'chap=(24)'), signal),
      );
      if (!inset) return {ok: false, reason: 'the page has no verses'};
      verses = parseLiveBibleChapter(
        verses.map((verse, index) =>
          verse === '' ? (inset[index] ?? '') : verse,
        ),
      );
    }
    if (verses === null) return {ok: false, reason: 'the page has no verses'};
    if (
      (source.code !== 'GAE' || verses.some(isMovedVerse)) &&
      !matchesLiveVerseCount({translation, book, chapter}, verses)
    ) {
      return {ok: false, reason: 'the page has an unexpected verse count'};
    }
    return {ok: true, verses};
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error
          ? error.message.startsWith('HTTP ')
            ? error.message
            : `${error.name}: ${error.message}`
          : String(error),
    };
  }
}
