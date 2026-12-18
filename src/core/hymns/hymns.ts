import type {Hymn, Hymnal} from '@core/schema/songs/hymn';
import newHymnal from './newHymnal.json';
import unifiedHymnal from './unifiedHymnal.json';

/** The titles of each hymnal, the one of number 1 first. */
const TITLES: Readonly<Record<Hymnal, readonly string[]>> = {
  new: newHymnal,
  unified: unifiedHymnal,
};

/** The title a hymn has in its hymnal. */
export function hymnTitle({hymnal, number}: Hymn): string {
  return TITLES[hymnal][number - 1] ?? '';
}

/** 새찬송가 91장, 통일 찬송가 91장, 찬송가 91장, and 91장 alone. */
const HYMN = /^(새|통일|구)?\s*(?:찬송가?)?\s*(\d{1,3})\s*장(?:\s+(.*))?$/u;

/** A hymn that a row names, and what the row says after it. */
export interface NamedHymn {
  readonly hymn: Hymn;
  readonly rest: string;
}

/** The hymn that a row starts with; without a hymnal it is of 새찬송가. */
export function hymnAt(row: string): NamedHymn | null {
  const [, edition, digits, rest = ''] = HYMN.exec(row.trim()) ?? [];
  if (digits === undefined) return null;
  const old = edition === '통일' || edition === '구';
  const hymn: Hymn = {
    hymnal: old ? 'unified' : 'new',
    number: Number(digits),
  };
  if (hymnTitle(hymn) === '') return null;
  return {hymn, rest: rest.trim().replace(/^\((.*)\)$/u, '$1')};
}

/** The hymn number in an imported song name or its final parenthesis. */
export function hymnInTitle(title: string): Hymn | undefined {
  const leading = hymnAt(title);
  if (leading !== null) return leading.hymn;
  const suffix = /\(([^()]*)\)\s*$/u.exec(title)?.[1];
  return suffix === undefined ? undefined : hymnAt(suffix)?.hymn;
}

function lettersOf(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, '');
}

const NEW_TITLE_NUMBERS = new Map<string, number | undefined>();
for (const [index, title] of newHymnal.entries()) {
  const key = lettersOf(title);
  NEW_TITLE_NUMBERS.set(
    key,
    NEW_TITLE_NUMBERS.has(key) ? undefined : index + 1,
  );
}

/** The unique new hymnal title matching a song name. */
export function hymnByTitle(title: string): Hymn | undefined {
  const number = NEW_TITLE_NUMBERS.get(lettersOf(title));
  return number === undefined ? undefined : {hymnal: 'new', number};
}

/** Whether a text is the title of a hymn, however it is spaced. */
export function isTitleOf(hymn: Hymn, text: string): boolean {
  return lettersOf(hymnTitle(hymn)) === lettersOf(text);
}
