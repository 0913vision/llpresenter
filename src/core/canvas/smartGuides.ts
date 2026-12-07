import {
  editFrame,
  MIN_SIZE,
  type ElementFrame,
  type ResizeHandle,
} from './frameEdit';
import {snapToGrid, type GridSpacing} from './gridSnap';

type Axis = 'x' | 'y';
/**
 * The guide lines to draw: a vertical line at `x` and a horizontal line at `y`,
 * each absent when nothing snaps.
 */
export interface GuideLines {
  readonly x?: number;
  readonly y?: number;
}
interface Match {
  readonly position: number;
  readonly offset: number;
}
interface GuideGesture {
  readonly start: ElementFrame;
  readonly delta: {x: number; y: number};
  readonly handle: ResizeHandle | 'move';
  readonly keepRatio: boolean;
  readonly grid?: GridSpacing | undefined;
  readonly bypass: boolean;
  readonly scale: number;
  readonly distance: number;
  readonly targets: readonly ElementFrame[];
  readonly minimumSize?: number;
}
const ALIGNMENT_EPSILON = 0.000001;

function anchors(frame: ElementFrame, axis: Axis): readonly number[] {
  const length = axis === 'x' ? frame.w : frame.h;
  return [frame[axis], frame[axis] + length / 2, frame[axis] + length];
}

function movingAnchors(
  frame: ElementFrame,
  axis: Axis,
  handle: GuideGesture['handle'],
): readonly number[] {
  const values = anchors(frame, axis);
  if (handle === 'move') return values;
  if (handle.includes(axis === 'x' ? 'w' : 'n')) return values.slice(0, 1);
  if (handle.includes(axis === 'x' ? 'e' : 's')) return values.slice(2);
  return [];
}

function matchedFrame(
  frame: ElementFrame,
  match: Match,
  {axis, handle}: {axis: Axis; handle: GuideGesture['handle']},
): ElementFrame {
  if (handle === 'move') return {...frame, [axis]: frame[axis] + match.offset};
  const length = axis === 'x' ? 'w' : 'h';
  return handle.includes(axis === 'x' ? 'w' : 'n')
    ? {
        ...frame,
        [axis]: frame[axis] + match.offset,
        [length]: frame[length] - match.offset,
      }
    : {...frame, [length]: frame[length] + match.offset};
}

function nearest(
  frame: ElementFrame,
  axis: Axis,
  gesture: GuideGesture,
): Match | undefined {
  let best: Match | undefined;
  for (const position of gesture.targets.flatMap(target =>
    anchors(target, axis),
  )) {
    for (const value of movingAnchors(frame, axis, gesture.handle)) {
      const offset = position - value;
      if (
        !Number.isFinite(offset) ||
        Math.abs(offset) * gesture.scale > gesture.distance
      ) {
        continue;
      }
      if (best !== undefined && Math.abs(offset) >= Math.abs(best.offset)) {
        continue;
      }
      const candidate = matchedFrame(
        frame,
        {position, offset},
        {axis, handle: gesture.handle},
      );
      const next =
        gesture.keepRatio && gesture.handle !== 'move'
          ? keepAspect(candidate, gesture, axis)
          : candidate;
      if (
        (next.w === frame.w || next.w >= (gesture.minimumSize ?? MIN_SIZE)) &&
        (next.h === frame.h || next.h >= (gesture.minimumSize ?? MIN_SIZE))
      ) {
        best = {position, offset};
      }
    }
  }
  return best;
}

function keepAspect(
  frame: ElementFrame,
  gesture: GuideGesture,
  axis: Axis,
): ElementFrame {
  const {start, handle} = gesture;
  const scale = axis === 'x' ? frame.w / start.w : frame.h / start.h;
  const w = start.w * scale,
    h = start.h * scale;
  return {
    ...frame,
    w,
    h,
    x: handle.includes('w')
      ? start.x + start.w - w
      : handle.includes('e')
        ? start.x
        : start.x + (start.w - w) / 2,
    y: handle.includes('n')
      ? start.y + start.h - h
      : handle.includes('s')
        ? start.y
        : start.y + (start.h - h) / 2,
  };
}

/** Whether the gesture's numbers can't place guides: then the grid alone decides. */
function guidesUnusable({
  bypass,
  scale,
  distance,
  delta,
}: GuideGesture): boolean {
  return (
    bypass ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !Number.isFinite(distance) ||
    distance < 0 ||
    !Number.isFinite(delta.x) ||
    !Number.isFinite(delta.y)
  );
}

/**
 * The frame moved onto the nearest guides. Keeping its ratio, it follows the
 * closer of the two guides and keeps its shape, unless that makes it too
 * small; otherwise each axis follows its own guide.
 */
function snappedFrame(
  raw: ElementFrame,
  {
    x,
    y,
    fallback,
  }: {
    readonly x: Match | undefined;
    readonly y: Match | undefined;
    /** The frame without guides, from the pointer and the grid. */
    readonly fallback: ElementFrame;
  },
  gesture: GuideGesture,
): ElementFrame {
  const {handle, keepRatio, minimumSize = MIN_SIZE} = gesture;
  if (keepRatio && handle !== 'move') {
    const axis =
      x !== undefined &&
      (y === undefined || Math.abs(x.offset) <= Math.abs(y.offset))
        ? 'x'
        : 'y';
    const match = axis === 'x' ? x : y;
    if (match === undefined) return fallback;
    const next = keepAspect(
      matchedFrame(raw, match, {axis, handle}),
      gesture,
      axis,
    );
    return next.w >= minimumSize && next.h >= minimumSize ? next : fallback;
  }
  let frame = fallback;
  if (x !== undefined) {
    const next = matchedFrame(raw, x, {axis: 'x', handle});
    frame = {...frame, x: next.x, w: next.w};
  }
  if (y !== undefined) {
    const next = matchedFrame(raw, y, {axis: 'y', handle});
    frame = {...frame, y: next.y, h: next.h};
  }
  return frame;
}

/** Resolves viewport-distance guides before the independent document grid. */
export function guideFrame(gesture: GuideGesture): {
  frame: ElementFrame;
  guides: GuideLines;
} {
  const {
    start,
    delta,
    bypass,
    handle,
    keepRatio,
    minimumSize = MIN_SIZE,
  } = gesture;
  if (delta.x === 0 && delta.y === 0) return {frame: start, guides: {}};
  const snapped =
    gesture.grid !== undefined && !bypass
      ? snapToGrid(start, delta, {...gesture, grid: gesture.grid})
      : {delta};
  const fallback = editFrame(start, snapped.delta, {
    handle,
    keepRatio,
    precision: 'pointer',
    minimumSize,
    ...('ratioAxis' in snapped ? {ratioAxis: snapped.ratioAxis} : {}),
  });
  if (guidesUnusable(gesture)) return {frame: fallback, guides: {}};
  const raw = editFrame(start, delta, {
    handle,
    keepRatio,
    precision: 'pointer',
    minimumSize,
  });
  const x = nearest(raw, 'x', gesture);
  const y = nearest(raw, 'y', gesture);
  const frame = snappedFrame(raw, {x, y, fallback}, gesture);
  const aligned = (axis: Axis, match: Match | undefined): boolean =>
    match !== undefined &&
    movingAnchors(frame, axis, handle).some(
      value => Math.abs(value - match.position) < ALIGNMENT_EPSILON,
    );
  return {
    frame,
    guides: {
      ...(aligned('x', x) && x !== undefined ? {x: x.position} : {}),
      ...(aligned('y', y) && y !== undefined ? {y: y.position} : {}),
    },
  };
}
