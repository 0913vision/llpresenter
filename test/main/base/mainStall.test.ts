import {afterEach, expect, it, vi} from 'vitest';
import {MainStall} from '@main/base/mainStall';

afterEach(() => vi.useRealTimers());

it('reports one late tick with the last eight commands and overlapping jobs', () => {
  vi.useFakeTimers({now: 0});
  let now = 0;
  const watch = new MainStall(() => now);
  const warn = vi.fn();
  const context = {
    windows: [{role: 'control', moving: true}],
    power: {event: 'resume', ageMs: 50},
  };
  const stop = watch.start({warn}, () => context);
  for (let index = 0; index < 9; index++) {
    watch.command(String(index))();
  }
  watch.command('open');
  const finish = watch.command('remote:version');
  const first = watch.busy('save');
  const second = watch.busy('save');
  first();
  watch.busy('dialog')();
  now = 2500;
  finish();
  second();
  for (let index = 0; index < 40; index++) {
    watch.command('remote:burst')();
  }
  vi.setSystemTime(2000);
  vi.advanceTimersByTime(500);
  now += 500;
  vi.advanceTimersByTime(500);
  stop();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith('main loop stalled', {
    start: new Date(500).toISOString(),
    taken: 2000,
    ...context,
    busy: ['save'],
    after: 40,
    recent: [
      {kind: 'remote:version', start: new Date(0).toISOString(), taken: 2500},
      {kind: 'open', start: new Date(0).toISOString(), taken: null},
      ...['8', '7', '6', '5', '4', '3'].map(kind => ({
        kind,
        start: new Date(0).toISOString(),
        taken: 0,
      })),
    ],
  });
});

it('ignores the limit and suppresses another stall during cooldown', () => {
  vi.useFakeTimers();
  let now = 0;
  const warn = vi.fn();
  const stop = new MainStall(() => now).start({warn});
  now = 1500;
  vi.advanceTimersByTime(500);
  expect(warn).not.toHaveBeenCalled();
  now += 1501;
  vi.advanceTimersByTime(500);
  now += 2000;
  vi.advanceTimersByTime(500);
  stop();
  expect(warn).toHaveBeenCalledTimes(1);
});
