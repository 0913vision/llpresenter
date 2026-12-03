import {THEME_CANVAS} from '@core/schema/screens/screens';
import type {ThemeFrame} from '@core/schema/screens/theme';
import {pictureBoxNode, type PictureBox} from './pictureBoxes';

export const BOX_HANDLES = [
  'nw',
  'n',
  'ne',
  'w',
  'e',
  'sw',
  's',
  'se',
] as const;
export type BoxHandle = (typeof BOX_HANDLES)[number];

interface Offset {
  readonly x: number;
  readonly y: number;
}

interface BoxPlane {
  readonly scale: number;
  readonly origin: Offset;
  readonly frame: ThemeFrame;
}

const MIN_BOX_SIDE = 1;

/** Places resize handles in the same reference coordinates as the renderer. */
export function boxPlane(
  host: HTMLElement,
  {element}: PictureBox,
  frameOverride?: ThemeFrame,
): BoxPlane | undefined {
  const node = pictureBoxNode(host, element.id);
  const canvas = node?.parentElement?.getBoundingClientRect();
  if (node === undefined || canvas === undefined || canvas.width === 0) {
    return undefined;
  }
  const root = host.getBoundingClientRect();
  const rect = node.getBoundingClientRect();
  const scale = canvas.width / THEME_CANVAS.width;
  const {frame, style} = element;
  const spare = frame.h - rect.height / scale;
  const offset =
    style.vAlign === 'middle'
      ? spare / 2
      : style.vAlign === 'bottom'
        ? spare
        : 0;
  return {
    scale,
    origin: {x: canvas.left - root.left, y: canvas.top - root.top},
    frame:
      frameOverride ??
      (node.hidden
        ? frame
        : {...frame, y: (rect.top - canvas.top) / scale - offset}),
  };
}

/** Whether a point is inside the selected frame, including its empty space. */
export function insideBox(
  host: HTMLElement,
  selected: {readonly box: PictureBox; readonly frame?: ThemeFrame | undefined},
  point: Offset,
): boolean {
  const plane = boxPlane(host, selected.box, selected.frame);
  if (plane === undefined) return false;
  const root = host.getBoundingClientRect();
  const {scale, origin, frame} = plane;
  const x = (point.x - root.left - origin.x) / scale;
  const y = (point.y - root.top - origin.y) / scale;
  return (
    x >= frame.x &&
    y >= frame.y &&
    x <= frame.x + frame.w &&
    y <= frame.y + frame.h
  );
}

/** Moves or resizes a frame by a canvas-pixel delta. */
export function moveBoxFrame(
  frame: ThemeFrame,
  delta: Offset,
  handle?: BoxHandle,
): ThemeFrame {
  if (handle === undefined) {
    return {...frame, x: frame.x + delta.x, y: frame.y + delta.y};
  }
  const west = handle.includes('w');
  const north = handle.includes('n');
  const width = west ? -delta.x : handle.includes('e') ? delta.x : 0;
  const height = north ? -delta.y : handle.includes('s') ? delta.y : 0;
  const w = Math.max(Math.min(frame.w, MIN_BOX_SIDE), frame.w + width);
  const h = Math.max(Math.min(frame.h, MIN_BOX_SIDE), frame.h + height);
  return {
    x: frame.x + (west ? frame.w - w : 0),
    y: frame.y + (north ? frame.h - h : 0),
    w,
    h,
  };
}
