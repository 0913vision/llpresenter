import {expect, it, vi} from 'vitest';
import {RemoteApplication} from '@main/remote/application';
import {emptyLiveState} from '@core/schema/live/live';
import {
  parseSettingsDocument,
  type SettingsName,
  type SettingsDocument,
} from '@core/schema/app/settingsDocuments';
import {defaultPreferences} from '@core/schema/app/preferences';
import type {RemoteRoute} from '@core/schema/remote/routes';

const id = '00000000-0000-4000-8000-000000000001';

function setup() {
  const docs = new Map<SettingsName, SettingsDocument>();
  for (const [name, value] of [
    [
      'macros',
      {
        format: 'llsettings.macros',
        schemaVersion: 1,
        macros: [],
        collections: [],
      },
    ],
    ['props', {format: 'llsettings.props', schemaVersion: 1, props: []}],
    [
      'timers',
      {
        format: 'llsettings.timers',
        schemaVersion: 1,
        timers: [{id, name: 'Timer', kind: 'elapsed', start: 0}],
      },
    ],
    [
      'messages',
      {
        format: 'llsettings.messages',
        schemaVersion: 1,
        templates: [{id, name: 'Message', icon: 'msg', text: 'Notice'}],
      },
    ],
    [
      'screens',
      {
        format: 'llsettings.screens',
        schemaVersion: 1,
        screens: [{id, name: 'Audience', kind: 'audience', method: 'window'}],
      },
    ],
  ] as const) {
    const parsed = parseSettingsDocument({
      name,
      value,
      revision: 1,
      access: 'editable',
    });
    if (!parsed.ok) throw new Error('Invalid settings fixture');
    docs.set(name, parsed.value);
  }
  const dispatchCommitted = vi.fn(async () => true);
  const ask = vi.fn(async () => ({
    requestId: 'r',
    result: 'ran' as const,
    items: [],
  }));
  const api = new RemoteApplication({
    settings: {
      get: name => {
        const doc = docs.get(name);
        if (doc === undefined) throw new Error('missing');
        return doc;
      },
      preferences: () => defaultPreferences,
      subscribe: () => () => undefined,
    },
    store: {
      state: emptyLiveState(),
      subscribe: () => () => undefined,
      timerNow: () => 0,
      dispatchCommitted,
    },
    bridge: {ask},
    app: {name: 'LoveLight', version: '1'},
    audioTitle: () => null,
    log: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      flush: async () => undefined,
    },
  });
  return {api, dispatchCommitted, ask};
}

it('lists data and forwards service and shortcut requests', async () => {
  const {api, ask} = setup();
  for (const kind of [
    'version',
    'commands',
    'service',
    'macros',
    'props',
    'timers',
    'messages',
    'screens',
    'status',
  ] as const) {
    expect((await api.handle({kind})).ok).toBe(true);
  }
  expect((await api.handle({kind: 'command', id: 'show.next'})).ok).toBe(true);
  expect((await api.handle({kind: 'item', id, slide: 2})).ok).toBe(true);
  expect(ask).toHaveBeenCalledWith({kind: 'item', id, slide: 2});
  expect(await api.handle({kind: 'command', id: 'app.quit'})).toMatchObject({
    ok: false,
    code: 'unknown',
  });
});

it('routes live operations and rejects unknown targets', async () => {
  const {api, dispatchCommitted} = setup();
  const routes: readonly RemoteRoute[] = [
    {kind: 'timer', id, op: 'start'},
    {kind: 'timer', id, op: 'pause'},
    {kind: 'timer', id, op: 'reset'},
    {kind: 'message', id, op: 'show'},
    {kind: 'stage', text: 'Notice'},
    {kind: 'stage-clear'},
    {kind: 'audio', op: 'toggle'},
    {kind: 'audio', op: 'next'},
    {kind: 'audio', op: 'previous'},
    {kind: 'clear', layer: 'all'},
    {kind: 'clear', layer: 'slide'},
    {kind: 'clear', layer: 'media'},
    {kind: 'clear', layer: 'prop'},
    {kind: 'clear', layer: 'audio'},
    {kind: 'clear', layer: 'message'},
    {kind: 'screen', id, on: true},
  ];
  for (const route of routes) {
    expect((await api.handle(route)).ok).toBe(true);
  }
  expect(dispatchCommitted).toHaveBeenCalled();
  expect(await api.handle({kind: 'prop', id})).toMatchObject({
    ok: false,
    code: 'unknown',
  });
  expect(await api.handle({kind: 'message', id, op: 'clear'})).toMatchObject({
    ok: false,
    code: 'unavailable',
  });
});
