import * as v from 'valibot';
import {parsePayload, plainObject} from '../common/payload';
import {utf8ByteLength} from './utf8';

export const PLUGIN_UI_API = 2;
export const PLUGIN_SCHEME = 'llp-plugin';
export const MAX_UI_MESSAGE_BYTES = 64 * 1024;
const MAX_NESTING = 64;
const ENVELOPE_BYTES = '{"llp":2,"data":}'.length;

/** Builds a URL from a validated plugin id and manifest page. */
export function pluginPageUrl(id: string, page: string): string {
  return `${PLUGIN_SCHEME}://${id}/${page}`;
}

const envelope = v.pipe(
  plainObject,
  v.strictObject({llp: v.literal(PLUGIN_UI_API), data: v.unknown()}),
  v.check(value => Object.hasOwn(value, 'data')),
);

export interface PluginUiMessage {
  readonly llp: typeof PLUGIN_UI_API;
  readonly data: unknown;
}

export const pluginUiMessage = v.custom<PluginUiMessage>(
  value => parsePluginUiMessage(value) !== null,
  'Invalid plugin UI message',
);

/** Checks the envelope and the UTF-8 size of its JSON representation. */
export function parsePluginUiMessage(value: unknown): PluginUiMessage | null {
  const parsed = parsePayload(envelope, value);
  if (!parsed.ok) return null;
  let remaining = MAX_UI_MESSAGE_BYTES - ENVELOPE_BYTES;
  return fits(parsed.value.data, 0) ? parsed.value : null;

  function spend(bytes: number): boolean {
    remaining -= bytes;
    return remaining >= 0;
  }

  function fits(data: unknown, depth: number): boolean {
    if (depth > MAX_NESTING) return false;
    if (typeof data === 'string') {
      return (
        data.length <= remaining && spend(utf8ByteLength(JSON.stringify(data)))
      );
    }
    if (data === null || typeof data === 'boolean') {
      return spend(String(data).length);
    }
    if (typeof data === 'number') {
      return Number.isFinite(data) && spend(String(data).length);
    }
    if (Array.isArray(data)) {
      if (!spend(2 + Math.max(0, data.length - 1))) return false;
      for (const child of data) {
        if (!fits(child, depth + 1)) return false;
      }
      return true;
    }
    const object = parsePayload(plainObject, data);
    if (!object.ok || !spend(2)) return false;
    let first = true;
    for (const key of Object.keys(object.value)) {
      if (
        !spend(first ? 1 : 2) ||
        !fits(key, depth + 1) ||
        !fits(object.value[key], depth + 1)
      ) {
        return false;
      }
      first = false;
    }
    return true;
  }
}
