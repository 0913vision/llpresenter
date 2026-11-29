import {describe, expect, it} from 'vitest';
import {parseRemoteRoute} from '@core/schema/remote/routes';

describe('remote routes', () => {
  it('accepts every documented route', () => {
    for (const name of [
      'version',
      'commands',
      'service',
      'macros',
      'props',
      'timers',
      'messages',
      'screens',
      'status',
      'status/updates',
    ]) {
      expect(parseRemoteRoute('GET', `/v1/${name}`)).not.toBeNull();
    }
    for (const path of [
      'commands/show.next',
      'service/items/abc/show',
      'macros/abc/run',
      'props/abc/toggle',
      'timers/abc/start',
      'timers/abc/pause',
      'timers/abc/reset',
      'messages/abc/show',
      'messages/abc/clear',
      'audio/toggle',
      'audio/next',
      'audio/previous',
      'clear/all',
      'clear/slide',
      'clear/media',
      'clear/prop',
      'clear/audio',
      'clear/message',
    ]) {
      expect(parseRemoteRoute('POST', `/v1/${path}`)).not.toBeNull();
    }
    expect(
      parseRemoteRoute('PUT', '/v1/stage/message', {text: '안내'}),
    ).not.toBeNull();
    expect(parseRemoteRoute('DELETE', '/v1/stage/message')).not.toBeNull();
    expect(
      parseRemoteRoute('PUT', '/v1/screens/abc', {on: true}),
    ).not.toBeNull();
    expect(
      parseRemoteRoute('POST', '/v1/service/items/abc/show', {slide: 2}),
    ).toMatchObject({body: {slide: 2}});
  });
  it('rejects malformed paths, methods and values', () => {
    for (const path of [
      '/v1/commands/',
      '/v1/commands/%',
      '/v1/commands/a%2Fb',
      '/v1/audio/stop',
      '/v1/status?x=1',
    ]) {
      expect(parseRemoteRoute('POST', path)).toBeNull();
    }
    expect(parseRemoteRoute('GET', '/v1/commands/show.next')).toBeNull();
    expect(
      parseRemoteRoute('POST', '/v1/service/items/a/show', {slide: 0}),
    ).toBeNull();
    expect(parseRemoteRoute('PUT', '/v1/screens/a', {on: 'true'})).toBeNull();
    expect(parseRemoteRoute('PUT', '/v1/stage/message', {text: ''})).toBeNull();
  });
});
