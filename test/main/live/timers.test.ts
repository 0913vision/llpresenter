import {shownText} from '@fixtures/core/liveSlide';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {describe, expect, it, vi} from 'vitest';
import {createTimerId} from '@core/schema/common/ids';
import {
  type SingleLiveCommand,
  parseLiveCommand,
} from '@core/schema/live/liveCommand';
import {parse} from 'valibot';
import {MAX_LIVE_TIMERS, timerRunsSchema} from '@core/schema/tools/timerState';
import {localDay, timerText} from '@core/timers/timerClock';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {dispatchLogged, LiveStore} from '@main/live/store';
import {MAIN, overlaySettings, overlayUuid} from '@fixtures/core/overlays';

const SERMON = createTimerId(overlayUuid(90));
const CLOCK = overlayUuid(91);
const START_TIME = overlayUuid(92);
const SECOND = 1000;
const SERMON_TIMER = {
  id: SERMON,
  name: '설교',
  kind: 'countdown',
  duration: 35 * 60,
} as const;

function command(
  type: 'timer.start' | 'timer.pause' | 'timer.reset',
  timerId: string,
): SingleLiveCommand {
  const parsed = parseLiveCommand({type, timerId});
  if (!parsed.ok || parsed.value.type === 'live.batch') {
    throw new Error('Invalid timer command fixture');
  }
  return parsed.value;
}

function runOf(store: LiveStore, timerId: string) {
  return Object.entries(store.state.timers ?? {}).find(
    ([id]) => id === timerId,
  )?.[1];
}

const WALL_START = new Date(2026, 9, 26, 10, 0, 0).getTime();
const TIMER_START = 1_000_000;

function setup(extraTimers: readonly object[] = []) {
  let wall = WALL_START;
  let timer = TIMER_START;
  const store = new LiveStore(undefined, {
    wall: () => wall,
    timer: () => timer,
  });
  const settings = overlaySettings();
  settings.update(
    settingsDocument('timers', {
      timers: [
        SERMON_TIMER,
        {id: CLOCK, name: '현재 시각', kind: 'clock'},
        {id: START_TIME, name: '예배 시작', kind: 'countdownTo', time: '11:00'},
        ...extraTimers,
      ],
    }),
  );
  store.connectSettings(settings.reader);
  return {
    store,
    settings,
    advance: (ms: number) => {
      wall += ms;
      timer += ms;
    },
    stepWallClock: (ms: number) => {
      wall += ms;
    },
    timer: () => timer,
    wall: () => wall,
  };
}

