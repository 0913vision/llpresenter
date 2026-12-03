import type {UpdateFailureKind} from '@core/schema/app/update';
import {ioFailureText} from './ioFailureText';

/** The retry prompt when no specific update failure reason is available. */
export const UPDATE_RETRY_REASON = '잠시 후 다시 시도하십시오.';

const UPDATE_FAILURE_TEXT = {
  'release-unavailable': '업데이트 정보를 찾지 못했습니다.',
  'verification-failed': '설치 파일을 확인하지 못했습니다.',
  network: '네트워크에 연결하지 못했습니다.',
} as const;

/** Describes a confirmed failure. The existing retry action retries the failed step. */
export function updateFailureText(reasonKind: UpdateFailureKind): string {
  switch (reasonKind) {
    case 'release-unavailable':
    case 'verification-failed':
    case 'network':
      return UPDATE_FAILURE_TEXT[reasonKind];
    case 'missing':
    case 'permission':
    case 'disk-full':
    case 'locked':
    case 'invalid-content':
      return ioFailureText(reasonKind, 'write');
  }
}
