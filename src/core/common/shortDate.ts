const DATE_OPTIONS = {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
} as const;
const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', DATE_OPTIONS);
const WITH_YEAR = new Intl.DateTimeFormat('ko-KR', {
  ...DATE_OPTIONS,
  year: 'numeric',
});

/** Formats a list date in Seoul, adding the year for an older or future entry. */
export function shortDate(time: number, now: number): string {
  const year = WITH_YEAR.formatToParts(time).find(part => part.type === 'year');
  const current = WITH_YEAR.formatToParts(now).find(
    part => part.type === 'year',
  );
  return year?.value === current?.value
    ? DATE_FORMAT.format(time)
    : WITH_YEAR.format(time);
}

/** Formats a broadcast date without the year. */
export function monthDay(time: number): string {
  return DATE_FORMAT.format(time);
}
