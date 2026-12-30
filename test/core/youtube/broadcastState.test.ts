import {describe, expect, it} from 'vitest';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {
  broadcastBlocksCreation,
  broadcastBlocksService,
  broadcastDeleteReason,
  broadcastState,
} from '@core/youtube';

describe('broadcast ownership', () => {
  const state: YoutubeState = {
    signedIn: true,
    streams: [],
    health: 'noData',
    broadcastId: 'broadcast',
    serviceId: 'owner',
  };

  it.each([
    ['created', false],
    ['ready', false],
    ['testStarting', true],
    ['testing', true],
    ['liveStarting', true],
    ['live', true],
    ['complete', false],
    [undefined, false],
  ] as const)(
    'checks lifecycle %s only for a different service',
    (lifecycle, blocked) => {
      expect(broadcastBlocksService({...state, lifecycle}, 'other')).toBe(
        blocked,
      );
      expect(broadcastBlocksService({...state, lifecycle}, 'owner')).toBe(
        false,
      );
    },
  );

  it('protects an armed broadcast until the wait ends', () => {
    const ready = {...state, lifecycle: 'ready'} as const;
    expect(broadcastBlocksService({...ready, startArmed: true}, 'other')).toBe(
      true,
    );
    expect(broadcastBlocksService(ready, 'other')).toBe(false);
  });

  it.each(['broadcastStart', 'broadcastStop'] as const)(
    'blocks during running %s work until it settles',
    kind => {
      expect(
        broadcastBlocksService(
          {...state, work: {[kind]: {id: 1, phase: 'running'}}},
          'other',
        ),
      ).toBe(true);
      expect(
        broadcastBlocksService(
          {...state, work: {[kind]: {id: 1, phase: 'failed'}}},
          'other',
        ),
      ).toBe(false);
    },
  );

  it('lets the same service create immediately after YouTube accepts a stop', () => {
    const stopped = {
      ...state,
      lifecycle: 'complete',
      work: {broadcastStop: {id: 1, phase: 'running'}},
    } as const;
    expect(broadcastBlocksCreation(stopped, 'owner')).toBe(false);
    expect(broadcastBlocksCreation(stopped, 'other')).toBe(true);
    expect(
      broadcastBlocksCreation({...stopped, lifecycle: 'live'}, 'owner'),
    ).toBe(true);
  });
});

describe('broadcast deletion', () => {
  it.each(['created', 'ready', 'complete'] as const)(
    'allows deletion in %s',
    lifecycle => expect(broadcastDeleteReason(lifecycle)).toBeUndefined(),
  );

  it.each([
    'testStarting',
    'testing',
    'liveStarting',
    'live',
    undefined,
  ] as const)(
    'requires a settled or finished broadcast before deletion in %s',
    lifecycle => expect(broadcastDeleteReason(lifecycle)).toBeDefined(),
  );
});

describe('broadcastState', () => {
  it.each([
    'created',
    'ready',
    'testStarting',
    'testing',
    'liveStarting',
    'live',
    'complete',
  ])('maps the %s lifecycle', lifecycle => {
    expect(
      broadcastState({id: 'broadcast', status: {lifeCycleStatus: lifecycle}}),
    ).toEqual({lifecycle});
  });

  it.each(['public', 'unlisted', 'private'])('maps %s privacy', privacy => {
    expect(
      broadcastState({id: 'broadcast', status: {privacyStatus: privacy}}),
    ).toEqual({privacy});
  });

  it('omits unknown and missing fields', () => {
    expect(
      broadcastState({
        id: 'broadcast',
        status: {privacyStatus: 'unknown', lifeCycleStatus: 'revoked'},
      }),
    ).toEqual({});
    expect(broadcastState(undefined)).toEqual({});
  });

  it('caps title and description and retains empty values', () => {
    expect(
      broadcastState({
        id: 'broadcast',
        snippet: {title: 'x'.repeat(101), description: 'y'.repeat(5001)},
      }),
    ).toEqual({title: 'x'.repeat(100), description: 'y'.repeat(5000)});
    expect(
      broadcastState({id: 'broadcast', snippet: {title: '', description: ''}}),
    ).toEqual({title: '', description: ''});
  });
});
