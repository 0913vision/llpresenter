/** Displays old and new range separators consistently without changing stored data. */
export function displayReference(ref: string): string {
  return ref.replace(/(?<=\d)\s*[-~\uFF5E]\s*(?=\d)/gu, '~');
}

interface VerseNumber {
  readonly verse: number;
  readonly endVerse?: number | undefined;
}

/** The number shown for a verse or joined block. */
export function verseLabel({verse, endVerse}: VerseNumber): string {
  return endVerse === undefined ? String(verse) : `${verse}-${endVerse}`;
}

interface PassageEdge extends VerseNumber {
  readonly chapter: number;
}

/** Extends the shown reference to include any joined verse at its edges. */
export function displayPassageReference(
  ref: string,
  first: PassageEdge | undefined,
  last: PassageEdge | undefined,
): string {
  const match = /^(.+ )(\d+):(\d+)(?:[-~\uFF5E](?:(\d+):)?(\d+))?$/u.exec(ref);
  if (match === null) return displayReference(ref);
  const [, name, chapter, verse, endChapter = chapter, endVerse = verse] =
    match;
  const start = Number(verse);
  const end = Number(endVerse);
  const startsInJoin =
    first?.endVerse !== undefined &&
    first.chapter === Number(chapter) &&
    first.verse <= start &&
    start <= first.endVerse;
  const endsInJoin =
    last?.endVerse !== undefined &&
    last.chapter === Number(endChapter) &&
    last.verse <= end &&
    end <= last.endVerse;
  if (!startsInJoin && !endsInJoin) return displayReference(ref);
  if (
    startsInJoin &&
    endsInJoin &&
    first.verse === last.verse &&
    chapter === endChapter
  ) {
    return `${name}${chapter}:${verseLabel(first)}`;
  }
  const shownEnd = chapter === endChapter ? '' : `${endChapter}:`;
  return `${name}${chapter}:${startsInJoin ? first.verse : start}~${shownEnd}${endsInJoin ? last.endVerse : end}`;
}
