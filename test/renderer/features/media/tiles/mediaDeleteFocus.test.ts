import {act, renderHook} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {useMediaDeleteFocus} from '@renderer/features/media/tiles/mediaDeleteFocus';

vi.mock('@renderer/platform/undo/historyFocus', () => ({
  historyFocusRequest: () => () => true,
}));

function setup(order: string) {
  const reveal = vi.fn();
  const {result, rerender} = renderHook(
    (ids: string) =>
      useMediaDeleteFocus(
        Array.from(ids, id => ({id})),
        reveal,
      ),
    {initialProps: order},
  );
  return {
    reveal,
    rerender,
    remove: (deleted: string, requested = deleted) =>
      act(async () => {
        await result.current.removeFromView(Array.from(requested), async () =>
          Array.from(deleted),
        );
      }),
  };
}

it.each([
  {order: 'abc', deleted: 'a', remaining: 'bc', expected: 'b'},
  {order: 'abc', deleted: 'b', remaining: 'ac', expected: 'c'},
  {order: 'abc', deleted: 'c', remaining: 'ab', expected: 'b'},
  {order: 'a', deleted: 'a', remaining: '', expected: null},
  {order: 'abcde', deleted: 'bd', remaining: 'ace', expected: 'e'},
  {order: 'abcd', deleted: 'bd', remaining: 'ac', expected: 'c'},
] as const)(
  'reveals the neighbor in $order after deleting $deleted',
  async ({order, deleted, remaining, expected}) => {
    const {reveal, rerender, remove} = setup(order);
    await remove(deleted);
    expect(reveal).not.toHaveBeenCalled();
    rerender(remaining);
    expect(reveal).toHaveBeenCalledExactlyOnceWith(expected);
  },
);

it('leaves focus alone when the deletion fails', async () => {
  const {reveal, remove} = setup('abc');
  await remove('', 'a');
  expect(reveal).not.toHaveBeenCalled();
});

it('uses the first remaining row when the deleted id was outside the captured order', async () => {
  const {reveal, rerender, remove} = setup('bc');
  await remove('a');
  rerender('bc');
  expect(reveal).toHaveBeenCalledExactlyOnceWith('b');
});

it('waits for the successful part of a partially refused batch', async () => {
  const {reveal, rerender, remove} = setup('abcd');
  await remove('b', 'bd');
  rerender('acd');
  expect(reveal).toHaveBeenCalledExactlyOnceWith('c');
});
