import type {IoFailureKind} from '@core/common/ioFailure';

const IO_FAILURE_TEXT: Readonly<Record<IoFailureKind, string>> = {
  missing: '파일이 없습니다.',
  permission: '쓸 권한이 없습니다.',
  'disk-full': '저장 공간이 부족합니다.',
  locked: '다른 프로그램이 파일을 쓰고 있습니다.',
  'invalid-content': '파일 내용을 읽을 수 없습니다.',
};

/** Names a confirmed file failure and gives the operator the step before retrying. */
export function ioFailureText(
  reasonKind: IoFailureKind,
  operation: 'read' | 'write',
): string {
  if (operation === 'read' && reasonKind === 'permission') {
    return '읽을 권한이 없습니다.';
  }
  if (operation === 'write' && reasonKind === 'disk-full') {
    return `${IO_FAILURE_TEXT[reasonKind]} 저장 공간을 확보한 뒤 다시 시도하십시오.`;
  }
  return IO_FAILURE_TEXT[reasonKind];
}
