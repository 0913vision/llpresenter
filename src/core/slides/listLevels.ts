interface Selection {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Change each touched paragraph once, keeping both ends on the same text. */
export function changeLevel(
  {text, start, end}: Selection,
  direction: 1 | -1,
  anywhere: boolean,
): Selection | undefined {
  const first = text.slice(0, start).lastIndexOf('\n') + 1;
  // NOTE(0913vision): A selection ending at the next paragraph's start
  // includes the line break but none of that paragraph.
  const last =
    end === start ? first : text.slice(0, end - 1).lastIndexOf('\n') + 1;
  const prefix = /^\t*/u.exec(text.slice(first))?.[0].length ?? 0;
  if (!anywhere && first === last && start > first + prefix) return undefined;
  let nextStart = start;
  let nextEnd = end;
  const limit = text.indexOf('\n', last);
  const endOfLines = limit === -1 ? text.length : limit;
  const changed = text
    .slice(first, endOfLines)
    .replace(/^\t*/gmu, (tabs: string, offset: number) => {
      if (first + offset > last) return tabs;
      const count = Math.min(2, tabs.length);
      const next = Math.max(0, Math.min(2, count + direction));
      if (next === count) return tabs;
      const delta = next - tabs.length;
      if (offset === 0) nextStart = Math.max(first + next, start + delta);
      nextEnd += delta;
      return '\t'.repeat(next);
    });
  const result = text.slice(0, first) + changed + text.slice(endOfLines);
  if (result === text) return undefined;
  return {text: result, start: nextStart, end: Math.max(nextStart, nextEnd)};
}
