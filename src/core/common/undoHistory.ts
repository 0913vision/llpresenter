/**
 * How many steps one 실행 취소 history keeps, in main and in a window alike:
 * the oldest is forgotten when a new step would pass it, so a long service
 * never piles up the documents its deletions keep.
 */
export const UNDO_HISTORY_LIMIT = 100;

/** Adds a step to an undo list, forgetting the oldest past the limit. */
export function pushUndoStep<TStep>(steps: TStep[], step: TStep): void {
  steps.push(step);
  if (steps.length > UNDO_HISTORY_LIMIT) {
    steps.splice(0, steps.length - UNDO_HISTORY_LIMIT);
  }
}

/** Typing in one field that goes on within this pause is one step, in milliseconds. */
export const UNDO_TYPING_PAUSE_MS = 1500;

/** A step of an undo history: what came before it, the field typed in, and when. */
export interface TypedUndoStep<TValue> {
  readonly before: TValue;
  /** The field typed in; a step without one never joins another. */
  readonly key?: string | undefined;
  readonly time: number;
}

/**
 * The undo list with `step` added, forgetting the oldest past the limit.
 * Typing in the same field within {@link UNDO_TYPING_PAUSE_MS} of the last step
 * joins that step instead, which keeps what came before it; `joined` says so.
 */
export function withTypedUndoStep<TStep extends TypedUndoStep<unknown>>(
  past: readonly TStep[],
  step: TStep,
): {readonly past: TStep[]; readonly joined: boolean} {
  const last = past.at(-1);
  if (
    last !== undefined &&
    step.key !== undefined &&
    last.key === step.key &&
    step.time - last.time < UNDO_TYPING_PAUSE_MS
  ) {
    return {
      past: [...past.slice(0, -1), {...step, before: last.before}],
      joined: true,
    };
  }
  return {past: [...past, step].slice(-UNDO_HISTORY_LIMIT), joined: false};
}
