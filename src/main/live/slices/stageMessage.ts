import {defineSlice, type SliceContext} from '../slice';
import {resetClearToggles, withLayers, type LiveHistory} from '../history';
import {
  messageLayer,
  routedMessages,
  withoutMessageTargets,
} from '../overlays/messageLayer';
import {messageTextForScreen} from '@core/overlays';

function replaceStageTargets(
  history: LiveHistory,
  context: SliceContext,
): LiveHistory {
  const document = context.settings?.get('screens');
  if (document?.name !== 'screens') return history;
  const screens = document.value.screens.map(screen => screen.id);
  const stage = document.value.screens
    .filter(screen => screen.kind === 'stage')
    .map(screen => screen.id);
  const {layers} = history.state;
  const current = layers.message;
  const saved = history.undo?.layers.message ?? null;
  const endsUndo =
    saved !== null &&
    stage.some(id => messageTextForScreen(saved, id) !== null);
  if (
    current === null ||
    !stage.some(id => messageTextForScreen(current, id) !== null)
  ) {
    return endsUndo ? withLayers(history, layers, null) : history;
  }
  const items = routedMessages(current, screens, context);
  const message = messageLayer(
    items.flatMap(item => withoutMessageTargets(item, screens, stage)),
  );
  return withLayers(history, {...layers, message}, null);
}

/**
 * The slice of the `stage.message.set` command, which shows or clears the 무대
 * message.
 */
export const stageMessageSlice = defineSlice({
  commands: ['stage.message.set'],
  initial: {},
  reduce: (history, {text}, context) => {
    const version = history.state.version + 1;
    const replaced =
      text === null ? history : replaceStageTargets(history, context);
    if (
      (replaced.state.stageMessage ?? null) === text &&
      replaced === history
    ) {
      return history;
    }
    history = text === null ? replaced : resetClearToggles(replaced);
    const endsUndo = history.undo?.stageMessage !== undefined;
    return {
      ...history,
      undo: endsUndo ? null : history.undo,
      state: {
        ...history.state,
        stageMessage: text,
        canUndo: endsUndo ? false : history.state.canUndo,
        version,
      },
    };
  },
});
