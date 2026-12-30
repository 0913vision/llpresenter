import {limitReason} from '@core/common/limitReason';
import {toggleTimer, resetTimer} from '../toolCommands';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {timerCommandLabels} from '@renderer/ui/keys/timerCommandLabels';
import {memo, type JSX, type ReactNode} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {Timer} from '@core/schema/tools/timers';
import {MAX_LIVE_TIMERS} from '@core/schema/tools/timerState';
import {useLive} from '@renderer/session/live';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {TimerValue} from './TimerValue';
import {TimerRowMenu} from './TimerRowMenu';
import type {Notice} from '@renderer/ui/popups/notices';
import styles from './TimerTab.module.css';

/** The icon pair on a compact timer row, disabled until a new timer is saved. */
export function TimerRowControls({
  running,
  toggle,
  reset,
  startReason,
  resetReason,
  tabIndex = -1,
  children,
}: {
  readonly running?: boolean;
  readonly toggle?: (() => void) | undefined;
  readonly reset?: (() => void) | undefined;
  readonly startReason?: string | undefined;
  readonly resetReason?: string | undefined;
  readonly tabIndex?: 0 | -1;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <>
      <IconButton
        className={styles.playIcon}
        tabIndex={tabIndex}
        icon={running ? 'pause' : 'play'}
        label={running ? timerCommandLabels.pause : timerCommandLabels.start}
        disabled={!toggle || startReason !== undefined}
        title={startReason}
        onClick={toggle}
      />
      {children}
      <IconButton
        className={styles.resetIcon}
        tabIndex={tabIndex}
        icon="refresh"
        label={timerCommandLabels.reset}
        disabled={!reset || resetReason !== undefined}
        title={resetReason}
        onClick={reset}
      />
    </>
  );
}

/** One 타이머 of the list: its value and its controls. */
export const TimerRow = memo(
  ({
    api,
    timer,
    tabIndex,
    editable = false,
    copyReason,
    onProblem,
    onRemove,
    editor,
    onInlineEdit,
  }: {
    readonly api: LlpApi;
    readonly timer: Timer;
    readonly tabIndex: 0 | -1;
    readonly editable?: boolean;
    readonly copyReason?: string | undefined;
    readonly onProblem?: ((notice: Notice) => void) | undefined;
    readonly onRemove?: ((timer: Timer) => void) | undefined;
    readonly editor?: ReactNode;
    readonly onInlineEdit?:
      ((timer: Timer, kind?: Timer['kind']) => void) | undefined;
  }): JSX.Element => {
    const run = useLive(view => view.state?.timers?.[timer.id]);
    const full = useLive(
      view => Object.keys(view.state?.timers ?? {}).length >= MAX_LIVE_TIMERS,
    );
    const running = run?.state === 'running';
    const resetReason =
      run === undefined ? '타이머가 멈춰 있습니다.' : undefined;
    const reason =
      run === undefined && full
        ? limitReason('타이머', MAX_LIVE_TIMERS, '시작')
        : undefined;
    const toggle = (): void =>
      toggleTimer(timer, command => api.live.send(command));
    const reset = (): void =>
      resetTimer(timer, command => api.live.send(command));
    const fields = (name: ReactNode): ReactNode =>
      editor ?? (
        <>
          {name ? (
            <div className={styles.name}>{name}</div>
          ) : (
            <TruncatedText
              className={styles.name}
              text={timer.name || '이름 없음'}
            />
          )}
          <div className={styles.value}>
            <TimerValue api={api} timer={timer} run={run} paddedMinutes />
          </div>
        </>
      );
    useWindowShortcuts([
      {id: `timer.${timer.id}.toggle`, run: toggle},
      {id: `timer.${timer.id}.reset`, run: reset},
    ]);
    return (
      <TimerRowMenu
        api={api}
        timer={timer}
        editable={editable}
        copyReason={copyReason}
        onProblem={onProblem}
        onRemove={onRemove}
        onEdit={kind => onInlineEdit?.(timer, kind)}
        editingInline={editor !== undefined}
        tabIndex={timer.kind === 'clock' ? tabIndex : -1}
        running={running}
      >
        {name =>
          timer.kind === 'clock' ? (
            fields(name)
          ) : (
            <TimerRowControls
              tabIndex={tabIndex}
              running={running}
              toggle={toggle}
              reset={reset}
              startReason={reason}
              resetReason={resetReason}
            >
              {fields(name)}
            </TimerRowControls>
          )
        }
      </TimerRowMenu>
    );
  },
);
