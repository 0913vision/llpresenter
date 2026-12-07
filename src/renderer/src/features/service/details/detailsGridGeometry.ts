import {fitThumbnailWidth} from '@core/slides';
import type {ThumbnailFitColumns} from '@core/schema/app/thumbnailFit';
import {clampThumbnailScale} from '@renderer/ui/choices/thumbnailSize';

export const DEFAULT_TILE_WIDTH = 208;

/** Fixed tile width and actual track count for the details panel. */
export function detailsGridGeometry({
  width,
  gap,
  scale,
  fitColumns,
}: {
  readonly width: number;
  readonly gap: number;
  readonly scale: number;
  readonly fitColumns?: ThumbnailFitColumns | null | undefined;
}) {
  const fitted =
    fitColumns == null ? undefined : fitThumbnailWidth(width, gap, fitColumns);
  const tileWidth = (DEFAULT_TILE_WIDTH * clampThumbnailScale(scale)) / 100;
  return {
    tileWidth: fitted ?? tileWidth,
    columns:
      fitColumns ?? Math.max(1, Math.floor((width + gap) / (tileWidth + gap))),
  };
}
