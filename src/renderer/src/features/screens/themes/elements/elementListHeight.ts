/** The default list viewport shows up to eight rows before scrolling. */
export function elementListHeight(count: number): string {
  return `calc(var(--size-row) * ${Math.min(count, 8)})`;
}
