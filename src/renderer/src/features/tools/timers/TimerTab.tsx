import {useHistoryRows} from '@renderer/platform/undo/listHistory';
import {ToolAddFooter} from '../ToolAddFooter';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {limitReason} from '@core/common/limitReason';
import {useRef, useState, type JSX} from 'react';
import {createTimerId, type TimerId} from '@core/schema/common/ids';
import {MAX_TIMER_DEFINITIONS, type Timer} from '@core/schema/tools/timers';
import {nextTimerName, type TimerConfiguration} from '@core/timers';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import type {Notice} from '@renderer/ui/popups/notices';
import {deleteTimer, renameTimer, saveNewTimer} from './timerEdits';
import {useToolEditing} from '../useToolEditing';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import {WindowedTimers} from './WindowedTimers';
import {StageTimer} from '../stage/StageControls';
import {TimerRowEditor} from './TimerRowEditor';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import styles from './TimerTab.module.css';

/** The 타이머 tab of the 진행 tools. */
export function TimerTab({
  onProblem,
}: {
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const api = window.llp;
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
  const [inline, setInline] = useState<{
    readonly id: TimerId;
    readonly timer?: Timer;
    readonly kind?: Timer['kind'] | undefined;
    readonly name: string;
    readonly opener?: HTMLElement | undefined;
  } | null>(null);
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
  const [focused, setFocused] = useState<TimerId>();
  useHistoryRows(removal.history, {
    rows: timers,
    selected: focused,
    select: id => setFocused(createTimerId(id)),
    root,
  });
  const active = inline?.timer
    ? timers.some(timer => timer.id === inline.id)
      ? inline
      : null
    : inline;
  const saveInline = (
    name: string,
    configuration: TimerConfiguration | undefined,
  ): Promise<boolean> => {
    if (!active) return Promise.resolve(false);
    if (active.timer) {
      return reconfiguration.run({
        type: 'timer.rename',
        name: 'timers',
        timerId: active.id,
        timerName: name,
        ...(configuration === undefined ? {} : {configuration}),
      });
    }
    return configuration
      ? editing.run({id: active.id, name, ...configuration})
      : Promise.resolve(false);
  };
  const add = (): void => {
    if (active) return;
    setInline({
      id: createTimerId(crypto.randomUUID()),
      name: nextTimerName(timers.map(timer => timer.name)),
      opener:
        root.current?.querySelector<HTMLElement>('footer button') ?? undefined,
    });
  };
  return (
    <div className={styles.root} ref={root}>
      <StageTimer onProblem={onProblem} />
      {api && document === null ? (
        <DelayedBusyMark label="타이머 불러오는 중" />
      ) : null}
      {api ? (
        <WindowedTimers
          api={api}
          historyFocus={focused}
          timers={
            active && !active.timer
              ? timers.filter(timer => timer.id !== active.id)
              : timers
          }
          draftRow={
            active
              ? {
                  id: active.id,
                  pending: active.timer === undefined,
                  editor: (
                    <TimerRowEditor
                      key={active.id}
                      timer={active.timer}
                      name={active.name}
                      kind={active.kind}
                      locked={locked}
                      returnTo={active.opener}
                      onSave={saveInline}
                      onClose={() => setInline(null)}
                    />
                  ),
                }
              : undefined
          }
          onInlineEdit={(timer, kind) => {
            if (!active && !locked) {
              setInline({id: timer.id, timer, name: timer.name, kind});
            }
          }}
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
                  .run(
                    {
                      type: 'timer.delete',
                      name: 'timers',
                      timerId: timer.id,
                    },
                    'applied',
                    {ids: [timer.id], focus: timer.id},
                  )
                  .catch((cause: unknown) =>
                    console.error('Timer removal callback failed:', cause),
                  );
              },
            );
          }}
        />
      ) : null}
      <ToolAddFooter
        label="새 타이머"
        preserveClickFocus
        disabled={locked || reason !== undefined}
        title={reason}
        onClick={add}
      />
    </div>
  );
}
