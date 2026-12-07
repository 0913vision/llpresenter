import type {JSX} from 'react';
import {MAX_TIMER_SECONDS} from '@core/schema/tools/timers';
import {parseTimerDuration} from '@core/timers';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';

const SECONDS_PER_MINUTE = 60;
const SECONDS_MAX = SECONDS_PER_MINUTE - 1;
const MAX_MINUTES = Math.floor(MAX_TIMER_SECONDS / SECONDS_PER_MINUTE);
/** The minutes and seconds fields of a duration. */
export function TimerDurationFields({
  minutes,
  seconds,
  onMinutesChange,
  onSecondsChange,
  disabled = false,
  minimum = 1,
}: {
  readonly minutes: string;
  readonly seconds: string;
  readonly onMinutesChange: (value: string) => void;
  readonly onSecondsChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly minimum?: 0 | 1;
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
            autoFocus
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
