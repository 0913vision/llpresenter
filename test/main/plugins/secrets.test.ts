import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {pluginSecrets} from '@main/plugins/secrets';

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value, 'utf8').reverse(),
    decryptString: (value: Buffer) =>
      Buffer.from(value).reverse().toString('utf8'),
  },
}));

it('writes only encrypted data and serializes concurrent writes', async () => {
  const folder = await makeTempDir();
  const first = pluginSecrets(folder);
  const second = pluginSecrets(folder);
  await Promise.all([
    first.set('token', 'private-value'),
    second.set('other', 'another-private-value'),
  ]);
  const ciphertext = await readFile(join(folder, 'secrets.dat'), 'utf8');
  expect(ciphertext).not.toContain('private-value');
  expect(await second.get('token')).toBe('private-value');
  expect(await first.get('other')).toBe('another-private-value');
  await second.delete('token');
  expect(await first.get('token')).toBeUndefined();
});

it('rejects an invalid write without replacing a saved secret', async () => {
  const folder = await makeTempDir();
  const secrets = pluginSecrets(folder);
  await secrets.set('token', 'saved');
  await expect(secrets.set('token', 'a'.repeat(4097))).rejects.toThrow(
    'Invalid plugin secret or secret limit reached',
  );
  expect(await secrets.get('token')).toBe('saved');
});
