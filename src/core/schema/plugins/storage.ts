import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

const preferenceFile = payloadObject({
  format: v.literal('llp-plugin-state'),
  schemaVersion: v.literal(1),
  enabled: v.boolean(),
});

export function parsePluginPreference(value: unknown) {
  return parsePayload(preferenceFile, value);
}
