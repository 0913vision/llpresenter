import {expect, it} from 'vitest';
import {powerPointFailureCard} from '@renderer/features/songs/import/powerPointFailure';

it('says what could not be made, why, and what to do when PowerPoint does not answer', () => {
  expect(powerPointFailureCard('unresponsive', 'backgrounds')).toEqual({
    title: '배경을 가져오지 못했습니다.',
    meta: 'PowerPoint가 응답하지 않습니다. PowerPoint를 닫은 뒤 다시 가져오십시오.',
  });
  expect(powerPointFailureCard('unresponsive', 'slides').title).toBe(
    '슬라이드 그림을 가져오지 못했습니다.',
  );
});

it('says the lyrics came in when only the backgrounds needed PowerPoint', () => {
  expect(powerPointFailureCard('unavailable', 'backgrounds').meta).toBe(
    'PowerPoint를 사용할 수 없습니다. 가사는 그대로 가져왔습니다.',
  );
  expect(powerPointFailureCard('unavailable', 'slides').meta).toBe(
    'PowerPoint를 사용할 수 없습니다. PowerPoint를 사용할 수 있는 PC에서 가져오십시오.',
  );
});
