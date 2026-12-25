import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect, it} from 'vitest';

it('keeps the disc geometry and draws a transparent ring in the text color', () => {
  const css = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../src/renderer/src/rendering/theme/theme.module.css',
    ),
    'utf8',
  );
  const disc = /\.bullet::before\s*\{([^}]*)\}/u.exec(css)?.[1];
  const circle =
    /\.bullet\[data-bullet-shape='circle'\]::before\s*\{([^}]*)\}/u.exec(
      css,
    )?.[1];
  expect(disc).toContain('width: var(--bullet-size)');
  expect(disc).toContain('height: var(--bullet-size)');
  expect(disc).toContain('top: var(--bullet-top)');
  expect(disc).toContain('border-radius: 50%');
  expect(circle).toContain('box-sizing: border-box');
  expect(circle).toContain('background: transparent');
  expect(circle).toContain('border: solid currentColor');
  expect(circle).toContain('border-width: max(');
  expect(circle).toContain('calc(var(--bullet-size) * 0.14)');
  expect(circle).toContain(
    'calc(var(--bullet-pixel) / var(--picture-scale, 1))',
  );
});
