import {useEffect, useEffectEvent, type RefObject} from 'react';
import {isComposingKey} from '@renderer/ui/fields/ime';
import {modalStack} from '@renderer/ui/popups/modalStack';
import {isInTextEntry} from '@renderer/ui/fields/textEntry';

const MENU = '[data-llp-layer="popover"] [role="menu"]';

function handlesEscape(
  event: KeyboardEvent,
  root: HTMLElement | null,
  fromSlideSurface: boolean,
): boolean {
  const {target} = event;
  if (
    root === null ||
    !(target instanceof Element) ||
    root.closest('[inert]') !== null ||
    event.defaultPrevented ||
    event.key !== 'Escape' ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    isComposingKey(event) ||
    isInTextEntry(target) ||
    modalStack.isOpen ||
    document.querySelector(MENU) !== null
  ) {
    return false;
  }
  if (!fromSlideSurface && target.closest('[data-slide-surface]') !== null) {
    return false;
  }
  return (
    target === document.body ||
    root.contains(target) ||
    target.closest('[data-editor-escape-zone]') !== null
  );
}

/** Handles Esc after focused controls have had a chance to handle it. */
export function useEditorBack(
  root: RefObject<HTMLElement | null>,
  onEscape: () => void,
  fromSlideSurface = false,
): void {
  const escape = useEffectEvent((event: KeyboardEvent): void => {
    if (!handlesEscape(event, root.current, fromSlideSurface)) return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  });
  useEffect(() => {
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);
}
