import {expect, it} from 'vitest';
import {classifyIoFailure, ioFailureDetails} from '@core/common/ioFailure';

it.each([
  ['ENOENT', 'missing'],
  ['EACCES', 'permission'],
  ['EPERM', 'permission'],
  ['ENOSPC', 'disk-full'],
  ['EBUSY', 'locked'],
  ['ERROR_LOCK_VIOLATION', 'locked'],
  ['ERROR_SHARING_VIOLATION', 'locked'],
  ['ERR_ENCODING_INVALID_ENCODED_DATA', 'invalid-content'],
])('classifies %s even when the message is unrelated', (code, reasonKind) => {
  const error = Object.assign(new Error('Unrelated text'), {code});
  expect(ioFailureDetails(error)).toEqual({reasonKind});
});

it.each([new Error('EACCES in path'), {code: 'UNKNOWN'}, null, 'ENOSPC'])(
  'leaves an unclassified failure without a reason: %j',
  error => {
    expect(classifyIoFailure(error)).toBeUndefined();
    expect(ioFailureDetails(error)).toEqual({});
  },
);
