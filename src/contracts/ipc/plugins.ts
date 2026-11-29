import {parsePayload} from '@core/schema/common/payload';
import {actionReply} from '@core/schema/plugins/messages';
import {parsePluginCommand, parsePluginState} from '@core/schema/plugins/state';
import {push, query, request, type IpcPort} from './endpoint';

export const pluginEndpoints = {
  state: query('plugins:state:get', parsePluginState),
  command: request('plugins:command', {
    request: parsePluginCommand,
    reply: (value: unknown) => parsePayload(actionReply, value),
  }),
  changed: push('plugins:state:changed', parsePluginState),
};

export function pluginsApi(port: IpcPort) {
  return {
    state: port.query(pluginEndpoints.state),
    command: port.request(pluginEndpoints.command),
    subscribe: port.subscribe(pluginEndpoints.changed),
  };
}

export type PluginsApi = ReturnType<typeof pluginsApi>;
