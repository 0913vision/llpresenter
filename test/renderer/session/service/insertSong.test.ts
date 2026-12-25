import {expect, it} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import {isItemOfKind} from '@core/schema/services/service';
import {
  SONG_SCHEMA_VERSION,
  songPartsOf,
  songSlidesOf,
} from '@core/schema/songs/song';
import {insertSong} from '@renderer/session/service/serviceOrderEdits';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {openServiceFixture} from '@fixtures/renderer/session/openServiceFixture';

const songId = createSongId('00000000-0000-4000-8000-000000000811');
const title = '아침 노래';
const titleSlide = slideOf(2, 'songTitle', {
  texts: {제목: title},
  background: {kind: 'color', color: '#112233'},
});
const lyrics = lyricsSlide(3, '첫 가사');

it.each([true, false])(
  'inserts the first library slide when an explicit intro is present: %s',
  async explicit => {
    const intro = {...slideOf(1, 'blank'), label: '전주'};
    const slides = explicit
      ? [intro, titleSlide, lyrics]
      : [titleSlide, lyrics];
    const song = {
      format: 'llsong' as const,
      schemaVersion: SONG_SCHEMA_VERSION,
      id: songId,
      title,
      ...songPartsOf(
        [...slides, {...titleSlide, id: slideOf(4, 'songTitle').id}],
        title,
      ),
    };

    const {api, order} = openServiceFixture([], {
      api: {
        songs: {get: async () => ({song, revision: 1, access: 'editable'})},
      },
    });
    await expect(insertSong(api, songId, {before: null})).resolves.toEqual({
      ok: true,
      value: true,
    });

    const item = order()[0];
    if (item === undefined || !isItemOfKind(item, 'song')) {
      throw new Error('The song was not inserted');
    }
    expect(songSlidesOf(song)).toEqual(slides);
    expect(item.slides[0]).toMatchObject({
      label: '전주',
      theme: explicit ? intro.theme : titleSlide.theme,
      texts: explicit ? intro.texts : titleSlide.texts,
    });
    expect(
      item.slides.slice(1, slides.length).map(slide => slide.texts),
    ).toEqual(slides.slice(1).map(slide => slide.texts));
    expect(item.slides).toHaveLength(slides.length + 1);
    expect(item.slides.at(-1)).toMatchObject({
      label: '후주',
      background: titleSlide.background,
    });
  },
);
