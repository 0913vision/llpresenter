import type {ThumbnailFitColumns} from '@core/schema/app/thumbnailFit';

/** The width of one fitted tile in the grid's measured content box. */
export function fitThumbnailWidth(
  width: number,
  gap: number,
  columns: ThumbnailFitColumns,
): number | undefined {
  const usable = width - (columns - 1) * gap;
  return Number.isFinite(usable) && usable > 0 ? usable / columns : undefined;
}
