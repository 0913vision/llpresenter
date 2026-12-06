import {useShallow} from 'zustand/react/shallow';
import {useLive} from '@renderer/session/live';
import {followingLiveTile} from '@renderer/session/show/show';
import {
  projectedLiveCursor,
  tilesForView,
} from '@renderer/session/show/showLibrary';
import {useShow} from '@renderer/session/show/showStore';

/** Reads notes by the output slide's identity, even when browsing another item. */
export function useLiveNotes() {
  const slide = useLive(view => view.state?.layers.slide ?? null);
  return useShow(
    useShallow(view => {
      const cursor = projectedLiveCursor(view, slide);
      if (cursor === null) return {current: null, next: null};
      const following = followingLiveTile(view, cursor);
      return {
        current:
          tilesForView(view, cursor.itemId)[cursor.index]?.slide.notes ?? null,
        next:
          following === null
            ? null
            : (tilesForView(view, following.itemId)[following.index]?.slide
                .notes ?? null),
      };
    }),
  );
}
