import {
  parseRemoteControlReply,
  parseRemoteControlRequest,
  type RemoteControlReply,
  type RemoteControlRequest,
} from '@core/schema/remote/control';
import {message, push, signal, type IpcPort} from './endpoint';

/** Requests that main sends to the control window and its replies. */
export const remoteEndpoints = {
  ready: signal('remote:ready'),
  requests: push<RemoteControlRequest>(
    'remote:request',
    parseRemoteControlRequest,
  ),
  reply: message<RemoteControlReply>('remote:reply', parseRemoteControlReply),
};

/** The remote-control part of the preload API. */
export function remoteApi(port: IpcPort) {
  return {
    ready: port.signal(remoteEndpoints.ready),
    subscribe: port.subscribe(remoteEndpoints.requests),
    reply: port.message(remoteEndpoints.reply),
  };
}
export type RemoteApi = ReturnType<typeof remoteApi>;
