import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {NAME_LIMIT, timestamp} from '../common/primitives';
import {
  broadcastDetailFields,
  broadcastSettingsSchema,
  youtubeHealthSchema,
  youtubeLifecycleSchema,
  youtubePrivacySchema,
  YOUTUBE_DESCRIPTION_MAX,
  YOUTUBE_TITLE_MAX,
} from './youtube';

export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
export const YOUTUBE_MINE_STREAM_LIMIT = 500;
export const YOUTUBE_RECENT_STREAM_LIMIT = 10;
export const YOUTUBE_STREAM_TITLE_LIMIT = 256;
export const YOUTUBE_BROADCAST_PAGE_LIMIT = 10;
export const YOUTUBE_BROADCAST_PAGE_SIZE = 50;
export const youtubeStreamNameSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(YOUTUBE_STREAM_TITLE_LIMIT),
);
const thumbnailName = v.pipe(v.string(), v.minLength(1), v.maxLength(255));
const categoryName = v.pipe(v.string(), v.minLength(1), v.maxLength(256));
const thumbnail = payloadObject({
  name: thumbnailName,
  mime: v.picklist(['image/jpeg', 'image/png']),
  data: v.pipe(
    v.string(),
    v.minLength(4),
    v.maxLength(4 * Math.ceil(THUMBNAIL_MAX_BYTES / 3)),
    v.regex(/^[A-Za-z0-9+/]+={0,2}$/),
  ),
});
export type YoutubeThumbnail = v.InferOutput<typeof thumbnail>;
const preferences = payloadObject({
  ...broadcastDetailFields,
  categoryName: v.optional(categoryName),
  thumbnail: v.optional(thumbnail),
});
export type YoutubePreferences = v.InferOutput<typeof preferences>;
export function parseYoutubePreferences(value: unknown) {
  return parsePayload(preferences, value);
}

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(256));
const studioId = v.pipe(id, v.regex(/^[A-Za-z0-9_-]+$/u));
const verifiedSwitch = payloadObject({
  status: v.picklist(['on', 'off']),
  verifiedAt: timestamp,
});
const verifiedComments = payloadObject({
  status: v.picklist(['on', 'off', 'paused']),
  verifiedAt: timestamp,
});
const savedStudio = payloadObject({
  broadcastId: id,
  studioChat: v.exactOptional(verifiedSwitch),
  studioComments: v.exactOptional(verifiedComments),
  studioReplay: v.exactOptional(verifiedSwitch),
});
const savedBroadcast = payloadObject({
  broadcastId: id,
  serviceId: id,
  streamId: id,
  bound: v.boolean(),
  createdAt: v.exactOptional(timestamp),
  studio: v.exactOptional(savedStudio),
});
/** The durable identity of an active broadcast and its bound stream. */
export type SavedYoutubeBroadcast = v.InferOutput<typeof savedBroadcast>;
/** Checks an active broadcast restored from disk. */
export function parseSavedYoutubeBroadcast(value: unknown) {
  const parsed = parsePayload(savedBroadcast, value);
  if (
    parsed.ok &&
    parsed.value.studio &&
    parsed.value.studio.broadcastId !== parsed.value.broadcastId
  ) {
    delete parsed.value.studio;
  }
  return parsed;
}
const text = v.pipe(v.string(), v.maxLength(YOUTUBE_DESCRIPTION_MAX));
const title = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(YOUTUBE_TITLE_MAX),
);
const broadcastChoice = payloadObject({
  id: studioId,
  title: v.pipe(v.string(), v.maxLength(YOUTUBE_TITLE_MAX)),
  privacy: youtubePrivacySchema,
  scheduledStart: v.exactOptional(timestamp),
  status: v.picklist(['upcoming', 'active']),
});
export type YoutubeBroadcastChoice = v.InferOutput<typeof broadcastChoice>;
export function parseYoutubeBroadcastChoice(value: unknown) {
  return parsePayload(broadcastChoice, value);
}
const detailChanges = v.pipe(
  payloadObject({
    category: v.exactOptional(broadcastDetailFields.category),
    madeForKids: v.exactOptional(broadcastDetailFields.madeForKids),
    latency: v.exactOptional(broadcastDetailFields.latency),
    autoStart: v.exactOptional(broadcastDetailFields.autoStart),
    autoStop: v.exactOptional(broadcastDetailFields.autoStop),
    dvr: v.exactOptional(broadcastDetailFields.dvr),
    captions: broadcastDetailFields.captions,
    embed: broadcastDetailFields.embed,
    comments: broadcastDetailFields.comments,
    unlistReplay: broadcastDetailFields.unlistReplay,
    license: broadcastDetailFields.license,
  }),
  v.check(
    value => Object.keys(value).length > 0,
    'Choose a broadcast detail to save',
  ),
);
const command = v.union([
  payloadObject({kind: v.literal('signIn'), clientId: id, clientSecret: id}),
  payloadObject({kind: v.literal('signOut')}),
  payloadObject({
    kind: v.literal('listStreams'),
    refresh: v.optional(v.boolean()),
  }),
  payloadObject({kind: v.literal('listCategories')}),
  payloadObject({kind: v.literal('listBroadcasts')}),
  payloadObject({
    kind: v.literal('attachBroadcast'),
    broadcastId: studioId,
    serviceId: id,
  }),
  payloadObject({kind: v.literal('pickStream'), streamId: id}),
  payloadObject({
    kind: v.literal('copyStream'),
    field: v.picklist(['key', 'server']),
  }),
  payloadObject({
    kind: v.literal('saveDetails'),
    details: detailChanges,
  }),
  payloadObject({
    kind: v.literal('saveThumbnail'),
    thumbnail: v.nullable(thumbnail),
  }),
  v.pipe(
    payloadObject({
      kind: v.literal('saveBroadcastOptions'),
      broadcastId: v.nullable(id),
      details: v.exactOptional(detailChanges),
      thumbnail: v.exactOptional(v.nullable(thumbnail)),
    }),
    v.check(
      value => value.details !== undefined || value.thumbnail !== undefined,
      'Choose a broadcast option to save',
    ),
  ),
  payloadObject({
    kind: v.literal('create'),
    serviceId: id,
    settings: broadcastSettingsSchema,
    directStart: v.optional(v.boolean()),
  }),
  payloadObject({
    kind: v.literal('update'),
    title,
    description: text,
    privacy: youtubePrivacySchema,
  }),
  payloadObject({
    kind: v.literal('updateBroadcast'),
    broadcastId: id,
    title,
    description: text,
    privacy: youtubePrivacySchema,
  }),
  payloadObject({
    kind: v.literal('updatePrivacy'),
    broadcastId: id,
    privacy: youtubePrivacySchema,
  }),
  payloadObject({kind: v.literal('start')}),
  payloadObject({kind: v.literal('cancelStart'), broadcastId: id}),
  payloadObject({kind: v.literal('test')}),
  payloadObject({kind: v.literal('stop')}),
  payloadObject({
    kind: v.literal('transitionBroadcast'),
    broadcastId: id,
    action: v.picklist(['start', 'stop']),
  }),
  payloadObject({kind: v.literal('deleteBroadcast'), broadcastId: id}),
  payloadObject({
    kind: v.literal('openStudio'),
    broadcastId: studioId,
  }),
  payloadObject({kind: v.literal('signInStudio')}),
  payloadObject({kind: v.literal('signOutStudio')}),
  payloadObject({
    kind: v.literal('disableStudioChat'),
    broadcastId: studioId,
  }),
]);
const studioAccount = v.picklist([
  'unknown',
  'signed-out',
  'signing-in',
  'signed-in',
]);
const studioChatStep = v.picklist([
  'browser',
  'load',
  'edit',
  'customize',
  'chat',
  'details',
  'comments',
  'replay',
  'save',
  'reload',
  'verify',
]);
const studioPending = payloadObject({
  status: v.literal('pending'),
  step: v.exactOptional(studioChatStep),
});
const studioChat = v.union([
  studioPending,
  payloadObject({status: v.picklist(['on', 'off', 'signed-out'])}),
  payloadObject({status: v.literal('failed'), step: studioChatStep}),
]);
const studioComments = v.union([
  studioPending,
  payloadObject({status: v.picklist(['on', 'off', 'signed-out'])}),
  payloadObject({status: v.literal('failed'), step: studioChatStep}),
]);
const studioCommentState = v.union([
  studioPending,
  payloadObject({status: v.picklist(['on', 'off', 'paused', 'signed-out'])}),
  payloadObject({status: v.literal('failed'), step: studioChatStep}),
]);
export type StudioAccount = v.InferOutput<typeof studioAccount>;
export type StudioChatStep = v.InferOutput<typeof studioChatStep>;
const youtubeWork = payloadObject({
  id: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  phase: v.picklist(['running', 'done', 'failed']),
});
const youtubeJobs = payloadObject({
  broadcastSetup: v.exactOptional(youtubeWork),
  broadcastStart: v.exactOptional(youtubeWork),
  broadcastStop: v.exactOptional(youtubeWork),
  studioSignIn: v.exactOptional(youtubeWork),
  signIn: v.exactOptional(youtubeWork),
});
export type YoutubeWork = v.InferOutput<typeof youtubeWork>;
export type YoutubeWorkKind = keyof v.InferOutput<typeof youtubeJobs>;
const state = payloadObject({
  signedIn: v.boolean(),
  studioAccount: v.optional(studioAccount),
  studioChat: v.optional(studioChat),
  studioComments: v.optional(studioCommentState),
  studioReplay: v.optional(studioComments),
  work: v.exactOptional(youtubeJobs),
  channel: v.optional(v.pipe(v.string(), v.maxLength(256))),
  streams: v.pipe(
    v.array(payloadObject({id, title: v.pipe(v.string(), v.maxLength(256))})),
    v.maxLength(YOUTUBE_MINE_STREAM_LIMIT + YOUTUBE_RECENT_STREAM_LIMIT),
  ),
  streamId: v.optional(id),
  streamName: v.optional(youtubeStreamNameSchema),
  serviceId: v.optional(id),
  serviceName: v.exactOptional(v.pipe(v.string(), v.maxLength(NAME_LIMIT))),
  broadcastId: v.optional(id),
  title: v.optional(v.pipe(v.string(), v.maxLength(YOUTUBE_TITLE_MAX))),
  description: v.optional(text),
  privacy: v.optional(youtubePrivacySchema),
  link: v.optional(v.pipe(v.string(), v.maxLength(512))),
  lifecycle: v.optional(youtubeLifecycleSchema),
  scheduledStart: v.optional(timestamp),
  health: youtubeHealthSchema,
  signalActive: v.optional(v.boolean()),
  startArmed: v.optional(v.boolean()),
  quotaResetAt: v.exactOptional(
    v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(8.64e15)),
  ),
  reason: v.optional(v.pipe(v.string(), v.maxLength(240))),
  details: v.optional(payloadObject(broadcastDetailFields)),
  categoryName: v.optional(categoryName),
  thumbnailName: v.optional(thumbnailName),
  clientId: v.optional(id),
  categories: v.optional(
    v.pipe(
      v.array(
        payloadObject({
          id: broadcastDetailFields.category,
          title: categoryName,
        }),
      ),
      v.maxLength(100),
    ),
  ),
});
const reply = payloadObject({
  ok: v.boolean(),
  state,
  reason: v.optional(v.pipe(v.string(), v.maxLength(240))),
  thumbnailSaved: v.optional(v.literal(true)),
  broadcasts: v.exactOptional(
    v.pipe(
      v.array(broadcastChoice),
      v.maxLength(
        2 * YOUTUBE_BROADCAST_PAGE_LIMIT * YOUTUBE_BROADCAST_PAGE_SIZE,
      ),
    ),
  ),
});

export type YoutubeCommand = v.InferOutput<typeof command>;
export type YoutubeState = v.InferOutput<typeof state>;
export type YoutubeReply = v.InferOutput<typeof reply>;
export function parseYoutubeCommand(value: unknown) {
  return parsePayload(command, value);
}
export function parseYoutubeState(value: unknown) {
  return parsePayload(state, value);
}
export function parseYoutubeReply(value: unknown) {
  return parsePayload(reply, value);
}
