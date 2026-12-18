import {
  type ClearTarget,
  emptyLayers,
  type LayerKind,
  type LiveLayers,
  type MediaLayer,
  type MessageLayer,
  type AudioLayer,
} from '@core/schema/live/live';
import {hasSomethingToClear} from '@core/live';
import {audioPositionSeconds} from '@core/schema/media/audioState';
import type {MessageId} from '@core/schema/common/ids';
import {clearOverlay} from '../overlays/clearOverlay';
import {withClearEffects} from '../clearEffects';
import {nextAudioTrackVersion} from '../media/audioTrackVersion';
import {
  withLayers,
  withClearSnapshots,
  resetClearToggles,
  type LiveHistory,
} from '../history';
import {defineSlice, type SliceContext} from '../slice';

function clear(
  history: LiveHistory,
  target: ClearTarget,
  {now, timerNow = now}: SliceContext,
): LiveHistory {
  if (!hasSomethingToClear(history.state, target)) return history;
  const {layers, stageMessage} = history.state;
  const clearsStage =
    (target === 'all' || target === 'message') && stageMessage != null;
  const undo = {
    ...(clearsStage ? {stageMessage} : {}),
    layers,
    clearedAt: now,
    ...(layers.audio?.playback !== undefined &&
    (target === 'all' || target === 'audio')
      ? {audioClearedAt: timerNow}
      : {}),
  };
  const cleared = withLayers(
    history,
    target === 'all' ? emptyLayers() : {...layers, [target]: null},
    undo,
  );
  return clearsStage
    ? {...cleared, state: {...cleared.state, stageMessage: null}}
    : cleared;
}

function toggleClear(
  history: LiveHistory,
  target: ClearTarget,
  context: SliceContext,
): LiveHistory {
  const saved = history.clearSnapshots?.[target];
  if (saved === undefined) {
    const cleared = clear(history, target, context);
    if (cleared === history || cleared.undo === null) return history;
    return withClearSnapshots(cleared, {
      ...history.clearSnapshots,
      [target]: cleared.undo,
    });
  }
  const current = history.state.layers;
  const restore = <K extends LayerKind>(kind: K): LiveLayers[K] =>
    (target === 'all' || target === kind) && current[kind] === null
      ? saved.layers[kind]
      : current[kind];
  const restored = undoClear(
    {
      ...history,
      undo: {
        ...saved,
        layers: {
          media: restore('media'),
          slide: restore('slide'),
          prop: restore('prop'),
          audio: restore('audio'),
          message: restore('message'),
        },
      },
    },
    context,
  );
  const remaining = Object.fromEntries(
    Object.entries(history.clearSnapshots ?? {}).filter(
      ([key]) => key !== target,
    ),
  );
  return withClearSnapshots(restored, remaining);
}

function resumedMedia(
  media: MediaLayer | null,
  clearedForMs: number,
): MediaLayer | null {
  if (media === null) return media;
  return {...media, startedAt: media.startedAt + clearedForMs};
}

function undoClear(
  history: LiveHistory,
  {now, timerNow = now}: SliceContext,
): LiveHistory {
  const {undo} = history;
  if (undo === null) return history;
  // NOTE(0913vision): A background that the clear took down plays again from
  // where it was cleared, so its start time moves by the time it was down
  // (docs/spec/03-output.md, undo).
  const mediaWasCleared =
    history.state.layers.media === null && undo.layers.media !== null;
  const media = mediaWasCleared
    ? resumedMedia(undo.layers.media, now - undo.clearedAt)
    : history.state.layers.media;
  if (undo.itemOnly) {
    return withLayers(
      history,
      {...history.state.layers, slide: undo.layers.slide, media},
      null,
    );
  }
  const elapsed = Math.max(0, now - undo.clearedAt);
  const message =
    history.state.layers.message === null ||
    undo.clearedMessageIds !== undefined
      ? resumedMessages(undo.layers.message, elapsed, undo.clearedMessageIds)
      : undo.layers.message;
  const audio =
    history.state.layers.audio ??
    (undo.audioClearedAt !== undefined
      ? resumedAudio(undo.layers.audio, {
          now: timerNow,
          clearedAt: undo.audioClearedAt,
          version: nextAudioTrackVersion(history.state, undo.layers.audio),
        })
      : undo.layers.audio);
  const restored = withLayers(
    history,
    {...undo.layers, media, message, audio},
    null,
  );
  const withStage =
    undo.stageMessage === undefined || restored.state.stageMessage != null
      ? restored
      : {
          ...restored,
          state: {...restored.state, stageMessage: undo.stageMessage},
        };
  return audio !== undo.layers.audio && audio?.playback !== undefined
    ? {
        ...withStage,
        state: {
          ...withStage.state,
          audioTrackVersion: audio.playback.trackVersion,
        },
      }
    : withStage;
}

