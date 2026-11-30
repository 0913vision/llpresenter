import {expect, it} from 'vitest';
import {parsePayload} from '@core/schema/common/payload';
import {
  pluginSecretName,
  pluginSecretValue,
} from '@core/schema/plugins/secrets';

it('accepts visible ASCII secret names up to 40 characters', () => {
  expect(parsePayload(pluginSecretName, 'a'.repeat(40)).ok).toBe(true);
  for (const value of ['', 'a'.repeat(41), '암호', 'a\nb']) {
    expect(parsePayload(pluginSecretName, value).ok).toBe(false);
  }
});

it('counts secret value bytes in UTF-8', () => {
  const value = '🔒'.repeat(1024);
  expect(parsePayload(pluginSecretValue, value).ok).toBe(true);
  expect(parsePayload(pluginSecretValue, `${value}a`).ok).toBe(false);
});

it.each([
  ['é', 2],
  ['한', 3],
  ['\ud800', 3],
])(
  'applies the UTF-8 limit at a multibyte character boundary',
  (character, bytes) => {
    const value = 'a'.repeat(4096 - bytes).concat(character);
    expect(parsePayload(pluginSecretValue, value).ok).toBe(true);
    expect(parsePayload(pluginSecretValue, value.concat('a')).ok).toBe(false);
  },
);
