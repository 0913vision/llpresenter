import {expect, it} from 'vitest';
import {MAX_PLUGINS, parsePluginManifest} from '@core/schema/plugins/manifest';
import {
  parseHostMessage,
  parsePluginMessage,
} from '@core/schema/plugins/messages';
import {
  parsePluginCommand,
  parsePluginState,
  parsePluginUiDelivery,
} from '@core/schema/plugins/state';

const manifest = {
  api: 2,
  id: 'clock-1',
  name: 'Clock',
  version: 'next',
  main: 'lib/main.cjs',
  description: 'A clock',
};

it('accepts supported relative entry paths', () => {
  expect(parsePluginManifest(manifest)).toEqual({ok: true, value: manifest});
  expect(parsePluginManifest({...manifest, main: 'lib\\main.mjs'}).ok).toBe(
    true,
  );
});

it.each([
  {api: 1},
  {id: 'host'},
  {id: 'BAD'},
  {id: ''},
  {id: 'a'.repeat(41)},
  {name: ''},
  {name: 'x'.repeat(41)},
  {version: ''},
  {version: 'x'.repeat(21)},
  {description: 'x'.repeat(201)},
  {main: '../main.js'},
  {main: 'lib/../main.js'},
  {main: 'C:/main.js'},
  {main: '/main.js'},
  {main: 'main.json'},
])('refuses an invalid manifest field (%j)', changes => {
  expect(parsePluginManifest({...manifest, ...changes}).ok).toBe(false);
});

it('checks state, command, and delivery sessions at the renderer boundary', () => {
  const message = {llp: 2, data: 'valid'};
  expect(parsePluginState({entries: [], panel: null}).ok).toBe(true);
  expect(parsePluginState({entries: [], panel: {key: 1, session: 0}}).ok).toBe(
    false,
  );
  expect(parsePluginCommand({kind: 'ui', session: 1, message}).ok).toBe(true);
  expect(
    parsePluginCommand({kind: 'ui', session: 1, message: {llp: 2}}).ok,
  ).toBe(false);
  expect(parsePluginUiDelivery({session: 1, message}).ok).toBe(true);
  expect(parsePluginUiDelivery({session: '1', message}).ok).toBe(false);
});

it('checks every open plugin window session and caps the window list', () => {
  const panel = {key: 1, session: 2};
  const state = {entries: [], panel};
  const panels = [panel, {key: 2, session: 3}];
  expect(parsePluginState({...state, panels})).toEqual({
    ok: true,
    value: {...state, panels},
  });
  expect(
    parsePluginState({...state, panels: [panel, {key: 2, session: 0}]}).ok,
  ).toBe(false);
  const oversized = Array.from({length: MAX_PLUGINS + 1}, (_, index) => ({
    key: index + 1,
    session: index + 1,
  }));
  expect(parsePluginState({...state, panels: oversized}).ok).toBe(false);
});

it('checks secret operations and replies at the utility process boundary', () => {
  const request = {
    kind: 'secret',
    ticket: 1,
    request: {operation: 'set', name: 'key', value: 'saved'},
  };
  expect(parsePluginMessage(request).ok).toBe(true);
  expect(
    parsePluginMessage({...request, request: {...request.request, value: 1}})
      .ok,
  ).toBe(false);
  expect(
    parseHostMessage({kind: 'secret', ticket: 1, ok: true, value: 'saved'}).ok,
  ).toBe(true);
  expect(parseHostMessage({kind: 'secret', ticket: 0, ok: true}).ok).toBe(
    false,
  );
});
it('accepts a bounded plugin folder name and rejects oversized names', () => {
  const entry = {
    key: 1,
    name: 'Clock',
    enabled: false,
    available: true,
    status: 'off',
  };
  const state = {entries: [{...entry, folderName: 'clock-tools'}], panel: null};
  expect(parsePluginState(state).ok).toBe(true);
  expect(
    parsePluginState({
      entries: [{...entry, folderName: 'x'.repeat(501)}],
      panel: null,
    }).ok,
  ).toBe(false);
});
