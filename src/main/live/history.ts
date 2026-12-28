import {
  layerKinds,
  type LayerKind,
  type LiveLayers,
  type LiveState,
  type ClearTarget,
} from '@core/schema/live/live';
import type {MessageId} from '@core/schema/common/ids';
import {retainClearEffects} from './clearEffects';
import type {LiveItem} from '@core/schema/live/liveTheme';

/** What the last clear took down, and when, so it can be undone. */
export interface UndoEntry {
  readonly scoreClear?: true;
  readonly itemOnly?: true;
  readonly themePicturesCleared?: boolean;
  readonly item?: LiveItem | null;
  readonly layers: LiveLayers;
  readonly clearedAt: number;
  readonly audioClearedAt?: number;
  readonly clearedMessageIds?: readonly MessageId[];
  readonly stageMessage?: string;
}

/** The live state with the one level of undo kept beside it. */
export interface LiveHistory {
  readonly state: LiveState;
  /**
   * The last clear, while it can still be undone. Undo has one level, and new
   * content ends it, so an undo never covers something new
   * (docs/spec/03-output.md, undo).
   */
  readonly undo: UndoEntry | null;
  readonly clearSnapshots?: Readonly<Partial<Record<ClearTarget, UndoEntry>>>;
  readonly stoppedItem?: UndoEntry | null;
}

/**
 * The history a launch starts with: the restored state without its last 매크로,
 * with the clear toggles, clear effects and item restore reset, and nothing to
 * undo.
 */
export function initialHistory(state: LiveState): LiveHistory {
  const {lastMacroId: _lastMacroId, ...restored} = state;
  const sessionState = state.lastMacroId === undefined ? state : restored;
  return {
    state:
      sessionState.clearToggles?.length ||
      sessionState.clearEffects?.length ||
      sessionState.canRestoreItem
        ? {
            ...sessionState,
            ...(sessionState.clearToggles?.length ? {clearToggles: []} : {}),
            ...(sessionState.clearEffects?.length ? {clearEffects: []} : {}),
            ...(sessionState.canRestoreItem ? {canRestoreItem: false} : {}),
          }
        : sessionState,
    undo: null,
  };
}

/** The history with new layers, the next version, and the given undo entry. */
export function withLayers(
  history: LiveHistory,
  layers: LiveLayers,
  undo: UndoEntry | null,
): LiveHistory {
  const version = history.state.version + 1;
  const canUndo = undo !== null;
  return {
    ...history,
    state: retainClearEffects({...history.state, version, layers, canUndo}),
    undo,
  };
}

/** Keeps the media part of a picture clear with the current other layers. */
export function mediaPictureUndo(
  saved: UndoEntry,
  layers: LiveLayers,
): UndoEntry {
  return {
    layers: {...layers, media: saved.layers.media},
    clearedAt: saved.clearedAt,
    themePicturesCleared: false,
  };
}

/** Changes picture visibility and drops an obsolete outgoing fade. */
export function withThemePicturesCleared(
  history: LiveHistory,
  cleared: boolean,
): LiveHistory {
  if ((history.state.themePicturesCleared ?? false) === cleared) return history;
  return {
    ...history,
    state: retainClearEffects({
      ...history.state,
      themePicturesCleared: cleared,
      version: history.state.version + 1,
    }),
  };
}

/** A new background ends the picture clear and its captured undo. */
export function endThemePictureClear(history: LiveHistory): LiveHistory {
  if (history.state.themePicturesCleared !== true) return history;
  const shown = withThemePicturesCleared(history, false);
  return resetClearToggles(withLayers(shown, shown.state.layers, null));
}

/** Attaches at most one captured clear per key and publishes its restore state. */
export function withClearSnapshots(
  history: LiveHistory,
  clearSnapshots: NonNullable<LiveHistory['clearSnapshots']>,
): LiveHistory {
  const targets: readonly ClearTarget[] = ['all', ...layerKinds];
  return {
    ...history,
    clearSnapshots,
    state: {
      ...history.state,
      clearToggles: targets.filter(
        target => clearSnapshots[target] !== undefined,
      ),
    },
  };
}

/** New output content invalidates every clear key's captured picture. */
export function resetClearToggles(history: LiveHistory): LiveHistory {
  const reset = history.state.clearToggles?.length
    ? withClearSnapshots(history, {})
    : history;
  return reset.stoppedItem == null && !reset.state.canRestoreItem
    ? reset
    : {
        ...reset,
        stoppedItem: null,
        ...(reset.undo?.itemOnly ? {undo: null} : {}),
        state: {
          ...reset.state,
          canRestoreItem: false,
          ...(reset.undo?.itemOnly ? {canUndo: false} : {}),
        },
      };
}

/**
 * Puts new content on one layer, which ends the undo. The same value again
 * returns the same history, so callers can skip the broadcast.
 */
export function setLayer<K extends LayerKind>(
  history: LiveHistory,
  kind: K,
  value: LiveLayers[K],
): LiveHistory {
  const changed = updateLayer(history, kind, value);
  return changed === history || value === null
    ? changed
    : resetClearToggles(changed);
}

/** Updates transport or retained content without invalidating clear captures. */
export function updateLayer<K extends LayerKind>(
  history: LiveHistory,
  kind: K,
  value: LiveLayers[K],
): LiveHistory {
  if (history.state.layers[kind] === value) return history;
  const layers = {...history.state.layers, [kind]: value};
  return withLayers(history, layers, null);
}
