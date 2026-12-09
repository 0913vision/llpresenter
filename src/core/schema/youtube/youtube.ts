import * as v from 'valibot';
import {parsePayload} from '../common/payload';

export const youtubePrivacySchema = v.picklist([
  'public',
  'unlisted',
  'private',
]);
export const youtubeLatencySchema = v.picklist(['normal', 'low', 'ultraLow']);
export const youtubeLicenseSchema = v.picklist(['youtube', 'creativeCommon']);
export type YoutubeLicense = v.InferOutput<typeof youtubeLicenseSchema>;
export const DEFAULT_YOUTUBE_LICENSE: YoutubeLicense = 'youtube';
export const DEFAULT_YOUTUBE_COMMENTS = true;
export const DEFAULT_UNLIST_REPLAY = false;
export const UNLIST_REPLAY_LABEL = '라이브 스트림 종료 후 다시보기 일부 공개';
export const youtubeCaptionsSchema = v.picklist([
  'closedCaptionsDisabled',
  'closedCaptionsEmbedded',
  'closedCaptionsHttpPost',
]);
export const youtubeLifecycleSchema = v.picklist([
  'created',
  'ready',
  'testStarting',
  'testing',
  'liveStarting',
  'live',
  'complete',
]);
export const youtubeHealthSchema = v.picklist(['good', 'ok', 'bad', 'noData']);
export const YOUTUBE_TITLE_MAX = 100;
export const YOUTUBE_DESCRIPTION_MAX = 5000;

export function isYoutubePrivacy(value: unknown) {
  return v.is(youtubePrivacySchema, value);
}

export function isYoutubeLifecycle(value: unknown) {
  return v.is(youtubeLifecycleSchema, value);
}

export function isYoutubeHealth(value: unknown) {
  return v.is(youtubeHealthSchema, value);
}

export const youtubeCategorySchema = v.pipe(
  v.string(),
  v.regex(/^[1-9][0-9]{0,5}$/),
);
export function parseYoutubeCategory(value: unknown) {
  return parsePayload(youtubeCategorySchema, value);
}
export const broadcastDetailFields = {
  category: youtubeCategorySchema,
  madeForKids: v.boolean(),
  latency: youtubeLatencySchema,
  autoStart: v.boolean(),
  autoStop: v.boolean(),
  dvr: v.boolean(),
  captions: v.exactOptional(youtubeCaptionsSchema),
  embed: v.exactOptional(v.boolean()),
  comments: v.exactOptional(v.boolean()),
  unlistReplay: v.exactOptional(v.boolean()),
  license: v.exactOptional(youtubeLicenseSchema),
};
export const broadcastDetailsSchema = v.object(broadcastDetailFields);
export type BroadcastDetails = v.InferOutput<typeof broadcastDetailsSchema>;
export const DEFAULT_BROADCAST_DETAILS: BroadcastDetails = {
  category: '22',
  madeForKids: false,
  latency: 'normal',
  autoStart: false,
  autoStop: false,
  dvr: true,
  comments: DEFAULT_YOUTUBE_COMMENTS,
  unlistReplay: DEFAULT_UNLIST_REPLAY,
  license: DEFAULT_YOUTUBE_LICENSE,
};

export const YOUTUBE_TITLE_TEMPLATE_MAX = 1000;
export const YOUTUBE_DESCRIPTION_TEMPLATE_MAX = 10000;
export const YOUTUBE_SHARE_TEMPLATE_MAX = 10000;
export const youtubeTemplateFields = {
  title: v.pipe(v.string(), v.maxLength(YOUTUBE_TITLE_TEMPLATE_MAX)),
  description: v.pipe(
    v.string(),
    v.maxLength(YOUTUBE_DESCRIPTION_TEMPLATE_MAX),
  ),
  kakaoMessage: v.optional(
    v.pipe(v.string(), v.maxLength(YOUTUBE_SHARE_TEMPLATE_MAX)),
  ),
  privacy: youtubePrivacySchema,
};
export type YoutubeTemplate = v.InferOutput<
  v.ObjectSchema<typeof youtubeTemplateFields, undefined>
>;
export const EMPTY_YOUTUBE_TEMPLATE: YoutubeTemplate = {
  title: '',
  description: '',
  privacy: 'private',
};

export const broadcastSettingsSchema = v.object({
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(YOUTUBE_TITLE_MAX)),
  description: v.pipe(v.string(), v.maxLength(YOUTUBE_DESCRIPTION_MAX)),
  privacy: youtubePrivacySchema,
  category: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  madeForKids: v.boolean(),
  latency: youtubeLatencySchema,
  autoStart: v.boolean(),
  autoStop: v.boolean(),
  dvr: v.boolean(),
  captions: broadcastDetailFields.captions,
  embed: broadcastDetailFields.embed,
  comments: broadcastDetailFields.comments,
  unlistReplay: broadcastDetailFields.unlistReplay,
  license: broadcastDetailFields.license,
  scheduleTime: v.pipe(v.string(), v.isoTimestamp()),
});

export type BroadcastSettings = v.InferOutput<typeof broadcastSettingsSchema>;

export const broadcastLabels = {
  created: '준비',
  ready: '준비',
  testStarting: '테스트 시작 중',
  testing: '테스트',
  liveStarting: '방송 시작 중',
  live: '라이브',
  complete: '종료',
} as const satisfies Record<
  v.InferOutput<typeof youtubeLifecycleSchema>,
  string
>;

export const streamHealthLabels = {
  good: '좋음',
  ok: '보통',
  bad: '나쁨',
  noData: '신호 없음',
} as const satisfies Record<v.InferOutput<typeof youtubeHealthSchema>, string>;
