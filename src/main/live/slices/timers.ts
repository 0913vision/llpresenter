import type {TimerId} from '@core/schema/common/ids';
import {MAX_LIVE_TIMERS, type TimerRun} from '@core/schema/tools/timerState';
import {
  countedMs,
  countdownRemainingMs,
  heldTimer,
  localDay,
  stopsAtZero,
  timerTargetTime,
} from '@core/timers';
import {MissingLiveTargetError} from '../commandErrors';
import type {LiveHistory} from '../history';
import {defineSlice, type CommandOf, type SliceContext} from '../slice';

function withRuns(
  history: LiveHistory,
  runs: Readonly<Record<TimerId, TimerRun>>,
): LiveHistory {
  const {state} = history;
  return {
    ...history,
    state: {...state, timers: runs, version: state.version + 1},
  };
}

/**
 * A resume keeps the definition the count started with. A first start, and a
 * restart after a finish, take the saved one.
 */
function start(
  history: LiveHistory,
  {timerId}: CommandOf<'timer.start'>,
  {settings, now, timerNow = now, reject}: SliceContext,
): LiveHistory {
  const document = settings?.get('timers');
  if (document?.name !== 'timers') {
    throw new Error('Timer settings are unavailable');
  }
  const timer = document.value.timers.find(({id}) => id === timerId);
  if (timer === undefined) {
    throw new MissingLiveTargetError({kind: 'timer', id: timerId});
  }
  const runs = history.state.timers ?? {};
  const run = runs[timerId];
  if (timer.kind === 'clock' || run?.state === 'running') return history;
  if (run === undefined && Object.keys(runs).length >= MAX_LIVE_TIMERS) {
    return reject({field: 'timers', message: 'Too many 타이머 are started'});
  }
  const completed = run?.state === 'paused' && run.completed === true;
  const starting = completed ? undefined : run;
  const target =
    timer.kind === 'countdownTo' && starting === undefined
      ? timerTargetTime(timer, undefined, {wall: now, timer: timerNow})
      : now;
  return withRuns(history, {
    ...runs,
    [timerId]: {
      state: 'running',
      since: timerNow,
      countedMs: starting?.countedMs ?? 0,
      day: starting?.day ?? localDay(target),
      timer: heldTimer(timer, starting),
    },
  });
}

function pause(
  history: LiveHistory,
  {timerId}: CommandOf<'timer.pause'>,
  {settings, now, timerNow = now}: SliceContext,
): LiveHistory {
  const runs = history.state.timers ?? {};
  const run = runs[timerId];
  if (run?.state !== 'running') return history;
  const document = settings?.get('timers');
  const timer =
    document?.name === 'timers'
      ? document.value.timers.find(t => t.id === timerId)
      : undefined;
  const held = timer === undefined ? run.timer : heldTimer(timer, run);
  const completed =
    held !== undefined &&
    stopsAtZero(held) &&
    countdownRemainingMs(held, run, {wall: now, timer: timerNow}) <= 0;
  return withRuns(history, {
    ...runs,
    [timerId]: {
      state: 'paused',
      at: timerNow,
      countedMs: countedMs(run, timerNow),
      day: run.day,
      wallAt: now,
      ...(run.timer === undefined ? {} : {timer: run.timer}),
      ...(completed ? {completed: true} : {}),
    },
  });
}

function reset(
  history: LiveHistory,
  {timerId}: CommandOf<'timer.reset'>,
): LiveHistory {
  const runs = history.state.timers ?? {};
  if (!Object.hasOwn(runs, timerId)) return history;
  return withRuns(
    history,
    Object.fromEntries(Object.entries(runs).filter(([id]) => id !== timerId)),
  );
}

/**
 * A 타이머 button or quick item: a running 타이머 pauses or resets, as the
 * press says; a stopped one starts, unless as many run as may.
 */
function toggle(
  history: LiveHistory,
  {timerId, off}: CommandOf<'timer.toggle'>,
  context: SliceContext,
): LiveHistory {
  const runs = history.state.timers ?? {};
  const run = runs[timerId];
  if (run?.state === 'running') {
    return context.apply(history, {
      type: off === 'pause' ? 'timer.pause' : 'timer.reset',
      timerId,
    });
  }
  if (run === undefined && Object.keys(runs).length >= MAX_LIVE_TIMERS) {
    return history;
  }
  return context.apply(history, {type: 'timer.start', timerId});
}

/**
 * Starts, pauses, and resets 타이머: running time on the store's monotonic
 * 타이머 clock, the day and a pause on its wall clock. Clears never touch
 * them, and a 타이머 without a run is stopped (docs/spec/04-show.md).
 */
export const timersSlice = defineSlice({
  commands: ['timer.start', 'timer.pause', 'timer.reset', 'timer.toggle'],
  initial: {},
  reduce: (history, command, context) => {
    switch (command.type) {
      case 'timer.start':
        return start(history, command, context);
      case 'timer.pause':
        return pause(history, command, context);
      case 'timer.reset':
        return reset(history, command);
      case 'timer.toggle':
        return toggle(history, command, context);
    }
  },
});
