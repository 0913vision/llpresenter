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
  send({
    kind: 'start',
    api: 1,
    appVersion: '1',
    main,
    dataFolder: folder,
    kept: {title: 'Saved'},
  });
  return {messages, send};
}

it.each([
  ['index.cjs', 'module.exports = {activate, deactivate};'],
  ['index.mjs', 'export {activate, deactivate};'],
])(
  'runs %s and replies to actions and lifecycle messages',
  async (file, exports) => {
    const {messages, send} = await host(
      file,
      `
    function activate(host) {
      host.panel.set([{id: 'title', kind: 'text', label: 'Title', value: host.kept.title}]);
      host.on('open', () => host.log.info('open'));
      host.on('close', () => host.log.info('close'));
      host.on('action', action => {
        if (action.id === 'hang') return new Promise(() => {});
        if (action.id === 'error') throw new Error('Action refused');
        return {ok: true};
      });
    }
    async function deactivate() {}
    ${exports}
  `,
    );
    await vi.waitFor(() =>
      expect(messages.some(message => message.kind === 'ready')).toBe(true),
    );
    expect(messages[0]).toMatchObject({
      kind: 'set',
      rows: [{id: 'title', value: 'Saved'}],
    });
    send({kind: 'open'});
    send({kind: 'action', ticket: 1, action: {id: 'hang'}});
    send({kind: 'action', ticket: 2, action: {id: 'error'}});
    send({kind: 'action', ticket: 3, action: {id: 'ok'}});
    send({kind: 'close'});
    await vi.waitFor(() =>
      expect(messages).toContainEqual({kind: 'answer', ticket: 3, result: {}}),
    );
    expect(messages).toContainEqual({
      kind: 'answer',
      ticket: 2,
      result: {error: 'Action refused'},
    });
    expect(
      messages.some(
        message => message.kind === 'answer' && message.ticket === 1,
      ),
    ).toBe(false);
    expect(
      messages
        .filter(message => message.kind === 'log')
        .map(message => message.text),
    ).toEqual(['open', 'close']);
    send({kind: 'stop'});
    await vi.waitFor(() => expect(messages.at(-1)).toEqual({kind: 'stopped'}));
  },
);

it('reports activation failure without forwarding thrown data', async () => {
  const {messages} = await host(
    'failure.mjs',
    "export function activate() {throw new Error('private');}",
  );
  await vi.waitFor(() => expect(messages).toEqual([{kind: 'failed'}]));
});
