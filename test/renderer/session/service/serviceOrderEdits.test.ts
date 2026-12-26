import {expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import {MEDIA_THEME_IDS, BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {
  duplicateItems,
  insertItems,
  setMediaThemes,
} from '@renderer/session/service/serviceOrderEdits';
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

function header(number: number): ServiceItem {
  return {kind: 'header', id: itemId(number), name: 'Section'};
}

it.each([
  ['a header', 3, 6],
  ['an item in the middle of a section', 4, 6],
  ['an item before the first header', 1, 3],
  ['the last section', 6, 8],
] as const)(
  'pastes a section at the next boundary from %s',
  async (_, anchor, next) => {
    const order = [
      song(1),
      song(2),
      header(3),
      song(4),
      song(5),
      header(6),
      song(7),
    ];
    const service = openServiceFixture(order);
    const copies = [header(8), song(9)];
    await insertItems(copies, itemId(anchor));
    expect(service.order()).toEqual([
      ...order.slice(0, next - 1),
      ...copies,
      ...order.slice(next - 1),
    ]);
  },
);

it('pastes items immediately after the anchor inside a section', async () => {
  const service = openServiceFixture([header(1), song(2), song(3)]);
  await insertItems([song(4)], itemId(2));
  expect(service.order()).toEqual([header(1), song(2), song(4), song(3)]);
});

it('duplicates a section and a later item without splitting the later section', async () => {
  const service = openServiceFixture([
    header(1),
    song(2),
    header(3),
    song(4),
    song(5),
  ]);
  await duplicateItems(
    new Map([
      [itemId(1), itemId(6)],
      [itemId(2), itemId(7)],
      [itemId(4), itemId(8)],
    ]),
  );
  expect(service.order().map(item => item.id)).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map(itemId),
  );
});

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
