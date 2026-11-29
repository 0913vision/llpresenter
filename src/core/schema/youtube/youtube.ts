import * as v from 'valibot';

export const broadcastSettingsSchema = v.object({
  title: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  description: v.pipe(v.string(), v.maxLength(5000)),
  privacy: v.picklist(['public', 'unlisted', 'private']),
  category: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  madeForKids: v.boolean(),
  latency: v.picklist(['normal', 'low', 'ultraLow']),
  autoStart: v.boolean(),
  autoStop: v.boolean(),
  dvr: v.boolean(),
  scheduleTime: v.pipe(v.string(), v.isoTimestamp()),
});

export type BroadcastSettings = v.InferOutput<typeof broadcastSettingsSchema>;

export const broadcastLabels = {
  created: '준비',
  ready: '준비',
  testing: '테스트',
  live: '라이브',
  complete: '종료',
} as const;

export const streamHealthLabels = {
  good: '좋음',
  ok: '보통',
  bad: '나쁨',
  noData: '신호 없음',
} as const;
