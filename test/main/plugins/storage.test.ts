import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {pluginData} from '@main/plugins/storage';

vi.mock('electron', () => ({safeStorage: {}}));

it('persists only the app preference per plugin in the preference file', async () => {
  const root = await makeTempDir();
  const data = pluginData(root, 'clock');
  expect(await data.enabled()).toBe(false);
  await data.setEnabled(true);
  expect(await pluginData(root, 'clock').enabled()).toBe(true);
  expect(await pluginData(root, 'other').enabled()).toBe(false);
});

it('rejects an invalid preference file', async () => {
  const root = await makeTempDir();
  const data = pluginData(root, 'clock');
  await data.prepare();
  await writeFile(join(data.folder, 'state.json'), '{"enabled":"yes"}');
  await expect(data.enabled()).rejects.toThrow('Invalid plugin state file');
});
