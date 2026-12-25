import {useState, type JSX, type ReactNode} from 'react';
import {CommandScope} from '@renderer/ui/keys/commandDispatcher';
import {classNames} from '@renderer/ui/classNames';
import type {Workspace as WorkspaceId} from '@renderer/platform/WorkspaceNavigation';
import styles from './Workspace.module.css';

import {useWorkspaceEntry} from './useWorkspaceEntry';

/**
 * A workspace's frame that stays built while another workspace shows: hidden,
 * out of the focus order, and with its commands' keys off, so going back
 * shows it in the next frame instead of building it again, with the focus
 * where it was. Every workspace has one, built once: a switch never builds a
 * view again nor shows another one on the way.
 */
export function KeptFrame({
  workspace,
  visible,
  orderFocus,
  children,
}: {
  readonly workspace: WorkspaceId;
  readonly visible: boolean;
  readonly orderFocus?: number | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  // NOTE(0913vision): A hidden frame keeps the content it last showed, the
  // same elements, so React leaves it alone on a switch and only the frame
  // coming up is drawn again; what its parts follow on their own still
  // reaches them.
  const [kept, setKept] = useState(children);
  if (visible && kept !== children) setKept(children);
  const {frame, onFocus} = useWorkspaceEntry(workspace, visible, orderFocus);
  return (
    <div
      ref={frame}
      className={classNames(styles.frameSlot, !visible && styles.hiddenFrame)}
      data-workspace-frame={workspace}
      inert={!visible}
      aria-hidden={!visible}
      onFocus={onFocus}
    >
      <CommandScope value={visible ? 'visible' : 'hidden'}>
        {visible ? children : kept}
      </CommandScope>
    </div>
  );
}
