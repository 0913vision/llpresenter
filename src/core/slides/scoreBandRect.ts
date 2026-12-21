import type {ScoreBandRect} from '@core/schema/songs/scoreBandRect';
import type {ScorePicturePlacement} from '@core/schema/songs/scoreOcr';
import type {Slide} from '@core/schema/slides/slide';

/** Maps a band in the original picture through PowerPoint crop and slide placement. */
export function mapScoreBandRect(
  band: ScoreBandRect,
  {frame, crop}: ScorePicturePlacement,
): ScoreBandRect | null {
  const left = Math.max(band.x, crop.x);
  const top = Math.max(band.y, crop.y);
  const right = Math.min(band.x + band.width, crop.x + crop.width);
  const bottom = Math.min(band.y + band.height, crop.y + crop.height);
  if (right <= left || bottom <= top) return null;
  const x = Math.max(0, frame.x + ((left - crop.x) / crop.width) * frame.width);
  const y = Math.max(
    0,
    frame.y + ((top - crop.y) / crop.height) * frame.height,
  );
  const endX = Math.min(
    1,
    frame.x + ((right - crop.x) / crop.width) * frame.width,
  );
  const endY = Math.min(
    1,
    frame.y + ((bottom - crop.y) / crop.height) * frame.height,
  );
  return endX - x >= Number.EPSILON && endY - y >= Number.EPSILON
    ? {x, y, width: endX - x, height: endY - y}
    : null;
}

/** A missing or no longer line-aligned rectangle means the entire slide. */
export function scoreBandRectOf(
  slide: Slide,
  line: number,
): ScoreBandRect | null {
  const rects = slide.scoreBandRects;
  const count = (slide.texts['가사'] ?? '').split('\n').length;
  return rects?.length === count ? (rects[line] ?? null) : null;
}
