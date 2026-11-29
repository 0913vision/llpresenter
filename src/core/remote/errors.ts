/** The error envelope and status required by the remote interface. */
export type RemoteErrorCode =
  'bad-request' | 'forbidden' | 'unknown' | 'unavailable' | 'not-ready';

const statuses: Record<RemoteErrorCode, number> = {
  'bad-request': 400,
  forbidden: 403,
  unknown: 404,
  unavailable: 409,
  'not-ready': 503,
};
const messages: Record<RemoteErrorCode, string> = {
  'bad-request': '요청이 올바르지 않습니다.',
  forbidden: '이 요청은 허용되지 않습니다.',
  unknown: '요청한 항목을 찾을 수 없습니다.',
  unavailable: '지금 실행할 수 없습니다.',
  'not-ready': '진행 창이 아직 준비되지 않았습니다.',
};

/** Maps a failure to its HTTP status and JSON answer. */
export function remoteError(code: RemoteErrorCode, message = messages[code]) {
  return {
    status: statuses[code],
    body: {ok: false as const, error: {code, message}},
  };
}
