import type {JSX} from 'react';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';

const SECONDS_PER_MINUTE = 60;
const SECONDS_MAX = SECONDS_PER_MINUTE - 1;
const MAX_MINUTES = Math.floor(MAX_TIMER_SECONDS / SECONDS_PER_MINUTE);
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
        ? '시간이 너무 깁니다. 시간을 줄이십시오.'
        : undefined;
  return {
    minutesReason: minutesReason ?? totalReason,
    secondsReason,
    duration:
      minutesReason || secondsReason || totalReason ? undefined : duration,
  };
}

/** The minutes and seconds fields of a duration. */
export function TimerDurationFields({
  minutes,
  seconds,
  onMinutesChange,
  onSecondsChange,
  disabled = false,
  minimum = 1,
  autoFocus = true,
}: {
  readonly minutes: string;
  readonly seconds: string;
  readonly onMinutesChange: (value: string) => void;
  readonly onSecondsChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly minimum?: 0 | 1;
  readonly autoFocus?: boolean;
}): JSX.Element {
  const draft = parseTimerDuration(minutes, seconds, minimum);
  return (
    <>
      <PropertyRow label="분">
        {({controlId}) => (
          <TextField
            id={controlId}
            aria-label="분"
            numeric
            inputMode="numeric"
            maxLength={String(MAX_MINUTES).length}
            block
            autoFocus={autoFocus}
            value={minutes}
            onChange={onMinutesChange}
            readOnly={disabled}
            invalid={draft.minutesReason !== undefined}
            invalidReason={draft.minutesReason}
            onFocus={event => event.currentTarget.select()}
          />
        )}
      </PropertyRow>
      <PropertyRow label="초">
        {({controlId}) => (
          <TextField
            id={controlId}
            aria-label="초"
            numeric
            inputMode="numeric"
            maxLength={String(SECONDS_MAX).length}
            block
            value={seconds}
            onChange={onSecondsChange}
            readOnly={disabled}
            invalid={draft.secondsReason !== undefined}
            invalidReason={draft.secondsReason}
            onFocus={event => event.currentTarget.select()}
          />
        )}
      </PropertyRow>
    </>
  );
}
