import {expect, it} from 'vitest';
import {themeFonts} from '@core/theme';
import {themeOutput, THEME_MAIN} from '@fixtures/core/themeOutput';

it('counts each own layout including a second screen, ignoring empty and borrowed layouts', () => {
  const {theme} = themeOutput();
  const audience = theme.screens.audience;
  if (audience.mode !== 'own') throw new Error('Missing layout');
  const text = audience.elements.find(element => element.kind === 'text');
  if (!text) throw new Error('Missing text');
  const layout = {...audience, elements: [text, text]};
  expect(
    themeFonts({
      ...theme,
      screens: {
        audience: layout,
        broadcast: {mode: 'same', as: 'audience'},
        stage: {mode: 'empty'},
      },
      others: {
        [THEME_MAIN]: {
          ...layout,
          elements: [
            {...text, kind: 'next', style: {...text.style, font: 'Second'}},
          ],
        },
      },
    }),
  ).toEqual([text.style.font, 'Second']);
});
