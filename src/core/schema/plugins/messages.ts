import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {PLUGIN_API} from './manifest';
import {
  keptValues,
  panelAction,
  panelPatch,
  panelRows,
  panelText,
  rowId,
} from './panel';

const path = v.pipe(v.string(), v.minLength(1), v.maxLength(32767));
const ticket = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export const actionReply = payloadObject({
  error: v.exactOptional(panelText),
});

const hostMessage = v.union([
  payloadObject({
    kind: v.literal('start'),
    api: v.literal(PLUGIN_API),
    main: path,
    dataFolder: path,
    appVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    kept: keptValues,
  }),
  payloadObject({kind: v.picklist(['open', 'close', 'stop'])}),
  payloadObject({kind: v.literal('action'), ticket, action: panelAction}),
]);

const pluginMessage = v.union([
  payloadObject({kind: v.picklist(['ready', 'failed', 'stopped'])}),
  payloadObject({kind: v.literal('set'), rows: panelRows}),
  payloadObject({kind: v.literal('update'), id: rowId, patch: panelPatch}),
  payloadObject({kind: v.literal('answer'), ticket, result: actionReply}),
  payloadObject({
    kind: v.literal('log'),
    level: v.picklist(['info', 'warn', 'error']),
    text: panelText,
  }),
  payloadObject({kind: v.literal('invalid')}),
]);

export type HostMessage = v.InferOutput<typeof hostMessage>;
export type PluginMessage = v.InferOutput<typeof pluginMessage>;
export type PluginEvent = Extract<
  PluginMessage,
  {kind: 'log' | 'set' | 'update'}
>;
export type ActionReply = v.InferOutput<typeof actionReply>;

export function parseHostMessage(value: unknown) {
  return parsePayload(hostMessage, value);
}
export function parsePluginMessage(value: unknown) {
  return parsePayload(pluginMessage, value);
}
