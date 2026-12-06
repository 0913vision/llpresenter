import {useRef, useState, type JSX} from 'react';
import {Button} from '@renderer/ui/buttons/Button';
import {Menu} from '@renderer/ui/menus/Menu';
import {menuAvailability} from '@renderer/ui/menus/menuModel';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';

export function BroadcastDraftMenu({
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
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label="방송 메뉴"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={event => setAnchor(event.currentTarget)}
      >
        ⋯
      </Button>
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
          actions={[{label: '방송 삭제', primary: true, onSelect: onDelete}]}
        />
      ) : null}
    </>
  );
}
