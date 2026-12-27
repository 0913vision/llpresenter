import {describe, expect, it} from 'vitest';
import {
  isFrameRateReport,
  isRendererLogEntry,
  parsePresenterTransition,
  parseFrameRateReport,
  parseOutputHealthReport,
  parseRendererLogEntry,
  parseFrameReadyReport,
  parseFrameReadyReply,
  rendererErrorEntry,
} from '@core/schema/app/ipcPayloads';
import {MAIN_SCREEN} from '@fixtures/core/screenIds';

describe('output health', () => {
  it('accepts a bounded screen id without a fabricated FPS value', () => {
    expect(parseOutputHealthReport({screenId: MAIN_SCREEN})).toEqual({
      ok: true,
      value: {screenId: MAIN_SCREEN},
    });
    expect(parseOutputHealthReport({screenId: 'a'.repeat(200)}).ok).toBe(true);
  });
  it.each([
    null,
    {},
    {screenId: ''},
    {screenId: 1},
    {screenId: 'a'.repeat(201)},
  ])('rejects malformed health %j', value => {
    expect(parseOutputHealthReport(value).ok).toBe(false);
  });
});

describe('frame readiness', () => {
  it('accepts a current version and boolean acknowledgment', () => {
    const value = {
      screenId: MAIN_SCREEN,
      version: 7,
      width: 1920,
      height: 1080,
      ready: true,
    };
    expect(parseFrameReadyReport(value)).toEqual({ok: true, value});
    expect(parseFrameReadyReply(false)).toEqual({ok: true, value: false});
  });
  it.each([
    {screenId: MAIN_SCREEN, version: 1, width: 0, height: 1080, ready: true},
    {
      screenId: MAIN_SCREEN,
      version: 1,
      width: 1920,
      height: Infinity,
      ready: true,
    },
    {
      screenId: MAIN_SCREEN,
      version: 1,
      width: 1920,
      height: 1080,
      ready: 'yes',
    },
    {screenId: '', version: 1},
    {screenId: 'x'.repeat(201), version: 0},
    {screenId: MAIN_SCREEN, version: -1},
    {screenId: MAIN_SCREEN, version: 0.5},
    {screenId: MAIN_SCREEN, version: Infinity},
    {screenId: MAIN_SCREEN, version: Number.MAX_SAFE_INTEGER + 1},
  ])('rejects malformed ready reports %j', value => {
    expect(parseFrameReadyReport(value).ok).toBe(false);
  });
});

describe('parseRendererLogEntry', () => {
  it('preserves bounded transition timing and rejects an invalid end', () => {
    const entry = {
      level: 'info',
      message: 'output window transition',
      transition: {
        screen: MAIN_SCREEN,
        kind: 'wipe',
        dir: 'left',
        type: 'transitioned',
        set: 700,
        taken: 708,
        frames: null,
        late: null,
      },
    };
    expect(parseRendererLogEntry(entry)).toEqual({ok: true, value: entry});
    const {screen, set, type, taken, frames, late} = entry.transition;
    const fade = {screen, set, type, taken, frames, late, kind: 'fadeThrough'};
    expect(parseRendererLogEntry({...entry, transition: fade}).ok).toBe(true);
    expect(
      parseRendererLogEntry({...entry, transition: {...fade, kind: 'unknown'}})
        .ok,
    ).toBe(false);
    expect(
      parseRendererLogEntry({
        ...entry,
        transition: {...entry.transition, taken: -1},
      }).ok,
    ).toBe(false);
    expect(
      parseRendererLogEntry({
        ...entry,
        transition: {...entry.transition, set: 1},
      }).ok,
    ).toBe(false);
  });
  it('accepts an entry with and without a detail', () => {
    const entry = {level: 'error', message: 'render failed', detail: 'stack'};

    expect(parseRendererLogEntry(entry)).toEqual({ok: true, value: entry});
    expect(isRendererLogEntry({level: 'info', message: 'started'})).toBe(true);
  });

  it('accepts the longest message and detail', () => {
    expect(
      isRendererLogEntry({
        level: 'warn',
        message: 'm'.repeat(500),
        detail: 'd'.repeat(4000),
      }),
    ).toBe(true);
  });

  it.each([
    ['an unknown level', {level: 'debug'}, 'level'],
    ['an empty message', {message: ''}, 'message'],
    ['a message over 500 characters', {message: 'm'.repeat(501)}, 'message'],
    ['a detail over 4000 characters', {detail: 'd'.repeat(4001)}, 'detail'],
    ['a detail that is not text', {detail: {stack: 'x'}}, 'detail'],
  ])('rejects %s', (_name, change, field) => {
    const result = parseRendererLogEntry({
      level: 'error',
      message: 'render failed',
      ...change,
    });

    expect(result.ok ? undefined : result.error.field).toBe(field);
  });
});

