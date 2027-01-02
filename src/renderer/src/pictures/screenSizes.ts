import {followOutputStatuses} from '@renderer/platform/screens/outputStatusSource';
import {useSyncExternalStore} from 'react';
import type {OutputStatuses} from '@core/schema/live/outputStatus';

/** The size of an output screen, in pixels. */
export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

let sizes = new Map<string, ScreenSize>();
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

function accept(statuses: OutputStatuses): void {
  const previous = sizes;
  sizes = new Map(previous);
  let changed = false;
  for (const id of sizes.keys()) {
    if (statuses[id]?.contentSize !== undefined) continue;
    sizes.delete(id);
    changed = true;
  }
  for (const [id, {contentSize}] of Object.entries(statuses)) {
    const known = sizes.get(id);
    if (
      contentSize === undefined ||
      (known?.width === contentSize.width &&
        known.height === contentSize.height)
    ) {
      continue;
    }
    sizes.set(id, contentSize);
    changed = true;
  }
  if (changed) for (const listener of listeners) listener();
  else sizes = previous;
}

function subscribe(listener: () => void): () => void {
  const output = window.llp?.output;
  listeners.add(listener);
  if (stop === undefined && output !== undefined) {
    stop = followOutputStatuses(output, {
      apply: accept,
      failed: error => console.error('Could not read the outputs', error),
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stop?.();
    stop = undefined;
    sizes = new Map();
  };
}

/** A single snapshot for panels that lay out several outputs together. */
export function useScreenSizes(): ReadonlyMap<string, ScreenSize> {
  return useSyncExternalStore(subscribe, () => sizes);
}

/** The size an output really has; its saved size while it is off. */
export function useScreenSize(
  id: string,
  saved: ScreenSize | undefined,
): ScreenSize | undefined {
  const size = useSyncExternalStore(subscribe, () => sizes.get(id));
  return size ?? saved;
}
