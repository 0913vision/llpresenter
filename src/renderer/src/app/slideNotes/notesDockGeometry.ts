interface DockLayout {
  readonly insertionHeight: number;
  readonly unusedToolsHeight: number;
  readonly shrinkablePreviewHeight: number;
}

/** The preview gives up only the space the tools cannot spare for the notes. */
export function notesLandingOffset({
  insertionHeight,
  unusedToolsHeight,
  shrinkablePreviewHeight,
}: DockLayout): number {
  return Math.min(
    Math.max(0, shrinkablePreviewHeight),
    Math.max(0, insertionHeight - Math.max(0, unusedToolsHeight)),
  );
}
