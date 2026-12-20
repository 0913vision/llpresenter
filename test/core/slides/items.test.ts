import {expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import {defaultSlideTransitions} from '@core/schema/app/preferences';
import type {SavedTitle} from '@core/schema/screens/themes';
import type {ServiceItemOf} from '@core/schema/services/service';
import {withText} from '@core/slides/edits';
import {
  mediaItem,
  openedLiturgy,
  openedNotices,
  SERMON_TITLE_BOX,
  sermonItem,
  withOneSermonTitle,
} from '@core/slides/items';
import type {SlideMaking} from '@core/slides/make';
import {itemTiles, itemTitle} from '@core/slides/tiles';
import {BUILT_IN_THEME_IDS} from '@core/theme';
import {AUTO_TOKENS} from '@core/schema/slides/slideContent';
import {slideOf} from '@fixtures/core/slides';
import {templateOrder} from '@fixtures/core/serviceList';
import {themes} from '@fixtures/core/themeOutput';

const making = {themes: null, transitions: defaultSlideTransitions};
const psalm = templateOrder.find(
  (item): item is ServiceItemOf<'bible'> => item.kind === 'bible',
);

it.each([
  {name: '광고', create: openedNotices},
  {
    name: '사도신경',
    create: (settings: SlideMaking) => openedLiturgy(settings, 'creed'),
  },
  {
    name: '주기도문',
    create: (settings: SlideMaking) => openedLiturgy(settings, 'prayer'),
  },
])(
  'opens $name with an exact matching saved title or a plain title',
  ({name, create}) => {
    const other = {
      id: '00000000-0000-4000-8000-000000000701',
      name: `${name} 모음`,
      english: 'Another card',
    };
    const matching = {
      id: '00000000-0000-4000-8000-000000000702',
      name,
      english: 'Operator title',
      background: {kind: 'color', color: '#112233'} as const,
    };
    const titleOf = (titles: readonly SavedTitle[]) =>
      create({...making, themes: {...themes(), titles}}).slides[0];
    const plain = titleOf([other]);
    expect(plain?.theme).toBe(BUILT_IN_THEME_IDS.title);
    expect(plain?.texts).toEqual({제목: name});
    expect(plain?.background).toBeUndefined();
    expect(titleOf([other, matching])).toMatchObject({
      theme: plain?.theme,
      texts: {제목: name, 영문: matching.english},
      background: matching.background,
    });
  },
);

it('starts the last title of a sermon with the next one hidden on 무대', () => {
  if (psalm === undefined) throw new Error('No passage');
  const item = sermonItem(making, {
    title: '빛의 길',
    passage: psalm.passage,
    slides: [slideOf(1, 'scripture')],
  });
  expect(item.slides.map(slide => slide.hideNext === true)).toEqual([
    false,
    false,
    true,
  ]);
});

it('changes both titles of a sermon when one of them is edited', () => {
  if (psalm === undefined) throw new Error('No passage');
  const item = sermonItem(making, {
    title: '빛의 길',
    passage: psalm.passage,
    slides: [slideOf(1, 'scripture')],
  });
  const [first] = item.slides;
  if (first === undefined) throw new Error('No title');
  const edited = item.slides.map(slide =>
    slide.id === first.id
      ? withText(slide, SERMON_TITLE_BOX, '빛의\n길')
      : slide,
  );
  const titles = withOneSermonTitle(item.slides, edited).map(
    slide => slide.texts[SERMON_TITLE_BOX],
  );
  expect(titles).toEqual(['빛의\n길', undefined, '빛의\n길']);
  expect(withOneSermonTitle(item.slides, item.slides)).toBe(item.slides);
});

it('keeps the sermon title on two lines in the slide and on one in the order', () => {
  if (psalm === undefined) throw new Error('No passage');
  const title = '빛의\n길';
  const item = sermonItem(making, {
    title,
    passage: psalm.passage,
    slides: [],
  });
  const tile = itemTiles(item)[0];
  expect(itemTitle(item)).toBe('빛의 길');
  expect(tile?.caption).toBe('빛의 길');
  expect(tile?.slide.texts[SERMON_TITLE_BOX]).toBe(title);
  expect(tile?.auto[AUTO_TOKENS.item]).toBe(title);
});

it('creates a media item that plays once, and leaves sound without a slide', () => {
  const media = createMediaId('00000000-0000-4000-8000-000000000123');
  expect(
    mediaItem(making, media, {name: 'Video', sound: false}).slides[0]
      ?.background,
  ).toEqual({kind: 'media', media, loop: false, autoplay: false});
  expect(mediaItem(making, media, {name: 'Sound', sound: true}).slides).toEqual(
    [],
  );
});
