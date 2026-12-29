import {expect, it} from 'vitest';
import {serviceActionLabels} from '@renderer/features/service/list/serviceActionLabels';

it('uses the full dialog commands in the file menu and service picker', () => {
  expect(serviceActionLabels).toEqual({
    newService: '새 예배…',
    importItems: '다른 예배에서 가져오기…',
    saveTemplate: '예배를 템플릿으로 저장…',
  });
});
