import type {JSX} from 'react';
import {ThumbnailSizeControl} from '@renderer/ui/choices/ThumbnailSizeControl';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import {
  saveThumbnailScale,
  showThumbnailScale,
  useThumbnailScale,
} from './thumbnailScale';

/** Changes and saves the shared slide-grid scale. */
export function SlideSizeControl({
  workspace = 'show',
}: {
  readonly workspace?: ListWorkspace | undefined;
}): JSX.Element {
  const scale = useThumbnailScale();
  return (
    <ThumbnailSizeControl
      workspace={workspace}
      compact
      value={scale}
      onChange={showThumbnailScale}
      onCommit={saveThumbnailScale}
    />
  );
}
