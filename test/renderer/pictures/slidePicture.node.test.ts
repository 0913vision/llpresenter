import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('rounds both fitted dimensions down without the thumbnail bleed in the large editor', () => {
  const css = readFileSync(
    new URL(
      '../../../src/renderer/src/pictures/SlidePicture.module.css',
      import.meta.url,
    ),
    'utf8',
  );
  const editor = /\[data-large-picture\] \.frame\s*\{([^}]*)\}/u.exec(css)?.[1];
  expect(editor).toContain(
    '--frame-width: round(down, min(100cqw, 100cqh * var(--picture-shape)), 1px)',
  );
  expect(editor).toContain(
    '--frame-height: round(down, min(100cqh, 100cqw / var(--picture-shape)), 1px)',
  );
  expect(editor).not.toContain('+ 2px');
  expect(css).toContain('left: calc((100cqw - var(--frame-width)) / 2)');
  expect(css).toContain('top: calc((100cqh - var(--frame-height)) / 2)');
});
