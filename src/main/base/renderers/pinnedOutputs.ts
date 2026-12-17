import type {Rectangle} from 'electron';

const pinnedOutputs = new Map<object, Rectangle>();
const listeners = new Set<() => void>();

/** Tracks the screen area reserved by each visible, pinned output on Windows. */
export function setPinnedOutputBounds(
  output: object,
  bounds: Rectangle | null,
): void {
  if (process.platform !== 'win32') return;
  const previous = pinnedOutputs.get(output);
  if (
    bounds === null
      ? previous === undefined
      : previous?.x === bounds.x &&
        previous.y === bounds.y &&
        previous.width === bounds.width &&
        previous.height === bounds.height
  ) {
    return;
  }
  if (bounds === null) pinnedOutputs.delete(output);
  else pinnedOutputs.set(output, bounds);
  for (const listener of listeners) listener();
}

export function watchPinnedOutputBounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function overlapsPinnedOutput({
  x,
  y,
  width,
  height,
}: Rectangle): boolean {
  return pinnedOutputs
    .values()
    .some(
      output =>
        x < output.x + output.width &&
        output.x < x + width &&
        y < output.y + output.height &&
        output.y < y + height,
    );
}