describe('rendererErrorEntry', () => {
  it('logs an error with its stack', () => {
    const error = new Error('disk full');

    expect(rendererErrorEntry('could not save', error)).toEqual({
      level: 'error',
      message: 'could not save',
      detail: error.stack,
    });
  });

  it('logs anything else thrown as text', () => {
    expect(rendererErrorEntry('could not read', 'offline').detail).toBe(
      'offline',
    );
  });

  it('writes out the fields of a detail object, so the line names what failed', () => {
    expect(
      rendererErrorEntry('could not load a background media file', {
        src: 'llp-media://media/1d26a4f8',
        code: 4,
      }).detail,
    ).toBe('{"src":"llp-media://media/1d26a4f8","code":4}');
  });

  it('writes an object that can not be written out as text', () => {
    const loop: Record<string, unknown> = {};
    loop['self'] = loop;
    expect(rendererErrorEntry('could not draw', loop).detail).toBe(
      '[object Object]',
    );
  });

  it('cuts a long message and stack to what main takes, so the line is kept', () => {
    const error = new Error('x');
    error.stack = 's'.repeat(9000);

    const entry = rendererErrorEntry('m'.repeat(900), error);

    expect(entry.message).toHaveLength(500);
    expect(entry.detail).toHaveLength(4000);
    expect(isRendererLogEntry(entry)).toBe(true);
  });
});

describe('parseFrameRateReport', () => {
  it('accepts frame rates from 0 to 240, fractions included', () => {
    for (const fps of [0, 59.94, 240]) {
      expect(parseFrameRateReport({screenId: MAIN_SCREEN, fps})).toEqual({
        ok: true,
        value: {screenId: MAIN_SCREEN, fps},
      });
    }
  });

  it.each([
    ['a negative rate', {fps: -1}, 'fps'],
    ['a rate over 240', {fps: 241}, 'fps'],
    ['an infinite rate', {fps: Infinity}, 'fps'],
    ['a rate that is not a number', {fps: NaN}, 'fps'],
    ['an empty screen id', {screenId: ''}, 'screenId'],
  ])('rejects %s', (_name, change, field) => {
    const result = parseFrameRateReport({
      screenId: MAIN_SCREEN,
      fps: 60,
      ...change,
    });

    expect(result.ok ? undefined : result.error.field).toBe(field);
  });

  it('rejects values that are not objects', () => {
    expect(isFrameRateReport(null)).toBe(false);
    expect(isFrameRateReport([60])).toBe(false);
  });
});

it('requires a timed page animation for fade through', () => {
  const message = {
    screenId: MAIN_SCREEN,
    transition: {kind: 'fadeThrough', sec: 2},
  };
  expect(parsePresenterTransition({...message, page: true}).ok).toBe(true);
  expect(parsePresenterTransition(message).ok).toBe(false);
  expect(
    parsePresenterTransition({
      ...message,
      page: true,
      transition: {...message.transition, dir: 'up'},
    }).ok,
  ).toBe(false);
});

it('accepts a timed page wipe and rejects invalid page signals', () => {
  const message = {
    screenId: MAIN_SCREEN,
    transition: {kind: 'wipe', sec: 2},
    page: true,
  };
  expect(parsePresenterTransition(message)).toEqual({ok: true, value: message});
  expect(parsePresenterTransition({...message, page: false}).ok).toBe(false);
  expect(
    parsePresenterTransition({...message, transition: {kind: 'push', sec: 2}})
      .ok,
  ).toBe(false);
});