describe('timer slice', () => {
  it('turns a 타이머 the other way from where main has it on each toggle, so quick presses all count', () => {
    const {store} = setup();
    const toggle = (off: 'pause' | 'reset'): string => {
      const parsed = parseLiveCommand({
        type: 'timer.toggle',
        timerId: SERMON,
        off,
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
      store.dispatch(parsed.value);
      return runOf(store, SERMON)?.state ?? 'stopped';
    };
    expect([toggle('pause'), toggle('pause'), toggle('pause')]).toEqual([
      'running',
      'paused',
      'running',
    ]);
    expect([toggle('reset'), toggle('reset')]).toEqual(['stopped', 'running']);
  });

  it('holds the next midnight through a pause and a long overrun', () => {
    const target = {
      id: createTimerId(overlayUuid(93)),
      name: 'Midnight',
      kind: 'countdownTo',
      time: '00:00',
      date: '2026-10-19',
    } as const;
    const {store, advance, timer, wall} = setup([target]);
    const read = () =>
      timerText(target, runOf(store, target.id), {
        timer: timer(),
        wall: wall(),
      });
    advance(830 * 60 * SECOND);
    store.dispatch(command('timer.start', target.id));
    expect(read()).toBe('10:00');
    advance(12 * 60 * SECOND);
    expect(read()).toBe('-2:00');
    store.dispatch(command('timer.pause', target.id));
    advance(24 * 60 * 60 * SECOND);
    expect(read()).toBe('-2:00');
    store.dispatch(command('timer.start', target.id));
    expect(read()).toBe('-24:02:00');
    const restored = parse(
      timerRunsSchema,
      structuredClone(store.state.timers),
    );
    expect(
      timerText(target, restored[target.id], {timer: timer(), wall: wall()}),
    ).toBe('-24:02:00');
  });

  it('starts, pauses with the counted time, and resumes from it on its first day', () => {
    const {store, advance, timer, wall} = setup();
    const day = localDay(WALL_START);
    expect(store.dispatch(command('timer.start', SERMON))).toBe(true);
    expect(runOf(store, SERMON)).toEqual({
      state: 'running',
      since: timer(),
      countedMs: 0,
      day,
      timer: SERMON_TIMER,
    });
    advance(90 * SECOND);
    store.dispatch(command('timer.pause', SERMON));
    expect(runOf(store, SERMON)).toEqual({
      state: 'paused',
      at: timer(),
      countedMs: 90 * SECOND,
      day,
      wallAt: wall(),
      timer: SERMON_TIMER,
    });
    advance(24 * 60 * 60 * SECOND);
    store.dispatch(command('timer.start', SERMON));
    expect(runOf(store, SERMON)).toEqual({
      state: 'running',
      since: timer(),
      countedMs: 90 * SECOND,
      day,
      timer: SERMON_TIMER,
    });
  });

  it('counts by the definition it started with when the saved 타이머 is edited', () => {
    const {store, settings, advance, timer, wall} = setup();
    const edit = (duration: number): void => {
      settings.update(
        settingsDocument('timers', {
          timers: [{...SERMON_TIMER, duration}],
        }),
      );
    };
    const saved = {...SERMON_TIMER, duration: 10 * 60};
    const text = (): string =>
      timerText(saved, runOf(store, SERMON), {timer: timer(), wall: wall()});
    store.dispatch(command('timer.start', SERMON));
    advance(60 * SECOND);
    edit(10 * 60);
    expect(text()).toBe('34:00');
    store.dispatch(command('timer.pause', SERMON));
    store.dispatch(command('timer.start', SERMON));
    advance(60 * SECOND);
    expect(text()).toBe('33:00');
    store.dispatch(command('timer.reset', SERMON));
    store.dispatch(command('timer.start', SERMON));
    expect(text()).toBe('10:00');
  });

  it('takes the saved definition again when a finished countdown starts over', () => {
    const {store, settings, advance} = setup();
    const short = {...SERMON_TIMER, duration: 5, overrun: false};
    settings.update(settingsDocument('timers', {timers: [short]}));
    store.dispatch(command('timer.start', SERMON));
    advance(6 * SECOND);
    store.dispatch(command('timer.pause', SERMON));
    expect(runOf(store, SERMON)).toMatchObject({
      completed: true,
      timer: short,
    });
    const longer = {...short, duration: 20};
    settings.update(settingsDocument('timers', {timers: [longer]}));
    store.dispatch(command('timer.start', SERMON));
    expect(runOf(store, SERMON)).toMatchObject({
      state: 'running',
      timer: longer,
    });
  });

  it('ignores a repeated start or pause and a reset of a stopped 타이머', () => {
    const {store} = setup();
    store.dispatch(command('timer.start', SERMON));
    const version = store.state.version;
    expect(store.dispatch(command('timer.start', SERMON))).toBe(false);
    expect(store.dispatch(command('timer.pause', START_TIME))).toBe(false);
    expect(store.dispatch(command('timer.reset', START_TIME))).toBe(false);
    expect(store.state.version).toBe(version);
  });

  it('keeps the moment of the first pause when paused again', () => {
    const {store, advance} = setup();
    store.dispatch(command('timer.start', START_TIME));
    store.dispatch(command('timer.pause', START_TIME));
    const paused = runOf(store, START_TIME);
    advance(60 * SECOND);
    expect(store.dispatch(command('timer.pause', START_TIME))).toBe(false);
    expect(runOf(store, START_TIME)).toBe(paused);
  });

  it('stops a 타이머 on reset and leaves the others running', () => {
    const {store} = setup();
    store.dispatch(command('timer.start', SERMON));
    store.dispatch(command('timer.start', START_TIME));
    store.dispatch(command('timer.reset', SERMON));
    expect(Object.keys(store.state.timers ?? {})).toEqual([START_TIME]);
  });

  it('keeps 타이머 running through every clear and its undo', () => {
    const {store} = setup();
    store.dispatch(command('timer.start', SERMON));
    store.dispatch({
      type: 'slide.show',
      slide: {itemId: 'item', position: 0, ...shownText(['Fixture'])},
    });
    const timers = store.state.timers;
    store.dispatch({type: 'layer.clear', target: 'all'});
    expect(store.state.timers).toBe(timers);
    store.dispatch({type: 'clear.undo'});
    expect(store.state.timers).toBe(timers);
  });

  it('counts on the monotonic clock when the wall clock steps back', () => {
    const {store, advance, stepWallClock} = setup();
    store.dispatch(command('timer.start', SERMON));
    advance(30 * SECOND);
    stepWallClock(-10 * SECOND);
    store.dispatch(command('timer.pause', SERMON));
    expect(runOf(store, SERMON)).toMatchObject({countedMs: 30 * SECOND});
  });

  it('has nothing to start on a clock and refuses a 타이머 that is gone', () => {
    const {store} = setup();
    expect(store.dispatch(command('timer.start', CLOCK))).toBe(false);
    const skipped = vi.fn();
    store.dispatch(command('timer.start', overlayUuid(93)), undefined, skipped);
    expect(skipped).toHaveBeenCalledWith(
      expect.objectContaining({reason: 'missing-target'}),
    );
    expect(store.state.timers).toBeUndefined();
  });

  it('refuses a new 타이머 past the cap while the rest of a batch applies', () => {
    const many = Array.from({length: MAX_LIVE_TIMERS}, (_, index) => ({
      id: overlayUuid(1000 + index),
      name: `Fixture ${index}`,
      kind: 'countdown',
      duration: 60,
    }));
    const {store} = setup(many);
    dispatchLogged(
      store,
      {
        type: 'live.batch',
        commands: many.map(({id}) => command('timer.start', id)),
      },
      recordingLogger(),
    );
    expect(Object.keys(store.state.timers ?? {})).toHaveLength(MAX_LIVE_TIMERS);
    const log = recordingLogger();
    dispatchLogged(
      store,
      {
        type: 'live.batch',
        commands: [
          command('timer.start', SERMON),
          {type: 'output.set', screenId: MAIN, on: true},
        ],
      },
      log,
    );
    expect(store.state.timers).not.toHaveProperty(SERMON);
    expect(store.state.outputs[MAIN]).toBe(true);
    expect(log.messages('warn')).toEqual(['skipped live command']);
  });
});
