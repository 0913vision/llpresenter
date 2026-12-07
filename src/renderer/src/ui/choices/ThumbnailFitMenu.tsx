import {useState, type JSX} from 'react';
import {
  THUMBNAIL_FIT_COLUMNS,
  type ThumbnailFitColumns,
} from '@core/schema/app/thumbnailFit';
import {Button} from '../buttons/Button';
import {Menu} from '../menus/Menu';
import {menuButtonProps} from '../menus/menuButton';
import type {ListWorkspace} from '../lists/workspace';

/** Chooses how many slide thumbnails fit across the grid. */
export function ThumbnailFitMenu({
  columns,
  onSelect,
  disabled,
  workspace,
}: {
  readonly columns: ThumbnailFitColumns | null;
  readonly onSelect: (columns: ThumbnailFitColumns) => void;
  readonly disabled: boolean;
  readonly workspace: ListWorkspace;
}): JSX.Element {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={setTrigger}
        variant="ghost"
        disabled={disabled}
        aria-pressed={columns !== null}
        onMouseDown={event => {
          if (workspace === 'show') event.preventDefault();
        }}
        {...menuButtonProps({
          expanded: open,
          onExpandedChange: setOpen,
          disabled,
        })}
      >
        맞춤
      </Button>
      {open && trigger !== null ? (
        <Menu
          label="맞춤"
          anchor={{kind: 'element', element: trigger}}
          entries={THUMBNAIL_FIT_COLUMNS.map(value => ({
            kind: 'item',
            id: String(value),
            label: `가로 ${value}칸`,
            check: 'radio',
            checked: columns === value,
            onSelect: () => onSelect(value),
          }))}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
