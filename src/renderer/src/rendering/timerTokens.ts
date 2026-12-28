import type {Timer} from '@core/schema/tools/timers';
import type {TimerRuns} from '@core/schema/tools/timerState';
import {isTimerTicking, timerText, type TimerNow} from '@core/timers';

/** The 타이머 definitions, live runs, and clocks that 소품 text reads its tokens from. */
export interface RenderTimers {
  readonly list: readonly Timer[];
  readonly runs: TimerRuns | undefined;
  /** Main's 타이머 clock as this window reads it, and the wall clock. */
  readonly now: () => TimerNow;
}

export const TIMER_TOKEN = /\{timer:([0-9a-f-]{36})\}/g;

const tokenPattern = new RegExp(TIMER_TOKEN.source);

export function hasTimerToken(text: string): boolean {
  return tokenPattern.test(text);
}

type TimerValues = Pick<RenderTimers, 'list' | 'runs'>;

function runOf(timers: TimerValues, id: string) {
  return Object.entries(timers.runs ?? {}).find(([key]) => key === id)?.[1];
}

/**
 * The text with each `{timer:<id>}` token replaced by that 타이머's value at
 * `now` (docs/spec/02-data.md, 소품). A token of a 타이머 that is gone reads
 * as nothing.
 */
export function fillTimerTokens(
  text: string,
  timers: TimerValues,
  now: TimerNow,
): string {
  return text.replace(TIMER_TOKEN, (_token, id: string) => {
    const timer = timers.list.find(item => item.id === id);
    return timer === undefined ? '' : timerText(timer, runOf(timers, id), now);
  });
}

/** Whether the text shows a value that changes by itself. */
export function hasTickingToken(text: string, timers: TimerValues): boolean {
  for (const [, id] of text.matchAll(TIMER_TOKEN)) {
    const timer = timers.list.find(item => item.id === id);
    if (timer !== undefined && isTimerTicking(timer, runOf(timers, id ?? ''))) {
      return true;
    }
  }
  return false;
}
