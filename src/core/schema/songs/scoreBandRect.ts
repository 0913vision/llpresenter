import * as v from 'valibot';
import {jsonObject} from '../common/primitives';

export const SCORE_BAND_RECT_LIMIT = 1000;

const fraction = v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1));
const positiveFraction = v.pipe(fraction, v.minValue(Number.EPSILON));

/** A nonempty rectangle within an exported slide, in fractions of its size. */
export const scoreBandRectSchema = v.pipe(
  jsonObject({
    x: fraction,
    y: fraction,
    width: positiveFraction,
    height: positiveFraction,
  }),
  v.check(
    rect => rect.x + rect.width <= 1 && rect.y + rect.height <= 1,
    'Expected a rectangle inside the slide',
  ),
);

export type ScoreBandRect = Readonly<v.InferOutput<typeof scoreBandRectSchema>>;

export const scoreBandRectsSchema = v.pipe(
  v.array(v.nullable(scoreBandRectSchema)),
  v.maxLength(SCORE_BAND_RECT_LIMIT),
);
