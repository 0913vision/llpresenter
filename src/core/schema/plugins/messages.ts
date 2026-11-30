import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {pluginSecretName, pluginSecretValue} from './secrets';
import {PLUGIN_UI_API, pluginUiMessage} from './uiMessage';

const path = v.pipe(v.string(), v.minLength(1), v.maxLength(32767));
const ticket = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export const MAX_PLUGIN_TEXT = 500;
export const pluginText = v.pipe(v.string(), v.maxLength(MAX_PLUGIN_TEXT));
export const commandReply = payloadObject({error: v.exactOptional(pluginText)});

const secretOperation = v.variant('operation', [
  v.object({operation: v.picklist(['get', 'delete']), name: pluginSecretName}),
  v.object({
    operation: v.literal('set'),
    name: pluginSecretName,
    value: pluginSecretValue,
  }),
]);
const hostMessage = v.union([
  payloadObject({
    kind: v.literal('start'),
    api: v.literal(PLUGIN_UI_API),
    main: path,
    dataFolder: path,
    appVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  }),
  payloadObject({kind: v.picklist(['open', 'close', 'stop'])}),
  payloadObject({kind: v.literal('ui'), message: pluginUiMessage}),
  payloadObject({
    kind: v.literal('secret'),
    ticket,
    ok: v.boolean(),
    value: v.exactOptional(pluginSecretValue),
  }),
]);

const pluginMessage = v.union([
  payloadObject({kind: v.picklist(['ready', 'failed', 'stopped', 'invalid'])}),
  payloadObject({kind: v.literal('ui'), message: pluginUiMessage}),
  payloadObject({kind: v.literal('secret'), ticket, request: secretOperation}),
  payloadObject({
    kind: v.literal('log'),
    level: v.picklist(['info', 'warn', 'error']),
    text: pluginText,
  }),
]);

export type HostMessage = v.InferOutput<typeof hostMessage>;
export type PluginMessage = v.InferOutput<typeof pluginMessage>;
export type PluginEvent = Extract<
  PluginMessage,
  {kind: 'log' | 'ui' | 'secret'}
>;
export type SecretRequest = v.InferOutput<typeof secretOperation>;
export type CommandReply = v.InferOutput<typeof commandReply>;

export function parseHostMessage(value: unknown) {
  return parsePayload(hostMessage, value);
}

export function parsePluginMessage(value: unknown) {
  return parsePayload(pluginMessage, value);
}
