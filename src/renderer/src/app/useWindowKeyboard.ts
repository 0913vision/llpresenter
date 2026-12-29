import {useEffect, type RefObject} from 'react';
import {SHORTCUT_RECORDING_SELECTOR} from '@renderer/ui/keys/shortcutRecording';
import {isComposingKey} from '@renderer/ui/fields/ime';
import {modalStack} from '@renderer/ui/popups/modalStack';
import {tabbableElements} from '@renderer/ui/popups/useModal';

import {focusEntry, listEntry, LIST_ENTRY} from '@renderer/platform/focusEntry';

/** Let fields and popup handlers claim Tab before wrapping the window edges. */
export function installWindowTabCycle(surface: Window): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    const {document} = surface;
    if (
      event.key !== 'Tab' ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isComposingKey(event) ||
      modalStack.isOpen ||
      document.querySelector(
        '[role="menu"], [role="dialog"], [role="alertdialog"]',
      )
    ) {
      return;
    }
    const stops = tabbableElements(document.body).filter(
      element =>
        element.tabIndex >= 0 &&
        !element.matches(':disabled') &&
        element.checkVisibility({visibilityProperty: true}),
    );
    const first = stops[0];
    const last = stops.at(-1);
    const edge = event.shiftKey ? first : last;
    const target = event.shiftKey ? last : first;
    if (!target || event.target !== edge || document.activeElement !== edge) {
      return;
    }
    event.preventDefault();
    target.focus();
  };
  surface.addEventListener('keydown', onKeyDown);
  return () => surface.removeEventListener('keydown', onKeyDown);
}

/**
 * Esc and Ctrl W close a secondary window, unless a control already used the
 * key (an open menu or popup, a recording shortcut field, an IME) or a modal
 * is open, even one that does not take Esc, such as the saving dialog.
 */
export function useCloseKeys(close: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        modalStack.isOpen ||
        isComposingKey(event) ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey ||
        (event.target instanceof Element &&
          event.target.closest(SHORTCUT_RECORDING_SELECTOR) !== null)
      ) {
        return;
      }
      const plainEscape = event.key === 'Escape' && !event.ctrlKey;
      const closeWindow =
        event.ctrlKey && (event.key === 'w' || event.key === 'W');
      if (!plainEscape && !closeWindow) return;
      event.preventDefault();
      close();
    };
    // NOTE(0913vision): Let document-level popup handlers claim Escape before the window.
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close]);
}

/**
 * Puts focus on the first list entry of a window when it opens, so a
 * keyboard or screen reader user starts inside the content instead of on
 * `body`. It waits for the content to appear, and gives up as soon as focus
 * has gone to a visible element or the user presses a key or the pointer. A new
 * request also initializes a prepared window that stayed mounted while closed.
 */
export function useInitialListFocus(
  root: RefObject<HTMLElement | null>,
  requestId?: number,
): void {
  useEffect(() => {
    const element = root.current;
    if (element === null) return undefined;
    const placed = (): boolean => {
      const active = document.activeElement;
      if (active && active !== document.body && active.checkVisibility()) {
        return true;
      }
      const entry =
        element.querySelector<HTMLElement>(`${LIST_ENTRY}[tabindex="0"]`) ??
        listEntry(element);
      if (entry === null) return false;
      return focusEntry(entry);
    };
    const observer = new MutationObserver(() => {
      if (placed()) observer.disconnect();
    });
    const stop = (): void => observer.disconnect();
    if (placed()) return undefined;
    observer.observe(element, {childList: true, subtree: true});
    document.addEventListener('pointerdown', stop, {once: true});
    document.addEventListener('keydown', stop, {once: true});
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', stop);
      document.removeEventListener('keydown', stop);
    };
  }, [root, requestId]);
}
