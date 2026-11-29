import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {
  MAX_PLUGINS,
  pluginDescription,
  pluginId,
  pluginName,
  pluginVersion,
} from './manifest';
import {panelAction, panelRows, panelText} from './panel';

const key = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const entry = payloadObject({
  key,
  id: v.exactOptional(pluginId),
  name: pluginName,
  version: v.exactOptional(pluginVersion),
  description: v.exactOptional(pluginDescription),
  enabled: v.boolean(),
  available: v.boolean(),
  status: v.picklist(['off', 'starting', 'on', 'problem']),
  reason: v.exactOptional(panelText),
});

const state = payloadObject({
  entries: v.pipe(v.array(entry), v.maxLength(MAX_PLUGINS)),
  panel: v.nullable(payloadObject({key, rows: panelRows})),
});

const command = v.union([
  payloadObject({kind: v.literal('enable'), key, enabled: v.boolean()}),
  payloadObject({kind: v.picklist(['restart', 'open', 'close']), key}),
  payloadObject({kind: v.picklist(['refresh', 'folder'])}),
  payloadObject({kind: v.literal('action'), key, action: panelAction}),
]);

export type PluginEntry = v.InferOutput<typeof entry>;
export type PluginState = v.InferOutput<typeof state>;
export type PluginCommand = v.InferOutput<typeof command>;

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
