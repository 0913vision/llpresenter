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
  readonly beforeSelection?: ListSelection | undefined;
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
      past: [
        ...past.slice(0, -1),
        {...step, before: last.before, beforeSelection: last.beforeSelection},
      ],
      joined: true,
    };
  }
  return {past: [...past, step].slice(-UNDO_HISTORY_LIMIT), joined: false};
}

/** Moves one step between the two sides of a draft's history. */
export function replayDraftStep<TStep>(
  history: {readonly past: readonly TStep[]; readonly future: readonly TStep[]},
  kind: 'undo' | 'redo',
) {
  const {past, future} = history;
  const step = (kind === 'undo' ? past : future).at(-1);
  if (step === undefined) return null;
  return kind === 'undo'
    ? {step, past: past.slice(0, -1), future: [...future, step]}
    : {step, past: [...past, step], future: future.slice(0, -1)};
}

/** A list's choice in document order, with the keyboard cursor kept separately. */
export interface ListSelection {
  readonly field?:
    | {
        readonly surface: 'list' | 'large' | 'inspector' | 'notes' | 'title';
        readonly box: string;
        readonly at: number;
      }
    | undefined;
  readonly ids: readonly string[];
  readonly focus: string | undefined;
}

/** The choices and optional field positions on both sides of an edit. */
export interface FieldPositions {
  readonly before: ListSelection;
  readonly after: ListSelection;
}

export type EditSelection = ListSelection | FieldPositions;

export function editSelections(
  current: ListSelection,
  selection?: EditSelection,
): FieldPositions {
  if (selection !== undefined && 'before' in selection) {
    return selection;
  }
  return {before: current, after: selection ?? current};
}

export function recordSelection(
  rows: ReadonlyArray<{readonly id: string}>,
  chosen: ReadonlySet<string>,
  focus: string | null | undefined,
): ListSelection {
  const ids = rows.filter(row => chosen.has(row.id)).map(row => row.id);
  return {ids, focus: focus ?? undefined};
}

/** Drop missing rows and use a surviving choice when the cursor has gone. */
export function restoreSelection(
  rows: ReadonlyArray<{readonly id: string}>,
  selection: ListSelection | undefined,
): ListSelection | undefined {
  if (selection === undefined) return undefined;
  const known = new Set(rows.map(row => row.id));
  const ids = selection.ids.filter(id => known.has(id));
  if (ids.length === 0) return undefined;
  const focus = selection.focus;
  return {
    ...(focus !== undefined && known.has(focus) && selection.field !== undefined
      ? {field: selection.field}
      : {}),
    ids,
    focus: focus !== undefined && known.has(focus) ? focus : ids.at(-1),
  };
}
