import {describe, expect, it} from 'vitest';
import {parseRemoteRoute, type RemoteRoute} from '@core/schema/remote/routes';

const validRequests: ReadonlyArray<
  readonly [method: string, path: string, route: RemoteRoute, body?: unknown]
> = [
  ['GET', '/v1/version', {kind: 'version'}],
  ['GET', '/v1/commands', {kind: 'commands'}],
  ['POST', '/v1/commands/show.next', {kind: 'command', id: 'show.next'}],
  ['GET', '/v1/service', {kind: 'service'}],
  ['POST', '/v1/service/items/abc/show', {kind: 'item', id: 'abc'}],
  ['POST', '/v1/service/items/abc/show', {kind: 'item', id: 'abc'}, {}],
  [
    'POST',
    '/v1/service/items/abc/show',
    {kind: 'item', id: 'abc', slide: 2},
    {slide: 2},
  ],
  ['GET', '/v1/macros', {kind: 'macros'}],
  ['POST', '/v1/macros/abc/run', {kind: 'macro', id: 'abc'}],
  ['GET', '/v1/props', {kind: 'props'}],
  ['POST', '/v1/props/abc/toggle', {kind: 'prop', id: 'abc'}],
  ['GET', '/v1/timers', {kind: 'timers'}],
  ['POST', '/v1/timers/abc/start', {kind: 'timer', id: 'abc', op: 'start'}],
  ['POST', '/v1/timers/abc/pause', {kind: 'timer', id: 'abc', op: 'pause'}],
  ['POST', '/v1/timers/abc/reset', {kind: 'timer', id: 'abc', op: 'reset'}],
  ['GET', '/v1/messages', {kind: 'messages'}],
  ['POST', '/v1/messages/abc/show', {kind: 'message', id: 'abc', op: 'show'}],
  ['POST', '/v1/messages/abc/clear', {kind: 'message', id: 'abc', op: 'clear'}],
  ['PUT', '/v1/stage/message', {kind: 'stage', text: '안내'}, {text: '안내'}],
  ['DELETE', '/v1/stage/message', {kind: 'stage-clear'}],
  ['POST', '/v1/audio/toggle', {kind: 'audio', op: 'toggle'}],
  ['POST', '/v1/audio/next', {kind: 'audio', op: 'next'}],
  ['POST', '/v1/audio/previous', {kind: 'audio', op: 'previous'}],
  ['POST', '/v1/clear/all', {kind: 'clear', layer: 'all'}],
  ['POST', '/v1/clear/slide', {kind: 'clear', layer: 'slide'}],
  ['POST', '/v1/clear/media', {kind: 'clear', layer: 'media'}],
  ['POST', '/v1/clear/prop', {kind: 'clear', layer: 'prop'}],
  ['POST', '/v1/clear/audio', {kind: 'clear', layer: 'audio'}],
  ['POST', '/v1/clear/message', {kind: 'clear', layer: 'message'}],
  ['GET', '/v1/screens', {kind: 'screens'}],
  ['PUT', '/v1/screens/abc', {kind: 'screen', id: 'abc', on: true}, {on: true}],
  ['GET', '/v1/status', {kind: 'status'}],
  ['GET', '/v1/status/updates', {kind: 'updates'}],
  ['POST', '/v1/comm%61nds/a%20b', {kind: 'command', id: 'a b'}],
  ['POST', '/v1/commands/a%3Fb%23c', {kind: 'command', id: 'a?b#c'}],
  [
    'POST',
    `/v1/commands/${'a'.repeat(200)}`,
    {kind: 'command', id: 'a'.repeat(200)},
  ],
];

const refusedRequests: ReadonlyArray<
  readonly [method: string, path: string, body?: unknown]
> = [
  ['GET', '/v1/unknown'],
  ['GET', '/v1/commands/show.next'],
  ['GET', '/v1/version', {}],
  ['POST', '/v1/commands/a', null],
  ['POST', '/v1/commands/'],
  ['POST', '/v1/commands/%'],
  ['POST', '/v1/commands/a%2Fb'],
  ['POST', '/v1/commands/a?b'],
  ['POST', '/v1/commands/a#b'],
  ['POST', `/v1/commands/${'a'.repeat(201)}`],
  ['POST', '/v1/audio/stop'],
  ['POST', '/v1/audio/play'],
  ['POST', '/v1/timers/a/toggle'],
  ['POST', '/v1/messages/a/send'],
  ['POST', '/v1/clear/stage'],
  ['GET', '/v1/status?x=1'],
  ['GET', '/v1/status/%75pdates'],
  ['POST', '/v1/service/items/a/show', {slide: 0}],
  ['POST', '/v1/service/items/a/show', {slide: 2, extra: true}],
  ['PUT', '/v1/screens/a', {on: 'true'}],
  ['PUT', '/v1/screens/a'],
  ['PUT', '/v1/stage/message', {text: ''}],
  ['PUT', '/v1/stage/message'],
];

describe('remote routes', () => {
  it('parses every documented route into its typed operation', () => {
    for (const [method, path, route, body] of validRequests) {
      expect(
        parseRemoteRoute(method, path, body),
        `${method} ${path}`,
      ).toStrictEqual(route);
    }
  });

  it('refuses malformed and undocumented requests', () => {
    for (const [method, path, body] of refusedRequests) {
      expect(
        parseRemoteRoute(method, path, body),
        `${method} ${path}`,
      ).toBeNull();
    }
  });
});
