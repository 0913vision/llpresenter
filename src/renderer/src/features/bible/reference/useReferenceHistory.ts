import {useState, type FocusEvent} from 'react';
import type {ReferenceFields, ReferencePart} from '@core/bible';
import {replayDraftStep, withTypedUndoStep} from '@core/common/undoHistory';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {
  logUndoProblem,
  undoReason,
  undoTimeline,
} from '@renderer/platform/undo/undoTimeline';

interface Step {
  readonly key: ReferencePart;
  readonly before: string;
  readonly after: string;
  readonly time: number;
}

/** The inline lookup keeps typing only for the current visit to one field. */
export function useReferenceHistory(
  enabled: boolean,
  fields: ReferenceFields,
  change: (part: ReferencePart, value: string) => void,
) {
  const [focused, setFocused] = useState<HTMLInputElement | null>(null);
  const [history, setHistory] = useState<{past: Step[]; future: Step[]}>({
    past: [],
    future: [],
  });
  const clear = (): void => {
    if (history.past.length || history.future.length) {
      setHistory({past: [], future: []});
    }
  };
  const onFocus = (event: FocusEvent<HTMLDivElement>): void => {
    clear();
    const target = event.target;
    setFocused(
      enabled &&
        target instanceof HTMLInputElement &&
        target.dataset.referencePart !== undefined
        ? target
        : null,
    );
  };
  const onBlur = (): void => {
    setFocused(null);
    clear();
  };
  const onType = (part: ReferencePart, value: string): void => {
    const before = fields[part];
    if (focused?.dataset.referencePart === part && before !== value) {
      const {past} = withTypedUndoStep(history.past, {
        key: part,
        before,
        after: value,
        time: performance.now(),
      });
      setHistory({past, future: []});
    }
    change(part, value);
  };
  useWindowShortcuts(
    enabled
      ? (['undo', 'redo'] as const).map(kind => ({
          id: `edit.${kind}`,
          context: 'service',
          ownsTextHistory: true,
          when: (event: KeyboardEvent) =>
            focused !== null && event.target === focused,
          unavailable: () =>
            (kind === 'undo' ? history.past : history.future).length
              ? undefined
              : undoReason(kind),
          run: () => {
            const replay = replayDraftStep(history, kind);
            if (!replay) return undoTimeline.replay(kind, logUndoProblem);
            const {step, past, future} = replay;
            setHistory({past, future});
            change(step.key, kind === 'undo' ? step.before : step.after);
            return undefined;
          },
        }))
      : [],
  );
  return {onFocus, onBlur, clear, onType};
}
