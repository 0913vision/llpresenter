import {join} from 'node:path';
import {InTurnByKey} from '@core/common/inTurn';
import {
  isPluginSecretsDocument,
  type PluginSecretsDocument,
} from '@core/schema/plugins/secrets';
import {encryptedJson} from '../base/files/encryptedJson';

const writes = new InTurnByKey<string>();

/** Opens the encrypted store for validated API 2 requests. */
export function pluginSecrets(folder: string) {
  const path = join(folder, 'secrets.dat');
  const file = encryptedJson(
    path,
    isPluginSecretsDocument,
    '플러그인의 암호화된 값을 읽을 수 없습니다.',
  );
  return {
    get: (name: string) =>
      writes.run(path, async () => {
        const stored = await file.read();
        return stored && Object.hasOwn(stored.values, name)
          ? stored.values[name]
          : undefined;
      }),
    set: (name: string, value: string) =>
      writes.run(path, async () => {
        const stored = await file.read();
        return save({...stored?.values, [name]: value});
      }),
    delete: (name: string) =>
      writes.run(path, async () => {
        const stored = await file.read();
        if (!stored || !Object.hasOwn(stored.values, name)) return;
        const values = Object.fromEntries(
          Object.entries(stored.values).filter(([key]) => key !== name),
        );
        await save(values);
      }),
  };

  async function save(values: PluginSecretsDocument['values']): Promise<void> {
    const document = {format: 'llp-plugin-secrets', schemaVersion: 1, values};
    if (!isPluginSecretsDocument(document)) {
      throw new Error('Invalid plugin secret or secret limit reached');
    }
    await file.write(document);
  }
}
