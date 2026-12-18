import {expect, it} from 'vitest';
import {createMessageId} from '@core/schema/common/ids';
import {
  liveMessages,
  messageTimeLeft,
  messageTextForScreen,
} from '@core/overlays/messagePlayback';
import {MAIN, STAGE, CAPTIONS} from '@fixtures/core/overlays';

it('keeps indefinite messages and drops a timed message at its deadline', () => {
  const messageId = createMessageId('00000000-0000-4000-8000-000000000001');
  const timed = {
    messageId,
    text: 'Invented',
    targets: 'all' as const,
    excludedTargets: [],
    startedAt: 0,
    expiresAt: 1001,
  };
  const indefinite = {
    ...timed,
    messageId: createMessageId('00000000-0000-4000-8000-000000000002'),
    expiresAt: null,
  };
  const layer = {messageId, text: timed.text, items: [timed, indefinite]};
  expect(liveMessages(layer, 1000)).toEqual([timed, indefinite]);
  expect(liveMessages(layer, 1001)).toEqual([indefinite]);
  expect(messageTimeLeft(1001, 1000)).toBe('0:01');
  expect(messageTimeLeft(65_001, 0)).toBe('1:06');
  expect(messageTimeLeft(1, 1000)).toBe('0:00');
  expect(messageTimeLeft(null, 1000)).toBeUndefined();
});

it('retains a legacy message without inventing an expiry', () => {
  expect(liveMessages({messageId: 'legacy', text: 'Invented'}, 1000)).toEqual([
    {messageId: 'legacy', text: 'Invented', expiresAt: null},
  ]);
  expect(liveMessages(null, 1000)).toEqual([]);
});

it('selects the latest routed message and respects excluded screens', () => {
  const first = {
    messageId: createMessageId('00000000-0000-4000-8000-000000000001'),
    text: 'First',
    targets: 'all' as const,
    excludedTargets: [CAPTIONS],
    startedAt: 0,
    expiresAt: null,
  };
  const second = {
    ...first,
    messageId: createMessageId('00000000-0000-4000-8000-000000000002'),
    text: 'Second',
    targets: [STAGE],
    excludedTargets: [],
  };
  const layer = {...first, items: [first, second]};
  expect(messageTextForScreen(layer, MAIN)).toBe('First');
  expect(messageTextForScreen(layer, STAGE)).toBe('Second');
  expect(messageTextForScreen(layer, CAPTIONS)).toBeNull();
  expect(messageTextForScreen(null, STAGE)).toBeNull();
});
