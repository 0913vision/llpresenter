import {hymnTitle} from '@core/hymns';
import {HYMN_COUNTS, type Hymnal} from '@core/schema/songs/hymn';
import type {Song} from '@core/schema/songs/song';
import {SONG_THEME_IDS} from '@core/theme';

type Kind = 'none' | Hymnal;

/** Changes the title slide in the temporary design. */
export function withDraftHymn(song: Song, next: Kind, number: number): Song {
  const first = song.slides[0];
  if (first === undefined) return song;
  const {hymn: _hymn, ...rest} = first;
  if (next === 'none') {
    if (first.hymn === undefined) return song;
    return {
      ...song,
      slides: [
        {
          ...rest,
          texts: {...rest.texts, 제목: rest.texts['제목'] ?? song.title},
          theme: SONG_THEME_IDS.dark.title,
        },
        ...song.slides.slice(1),
      ],
    };
  }
  if (!Number.isInteger(number) || number < 1 || number > HYMN_COUNTS[next]) {
    return song;
  }
  const value = {hymnal: next, number};
  const useHymnalTitle =
    song.title === '새 곡' ||
    (first.hymn !== undefined && song.title === hymnTitle(first.hymn));
  const title = useHymnalTitle ? hymnTitle(value) : song.title;
  const texts = useHymnalTitle ? {...first.texts, 제목: title} : first.texts;
  return {
    ...song,
    title,
    slides: [
      {...rest, hymn: value, texts, theme: SONG_THEME_IDS.dark.hymnTitle},
      ...song.slides.slice(1),
    ],
  };
}
