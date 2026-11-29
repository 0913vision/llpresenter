import {
  parseYoutubeCommand,
  parseYoutubeReply,
  parseYoutubeState,
} from '@core/schema/services/youtubeIpc';
import {push, query, request, type IpcPort} from './endpoint';

/** YouTube operations and state changes at the IPC boundary. */
export const youtubeEndpoints = {
  state: query('youtube:state', parseYoutubeState),
  command: request('youtube:command', {
    request: parseYoutubeCommand,
    reply: parseYoutubeReply,
  }),
  changed: push('youtube:changed', parseYoutubeState),
};

/** Creates the renderer's YouTube API. */
export function youtubeApi(port: IpcPort) {
  return {
    state: port.query(youtubeEndpoints.state),
    command: port.request(youtubeEndpoints.command),
    subscribe: port.subscribe(youtubeEndpoints.changed),
  };
}
/** The renderer's YouTube API. */
export type YoutubeApi = ReturnType<typeof youtubeApi>;
