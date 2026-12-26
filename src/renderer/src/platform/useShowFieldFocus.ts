import {useRef, type FocusEvent} from 'react';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';
import {restoreShowFocus} from './restoreWorkspaceFocus';

const fieldOpeners = new WeakMap<HTMLElement, HTMLElement | null>();

function workspaceOpener(
  prior: EventTarget | null,
  remembered: HTMLElement | null,
): HTMLElement | null {
  if (!(prior instanceof HTMLElement)) return null;
  if (textBoxHasKey(prior)) {
    return fieldOpeners.get(prior) ?? remembered;
  }
  // NOTE(0913vision): Space on the add button would open another editor instead of advancing.
  return prior.closest('[data-preserve-click-focus]') ? null : prior;
}

/** Remembers the workspace opener across moves within a tool's field group. */
export function useShowFieldFocus() {
  const previousFocus = useRef<HTMLElement | null>(null);
  const onFocusCapture = (event: FocusEvent<HTMLElement>): void => {
    const prior = event.relatedTarget;
    if (!event.currentTarget.contains(prior)) {
      previousFocus.current = workspaceOpener(prior, previousFocus.current);
    }
    fieldOpeners.set(event.target, previousFocus.current);
  };
  return {
    onFocusCapture,
    previousFocus,
    restore: () => restoreShowFocus(previousFocus.current),
  };
}
