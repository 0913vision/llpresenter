import {expect, it} from 'vitest';
import {fitMessage, shrunkSize} from '@renderer/features/slides/large/textFit';

it('reports only a drawn size below the requested size', () => {
  expect(shrunkSize(69, 70)).toBe(69);
  expect(shrunkSize(70, 70)).toBeUndefined();
  expect(shrunkSize(71, 70)).toBeUndefined();
  expect(shrunkSize(undefined, 70)).toBeUndefined();
});

it('uses the same wording for sizes with either ending', () => {
  expect(fitMessage(69)).toBe(
    '글이 다 들어가지 않아 크기를 69까지 줄였습니다.',
  );
  expect(fitMessage(20)).toBe(
    '글이 다 들어가지 않아 크기를 20까지 줄였습니다.',
  );
});
