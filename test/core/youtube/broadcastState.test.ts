import {describe, expect, it} from 'vitest';
import {broadcastState} from '@core/youtube';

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
