import {describe, expect, it} from 'vitest';
import {
  editSelections,
  pushUndoStep,
  UNDO_HISTORY_LIMIT,
  UNDO_TYPING_PAUSE_MS,
  recordSelection,
  restoreSelection,
  withTypedUndoStep,
} from '@core/common/undoHistory';

it('keeps the latest steps up to the limit and forgets the oldest', () => {
  const steps: number[] = [];
  for (let step = 1; step <= UNDO_HISTORY_LIMIT + 5; step++) {
    pushUndoStep(steps, step);
  }
  expect(steps).toHaveLength(UNDO_HISTORY_LIMIT);
  expect(steps[0]).toBe(6);
  expect(steps.at(-1)).toBe(UNDO_HISTORY_LIMIT + 5);
});

it('keeps the first and last caret of a typing run only for a surviving field', () => {
  const position = (at: number) => ({
    ids: ['a', 'b'],
    focus: 'a',
    field: {surface: 'notes' as const, box: '', at},
  });
  const first = editSelections(position(1), {
    before: position(1),
    after: position(2),
  });
  const next = withTypedUndoStep(
    [
      {
        before: 'old',
        key: 'notes',
        time: 0,
        beforeSelection: first.before,
        afterSelection: first.after,
      },
    ],
    {
      before: 'new',
      key: 'notes',
      time: 1,
      beforeSelection: first.after,
      afterSelection: position(3),
    },
  ).past[0];
  expect(next?.beforeSelection).toEqual(position(1));
  expect(restoreSelection([{id: 'a'}], next?.afterSelection)?.field).toEqual(
    position(3).field,
  );
  expect(
    restoreSelection([{id: 'b'}], next?.afterSelection)?.field,
  ).toBeUndefined();
});

describe('withTypedUndoStep', () => {
  const step = (key: string | undefined, time: number, before = `${time}`) => ({
    before,
    key,
    time,
  });

  it('joins typing in the same field within the pause and keeps what came first', () => {
    const first = withTypedUndoStep([], step('제목', 0, 'empty'));
    const next = withTypedUndoStep(
      first.past,
      step('제목', UNDO_TYPING_PAUSE_MS - 1),
    );

    expect(first.joined).toBe(false);
    expect(next.joined).toBe(true);
    expect(next.past).toEqual([
      step('제목', UNDO_TYPING_PAUSE_MS - 1, 'empty'),
    ]);
  });

  it.each([
    {name: 'another field', key: '가사', time: 10},
    {
      name: 'a pause as long as the limit',
      key: '제목',
      time: UNDO_TYPING_PAUSE_MS,
    },
    {name: 'a step that is not typing', key: undefined, time: 10},
  ])('starts a new step after $name', ({key, time}) => {
    const {past} = withTypedUndoStep([step('제목', 0)], step(key, time));

    expect(past).toHaveLength(2);
  });

  it('forgets the oldest step past the limit', () => {
    let past: Array<ReturnType<typeof step>> = [];
    for (let time = 0; time <= UNDO_HISTORY_LIMIT; time += 1) {
      past = withTypedUndoStep(past, step(undefined, time)).past;
    }

    expect(past).toHaveLength(UNDO_HISTORY_LIMIT);
    expect(past[0]?.time).toBe(1);
  });
});

it('keeps the original choice and the last cursor across joined edits', () => {
  const rows = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  const beforeSelection = recordSelection(rows, new Set(['c', 'a']), 'a');
  const afterSelection = recordSelection(rows, new Set(['b']), 'b');
  const {past} = withTypedUndoStep(
    [
      {
        before: 1,
        key: 'text',
        time: 1,
        beforeSelection,
        afterSelection: beforeSelection,
      },
    ],
    {
      before: 2,
      key: 'text',
      time: 2,
      beforeSelection: afterSelection,
      afterSelection,
    },
  );
  expect(past[0]?.beforeSelection).toEqual({ids: ['a', 'c'], focus: 'a'});
  expect(past[0]?.afterSelection).toEqual(afterSelection);
});

it('drops missing rows and falls back when the whole choice is gone', () => {
  const selection = {ids: ['a', 'b'], focus: 'a'};
  expect(restoreSelection([{id: 'b'}], selection)).toEqual({
    ids: ['b'],
    focus: 'b',
  });
  expect(restoreSelection([{id: 'c'}], selection)).toBeUndefined();
});
