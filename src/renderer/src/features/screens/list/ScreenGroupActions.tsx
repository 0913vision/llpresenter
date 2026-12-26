import {useState, type JSX} from 'react';
import type {Screen} from '@core/schema/screens/screens';
import type {MonitorInfo, MonitorList} from '@core/schema/screens/monitors';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import {menuButtonProps} from '@renderer/ui/menus/menuButton';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import type {NewScreen} from '../addScreen';
import {screenAddMenuEntries} from './screenMenuEntries';
import styles from './ScreenList.module.css';

/** Screen Configuration group controls for local System outputs. */
export function ScreenGroupActions({
  kind,
  label,
  reason,
  outputReason,
  on,
  screens,
  monitors,
  add,
  toggle,
}: {
  readonly kind: Screen['kind'];
  readonly label: string;
  readonly reason: string | undefined;
  readonly outputReason: string | undefined;
  readonly on: boolean;
  readonly screens: readonly Screen[];
  readonly monitors: MonitorList;
  readonly add: (
    kind: Screen['kind'],
    method: NewScreen['method'],
    monitor?: MonitorInfo,
  ) => void;
  readonly toggle: (on: boolean) => void;
}): JSX.Element {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const open = anchor !== null;
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const changeOpen = (next: boolean): void => {
    setAnchor(next ? button : null);
  };
  return (
    <div
      className={styles.actions}
      onKeyDown={event => {
        if (
          !hasModifier(event) &&
          ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
        ) {
          event.stopPropagation();
        }
      }}
    >
      <IconButton
        icon="mplay"
        label={`${label} 출력`}
        size="sm"
        pressed={on}
        disabled={outputReason !== undefined}
        title={
          outputReason ??
          (on ? `${label} 화면 모두 끄기` : `${label} 화면 모두 켜기`)
        }
        onPressedChange={toggle}
      />
      <IconButton
        ref={setButton}
        icon="plus"
        label={`새 ${label} 화면`}
        size="sm"
        menu
        expanded={open}
        disabled={reason !== undefined}
        title={reason}
        {...menuButtonProps({
          expanded: open,
          onExpandedChange: changeOpen,
          disabled: reason !== undefined,
        })}
      />
      {anchor !== null ? (
        <Menu
          enabledOnly
          returnTo={anchor}
          label={`${label} 화면 추가`}
          anchor={{kind: 'element', element: anchor}}
          onClose={() => setAnchor(null)}
          entries={screenAddMenuEntries({
            kind,
            screens,
            monitors,
            reason,
            add: (method, monitor) => {
              if (reason === undefined) add(kind, method, monitor);
            },
          })}
        />
      ) : null}
    </div>
  );
}
