import type {MessageLayer} from '@core/schema/live/live';
import type {ActiveMessage} from '@core/schema/live/overlayState';
import type {MessageId, ScreenId} from '@core/schema/common/ids';

/** Returns routed messages, converting an older single message as needed. */
export function routedMessages(
  layer: MessageLayer | null,
  screens: readonly ScreenId[],
  clock: {
    readonly now: number;
    readonly nextMessageId?: (() => MessageId) | undefined;
  },
): readonly ActiveMessage[] {
  if (layer === null) return [];
  if (layer.items !== undefined) return layer.items;
  if (clock.nextMessageId === undefined) {
    throw new Error('Message id provider is unavailable');
  }
  return [
    {
      messageId: clock.nextMessageId(),
      text: layer.text,
      targets: screens,
      excludedTargets: [],
      startedAt: clock.now,
      expiresAt: null,
    },
  ];
}

/** Removes the replaced screens from an active message, or drops it entirely. */
export function withoutMessageTargets(
  item: ActiveMessage,
  screens: readonly ScreenId[],
  targets: readonly ScreenId[],
): readonly ActiveMessage[] {
  const available = item.targets === 'all' ? screens : item.targets;
  const remaining = available.filter(
    id => !targets.includes(id) && !item.excludedTargets.includes(id),
  );
  if (remaining.length === 0) return [];
  return [{...item, targets: remaining, excludedTargets: []}];
}

/**
 * The message layer of the shown messages, led by the first one, or `null` when
 * none is shown.
 */
export function messageLayer(
  items: readonly ActiveMessage[],
): MessageLayer | null {
  const first = items[0];
  return first === undefined
    ? null
    : {messageId: first.messageId, text: first.text, items};
}
