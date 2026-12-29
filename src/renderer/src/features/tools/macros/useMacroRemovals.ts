import type {Macro} from '@core/schema/tools/macros';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import type {MacroEdit} from './macroEdits';

/**
 * Removes macros and actions once their menu has closed.
 */
export function useMacroRemovals({
  macros,
  locked,
  menuOpen,
  closeMenu,
  focusGrid,
  afterDelete,
  commit,
}: {
  readonly macros: readonly Macro[];
  readonly locked: boolean;
  readonly menuOpen: boolean;
  readonly closeMenu: () => void;
  readonly afterDelete: (item: Macro) => () => void;
  /** Keeps the focus in the grid while the deleted tile goes. */
  readonly focusGrid: () => void;
  readonly commit: (edit: MacroEdit, after?: () => void) => void;
}) {
  const stillThere = (item: Macro): boolean =>
    !locked && macros.some(value => value.id === item.id);
  const removeMacro = (item: Macro): void => {
    if (!stillThere(item)) return;
    focusGrid();
    commit({kind: 'delete', id: item.id}, afterDelete(item));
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
  const removeAfterMenu = useMenuHandoff<Macro>(menuOpen, removeMacro);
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
    /** Deletes the 매크로. */
    remove: (item: Macro): void => viaMenu(removeAfterMenu, removeMacro, item),
    /** Deletes action `index` of the 매크로, or all of them for null. */
    removeAction: (item: Macro, index: number | null): void =>
      viaMenu(removeActionsAfterMenu, removeActions, {item, index}),
  };
}
