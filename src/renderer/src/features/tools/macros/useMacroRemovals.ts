import {useState} from 'react';
import type {Macro} from '@core/schema/tools/macros';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import type {MacroEdit} from './macroEdits';

/**
 * Deleting a 매크로, or one or all of its actions, after the operator agrees.
 * Asked from the menu, the question waits until the menu has closed.
 */
export function useMacroRemovals({
  macros,
  locked,
  menuOpen,
  closeMenu,
  focusGrid,
  commit,
}: {
  readonly macros: readonly Macro[];
  readonly locked: boolean;
  readonly menuOpen: boolean;
  readonly closeMenu: () => void;
  /** Keeps the focus in the grid while the deleted tile goes. */
  readonly focusGrid: () => void;
  readonly commit: (edit: MacroEdit) => void;
}) {
  const stillThere = (item: Macro): boolean =>
    !locked && macros.some(value => value.id === item.id);
  const [deleting, setDeleting] = useState<Macro | null>(null);
  const askMacro = (item: Macro): void => {
    if (stillThere(item)) setDeleting(item);
  };
  const removeActions = ({
    item,
    index,
  }: {
    item: Macro;
    index: number | null;
  }): void =>
    deleteSelection(
      index === null
        ? item.actions.length
        : Number(index >= 0 && index < item.actions.length),
      () => stillThere(item),
      () => {
        focusGrid();
        commit({
          kind: 'action',
          id: item.id,
          action:
            index === null
              ? {kind: 'removeAll', expected: item.actions}
              : {kind: 'remove', index, expected: item.actions},
        });
      },
    );
  const removeAfterMenu = useMenuHandoff<Macro>(menuOpen, askMacro);
  const removeActionsAfterMenu = useMenuHandoff<{
    item: Macro;
    index: number | null;
  }>(menuOpen, removeActions);
  /** Runs `now` at once, or after the menu has closed when it is open. */
  const viaMenu = <T>(
    handoff: (target: T) => void,
    now: (target: T) => void,
    target: T,
  ): void => {
    if (menuOpen) {
      handoff(target);
      closeMenu();
    } else now(target);
  };
  return {
    deleting,
    cancelDelete: (): void => setDeleting(null),
    confirmDelete: (): void => {
      if (deleting === null || !stillThere(deleting)) return;
      setDeleting(null);
      commit({kind: 'delete', id: deleting.id});
    },
    /** Asks to delete the 매크로. */
    askDelete: (item: Macro): void => viaMenu(removeAfterMenu, askMacro, item),
    /** Asks to delete action `index` of the 매크로, or all of them for null. */
    askRemoveActions: (item: Macro, index: number | null): void =>
      viaMenu(removeActionsAfterMenu, removeActions, {item, index}),
  };
}
