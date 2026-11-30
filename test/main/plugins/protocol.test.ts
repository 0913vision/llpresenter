import {mkdir, realpath, symlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {createPluginHandler} from '@main/plugins/protocol';

it('serves plugin assets and host resources with a restrictive CSP', async () => {
  const root = await realpath(await makeTempDir());
  await writeFile(join(root, 'index.html'), '<h1>Clock</h1>');
  const get = createPluginHandler({
    folderFor: id => (id === 'clock' ? root : undefined),
    theme: ':root {}',
    bridge: 'void 0;',
  });
  const page = await get({url: 'llp-plugin://clock/index.html', method: 'GET'});
  expect(page.status).toBe(200);
  expect(page.headers.get('content-security-policy')).toContain(
    "connect-src 'none'; frame-src 'none'",
  );
  expect(await page.text()).toBe('<h1>Clock</h1>');
  const theme = await get({url: 'llp-plugin://host/theme.css', method: 'GET'});
  expect(await theme.text()).toBe(':root {}');
});

it('refuses an unknown plugin, malformed paths, and links outside the plugin', async () => {
  const parent = await realpath(await makeTempDir());
  const root = join(parent, 'plugin');
  const outside = join(parent, 'outside');
  await mkdir(root);
  await mkdir(outside);
  await writeFile(join(outside, 'index.html'), 'private');
  await symlink(outside, join(root, 'link'), 'junction');
  const get = createPluginHandler({
    folderFor: id => (id === 'clock' ? root : undefined),
    theme: '',
    bridge: '',
  });
  for (const url of [
    'llp-plugin://missing/index.html',
    'llp-plugin://clock/../outside/index.html',
    'llp-plugin://clock/%2e%2e/outside/index.html',
    'llp-plugin://clock/%2Foutside/index.html',
    'llp-plugin://clock/C:/outside/index.html',
    'llp-plugin://clock/link/index.html',
  ]) {
    expect((await get({url, method: 'GET'})).status, url).toBe(404);
  }
});

it('uses only directives Chromium knows, so the page logs no CSP error', async () => {
  const get = createPluginHandler({
    folderFor: () => undefined,
    theme: '',
    bridge: '',
  });
  const page = await get({url: 'llp-plugin://host/theme.css', method: 'GET'});
  const known = new Set([
    'default-src',
    'script-src',
    'style-src',
    'img-src',
    'font-src',
    'connect-src',
    'frame-src',
    'object-src',
    'base-uri',
    'form-action',
    'media-src',
    'worker-src',
    'child-src',
    'manifest-src',
  ]);
  const names = (page.headers.get('content-security-policy') ?? '')
    .split(';')
    .map(part => part.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean);
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter(name => !known.has(name))).toEqual([]);
});
