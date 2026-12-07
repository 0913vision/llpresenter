import type {JSX} from 'react';
import type {SizeClass} from '@core/schema/app/appConfig';
import {ThumbnailSizeControl} from '@renderer/ui/choices/ThumbnailSizeControl';
import {showGridScale} from './thumbnailScale';

/** Changes and saves the shared slide-grid scale. */
export function SlideSizeControl({
  sizeClass,
}: {
  readonly sizeClass: SizeClass;
}): JSX.Element {
  const scale = showGridScale.use(sizeClass);
  const columns = showGridScale.useFit(sizeClass);
  const percent = showGridScale.useFitPercent(sizeClass);
  return (
    <ThumbnailSizeControl
      workspace="show"
      compact
      value={scale}
      fit={{
        columns,
        percent,
        onSelect: value => showGridScale.saveFit(sizeClass, value),
      }}
      onChange={value => showGridScale.show(sizeClass, value)}
      onCommit={value => showGridScale.save(sizeClass, value)}
    />
  );
}
