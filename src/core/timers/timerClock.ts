import type {Timer} from '@core/schema/tools/timers';
import type {TimerRun} from '@core/schema/tools/timerState';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const MAX_OVERRUN_MS = 12 * SECONDS_PER_HOUR * MS_PER_SECOND;
const TIME_PART_WIDTH = 2;

/** A 타이머 that counts down, to a length or to a time of day. */
export type CountdownTimer = Extract<
  Timer,
  {kind: 'countdown' | 'countdownTo'}
>;

/**
 * The definition a run counts by: the one it started with, so an edit to the
 * saved 타이머 never moves a count that is under way. Without a run, the saved
 * definition.
 */
export function heldTimer(timer: Timer, run: TimerRun | undefined): Timer {
  return run?.timer ?? timer;
}

/**
 * Whether the timer counts down and stops at zero instead of running on past
 * it.
 */
export function stopsAtZero(timer: Timer): timer is CountdownTimer {
  return (
    (timer.kind === 'countdown' || timer.kind === 'countdownTo') &&
    timer.overrun === false
  );
}

/** The milliseconds left on a countdown; below zero once it has passed zero. */
export function countdownRemainingMs(
  timer: CountdownTimer,
  run: TimerRun | undefined,
  now: TimerNow,
): number {
  if (run?.state === 'paused' && run.completed === true) return 0;
  return timer.kind === 'countdown'
    ? timer.duration * MS_PER_SECOND - countedMs(run, now.timer)
    : timerTargetTime(timer, run, now) - wallReading(run, now);
}

/** The two clocks a 타이머 reads: main's monotonic 타이머 clock and the wall clock. */
export interface TimerNow {
  readonly timer: number;
  readonly wall: number;
  readonly timeZone?: string | undefined;
}

/**
 * The milliseconds a run has counted at `timerNow` on the monotonic 타이머
 * clock. A reading earlier than the run's start adds nothing.
 */
export function countedMs(run: TimerRun | undefined, timerNow: number): number {
  if (run === undefined) return 0;
  return run.state === 'running'
    ? run.countedMs + Math.max(0, timerNow - run.since)
    : run.countedMs;
}

/** The local midnight, on the wall clock, of the day of `wall`. */
export function localDay(wall: number, timeZone?: string): number {
  if (timeZone !== undefined) {
    const {year, month, day} = zonedParts(wall, timeZone);
    return zonedTime(Date.UTC(year, month - 1, day), timeZone);
  }
  const date = new Date(wall);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Clocks and idle time-of-day targets follow wall time. A paused target holds. */
export function isTimerTicking(
  timer: Timer,
  run: TimerRun | undefined,
): boolean {
  return (
    heldTimer(timer, run).kind === 'clock' ||
    run?.state === 'running' ||
    (run === undefined && timer.kind === 'countdownTo')
  );
}

/**
 * The text a 타이머 shows (docs/spec/04-show.md, "타이머"): "m:ss" under an
 * hour and "h:mm:ss" from an hour, with a leading "-" past 0, and "HH:mm:ss"
 * for a clock. Counted durations use the monotonic clock, so a wall-clock
 * correction never moves them. A 타이머 that reads the time of day follows the
 * wall clock, corrections included, so it reaches its set time when the clock
 * does. A run holds its target day. A pause holds its wall-clock reading.
 */
export function timerText(
  saved: Timer,
  run: TimerRun | undefined,
  now: TimerNow,
): string {
  const timer = heldTimer(saved, run);
  switch (timer.kind) {
    case 'countdown':
    case 'countdownTo': {
      const seconds = Math.ceil(
        countdownRemainingMs(timer, run, now) / MS_PER_SECOND,
      );
      return durationText(stopsAtZero(timer) ? Math.max(0, seconds) : seconds);
    }
    case 'elapsed':
      return durationText(
        Math.floor(timer.start + countedMs(run, now.timer) / MS_PER_SECOND),
      );
    case 'clock':
      return clockText(now.wall, now.timeZone);
    default: {
      const unknown: never = timer;
      return unknown;
    }
  }
}

function wallReading(run: TimerRun | undefined, now: TimerNow): number {
  return run?.state === 'paused' ? run.wallAt : now.wall;
}

type TimeTarget = Extract<Timer, {kind: 'countdownTo'}>;

/** Keep an explicit date on a row edit only while its original target is ahead. */
export function futureTimerDate(
  timer: TimeTarget,
  wall: number,
): string | undefined {
  if (timer.date === undefined) return undefined;
  return targetOnDay(timer, {wall}) > wall ? timer.date : undefined;
}

/** Resolve an idle target once at start. Running and paused timers hold that day. */
export function timerTargetTime(
  timer: TimeTarget,
  run: TimerRun | undefined,
  now: TimerNow,
): number {
  const {wall, timeZone} = now;
  if (run !== undefined) {
    return targetOnDay({time: timer.time}, {wall: run.day, timeZone});
  }
  const cutoff = wall - MAX_OVERRUN_MS;
  if (timer.date !== undefined) {
    const dated = targetOnDay(timer, now);
    if (dated >= cutoff) return dated;
  }
  const today = targetOnDay({time: timer.time}, now);
  if (today >= cutoff) return today;
  return targetOnDay({time: timer.time}, now, 1);
}

function targetOnDay(
  {time, date}: Pick<TimeTarget, 'time' | 'date'>,
  {wall, timeZone}: Pick<TimerNow, 'wall' | 'timeZone'>,
  daysAhead = 0,
): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const target = new Date(wall);
  const parts = date === undefined ? undefined : date.split('-').map(Number);
  if (timeZone !== undefined) {
    const local = zonedParts(wall, timeZone);
    const [year = local.year, month = local.month, day = local.day] =
      parts ?? [];
    target.setUTCFullYear(year, month - 1, day);
    target.setUTCDate(target.getUTCDate() + daysAhead);
    return zonedTime(target.setUTCHours(hours, minutes, 0, 0), timeZone);
  }
  if (parts !== undefined) {
    const [year = 0, month = 1, day = 1] = parts;
    target.setFullYear(year, month - 1, day);
  }
  target.setDate(target.getDate() + daysAhead);
  return target.setHours(hours, minutes, 0, 0);
}

function zonedParts(
  wall: number,
  timeZone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(wall);
  const part = (name: string): number =>
    Number(parts.find(value => value.type === name)?.value);
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  };
}

function zonedTime(target: number, timeZone: string): number {
  let result = target;
  for (let i = 0; i < 3; i++) {
    const part = zonedParts(result, timeZone);
    const observed = Date.UTC(
      part.year,
      part.month - 1,
      part.day,
      part.hour,
      part.minute,
      part.second,
    );
    const adjustment = target - observed;
    if (adjustment === 0) break;
    result += adjustment;
  }
  return result;
}

function twoDigits(value: number): string {
  return String(value).padStart(TIME_PART_WIDTH, '0');
}

export function durationText(signedSeconds: number): string {
  const seconds = Math.abs(signedSeconds);
  const sign = signedSeconds < 0 ? '-' : '';
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const rest = twoDigits(seconds % SECONDS_PER_MINUTE);
  return hours === 0
    ? `${sign}${minutes}:${rest}`
    : `${sign}${hours}:${twoDigits(minutes)}:${rest}`;
}

function clockText(wall: number, timeZone?: string): string {
  if (timeZone === undefined) {
    const date = new Date(wall);
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(twoDigits)
      .join(':');
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(wall);
}
