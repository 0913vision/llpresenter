import {
  timerDateReason,
  timerTimeReason,
  type TimerConfiguration,
} from './timerConfiguration';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

const SECONDS_MAX = SECONDS_PER_MINUTE - 1;
const MAX_MINUTES = Math.floor(MAX_TIMER_SECONDS / SECONDS_PER_MINUTE);
const FORMAT_REASON =
  '시간을 분 단위 숫자, 분:초 또는 시:분:초 형식으로 입력하십시오.';

function wholeNumber(text: string, max: number): boolean {
  return (
    /^\d+$/u.test(text) &&
    Number.isSafeInteger(Number(text)) &&
    Number(text) <= max
  );
}

/**
 * Reads the minutes and seconds fields as a duration in seconds, or the reason
 * they can't be one; the duration must be at least `minimum` seconds.
 */
export function parseTimerDuration(
  minutes: string,
  seconds: string,
  minimum: 0 | 1 = 1,
) {
  const minutesReason = wholeNumber(minutes, MAX_MINUTES)
    ? undefined
    : '분은 0 이상으로 입력하십시오.';
  const secondsReason = wholeNumber(seconds, SECONDS_MAX)
    ? undefined
    : '초는 0에서 59 사이로 입력하십시오.';
  const duration = Number(minutes) * SECONDS_PER_MINUTE + Number(seconds);
  const totalReason =
    duration < minimum
      ? '시간을 0보다 크게 지정하십시오.'
      : duration > MAX_TIMER_SECONDS
        ? '시간이 너무 깁니다.'
        : undefined;
  return {
    minutesReason: minutesReason ?? totalReason,
    secondsReason,
    duration:
      minutesReason || secondsReason || totalReason ? undefined : duration,
  };
}

/** Formats a duration for the row's minutes-and-seconds field. */
export function timerFieldText(seconds: number): string {
  return [
    Math.floor(seconds / SECONDS_PER_MINUTE),
    seconds % SECONDS_PER_MINUTE,
  ]
    .map(part => String(part).padStart(2, '0'))
    .join(':');
}

/** Converts the time field into the selected timer configuration. */
export function parseTimerField(
  kind: TimerConfiguration['kind'],
  text: string,
  {
    date,
    overrun,
  }: {readonly date?: string | undefined; readonly overrun: boolean},
): {
  readonly configuration?: TimerConfiguration;
  readonly reason?: string;
} {
  if (kind === 'clock') return {configuration: {kind}};
  if (kind === 'countdownTo') {
    const time = text.trim();
    const reason = timerDateReason(date) ?? timerTimeReason(time);
    return reason
      ? {reason}
      : {
          configuration: {
            kind,
            ...(date === undefined ? {} : {date}),
            time,
            overrun,
          },
        };
  }
  const parts = text.trim().split(':');
  const hours = parts.length === 3 ? parts.shift() : undefined;
  const [minutes = '', seconds = '00', extra] = parts;
  if (
    extra !== undefined ||
    !/^-?\d+$/u.test(minutes) ||
    !/^\d{2}$/u.test(seconds)
  ) {
    return {reason: FORMAT_REASON};
  }
  let totalMinutes = minutes;
  if (hours !== undefined) {
    if (!/^\d+$/u.test(hours) || !/^\d{2}$/u.test(minutes)) {
      return {reason: FORMAT_REASON};
    }
    if (Number(minutes) >= MINUTES_PER_HOUR) {
      return {reason: '분은 0에서 59 사이로 입력하십시오.'};
    }
    totalMinutes = String(Number(hours) * MINUTES_PER_HOUR + Number(minutes));
    if (Number(totalMinutes) > MAX_MINUTES) {
      return {reason: '시간이 너무 깁니다.'};
    }
  }
  const result = parseTimerDuration(
    totalMinutes,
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
  return timerFieldText(
    next < (elapsed ? 0 : 1) || next > MAX_TIMER_SECONDS ? current : next,
  );
}

function stepClockTime(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = (hour ?? 0) * MINUTES_PER_HOUR + (minute ?? 0) + minutes;
  return timerFieldText((total + MINUTES_PER_DAY) % MINUTES_PER_DAY);
}
