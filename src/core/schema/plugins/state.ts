import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {
  MAX_PLUGINS,
  pluginDescription,
  pluginId,
  pluginName,
  pluginUi,
  pluginVersion,
} from './manifest';
import {pluginText} from './messages';
import {pluginUiMessage} from './uiMessage';

const key = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const panel = payloadObject({key, session: key});
const entry = payloadObject({
  key,
  id: v.exactOptional(pluginId),
  name: pluginName,
  folderName: v.exactOptional(pluginText),
  version: v.exactOptional(pluginVersion),
  description: v.exactOptional(pluginDescription),
  ui: v.exactOptional(pluginUi),
  enabled: v.boolean(),
  available: v.boolean(),
  status: v.picklist(['off', 'starting', 'on', 'problem']),
  reason: v.exactOptional(pluginText),
});

const state = payloadObject({
  entries: v.pipe(v.array(entry), v.maxLength(MAX_PLUGINS)),
  panel: v.nullable(panel),
  panels: v.exactOptional(v.pipe(v.array(panel), v.maxLength(MAX_PLUGINS))),
});

const uiDelivery = payloadObject({session: key, message: pluginUiMessage});
const command = v.union([
  payloadObject({kind: v.literal('enable'), key, enabled: v.boolean()}),
  payloadObject({kind: v.picklist(['restart', 'open', 'close']), key}),
  payloadObject({kind: v.picklist(['refresh', 'folder'])}),
  payloadObject({kind: v.literal('frame-ready'), session: key}),
  payloadObject({
    kind: v.literal('ui'),
    session: key,
    message: pluginUiMessage,
  }),
]);

export type PluginEntry = v.InferOutput<typeof entry>;
export type PluginState = v.InferOutput<typeof state>;
export type PluginPanelState = v.InferOutput<typeof panel>;
export type PluginCommand = v.InferOutput<typeof command>;
export type PluginUiDelivery = v.InferOutput<typeof uiDelivery>;

export function parsePluginState(value: unknown) {
  return parsePayload(state, value);
}

export function parsePluginCommand(value: unknown) {
  const parsed = parsePayload(command, value);
  if (parsed.ok) return parsed;
  return {
    ok: false as const,
    error: {field: '', message: 'Invalid plugin command'},
  };
}

export function parsePluginUiDelivery(value: unknown) {
  return parsePayload(uiDelivery, value);
}
