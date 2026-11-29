import {expect, it, vi} from 'vitest';
import {afterLaunchReady} from '@main/remote/readiness';

it('starts only after launch is ready and never after shutdown', async () => {
  let finish: (ready: boolean) => void = () => undefined;
  const ready = new Promise<boolean>(resolve => {
    finish = resolve;
  });
  const start = vi.fn();
  const stop = afterLaunchReady(ready, start, vi.fn());
  await Promise.resolve();
  expect(start).not.toHaveBeenCalled();
  finish(true);
  await ready;
  expect(start).toHaveBeenCalledOnce();
  stop();

  let finishStopped: (ready: boolean) => void = () => undefined;
  const pending = new Promise<boolean>(resolve => {
    finishStopped = resolve;
  });
  const never = vi.fn();
  afterLaunchReady(pending, never, vi.fn())();
  finishStopped(true);
  await pending;
  expect(never).not.toHaveBeenCalled();

  const refused = vi.fn();
  afterLaunchReady(Promise.resolve(false), refused, vi.fn());
  await Promise.resolve();
  expect(refused).not.toHaveBeenCalled();
});
