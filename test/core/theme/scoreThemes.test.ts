import {expect, it} from 'vitest';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';
import {
  BUILT_IN_THEME_IDS,
  SCORE_THEME_IDS,
  SONG_THEME_IDS,
} from '@core/theme/builtIn/ids';
import {themeOfFile} from '@core/schema/screens/theme';
import {builtIn} from '@fixtures/core/themeOutput';

const lyrics = builtIn(BUILT_IN_THEME_IDS.lyrics);

it('lists the two score themes after the lyric themes with unique ids', () => {
  expect(SCORE_THEME_IDS).toEqual({
    audienceStage: '00000000-0000-4000-8000-000000000401',
    audience: '00000000-0000-4000-8000-000000000402',
  });
  const ids = BUILT_IN_THEMES.map(theme => theme.id);
  expect(new Set(ids).size).toBe(ids.length);
  const afterLight = ids.indexOf(SONG_THEME_IDS.light.lyrics) + 1;
  expect(ids.slice(afterLight, afterLight + 2)).toEqual(
    Object.values(SCORE_THEME_IDS),
  );
});

it.each(Object.values(SCORE_THEME_IDS))(
  'draws only the whole score on white for theme %s',
  id => {
    const theme = builtIn(id);
    expect(themeOfFile(theme)).toEqual(theme);
    expect(theme.purpose).toBe('lyrics');
    expect(theme.boxes).toEqual(lyrics.boxes);
    expect(theme.next).toEqual(lyrics.next);
    expect(theme.background).toEqual(lyrics.background);
    expect(theme.screens.audience).toEqual({
      mode: 'own',
      backdrop: '#FFFFFF',
      elements: [
        {
          id: '00000000-0000-4000-9000-000000000001',
          kind: 'background',
          frame: {x: 0, y: 0, w: 1920, h: 1080},
          fit: 'fit',
        },
      ],
    });
    expect(theme.screens.broadcast).toEqual(lyrics.screens.broadcast);
    expect(theme.screens.stage).toEqual(
      id === SCORE_THEME_IDS.audienceStage
        ? {mode: 'same', as: 'audience'}
        : lyrics.screens.stage,
    );
  },
);
