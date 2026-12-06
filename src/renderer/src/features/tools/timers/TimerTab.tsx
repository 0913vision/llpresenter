import {PanelAction} from '@renderer/ui/panels/PanelActionSlot';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {limitReason} from '@core/common/limitReason';
import {useRef, useState, type JSX} from 'react';
import {createTimerId} from '@core/schema/common/ids';
import {MAX_TIMER_DEFINITIONS} from '@core/schema/tools/timers';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import type {Notice} from '@renderer/ui/popups/notices';
import {TimerDialog} from './TimerDialog';
import {deleteTimer, saveNewTimer, type NewTimer} from './timerEdits';
import {useToolEditing} from '../useToolEditing';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import {WindowedTimers} from './WindowedTimers';
import {StageTimer} from '../stage/StageControls';
import {QuickTimerDraft} from './QuickTimerDraft';
import {QUICK_TIMER_ID} from './quickTimerDraftWrite';
import styles from './TimerTab.module.css';

function NewTimerDialog({
  locked,
  save,
  onClose,
  inline,
}: {
  readonly locked: boolean;
  readonly save: (timer: NewTimer) => Promise<boolean>;
  readonly onClose: () => void;
  readonly inline: boolean;
}): JSX.Element {
  const [id] = useState(() => createTimerId(crypto.randomUUID()));
  if (inline) {
    return (
      <TimerDialog
        inline
        locked={locked}
        onClose={onClose}
        onSave={(fields, name) =>
          save({id, ...fields, ...(name ? {name} : {})})
        }
      />
    );
  }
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
  useUndoKeys(root);
  const [adding, setAdding] = useState(false);
  const locked =
    editing.busy || removal.busy || document?.access !== 'editable';
  const reason =
    document === null
      ? '타이머 불러오는 중'
      : document.access !== 'editable'
        ? NEWER_FILE_REASON
        : document.value.timers.length >= MAX_TIMER_DEFINITIONS
          ? limitReason('타이머', MAX_TIMER_DEFINITIONS)
          : undefined;
  const timers = document?.value.timers ?? [];
  const add = adding ? (
    <NewTimerDialog
      locked={locked}
      save={editing.run}
      inline={draft === 'a'}
      onClose={() => setAdding(false)}
    />
  ) : null;
  return (
    <div className={styles.root} ref={root}>
      <StageTimer onProblem={onProblem} />
      <PanelAction>
        <IconButton
          icon="plus"
          label="타이머 추가"
          disabled={locked || reason !== undefined}
          title={reason}
          onClick={() => setAdding(open => (draft === 'a' ? !open : true))}
        />
      </PanelAction>
      {draft === 'a' ? add : null}
      {draft === 'b' && api ? (
        <QuickTimerDraft
          api={api}
          timer={timers.find(timer => timer.id === QUICK_TIMER_ID)}
          locked={locked}
          addReason={reason}
          onProblem={onProblem}
        />
      ) : null}
      {api ? (
        <WindowedTimers
          api={api}
          timers={
            draft === 'b'
              ? timers.filter(timer => timer.id !== QUICK_TIMER_ID)
              : timers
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
      {draft === 'a' ? null : add}
    </div>
  );
}
