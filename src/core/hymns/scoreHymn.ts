import {HYMN_COUNTS, type Hymn} from '@core/schema/songs/hymn';

/** The hymn number at the start of a score's filename. */
export function scoreHymn(title: string): Hymn | undefined {
  const match = /^(?:찬\s*)?(\d{1,3})(?!\d)/u.exec(title.trim());
  const number = Number(match?.[1]);
  return number >= 1 && number <= HYMN_COUNTS.new
    ? {hymnal: 'new', number}
    : undefined;
}
