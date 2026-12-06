import {PanelAction} from '@renderer/ui/panels/PanelActionSlot';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {limitReason} from '@core/common/limitReason';
import {useRef, useState, type JSX} from 'react';
import {createTimerId, type TimerId} from '@core/schema/common/ids';
import {MAX_TIMER_DEFINITIONS, type Timer} from '@core/schema/tools/timers';
import type {TimerConfiguration} from '@core/timers';
import {Button} from '@renderer/ui/buttons/Button';
import {PanelFooter} from '@renderer/ui/panels/Panel';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import type {Notice} from '@renderer/ui/popups/notices';
import {TimerDialog} from './TimerDialog';
import {
  deleteTimer,
  renameTimer,
  saveNewTimer,
  type NewTimer,
} from './timerEdits';
import {useToolEditing} from '../useToolEditing';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import {WindowedTimers} from './WindowedTimers';
import {StageTimer} from '../stage/StageControls';
import {TimerDraftEditor} from './TimerDraftEditor';
import {TimerAddPopover} from './TimerAddPopover';
import styles from './TimerTab.module.css';

function NewTimerDialog({
  locked,
  save,
  onClose,
}: {
  readonly locked: boolean;
  readonly save: (timer: NewTimer) => Promise<boolean>;
  readonly onClose: () => void;
}): JSX.Element {
  const [id] = useState(() => createTimerId(crypto.randomUUID()));
  return (
    <TimerDialog
      locked={locked}
      onClose={onClose}
      onSave={fields => save({id, ...fields})}
    />
  );
}

/** The 타이머 tab of the 진행 tools. */
export function TimerTab({
  onProblem,
}: {
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const api = window.llp;
  const draft: unknown = import.meta.env['VITE_TIMER_DRAFT'];
  const document = useSettingsDocument('timers', '타이머', onProblem);
  const root = useRef<HTMLDivElement>(null);
  const editing = useToolEditing({
    api,
    onProblem,
    write: saveNewTimer,
    area: {key: 'timers', label: '타이머', log: 'Could not edit timers'},
  });
  const removal = useToolEditing({
    api,
    onProblem,
    write: deleteTimer,
    area: {
      key: 'timer-delete',
      label: '타이머',
      log: 'Could not delete timer',
      deletions: {name: 'timers', of: () => true},
    },
  });
  const reconfiguration = useToolEditing({
    api,
    onProblem,
    write: renameTimer,
    area: {key: 'timer-edit', label: '타이머', log: 'Could not edit timer'},
  });
  useUndoKeys(root);
  const [adding, setAdding] = useState(false);
  const [inline, setInline] = useState<{
    readonly id: TimerId;
    readonly timer?: Timer;
    readonly opener?: HTMLButtonElement;
  } | null>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [newId, setNewId] = useState<TimerId | null>(null);
  const locked =
    editing.busy ||
    removal.busy ||
    reconfiguration.busy ||
    document?.access !== 'editable';
  const reason =
    document === null
      ? '타이머 불러오는 중'
      : document.access !== 'editable'
        ? NEWER_FILE_REASON
        : document.value.timers.length >= MAX_TIMER_DEFINITIONS
          ? limitReason('타이머', MAX_TIMER_DEFINITIONS)
          : undefined;
  const timers = document?.value.timers ?? [];
  const active = inline?.timer
    ? timers.some(timer => timer.id === inline.id)
      ? inline
      : null
    : inline;
  const saveInline = (
    name: string,
    configuration: TimerConfiguration,
  ): Promise<boolean> =>
    !active
      ? Promise.resolve(false)
      : active.timer
        ? reconfiguration.run({
            type: 'timer.rename',
            name: 'timers',
            timerId: active.id,
            timerName: name,
            configuration,
          })
        : editing.run({id: active.id, name, ...configuration});
  const footerAdd = (button: HTMLButtonElement): void => {
    if (draft === 'a') {
      if (!active) {
        setInline({id: createTimerId(crypto.randomUUID()), opener: button});
      }
    } else {
      setNewId(anchor ? null : createTimerId(crypto.randomUUID()));
      setAnchor(anchor ? null : button);
    }
  };
  return (
    <div className={styles.root} ref={root}>
      <StageTimer onProblem={onProblem} />
      {draft === 'a' || draft === 'b' ? null : (
        <PanelAction>
          <IconButton
            icon="plus"
            label="타이머 추가"
            disabled={locked || reason !== undefined}
            title={reason}
            onClick={() => setAdding(true)}
          />
        </PanelAction>
      )}
      {api ? (
        <WindowedTimers
          api={api}
          timers={
            active && !active.timer
              ? timers.filter(timer => timer.id !== active.id)
              : timers
          }
          cards={draft === 'b'}
          draftRow={
            active
              ? {
                  id: active.id,
                  pending: active.timer === undefined,
                  editor: (
                    <TimerDraftEditor
                      key={active.id}
                      layout="inline"
                      timer={active.timer}
                      locked={locked}
                      returnTo={active.opener}
                      onSave={saveInline}
                      onClose={() => setInline(null)}
                    />
                  ),
                }
              : undefined
          }
          onInlineEdit={
            draft === 'a'
              ? timer => {
                  if (!active && !locked) setInline({id: timer.id, timer});
                }
              : undefined
          }
          editable={!locked}
          copyReason={
            (document?.value.timers.length ?? 0) >= MAX_TIMER_DEFINITIONS
              ? limitReason('타이머', MAX_TIMER_DEFINITIONS)
              : undefined
          }
          onProblem={onProblem}
          onRemove={timer => {
            deleteSelection(
              1,
              () =>
                !locked &&
                document.value.timers.some(row => row.id === timer.id),
              () => {
                focusHistorySurface(root.current);
                removal
                  .run({
                    type: 'timer.delete',
                    name: 'timers',
                    timerId: timer.id,
                  })
                  .catch((cause: unknown) =>
                    console.error('Timer removal callback failed:', cause),
                  );
              },
            );
          }}
        />
      ) : null}
      {draft === 'a' || draft === 'b' ? (
        <PanelFooter>
          <Button
            icon="plus"
            variant="ghost"
            disabled={locked || reason !== undefined}
            title={reason}
            aria-haspopup={draft === 'b' ? 'dialog' : undefined}
            aria-expanded={draft === 'b' ? anchor !== null : undefined}
            onClick={event => footerAdd(event.currentTarget)}
          >
            새 타이머
          </Button>
        </PanelFooter>
      ) : null}
      {anchor && newId ? (
        <TimerAddPopover
          anchor={anchor}
          locked={locked}
          onSave={(name, configuration) =>
            editing.run({id: newId, name, ...configuration})
          }
          onClose={() => {
            setAnchor(null);
            setNewId(null);
          }}
        />
      ) : null}
      {adding ? (
        <NewTimerDialog
          locked={locked}
          save={editing.run}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </div>
  );
}
