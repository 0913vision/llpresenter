interface Size {
  readonly width: number;
  readonly height: number;
}

/** Place the chip in pane coordinates, preferring space outside the frame. */
export function fitSignPosition(
  corner: {readonly x: number; readonly y: number},
  pane: Size,
  chip: Size & {readonly gap: number},
): {readonly x: number; readonly y: number} {
  const {gap} = chip;
  const left = corner.x - chip.width - gap;
  const below = corner.y + gap;
  const x = left >= 0 ? left : corner.x;
  const y =
    left >= 0
      ? corner.y - chip.height / 2
      : below + chip.height <= pane.height
        ? below
        : corner.y - chip.height - gap;
  return {
    x: Math.max(0, Math.min(x, pane.width - chip.width)),
    y: Math.max(0, Math.min(y, pane.height - chip.height)),
  };
}
