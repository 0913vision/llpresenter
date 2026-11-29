import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {keptValues, MAX_PANEL_ROWS, type KeptValues} from './panel';

const version = {schemaVersion: v.literal(1)};
const keptFile = payloadObject({
  ...version,
  format: v.literal('llp-plugin-values'),
  values: v.pipe(
    keptValues,
    v.check(values => Object.keys(values).length <= MAX_PANEL_ROWS),
  ),
});
const preferenceFile = payloadObject({
  ...version,
  format: v.literal('llp-plugin-state'),
  enabled: v.boolean(),
});
const secretsFile = v.pipe(
  keptFile,
  v.check(value =>
    Object.values(value.values).every(secret => typeof secret === 'string'),
  ),
);
type SecretsFile = v.InferOutput<typeof secretsFile>;

export function parsePluginPreference(value: unknown) {
  return parsePayload(preferenceFile, value);
}

export function parseKeptFile(value: unknown) {
  return parsePayload(keptFile, value);
}

export function isPluginSecrets(value: unknown): value is SecretsFile {
  return parsePayload(secretsFile, value).ok;
}

export function keptDocument(
  values: KeptValues,
): v.InferOutput<typeof keptFile> {
  const document = {format: 'llp-plugin-values', schemaVersion: 1, values};
  const parsed = parseKeptFile(document);
  if (!parsed.ok) throw new Error('Invalid kept values');
  return parsed.value;
}
