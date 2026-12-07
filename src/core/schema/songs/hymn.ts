import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {jsonObject, positiveInteger} from '../common/primitives';

/** How many hymns each hymnal has. */
export const HYMN_COUNTS = {new: 645, unified: 558} as const;

/** The two hymnals a hymn can come from: `new` (새찬송가) or `unified` (통일찬송가). */
export type Hymnal = keyof typeof HYMN_COUNTS;

/** What each hymnal is called. */
export const HYMNAL_NAMES = {
  new: '새찬송가',
  unified: '통일찬송가',
} as const satisfies Readonly<Record<Hymnal, string>>;

/** One hymn, by its number in its hymnal. */
export const hymnSchema = v.pipe(
  jsonObject({
    hymnal: v.picklist(['new', 'unified']),
    number: positiveInteger,
  }),
  v.check(
    ({hymnal, number}) => number <= HYMN_COUNTS[hymnal],
    'The hymnal has no hymn of this number',
  ),
);

/** The hymn a title slide is the title of: its hymnal and its number in it. */
export type Hymn = ReadonlyKnown<v.InferOutput<typeof hymnSchema>>;

/** A hymn and its number as they are written, such as 새찬송가 91장. */
export function hymnLabel({hymnal, number}: Hymn): string {
  return `${HYMNAL_NAMES[hymnal]} ${number}장`;
}

/** The short list label and its full hymnal name for the tooltip. */
export function hymnListLabel(hymn: Hymn | undefined) {
  return hymn === undefined
    ? undefined
    : {text: `${hymn.number}장`, tooltip: hymnLabel(hymn)};
}

/** Removes the stored hymn's label from a legacy song name. */
export function withoutHymnLabel(title: string, hymn: Hymn): string {
  const label = hymnLabel(hymn);
  if (title === label) return '';
  return title.startsWith(`${label} `)
    ? title.slice(label.length).trimStart()
    : title;
}
