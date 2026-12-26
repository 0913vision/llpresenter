import {resizeHandles, type ElementFrame} from '@core/canvas';
import {THEME_CANVAS} from '@core/schema/screens/screens';

export const BOX_HANDLES = resizeHandles;
export type BoxHandle = (typeof BOX_HANDLES)[number];

interface Offset {
  readonly x: number;
  readonly y: number;
}

/** The preview's reference canvas in the large slide host's coordinates. */
export function canvasPlane(host: HTMLElement) {
  const canvas = host
    .querySelector<HTMLElement>('[data-theme-canvas]:not([hidden])')
    ?.getBoundingClientRect();
  if (canvas === undefined || canvas.width <= 0 || canvas.height <= 0) {
    return undefined;
  }
  const root = host.getBoundingClientRect();
  return {
    scale: canvas.width / THEME_CANVAS.width,
    origin: {x: canvas.left - root.left, y: canvas.top - root.top},
  };
}

/** Whether a point is inside a frame, including its empty space. */
export function insideBox(
  host: HTMLElement,
  frame: ElementFrame,
  point: Offset,
): boolean {
  const plane = canvasPlane(host);
  if (plane === undefined) return false;
  const root = host.getBoundingClientRect();
  const {scale, origin} = plane;
  const x = (point.x - root.left - origin.x) / scale;
  const y = (point.y - root.top - origin.y) / scale;
  return (
    x >= frame.x &&
    y >= frame.y &&
    x <= frame.x + frame.w &&
    y <= frame.y + frame.h
  );
}
