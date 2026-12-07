import {useLayoutEffect} from 'react';
import {fitThumbnailWidth} from '@core/slides';
import type {ThumbnailFitColumns} from '@core/schema/app/thumbnailFit';
import type {GridMeasure} from '@renderer/ui/lists/measure/useGridMeasure';
import {
  fittedThumbnailPercent,
  thumbnailWidth,
} from '@renderer/ui/choices/thumbnailSize';

/** Uses the grid's content box and reports the resolved fit to its footer. */
export function useShowTileWidth(
  {width, gap}: GridMeasure,
  {
    scalePercent,
    fitColumns,
    onFitPercent,
  }: {
    readonly scalePercent: number;
    readonly fitColumns?: ThumbnailFitColumns | null | undefined;
    readonly onFitPercent?: ((percent: number) => void) | undefined;
  },
): number {
  const fitted =
    fitColumns == null ? undefined : fitThumbnailWidth(width, gap, fitColumns);
  useLayoutEffect(() => {
    if (fitted !== undefined) onFitPercent?.(fittedThumbnailPercent(fitted));
  }, [fitted, onFitPercent]);
  return fitted ?? thumbnailWidth(scalePercent);
}
