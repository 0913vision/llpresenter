import {useRef, type FocusEvent} from 'react';
import {restoreShowFocus} from './restoreWorkspaceFocus';

/** Remembers the workspace opener across moves within a tool's field group. */
export function useShowFieldFocus() {
  const previousFocus = useRef<HTMLElement | null>(null);
  const onFocusCapture = (event: FocusEvent<HTMLElement>): void => {
    const prior = event.relatedTarget;
    if (event.currentTarget.contains(prior)) return;
    // NOTE(0913vision): Space on the add button would open another editor instead of advancing.
    previousFocus.current =
      prior instanceof HTMLElement &&
      !prior.closest('[data-preserve-click-focus]')
        ? prior
        : null;
  };
  return {
    onFocusCapture,
    restore: () => restoreShowFocus(previousFocus.current),
  };
}
