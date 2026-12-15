import * as v from 'valibot';
import {parsePayload} from '../common/payload';
import {youtubeCaptionsSchema, youtubeLatencySchema} from './youtube';

const editableContentDetails = v.object({
  monitorStream: v.object({
    enableMonitorStream: v.boolean(),
    broadcastStreamDelayMs: v.optional(v.number()),
  }),
  enableEmbed: v.optional(v.boolean()),
  enableDvr: v.optional(v.boolean()),
  recordFromStart: v.optional(v.boolean()),
  enableClosedCaptions: v.optional(v.boolean()),
  closedCaptionsType: v.optional(youtubeCaptionsSchema),
  enableLowLatency: v.optional(v.boolean()),
  latencyPreference: v.optional(youtubeLatencySchema),
  projection: v.optional(v.picklist(['rectangular', '360', 'mesh'])),
  mesh: v.optional(v.string()),
  enableAutoStart: v.optional(v.boolean()),
  enableAutoStop: v.optional(v.boolean()),
  availabilityConfig: v.optional(v.record(v.string(), v.unknown())),
});

export function parseEditableContentDetails(value: unknown) {
  return parsePayload(editableContentDetails, value);
}

const snippet = v.object({
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  scheduledStartTime: v.optional(v.string()),
  actualStartTime: v.optional(v.string()),
  channelId: v.optional(v.string()),
  assignable: v.optional(v.boolean()),
  scheduledEndTime: v.optional(v.string()),
  categoryId: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  defaultLanguage: v.optional(v.string()),
  defaultAudioLanguage: v.optional(v.string()),
});
const status = v.object({
  privacyStatus: v.optional(v.string()),
  lifeCycleStatus: v.optional(v.string()),
  streamStatus: v.optional(v.string()),
  healthStatus: v.optional(v.object({status: v.optional(v.string())})),
  license: v.optional(v.string()),
  publishAt: v.optional(v.string()),
  embeddable: v.optional(v.boolean()),
  publicStatsViewable: v.optional(v.boolean()),
  selfDeclaredMadeForKids: v.optional(v.boolean()),
});
const ingestionValue = v.pipe(v.string(), v.minLength(1), v.maxLength(4096));
const item = v.object({
  id: v.string(),
  snippet: v.optional(snippet),
  status: v.optional(status),
  contentDetails: v.optional(v.record(v.string(), v.unknown())),
  cdn: v.optional(
    v.object({
      ingestionInfo: v.optional(
        v.object({
          streamName: v.optional(ingestionValue),
          ingestionAddress: v.optional(ingestionValue),
        }),
      ),
    }),
  ),
});
export const youtubeItemSchema = item;
export type YoutubeItem = v.InferOutput<typeof item>;
const response = v.object({
  items: v.optional(v.array(item)),
  nextPageToken: v.optional(v.string()),
  id: v.optional(v.string()),
  snippet: v.optional(snippet),
  status: v.optional(status),
  contentDetails: v.optional(v.record(v.string(), v.unknown())),
  error: v.optional(
    v.object({
      errors: v.optional(
        v.array(
          v.object({
            reason: v.optional(v.string()),
            domain: v.fallback(v.optional(v.string()), undefined),
          }),
        ),
      ),
    }),
  ),
});
export function parseYoutubeResponse(value: unknown) {
  return parsePayload(response, value);
}
const token = v.object({
  access_token: v.optional(v.string()),
  refresh_token: v.optional(v.string()),
  expires_in: v.optional(v.number()),
});
export function parseYoutubeToken(value: unknown) {
  return parsePayload(token, value);
}
