import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {runPluginHost} from '@main/plugins/host/loader';
import type {PluginMessage} from '@core/schema/plugins/messages';

async function host(file: string, source: string) {
  const folder = await makeTempDir();
  const main = join(folder, file);
  await writeFile(main, source);
  const messages: PluginMessage[] = [];
  let send: (message: unknown) => void = () => undefined;
  runPluginHost({
    postMessage: message => {
      messages.push(message);
    },
    listen: listener => {
      send = listener;
    },
  });
  send({kind: 'start', api: 2, appVersion: '1', main, dataFolder: folder});
  return {messages, send};
}

it.each([
  ['index.cjs', 'module.exports = {activate, deactivate};'],
  ['index.mjs', 'export {activate, deactivate};'],
])('runs %s and relays UI messages only while open', async (file, exports) => {
  const {messages, send} = await host(
    file,
    `
    function activate(host) {
      host.ui.post('closed');
      host.on('open', () => host.ui.post('open'));
      host.on('close', () => host.ui.post('closed'));
      host.on('ui', data => {
        host.ui.post(data);
        host.ui.post(new Uint8Array(1));
      });
    }
    async function deactivate() {}
    ${exports}`,
  );
  await vi.waitFor(() => expect(messages).toEqual([{kind: 'ready'}]));
  send({kind: 'open'});
  send({kind: 'ui', message: {llp: 2, data: 'echo'}});
  send({kind: 'close'});
  send({kind: 'ui', message: {llp: 2, data: 'dropped'}});
  send({kind: 'stop'});
  await vi.waitFor(() =>
    expect(messages).toEqual([
      {kind: 'ready'},
      {kind: 'ui', message: {llp: 2, data: 'open'}},
      {kind: 'ui', message: {llp: 2, data: 'echo'}},
      {kind: 'invalid'},
      {kind: 'stopped'},
    ]),
  );
});

it('supports asynchronous secret access during activation', async () => {
  const {messages, send} = await host(
    'secrets.mjs',
    `
    export async function activate(host) {
      if (await host.secrets.get('token') !== 'saved') throw Error('unexpected value');
      await host.secrets.delete('token');
    }
  `,
  );
  await vi.waitFor(() =>
    expect(messages).toContainEqual({
      kind: 'secret',
      ticket: 1,
      request: {operation: 'get', name: 'token'},
    }),
  );
  send({kind: 'secret', ticket: 1, ok: true, value: 'saved'});
  await vi.waitFor(() =>
    expect(messages).toContainEqual({
      kind: 'secret',
      ticket: 2,
      request: {operation: 'delete', name: 'token'},
    }),
  );
  send({kind: 'secret', ticket: 2, ok: true});
  await vi.waitFor(() => expect(messages.at(-1)).toEqual({kind: 'ready'}));
});

it('reports activation failure without forwarding thrown data', async () => {
  const {messages} = await host(
    'failure.mjs',
    "export function activate() {throw new Error('private');}",
  );
  await vi.waitFor(() => expect(messages).toEqual([{kind: 'failed'}]));
});
