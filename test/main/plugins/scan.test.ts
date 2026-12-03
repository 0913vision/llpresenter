import {mkdir, realpath, symlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {scanPlugins} from '@main/plugins/scan';

const manifest = {
  id: 'clock',
  name: 'Clock',
  api: 2,
  version: '1',
  main: 'index.cjs',
};

it('creates an empty plugin directory and scans valid and invalid folders in order', async () => {
  const folder = await makeTempDir();
  const root = join(folder, 'plugins');
  expect(await scanPlugins(root)).toEqual([]);
  for (const name of ['b', 'a', 'missing', 'unsupported']) {
    const plugin = join(root, name);
    await mkdir(plugin);
    if (name === 'missing') continue;
    await writeFile(
      join(plugin, 'manifest.json'),
      JSON.stringify(name === 'unsupported' ? {...manifest, api: 1} : manifest),
    );
    await writeFile(join(plugin, 'index.cjs'), '');
  }
  const list = await scanPlugins(root);
  expect(list.map(entry => entry.name)).toEqual([
    'a',
    'b',
    'missing',
    'unsupported',
  ]);
  expect(list[0]?.main).toBe(await realpath(join(root, 'a', 'index.cjs')));
  expect(list[0]?.reason).toBeUndefined();
  expect(list[1]?.reason).toBe(
    '플러그인을 불러오지 못했습니다. 같은 ID의 플러그인이 이미 있습니다.',
  );
  expect(list[2]?.reason).toBe('플러그인 정보를 읽을 수 없습니다.');
  expect(list[3]?.reason).toBe(
    '플러그인을 불러오지 못했습니다. 이 앱에서 지원하지 않는 플러그인 API 버전입니다.',
  );
});

it('refuses to load an entry that resolves outside its plugin folder', async () => {
  const folder = await makeTempDir();
  const root = join(folder, 'plugins');
  const plugin = join(root, 'clock');
  const outside = join(folder, 'outside');
  await mkdir(plugin, {recursive: true});
  await mkdir(outside);
  await writeFile(join(outside, 'index.cjs'), '');
  await symlink(outside, join(plugin, 'linked'), 'junction');
  await writeFile(
    join(plugin, 'manifest.json'),
    JSON.stringify({...manifest, main: 'linked/index.cjs'}),
  );
  expect(await scanPlugins(root)).toMatchObject([
    {name: 'clock', reason: '플러그인 실행 파일을 읽을 수 없습니다.'},
  ]);
});

it('reports the reserved host ID as an invalid manifest', async () => {
  const root = await makeTempDir();
  const plugin = join(root, 'reserved');
  await mkdir(plugin);
  await writeFile(join(plugin, 'index.cjs'), '');
  await writeFile(
    join(plugin, 'manifest.json'),
    JSON.stringify({...manifest, id: 'host'}),
  );
  expect(await scanPlugins(root)).toEqual([
    {name: 'reserved', reason: '플러그인 정보를 읽을 수 없습니다.'},
  ]);
});
