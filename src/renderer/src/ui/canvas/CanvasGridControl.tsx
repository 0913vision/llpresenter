import {useId, useLayoutEffect, useState, type JSX} from 'react';
import {
  CANVAS_GRID_SPACING,
  type CanvasGrid,
} from '@core/schema/app/canvasGrid';
import {clamp} from '@core/common/range';
import {Button} from '../buttons/Button';
import {IconButton} from '../buttons/IconButton';
import {CheckRow} from '../choices/Checkbox';
import {useChoicePopup} from '../choices/useChoicePopup';
import {NumberField} from '../fields/NumberField';
import {openOnArrowDown} from '../menus/menuButton';
import {Popover} from '../popups/Popover';
import menuStyles from '../menus/Menu.module.css';
import frameBarStyles from './CanvasFrameBar.module.css';
import styles from './CanvasGridControl.module.css';

const SPACING_STEP = 10;

interface GridControlProps {
  readonly grid: CanvasGrid;
  readonly onChange: (change: Partial<CanvasGrid>) => void;
}

function GridSettings({
  anchor,
  grid,
  onChange,
  onClose,
}: GridControlProps & {
  readonly anchor: HTMLButtonElement;
  readonly onClose: () => void;
}): JSX.Element {
  const spacingId = useId();
  const {spacingPercent} = grid;
  const {min, max} = CANVAS_GRID_SPACING;
  const setSpacing = (value: number): void => onChange({spacingPercent: value});
  const {surface, onKeyDown} = useChoicePopup({
    anchor,
    closeWithinLayers: true,
    onClose,
    onEscape: onClose,
  });
  useLayoutEffect(() => {
    surface.current?.querySelector<HTMLElement>('[role="checkbox"]')?.focus();
  }, [surface]);
  return (
    <Popover returnTo={anchor}>
      <div className={menuStyles.layer}>
        <div
          ref={surface}
          role="dialog"
          aria-label="눈금"
          className={`${menuStyles.menu} ${styles.settings}`}
          onKeyDown={onKeyDown}
          onBlur={event => {
            const next = event.relatedTarget;
            if (
              next instanceof Node &&
              !event.currentTarget.contains(next) &&
              !anchor.contains(next)
            ) {
              onClose();
            }
          }}
        >
          <CheckRow
            label="화면의 눈금 표시"
            checked={grid.show}
            onChange={show => onChange({show})}
          />
          <CheckRow
            label="개체를 눈금에 맞춰 이동"
            checked={grid.snap}
            onChange={snap => onChange({snap})}
          />
          <div className={styles.spacing}>
            <label htmlFor={spacingId}>간격</label>
            <div className={frameBarStyles.zoom}>
              <IconButton
                icon="min"
                label="간격 줄이기"
                disabled={spacingPercent <= min}
                onClick={() =>
                  setSpacing(
                    clamp(spacingPercent - SPACING_STEP, CANVAS_GRID_SPACING),
                  )
                }
              />
              <NumberField
                id={spacingId}
                className={styles.spacingValue}
                title="슬라이드 너비 기준"
                value={spacingPercent}
                min={min}
                max={max}
                suffix="%"
                inputMode="numeric"
                updateOn="commit"
                onChange={setSpacing}
              />
              <IconButton
                icon="plus"
                label="간격 늘리기"
                disabled={spacingPercent >= max}
                onClick={() =>
                  setSpacing(
                    clamp(spacingPercent + SPACING_STEP, CANVAS_GRID_SPACING),
                  )
                }
              />
            </div>
          </div>
        </div>
      </div>
    </Popover>
  );
}

/** The editor's grid settings button and popover. */
export function CanvasGridControl(props: GridControlProps): JSX.Element {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={setTrigger}
        icon="grid"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={event =>
          openOnArrowDown(event, {expanded: open, onExpandedChange: setOpen})
        }
      >
        눈금
      </Button>
      {open && trigger !== null ? (
        <GridSettings
          {...props}
          anchor={trigger}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
