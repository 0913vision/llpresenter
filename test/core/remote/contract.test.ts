import {expect, it} from 'vitest';
import {remoteCommands} from '@core/remote/commands';
import {remoteError} from '@core/remote/errors';
import {buildRemoteStatus} from '@core/remote/status';
import {emptyLiveState} from '@core/schema/live/live';

it('offers output commands without editing or window commands', () => {
  const ids = remoteCommands.map(command => command.id);
  expect(ids).toContain('show.next');
  expect(ids).toContain('clear.all');
  expect(remoteCommands).toContainEqual({
    id: 'item.stop',
    name: '대기 화면',
    group: '지우기',
  });
  expect(ids).not.toContain('app.quit');
  expect(ids).not.toContain('audio.toggleRepeat');
  expect(ids).not.toContain('service.new');
});
it('maps all failures to their documented HTTP status', () => {
  expect(remoteError('bad-request').status).toBe(400);
  expect(remoteError('forbidden').status).toBe(403);
  expect(remoteError('unknown').status).toBe(404);
  expect(remoteError('unavailable', '이유입니다.')).toMatchObject({
    status: 409,
    body: {error: {message: '이유입니다.'}},
  });
  expect(remoteError('not-ready').status).toBe(503);
});
it('builds status from the live state and labels', () => {
  const state = {
    ...emptyLiveState(),
    outputs: {screen: true},
    stageMessage: '안내',
  };
  expect(
    buildRemoteStatus(
      state,
      {screens: [{id: 'screen', name: '청중'}], timers: [], audioTitle: null},
      {wall: 0, timer: 0},
    ),
  ).toMatchObject({
    item: null,
    screens: [{id: 'screen', name: '청중', on: true}],
    layers: {slide: false},
    stageMessage: '안내',
    audio: {playing: false, title: null},
  });
});
