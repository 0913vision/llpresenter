import {historyKey} from '@renderer/ui/lists/selection/historyKey';
import {useLayoutEffect} from 'react';

let revision = 0;
let listeners = 0;

export function cancelHistoryFocus(): void {
  revision++;
}

function onKey(event: KeyboardEvent): void {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
  if (historyKey(event) !== null) return;
  cancelHistoryFocus();
}

/** Capture the operator's choice before starting an edit or queuing a replay. */
export function historyFocusRequest(): () => boolean {
  const requested = revision;
  return () => requested === revision;
}

/** Share capture listeners across the mounted lists of this window. */
export function useHistoryInput(): void {
  useLayoutEffect(() => {
    if (listeners++ === 0) {
      window.addEventListener('pointerdown', cancelHistoryFocus, true);
      window.addEventListener('keydown', onKey, true);
    }
    return () => {
      if (--listeners !== 0) return;
      window.removeEventListener('pointerdown', cancelHistoryFocus, true);
      window.removeEventListener('keydown', onKey, true);
      cancelHistoryFocus();
    };
  }, []);
}
