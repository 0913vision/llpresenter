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
  let returned: (() => void) | undefined;
  let timer: {at: number; fire: () => void} | undefined;
  const calls: string[] = [];
  const module: {
    exports: {
      createOutputPacing?: (options: {
        hz: number;
        now: () => number;
        acquire: () => Output;
        report: (event: {fallback: boolean; reason: string}) => void;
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
    report({fallback, reason}) {
      calls.push(`${fallback} ${reason}`);
    },
  });
  return {
    pacing,
    calls,
    frame() {
      pacing.waitForFrame(interval => calls.push(`present ${interval} 0`));
    },
    stall() {
      stalled = true;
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
      delay = 90;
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
  mock.recover();
  mock.advance(1000);
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'release',
    'true WaitForVBlank HRESULT -1',
    'present 1 0',
    'present 1 0',
    'acquire',
    'wait',
    'false WaitForVBlank HRESULT -1',
    'present 0 0',
  ]);
});

it('falls back on a slow wait and retries immediately on a move', () => {
  const mock = setup();
  mock.slow();
  mock.frame();
  mock.recover();
  mock.pacing.refresh();
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'release',
    'true WaitForVBlank took 90.0 ms',
    'present 1 0',
    'acquire',
    'wait',
    'false WaitForVBlank took 90.0 ms',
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
    'true WaitForVBlank timed out',
    'present 1 0',
    'present 1 0',
    'present 1 0',
  ]);
});

it('ignores a late result and recovers only after the retry time', () => {
  const mock = setup();
  mock.stall();
  mock.frame();
  mock.advance(67);
  mock.resume();
  mock.frame();
  mock.advance(1000);
  mock.frame();
  expect(mock.calls).toEqual([
    'acquire',
    'wait',
    'true WaitForVBlank timed out',
    'present 1 0',
    'release',
    'present 1 0',
    'acquire',
    'wait',
    'false WaitForVBlank timed out',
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
