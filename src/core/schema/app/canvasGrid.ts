import * as v from 'valibot';
import {jsonObject} from '../common/primitives';

export const CANVAS_GRID_SPACING = {min: 5, max: 50} as const;

/** App-wide grid settings. The interval is a percentage of the canvas width. */
export const canvasGridSchema = jsonObject({
  show: v.boolean(),
  snap: v.boolean(),
  spacingPercent: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(CANVAS_GRID_SPACING.min),
    v.maxValue(CANVAS_GRID_SPACING.max),
  ),
});

export type CanvasGrid = Readonly<v.InferOutput<typeof canvasGridSchema>>;

export const CANVAS_GRID: CanvasGrid = {
  show: false,
  snap: false,
  spacingPercent: 10,
};
