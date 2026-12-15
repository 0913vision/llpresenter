import {once} from 'node:events';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import * as v from 'valibot';
import {expect, it, vi} from 'vitest';
import {StudioCdp} from '@main/youtube/studioCdp';
import {
  applyStudioSettings,
  readStudioSettings,
} from '@main/youtube/studioChat';
import {studioPage} from '@main/youtube/studioPage';

const LOOPBACK = '127.0.0.1';

async function choosePort(): Promise<number> {
  const server = createServer();
  server.listen(0, LOOPBACK);
  await once(server, 'listening');
  const address = server.address();
  const closed = once(server, 'close');
  server.close();
  await closed;
  if (address === null || typeof address === 'string') {
    throw new Error('Expected a loopback port');
  }
  return address.port;
}

it('retries DevTools discovery while the local server starts listening', async () => {
  const requested = vi.fn();
  const port = await choosePort();
  await using server = createServer((request, response) => {
    requested(request.url);
    response.writeHead(404).end();
  });
  const checked = expect(
    StudioCdp.connect(port, AbortSignal.timeout(2000)),
  ).rejects.toThrow('Could not open a Studio DevTools target');
  await delay(60);
  server.listen(port, LOOPBACK);
  await checked;
  expect(requested).toHaveBeenCalledExactlyOnceWith('/json/version');
});

it('keeps the refusal code when DevTools is unreachable through the startup deadline', async () => {
  const port = await choosePort();
  await expect(
    StudioCdp.connect(port, AbortSignal.timeout(150)),
  ).rejects.toThrow('Studio DevTools did not respond (ECONNREFUSED)');
});

const COMMAND = v.object({
  id: v.number(),
  method: v.string(),
  params: v.looseObject({expression: v.optional(v.string())}),
  sessionId: v.optional(v.string()),
});

function mockDevTools(
  result: (command: v.InferOutput<typeof COMMAND>) => unknown,
) {
  const command = vi.fn(result);
  class MockSocket extends EventTarget {
    static readonly OPEN = 1;
    readonly readyState = MockSocket.OPEN;

    constructor() {
      super();
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }

    send(message: string): void {
      const request = v.parse(COMMAND, JSON.parse(message));
      this.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({id: request.id, result: command(request)}),
        }),
      );
    }

    close(): void {
      this.dispatchEvent(new Event('close'));
    }
  }
  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        webSocketDebuggerUrl: 'ws://127.0.0.1:1234/devtools/browser/1234',
      }),
    ),
  );
  return command;
}

it.each(['change both', 'change dialog', 'keep both', 'take over'] as const)(
  'limits DevTools networking to each save when asked to %s',
  async operation => {
    let document = 1;
    let replayReads = 0;
    let chatSaved = false;
    const changesReplay = operation === 'change both';
    const changesDialog = changesReplay || operation === 'change dialog';
    const command = mockDevTools(({method, params}) => {
      if (method === 'Target.createTarget') return {targetId: 'target'};
      if (method === 'Target.attachToTarget') return {sessionId: 'studio'};
      if (method === 'Page.reload') {
        document += 1;
        replayReads = 0;
      }
      if (method === 'Runtime.evaluate') {
        const expression = params.expression ?? '';
        let state = 'done';
        if (expression.includes('"action":"readReplay"')) {
          expect(expression).toMatch(
            /,\{"wait":1500,"shadowCheck":250,"batch":25\}\)$/u,
          );
          replayReads += 1;
          if (replayReads === 2 && document === 2) {
            return {result: {value: {state: 'off', document: 1}}};
          }
          state = replayReads < 3 ? 'waiting' : document === 1 ? 'off' : 'on';
        } else if (expression.includes('"action":"read"')) {
          state = changesDialog && !chatSaved ? 'on' : 'off';
        } else if (expression.includes('"action":"readComments"')) {
          state = 'off';
        }
        if (expression.includes('"action":"save"')) chatSaved = true;
        const clickedAt = expression.includes('"action":"enableReplay"')
          ? performance.timeOrigin + performance.now() - 8000
          : undefined;
        return {result: {value: {state, document, clickedAt}}};
      }
      return {};
    });
    try {
      const {signal} = new AbortController();
      using cdp = await StudioCdp.connect(1234, signal);
      const page = studioPage(
        cdp,
        'https://studio.youtube.com/video/video/livestreaming',
      );
      const result =
        operation === 'take over'
          ? await readStudioSettings(page, signal, {})
          : await applyStudioSettings(page, signal, {
              comments: false,
              unlistReplay: changesReplay,
            });
      expect(result).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: {status: changesReplay ? 'on' : 'off'},
      });
      const requests = command.mock.calls.map(([request]) => request);
      const methods = requests.map(({method}) => method);
      expect(methods).toContain('Page.navigate');
      expect(replayReads).toBe(3);
      const network = requests.filter(({method}) =>
        method.startsWith('Network.'),
      );
      const watch: unknown[] = [
        expect.objectContaining({
          method: 'Network.enable',
          sessionId: 'studio',
          params: {maxPostDataSize: 0},
        }),
        expect.objectContaining({
          method: 'Network.disable',
          sessionId: 'studio',
        }),
      ];
      expect(network).toEqual([
        ...(changesDialog ? watch : []),
        ...(changesReplay ? watch : []),
      ]);
      if (changesDialog) {
        const saveClick = requests.findIndex(({params}) =>
          params.expression?.includes('"action":"save"'),
        );
        expect(methods[saveClick - 1]).toBe('Network.enable');
        expect(requests[saveClick + 1]?.params.expression).toContain(
          '"action":"saved"',
        );
        expect(methods[saveClick + 2]).toBe('Network.disable');
        expect(requests[saveClick + 3]?.params.expression).toContain(
          '"action":"open"',
        );
      }
      if (!changesReplay) {
        expect(methods).not.toContain('Page.reload');
        return;
      }
      const replayClick = requests.findIndex(({params}) =>
        params.expression?.includes('"action":"enableReplay"'),
      );
      const enableNetwork = methods.lastIndexOf('Network.enable');
      expect(enableNetwork).toBe(replayClick - 1);
      expect(requests[enableNetwork - 1]?.params.expression).toContain(
        '"action":"closeDialog"',
      );
      const reload = methods.indexOf('Page.reload');
      expect(methods[reload - 1]).toBe('Network.disable');
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it('captures the page viewport as a quality-70 JPEG', async () => {
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const command = mockDevTools(({method}) => {
    if (method === 'Target.createTarget') return {targetId: 'target'};
    if (method === 'Target.attachToTarget') return {sessionId: 'studio'};
    return {data: image.toString('base64')};
  });
  try {
    const {signal} = new AbortController();
    using cdp = await StudioCdp.connect(1234, signal);
    expect(await cdp.captureScreenshot(signal)).toEqual(image);
    expect(command).toHaveBeenLastCalledWith({
      id: 3,
      method: 'Page.captureScreenshot',
      params: {format: 'jpeg', quality: 70, captureBeyondViewport: false},
      sessionId: 'studio',
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
