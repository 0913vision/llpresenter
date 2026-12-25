import {sameJson} from '@core/common/sameJson';
import type {Service} from '@core/schema/services/service';

type Order = Service['order'];

/** Where a change of the 예배 순서 shows: its item, and the first slide of it that differs. */
export interface ChangedPlace {
  readonly itemId: string;
  readonly slideId?: string | undefined;
}

interface Row {
  readonly id: string;
}

// NOTE(0913vision): A move shifts its neighbors too. Keep the longest
// subsequence still in order, preferring earlier original rows on a tie.
function movedIds(from: readonly Row[], to: readonly Row[]): Set<string> {
  const positions = new Map(from.map((row, index) => [row.id, index]));
  const tails: number[] = [];
  const previous = new Map<number, number>();
  const moved = new Set<string>();
  for (const row of to) {
    const position = positions.get(row.id);
    if (position === undefined) continue;
    moved.add(row.id);
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if ((tails[middle] ?? Infinity) < position) low = middle + 1;
      else high = middle;
    }
    const predecessor = tails[low - 1];
    if (predecessor !== undefined) previous.set(position, predecessor);
    tails[low] = position;
  }
  for (let at = tails.at(-1); at !== undefined; at = previous.get(at)) {
    const row = from[at];
    if (row !== undefined) moved.delete(row.id);
  }
  return moved;
}

function changedSlide(was: Order[number], item: Order[number]) {
  if (!('slides' in was) || !('slides' in item)) return undefined;
  const before = new Map(was.slides.map(slide => [slide.id, slide]));
  const moved = movedIds(was.slides, item.slides);
  return item.slides.find(
    slide => moved.has(slide.id) || !sameJson(before.get(slide.id), slide),
  );
}

/**
 * The first item of `to` that is not the same in `from`, and in it the first
 * slide that changed, came back or moved. Undefined when `to` only lost items.
 */
export function changedPlace(from: Order, to: Order): ChangedPlace | undefined {
  const before = new Map(from.map(item => [item.id, item]));
  const moved = movedIds(from, to);
  for (const item of to) {
    const was = before.get(item.id);
    if (was === undefined) return {itemId: item.id};
    if (sameJson(was, item)) {
      if (moved.has(item.id)) return {itemId: item.id};
      continue;
    }
    const slide = changedSlide(was, item);
    return slide === undefined
      ? {itemId: item.id}
      : {itemId: item.id, slideId: slide.id};
  }
  return undefined;
}
