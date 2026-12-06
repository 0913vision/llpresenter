import {useRef, useState, type JSX} from 'react';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextField} from '@renderer/ui/fields/TextField';
import {Button} from '@renderer/ui/buttons/Button';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {parseTimerDuration, TimerDurationFields} from './TimerDurationFields';
import {TimerOverrunField} from './TimerOverrunField';
import {
  localDateText,
  timerDateReason,
  timerTimeReason,
  type TimerConfiguration,
  type TimerEditDraft,
} from '@core/timers';
import styles from './TimerTab.module.css';

const KINDS = [
  {value: 'countdown', label: '카운트다운'},
  {value: 'countdownTo', label: '날짜와 시각'},
  {value: 'elapsed', label: '경과'},
  {value: 'clock', label: '시계'},
] as const;
const SECONDS_PER_MINUTE = 60;
/**
 * A new countdown starts at 5분. ProPresenter's timer article names no default
 * duration, so this is our own; an elapsed timer starts from 0.
 */
const NEW_COUNTDOWN_SECONDS = 300;

function initialDuration(initial: TimerEditDraft | undefined): number {
  if (initial?.kind === 'countdown') return initial.duration;
  if (initial?.kind === 'elapsed') return initial.start;
  return initial === undefined ? NEW_COUNTDOWN_SECONDS : 0;
}

type TimerDialogProps = {
  readonly locked: boolean;
  readonly onClose: () => void;
} & (
  | {
      readonly initial?: undefined;
      readonly onSave: (fields: TimerConfiguration) => Promise<boolean>;
      readonly inline?: false;
    }
  | {
      readonly initial?: undefined;
      readonly inline: true;
      readonly onSave: (
        fields: TimerConfiguration,
        name: string,
      ) => Promise<boolean>;
    }
  | {
      readonly initial: TimerEditDraft;
      readonly inline?: false;
      readonly onSave: (fields: TimerEditDraft) => Promise<boolean>;
    }
);

/** The dialog that makes a 타이머 of any kind or changes one. */
export function TimerDialog(props: TimerDialogProps): JSX.Element {
  const {initial, locked, onClose} = props;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TimerEditDraft['kind']>(
    initial?.kind ?? 'countdown',
  );
  const typed = useRef(false);
  const [minutes, setMinutes] = useState(() =>
    String(Math.floor(initialDuration(initial) / SECONDS_PER_MINUTE)),
  );
  const [seconds, setSeconds] = useState(() =>
    String(initialDuration(initial) % SECONDS_PER_MINUTE),
  );
  const [overrun, setOverrun] = useState(
    initial?.kind === 'countdown' || initial?.kind === 'countdownTo'
      ? initial.overrun
      : true,
  );
  const [date, setDate] = useState(() =>
    initial?.kind === 'countdownTo' ? initial.date : localDateText(new Date()),
  );
  const [time, setTime] = useState(
    initial?.kind === 'countdownTo' ? initial.time : '12:00',
  );
  const duration = parseTimerDuration(
    minutes,
    seconds,
    kind === 'elapsed' ? 0 : 1,
  );
  const dateReason = timerDateReason(date);
  const timeReason = timerTimeReason(time);
  const configuration = (): TimerEditDraft | undefined => {
    switch (kind) {
      case 'clock':
        return {kind};
      case 'countdownTo':
        return dateReason || timeReason
          ? undefined
          : {kind, date, time, overrun};
      case 'countdown':
        return duration.duration === undefined
          ? undefined
          : {kind, duration: duration.duration, overrun};
      case 'elapsed':
        return duration.duration === undefined
          ? undefined
          : {kind, start: duration.duration};
    }
  };
  const fields = configuration();
  const reason =
    kind === 'countdownTo'
      ? (dateReason ?? timeReason)
      : kind === 'clock'
        ? undefined
        : (duration.minutesReason ?? duration.secondsReason);
  const save = (): void => {
    if (locked || !fields) return;
    const saving = props.inline
      ? props.onSave(fields, name.trim())
      : props.onSave(fields);
    saving
      .then(saved => {
        if (saved) onClose();
      })
      .catch((cause: unknown) =>
        console.error('Timer save callback failed:', cause),
      );
  };
  const properties = (
    <Properties className={props.inline ? styles.draftFields : undefined}>
      {props.inline ? (
        <PropertyRow label="이름">
          {({controlId}) => (
            <TextField
              id={controlId}
              block
              value={name}
              onChange={setName}
              autoFocus
              maxLength={NAME_LIMIT}
              readOnly={locked}
            />
          )}
        </PropertyRow>
      ) : null}
      <PropertyRow label="종류">
        {({controlId}) => (
          <SelectMenu
            id={controlId}
            aria-label="타이머 종류"
            block
            disabled={locked}
            value={kind}
            onChange={next => {
              setKind(next);
              if (initial || typed.current) return;
              const start = next === 'elapsed' ? 0 : NEW_COUNTDOWN_SECONDS;
              setMinutes(String(Math.floor(start / SECONDS_PER_MINUTE)));
              setSeconds(String(start % SECONDS_PER_MINUTE));
            }}
            options={KINDS}
          />
        )}
      </PropertyRow>
      {kind === 'countdown' || kind === 'elapsed' ? (
        <TimerDurationFields
          minutes={minutes}
          seconds={seconds}
          onMinutesChange={value => {
            typed.current = true;
            setMinutes(value);
          }}
          onSecondsChange={value => {
            typed.current = true;
            setSeconds(value);
          }}
          disabled={locked}
          minimum={kind === 'elapsed' ? 0 : 1}
          autoFocus={!props.inline}
        />
      ) : null}
      {kind === 'countdownTo' ? (
        <PropertyRow label="날짜">
          {({controlId}) => (
            <TextField
              id={controlId}
              aria-label="날짜"
              block
              value={date}
              onChange={setDate}
              maxLength={10}
              placeholder="YYYY-MM-DD"
              readOnly={locked}
              invalid={dateReason !== undefined}
              invalidReason={dateReason}
            />
          )}
        </PropertyRow>
      ) : null}
      {kind === 'countdownTo' ? (
        <PropertyRow label="시각">
          {({controlId}) => (
            <TextField
              id={controlId}
              aria-label="시각"
              block
              value={time}
              onChange={setTime}
              maxLength={5}
              placeholder="HH:mm"
              readOnly={locked}
              invalid={timeReason !== undefined}
              invalidReason={timeReason}
            />
          )}
        </PropertyRow>
      ) : null}
      {kind === 'countdown' || kind === 'countdownTo' ? (
        <TimerOverrunField
          value={overrun}
          onChange={setOverrun}
          disabled={locked}
        />
      ) : null}
      {props.inline ? (
        <div className={styles.draftActions}>
          <Button onClick={onClose}>취소</Button>
          <Button
            variant="primary"
            disabled={locked || fields === undefined}
            title={reason}
            onClick={save}
          >
            추가
          </Button>
        </div>
      ) : null}
    </Properties>
  );
  if (props.inline) {
    return (
      <section className={styles.draftEditor} aria-label="타이머 추가">
        {properties}
      </section>
    );
  }
  return (
    <Dialog
      title={initial ? '타이머 수정' : '타이머 추가'}
      size="s"
      onCancel={onClose}
      primary={{
        label: initial ? '저장' : '추가',
        disabled: locked || fields === undefined,
        title: reason,
        onSelect: save,
      }}
    >
      {properties}
    </Dialog>
  );
}
