import {expect, it} from 'vitest';
import {powerPointFailureCard} from '@renderer/features/songs/import/powerPointFailure';

it('includes the cause and the failed operation in one sentence', () => {
  expect(powerPointFailureCard('unresponsive', 'backgrounds')).toEqual({
    title: 'PowerPoint가 응답하지 않으므로 배경을 가져올 수 없습니다.',
  });
  expect(powerPointFailureCard('unresponsive', 'slides').title).toBe(
    'PowerPoint가 응답하지 않으므로 슬라이드 그림을 가져올 수 없습니다.',
  );
  expect(powerPointFailureCard('unavailable', 'backgrounds').title).toBe(
    'PowerPoint를 사용할 수 없으므로 배경을 가져올 수 없습니다.',
  );
  expect(powerPointFailureCard('unavailable', 'slides').title).toBe(
    'PowerPoint를 사용할 수 없으므로 슬라이드 그림을 가져올 수 없습니다.',
  );
});
