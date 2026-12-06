import {useRef, useState, type JSX} from 'react';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import {menuAvailability} from '@renderer/ui/menus/menuModel';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';

export function BroadcastMenu({
  title,
  deleteReason,
  onDelete,
}: {
  readonly title: string;
  readonly deleteReason: string | undefined;
  readonly onDelete: () => void;
}): JSX.Element {
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <IconButton
        ref={trigger}
        icon="more"
        label="방송 메뉴"
        size="sm"
        menu
        expanded={anchor !== undefined}
        onClick={event => setAnchor(event.currentTarget)}
      />
      {anchor ? (
        <Menu
          label="방송 메뉴"
          anchor={{kind: 'element', element: anchor}}
          onClose={() => setAnchor(undefined)}
          entries={[
            {
              kind: 'item',
              id: 'delete',
              label: '방송 삭제',
              danger: true,
              ...menuAvailability(deleteReason),
              onSelect: () => setConfirm(true),
            },
          ]}
        />
      ) : null}
      {confirm ? (
        <AlertDialog
          icon="warning"
          title={`‘${title}’ 방송을 삭제하시겠습니까?`}
          onCancel={() => setConfirm(false)}
          initialFocus="cancel"
          restoreFocus={() => trigger.current?.focus()}
          actions={[
            {
              label: '방송 삭제',
              primary: true,
              disabled: deleteReason !== undefined,
              title: deleteReason,
              onSelect: () => {
                setConfirm(false);
                onDelete();
              },
            },
          ]}
        />
      ) : null}
    </>
  );
}
