import {afterEach, expect, it} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import type {SongDocument} from '@core/schema/services/contentDocuments';
import {SONG_SCHEMA_VERSION} from '@core/schema/songs/song';
import {
  closeSongDraft,
  openSongDraftWithItem,
  replaySong,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {isUnsaved} from '@renderer/features/songs/songDraftModel';
import {CLOSING_TITLE_NEXT} from '@core/slides';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';

const titleSlide = slideOf(1, 'songTitle', {texts: {제목: '빛의 길'}});
const libraryLyrics = [lyricsSlide(2, '라이브러리 가사')];
const document: SongDocument = {
  song: {
    format: 'llsong',
    schemaVersion: SONG_SCHEMA_VERSION,
    id: createSongId('00000000-0000-4000-8000-000000000100'),
    title: '빛의 길',
    titleSlide,
    slides: libraryLyrics,
  },
  revision: 3,
  access: 'editable',
};

afterEach(() => {
  closeSongDraft();
});

it('opens the song for saving with its labeled title in 가사 and the item’s lyrics', () => {
  const title = lyricsSlide(1, '빛의 길', {label: '제목'});
  const itemLyrics = [lyricsSlide(12, '항목에서 고친 가사', {label: '1절'})];
  const opening = {
    ...lyricsSlide(11, '빛의 길'),
    label: '전주',
  };
  const closing = {
    ...lyricsSlide(13, '빛의 길'),
    label: '후주',
  };

  openSongDraftWithItem(
    {...document, song: {...document.song, titleSlide: title}},
    [opening, ...itemLyrics, closing],
  );

  const {draft} = useSongDraft.getState();
  expect(draft?.song.slides).toEqual([title, ...itemLyrics]);
  expect(draft !== null && isUnsaved(draft)).toBe(true);
  replaySong('undo');
  expect(useSongDraft.getState().draft?.song.slides).toEqual([
    title,
    ...libraryLyrics,
  ]);
});

it('keeps edits to a written intro and its following title when saving from the order', () => {
  const intro = slideOf(4, 'blank', {label: '전주'});
  const updated = {
    ...intro,
    background: {kind: 'color', color: '#112233'} as const,
  };
  const closing = slideOf(5, 'songTitle', {
    label: '후주',
    next: CLOSING_TITLE_NEXT,
    texts: titleSlide.texts,
  });
  const {titleSlide: _titleSlide, ...song} = document.song;
  openSongDraftWithItem(
    {
      ...document,
      song: {...song, slides: [intro, titleSlide, ...libraryLyrics]},
    },
    [updated, titleSlide, ...libraryLyrics, closing],
  );
  expect(useSongDraft.getState().draft?.song.slides).toEqual([
    updated,
    titleSlide,
    ...libraryLyrics,
  ]);
});
