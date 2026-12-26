import {expect, it} from 'vitest';
import {
  bundlePath,
  parseBundleOperation,
  parseBundleReply,
} from '@core/schema/services/bundle';
it('accepts distinct song ids and rejects empty or repeated selections', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  for (const songs of [[], [id, id]]) {
    expect(parseBundleOperation({kind: 'songs', songs}).ok).toBe(false);
  }
  expect(parseBundleOperation({kind: 'songs', songs: [id]}).ok).toBe(true);
});
it('limits counts and paths to portable bundle entries', () => {
  expect(
    parseBundleReply({
      kind: 'imported',
      service: null,
      songs: 1,
      themes: 0,
      media: 0,
    }).ok,
  ).toBe(true);
  expect(
    parseBundleReply({
      kind: 'imported',
      service: null,
      songs: 1,
      themes: 0,
      media: -1,
    }).ok,
  ).toBe(false);
  expect(bundlePath('Media/사진.png')).toBe(true);
  for (const path of [
    'Media/../x',
    '/media.json',
    'Media/C:x',
    'Media/..',
    'Settings/app.json',
    'Media/CON.png',
  ]) {
    expect(bundlePath(path)).toBe(false);
  }
});
