import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {
  openMenuFromKey,
  pointerMenuAnchor,
} from '@renderer/ui/menus/contextMenu';
import {useRef, useState, type JSX, type ReactNode} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {Timer} from '@core/schema/tools/timers';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {Menu} from '@renderer/ui/menus/Menu';
import type {Notice} from '@renderer/ui/popups/notices';
import {createTimerId} from '@core/schema/common/ids';
import {duplicateTimer, renameTimer, saveTimerOverrun} from './timerEdits';
import {useDuplicateShortcut} from '../useDuplicateShortcut';
import {useTimerEditDialog} from './useTimerEditDialog';
import {useToolEditing} from '../useToolEditing';
import {classNames} from '@renderer/ui/classNames';
import {TIMER_DRAFT_KINDS, type TimerDraftKind} from './timerDraftFields';
import styles from './TimerTab.module.css';
import {namedToolMenuEntries, toolMenuReason} from '../toolMenuEntries';
import {
  menuAvailability,
  type MenuAnchor,
  type MenuItem,
} from '@renderer/ui/menus/menuModel';

function overrunEntry(
  timer: Timer,
  reason: string | undefined,
  change: (enabled: boolean) => void,
): MenuItem[] {
  if (timer.kind !== 'countdown' && timer.kind !== 'countdownTo') return [];
  return [
    {
      kind: 'item',
      id: 'timer-zero',
      label: '0에 도달하면',
      ...menuAvailability(reason),
      submenu: [false, true].map(enabled => ({
        kind: 'item',
        id: String(enabled),
        label: enabled ? '계속' : '멈춤',
        check: 'radio',
        checked: (timer.overrun ?? true) === enabled,
        onSelect: () => change(enabled),
      })),
    },
  ];
}

function kindEntry(
  timer: Timer,
  reason: string | undefined,
  change: (kind: TimerDraftKind) => void,
): MenuItem {
  return {
    kind: 'item',
    id: 'timer-kind',
    label: '종류',
    ...menuAvailability(reason),
    submenu: TIMER_DRAFT_KINDS.map(({value, label}) => ({
      kind: 'item',
      id: value,
      label,
      check: 'radio',
      checked: timer.kind === value,
      onSelect: () => change(value),
    })),
  };
}

function TimerNameDialog({
  timer,
  locked,
  save,
  onClose,
}: {
  readonly timer: Timer;
  readonly locked: boolean;
  readonly save: (name: string) => Promise<boolean>;
  readonly onClose: () => void;
}): JSX.Element {
  return (
    <RenameDialog
      name={timer.name}
      title="타이머 이름 바꾸기"
      locked={locked}
      rename={{
        maxLength: NAME_LIMIT,
        onCommit: save,
        onClose: onClose,
      }}
    />
  );
}

/**
 * Wraps a 타이머 row with its context menu and the dialogs it opens; `copyReason`
 * is why 복제 can't run apart from a lock.
 */
