import * as v from 'valibot';
import {SCORE_BAND_RECT_LIMIT} from './scoreBandRect';
import {POWERPOINT_PICTURE_LIMITS} from './powerpointImport';

export const SCORE_PICTURE_LIMIT = 1600;
export const OCR_BAND_LIMIT = SCORE_BAND_RECT_LIMIT;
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

const placementCoordinate = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(-100),
  v.maxValue(100),
);
const placementSize = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(Number.EPSILON),
  v.maxValue(100),
);
const placementRect = v.object({
  x: placementCoordinate,
  y: placementCoordinate,
  width: placementSize,
  height: placementSize,
});
const picturePlacementSchema = v.object({
  frame: placementRect,
  crop: placementRect,
});
export type ScorePicturePlacement = Readonly<
  v.InferOutput<typeof picturePlacementSchema>
>;

const groupsSchema = v.pipe(
  v.array(
    v.object({
      number: v.pipe(v.number(), v.integer(), v.minValue(1)),
      placements: v.exactOptional(
        v.pipe(
          v.array(v.nullable(picturePlacementSchema)),
          v.maxLength(SCORE_PICTURE_LIMIT),
        ),
      ),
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
        SCORE_PICTURE_LIMIT &&
      groups.every(
        group =>
          group.placements === undefined ||
          group.placements.length === group.pictures.length,
      ),
  ),
);

export function parseScorePictureGroups(value: unknown) {
  const checked = v.safeParse(groupsSchema, value);
  if (!checked.success) throw new Error('Invalid score pictures');
  return checked.output;
}
