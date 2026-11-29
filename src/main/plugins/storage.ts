import {mkdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {
  isPluginSecrets,
  keptDocument,
  parseKeptFile,
  parsePluginPreference,
} from '@core/schema/plugins/storage';
import type {KeptValues, PluginValue} from '@core/schema/plugins/panel';
import {writeFileAtomically} from '../base/files/atomicWrite';
import {encryptedJson} from '../base/files/encryptedJson';

/** A plugin's kept field values, plain ones and secret ones apart. */
export interface PluginValues {
  readonly plain: KeptValues;
  readonly secret: KeptValues;
}

interface Field {
  readonly id: string;
  readonly value: PluginValue;
  readonly secret: boolean;
}

/**
 * One plugin's data folder: its on/off choice (state.json) and its kept field
 * values, plain ones in values.json and secret ones encrypted in secrets.dat.
 */
export interface PluginData {
  readonly folder: string;
  enabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  read(): Promise<PluginValues>;
  save(values: PluginValues, field: Field): Promise<PluginValues>;
}

/** Opens plugin-owned data and the two app-owned stores for its field values. */
export function pluginData(root: string, id: string): PluginData {
  const folder = join(root, id);
  const preferences = join(folder, 'state.json');
  const plainFile = join(folder, 'values.json');
  const secretFile = encryptedJson(
    join(folder, 'secrets.dat'),
    isPluginSecrets,
    '플러그인의 암호화된 값을 읽을 수 없습니다.',
  );
  return {
    folder,
    async enabled() {
      const raw = await readJson(preferences);
      if (raw === null) return false;
      const state = parsePluginPreference(raw);
      if (!state.ok) throw new Error('Invalid plugin state file');
      return state.value.enabled;
    },
    setEnabled: enabled =>
      writeJson(preferences, {
        format: 'llp-plugin-state',
        schemaVersion: 1,
        enabled,
      }),
    async read() {
      await mkdir(folder, {recursive: true});
      const raw = await readJson(plainFile);
      const secret = (await secretFile.read())?.values ?? {};
      if (raw === null) return {plain: {}, secret};
      const parsed = parseKeptFile(raw);
      if (!parsed.ok) throw new Error('Invalid plugin values file');
      return {plain: parsed.value.values, secret};
    },
    async save(values, {id, value, secret}) {
      const {[id]: oldPlain, ...plain} = values.plain;
      const {[id]: oldSecret, ...encrypted} = values.secret;
      if (secret) {
        if (typeof value !== 'string') throw new Error('Invalid secret value');
        const next = {...encrypted, [id]: value};
        const document = keptDocument(next);
        if (oldPlain !== undefined) {
          await writeJson(plainFile, keptDocument(plain));
        }
        await secretFile.write(document);
        return {plain, secret: next};
      }
      const next = {...plain, [id]: value};
      const document = keptDocument(next);
      if (oldSecret !== undefined) {
        await secretFile.write(keptDocument(encrypted));
      }
      await writeJson(plainFile, document);
      return {plain: next, secret: encrypted};
    },
  };
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const result = await writeFileAtomically(file, JSON.stringify(value));
  if (!result.ok) throw new Error(result.error.message);
}
