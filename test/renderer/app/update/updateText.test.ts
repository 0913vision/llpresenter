import {expect, it} from 'vitest';
import {UPDATE_RETRY_REASON} from '@core/app';
import {
  updateChoices,
  updateFacts,
  updateTitle,
} from '@renderer/app/update/updateText';

it('puts the failed operation in the title and the reason before version metadata', () => {
  const status = {
    kind: 'error',
    stage: 'download',
    version: '1.2.3',
    reason: UPDATE_RETRY_REASON,
    reasonKind: 'disk-full',
  } as const;
  expect(updateTitle(status)).toBe('업데이트를 내려받지 못했습니다.');
  expect(updateFacts(status, {outputsOn: false, asNotice: false})).toEqual([
    '저장 공간이 부족합니다. 저장 공간을 확보한 뒤 다시 시도하십시오.',
    '버전 1.2.3',
  ]);
});

it('uses only the failed step and retry button when the cause is unknown', () => {
  const status = {
    kind: 'error',
    stage: 'check',
    reason: UPDATE_RETRY_REASON,
  } as const;
  expect(updateTitle(status)).toBe('업데이트를 확인하지 못했습니다.');
  expect(updateFacts(status, {outputsOn: false, asNotice: false})).toEqual([]);
  expect(updateChoices(status).label).toBe('다시 시도');
  expect(
    updateFacts(
      {
        ...status,
        reason: 'Failed to read C:/private/latest.yml',
        version: '1.2.3',
      },
      {outputsOn: false, asNotice: false},
    ),
  ).toEqual([]);
});

it('requires a reason kind even when the reason string matches known wording', () => {
  expect(
    updateFacts(
      {
        kind: 'error',
        stage: 'check',
        reason: '업데이트 정보를 찾지 못했습니다.',
      },
      {outputsOn: false, asNotice: false},
    ),
  ).toEqual([]);
});

it('warns that the screens go off only for an update to take while they are on', () => {
  const warning = '업데이트 중 화면이 꺼지고 다시 시작하면 복원됩니다.';
  const offer = {kind: 'available', version: '1.2.3'} as const;
  expect(updateFacts(offer, {outputsOn: true, asNotice: false})).toEqual([
    warning,
  ]);
  expect(updateFacts(offer, {outputsOn: false, asNotice: false})).toEqual([]);
  expect(updateFacts(offer, {outputsOn: true, asNotice: true})).toEqual([]);
  expect(updateChoices(offer)).toEqual({
    label: '업데이트',
    action: 'download',
    later: true,
  });
});

it('reads the version aloud for its particle, as 0.231.2를 and 0.233.1을', () => {
  expect(updateTitle({kind: 'available', version: '0.231.2'})).toBe(
    '새 버전 0.231.2가 있습니다.',
  );
  expect(updateTitle({kind: 'available', version: '0.233.1'})).toBe(
    '새 버전 0.233.1이 있습니다.',
  );
  expect(updateTitle({kind: 'downloaded', version: '0.231.2'})).toBe(
    '새 버전 0.231.2를 설치하시겠습니까?',
  );
  expect(updateTitle({kind: 'latest', version: '0.233.0'})).toBe(
    '최신 버전 0.233.0을 사용하고 있습니다.',
  );
});
