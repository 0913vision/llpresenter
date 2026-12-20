import {expect, it} from 'vitest';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';
import {MEDIA_THEME_IDS} from '@core/theme/builtIn/ids';
import {themeFor} from '@core/theme';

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
