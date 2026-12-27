import {useLayoutEffect, useRef, type RefObject} from 'react';
import type {LiveSlideMove} from '@core/schema/live/live';
import {slideFollowTop, type SlideBounds} from '@core/presentation';
import {useLive} from '@renderer/session/live';
import {useShow} from '@renderer/session/show/showStore';
import {
  isHiddenWorkspace,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';

function direction(move: LiveSlideMove): 'down' | 'other' {
  const {from, to} = move;
  if (from === null) return 'other';
  if (from.itemId === to.itemId) {
    return to.position > from.position ? 'down' : 'other';
  }
  const {rows} = useShow.getState();
  const oldIndex = rows.findIndex(row => row.id === from.itemId);
  const newIndex = rows.findIndex(row => row.id === to.itemId);
  return oldIndex >= 0 && newIndex > oldIndex ? 'down' : 'other';
}

/** Consumes each actual slide move once, even when the grid is laid out again. */
export function useSlideFollow({
  keeper,
  tile,
  shownItem,
  scroll,
  onCommit,
}: {
  readonly keeper: RefObject<HTMLDivElement | null>;
  readonly tile: SlideBounds | null;
  readonly shownItem?: string | null;
  readonly scroll: (viewport: HTMLElement, top: number) => void;
  readonly onCommit?: (followsMove: boolean) => void;
}): void {
  const move = useLive(view => view.state?.slideMove);
  const handled = useRef(move);
  useLayoutEffect(() => {
    const previous = handled.current;
    // NOTE(0913vision): Starting an item batches its first slide with the
    // start. The batch compresses the state version, so the next slide can
    // share the move version. In the continuous grid the destination matters
    // too, even when both slides occupy the same row.
    const pending =
      move !== undefined &&
      (move.version !== previous?.version ||
        (shownItem === undefined &&
          (move.to.itemId !== previous.to.itemId ||
            move.to.slideId !== previous.to.slideId)));
    onCommit?.(pending && move.to.itemId === shownItem);
    if (!pending) return;
    const slide = useLive.getState().state?.layers.slide;
    const viewport = keeper.current?.parentElement;
    const visible = viewport && !isHiddenWorkspace(workspaceFrame(viewport));
    const matches =
      slide?.itemId === move.to.itemId && slide.slideId === move.to.slideId;
    if (
      matches &&
      visible &&
      // NOTE(0913vision): An item carried by navigation may commit a frame later.
      shownItem !== undefined &&
      shownItem !== move.to.itemId &&
      useShow.getState().openItemId === move.to.itemId
    ) {
      return;
    }
    handled.current = move;
    if (!matches || !visible || tile === null) return;
    const top = slideFollowTop(
      tile,
      {top: viewport.scrollTop, height: viewport.clientHeight},
      move.origin === 'navigation' ? direction(move) : null,
    );
    if (top !== null && Math.abs(top - viewport.scrollTop) >= 1) {
      scroll(viewport, top);
    }
  }, [keeper, move, shownItem, scroll, tile, onCommit]);
}
