import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {broadcastSettingsSchema} from './youtube';

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(256));
const savedBroadcast = payloadObject({
  broadcastId: id,
  serviceId: id,
  streamId: id,
  bound: v.boolean(),
});
/** The durable identity of an active broadcast and its bound stream. */
export type SavedYoutubeBroadcast = v.InferOutput<typeof savedBroadcast>;
/** Checks an active broadcast restored from disk. */
export function parseSavedYoutubeBroadcast(value: unknown) {
  return parsePayload(savedBroadcast, value);
}
const text = v.pipe(v.string(), v.maxLength(5000));
const command = v.union([
  payloadObject({kind: v.literal('signIn'), clientId: id, clientSecret: id}),
  payloadObject({kind: v.literal('signOut')}),
  payloadObject({kind: v.literal('listStreams')}),
  payloadObject({kind: v.literal('pickStream'), streamId: id}),
  payloadObject({
    kind: v.literal('create'),
    serviceId: id,
    settings: broadcastSettingsSchema,
  }),
  payloadObject({
    kind: v.literal('update'),
    title: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    description: text,
    privacy: v.picklist(['public', 'unlisted', 'private']),
  }),
  payloadObject({kind: v.literal('start')}),
  payloadObject({kind: v.literal('test')}),
  payloadObject({kind: v.literal('stop')}),
]);
const state = payloadObject({
  signedIn: v.boolean(),
  channel: v.optional(v.pipe(v.string(), v.maxLength(256))),
  streams: v.pipe(
    v.array(payloadObject({id, title: v.pipe(v.string(), v.maxLength(256))})),
    v.maxLength(500),
  ),
  streamId: v.optional(id),
  serviceId: v.optional(id),
  broadcastId: v.optional(id),
  title: v.optional(v.pipe(v.string(), v.maxLength(100))),
  description: v.optional(text),
  privacy: v.optional(v.picklist(['public', 'unlisted', 'private'])),
  link: v.optional(v.pipe(v.string(), v.maxLength(512))),
  lifecycle: v.optional(
    v.picklist(['created', 'ready', 'testing', 'live', 'complete']),
  ),
  health: v.picklist(['good', 'ok', 'bad', 'noData']),
  reason: v.optional(v.pipe(v.string(), v.maxLength(240))),
});
const reply = payloadObject({
  ok: v.boolean(),
  state,
  reason: v.optional(v.pipe(v.string(), v.maxLength(240))),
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
