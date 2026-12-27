import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect, it} from 'vitest';

interface Output {
  wait(done: (error: null, status: number) => void): void;
  release(): void;
}
interface Pacing {
  refresh(): void;
  waitForFrame(done: (interval: number) => void): void;
  close(): void;
}
function setup() {
  let now = 0;
  let delay = 16;
  let status = 0;
  let available = true;
  let stalled = false;
  let throws = false;
  let returned: (() => void) | undefined;
  let timer: {at: number; fire: () => void} | undefined;
  const calls: string[] = [];
  const module: {
    exports: {
      createOutputPacing?: (options: {
        hz: number;
        now: () => number;
        acquire: () => Output;
        report: (event: {
          fallback: boolean;
          reason?: string;
          durationMs?: number;
        }) => void;
      }) => Pacing;
    };
  } = {exports: {}};
  runInNewContext(
    readFileSync(
      new URL(
        '../../../../src/main/outputs/presenter/outputPacing.cjs',
        import.meta.url,
      ),
      'utf8',
    ),
    {
      module,
      require(name: string) {
        if (name !== 'node:timers') throw Error(name);
        return {
          setTimeout(fire: () => void, ms: number) {
            timer = {at: now + ms, fire};
            return timer;
          },
          clearTimeout() {
            timer = undefined;
          },
        };
      },
    },
  );
  const create = module.exports.createOutputPacing;
  if (!create) throw Error('Missing output pacing');
  const pacing = create({
    hz: 60,
    now: () => now,
    acquire() {
      if (!available) throw Error('missing');
      calls.push('acquire');
      return {
        wait(done) {
          calls.push('wait');
          if (throws) throw Error('wait failed');
          if (stalled) {
            returned = () => done(null, status);
            return;
          }
          now += delay;
          done(null, status);
        },
        release() {
          calls.push('release');
        },
      };
    },
    report({fallback, reason, durationMs}) {
      calls.push(`${fallback} ${reason ?? durationMs}`);
    },
  });
  return {
    pacing,
    calls,
    frame(presentMs = 0) {
      pacing.waitForFrame(interval => {
        calls.push(`present ${interval} 0`);
        now += presentMs;
      });
    },
    stall() {
      stalled = true;
    },
    blockLoop(ms: number) {
      now += ms;
    },
    resume() {
      stalled = false;
      returned?.();
      returned = undefined;
    },
    advance(ms: number) {
      now += ms;
      if (timer && now >= timer.at) {
        const {fire} = timer;
        timer = undefined;
        fire();
      }
    },
    fail() {
      status = -1;
    },
    slow() {
      delay = 68;
    },
    throwOnWait() {
      throws = true;
    },
    recover() {
      delay = 16;
      status = 0;
    },
    disconnect() {
      available = false;
    },
  };
}

it('waits only for a frame, replaces the output on a move and releases once on close', () => {
  const {pacing, calls, frame} = setup();
  pacing.refresh();
  expect(calls).toEqual(['acquire', 'release', 'acquire']);
  frame();
  pacing.close();
  pacing.close();
  expect(calls.slice(3)).toEqual(['wait', 'present 0 0', 'release']);
});

it('paces the failed frame and retries without repeated reports', () => {
  const mock = setup();
  mock.fail();
  mock.frame();
  mock.frame();
  mock.frame();
  mock.frame();
  mock.recover();
  mock.advance(1000);
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'present 0 0',
    'wait',
    'present 0 0',
    'wait',
    'release',
    'true WaitForVBlank HRESULT -1',
    'present 1 0',
    'present 1 0',
    'acquire',
    'wait',
    'false 1016',
    'present 0 0',
  ]);
});

it('clears consecutive failures after a good wait or a move', () => {
  const mock = setup();
  mock.slow();
  mock.frame();
  mock.frame();
  mock.recover();
  mock.frame();
  mock.slow();
  mock.frame();
  mock.frame();
  mock.pacing.refresh();
  mock.frame();
  expect(mock.calls.filter(call => call.startsWith('present'))).toEqual(
    Array(6).fill('present 0 0'),
  );
  expect(mock.calls.some(call => call.startsWith('true'))).toBe(false);
});

it('does not count a late deadline when the timer runs first', () => {
  const mock = setup();
  mock.fail();
  mock.frame();
  mock.frame();
  mock.recover();
  mock.stall();
  mock.frame();
  mock.advance(90);
  expect(mock.calls.at(-1)).toBe('present 0 0');
  mock.resume();
  mock.frame();
  expect(mock.calls.some(call => call.startsWith('true'))).toBe(false);
});

it('does not count a late callback when it runs before the overdue timer', () => {
  const mock = setup();
  mock.slow();
  mock.frame();
  mock.frame();
  mock.stall();
  mock.frame();
  mock.blockLoop(90);
  mock.resume();
  mock.advance(0);
  expect(mock.calls.at(-1)).toBe('present 0 0');
  expect(mock.calls.some(call => call.startsWith('true'))).toBe(false);
});

it('handles a throwing wait as a failure and reports fallback only once', () => {
  const mock = setup();
  mock.throwOnWait();
  mock.frame();
  mock.frame();
  mock.frame();
  mock.frame();
  expect(mock.calls.filter(call => call.startsWith('true'))).toEqual([
    'true Error: wait failed',
  ]);
  expect(mock.calls.at(-1)).toBe('present 1 0');
});

it('waits for every vertical blank even after consecutive slow presents', () => {
  const mock = setup();
  mock.frame(16);
  mock.frame(16);
  mock.frame(16);
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'present 0 0',
    'wait',
    'present 0 0',
    'wait',
    'present 0 0',
    'wait',
    'present 0 0',
  ]);
});

it('keeps presenting when there is no containing output', () => {
  const mock = setup();
  mock.disconnect();
  mock.pacing.refresh();
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'release',
    'true Error: missing',
    'present 1 0',
  ]);
});

it('keeps presenting after four frames even when the worker never returns', () => {
  const mock = setup();
  mock.stall();
  mock.frame();
  mock.advance(66);
  expect(mock.calls).toEqual(['acquire', 'wait']);
  mock.advance(1);
  mock.advance(2000);
  mock.frame();
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'present 0 0',
    'present 1 0',
    'present 1 0',
  ]);
});

it('draws once at the deadline and waits again after the worker returns', () => {
  const mock = setup();
  mock.stall();
  mock.frame();
  mock.advance(67);
  mock.resume();
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'present 0 0',
    'wait',
    'present 0 0',
  ]);
});

it('keeps a replaced output alive until the worker returns', () => {
  const mock = setup();
  mock.stall();
  mock.frame();
  mock.pacing.refresh();
  expect(mock.calls).toEqual(['acquire', 'wait', 'acquire']);
  mock.resume();
  mock.frame();
  expect(mock.calls.slice(3)).toEqual([
    'release',
    'present 1 0',
    'wait',
    'present 0 0',
  ]);
});

it('defers release on close and releases only once', () => {
  const mock = setup();
  mock.stall();
  mock.frame();
  mock.pacing.close();
  mock.pacing.close();
  expect(mock.calls).toEqual(['acquire', 'wait']);
  mock.resume();
  expect(mock.calls.slice(2)).toEqual(['release', 'present 1 0']);
});
