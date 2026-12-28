import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {payloadObject, parsePayload} from '../common/payload';
import {songIdSchema} from '../common/ids';
import {VERSION_LIMIT, versionKey, versionSummary} from '../common/versions';
import {SLIDE_LIMITS} from '../slides/slide';
import {songSchema, SONG_SCHEMA_VERSION} from './song';

const request = v.union([
  payloadObject({kind: v.literal('list'), songId: songIdSchema}),
  payloadObject({
    kind: v.literal('read'),
    songId: songIdSchema,
    key: versionKey,
  }),
]);
const reply = v.union([
  payloadObject({kind: v.literal('failed')}),
  payloadObject({
    kind: v.literal('list'),
    versions: v.pipe(
      v.array(versionSummary(SLIDE_LIMITS.slides + 1)),
      v.maxLength(VERSION_LIMIT),
    ),
  }),
  payloadObject({
    kind: v.literal('read'),
    song: v.pipe(
      songSchema,
      v.check(
        song => song.schemaVersion === SONG_SCHEMA_VERSION,
        'Expected a writable song',
      ),
    ),
  }),
]);
export type SongVersionRequest = v.InferOutput<typeof request>;
export type SongVersionReply = ReadonlyKnown<v.InferOutput<typeof reply>>;
export function parseSongVersionRequest(value: unknown) {
  return parsePayload(request, value);
}
export function parseSongVersionReply(
  value: unknown,
  sent: SongVersionRequest,
) {
  const result = parsePayload(reply, value);
  if (!result.ok) return result;
  const data = result.value;
  if (
    data.kind === 'failed' ||
    (data.kind === sent.kind &&
      (data.kind !== 'read' || data.song.id === sent.songId))
  ) {
    return result;
  }
  return {
    ok: false as const,
    error: {field: 'kind', message: 'Unexpected song version reply'},
  };
}
