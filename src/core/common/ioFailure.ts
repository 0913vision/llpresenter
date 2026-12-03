import {isRecord} from './guards';

/** Confirmed file failure causes that can be shared with an operator. */
export const IO_FAILURE_KINDS = [
  'missing',
  'permission',
  'disk-full',
  'locked',
  'invalid-content',
] as const;

export type IoFailureKind = (typeof IO_FAILURE_KINDS)[number];

/** Classifies a filesystem error by code, without interpreting its message. */
export function classifyIoFailure(error: unknown): IoFailureKind | undefined {
  if (!isRecord(error)) return undefined;
  switch (error.code) {
    case 'ENOENT':
      return 'missing';
    case 'EACCES':
    case 'EPERM':
      return 'permission';
    case 'ENOSPC':
      return 'disk-full';
    case 'EBUSY':
    case 'ERROR_SHARING_VIOLATION':
    case 'ERROR_LOCK_VIOLATION':
      return 'locked';
    case 'ERR_ENCODING_INVALID_ENCODED_DATA':
      return 'invalid-content';
    default:
      return undefined;
  }
}

/** Adds the confirmed cause to a failure result when one is available. */
export function ioFailureDetails(error: unknown): {
  readonly reasonKind?: IoFailureKind;
} {
  const reasonKind = classifyIoFailure(error);
  return reasonKind === undefined ? {} : {reasonKind};
}
