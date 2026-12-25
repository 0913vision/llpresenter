import type {BibleSearchHit} from '@core/schema/bible/bibleSearch';
import {parseReference} from './reference';

export interface IndexedVerse extends BibleSearchHit {
  readonly normalized: string;
}

function normalize(text: string): string {
  return text.replace(/[\s\p{P}]/gu, '');
}

export function indexVerse(ref: string, text: string): IndexedVerse {
  return {ref, text, normalized: normalize(text)};
}

export function verseQuery(input: string) {
  const term = input.trim();
  const reference = parseReference(term);
  if (reference.ok) return {reference: term, words: []};
  const words = term.split(/\s+/u).map(normalize).filter(Boolean);
  if (words.length === 1 && Array.from(words[0] ?? '').length < 2) {
    return {words: []};
  }
  return {words: [...new Set(words)]};
}

export function findVerses(
  index: readonly IndexedVerse[],
  words: readonly string[],
  limit: number,
) {
  const hits: BibleSearchHit[] = [];
  let count = 0;
  const [first, ...rest] = words;
  if (first === undefined) return {hits, count};
  for (const verse of index) {
    if (!verse.normalized.includes(first)) continue;
    if (!rest.every(word => verse.normalized.includes(word))) continue;
    count++;
    if (hits.length < limit) hits.push({ref: verse.ref, text: verse.text});
  }
  return {hits, count};
}

/** Map the matches back to the original spelling, including intervening punctuation. */
export function verseSnippet(text: string, words: readonly string[]) {
  const offsets: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (normalize(text.charAt(i))) offsets.push(i);
  }
  const normalized = normalize(text);
  const ranges = words
    .map(word => {
      const start = normalized.indexOf(word);
      return {
        start: offsets[start] ?? 0,
        end: (offsets[start + word.length - 1] ?? -1) + 1,
      };
    })
    .filter(range => range.end > range.start)
    .sort((a, b) => a.start - b.start);
  const first = ranges[0]?.start ?? 0;
  const start = Math.max(0, first - 12);
  const end = Math.min(text.length, start + 64);
  const parts: Array<{text: string; matched: boolean}> = [];
  let cursor = start;
  for (const range of ranges) {
    if (range.start >= end) break;
    if (range.start > cursor) {
      parts.push({text: text.slice(cursor, range.start), matched: false});
    }
    const stop = Math.min(end, range.end);
    if (stop > cursor) {
      parts.push({
        text: text.slice(Math.max(cursor, range.start), stop),
        matched: true,
      });
    }
    cursor = Math.max(cursor, stop);
  }
  if (cursor < end) parts.push({text: text.slice(cursor, end), matched: false});
  if (start > 0) parts.unshift({text: '…', matched: false});
  if (end < text.length) parts.push({text: '…', matched: false});
  return parts;
}
