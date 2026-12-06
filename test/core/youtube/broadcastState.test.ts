import {describe, expect, it} from 'vitest';
import {broadcastDeleteReason, broadcastState} from '@core/youtube';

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
