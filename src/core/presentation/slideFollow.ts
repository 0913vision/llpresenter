const READING_LINE = 0.4;
const FOLLOW_LINE = 0.55;

export interface SlideBounds {
  readonly top: number;
  readonly bottom: number;
}

export interface SlideViewport {
  readonly top: number;
  readonly height: number;
}

export function isSlideVisible(
  tile: SlideBounds,
  view: SlideViewport,
): boolean {
  return tile.top >= view.top && tile.bottom <= view.top + view.height;
}

export function slideReadingTop(tile: SlideBounds, height: number): number {
  return Math.max(0, (tile.top + tile.bottom) / 2 - height * READING_LINE);
}

/** The target for a live move, or null when the operator's view stays put. */
export function slideFollowTop(
  tile: SlideBounds,
  view: SlideViewport,
  move: 'down' | 'other' | null,
): number | null {
  if (move === null || view.height <= 0) return null;
  const center = (tile.top + tile.bottom) / 2;
  if (
    isSlideVisible(tile, view) &&
    (move !== 'down' || center - view.top <= view.height * FOLLOW_LINE)
  ) {
    return null;
  }
  return slideReadingTop(tile, view.height);
}
