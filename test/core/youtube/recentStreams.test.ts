import {expect, it} from 'vitest';
import {recentStreamTitle, streamTitle} from '@core/youtube';

it('labels a recent key with its broadcast day in Korea', () => {
  expect(recentStreamTitle(Date.parse('2026-12-02T15:00:00Z'))).toBe(
    '자동 생성된 키 (12월 3일 방송)',
  );
  expect(recentStreamTitle(-Infinity)).toBe('자동 생성된 키');
});

it('uses the channel stream title when it is available', () => {
  expect(streamTitle({id: 'regular', snippet: {title: 'My key'}})).toBe(
    'My key',
  );
  expect(streamTitle({id: 'regular', snippet: {title: '  '}})).toBe(
    '자동 생성된 키',
  );
});
