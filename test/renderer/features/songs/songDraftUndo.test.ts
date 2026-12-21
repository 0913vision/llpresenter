import {afterEach, expect, it, vi} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import type {SongDocument} from '@core/schema/services/contentDocuments';
import {SONG_SCHEMA_VERSION} from '@core/schema/songs/song';
import {
  closeSongDraft,
  editSong,
  openSongDraftWithItem,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {lyricsSlide} from '@fixtures/core/slides';

const libraryLyrics = [lyricsSlide(2, '라이브러리 가사')];
const document: SongDocument = {
  song: {
    format: 'llsong',
    schemaVersion: SONG_SCHEMA_VERSION,
    id: createSongId('00000000-0000-4000-8000-000000000100'),
    title: '빛의 길',
    slides: libraryLyrics,
  },
  revision: 3,
  access: 'editable',
};
const service = {replay: vi.fn(() => Promise.resolve(true))};

afterEach(() => {
  undoTimeline.showTab('prep');
  closeSongDraft();
  undoTimeline.forget(service);
  service.replay.mockClear();
});

function slides() {
  return useSongDraft.getState().draft?.song.slides;
}

it('runs back the song in the 라이브러리 tab and the 예배 순서 in 준비, each its own', async () => {
  undoTimeline.showTab('prep');
  undoTimeline.record(service);
  undoTimeline.showTab('library');
  const itemLyrics = [lyricsSlide(12, '항목 가사')];
  openSongDraftWithItem(document, itemLyrics);
  expect(undoTimeline.get().undo).toBe(1);

  await undoTimeline.replay('undo', vi.fn());
  expect(slides()).toEqual(libraryLyrics);
  expect(undoTimeline.get()).toMatchObject({undo: 0, redo: 1});
  await undoTimeline.replay('undo', vi.fn());
  expect(service.replay).not.toHaveBeenCalled();
  await undoTimeline.replay('redo', vi.fn());
  expect(slides()).toEqual(itemLyrics);

  undoTimeline.showTab('prep');
  expect(undoTimeline.get().undo).toBe(1);
  await undoTimeline.replay('undo', vi.fn());
  expect(service.replay).toHaveBeenCalledOnce();
  expect(slides()).toEqual(itemLyrics);
});

it('keeps a song step in the 라이브러리 tab even when the song opens from 준비', async () => {
  undoTimeline.showTab('prep');
  openSongDraftWithItem(document, [lyricsSlide(12, '항목 가사')]);
  expect(undoTimeline.get().undo).toBe(0);

  undoTimeline.showTab('library');
  expect(undoTimeline.get().undo).toBe(1);
  await undoTimeline.replay('undo', vi.fn());
  expect(slides()).toEqual(libraryLyrics);
});

it('forgets the song steps once the song is closed', () => {
  undoTimeline.showTab('library');
  openSongDraftWithItem(document, [lyricsSlide(12, '항목 가사')]);
  expect(undoTimeline.get().undo).toBe(1);

  closeSongDraft();

  expect(undoTimeline.get().undo).toBe(0);
});

it('changes repeated score lyrics in one undo step', async () => {
  undoTimeline.showTab('library');
  const picture = 'a'.repeat(64);
  const scoreSlides = [
    lyricsSlide(1, '가나', {scorePicture: picture}),
    lyricsSlide(2, '가나', {scorePicture: picture}),
  ];
  const score = {
    ...document,
    song: {...document.song, score: true as const, slides: scoreSlides},
  };
  openSongDraftWithItem(score, scoreSlides);
  const before = undoTimeline.get().undo;
  editSong(song => ({
    ...song,
    slides: song.slides.map((slide, index) =>
      index === 0 ? {...slide, texts: {가사: '가다'}} : slide,
    ),
  }));
  expect(slides()?.map(slide => slide.texts['가사'])).toEqual(['가다', '가다']);
  expect(undoTimeline.get().undo).toBe(before + 1);
  await undoTimeline.replay('undo', vi.fn());
  expect(slides()).toEqual(scoreSlides);
});
