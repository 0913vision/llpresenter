import {
  timerDateReason,
  timerTimeReason,
  type TimerConfiguration,
} from '@core/timers';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';
import {parseTimerDuration} from './TimerDurationFields';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

/** Types offered by the compact timer's context menu. */
export const TIMER_DRAFT_KINDS = [
  {value: 'countdown', label: '카운트다운'},
  {value: 'countdownTo', label: '시각까지'},
  {value: 'elapsed', label: '경과'},
] as const;

export type TimerDraftKind = (typeof TIMER_DRAFT_KINDS)[number]['value'];

/** Formats a duration for the drafts' single minutes-and-seconds field. */
export function draftDurationText(seconds: number): string {
  return [
    Math.floor(seconds / SECONDS_PER_MINUTE),
    seconds % SECONDS_PER_MINUTE,
  ]
    .map(part => String(part).padStart(2, '0'))
    .join(':');
}

/** Converts the compact time field into the selected timer configuration. */
export function draftTimerConfiguration(
  kind: TimerConfiguration['kind'],
  text: string,
  {date, overrun}: {readonly date: string; readonly overrun: boolean},
): {
  readonly configuration?: TimerConfiguration;
  readonly reason?: string;
} {
  if (kind === 'clock') return {configuration: {kind}};
  if (kind === 'countdownTo') {
    const time = text.trim();
    const reason = timerDateReason(date) ?? timerTimeReason(time);
    return reason ? {reason} : {configuration: {kind, date, time, overrun}};
  }
  const [minutes = '', seconds = '00', extra] = text.trim().split(':');
  if (extra !== undefined || !/^\d{2}$/u.test(seconds)) {
    return {reason: '시간을 분:초 형식으로 입력하십시오.'};
  }
  const result = parseTimerDuration(
    minutes,
    seconds,
    kind === 'elapsed' ? 0 : 1,
  );
  const duration = result.duration;
  if (duration === undefined) {
    return {
      reason:
        result.minutesReason ?? result.secondsReason ?? '시간을 확인하십시오.',
    };
  }
  return {
    configuration:
      kind === 'elapsed' ? {kind, start: duration} : {kind, duration, overrun},
  };
}

interface TimeCaret {
  readonly text: string;
  readonly caret: number;
}

/** Steps the unit under the caret and keeps the caret in that unit. */
export function stepTimerTime(
  configuration: Exclude<TimerConfiguration, {kind: 'clock'}>,
  field: TimeCaret,
  direction: 1 | -1,
): TimeCaret {
  const separator = field.text.indexOf(':');
  const left = separator < 0 || field.caret <= separator;
  const text =
    configuration.kind === 'countdownTo'
      ? stepClockTime(
          configuration.time,
          left ? direction * MINUTES_PER_HOUR : direction,
        )
      : stepDurationTime(
          configuration,
          left ? direction * SECONDS_PER_MINUTE : direction,
        );
  const nextSeparator = text.indexOf(':');
  const caret = left
    ? Math.max(
        0,
        nextSeparator +
          field.caret -
          (separator < 0 ? field.text.length : separator),
      )
    : Math.min(text.length, nextSeparator + field.caret - separator);
  return {text, caret};
}

function stepDurationTime(
  configuration: Extract<TimerConfiguration, {kind: 'countdown' | 'elapsed'}>,
  seconds: number,
): string {
  const elapsed = configuration.kind === 'elapsed';
  const current = elapsed ? configuration.start : configuration.duration;
  const next = current + seconds;
  return draftDurationText(
    next < (elapsed ? 0 : 1) || next > MAX_TIMER_SECONDS ? current : next,
  );
}

function stepClockTime(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = (hour ?? 0) * MINUTES_PER_HOUR + (minute ?? 0) + minutes;
  return draftDurationText((total + MINUTES_PER_DAY) % MINUTES_PER_DAY);
}
