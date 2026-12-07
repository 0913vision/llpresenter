import {useLayoutEffect, useRef, type RefObject} from 'react';
import type {ContinuousSection} from '@core/presentation';

interface Layout {
  readonly sections: readonly ContinuousSection[];
  readonly tracks: number;
  readonly stride: number;
  readonly band: number;
}

interface Anchor {
  readonly itemId: string;
  readonly index: number | null;
  readonly offset: number;
}

function anchorAt(layout: Layout, top: number): Anchor | null {
  const section =
    layout.sections.findLast(section => section.top <= top) ??
    layout.sections[0];
  if (section === undefined) return null;
  const start = section.top + layout.band;
  const row = Math.floor((top - start) / layout.stride);
  const index = row * layout.tracks;
  if (index < 0 || index >= section.tiles.length) {
    return {itemId: section.row.id, index: null, offset: section.top - top};
  }
  return {
    itemId: section.row.id,
    index,
    offset: start + row * layout.stride - top,
  };
}

/** Keeps the band or tile row at the top in place when the grid changes size. */
export function useContinuousAnchor(
  keeper: RefObject<HTMLDivElement | null>,
  layout: Layout,
  position: (viewport: HTMLElement, top: number) => void,
): void {
  const previous = useRef<Layout | null>(null);
  const kept = useRef<{anchor: Anchor; target: number} | null>(null);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = layout;
    const viewport = keeper.current?.parentElement;
    if (!viewport || viewport.clientHeight <= 0 || !old || old.stride <= 1) {
      return;
    }
    if (old.tracks === layout.tracks && old.stride === layout.stride) {
      if (old.sections !== layout.sections) kept.current = null;
      return;
    }
    if (layout.stride <= 1) return;
    const {scrollTop} = viewport;
    const last = kept.current;
    const anchor =
      last && Math.abs(last.target - scrollTop) <= 1
        ? last.anchor
        : anchorAt(old, scrollTop);
    const section = layout.sections.find(row => row.row.id === anchor?.itemId);
    if (!section || !anchor) return;
    const {index} = anchor;
    const rowTop =
      index !== null && index < section.tiles.length
        ? layout.band + Math.floor(index / layout.tracks) * layout.stride
        : 0;
    const target = Math.max(0, section.top + rowTop - anchor.offset);
    if (Math.abs(target - scrollTop) > 0.5) position(viewport, target);
    kept.current = {anchor, target: viewport.scrollTop};
  }, [keeper, layout, position]);
}
