import {describe, expect, it} from 'vitest';
import {
  pushUndoStep,
  UNDO_HISTORY_LIMIT,
  UNDO_TYPING_PAUSE_MS,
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
