import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';

export const PLUGIN_API = 1;
export const MAX_PLUGINS = 200;
export const MAX_MANIFEST_BYTES = 16 * 1024;

export const pluginId = v.pipe(v.string(), v.regex(/^[a-z0-9-]{1,40}$/));
export const pluginName = v.pipe(v.string(), v.minLength(1), v.maxLength(40));
export const pluginVersion = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(20),
);
export const pluginDescription = v.pipe(v.string(), v.maxLength(200));
const mainPath = v.pipe(
  v.string(),
  v.maxLength(260),
  v.regex(
    /^(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*[\\/])*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:js|cjs|mjs)$/,
  ),
);

const manifest = payloadObject({
  id: pluginId,
  name: pluginName,
  version: pluginVersion,
  api: v.literal(PLUGIN_API),
  main: mainPath,
  description: v.exactOptional(pluginDescription),
});

export type PluginManifest = v.InferOutput<typeof manifest>;

export function parsePluginManifest(value: unknown) {
  return parsePayload(manifest, value);
}
