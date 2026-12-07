/**
 * Where the 슬라이드 view stands against the live slide, for the
 * 현 위치로 button: 'none' without a grid, 'here' while the live
 * slide is in sight, 'away' after the user scrolled it out of sight.
 */
export type LiveReturnState = 'none' | 'here' | 'away';

let state: LiveReturnState = 'none';
let back: (() => void) | null = null;
let continuous = false;
const listeners = new Set<() => void>();

function publish(next: LiveReturnState, view = continuous): void {
  if (next === state && view === continuous) return;
  state = next;
  continuous = view;
  for (const listener of listeners) listener();
}

/**
 * Whether the live slide is in sight, and the call that brings it back.
 */
export const liveReturn = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Only the continuous view drives the order selection and panel meta. */
  get: (): LiveReturnState => (continuous ? state : 'none'),
  getButton: (): LiveReturnState => state,
  report: (away: boolean): void => {
    if (back !== null) publish(away ? 'away' : 'here');
  },
  offer: (next: (() => void) | null, view = true): void => {
    back = next;
    publish(next === null ? 'none' : 'here', next !== null && view);
  },
  /** Brings the live slide back into view. */
  go: (): void => {
    back?.();
  },
};
