import * as v from 'valibot';
import {translationIdSchema} from '../common/ids';
import {payloadObject, parsePayload} from '../common/payload';
import {positiveInteger, nonBlankText} from '../common/primitives';
import {BIBLE_LOOKUP_LIMITS, bibleVerseTextSchema} from './bibleLookup';

export const BIBLE_SEARCH_LIMIT = 200;
const input = v.pipe(v.string(), v.maxLength(BIBLE_LOOKUP_LIMITS.input));
const translation = v.pipe(
  translationIdSchema,
  v.maxLength(BIBLE_LOOKUP_LIMITS.translationId),
);
const request = payloadObject({
  input,
  translation,
  warm: v.exactOptional(v.literal(true)),
  limit: v.pipe(positiveInteger, v.maxValue(BIBLE_SEARCH_LIMIT)),
});
const hit = payloadObject({
  ref: v.pipe(nonBlankText, v.maxLength(BIBLE_LOOKUP_LIMITS.input)),
  text: bibleVerseTextSchema,
});
const reply = payloadObject({
  input,
  translation,
  count: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.maxValue(BIBLE_LOOKUP_LIMITS.verses),
  ),
  hits: v.pipe(v.array(hit), v.maxLength(BIBLE_SEARCH_LIMIT)),
});
export type BibleSearchRequest = Readonly<v.InferOutput<typeof request>>;
export type BibleSearchReply = Readonly<v.InferOutput<typeof reply>>;
export type BibleSearchHit = Readonly<v.InferOutput<typeof hit>>;

export function parseBibleSearchRequest(value: unknown) {
  return parsePayload(request, value);
}

export function parseBibleSearchReply(
  sent: BibleSearchRequest,
  value: unknown,
) {
  const parsed = parsePayload(reply, value);
  if (!parsed.ok) return parsed;
  const {input, translation, count, hits} = parsed.value;
  if (
    input !== sent.input ||
    translation !== sent.translation ||
    hits.length !== Math.min(sent.limit, count)
  ) {
    return {
      ok: false,
      error: {
        field: 'hits',
        message: 'Search reply does not match the request',
      },
    } as const;
  }
  return parsed;
}
