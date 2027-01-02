import type {BoxSize} from '@core/canvas';
import {DEFAULT_PREVIEW_RATIO} from './previewRatio';

const MIN_WIDTH = 96;
const COLUMN_GAP = 8;
const COMPACT_CAPTION = 22;
const LARGE_CAPTION = 30;
const SMALL_CAPTION = 26;
const ROW_GAP = 12;

/** The two picture rows share the available height. In a short panel each
 * row must fit by itself, including its caption, before it can scroll. */
export function previewLayout(
  room: BoxSize,
  {
    largeAspect,
    smallAspects,
  }: {readonly largeAspect: number; readonly smallAspects: readonly number[]},
  ratio = DEFAULT_PREVIEW_RATIO,
) {
  const count = smallAspects.length;
  const largeMin = MIN_WIDTH / largeAspect;
  const narrowest = count === 0 ? largeAspect : Math.min(...smallAspects);
  const smallMin = count === 0 ? 0 : MIN_WIDTH / narrowest;
  const normalChrome = LARGE_CAPTION + (count ? SMALL_CAPTION + ROW_GAP : 0);
  const compact = room.height < largeMin + smallMin + normalChrome;
  const gap = count === 0 ? 0 : compact ? 8 : ROW_GAP;
  const caption = (minimum: number, normal: number): number => {
    if (room.height < minimum + COMPACT_CAPTION) return 0;
    return compact ? COMPACT_CAPTION : normal;
  };
  const largeCaption = caption(largeMin, LARGE_CAPTION);
  const smallCaption = count === 0 ? 0 : caption(smallMin, SMALL_CAPTION);
  const available = room.height - largeCaption - smallCaption - gap;
  const scroll = available < largeMin + smallMin;
  const smallLimit =
    count === 0 ? 0 : (room.width - COLUMN_GAP * (count - 1)) / count;
  const smallHeight = scroll
    ? Math.min(smallMin, room.height - smallCaption)
    : Math.max(
        smallMin,
        Math.min(
          available - largeMin,
          available * (1 - ratio),
          smallLimit / narrowest,
        ),
      );
  const largeHeight = scroll
    ? Math.min(largeMin, room.height - largeCaption)
    : available - smallHeight;
  const largeWidth = Math.min(room.width, largeHeight * largeAspect);
  const tileWidth =
    count === 0
      ? 0
      : Math.max(
          MIN_WIDTH,
          Math.min(smallLimit, smallHeight * Math.max(...smallAspects)),
        );
  const rowWidth =
    count === 0 ? 0 : tileWidth * count + COLUMN_GAP * (count - 1);
  return {
    largeWidth,
    largeHeight: largeWidth / largeAspect,
    largeCaption,
    smallHeight,
    smallCaption,
    tileWidth,
    gap,
    width: Math.max(largeWidth, rowWidth),
  };
}
