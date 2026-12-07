import type {JSX} from 'react';
import type {ThumbnailGridMeasure} from '@core/slides';
import {ThumbnailSizeControl} from '@renderer/ui/choices/ThumbnailSizeControl';
import {showGridScale} from './thumbnailScale';

/** The shared size control for the ?? slide and Bible grids. */
export function SlideSizeControl({
  grid,
}: {
  readonly grid: ThumbnailGridMeasure | undefined;
}): JSX.Element {
  const scale = showGridScale.use();
  return (
    <ThumbnailSizeControl
      workspace="show"
      compact
      value={scale}
      fit={{grid}}
      onChange={showGridScale.show}
      onCommit={showGridScale.save}
    />
  );
}
