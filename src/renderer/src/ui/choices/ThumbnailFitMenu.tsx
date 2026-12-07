import {useState, type JSX} from 'react';
import {fitThumbnailPercent, type ThumbnailGridMeasure} from '@core/slides';
import {Button} from '../buttons/Button';
import {Menu} from '../menus/Menu';
import {menuButtonProps} from '../menus/menuButton';
import {menuAvailability} from '../menus/menuModel';
import type {ListWorkspace} from '../lists/workspace';

const FIT_COLUMNS = [3, 4, 5, 6] as const;

/** Sets the size once for the chosen number of columns. */
export function ThumbnailFitMenu({
  grid,
  onSelect,
  disabled,
  workspace,
}: {
  readonly grid: ThumbnailGridMeasure | undefined;
  readonly onSelect: (percent: number) => void;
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
          entries={FIT_COLUMNS.map(columns => {
            const percent =
              grid === undefined
                ? undefined
                : fitThumbnailPercent(grid, columns);
            return {
              kind: 'item',
              id: String(columns),
              label: `가로 ${columns}칸`,
              ...menuAvailability(
                percent === undefined
                  ? '현재 너비에서는 이 칸 수에 맞출 수 없습니다.'
                  : undefined,
              ),
              onSelect: () => {
                if (percent !== undefined) onSelect(percent);
              },
            };
          })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
