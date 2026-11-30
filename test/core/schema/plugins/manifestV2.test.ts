import {expect, it} from 'vitest';
import {parsePluginManifest} from '@core/schema/plugins/manifest';

const manifest = {
  id: 'clock',
  name: 'Clock',
  version: '1',
  api: 2,
  main: 'index.js',
};

it('accepts an API 2 manifest with or without a local page', () => {
  expect(parsePluginManifest(manifest).ok).toBe(true);
  const ui = {page: 'ui/index.html', width: 320, height: 900};
  expect(parsePluginManifest({...manifest, ui})).toEqual({
    ok: true,
    value: {...manifest, ui},
  });
});

it('rejects API 1, paths outside the plugin, and invalid dimensions', () => {
  expect(parsePluginManifest({...manifest, api: 1}).ok).toBe(false);
  const ui = {page: 'index.html', width: 1200, height: 200};
  for (const patch of [
    {page: '../index.html'},
    {page: '/index.html'},
    {page: 'C:/index.html'},
    {page: 'ui/%2e%2e/index.html'},
    {width: 319},
    {width: 1201},
    {height: 199},
    {height: 901},
    {height: 210.5},
  ]) {
    expect(parsePluginManifest({...manifest, ui: {...ui, ...patch}}).ok).toBe(
      false,
    );
  }
});
