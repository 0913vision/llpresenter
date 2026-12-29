import {describe, expect, it} from 'vitest';
import {cssRules} from '@fixtures/renderer/ui/cssRules';

describe('list row name priority', () => {
  it.each([
    ['src/renderer/src/ui/lists/ListRow.module.css', '.inlineTitle'],
    ['src/renderer/src/ui/text/TitleWithSuffix.module.css', '.line'],
  ])('wraps and hides whole metadata in %s', (file, selector) => {
    const rule = cssRules(file)(selector);
    expect(rule).toContain('flex-wrap: wrap');
    expect(rule).toContain('overflow: hidden');
    expect(rule).toContain('height: var(--size-control-xs)');
    const name = cssRules(file)(`${selector} > :first-child`);
    expect(name).toContain('flex: 1 0 max-content');
    expect(name).toContain('max-width: 100%');
  });
});