export function TimerRowMenu({
  api,
  timer,
  editable,
  copyReason,
  onProblem,
  onRemove,
  children,
  onInlineEdit,
  editingInline,
  running,
}: {
  readonly api: LlpApi;
  readonly timer: Timer;
  readonly editable: boolean;
  /** Why 복제 can't run apart from a lock, such as a full list. */
  readonly copyReason?: string | undefined;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly onRemove: ((timer: Timer) => void) | undefined;
  readonly children: ReactNode;
  readonly onInlineEdit?: ((kind?: TimerDraftKind) => void) | undefined;
  readonly editingInline: boolean;
  readonly running: boolean;
}): JSX.Element {
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const removeAfterMenu = useMenuHandoff(menu !== null, () =>
    onRemove?.(timer),
  );
  const [renaming, setRenaming] = useState(false);
  const renameAfterMenu = useMenuHandoff(menu !== null, () =>
    setRenaming(true),
  );
  const editing = useToolEditing({
    api,
    onProblem,
    write: renameTimer,
    area: {
      key: 'timer-name',
      label: '타이머 이름',
      log: 'Could not rename timer',
    },
  });
  const copying = useToolEditing({
    api,
    onProblem,
    write: duplicateTimer,
    area: {
      key: 'timer-copy',
      label: '타이머 복제',
      log: 'Could not copy timer',
    },
  });
  const zero = useToolEditing({
    api,
    onProblem,
    write: saveTimerOverrun,
    area: {
      key: 'timer-zero',
      label: '타이머',
      log: 'Could not edit countdown behavior',
    },
  });
  const locked = !editable || editing.busy || zero.busy;
  const reason = toolMenuReason(locked, editing.busy || zero.busy);
  const inlineAfterMenu = useMenuHandoff<TimerDraftKind | 'edit'>(
    menu !== null,
    kind => onInlineEdit?.(kind === 'edit' ? undefined : kind),
  );
  const change = useTimerEditDialog({
    api,
    timer,
    menuOpen: menu !== null,
    locked,
    onProblem,
  });
  const duplicateReason = !editable
    ? toolMenuReason(true)
    : editing.busy || copying.busy
      ? toolMenuReason(true, true)
      : copyReason;
  const duplicate = (): void => {
    copying
      .run({id: timer.id, copyId: createTimerId(crypto.randomUUID())})
      .catch((cause: unknown) =>
        console.error('Timer copy callback failed:', cause),
      );
  };
  const row = useRef<HTMLElement>(null);
  useDuplicateShortcut({
    itemAt: event =>
      event.target instanceof Node && row.current?.contains(event.target)
        ? timer
        : undefined,
    reason: duplicateReason,
    run: duplicate,
  });
  return (
    <section
      ref={row}
      className={classNames(styles.row, onInlineEdit && styles.compactRow)}
      data-running={onInlineEdit && running ? true : undefined}
      data-preserve-click-focus={onInlineEdit ? '' : undefined}
      role="group"
      aria-label={timer.name || '이름 없음'}
      tabIndex={-1}
      onDoubleClick={event => {
        if (
          !locked &&
          !editingInline &&
          event.target instanceof Element &&
          event.currentTarget.contains(event.target) &&
          !event.target.closest('button, form')
        ) {
          onInlineEdit?.();
        }
      }}
      onContextMenu={event => {
        if (editingInline) return;
        event.preventDefault();
        event.stopPropagation();
        setMenu(pointerMenuAnchor(event));
      }}
      onKeyDown={event => {
        if (!editingInline) openMenuFromKey(event, setMenu);
      }}
    >
      {children}
      {menu ? (
        <Menu
          context
          label="타이머"
          anchor={menu}
          onClose={() => setMenu(null)}
          entries={[
            ...(onInlineEdit
              ? [
                  kindEntry(timer, reason, inlineAfterMenu),
                  ...overrunEntry(timer, reason, overrun => {
                    zero
                      .run({id: timer.id, overrun})
                      .catch((cause: unknown) =>
                        console.error(
                          'Timer zero behavior callback failed:',
                          cause,
                        ),
                      );
                  }),
                ]
              : []),
            ...namedToolMenuEntries({
              reason,
              edit: onInlineEdit ? () => inlineAfterMenu('edit') : change.open,
              rename: () => renameAfterMenu(true),
              duplicate,
              duplicateReason,
              remove: onRemove
                ? () => {
                    removeAfterMenu(true);
                    setMenu(null);
                  }
                : undefined,
            }),
          ]}
        />
      ) : null}
      {change.dialog}
      {renaming ? (
        <TimerNameDialog
          timer={timer}
          locked={locked}
          onClose={() => setRenaming(false)}
          save={timerName =>
            editing.run(
              {
                type: 'timer.rename',
                name: 'timers',
                timerId: timer.id,
                timerName,
              },
              'saved',
            )
          }
        />
      ) : null}
    </section>
  );
}
