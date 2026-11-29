import {
  isYoutubeLifecycle,
  isYoutubePrivacy,
  YOUTUBE_DESCRIPTION_MAX,
  YOUTUBE_TITLE_MAX,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import type {YoutubeItem} from '@core/schema/youtube/youtubeResponse';

type PolledBroadcast = Pick<
  YoutubeState,
  'title' | 'description' | 'privacy' | 'lifecycle'
>;

/** Returns the fields a polled broadcast can supply, omitting unknown values. */
export function broadcastState(
  broadcast: YoutubeItem | undefined,
): PolledBroadcast {
  const fields: PolledBroadcast = {};
  const title = broadcast?.snippet?.title;
  const description = broadcast?.snippet?.description;
  const privacy = broadcast?.status?.privacyStatus;
  const lifecycle = broadcast?.status?.lifeCycleStatus;
  if (title !== undefined) fields.title = title.slice(0, YOUTUBE_TITLE_MAX);
  if (description !== undefined) {
    fields.description = description.slice(0, YOUTUBE_DESCRIPTION_MAX);
  }
  if (isYoutubePrivacy(privacy)) fields.privacy = privacy;
  if (isYoutubeLifecycle(lifecycle)) fields.lifecycle = lifecycle;
  return fields;
}
