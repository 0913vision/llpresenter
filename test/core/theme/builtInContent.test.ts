import {expect, it} from 'vitest';
import {
  BUILT_IN_THEME_IDS,
  contentValues,
  fillTemplates,
  nextPhraseOf,
  SONG_THEME_IDS,
  templateTokens,
} from '@core/theme';
import {SCREEN_KIND_ORDER, THEME_CANVAS} from '@core/schema/screens/screens';
import type {OwnThemeScreen} from '@core/schema/screens/theme';
import {builtIn} from '@fixtures/core/themeOutput';

function textElements(screen: OwnThemeScreen) {
  return screen.elements.filter(element => element.kind === 'text');
}

it.each(['scripture', 'blank', 'creed'] as const)(
  'joins excess typed rows only on the broadcast body of %s',
  purpose => {
    const {audience, stage, broadcast} = builtIn(
      BUILT_IN_THEME_IDS[purpose],
    ).screens;
    if (broadcast.mode !== 'own') throw new Error('Missing broadcast layout');
    const body = textElements(broadcast).find(element =>
      element.content.includes('{본문}'),
    );
    expect(body).toMatchObject({joinRows: 3, fit: {rows: 3}});
    for (const screen of [audience, stage]) {
      if (screen.mode !== 'own') continue;
      for (const element of textElements(screen)) {
        if (element.content.includes('{본문}')) {
          expect(element.joinRows).toBeUndefined();
        }
      }
    }
  },
);

it('uses the scripture address override only on its own slide across screens', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.scripture);
  const auto = {구절: 'John 1:1'};
  for (const screen of Object.values(theme.screens)) {
    if (screen.mode !== 'own') throw new Error('Missing scripture layout');
    const address = textElements(screen).find(element =>
      element.content.includes('{주소}'),
    );
    if (!address) throw new Error('Missing address');
    const draw = (texts: Record<string, string>) =>
      fillTemplates(address.content, contentValues(theme, {texts, auto}));
    expect(draw({주소: 'John 1:2'})).toBe('John 1:2');
    expect(draw({})).toBe('John 1:1');
    expect(draw({주소: ''})).toBe('John 1:1');
  }
});

it('shows standby text only when the slide fills a named box', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.standby);
  const {audience, stage, broadcast} = theme.screens;
  if (audience.mode !== 'own') throw new Error('Missing audience layout');
  const elements = textElements(audience);
  const suppliedTexts = Object.fromEntries(
    theme.boxes.map((box, index) => [box.name, `User text ${index + 1}`]),
  );
  const fresh = contentValues(theme, {texts: {}, auto: {}});
  const filled = contentValues(theme, {texts: suppliedTexts, auto: {}});

  expect(theme.boxes).toHaveLength(5);
  expect(elements.map(({content}) => fillTemplates(content, fresh))).toEqual(
    Array.from({length: 5}, () => null),
  );
  expect(elements.map(({content}) => fillTemplates(content, filled))).toEqual(
    Object.values(suppliedTexts),
  );
  expect(audience.elements[0]?.kind).toBe('background');
  expect(stage.mode).toBe('own');
  expect(broadcast.mode).toBe('empty');
  expect(nextPhraseOf(theme, {texts: suppliedTexts, auto: {}})).toBeNull();
});

it('uses only authored text in the preparation boxes and next phrase', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.preparation);
  const empty = {texts: {}, auto: {}};
  const filled = {
    texts: {제목: 'Opening', 안내: 'Please take a seat'},
    auto: {},
  };
  for (const screen of [theme.screens.audience, theme.screens.stage]) {
    if (screen.mode !== 'own') throw new Error('Missing preparation layout');
    const elements = textElements(screen);
    const draw = (values: ReturnType<typeof contentValues>) =>
      elements.map(({content}) => fillTemplates(content, values));
    expect(draw(contentValues(theme, empty))).toEqual([null, null]);
    expect(draw(contentValues(theme, filled))).toEqual([
      'Opening',
      'Please take a seat',
    ]);
  }
  expect(nextPhraseOf(theme, empty)).toBeNull();
  expect(nextPhraseOf(theme, filled)).toBe('다음 순서: Opening');
});

it('keeps short title tracking without text-specific overrides', () => {
  const {audience} = builtIn(BUILT_IN_THEME_IDS.title).screens;
  if (audience.mode !== 'own') throw new Error('Missing title layout');
  const [title] = textElements(audience);
  expect(title?.style.short).toEqual({letters: 2, tracking: 152});
});

it.each(Object.values(SONG_THEME_IDS))(
  'spans each screen with the built-in song text',
  ({title, hymnTitle, lyrics}) => {
    for (const id of [title, hymnTitle, lyrics]) {
      const theme = builtIn(id);
      for (const role of SCREEN_KIND_ORDER) {
        const screen = theme.screens[role];
        if (screen.mode !== 'own') throw new Error(`Missing ${role} layout`);
        const elements = textElements(screen);
        const songText = elements.filter(({content}) => {
          const names = templateTokens(content);
          return ['가사', '제목', '부제'].some(name => names.has(name));
        });
        expect(songText).toHaveLength(
          id === title && role === 'audience' ? 2 : 1,
        );
        for (const {frame} of songText) {
          expect(frame).toMatchObject({x: 0, w: THEME_CANVAS.width});
        }
        for (const {frame} of elements.filter(
          element => !songText.includes(element),
        )) {
          expect(frame.w).toBeLessThan(THEME_CANVAS.width);
        }
      }
    }
  },
);
