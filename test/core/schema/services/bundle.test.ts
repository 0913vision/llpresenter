import {expect, it} from 'vitest';
import {
  bundlePath,
  parseBundleManifest,
  parseBundleOperation,
  parseBundleReply,
} from '@core/schema/services/bundle';

it('bounds missing references and rejects duplicate or present songs', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const manifest = {
    format: 'llbundle',
    schemaVersion: 1,
    appVersion: '1',
    service: id,
    songs: [],
  };
  expect(parseBundleManifest(manifest).ok).toBe(true);
  const missing = {songs: [id], media: [id]};
  expect(parseBundleManifest({...manifest, missing}).ok).toBe(true);
  expect(parseBundleManifest({...manifest, songs: [id], missing}).ok).toBe(
    false,
  );
  for (const media of [
    [id, id],
    ['bad'],
    Array.from(
      {length: 4097},
      (_, i) => id.slice(0, -5) + String(i).padStart(5, '0'),
    ),
  ]) {
    expect(
      parseBundleManifest({...manifest, missing: {...missing, media}}).ok,
    ).toBe(false);
  }
  for (const missingMedia of [1, -1, 4097]) {
    expect(
      parseBundleReply({kind: 'exported', name: 'a', missingMedia}).ok,
    ).toBe(missingMedia === 1);
  }
});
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
