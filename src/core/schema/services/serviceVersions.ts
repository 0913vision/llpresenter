import type {ReadonlyKnown} from '../common/fileFormat';
import * as v from 'valibot';
import {payloadObject, parsePayload} from '../common/payload';
import {NAME_LIMIT} from '../common/primitives';
import {serviceIdSchema} from '../common/ids';
import {serviceSchema, SERVICE_LIMITS} from './service';

export const VERSION_LIMIT = 200;
const key = v.pipe(
  v.string(),
  v.regex(
    /^(?:\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.json|\d{4}-\d\d-\d\d_\d{6})$/,
  ),
);
const request = v.union([
  payloadObject({kind: v.literal('list'), serviceId: serviceIdSchema}),
  payloadObject({kind: v.literal('read'), serviceId: serviceIdSchema, key}),
  payloadObject({kind: v.literal('copy'), serviceId: serviceIdSchema, key}),
]);
const summary = payloadObject({
  key,
  time: v.pipe(v.number(), v.safeInteger()),
  backup: v.boolean(),
  count: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.maxValue(SERVICE_LIMITS.items),
  ),
});
const reply = v.union([
  payloadObject({kind: v.literal('failed')}),
  payloadObject({
    kind: v.literal('list'),
    versions: v.pipe(v.array(summary), v.maxLength(VERSION_LIMIT)),
  }),
  payloadObject({
    kind: v.literal('read'),
    service: serviceSchema,
    copyName: v.pipe(v.string(), v.maxLength(NAME_LIMIT)),
  }),
  payloadObject({kind: v.literal('copy'), id: serviceIdSchema}),
]);
export type VersionSummary = v.InferOutput<typeof summary>;
export type VersionRequest = v.InferOutput<typeof request>;
export type VersionReply = ReadonlyKnown<v.InferOutput<typeof reply>>;
export function parseVersionRequest(value: unknown) {
  return parsePayload(request, value);
}
export function parseVersionReply(value: unknown, sent: VersionRequest) {
  const result = parsePayload(reply, value);
  if (!result.ok) return result;
  const data = result.value;
  if (
    data.kind === 'failed' ||
    (data.kind === sent.kind &&
      (data.kind !== 'read' || data.service.id === sent.serviceId) &&
      (data.kind !== 'copy' || data.id !== sent.serviceId))
  ) {
    return result;
  }
  return {
    ok: false as const,
    error: {field: 'kind', message: 'Unexpected service version reply'},
  };
}
