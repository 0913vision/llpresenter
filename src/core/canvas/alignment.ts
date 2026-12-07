import type {ElementFrame} from './frameEdit';
import type {SelectedFrame} from './selectionFrames';

export type Alignment =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'distributeX'
  | 'distributeY';

const AXES = {
  left: ['x', 'w', 0],
  center: ['x', 'w', 0.5],
  right: ['x', 'w', 1],
  top: ['y', 'h', 0],
  middle: ['y', 'h', 0.5],
  bottom: ['y', 'h', 1],
  distributeX: ['x', 'w', 0],
  distributeY: ['y', 'h', 0],
} as const satisfies Record<
  Alignment,
  readonly [keyof ElementFrame, keyof ElementFrame, number]
>;

/** The number of objects required for a command. */
export function alignmentMinimum(command: Alignment): number {
  return command === 'distributeX' || command === 'distributeY' ? 3 : 1;
}

/** Positions whole frames, using the slide for a single object. */
export function alignFrames(
  command: Alignment,
  frames: readonly SelectedFrame[],
  canvas: ElementFrame,
): readonly SelectedFrame[] {
  if (frames.length < alignmentMinimum(command)) return [];
  const [axis, length, anchor] = AXES[command];
  const start = Math.min(...frames.map(({frame}) => frame[axis]));
  const end = Math.max(...frames.map(({frame}) => frame[axis] + frame[length]));
  if (command === 'distributeX' || command === 'distributeY') {
    const ordered = frames.toSorted((a, b) => a.frame[axis] - b.frame[axis]);
    const occupied = ordered.reduce((sum, {frame}) => sum + frame[length], 0);
    const gap = (end - start - occupied) / (ordered.length - 1);
    let position = start;
    return ordered.map(({id, frame}) => {
      const placed = {...frame, [axis]: position};
      position += frame[length] + gap;
      return {id, frame: placed};
    });
  }
  const target =
    frames.length === 1
      ? canvas[axis] + canvas[length] * anchor
      : start + (end - start) * anchor;
  return frames.map(({id, frame}) => ({
    id,
    frame: {...frame, [axis]: target - frame[length] * anchor},
  }));
}
