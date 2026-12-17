import {clamp} from './range';

/** The multiline field minimum and the largest remembered height in CSS pixels. */
export const TEXT_AREA_HEIGHT = {min: 72, max: 32_768} as const;

/** Keeps a resize within the scroll viewport, even when it is below the minimum. */
export function clampTextAreaHeight(height: number, viewport: number): number {
  const {min, max} = TEXT_AREA_HEIGHT;
  return clamp(Math.round(height), {
    min,
    max: Math.max(min, Math.min(Math.floor(viewport), max)),
  });
}
