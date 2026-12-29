import {useEffect, useState, type JSX, type PointerEventHandler} from 'react';
import {logFailure} from '@renderer/platform/logFailure';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {PanelActions, PanelHeader, PanelTitle} from '@renderer/ui/panels/Panel';
import styles from './toolWindowHeader.module.css';

interface ToolWindowHeaderProps {
  readonly pin?: {
    readonly value: boolean | null;
    readonly set: (value: boolean) => void;
  };
  readonly title: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly onPointerDown?: PointerEventHandler<HTMLDivElement>;
}

/** The title, pin and close controls shared by the detached tool windows. */
export function ToolWindowHeader({
  pin,
  title,
  closeLabel,
  onClose,
  onPointerDown,
}: ToolWindowHeaderProps): JSX.Element {
  const [localPin, setPinned] = useState<boolean | null>(null);
  const pinned = pin ? pin.value : localPin;
  const shared = pin !== undefined;
  useEffect(() => {
    if (shared) return;
    const api = window.llp;
    if (api === undefined) return;
    let active = true;
    api.window.toolAlwaysOnTop().then(
      value => {
        if (active) setPinned(value);
      },
      (cause: unknown) =>
        logFailure(api, 'Could not read the tool window pin', cause),
    );
    return () => {
      active = false;
    };
  }, [shared]);
  return (
    <PanelHeader
      className={onPointerDown === undefined ? styles.nativeDrag : styles.drag}
      onPointerDown={onPointerDown}
      data-notes-drag-title={
        onPointerDown === undefined ? undefined : 'detached'
      }
    >
      <PanelTitle title={title} />
      <PanelActions>
        <IconButton
          icon="push-pin"
          pressedIcon="push-pin-fill"
          label="항상 위"
          pressed={pinned ?? false}
          disabled={pinned === null}
          onMouseDown={event => event.preventDefault()}
          onPressedChange={value => {
            if (pin) {
              pin.set(value);
              return;
            }
            window.llp?.window.setToolAlwaysOnTop(value);
            setPinned(value);
          }}
        />
        <IconButton icon="x" label={closeLabel} onClick={onClose} />
      </PanelActions>
    </PanelHeader>
  );
}
