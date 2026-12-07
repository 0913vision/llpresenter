/** The usable width and column gap of a thumbnail grid, in CSS pixels. */
export interface ThumbnailGridMeasure {
  readonly width: number;
  readonly gap: number;
}

export const DEFAULT_THUMBNAIL_WIDTH = 240;
export const MIN_THUMBNAIL_SCALE_PERCENT = 50;
export const MAX_THUMBNAIL_SCALE_PERCENT = 200;

/** Counts the fixed-width tracks the grid can lay out. */
export function thumbnailColumns(
  {width, gap}: ThumbnailGridMeasure,
  tileWidth: number,
): number {
  const tracks = (width + gap) / (tileWidth + gap);
  return Math.max(1, Math.floor(tracks + Number.EPSILON * tracks));
}

/** Finds the largest whole size that produces the requested track count. */
export function fitThumbnailPercent(
  measure: ThumbnailGridMeasure,
  columns: number,
): number | undefined {
  const {width, gap} = measure;
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(gap) ||
    gap < 0
  ) {
    return undefined;
  }
  for (
    let percent = MAX_THUMBNAIL_SCALE_PERCENT;
    percent >= MIN_THUMBNAIL_SCALE_PERCENT;
    percent--
  ) {
    const tracks = thumbnailColumns(
      measure,
      (DEFAULT_THUMBNAIL_WIDTH * percent) / 100,
    );
    if (tracks === columns) return percent;
    if (tracks > columns) break;
  }
  return undefined;
}
