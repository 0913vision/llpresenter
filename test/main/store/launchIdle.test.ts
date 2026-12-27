import {afterEach, expect, it, vi} from 'vitest';
import {LaunchIdle} from '@main/store/launchIdle';

afterEach(() => vi.useRealTimers());

it('waits for both readiness signals and an idle main turn, only once', async () => {
  vi.useFakeTimers();
  const idle = new LaunchIdle();
  const prepared = vi.fn();
  void idle.prepared.then(prepared, prepared);
  const finished = vi.fn();
  void idle.ready.then(finished, finished);
  idle.serviceReady();
  await vi.advanceTimersByTimeAsync(2000);
  expect(finished).not.toHaveBeenCalled();
  expect(prepared).not.toHaveBeenCalled();
  idle.outputsReady();
  await vi.advanceTimersByTimeAsync(0);
  expect(prepared).toHaveBeenCalledExactlyOnceWith(true);
  await vi.advanceTimersByTimeAsync(999);
  expect(finished).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(finished).toHaveBeenCalledWith(true);
  idle.outputsReady();
  idle.dispose();
  expect(finished).toHaveBeenCalledOnce();
});

it('retries a busy main turn and cancels without leaving shutdown waiting', async () => {
  vi.useFakeTimers();
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const idle = new LaunchIdle();
  const finished = vi.fn();
  void idle.ready.then(finished, finished);
  idle.outputsReady();
  idle.serviceReady();
  now.mockReturnValue(1200);
  await vi.advanceTimersByTimeAsync(1000);
  expect(finished).not.toHaveBeenCalled();
  idle.dispose();
  expect(await idle.ready).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  now.mockRestore();
});

function pendingRetry() {
  const idle = new LaunchIdle();
  const outputs = new Set(['main', 'stage']);
  let changed = (): void => undefined;
  const stop = vi.fn();
  const ready = idle.waitAfterOutputsOff(
    () => outputs.size > 0,
    listener => {
      changed = listener;
      return stop;
    },
  );
  return {idle, outputs, changed, stop, ready};
}

it('waits for the last output and a full quiet interval without polling', async () => {
  vi.useFakeTimers();
  const {outputs, changed, ready, stop} = pendingRetry();
  outputs.delete('main');
  changed();
  expect(vi.getTimerCount()).toBe(0);
  outputs.delete('stage');
  changed();
  changed();
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(999);
  outputs.add('main');
  changed();
  expect(vi.getTimerCount()).toBe(0);
  outputs.clear();
  changed();
  await vi.advanceTimersByTimeAsync(999);
  expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await ready).toBe(true);
  expect(stop).toHaveBeenCalledOnce();
});

it.each([true, false])(
  'drops a pending backup at quit with outputs on %s',
  async on => {
    vi.useFakeTimers();
    const {idle, outputs, changed, ready, stop} = pendingRetry();
    if (!on) {
      outputs.clear();
      changed();
    }
    idle.dispose();
    expect(await ready).toBe(false);
    expect(stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);
