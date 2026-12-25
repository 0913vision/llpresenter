import {expect, it} from 'vitest';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';
import {MEDIA_THEME_IDS, SCORE_THEME_IDS} from '@core/theme/builtIn/ids';
import {SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import {KIND_NAMES} from '@core/screens';
import {builtIn} from '@fixtures/core/themeOutput';
import {themeFor} from '@core/theme';

it('lists the screens displaying each video or score in screen order', () => {
  const media = Object.values(MEDIA_THEME_IDS);
  for (const id of [...media, ...Object.values(SCORE_THEME_IDS)]) {
    const theme = builtIn(id);
    const isMedia = media.includes(id);
    const screens = SCREEN_KIND_ORDER.filter(kind => {
      const screen = theme.screens[kind];
      if (screen.mode === 'empty') return false;
      if (isMedia) return true;
      const layout = screen.mode === 'same' ? theme.screens[screen.as] : screen;
      return (
        layout.mode === 'own' &&
        layout.elements.some(element => element.kind === 'background')
      );
    });
    const names = screens.map(kind => KIND_NAMES[kind]).join(', ');
    expect(theme.name).toBe(`${isMedia ? '영상' : '악보'} (${names})`);
  }
});

it('has three unique media themes in screen order, with the original default', () => {
  const media = BUILT_IN_THEMES.filter(theme => theme.purpose === 'media');
  expect(media.map(theme => theme.id)).toEqual(Object.values(MEDIA_THEME_IDS));
  expect(new Set(BUILT_IN_THEMES.map(theme => theme.id)).size).toBe(
    BUILT_IN_THEMES.length,
  );
  expect(themeFor(null, 'media').id).toBe(MEDIA_THEME_IDS.audienceStage);
  expect(
    media.map(theme => [
      theme.screens.audience.mode,
      theme.screens.stage.mode,
      theme.screens.broadcast.mode,
    ]),
  ).toEqual([
    ['own', 'own', 'empty'],
    ['own', 'own', 'own'],
    ['empty', 'own', 'empty'],
  ]);
  for (const theme of media) {
    expect(theme.boxes).toEqual([]);
    expect(theme.next).toEqual(media[0]?.next);
  }
});
