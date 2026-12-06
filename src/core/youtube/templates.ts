/** A single scripture passage in reading order. */
export interface Passage {
  book: string;
  chapter: string | number;
  verseStart: string | number;
  verseEnd: string | number;
  endChapter?: number;
}

/** A song title and its optional hymn number. */
export interface Song {
  title: string;
  hymnNumber?: number;
}

/** Values available when filling a template, including the current local date. */
export interface WorshipSnapshot {
  /** Today's local date at fill time, formatted as YYYY.MM.DD; not a service field. */
  today: string;
  broadcastLink?: string;
  worship?: string;
  sermonTitle?: string;
  passages?: readonly Passage[];
  songs?: readonly Song[];
  closingSong?: Song;
  sections?: ReadonlyMap<string, readonly Song[]>;
}

/** Variables the operator can insert into a broadcast template. */
export const TEMPLATE_VARIABLES = [
  '{날짜}',
  '{월 일}',
  '{방송 링크}',
  '{예배}',
  '{설교 제목}',
  '{본문}',
  '{찬양 목록}',
  '{마지막 찬양}',
] as const;

/** Offers both forms for sections with songs and names that fit in braces. */
export function templateVariables(
  sections: WorshipSnapshot['sections'],
): readonly string[] {
  return [
    ...TEMPLATE_VARIABLES,
    ...Array.from(sections ?? [])
      .filter(([name, songs]) => songs.length > 0 && !/[{}]/u.test(name))
      .flatMap(([name]) => [`{${name}.*}`, `{${name}.0}`]),
  ];
}

/** Joins consecutive passages while omitting repeated books and chapters. */
export function formatPassages(passages: readonly Passage[]): string {
  return passages
    .map((passage, index) => {
      const start = String(passage.verseStart).trim();
      const end = String(passage.verseEnd).trim();
      const chapter = String(passage.chapter).trim();
      const range =
        passage.endChapter !== undefined &&
        String(passage.endChapter) !== chapter
          ? `${start}~${passage.endChapter}:${end}`
          : !end || start === end
            ? start
            : `${start}~${end}`;
      const address = range ? `${chapter}:${range}` : `${chapter}장`;
      const previous = passages[index - 1];
      if (previous?.book === passage.book) {
        return start &&
          String(previous.endChapter ?? previous.chapter).trim() === chapter
          ? range
          : address;
      }
      return `${passage.book} ${address}`;
    })
    .join(', ');
}

/** Replaces populated variables and leaves missing values visible. */
export function fillTemplate(
  template: string,
  snapshot: WorshipSnapshot,
): string {
  const [, month, day] =
    /^\d{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12]\d|3[01])$/.exec(snapshot.today) ??
    [];
  const values: Record<string, string | undefined> = {
    날짜: snapshot.today,
    '월 일': month && day ? `${Number(month)}월 ${Number(day)}일` : undefined,
    예배: snapshot.worship,
    '설교 제목': snapshot.sermonTitle,
    본문: snapshot.passages?.length
      ? formatPassages(snapshot.passages)
      : undefined,
    '찬양 목록': snapshot.songs && formatSongList(snapshot.songs),
    '마지막 찬양': snapshot.closingSong && formatSong(snapshot.closingSong),
  };
  return template.replace(/\{([^{}]+)\}/g, (match, key: string) => {
    if (key === '방송 링크') return snapshot.broadcastLink ?? '';
    const value = values[key] ?? fillSectionVariable(key, snapshot.sections);
    return typeof value === 'string' && value.trim() ? value : match;
  });
}

function fillSectionVariable(
  key: string,
  sections: WorshipSnapshot['sections'],
): string | undefined {
  const [, name, selector] = /^(.+)\.(\*|\d+)$/su.exec(key) ?? [];
  if (name === undefined || selector === undefined) return undefined;
  const songs = sections?.get(name.trim());
  if (songs === undefined) return undefined;
  if (selector === '*') {
    const seen = new Set<string>();
    return formatSongList(
      songs.filter(({title}) => {
        const name = title.trim();
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
      }),
    );
  }
  const song = songs[Number(selector)];
  return song === undefined ? undefined : formatSong(song);
}

function formatSongList(songs: readonly Song[]): string {
  return songs
    .filter(song => song.title.trim())
    .map((song, index) => `${index + 1}. ${formatSong(song)}`)
    .join('\n\n');
}

/** Uses the broadcast link alone when the operator has left the message blank. */
export function fillShareTemplate(
  template: string,
  snapshot: WorshipSnapshot,
): string {
  return fillTemplate(template.trim() ? template : '{방송 링크}', snapshot);
}

function formatSong(song: Song): string {
  return song.hymnNumber
    ? `${song.title} (새찬송가 ${song.hymnNumber}장)`
    : song.title;
}
