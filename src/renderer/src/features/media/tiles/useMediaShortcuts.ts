import type {MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {optionValueAt} from '@renderer/ui/lists/optionValue';

/** The media view, found from the place a key was pressed. */
const VIEW = 'section[aria-label="미디어 보기"]';

/**
 * The keys of the media view: 삭제 and 복제 of the selected media, and the
 * window's 실행 취소 and 다시 실행.
 */
export function useMediaShortcuts({
  title,
  items,
  selected,
  reason,
  remove,
  duplicate,
}: {
  /** The name of the list on screen, which labels its grid. */
  readonly title: string;
  readonly items: readonly MediaItem[];
  readonly selected: MediaItem | undefined;
  /** Why the selected media cannot be changed. */
  readonly reason: string | undefined;
  readonly remove: (item: MediaItem) => void;
  readonly duplicate: (id: MediaId) => void;
}): void {
  useUndoKeys(VIEW);
  const inside = (event: KeyboardEvent, selector: string): boolean =>
    event.target instanceof Element && event.target.closest(selector) !== null;
  const focusedItem = (event: KeyboardEvent): MediaItem | undefined => {
    const id = optionValueAt(event.target);
    return items.find(item => item.id === id);
  };
  useWindowShortcuts([
    {
      id: 'edit.delete',
      // NOTE(0913vision): 삭제 belongs to the editing parts; without the part's
      // context Delete never reached the 미디어 grid in 진행 or 준비, though
      // its menu shows the key.
      context: 'service',
      when: event =>
        inside(event, `${VIEW} [role="listbox"]`) &&
        focusedItem(event) !== undefined,
      unavailable: () => reason,
      run: event => {
        const item = focusedItem(event);
        if (item && reason === undefined) {
          remove(item);
        }
      },
    },
    {
      id: 'edit.duplicate',
      when: event =>
        selected !== undefined &&
        inside(event, `[aria-label="${CSS.escape(title)}"]`),
      unavailable: () => reason,
      run: () => {
        if (selected !== undefined && reason === undefined) {
          duplicate(selected.id);
        }
      },
    },
  ]);
}
