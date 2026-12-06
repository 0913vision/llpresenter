import {useState, type JSX} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {limitReason} from '@core/common/limitReason';
import {MAX_LIVE_TIMERS} from '@core/schema/tools/timerState';
import type {Timer} from '@core/schema/tools/timers';
import {
  localDateText,
  timerTimeReason,
  type TimerConfiguration,
} from '@core/timers';
import {useLive} from '@renderer/session/live';
import {Button} from '@renderer/ui/buttons/Button';
import {TextField} from '@renderer/ui/fields/TextField';
import type {Notice} from '@renderer/ui/popups/notices';
import {useToolEditing} from '../useToolEditing';
import {resetTimer, toggleTimer} from '../toolCommands';
import {TimerValue} from './TimerValue';
import {QUICK_TIMER_ID, saveQuickTimerDraft} from './quickTimerDraftWrite';
import styles from './TimerTab.module.css';

const PRESET_MINUTES = [1, 5, 10];
const SECONDS_PER_MINUTE = 60;

function currentTime(date: Date): string {
  return [date.getHours(), date.getMinutes()]
    .map(part => String(part).padStart(2, '0'))
    .join(':');
}

function nextTargetDate(time: string): string {
  const now = new Date();
  if (time <= currentTime(now)) now.setDate(now.getDate() + 1);
  return localDateText(now);
}

/** The draft strip starts a countdown with a preset or a local target time. */
export function QuickTimerDraft({
  api,
  timer,
  locked,
  addReason,
  onProblem,
}: {
  readonly api: LlpApi;
  readonly timer: Timer | undefined;
  readonly locked: boolean;
  readonly addReason: string | undefined;
  readonly onProblem: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const editing = useToolEditing({
    api,
    onProblem,
    write: saveQuickTimerDraft,
    area: {
      key: 'quick-timer-draft',
      label: '빠른 타이머',
      log: 'Could not set quick timer',
    },
  });
  const [enteringTime, setEnteringTime] = useState(false);
  const [time, setTime] = useState('');
  const run = useLive(view => view.state?.timers?.[QUICK_TIMER_ID]);
  const full = useLive(
    view => Object.keys(view.state?.timers ?? {}).length >= MAX_LIVE_TIMERS,
  );
  const reason =
    (timer === undefined ? addReason : undefined) ??
    (run === undefined && full
      ? limitReason('타이머', MAX_LIVE_TIMERS, '시작')
      : undefined);
  const disabled = locked || editing.busy || reason !== undefined;
  const timeReason = timerTimeReason(time);
  const start = (configuration: TimerConfiguration): void => {
    editing
      .run(configuration)
      .then(saved => {
        if (!saved) return;
        api.live.send({
          type: 'live.batch',
          commands: [
            {type: 'timer.reset', timerId: QUICK_TIMER_ID},
            {type: 'timer.start', timerId: QUICK_TIMER_ID},
          ],
        });
        setEnteringTime(false);
      })
      .catch((cause: unknown) =>
        console.error('Quick timer start failed:', cause),
      );
  };
  return (
    <section className={styles.quickDraft} aria-label="빠른 시작">
      <div className={styles.quickPresets}>
        <span className={styles.quickLabel}>빠른 시작</span>
        {PRESET_MINUTES.map(minutes => (
          <Button
            key={minutes}
            disabled={disabled}
            title={reason}
            onClick={() => {
              start({
                kind: 'countdown',
                duration: minutes * SECONDS_PER_MINUTE,
                overrun: false,
              });
            }}
          >
            {minutes}분
          </Button>
        ))}
        <Button
          disabled={disabled}
          title={reason}
          aria-expanded={enteringTime}
          onClick={() => setEnteringTime(open => !open)}
        >
          시각까지
        </Button>
      </div>
      {enteringTime ? (
        <div className={styles.quickPresets}>
          <TextField
            aria-label="시각"
            value={time}
            onChange={setTime}
            maxLength={5}
            placeholder="HH:mm"
            readOnly={disabled}
          />
          <Button
            variant="primary"
            disabled={disabled || timeReason !== undefined}
            title={reason ?? timeReason}
            onClick={() => {
              start({
                kind: 'countdownTo',
                date: nextTargetDate(time),
                time,
                overrun: false,
              });
            }}
          >
            시작
          </Button>
        </div>
      ) : null}
      {timer && run ? (
        <div className={styles.reading}>
          <div className={styles.value}>
            <TimerValue api={api} timer={timer} run={run} />
          </div>
          <Button disabled={editing.busy} onClick={() => toggleTimer(timer)}>
            {run.state === 'running' ? '정지' : '시작'}
          </Button>
          <Button disabled={editing.busy} onClick={() => resetTimer(timer)}>
            처음으로
          </Button>
        </div>
      ) : null}
    </section>
  );
}
