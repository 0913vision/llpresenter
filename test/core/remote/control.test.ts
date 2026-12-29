import {expect, it} from 'vitest';
import {
  parseRemoteControlReply,
  parseRemoteControlRequest,
} from '@core/schema/remote/control';

it('validates the bounded control-window request and reply', () => {
  expect(
    parseRemoteControlRequest({requestId: 'r', kind: 'item', id: 'a', slide: 2})
      .ok,
  ).toBe(true);
  expect(
    parseRemoteControlRequest({requestId: 'r', kind: 'item', slide: 0}).ok,
  ).toBe(false);
  expect(parseRemoteControlRequest({requestId: 'r', kind: 'command'}).ok).toBe(
    false,
  );
  expect(parseRemoteControlRequest({requestId: '', kind: 'command'}).ok).toBe(
    false,
  );
  expect(
    parseRemoteControlReply({
      requestId: 'r',
      result: 'unavailable',
      reason: '지금은 요청을 실행할 수 없습니다.',
    }).ok,
  ).toBe(true);
  expect(parseRemoteControlReply({requestId: 'r', result: 'other'}).ok).toBe(
    false,
  );
});
