import {useLayoutEffect, useRef, type FocusEvent} from 'react';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {useShow} from '@renderer/session/show/showStore';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';
import {isInPopoverOrDialog} from '@renderer/ui/popups/layers';
import {focusEntry, listEntry} from '@renderer/platform/focusEntry';
import {
  designRowHeight,
  scrollIntoBand,
} from '@renderer/ui/lists/selection/useRowRange';

const ORDER = '[role="listbox"][aria-label="예배 순서"]';
const LIBRARY =
  '[role="listbox"][aria-label="라이브러리 곡"], [role="listbox"][aria-label="라이브러리 악보"]';
const THEME = '[role="listbox"][aria-label="테마"]';
const ADD = {
  show: '[aria-label="항목 추가"]',
  prep: '[aria-label="항목 추가"]',
  library: '[aria-label="추가"], [data-library-add]',
  screens: '[aria-label="새 테마"]',
};

function initialTarget(
  frame: HTMLElement,
  workspace: Workspace,
  order: boolean,
): HTMLElement | null {
  if (!order && workspace === 'show') {
    return (
      frame.querySelector<HTMLElement>(
        '[role="listbox"][aria-label="슬라이드"]',
      ) ??
      frame.querySelector<HTMLElement>(`${ORDER} [role="option"]`) ??
      frame.querySelector<HTMLElement>(ADD.show)
    );
  }
  if (!order && workspace === 'prep') {
    const editor = frame.querySelector<HTMLElement>('[data-slide-surface]');
    if (editor) {
      return (
        editor.querySelector<HTMLElement>(
          '[data-song-slide][data-focused="true"]',
        ) ?? editor
      );
    }
  }
  const selector =
    order || workspace === 'prep'
      ? ORDER
      : workspace === 'library'
        ? LIBRARY
        : THEME;
  const list = frame.querySelector<HTMLElement>(selector);
  if (list?.closest('[aria-busy="true"]')) return null;
  const viewport = list?.closest<HTMLElement>('[data-entry-index]');
  if (viewport) {
    const height = designRowHeight(viewport);
    if (height > 0) {
      scrollIntoBand(
        viewport,
        Number(viewport.dataset['entryIndex']) * height,
        height,
      );
      return null;
    }
  }
  const row = list && listEntry(list);
  return row ?? frame.querySelector<HTMLElement>(ADD[workspace]);
}

function remembered(
  frame: HTMLElement,
  last: HTMLElement | null,
): HTMLElement | null {
  if (
    !last ||
    !frame.contains(last) ||
    last.closest('[hidden], [inert], :disabled')
  ) {
    return null;
  }
  if (
    !last.matches('[role="option"]') ||
    last.getAttribute('aria-selected') === 'true'
  ) {
    return last;
  }
  return (
    last
      .closest('[role="listbox"]')
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ??
    last
  );
}

function placeFocus({
  frame,
  workspace,
  last,
  order,
}: {
  readonly frame: HTMLElement;
  readonly workspace: Workspace;
  readonly last: HTMLElement | null;
  readonly order: boolean;
}): boolean {
  if (frame.closest('[inert]')) return false;
  const newService = frame.querySelector<HTMLElement>('[data-new-service]');
  if (newService) return focusEntry(newService);
  const active = document.activeElement;
  if (!order && active && frame.contains(active)) return true;
  const previous = order ? null : remembered(frame, last);
  if (previous && focusEntry(previous)) return true;
  const target = initialTarget(frame, workspace, order);
  return target !== null && focusEntry(target);
}

/** A frame stays mounted. An explicit service open takes precedence over its memory. */
export function useWorkspaceEntry(
  workspace: Workspace,
  visible: boolean,
  orderFocus: number | undefined,
) {
  const frame = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLElement | null>(null);
  const previous = useRef(orderFocus);
  const serviceEpoch = useShow(view =>
    workspace === 'show' ? view.serviceEpoch : 0,
  );
  const previousEpoch = useRef(serviceEpoch);
  const noService = useShow(
    view =>
      (workspace === 'show' || workspace === 'prep') && view.serviceId === null,
  );
  useLayoutEffect(() => {
    const order = previous.current !== orderFocus;
    previous.current = orderFocus;
    const opened = previousEpoch.current !== serviceEpoch;
    previousEpoch.current = serviceEpoch;
    const root = frame.current;
    if (!visible || !root) return undefined;
    if (workspace === 'show' && !noService && (opened || order)) {
      const active = document.activeElement;
      if (
        active &&
        (textBoxHasKey(active) ||
          isInPopoverOrDialog(active) ||
          active.closest('dialog, [role="dialog"], [role="alertdialog"]'))
      ) {
        return undefined;
      }
      last.current = null;
      const grid = initialTarget(root, workspace, false);
      if (grid) focusEntry(grid);
      return undefined;
    }
    if (order) last.current = null;
    const place = (): boolean =>
      placeFocus({frame: root, workspace, last: last.current, order});
    const afterDialog = order && workspace === 'prep';
    if (!afterDialog && place()) return undefined;
    let stopped = false;
    const tryPlace = (): void => {
      if (!stopped && place()) stop();
    };
    const observer = new MutationObserver(tryPlace);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'aria-busy',
        'disabled',
        'aria-selected',
        'data-entry-index',
      ],
    });
    const inert = root.closest('[inert]');
    if (inert) {
      observer.observe(inert, {attributes: true, attributeFilter: ['inert']});
    }
    const stop = (): void => {
      stopped = true;
      observer.disconnect();
    };
    // NOTE(0913vision): A closing dialog restores its opener in effect cleanup.
    // Place focus on the new order after that cleanup.
    if (afterDialog) queueMicrotask(tryPlace);
    document.addEventListener('pointerdown', stop, {once: true});
    document.addEventListener('keydown', stop, {once: true});
    return () => {
      stop();
      document.removeEventListener('pointerdown', stop);
      document.removeEventListener('keydown', stop);
    };
  }, [visible, workspace, orderFocus, noService, serviceEpoch]);
  return {
    frame,
    onFocus: (event: FocusEvent<HTMLDivElement>) => {
      if (event.target instanceof HTMLElement) last.current = event.target;
    },
  };
}
