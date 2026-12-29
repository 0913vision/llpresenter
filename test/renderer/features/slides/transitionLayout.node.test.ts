import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('lays out effect tiles in equal columns and rows without spanning', () => {
  const css = readFileSync(
    'src/renderer/src/features/slides/inspector/TransitionTab.module.css',
    'utf8',
  );
  expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
  expect(css).toContain('grid-auto-rows: 1fr');
  expect(css).not.toMatch(/grid-column\s*:/u);
});
