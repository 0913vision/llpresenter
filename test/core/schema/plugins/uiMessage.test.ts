import {expect, it} from 'vitest';
import {
  MAX_UI_MESSAGE_BYTES,
  parsePluginUiMessage,
} from '@core/schema/plugins/uiMessage';

it('accepts JSON data in an API 2 envelope', () => {
  const message = {llp: 2, data: {clock: ['12:00', true, null, 7]}};
  expect(parsePluginUiMessage(message)).toEqual(message);
});

it('rejects incomplete envelopes, other versions, and non-JSON data', () => {
  const circular: unknown[] = [];
  circular.push(circular);
  for (const message of [
    {llp: 2},
    {llp: 1, data: null},
    {llp: 2, data: null, extra: 1},
    {llp: 2, data: new Date()},
    {llp: 2, data: circular},
    {llp: 2, data: Infinity},
    {llp: 2, data: [undefined]},
  ]) {
    expect(parsePluginUiMessage(message)).toBeNull();
  }
});

it('enforces the 64 KiB boundary including UTF-8, escaping, and wrapper bytes', () => {
  const text = '한'.repeat(1000) + '\n'.repeat(1000);
  const overhead = Buffer.byteLength(JSON.stringify({llp: 2, data: text}));
  const data = text + 'a'.repeat(MAX_UI_MESSAGE_BYTES - overhead);
  expect(parsePluginUiMessage({llp: 2, data})).not.toBeNull();
  expect(parsePluginUiMessage({llp: 2, data: `${data}a`})).toBeNull();
});
