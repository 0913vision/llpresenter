import {describe, expect, it} from 'vitest';
import {
  labelColumnCount,
  labelGridTarget,
} from '@renderer/features/labels/labelGrid';

describe('labelGridTarget', () => {
  it('moves within and between columns filled top to bottom', () => {
    expect(
      labelGridTarget({index: 1, count: 7, columns: 3, key: 'ArrowRight'}),
    ).toBe(4);
    expect(
      labelGridTarget({index: 4, count: 7, columns: 3, key: 'ArrowLeft'}),
    ).toBe(1);
    expect(
      labelGridTarget({index: 3, count: 7, columns: 3, key: 'ArrowDown'}),
    ).toBe(4);
    expect(
      labelGridTarget({index: 5, count: 7, columns: 3, key: 'ArrowDown'}),
    ).toBe(5);
    expect(
      labelGridTarget({index: 3, count: 7, columns: 3, key: 'ArrowUp'}),
    ).toBe(3);
    expect(
      labelGridTarget({index: 5, count: 7, columns: 3, key: 'ArrowRight'}),
    ).toBe(5);
  });
  it('ignores other keys and invalid indices', () => {
    expect(
      labelGridTarget({index: 0, count: 7, columns: 3, key: 'Enter'}),
    ).toBeUndefined();
    expect(
      labelGridTarget({index: -1, count: 7, columns: 3, key: 'ArrowDown'}),
    ).toBeUndefined();
    expect(
      labelGridTarget({index: 0, count: 0, columns: 3, key: 'ArrowDown'}),
    ).toBeUndefined();
  });
});

describe('labelColumnCount', () => {
  it.each([
    [0, 1],
    [10, 1],
    [11, 2],
    [24, 2],
    [25, 3],
    [40, 3],
  ])('chooses %i labels in %i columns', (count, columns) => {
    expect(labelColumnCount('auto', count)).toBe(columns);
  });
  it('honors an explicit choice regardless of count', () => {
    expect(labelColumnCount('1', 40)).toBe(1);
    expect(labelColumnCount('2', 0)).toBe(2);
    expect(labelColumnCount('3', 8)).toBe(3);
  });
});
