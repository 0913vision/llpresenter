import type {MessageLayer} from '@core/schema/live/live';
import {
  parseActiveMessages,
  type ActiveMessage,
} from '@core/schema/live/overlayState';
import type {ScreenId} from '@core/schema/common/ids';
import {MissingLiveTargetError} from '../commandErrors';
import {setLayer, withLayers, type LiveHistory} from '../history';
import {
  messageLayer,
  routedMessages,
  withoutMessageTargets,
} from '../overlays/messageLayer';
import {defineSlice, type CommandOf, type SliceContext} from '../slice';

function targetsFor(
  command: CommandOf<'message.send'>,
  context: SliceContext,
): {
  readonly targets: readonly ScreenId[];
  readonly screens: readonly ScreenId[];
  readonly stage: readonly ScreenId[];
} {
  const document = context.settings?.get('screens');
  if (document?.name !== 'screens') {
    throw new Error('Screen settings are unavailable');
  }
  const screens = document.value.screens.map(screen => screen.id);
  const stage = document.value.screens
    .filter(screen => screen.kind === 'stage')
    .map(screen => screen.id);
  if (command.targets === 'all') return {targets: screens, screens, stage};
  for (const id of command.targets) {
    if (!screens.includes(id)) {
      throw new MissingLiveTargetError({kind: 'screen', id});
    }
  }
  return {targets: command.targets, screens, stage};
}

function send(
  history: LiveHistory,
  command: CommandOf<'message.send'>,
  context: SliceContext,
): LiveHistory {
  const {targets, screens, stage} = targetsFor(command, context);
  if (targets.length === 0) return history;
  if (context.nextMessageId === undefined) {
    throw new Error('Message id provider is unavailable');
  }
  const previous = routedMessages(
    history.state.layers.message,
    screens,
    context,
  );
  const retained = previous.flatMap(item =>
    withoutMessageTargets(item, screens, targets),
  );
  const message: ActiveMessage = {
    messageId: context.nextMessageId(),
    ...(command.templateId === undefined
      ? {}
      : {templateId: command.templateId}),
    text: command.text,
    targets,
    excludedTargets: [],
    startedAt: context.now,
    expiresAt:
      command.duration === null ? null : context.now + command.duration * 1000,
  };
  const parsed = parseActiveMessages([...retained, message]);
  if (!parsed.ok) return context.reject(parsed.error);
  const shown = setLayer(history, 'message', messageLayer(parsed.value));
  return shown.state.stageMessage != null &&
    stage.some(id => targets.includes(id))
    ? {...shown, state: {...shown.state, stageMessage: null}}
    : shown;
}

function withoutExpired(
  layer: MessageLayer | null,
  command: CommandOf<'message.expire'>,
): MessageLayer | null {
  if (layer?.items === undefined) return layer;
  const items = layer.items.filter(
    item =>
      item.messageId !== command.messageId ||
      item.expiresAt !== command.expiresAt,
  );
  return items.length === layer.items.length ? layer : messageLayer(items);
}

function expire(
  history: LiveHistory,
  command: CommandOf<'message.expire'>,
  now: number,
): LiveHistory {
  if (now < command.expiresAt) return history;
  const message = withoutExpired(history.state.layers.message, command);
  if (message === history.state.layers.message) return history;
  const undo =
    history.undo === null
      ? null
      : {
          ...history.undo,
          layers: {
            ...history.undo.layers,
            message: withoutExpired(history.undo.layers.message, command),
          },
        };
  return withLayers(history, {...history.state.layers, message}, undo);
}

/** The slice of the `message.send` and `message.expire` commands. */
export const messagesSlice = defineSlice({
  commands: ['message.send', 'message.expire'],
  initial: {},
  reduce: (history, command, context) =>
    command.type === 'message.send'
      ? send(history, command, context)
      : expire(history, command, context.now),
});
