/** The smallest thumbnail size, in percent of the default (spec 13). */
export const MIN_THUMBNAIL_SCALE_PERCENT = 50;
/** The largest thumbnail size, in percent of the default (spec 13). */
export const MAX_THUMBNAIL_SCALE_PERCENT = 200;
/** The thumbnail size a new window starts with. */
export const DEFAULT_THUMBNAIL_SCALE_PERCENT = 100;
/** How much one arrow key changes the thumbnail size, in percent. */
export const THUMBNAIL_SCALE_STEP = 1;
/** How much Shift with an arrow key changes the thumbnail size, in percent. */
export const THUMBNAIL_SCALE_SHIFT_STEP = 10;
const DEFAULT_THUMBNAIL_WIDTH = 240;

/** Keeps a live thumbnail percentage in the spec-13 range, including fractions. */
export function clampThumbnailScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THUMBNAIL_SCALE_PERCENT;
  return Math.min(
    MAX_THUMBNAIL_SCALE_PERCENT,
    Math.max(MIN_THUMBNAIL_SCALE_PERCENT, value),
  );
}

/** The whole percentage persisted after a drag or committed field edit. */
export function commitThumbnailScale(value: number): number {
  return (
    Math.round(clampThumbnailScale(value) / THUMBNAIL_SCALE_STEP) *
    THUMBNAIL_SCALE_STEP
  );
}

/** Tile width in CSS pixels at the chosen scale. */
export function thumbnailWidth(scalePercent: number): number {
  return (
    (DEFAULT_THUMBNAIL_WIDTH * clampThumbnailScale(scalePercent)) /
    DEFAULT_THUMBNAIL_SCALE_PERCENT
  );
}

/** The displayed fit percentage, including sizes beyond the fixed range. */
export function fittedThumbnailPercent(
  width: number,
  baseWidth = DEFAULT_THUMBNAIL_WIDTH,
): number {
  return Math.round((width / baseWidth) * DEFAULT_THUMBNAIL_SCALE_PERCENT);
}
