import {create} from 'zustand';
import {useShallow} from 'zustand/react/shallow';
import {interruptsSongOutput} from '@core/live';
import type {LiveCommand, LiveInput} from '@core/schema/live/liveCommand';
import type {LiveState} from '@core/schema/live/live';

interface LiveView {
  /** Null until the first state arrives, and always outside Electron. */
  readonly state: LiveState | null;
  /**
   * The item last put on output, of any kind: its slide, or its start when
   * it has no slide. Kept after a clear.
   */
  readonly lastStartedItemId: string | null;
  readonly commandVersion: number;
}

const noOutputs: Readonly<Record<string, boolean>> = {};
let liveInput: LiveInput | undefined;

/** Captures the input before a live action starts asynchronous work. */
export function currentLiveInput(): LiveInput | undefined {
  return liveInput;
}

/** Carries the operator input through synchronous commands from one action. */
export function withLiveInput<T>(
  input: LiveInput | undefined,
  run: () => T,
): T {
  const previous = liveInput;
  liveInput ??= input;
  try {
    return run();
  } finally {
    liveInput = previous;
  }
}
/** This window's copy of the live state, as the main process last sent it. */
export const useLive = create<LiveView>(() => ({
  state: null,
  lastStartedItemId: null,
  commandVersion: 0,
}));

function accept(next: LiveState): void {
  const current = useLive.getState().state;
  if (current !== null && next.version < current.version) return;
  useLive.setState(view => ({
    state: next,
    // NOTE(0913vision): The main process sets the live item when an item
    // starts, so it is the last started item; a slide's item is the fallback.
    lastStartedItemId:
      next.item?.id ?? next.layers.slide?.itemId ?? view.lastStartedItemId,
  }));
}

/**
 * Starts mirroring the main process's live state.
 *
 * @returns A function that stops mirroring. Always call it.
 */
export function startLiveSync(): () => void {
  const api = window.llp;
  if (api === undefined) return () => undefined;
  let lastVersion = -1;
  let stopped = false;
  const receive = (next: LiveState): void => {
    if (stopped || next.version <= lastVersion) return;
    lastVersion = next.version;
    accept(next);
  };
  const unsubscribe = api.live.subscribe(receive);
  api.live.get().then(receive, () => undefined);
  return () => {
    stopped = true;
    unsubscribe();
  };
}

/**
 * Sends a live command to the main process and notes, at once, the item it
 * starts.
 */
export function sendLive(command: LiveCommand, input = liveInput): void {
  const commands = command.type === 'live.batch' ? command.commands : [command];
  window.llp?.live.send(input === undefined ? command : {...command, input});
  useLive.setState(view => {
    let {lastStartedItemId} = view;
    for (const child of commands) {
      if (child.type === 'slide.show') lastStartedItemId = child.slide.itemId;
      if (child.type === 'media.show' && child.media.itemId !== undefined) {
        lastStartedItemId = child.media.itemId;
      }
      if (child.type === 'item.start') {
        lastStartedItemId = child.itemId;
      }
    }
    return {
      commandVersion:
        view.commandVersion + (interruptsSongOutput(command) ? 1 : 0),
      lastStartedItemId,
    };
  });
}

/** The output on or off map. Re-renders only when an entry changes. */
export function useOutputs(): Readonly<Record<string, boolean>> {
  return useLive(useShallow(view => view.state?.outputs ?? noOutputs));
}
