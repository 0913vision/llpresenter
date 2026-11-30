import {mkdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parsePluginPreference} from '@core/schema/plugins/storage';
import {writeFileAtomically} from '../base/files/atomicWrite';
import {pluginSecrets} from './secrets';

/** One plugin's data folder and the app-managed preferences and secrets. */
export interface PluginData {
  readonly folder: string;
  readonly secrets: ReturnType<typeof pluginSecrets>;
  prepare(): Promise<unknown>;
  enabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
}

export function pluginData(root: string, id: string): PluginData {
  const folder = join(root, id);
  const preferences = join(folder, 'state.json');
  return {
    folder,
    secrets: pluginSecrets(folder),
    prepare: () => mkdir(folder, {recursive: true}),
    async enabled() {
      const raw = await readJson(preferences);
      if (raw === null) return false;
      const state = parsePluginPreference(raw);
      if (!state.ok) throw new Error('Invalid plugin state file');
      return state.value.enabled;
    },
    async setEnabled(enabled) {
      const result = await writeFileAtomically(
        preferences,
        JSON.stringify({
          format: 'llp-plugin-state',
          schemaVersion: 1,
          enabled,
        }),
      );
      if (!result.ok) throw new Error(result.error.message);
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
