import {limitReason} from '@core/common/limitReason';
import {toggleTimer, resetTimer} from '../toolCommands';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {timerCommandLabels} from '@renderer/ui/keys/timerCommandLabels';
import {memo, type JSX, type ReactNode} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {Timer} from '@core/schema/tools/timers';
import {MAX_LIVE_TIMERS} from '@core/schema/tools/timerState';
import {useLive} from '@renderer/session/live';
import {Button} from '@renderer/ui/buttons/Button';
import {Icon} from '@renderer/ui/Icon';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {TimerValue} from './TimerValue';
import {TimerRowMenu} from './TimerRowMenu';
import type {Notice} from '@renderer/ui/popups/notices';
import type {TimerDraftKind} from './timerDraftFields';
import styles from './TimerTab.module.css';

/** A countdown's length as the 분 and 초 fields of its dialog: 30초, 1분, 2분 30초. */
function durationText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest}초`;
  return rest === 0 ? `${minutes}분` : `${minutes}분 ${rest}초`;
}

function kindText(timer: Timer): string {
  switch (timer.kind) {
    case 'countdown':
      return durationText(timer.duration);
    case 'countdownTo':
      return `${timer.date ? `${timer.date} ` : ''}${timer.time}까지`;
    case 'elapsed':
      return '경과';
    case 'clock':
      return '시계';
  }
}

/** The icon pair on a compact timer row, disabled until a new timer is saved. */
export function TimerRowControls({
  running,
  toggle,
  reset,
  startReason,
  resetReason,
  children,
}: {
  readonly running?: boolean;
  readonly toggle?: (() => void) | undefined;
  readonly reset?: (() => void) | undefined;
  readonly startReason?: string | undefined;
  readonly resetReason?: string | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <>
      <IconButton
        className={styles.playIcon}
        icon={running ? 'pause' : 'play'}
        label={running ? timerCommandLabels.pause : timerCommandLabels.start}
        disabled={!toggle || startReason !== undefined}
        title={startReason}
        onClick={toggle}
      />
      {children}
      <IconButton
        className={styles.resetIcon}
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
    editable = false,
    copyReason,
    onProblem,
    onRemove,
    editor,
    onInlineEdit,
  }: {
    readonly api: LlpApi;
    readonly timer: Timer;
    readonly editable?: boolean;
    readonly copyReason?: string | undefined;
    readonly onProblem?: ((notice: Notice) => void) | undefined;
    readonly onRemove?: ((timer: Timer) => void) | undefined;
    readonly editor?: ReactNode;
    readonly onInlineEdit?:
      ((timer: Timer, kind?: TimerDraftKind) => void) | undefined;
  }): JSX.Element => {
    const run = useLive(view => view.state?.timers?.[timer.id]);
    const full = useLive(
      view => Object.keys(view.state?.timers ?? {}).length >= MAX_LIVE_TIMERS,
    );
    const running = run?.state === 'running';
    const compact = onInlineEdit !== undefined;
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
    const compactFields = editor ?? (
      <>
        <TruncatedText
          className={styles.compactName}
          text={timer.name || '이름 없음'}
        />
        <div className={styles.compactValue}>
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
        onInlineEdit={onInlineEdit && (kind => onInlineEdit(timer, kind))}
        editingInline={editor !== undefined}
        running={running}
      >
        {compact ? (
          timer.kind === 'clock' ? (
            compactFields
          ) : (
            <TimerRowControls
              running={running}
              toggle={toggle}
              reset={reset}
              startReason={reason}
              resetReason={resetReason}
            >
              {compactFields}
            </TimerRowControls>
          )
        ) : (
          <>
            <div className={styles.heading}>
              <Icon name="timer" size={16} />
              <TruncatedText
                className={styles.name}
                text={timer.name || '이름 없음'}
              />
              <span className={styles.kind}>{kindText(timer)}</span>
            </div>
            <div className={styles.reading}>
              <div className={styles.value}>
                <TimerValue api={api} timer={timer} run={run} />
              </div>
              {timer.kind === 'clock' ? null : (
                <div className={styles.actions}>
                  <Button
                    disabled={reason !== undefined}
                    title={reason}
                    onClick={toggle}
                  >
                    {running
                      ? timerCommandLabels.pause
                      : timerCommandLabels.start}
                  </Button>
                  <Button
                    disabled={run === undefined}
                    title={resetReason}
                    onClick={reset}
                  >
                    {timerCommandLabels.reset}
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </TimerRowMenu>
    );
  },
);
