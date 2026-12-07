import {thumbnailColumns} from '@core/slides';
import {thumbnailWidth} from '@renderer/ui/choices/thumbnailSize';

export function detailsGridGeometry({
  width,
  gap,
  scale,
}: {
  readonly width: number;
  readonly gap: number;
  readonly scale: number;
}) {
  const tileWidth = thumbnailWidth(scale);
  return {tileWidth, columns: thumbnailColumns({width, gap}, tileWidth)};
}
