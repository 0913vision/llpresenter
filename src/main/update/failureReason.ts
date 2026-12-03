import {isRecord} from '@core/common/guards';
import {classifyIoFailure} from '@core/common/ioFailure';
import type {UpdateFailureKind} from '@core/schema/app/update';

const NETWORK_CODES = new Set([
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
]);

const CHROMIUM_NETWORK_ERROR =
  /^net::ERR_(?:ADDRESS_UNREACHABLE|CONNECTION_(?:ABORTED|CLOSED|REFUSED|RESET|TIMED_OUT)|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|PROXY_CONNECTION_FAILED|TIMED_OUT)$/u;

/** Classifies updater failures using filesystem, updater, and transport error codes. */
export function updateFailureKind(
  error: unknown,
): UpdateFailureKind | undefined {
  const io = classifyIoFailure(error);
  if (io !== undefined) return io;
  if (!isRecord(error)) return undefined;
  switch (error.code) {
    case 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND':
    case 'ERR_UPDATER_NO_PUBLISHED_VERSIONS':
      return 'release-unavailable';
    case 'ERR_UPDATER_INVALID_RELEASE_FEED':
    case 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND':
      return wrappedNetworkError(error.message) ? 'network' : undefined;
    case 'ERR_UPDATER_INVALID_UPDATE_INFO':
    case 'ERR_UPDATER_INVALID_VERSION':
      return 'invalid-content';
    case 'ERR_CHECKSUM_MISMATCH':
    case 'ERR_UPDATER_INVALID_SIGNATURE':
    case 'ERR_UPDATER_NO_CHECKSUM':
      return 'verification-failed';
    default:
      if (error.statusCode === 404) return 'release-unavailable';
      return (typeof error.code === 'string' &&
        NETWORK_CODES.has(error.code)) ||
        (typeof error.message === 'string' && isNetworkMessage(error.message))
        ? 'network'
        : undefined;
  }
}

function isNetworkMessage(message: string): boolean {
  return (
    CHROMIUM_NETWORK_ERROR.test(message) || message === 'Request timed out'
  );
}

function wrappedNetworkError(message: unknown): boolean {
  if (typeof message !== 'string') return false;
  const firstLine = message.split('\n', 1)[0] ?? '';
  const cause = /: Error: (net::ERR_[A-Z_]+|Request timed out)$/u.exec(
    firstLine,
  )?.[1];
  return cause !== undefined && isNetworkMessage(cause);
}
