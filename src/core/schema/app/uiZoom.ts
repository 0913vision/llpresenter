import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {parsePayload, plainObject, type PayloadError} from '../common/payload';

/** The UI zoom range in percent, its step, and its default. */
export const UI_ZOOM = {
  min: 100,
  max: 200,
  step: 10,
  defaultPercent: 100,
} as const;

const PERCENT_PER_FACTOR = 100;

/** The browser zoom factor of a UI zoom in percent, where 1 is 100 percent. */
export function uiZoomFactor(percent: number): number {
  return percent / PERCENT_PER_FACTOR;
}

/** The same range as a browser zoom factor, where 1 is 100 percent. */
export const UI_ZOOM_FACTOR = {
  min: uiZoomFactor(UI_ZOOM.min),
  max: uiZoomFactor(UI_ZOOM.max),
  default: uiZoomFactor(UI_ZOOM.defaultPercent),
} as const;

const uiZoomFactorSchema = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(UI_ZOOM_FACTOR.min),
  v.maxValue(UI_ZOOM_FACTOR.max),
);

/** Checks the actual browser zoom factor without operating system scaling. */
export function parseUiZoomFactor(value: unknown) {
  return parsePayload(uiZoomFactorSchema, value);
}

/** A zoom in percent: a whole number of the range, at a 10-point step. */
export const uiZoomPercentSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(UI_ZOOM.min),
  v.maxValue(UI_ZOOM.max),
  v.check(
    percent => percent % UI_ZOOM.step === 0,
    'Expected a 10-point zoom step',
  ),
);

const uiZoomCommandSchema = v.pipe(
  plainObject,
  v.variant('type', [
    v.object({type: v.picklist(['ui.zoomIn', 'ui.zoomOut', 'ui.zoomReset'])}),
    v.object({type: v.literal('ui.zoomSet'), percent: uiZoomPercentSchema}),
  ]),
);

/** A zoom request: step in, step out, reset, or set a percentage. */
export type UiZoomCommand = Readonly<v.InferOutput<typeof uiZoomCommandSchema>>;

/** Checks a zoom reply strictly; stored app.json values have their own fallback. */
export function parseUiZoomPercent(
  value: unknown,
): Result<number, PayloadError> {
  return parsePayload(uiZoomPercentSchema, value);
}

/** Checks a zoom request. */
export function parseUiZoomCommand(
  value: unknown,
): Result<UiZoomCommand, PayloadError> {
  return parsePayload(uiZoomCommandSchema, value);
}
