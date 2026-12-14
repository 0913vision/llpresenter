import {getSystemErrorMap} from 'node:util';

const SYSTEM_CODES = new Set(
  [...getSystemErrorMap().values()].map(([name]) => name),
);
const TRANSPORT_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'CERT_HAS_EXPIRED',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);
const MAX_CAUSE_DEPTH = 5;

/** A failure with a fixed message defined by the app. */
export class YoutubeError extends Error {}

/** YouTube rejected a Data API request due to a quota limit. */
export class YoutubeQuotaError extends YoutubeError {}

/** Describes an error without copying external messages, stacks or request data. */
export function describeYoutubeFailure(error: unknown): string {
  const details: string[] = [];
  let cause = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (!(cause instanceof Error)) {
      details.push('Non-Error failure');
      break;
    }
    details.push(describeError(cause));
    if (cause.cause === undefined) break;
    cause = cause.cause;
  }
  return details.join(' caused by ');
}

function describeError(error: Error): string {
  if (error instanceof YoutubeError) return error.message;
  if ('code' in error && typeof error.code === 'string') {
    if (SYSTEM_CODES.has(error.code) || TRANSPORT_CODES.has(error.code)) {
      return error.code;
    }
  }
  if (error instanceof SyntaxError) return 'SyntaxError';
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'TimeoutError';
  }
  return 'Error (message omitted)';
}
