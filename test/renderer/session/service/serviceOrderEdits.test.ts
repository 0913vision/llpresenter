import {expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import {MEDIA_THEME_IDS, BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {setMediaThemes} from '@renderer/session/service/serviceOrderEdits';
import {
  undoService,
  useOpenService,
} from '@renderer/session/service/openService';
import {lyricsSlide} from '@fixtures/core/slides';
import {
  itemId,
  openServiceFixture,
} from '@fixtures/renderer/session/openServiceFixture';
import type {ServiceItem} from '@core/schema/services/service';

function song(number: number): ServiceItem {
  return {
    kind: 'song',
    id: itemId(number),
    name: 'Song',
    slides: [lyricsSlide(number, 'Lyrics')],
  };
}

it('changes only selected visual media in one undo step', async () => {
  const media = createMediaId('00000000-0000-4000-8000-000000000123');
  const visual = {
    kind: 'media' as const,
    id: itemId(1),
    media,
    name: 'Video',
    slides: [
      {
        ...lyricsSlide(1, ''),
        theme: MEDIA_THEME_IDS.audienceStage,
        background: {kind: 'media' as const, media},
      },
    ],
  };
  const other = {...visual, id: itemId(2)};
  const sound = {...visual, id: itemId(3), slides: []};
  const service = openServiceFixture([visual, other, sound, song(4)]);
  expect(
    await setMediaThemes(
      [visual.id, sound.id, itemId(4)],
      MEDIA_THEME_IDS.broadcast,
    ),
  ).toEqual({ok: true, value: true});
  expect(service.item(visual.id)).toEqual({
    ...visual,
    slides: visual.slides.map(slide => ({
      ...slide,
      theme: MEDIA_THEME_IDS.broadcast,
    })),
  });
  expect(service.item(other.id)).toEqual(other);
  expect(service.item(sound.id)).toEqual(sound);
  expect(service.item(itemId(4))).toEqual(song(4));
  expect(useOpenService.getState().past).toHaveLength(1);
  expect(
    (await setMediaThemes([visual.id], BUILT_IN_THEME_IDS.lyrics)).ok,
  ).toBe(false);
  await undoService();
  expect(service.item(visual.id)).toEqual(visual);
});
