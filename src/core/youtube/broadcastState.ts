import {
  isYoutubeLifecycle,
  isYoutubePrivacy,
  YOUTUBE_DESCRIPTION_MAX,
  YOUTUBE_TITLE_MAX,
} from '@core/schema/youtube/youtube';
import {
  parseYoutubeBroadcastChoice,
  type YoutubeBroadcastChoice,
  type YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import type {YoutubeItem} from '@core/schema/youtube/youtubeResponse';

type PolledBroadcast = Pick<
  YoutubeState,
  'title' | 'description' | 'privacy' | 'lifecycle' | 'scheduledStart'
>;

/** Whether the tracked broadcast prevents a different service from creating one. */
export function broadcastBlocksService(
  state: YoutubeState,
  serviceId: string,
): boolean {
  return state.serviceId !== serviceId && broadcastInProgress(state);
}

/** Whether the tracked broadcast prevents creating one for this service. */
export function broadcastBlocksCreation(
  state: YoutubeState,
  serviceId: string,
): boolean {
  return (
    broadcastInProgress(state) &&
    (state.serviceId !== serviceId || state.lifecycle !== 'complete')
  );
}

function broadcastInProgress(state: YoutubeState): boolean {
  if (!state.broadcastId) return false;
  return (
    state.startArmed === true ||
    state.work?.broadcastStart?.phase === 'running' ||
    state.work?.broadcastStop?.phase === 'running' ||
    state.lifecycle === 'testStarting' ||
    state.lifecycle === 'testing' ||
    state.lifecycle === 'liveStarting' ||
    state.lifecycle === 'live'
  );
}

/** Returns why the tracked broadcast cannot be deleted. */
export function broadcastDeleteReason(
  lifecycle: YoutubeState['lifecycle'],
): string | undefined {
  switch (lifecycle) {
    case 'created':
    case 'ready':
    case 'complete':
      return undefined;
    case 'testStarting':
    case 'testing':
    case 'liveStarting':
    case 'live':
      return '방송을 먼저 중단하십시오.';
    case undefined:
      return '방송 상태를 확인하십시오.';
  }
}

/** Returns the fields a polled broadcast can supply, omitting unknown values. */
export function broadcastState(
  broadcast: YoutubeItem | undefined,
): PolledBroadcast {
  const fields: PolledBroadcast = {};
  const title = broadcast?.snippet?.title;
  const description = broadcast?.snippet?.description;
  const privacy = broadcast?.status?.privacyStatus;
  const lifecycle = broadcast?.status?.lifeCycleStatus;
  const scheduled = Date.parse(broadcast?.snippet?.scheduledStartTime ?? '');
  if (title !== undefined) fields.title = title.slice(0, YOUTUBE_TITLE_MAX);
  if (description !== undefined) {
    fields.description = description.slice(0, YOUTUBE_DESCRIPTION_MAX);
  }
  if (isYoutubePrivacy(privacy)) fields.privacy = privacy;
  if (isYoutubeLifecycle(lifecycle)) fields.lifecycle = lifecycle;
  if (scheduled > 0) fields.scheduledStart = new Date(scheduled).toISOString();
  return fields;
}

/** Collects current choices, preferring the active reading of a duplicate. */
export function broadcastChoices(
  readings: ReadonlyArray<{
    status: YoutubeBroadcastChoice['status'];
    items: readonly YoutubeItem[];
  }>,
): YoutubeBroadcastChoice[] {
  const choices = new Map<string, YoutubeBroadcastChoice>();
  for (const {status, items} of readings) {
    for (const item of items) {
      const {title, privacy, lifecycle, scheduledStart} = broadcastState(item);
      if (!lifecycle || lifecycle === 'complete') continue;
      const choice = parseYoutubeBroadcastChoice({
        id: item.id,
        title,
        privacy,
        status,
        ...(scheduledStart ? {scheduledStart} : {}),
      });
      if (choice.ok && choices.get(item.id)?.status !== 'active') {
        choices.set(item.id, choice.value);
      }
    }
  }
  return Array.from(choices.values()).sort(
    (a, b) =>
      (b.scheduledStart ? Date.parse(b.scheduledStart) : 0) -
      (a.scheduledStart ? Date.parse(a.scheduledStart) : 0),
  );
}
