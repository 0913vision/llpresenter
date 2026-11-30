import * as v from 'valibot';
import {parsePayload, payloadObject, plainObject} from '../common/payload';
import {utf8ByteLength} from './utf8';

export const MAX_PLUGIN_SECRETS = 100;
const MAX_SECRET_BYTES = 4 * 1024;

export const pluginSecretName = v.pipe(v.string(), v.regex(/^[!-~]{1,40}$/));
export const pluginSecretValue = v.pipe(
  v.string(),
  v.maxLength(MAX_SECRET_BYTES),
  v.check(value => utf8ByteLength(value) <= MAX_SECRET_BYTES),
);

const secretsDocument = payloadObject({
  format: v.literal('llp-plugin-secrets'),
  schemaVersion: v.literal(1),
  values: v.pipe(
    plainObject,
    v.check(values => Object.keys(values).length <= MAX_PLUGIN_SECRETS),
    v.transform(values => Object.entries(values)),
    v.array(v.tuple([pluginSecretName, pluginSecretValue])),
    v.transform(entries => Object.fromEntries(entries)),
  ),
});

export type PluginSecretsDocument = v.InferOutput<typeof secretsDocument>;

export function isPluginSecretsDocument(
  value: unknown,
): value is PluginSecretsDocument {
  return parsePayload(secretsDocument, value).ok;
}
