import {describe, expect, it} from 'vitest';
import {parsePluginManifest} from '@core/schema/plugins/manifest';
import {
  parseHostMessage,
  parsePluginMessage,
} from '@core/schema/plugins/messages';
import {
  parseKeptValues,
  parsePanelPatch,
  parsePanelRows,
} from '@core/schema/plugins/panel';
import {parsePluginCommand, parsePluginState} from '@core/schema/plugins/state';

const manifest = {
  api: 1,
  id: 'clock-1',
  name: 'Clock',
  version: 'next',
  main: 'lib/main.cjs',
  description: 'A clock',
};
const value = {id: 'clock', label: 'Time', kind: 'value', text: '12:00'};

describe('plugin manifest', () => {
  it('accepts supported relative entry paths', () => {
    expect(parsePluginManifest(manifest)).toEqual({ok: true, value: manifest});
    expect(parsePluginManifest({...manifest, main: 'lib\\main.mjs'}).ok).toBe(
      true,
    );
  });

  it.each([
    {api: 2},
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
  ])('refuses an invalid field (%j)', changes => {
    expect(parsePluginManifest({...manifest, ...changes}).ok).toBe(false);
  });
});

describe('panel messages', () => {
  it('accepts all row kinds, and removes a supplied password value', () => {
    const rows = [
      {id: 'heading', label: 'Tools', kind: 'heading'},
      value,
      {id: 'text', label: 'Title', kind: 'text', value: 'New', keep: true},
      {id: 'secret', label: 'Password', kind: 'secret', value: 'private'},
      {
        id: 'number',
        label: 'Volume',
        kind: 'number',
        value: 3,
        min: 0,
        max: 9,
        step: 1,
      },
      {id: 'toggle', label: 'Mute', kind: 'toggle', value: false},
      {
        id: 'choice',
        label: 'Mode',
        kind: 'choice',
        value: 'a',
        options: [{value: 'a', label: 'A'}],
      },
      {id: 'button', label: 'Run', kind: 'button', confirm: 'Run now?'},
    ];
    const parsed = parsePanelRows(rows);
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value[3]).not.toHaveProperty('value');
  });

  it.each([
    [Array.from({length: 101}, (_, index) => ({...value, id: String(index)}))],
    [[{...value, text: 'x'.repeat(501)}]],
    [[{...value, label: 'x'.repeat(41)}]],
    [[{...value, note: 'x'.repeat(201)}]],
    [[{...value, id: 'x'.repeat(41)}]],
    [[{...value, kind: 'image'}]],
    [[value, value]],
    [[{id: 'n', label: 'N', kind: 'number', value: 1, max: 0}]],
    [[{id: 'n', label: 'N', kind: 'number', value: 1, step: 0}]],
    [
      [
        {
          id: 'c',
          label: 'C',
          kind: 'choice',
          value: 'bad',
          options: [{value: 'ok', label: 'OK'}],
        },
      ],
    ],
  ])('refuses malformed rows', rows => {
    expect(parsePanelRows(rows).ok).toBe(false);
  });

  it('checks patches, kept values and both directions of IPC', () => {
    expect(parsePanelPatch({disabled: null, label: 'Live'}).ok).toBe(true);
    expect(parsePanelPatch({kind: 'number'}).ok).toBe(false);
    expect(parseKeptValues({constructor: true, time: 5, label: 'A'}).ok).toBe(
      true,
    );
    expect(parseKeptValues({time: {value: 5}}).ok).toBe(false);
    expect(
      parseHostMessage({kind: 'action', ticket: 1, action: {id: 'run'}}).ok,
    ).toBe(true);
    expect(
      parseHostMessage({kind: 'action', ticket: 0, action: {id: 'run'}}).ok,
    ).toBe(false);
    expect(
      parsePluginMessage({kind: 'log', level: 'info', text: 'Ready'}).ok,
    ).toBe(true);
    expect(
      parsePluginMessage({kind: 'log', level: 'debug', text: 'Ready'}).ok,
    ).toBe(false);
    expect(parsePluginCommand({kind: 'enable', key: 1, enabled: true}).ok).toBe(
      true,
    );
    expect(
      parsePluginCommand({kind: 'enable', key: 1, enabled: 'yes'}).ok,
    ).toBe(false);
    expect(parsePluginState({entries: [], panel: null}).ok).toBe(true);
    expect(parsePluginState({entries: [], panel: {key: 0, rows: []}}).ok).toBe(
      false,
    );
  });
});
