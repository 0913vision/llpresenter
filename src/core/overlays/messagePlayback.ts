import type {MessageLayer} from '@core/schema/live/live';
import type {MessageTemplateId, ScreenId} from '@core/schema/common/ids';
import {MAX_ACTIVE_MESSAGES} from '@core/schema/live/overlayState';

/** The message routed to a screen, including older single-message layers. */
export function messageTextForScreen(
  layer: MessageLayer | null,
  id: ScreenId | undefined,
): string | null {
  if (layer?.items === undefined) return layer?.text ?? null;
  return (
    (id === undefined
      ? undefined
      : layer.items
          .slice(0, MAX_ACTIVE_MESSAGES)
          .findLast(
            item =>
              (item.targets === 'all' || item.targets.includes(id)) &&
              !item.excludedTargets.includes(id),
          )
    )?.text ?? null
  );
}

/**
 * One message on screen. `expiresAt` is an epoch time in ms, or null when it
 * stays until cleared.
 */
export interface MessagePlaybackItem {
  readonly messageId: string;
  readonly templateId?: MessageTemplateId;
  readonly text: string;
  readonly expiresAt: number | null;
}

/** The active messages, retaining support for older single-message layers. */
export function liveMessages(
  layer: MessageLayer | null | undefined,
  now: number,
): readonly MessagePlaybackItem[] {
  if (layer == null) return [];
  if (!layer.items?.length) return [{...layer, expiresAt: null}];
  return layer.items.filter(
    item => item.expiresAt === null || item.expiresAt > now,
  );
}

/** The time left as `m:ss`, or undefined when the message never expires. */
export function messageTimeLeft(
  expiresAt: number | null,
  now: number,
): string | undefined {
  if (expiresAt === null) return undefined;
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
