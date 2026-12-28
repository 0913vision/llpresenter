import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {timerIdSchema} from '../common/ids';
import {
  calendarDate,
  NAME_LIMIT,
  positiveSeconds,
  seconds,
  timeOfDay,
} from '../common/primitives';
import {MAX_TIMER_SECONDS} from './timers';

const timerConfiguration = v.variant('kind', [
  v.object({
    kind: v.literal('countdown'),
    duration: v.pipe(
      positiveSeconds,
      v.integer(),
      v.maxValue(MAX_TIMER_SECONDS),
    ),
    overrun: v.boolean(),
  }),
  v.object({
    kind: v.literal('countdownTo'),
    date: v.exactOptional(calendarDate),
    time: timeOfDay,
    overrun: v.boolean(),
  }),
  v.object({
    kind: v.literal('elapsed'),
    start: v.pipe(seconds, v.integer(), v.maxValue(MAX_TIMER_SECONDS)),
  }),
  v.object({kind: v.literal('clock')}),
]);

/** The schema of {@link TimerRename}: the new name is trimmed and capped. */
export const timerRenameSchema = v.object({
  type: v.literal('timer.rename'),
  name: v.literal('timers'),
  timerId: timerIdSchema,
  configuration: v.exactOptional(timerConfiguration),
  timerName: v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty(),
    v.maxLength(NAME_LIMIT),
  ),
});

/** An edit that gives a 타이머 a name and can also change its configuration. */
export type TimerRename = ReadonlyKnown<
  v.InferOutput<typeof timerRenameSchema>
>;
