import {bibleEndpoints} from '@contracts/ipc/bible';
import {IpcHost} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {ChooserQueue} from './llm/queue';
import {LlmServer} from './llm/server';
import {createLlmRequests} from './llm/requests';

/** Owns the optional local server and each window's cancellable chooser work. */
export function registerBibleAi({log}: {readonly log: Logger}) {
  const ipc = new IpcHost(log);
  const server = new LlmServer({
    onStatusChange: state => log.info('local LLM status changed', state),
  });
  const requests = createLlmRequests(server.endpoint);
  const queue = new ChooserQueue(requests.choose);
  ipc.query(bibleEndpoints.llmStatus, () => {
    const state = server.getState();
    if (state.status === 'failed' || state.status === 'missing') {
      server
        .start()
        .catch((error: unknown) =>
          log.warn('could not restart local LLM', error),
        );
    }
    return state;
  });
  ipc.request(
    bibleEndpoints.chooseBoundary,
    async (request, {contents: sender}) => {
      if (!server.getState().available) {
        throw new Error('Local LLM unavailable');
      }
      const cancel = (): void => {
        queue.cancel(sender.id);
      };
      sender.once('destroyed', cancel);
      try {
        return await queue.enqueue(sender.id, request);
      } finally {
        sender.removeListener('destroyed', cancel);
      }
    },
  );
  ipc.request(bibleEndpoints.cancelBoundary, ({lookupId}, {contents}) =>
    queue.cancel(contents.id, lookupId),
  );
  server
    .start()
    .catch((error: unknown) => log.error('could not start local LLM', error));
  const stop = (): void => {
    queue.stop();
    server.stop();
    ipc.close();
  };
  return {
    stop,
    vision: {
      available: (signal: AbortSignal) => server.supportsVision(signal),
      band: requests.band,
      picture: requests.picture,
    },
  };
}
