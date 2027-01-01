import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {payloadObject, parsePayload} from '../common/payload';
import {themeIdSchema} from '../common/ids';
import {VERSION_LIMIT, versionKey, versionSummary} from '../common/versions';
import {themeFileSchema} from './theme';

const request = v.union([
  payloadObject({kind: v.literal('list'), themeId: themeIdSchema}),
  payloadObject({
    kind: v.picklist(['read', 'restore']),
    themeId: themeIdSchema,
    key: versionKey,
  }),
]);
const reply = v.union([
  payloadObject({kind: v.literal('failed')}),
  payloadObject({
    kind: v.literal('list'),
    versions: v.pipe(v.array(versionSummary(1)), v.maxLength(VERSION_LIMIT)),
  }),
  payloadObject({kind: v.literal('read'), theme: themeFileSchema}),
  payloadObject({kind: v.literal('restore')}),
]);
export type ThemeVersionRequest = v.InferOutput<typeof request>;
export type ThemeVersionReply = ReadonlyKnown<v.InferOutput<typeof reply>>;
export function parseThemeVersionRequest(value: unknown) {
  return parsePayload(request, value);
}
export function parseThemeVersionReply(
  value: unknown,
  sent: ThemeVersionRequest,
) {
  const result = parsePayload(reply, value);
  if (!result.ok) return result;
  const data = result.value;
  if (
    data.kind === 'failed' ||
    (data.kind === sent.kind &&
      (data.kind !== 'read' || data.theme.id === sent.themeId))
  ) {
    return result;
  }
  return {
    ok: false as const,
    error: {field: 'kind', message: 'Unexpected theme version reply'},
  };
}
