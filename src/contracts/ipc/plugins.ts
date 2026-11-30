import {parsePayload} from '@core/schema/common/payload';
import {commandReply} from '@core/schema/plugins/messages';
import {
  parsePluginCommand,
  parsePluginState,
  parsePluginUiDelivery,
} from '@core/schema/plugins/state';
import {push, query, request, type IpcPort} from './endpoint';

export const pluginEndpoints = {
  state: query('plugins:state:get', parsePluginState),
  command: request('plugins:command', {
    request: parsePluginCommand,
    reply: (value: unknown) => parsePayload(commandReply, value),
  }),
  changed: push('plugins:state:changed', parsePluginState),
  ui: push('plugins:ui:received', parsePluginUiDelivery),
};

export function pluginsApi(port: IpcPort) {
  return {
    state: port.query(pluginEndpoints.state),
    command: port.request(pluginEndpoints.command),
    subscribe: port.subscribe(pluginEndpoints.changed),
    subscribeUi: port.subscribe(pluginEndpoints.ui),
  };
}

export type PluginsApi = ReturnType<typeof pluginsApi>;
