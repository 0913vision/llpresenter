import {isInTextEntry} from '../fields/textEntry';
import {orderFocusTarget} from '../lists/orderEntry';

function isTypingTarget(target: HTMLElement | null): boolean {
  return (
    isInTextEntry(target) &&
    !(
      target instanceof HTMLInputElement &&
      [
        'range',
        'checkbox',
        'radio',
        'button',
        'submit',
        'reset',
        'color',
        'file',
        'image',
      ].includes(target.type)
    )
  );
}

export function isShowToolTarget(target: Element | null | undefined): boolean {
  return Boolean(
    target?.closest(
      '[data-resize-panel="show.tools"], [data-resize-panel="media.bin"]',
    ) && target.closest('[data-workspace-layout="show"]'),
  );
}

/** Return from an overlay to the active workspace's normal keyboard target. */
export function returnFocus(opener: HTMLElement | null): void {
  const show = document.querySelector('[data-workspace-layout="show"]');
  if (
    show !== null &&
    (isShowToolTarget(opener) ||
      !opener?.matches('[role="option"], [role="listbox"]')) &&
    !isTypingTarget(opener) &&
    !opener?.closest('[role="dialog"], [role="alertdialog"]')
  ) {
    const grid = show.querySelector<HTMLElement>(
      '[data-show-slide-grid] [role="listbox"][aria-label="슬라이드"]',
    );
    if (grid !== null) {
      grid.focus({preventScroll: true});
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return;
  }
  if (opener?.isConnected === true) {
    orderFocusTarget(opener).focus({preventScroll: true});
  }
}
