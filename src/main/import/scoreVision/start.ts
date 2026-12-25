import type {Logger} from '../../base/log';
import {LlmServer} from './server';
import {createLlmRequests} from './requests';

/** Owns the local vision server for score recognition. */
export function startScoreVision({log}: {readonly log: Logger}) {
  const server = new LlmServer({
    onStatusChange: state => log.info('score vision status changed', state),
  });
  const requests = createLlmRequests(server.endpoint);
  server
    .start()
    .catch((error: unknown) =>
      log.error('could not start score vision', error),
    );
  return {
    stop: () => server.stop(),
    vision: {
      available: (signal: AbortSignal) => server.supportsVision(signal),
      band: requests.band,
      picture: requests.picture,
    },
  };
}
