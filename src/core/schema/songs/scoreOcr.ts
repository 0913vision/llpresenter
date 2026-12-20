import * as v from 'valibot';
import {POWERPOINT_PICTURE_LIMITS} from './powerpointImport';

export const SCORE_PICTURE_LIMIT = 1600;
export const OCR_BAND_LIMIT = 1000;
const OCR_TEXT_LIMIT = 4000;

const replySchema = v.object({
  available: v.boolean(),
  bands: v.pipe(
    v.array(
      v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(OCR_TEXT_LIMIT))),
        v.maxLength(32),
      ),
    ),
    v.maxLength(OCR_BAND_LIMIT),
  ),
});

export type ScoreOcrReply = v.InferOutput<typeof replySchema>;

/** Reads a bounded Unicode reply, checking that every requested band has an answer. */
export function parseScoreOcrReply(
  text: string,
  expected: number,
): ScoreOcrReply {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/u, ''));
  const checked = v.safeParse(replySchema, value);
  if (
    !checked.success ||
    (checked.output.available
      ? checked.output.bands.length !== expected
      : checked.output.bands.length !== 0)
  ) {
    throw new Error('Invalid score OCR reply');
  }
  return checked.output;
}

const groupsSchema = v.pipe(
  v.array(
    v.object({
      number: v.pipe(v.number(), v.integer(), v.minValue(1)),
      pictures: v.pipe(
        v.array(v.pipe(v.string(), v.regex(/^picture-\d+$/u))),
        v.maxLength(SCORE_PICTURE_LIMIT),
      ),
    }),
  ),
  v.maxLength(POWERPOINT_PICTURE_LIMITS.count),
  v.check(
    groups =>
      new Set(groups.map(group => group.number)).size === groups.length &&
      groups.reduce((total, group) => total + group.pictures.length, 0) <=
        SCORE_PICTURE_LIMIT,
  ),
);

export function parseScorePictureGroups(value: unknown) {
  const checked = v.safeParse(groupsSchema, value);
  if (!checked.success) throw new Error('Invalid score pictures');
  return checked.output;
}
