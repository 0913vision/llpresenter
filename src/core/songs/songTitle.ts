import {songWords} from './songWords';
import {copyName} from '@core/common/copyName';

/** The longest song title, in characters. */
export const SONG_TITLE_LIMIT = 200;

/** Why a song with a blank title cannot be saved. */
export const EMPTY_TITLE_REASON = titleReasons().blank;
/** Why a song whose title is already in the 라이브러리 cannot be saved. */
export const DUPLICATE_TITLE_REASON = titleReasons().taken;
/** Why a song with a title longer than {@link SONG_TITLE_LIMIT} cannot be saved. */
export const LONG_TITLE_REASON = titleReasons().long;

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

function titleReasons(score?: true) {
  const words = songWords(score);
  return {
    blank: `${words.name} 제목을 입력하십시오.`,
    long: `${words.name} 제목이 너무 깁니다. 글자 수를 줄이십시오.`,
    taken: `라이브러리에 같은 제목의 ${words.subject} 있습니다. 다른 제목을 입력하십시오.`,
  };
}

/**
 * Why `value` cannot be the title of song `songId`, in the window's words, by
 * {@link songTitleFault}.
 */
export function songTitleReason(
  value: string,
  target: string | {readonly id: string; readonly score?: true | undefined},
  songs: ReadonlyArray<{readonly id: string; readonly title: string}>,
): string | undefined {
  const songId = typeof target === 'string' ? target : target.id;
  const score = typeof target === 'string' ? undefined : target.score;
  const fault = songTitleFault(value, songId, songs);
  return fault === undefined ? undefined : songTitleFaultReason(fault, score);
}

/** The message for a known title fault, including a refusal from main. */
export function songTitleFaultReason(
  fault: SongTitleFault,
  score?: true,
): string {
  return titleReasons(score)[fault];
}
