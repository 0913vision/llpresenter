import {expect, it} from 'vitest';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';

it('runs the sermon title on one line on 방송, however it is broken for 청중', () => {
  const theme = BUILT_IN_THEMES.find(found => found.purpose === 'sermonTitle');
  const broadcast = theme?.screens.broadcast;
  const title =
    broadcast?.mode === 'own'
      ? broadcast.elements.find(
          element =>
            element.kind === 'text' && element.content.includes('{제목}'),
        )
      : undefined;
  expect(title?.kind === 'text' ? title.joinRows : undefined).toBe(1);
  const audience = theme?.screens.audience;
  const audienceTitle =
    audience?.mode === 'own'
      ? audience.elements.find(
          element =>
            element.kind === 'text' && element.content.includes('{제목}'),
        )
      : undefined;
  expect(
    audienceTitle?.kind === 'text' ? audienceTitle.joinRows : 'none',
  ).toBeUndefined();
});

it('sets the sermon title on 방송 at 80 px under its 50 px address, 12.6 px apart', () => {
  const theme = BUILT_IN_THEMES.find(found => found.purpose === 'sermonTitle');
  const broadcast = theme?.screens.broadcast;
  if (broadcast?.mode !== 'own') throw new Error('no own 방송 layout');
  const sizeOf = (box: string): number | undefined => {
    const text = broadcast.elements.find(
      element => element.kind === 'text' && element.content.includes(box),
    );
    return text?.kind === 'text' ? text.style.size : undefined;
  };
  expect(sizeOf('{제목}')).toBe(80);
  expect(sizeOf('{주소}')).toBe(50);
  expect(broadcast.stacks?.[0]?.gap).toBe(12.6);
});
