import {useEffect, useState, type JSX, type PointerEventHandler} from 'react';
import {logFailure} from '@renderer/platform/logFailure';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {PanelActions, PanelHeader, PanelTitle} from '@renderer/ui/panels/Panel';
import styles from './toolWindowHeader.module.css';

interface ToolWindowHeaderProps {
  readonly title: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly onPointerDown?: PointerEventHandler<HTMLDivElement>;
}

/** The title, pin and close controls shared by the detached tool windows. */
export function ToolWindowHeader({
  title,
  closeLabel,
  onClose,
  onPointerDown,
}: ToolWindowHeaderProps): JSX.Element {
  const [pinned, setPinned] = useState<boolean | null>(null);
  useEffect(() => {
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
  }, []);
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
            window.llp?.window.setToolAlwaysOnTop(value);
            setPinned(value);
          }}
        />
        <IconButton icon="x" label={closeLabel} onClick={onClose} />
      </PanelActions>
    </PanelHeader>
  );
}
