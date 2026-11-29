import type {LiveState} from '@core/schema/live/live';
import type {Timer} from '@core/schema/tools/timers';
import {timerText, type TimerNow} from '@core/timers';

/** The data held outside the live store that labels the remote state. */
export interface RemoteSnapshot {
  readonly screens: ReadonlyArray<{readonly id: string; readonly name: string}>;
  readonly timers: readonly Timer[];
  readonly audioTitle: string | null;
}

/** Builds the complete state sent to buttons. */
export function buildRemoteStatus(
  state: LiveState,
  snapshot: RemoteSnapshot,
  now: TimerNow,
) {
  const slide = state.layers.slide;
  return {
    item:
      state.item == null
        ? null
        : {id: state.item.id, title: state.item.title ?? ''},
    slide:
      slide === null
        ? null
        : {
            number: slide.position + 1,
            count: slide.sequenceLength ?? 1,
            next: slide.next,
          },
    screens: snapshot.screens.map(screen => ({
      ...screen,
      on: state.outputs[screen.id] === true,
    })),
    layers: {
      all: Object.values(state.layers).some(layer => layer !== null),
      ...Object.fromEntries(
        Object.entries(state.layers).map(([kind, layer]) => [
          kind,
          layer !== null,
        ]),
      ),
    },
    timers: snapshot.timers.flatMap(timer => {
      const run = state.timers?.[timer.id];
      return run === undefined
        ? []
        : [
            {
              id: timer.id,
              name: timer.name,
              state: run.state,
              text: timerText(timer, run, now),
            },
          ];
    }),
    props: state.layers.prop?.items ?? [],
    messages: state.layers.message?.items ?? [],
    stageMessage: state.stageMessage ?? null,
    audio: {
      playing: state.layers.audio?.playback?.since != null,
      title: snapshot.audioTitle,
    },
  };
}
