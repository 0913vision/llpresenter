import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

const boundedId = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const requestSchema = v.pipe(
  payloadObject({
    requestId: boundedId,
    kind: v.picklist(['command', 'item', 'service']),
    id: v.exactOptional(boundedId),
    slide: v.exactOptional(
      v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10000)),
    ),
  }),
  v.check(
    request =>
      request.kind === 'service'
        ? request.id === undefined && request.slide === undefined
        : request.id !== undefined &&
          (request.kind === 'item' || request.slide === undefined),
    'Invalid control request',
  ),
);
const serviceItemSchema = payloadObject({
  id: boundedId,
  title: v.pipe(v.string(), v.maxLength(4000)),
  kind: boundedId,
  live: v.boolean(),
});
const replySchema = payloadObject({
  requestId: boundedId,
  result: v.picklist(['ran', 'unknown', 'unavailable']),
  reason: v.exactOptional(v.pipe(v.string(), v.maxLength(4000))),
  items: v.exactOptional(
    v.pipe(v.array(serviceItemSchema), v.maxLength(10000)),
  ),
});

/** One main-to-control request. */
export type RemoteControlRequest = v.InferOutput<typeof requestSchema>;
/** The control window's answer. */
export type RemoteControlReply = v.InferOutput<typeof replySchema>;
/** Checks a request sent to the control window. */
export function parseRemoteControlRequest(value: unknown) {
  return parsePayload(requestSchema, value);
}
/** Checks a reply sent by the control window. */
export function parseRemoteControlReply(value: unknown) {
  return parsePayload(replySchema, value);
}
