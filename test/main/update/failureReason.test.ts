import {expect, it} from 'vitest';
import {updateFailureKind} from '@main/update/failureReason';

it.each([
  [{code: 'ENOTFOUND'}, 'network'],
  [new Error('net::ERR_INTERNET_DISCONNECTED'), 'network'],
  [new Error('Request timed out'), 'network'],
  [{statusCode: 404}, 'release-unavailable'],
  [{code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'}, 'release-unavailable'],
  [{code: 'ERR_UPDATER_INVALID_UPDATE_INFO'}, 'invalid-content'],
  [{code: 'ERR_CHECKSUM_MISMATCH'}, 'verification-failed'],
  [{code: 'ERR_UPDATER_INVALID_SIGNATURE'}, 'verification-failed'],
  [{code: 'ENOSPC', message: 'Saving offline installer'}, 'disk-full'],
  [{code: 'EPERM'}, 'permission'],
  [{code: 'EBUSY'}, 'locked'],
  [
    {
      code: 'ERR_UPDATER_INVALID_RELEASE_FEED',
      message:
        'Cannot parse releases feed: Error: net::ERR_NAME_NOT_RESOLVED\n    at request',
    },
    'network',
  ],
])('classifies a confirmed update failure %j', (error, reasonKind) => {
  expect(updateFailureKind(error)).toBe(reasonKind);
});

it.each([
  new Error('Cannot read C:/offline/latest.yml'),
  new Error('net::ERR_INVALID_ARGUMENT'),
  new Error('Metadata says network unavailable'),
  new Error('404 in version string'),
  {code: 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND', message: 'Unexpected token'},
  {
    code: 'ERR_UPDATER_INVALID_RELEASE_FEED',
    message: 'SyntaxError\nXML:\nError: net::ERR_INTERNET_DISCONNECTED',
  },
  {statusCode: 503},
  'ETIMEDOUT',
])('does not infer a cause from ambiguous input %j', error => {
  expect(updateFailureKind(error)).toBeUndefined();
});
