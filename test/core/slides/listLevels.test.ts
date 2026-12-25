import {expect, it} from 'vitest';
import {changeLevel} from '@core/slides';

it('changes only touched paragraphs and keeps interior tabs', () => {
  const text = 'a\tb\n\tc\nlast';
  expect(changeLevel({text, start: 1, end: 6}, 1, false)).toEqual({
    text: '\ta\tb\n\t\tc\nlast',
    start: 2,
    end: 8,
  });
  expect(changeLevel({text, start: 1, end: 1}, 1, false)).toBeUndefined();
  expect(changeLevel({text, start: 1, end: 1}, 1, true)?.text).toBe(
    '\ta\tb\n\tc\nlast',
  );
  expect(changeLevel({text, start: 0, end: 4}, 1, false)?.text).toBe(
    '\ta\tb\n\tc\nlast',
  );
});
it('includes the next paragraph when the selection reaches its first character', () => {
  const text = 'a\nb';
  expect(changeLevel({text, start: 0, end: 2}, 1, false)?.text).toBe('\ta\nb');
  expect(changeLevel({text, start: 0, end: 3}, 1, false)?.text).toBe(
    '\ta\n\tb',
  );
});

it('caps levels and lowers excess tabs to the second level', () => {
  const selection = {text: '\t\t\titem', start: 3, end: 3};
  expect(changeLevel(selection, 1, false)).toBeUndefined();
  expect(changeLevel(selection, -1, false)).toEqual({
    text: '\titem',
    start: 1,
    end: 1,
  });
  expect(
    changeLevel({text: 'item', start: 0, end: 0}, -1, false),
  ).toBeUndefined();
});