function resumedAudio(
  audio: AudioLayer | null,
  clock: {now: number; clearedAt: number; version: number},
): AudioLayer | null {
  const playback = audio?.playback;
  if (audio === null || playback === undefined) return audio;
  return {
    ...audio,
    playback: {
      ...playback,
      positionSeconds: audioPositionSeconds(
        playback,
        clock.clearedAt,
        audio.properties?.speed,
      ),
      since: playback.since === null ? null : clock.now,
      trackVersion: clock.version,
      ...(playback.fadeOutSince === undefined
        ? {}
        : {
            fadeOutSince:
              playback.fadeOutSince + Math.max(0, clock.now - clock.clearedAt),
          }),
    },
  };
}

function resumedMessages(
  layer: MessageLayer | null,
  elapsed: number,
  ids?: readonly MessageId[],
): MessageLayer | null {
  if (layer?.items === undefined) return layer;
  return {
    ...layer,
    items: layer.items.map(item =>
      ids !== undefined && !ids.includes(item.messageId)
        ? item
        : {
            ...item,
            startedAt: item.startedAt + elapsed,
            expiresAt:
              item.expiresAt === null ? null : item.expiresAt + elapsed,
          },
    ),
  };
}

/**
 * Whether a 대기 화면 press brings the stopped item back: no test pattern is
 * up, nothing is live, and a stopped item is kept. Otherwise it stops.
 */
function bringsItemBack({state, stoppedItem}: LiveHistory): boolean {
  return (
    (state.testPatterns?.length ?? 0) === 0 &&
    state.item == null &&
    stoppedItem != null
  );
}

/** Clears layers and undoes the last clear, one level deep. */
export const clearSlice = defineSlice({
  commands: [
    'layer.clear',
    'layer.clear.toggle',
    'clear.undo',
    'item.restore',
    'item.toggle',
    'overlay.clear',
  ],
  initial: {canUndo: false},
  reduce: (history, command, context) => {
    switch (command.type) {
      case 'layer.clear':
        return withClearEffects(
          history,
          clear(history, command.target, context),
          {
            transition: command.transition,
            now: context.timerNow ?? context.now,
          },
        );
      case 'layer.clear.toggle':
        return withClearEffects(
          history,
          context.apply(toggleClear(history, command.target, context), {
            type: 'media.properties.refresh',
          }),
          {
            transition:
              context.settings?.preferences().clearKeys[command.target],
            now: context.timerNow ?? context.now,
          },
        );
      case 'clear.undo':
        return history.undo === null
          ? history
          : context.apply(resetClearToggles(undoClear(history, context)), {
              type: 'media.properties.refresh',
            });
      case 'item.restore': {
        if (history.stoppedItem == null || history.state.item != null) {
          return history;
        }
        const restored = undoClear(
          {...history, undo: history.stoppedItem},
          context,
        );
        return context.apply(
          {
            ...restored,
            stoppedItem: null,
            state: {...restored.state, canRestoreItem: false},
          },
          {type: 'media.properties.refresh'},
        );
      }
      case 'item.toggle':
        return context.apply(
          history,
          bringsItemBack(history)
            ? {type: 'item.restore'}
            : {type: 'item.stop'},
        );
      case 'overlay.clear':
        return withClearEffects(
          history,
          clearOverlay(history, command.target, context.now),
          {
            ...(command.target.kind === 'prop'
              ? {propId: command.target.propId}
              : {}),
            transition: command.transition,
            now: context.timerNow ?? context.now,
          },
        );
    }
  },
});
