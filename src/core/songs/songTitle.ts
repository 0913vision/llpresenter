import {copyName} from '@core/common/copyName';

/** The longest song title, in characters. */
export const SONG_TITLE_LIMIT = 200;

/** Why a song with a blank title cannot be saved. */
export const EMPTY_TITLE_REASON = '곡 제목을 입력하십시오.';
/** Why a song whose title is already in the 라이브러리 cannot be saved. */
export const DUPLICATE_TITLE_REASON =
  '라이브러리에 같은 제목의 곡이 있습니다. 다른 제목을 입력하십시오.';
/** Why a song with a title longer than {@link SONG_TITLE_LIMIT} cannot be saved. */
export const LONG_TITLE_REASON = '곡 제목이 너무 깁니다. 글자 수를 줄이십시오.';

/** Matches main's title identity before duplicate checks and persistence. */
export function normalizeSongTitle(value: string): string {
  return value.trim().normalize('NFC');
}

/** The title of a copy of a song, by the one copy-name rule. */
export function copyTitle(title: string, taken: Iterable<string>): string {
  return copyName(title, taken, {
    normalize: normalizeSongTitle,
    maxLength: SONG_TITLE_LIMIT,
  });
}

/** What keeps a text from being a song title: blank, too long, or taken. */
export type SongTitleFault = 'blank' | 'long' | 'taken';

/**
 * What keeps `value` from being the title of song `songId`: it is blank, longer
 * than {@link SONG_TITLE_LIMIT}, or the title of another song of the 라이브러리.
 * Undefined when it can be the title.
 */
export function songTitleFault(
  value: string,
  songId: string,
  songs: ReadonlyArray<{readonly id: string; readonly title: string}>,
): SongTitleFault | undefined {
  const title = normalizeSongTitle(value);
  if (title === '') return 'blank';
  if (title.length > SONG_TITLE_LIMIT) return 'long';
  return songs.some(
    song => song.id !== songId && normalizeSongTitle(song.title) === title,
  )
    ? 'taken'
    : undefined;
}

const TITLE_FAULT_REASONS: Readonly<Record<SongTitleFault, string>> = {
  blank: EMPTY_TITLE_REASON,
  long: LONG_TITLE_REASON,
  taken: DUPLICATE_TITLE_REASON,
};

/**
 * Why `value` cannot be the title of song `songId`, in the window's words, by
 * {@link songTitleFault}.
 */
export function songTitleReason(
  value: string,
  songId: string,
  songs: ReadonlyArray<{readonly id: string; readonly title: string}>,
): string | undefined {
  const fault = songTitleFault(value, songId, songs);
  return fault === undefined ? undefined : TITLE_FAULT_REASONS[fault];
}
