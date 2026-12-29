import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {useRef, useState} from 'react';
import {Menu} from '@renderer/ui/menus/Menu';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {RenameField} from '@renderer/ui/fields/RenameField';
import {renameService} from '@renderer/features/service/list/serviceEdits';
import {useServiceActions} from '@renderer/features/service/list/useServiceActions';
import {useServicePicker} from './useServicePicker';
import {useServiceRowMenu} from './useServiceRowMenu';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {useShow} from '@renderer/session/show/showStore';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {RENAME_FAILED} from '@renderer/session/service/serviceProblem';
import {NAME_LIMIT} from '@core/schema/common/primitives';

const PICKER_WIDTH = 300;

/** The service picker shared by the order heading and File menu. */
export function useServicePickerMenu(
  onProblem: (notice: Notice) => void,
  restoreFocus: ((previousFocus: HTMLElement | null) => void) | undefined,
) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  const anchorRef = useRef<HTMLElement>(null);
  useUndoKeys(anchorRef, onProblem);
  const picker = useServicePicker(onProblem);
  const actions = useServiceActions({onProblem, onOpen: picker.close});
  const rows = useServiceRowMenu(onProblem, picker);
  const currentId = useShow(view => view.serviceId);
  const api = window.llp;
  // NOTE(0913vision): Closing the picker empties its list, so the service to
  // rename is kept from the moment 이름 바꾸기 is chosen.
  const [renaming, setRenaming] = useState<Pick<
    ServiceEntry,
    'id' | 'name'
  > | null>(null);
  const renameAfterMenu = useMenuHandoff(picker.open, setRenaming);
  const current = picker.entries.find(entry => entry.id === currentId);
  const openAt = (element: HTMLElement): void => {
    anchorRef.current = element;
    setAnchor(element);
    if (picker.open) return;
    const active = document.activeElement;
    opener.current = active?.closest('[role="menu"], [role="menubar"]')
      ? undefined
      : active instanceof HTMLElement && active !== document.body
        ? active
        : null;
    element.focus();
    picker.toggle();
  };
  const toggleAt = (element: HTMLElement): void => {
    opener.current = undefined;
    anchorRef.current = element;
    setAnchor(element);
    picker.toggle();
  };
  const overlays = (
    <>
      {picker.open && picker.ready && anchor ? (
        <Menu
          label="예배 선택"
          anchor={{kind: 'element', element: anchor}}
          width={PICKER_WIDTH}
          onClose={reason => {
            if (document.activeElement instanceof HTMLInputElement) {
              document.activeElement.blur();
            }
            if (reason !== 'outside' && opener.current !== undefined) {
              if (restoreFocus) restoreFocus(opener.current);
              else if (opener.current?.isConnected) {
                orderFocusTarget(opener.current).focus();
              }
            }
            opener.current = undefined;
            rows.cancelRename();
            picker.close();
          }}
          search={{
            value: picker.query,
            onChange: picker.setQuery,
            point: picker.point,
          }}
          entries={[
            ...picker.visible.map((entry): MenuEntry => ({
              kind: 'item',
              id: entry.id,
              label: entry.name,

              check: 'radio',
              checked: entry.id === currentId,
              onSelect: () => picker.select(entry),
              onMenu: anchor => rows.openMenu(entry, anchor),
              rename: rows.renameFor(entry),
            })),
            ...(picker.visible.length === 0
              ? []
              : [{kind: 'separator', id: 'service-actions'} as const]),
            {...actions.entries.newService, icon: undefined},
            actions.entries.versions,
            {
              kind: 'item',
              id: 'rename-open',
              label: '이름 바꾸기',
              ...menuAvailability(
                current === undefined
                  ? '열린 예배가 없습니다.'
                  : current.access === 'editable'
                    ? undefined
                    : NEWER_FILE_REASON,
              ),
              onSelect: () => {
                if (current !== undefined) {
                  renameAfterMenu({id: current.id, name: current.name});
                }
                picker.close();
              },
            },
          ]}
        />
      ) : null}
      {picker.guardDialog}
      {actions.dialogs}
      {rows.overlays}
    </>
  );
  const nameEditor =
    renaming !== null && renaming.id === currentId && api !== undefined ? (
      <RenameField
        inline
        name={renaming.name}
        label="예배 이름"
        rename={{
          maxLength: NAME_LIMIT,
          onCommit: async name => {
            const done = await renameService(api, renaming.id, name);
            if (!done) {
              onProblem(warningNotice('service:rename', RENAME_FAILED));
            }
            return done;
          },
          onClose: () => setRenaming(null),
        }}
      />
    ) : null;
  return {
    nameEditor,
    open: picker.open,
    busy: picker.busy,
    openAt,
    toggleAt,
    overlays,
  };
}
