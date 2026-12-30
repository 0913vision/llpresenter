const NO_RESULT = -1;
type ResultKey = 'ArrowDown' | 'ArrowUp';

/**
 * Moves the pointed result. Down stops at the last result; Up from no result
 * starts at the last one and stops at the first.
 */
export function nextPointed(
  current: number,
  key: ResultKey,
  count: number,
): number {
  if (key === 'ArrowDown') return Math.min(current + 1, count - 1);
  return current === NO_RESULT ? count - 1 : Math.max(0, current - 1);
}
