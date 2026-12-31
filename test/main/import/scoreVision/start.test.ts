import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {startScoreVision} from '@main/import/scoreVision/start';

const mock = vi.hoisted(() => ({
  start: vi.fn<() => Promise<{available: boolean; reason: string}>>(),
  release: vi.fn<() => Promise<void>>(),
  stop: vi.fn<() => Promise<void>>(),
  band: vi.fn(async () => 'text'),
  spacing: vi.fn(async () => '봄이 왔네'),
  picture: vi.fn(async () => ['text']),
}));

vi.mock('@main/import/scoreVision/server', () => ({
  LlmServer: class {
    private available = false;
    getState() {
      return {available: this.available};
    }
    hasVision() {
      return this.available;
    }
    async start() {
      const state = await mock.start();
      this.available = state.available;
      return state;
    }
    release() {
      this.available = false;
      return mock.release();
    }
    stop = mock.stop;
  },
}));
vi.mock('@main/import/scoreVision/requests', () => ({
  createLlmRequests: () => mock,
}));

const ready = {available: true, reason: ''};
const signal = new AbortController().signal;
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  mock.start.mockResolvedValue(ready);
  mock.release.mockResolvedValue(undefined);
  mock.stop.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

function setup() {
  let live = false;
  let changed = (): void => undefined;
  const log = {info: vi.fn(), error: vi.fn(), warn: vi.fn(), flush: vi.fn()};
  const score = startScoreVision({
    log,
    isLive: () => live,
    subscribe: listener => {
      changed = listener;
      return vi.fn();
    },
  });
  return {
    ...score,
    log,
    goLive: () => {
      live = true;
      changed();
    },
  };
}

it('skips spacing while the server is unavailable', async () => {
  const {vision, stop} = setup();
  mock.start.mockResolvedValueOnce({available: false, reason: 'missing'});
  await vision.available(signal);
  expect(await vision.spacing('봄이왔네', signal)).toBe('봄이왔네');
  expect(mock.spacing).not.toHaveBeenCalled();
  expect(mock.start).toHaveBeenCalledOnce();
  await stop();
});

it('starts only on demand and shares the wait before reading', async () => {
  const {vision, log, stop} = setup();
  expect(mock.start).not.toHaveBeenCalled();
  const pending = Promise.withResolvers<typeof ready>();
  mock.start.mockReturnValueOnce(pending.promise);
  const loading = vi.fn();
  const available = vision.available(signal, loading);
  const band = vision.band(Buffer.alloc(0), signal);
  expect(mock.start).toHaveBeenCalledOnce();
  expect(loading).toHaveBeenCalledWith(true);
  expect(mock.band).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(500);
  pending.resolve(ready);
  expect(await available).toBe(true);
  expect(await band).toBe('text');
  expect(loading).toHaveBeenLastCalledWith(false);
  expect(log.info).toHaveBeenCalledWith('score vision ready', {ms: 500});
  await stop();
  expect(mock.stop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('waits for exit after three idle minutes before starting again', async () => {
  const {vision, stop} = setup();
  await vision.available(signal);
  const exit = Promise.withResolvers<undefined>();
  mock.release.mockReturnValueOnce(exit.promise);
  await vi.advanceTimersByTimeAsync(179999);
  expect(mock.release).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mock.release).toHaveBeenCalledOnce();
  const next = vision.picture(Buffer.alloc(0), 1, signal);
  expect(mock.start).toHaveBeenCalledOnce();
  exit.resolve(undefined);
  expect(await next).toEqual(['text']);
  expect(mock.start).toHaveBeenCalledTimes(2);
  await stop();
});

it('keeps one server between pages during live output and releases it at the end', async () => {
  const {vision, stop, goLive} = setup();
  goLive();
  const done = vision.hold();
  await vision.available(signal);
  await vi.advanceTimersByTimeAsync(180000);
  await vision.band(Buffer.alloc(0), signal);
  expect(mock.start).toHaveBeenCalledOnce();
  expect(mock.release).not.toHaveBeenCalled();
  done();
  expect(mock.release).toHaveBeenCalledOnce();
  await stop();
});

it('releases an idle server when output goes live', async () => {
  const {vision, goLive, stop} = setup();
  await vision.available(signal);
  goLive();
  expect(mock.release).toHaveBeenCalledOnce();
  await stop();
});

it('reports a failed start and retries on the next request', async () => {
  const {vision, log, stop} = setup();
  mock.start.mockResolvedValueOnce({available: false, reason: 'missing'});
  expect(await vision.available(signal)).toBe(false);
  expect(log.error).toHaveBeenCalledWith(
    'score vision start failed',
    'missing',
  );
  expect(await vision.available(signal)).toBe(true);
  expect(mock.start).toHaveBeenCalledTimes(2);
  await stop();
});
