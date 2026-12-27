import {expect, it} from 'vitest';
import {SLIDE_EFFECTS} from '@renderer/ui/choices/slideTransitionChoices';

it('lists slide effects in the editor and preferences order', () => {
  expect(SLIDE_EFFECTS).toEqual([
    ['none', '없음'],
    ['dissolve', '디졸브'],
    ['fadeThrough', '사라지고 나타나기'],
    ['push', '밀어내기'],
    ['wipe', '닦아내기'],
  ]);
});
