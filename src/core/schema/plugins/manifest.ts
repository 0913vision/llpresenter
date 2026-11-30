import * as v from 'valibot';
import {parsePayload, payloadObject} from '../common/payload';
import {PLUGIN_UI_API} from './uiMessage';

export const MAX_PLUGINS = 200;
export const MAX_MANIFEST_BYTES = 16 * 1024;
export const PLUGIN_HOST_ID = 'host';

export const pluginId = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9-]{1,40}$/),
  v.check(id => id !== PLUGIN_HOST_ID, 'Reserved plugin ID'),
);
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

const manifestFields = {
  id: pluginId,
  name: pluginName,
  version: pluginVersion,
  main: mainPath,
  description: v.exactOptional(pluginDescription),
};
const uiPage = v.pipe(
  v.string(),
  v.maxLength(260),
  v.regex(
    /^(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.html$/,
  ),
);

export const pluginUi = payloadObject({
  page: uiPage,
  width: v.pipe(v.number(), v.safeInteger(), v.minValue(320), v.maxValue(1200)),
  height: v.pipe(v.number(), v.safeInteger(), v.minValue(200), v.maxValue(900)),
});

const manifest = payloadObject({
  ...manifestFields,
  api: v.literal(PLUGIN_UI_API),
  ui: v.exactOptional(pluginUi),
});

export type PluginManifest = v.InferOutput<typeof manifest>;

export function parsePluginManifest(value: unknown) {
  return parsePayload(manifest, value);
}
