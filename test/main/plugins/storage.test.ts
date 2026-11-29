import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {pluginData} from '@main/plugins/storage';

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value, 'utf8').reverse(),
    decryptString: (value: Buffer) =>
      Buffer.from(value).reverse().toString('utf8'),
  },
}));

it('keeps choices and field values by plugin ID and separates password storage', async () => {
  const root = await makeTempDir();
  const data = pluginData(root, 'clock');
  expect(await data.enabled()).toBe(false);
  await data.setEnabled(true);
  const initial = await data.read();
  const plain = await data.save(initial, {
    id: 'mode',
    value: 'fast',
    secret: false,
  });
  await data.save(plain, {
    id: 'password',
    value: 'sensitive-value',
    secret: true,
  });
  const reopened = pluginData(root, 'clock');
  expect(await reopened.enabled()).toBe(true);
  expect(await reopened.read()).toEqual({
    plain: {mode: 'fast'},
    secret: {password: 'sensitive-value'},
  });
  expect(
    await readFile(join(data.folder, 'values.json'), 'utf8'),
  ).not.toContain('sensitive-value');
  expect(
    await readFile(join(data.folder, 'secrets.dat'), 'utf8'),
  ).not.toContain('sensitive-value');
  expect(await pluginData(root, 'other').enabled()).toBe(false);
});

it('rejects invalid kept files and non-text secrets', async () => {
  const root = await makeTempDir();
  const data = pluginData(root, 'clock');
  const initial = await data.read();
  await expect(
    data.save(initial, {id: 'password', value: 7, secret: true}),
  ).rejects.toThrow('Invalid secret value');
  await writeFile(join(data.folder, 'values.json'), '{"values":[1]}');
  await expect(data.read()).rejects.toThrow('Invalid plugin values file');
});
