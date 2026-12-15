import {ChildProcess, spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {PassThrough} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import * as v from 'valibot';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {StudioBrowser} from '@main/youtube/studioBrowser';
import {StudioCdp} from '@main/youtube/studioCdp';
import {
  applyStudioSettings,
  readStudioSettings,
} from '@main/youtube/studioChat';
import {studioPage} from '@main/youtube/studioPage';
import {StudioTimeline} from '@main/youtube/studioTimeline';

const mockTaskkill = vi.hoisted(() =>
  vi.fn<
    (
      ...args: [
        program: string,
        args: readonly string[],
        options: {windowsHide: boolean; timeout: number},
        done: (error: Error | null) => void,
      ]
    ) => void
  >(() => {
    throw new Error('Unexpected Studio process cleanup');
  }),
);

vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: vi.fn(),
  execFile: mockTaskkill,
}));

vi.mock('@main/youtube/studioBrowserPath', () => ({
  studioBrowserPath: vi.fn().mockResolvedValue('C:\\fake\\msedge.exe'),
}));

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
    let tabs = 0;
    let replayReads = 0;
    let chatSaved = false;
    const changesReplay = operation === 'change both';
    const changesDialog = changesReplay || operation === 'change dialog';
    const command = mockDevTools(({method, params}) => {
      if (method === 'Target.createTarget') return {targetId: String(++tabs)};
      if (method === 'Target.attachToTarget') {
        return {sessionId: params.targetId};
      }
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
      const url = 'https://studio.youtube.com/video/video/livestreaming';
      const dialogTab = await cdp.openTab(signal);
      const dialog = studioPage(dialogTab, url);
      const result =
        operation === 'take over'
          ? await readStudioSettings(dialog, signal, {})
          : await applyStudioSettings(
              {
                dialog: {page: dialog, close: () => dialogTab.closeTab(signal)},
                replay: await cdp.openTab(signal).then(tab => ({
                  page: studioPage(tab, url),
                  close: () => tab.closeTab(signal),
                })),
              },
              signal,
              {comments: false, unlistReplay: changesReplay},
            );
      expect(result).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: {status: changesReplay ? 'on' : 'off'},
      });
      const requests = command.mock.calls.map(([request]) => request);
      expect(new Set(requests.map(({id}) => id)).size).toBe(requests.length);
      expect(tabs).toBe(operation === 'take over' ? 1 : 2);
      expect(
        requests
          .filter(({method}) => method === 'Target.createTarget')
          .map(({params}) => params),
      ).toEqual(
        Array.from({length: tabs}, () => ({
          url: 'about:blank',
          newWindow: true,
          width: 1920,
          height: 1080,
        })),
      );
      expect(replayReads).toBe(3);
      const network = requests.filter(({method}) =>
        method.startsWith('Network.'),
      );
      expect(network).toEqual(
        changesReplay
          ? [
              expect.objectContaining({
                method: 'Network.enable',
                sessionId: '2',
                params: {maxPostDataSize: 0},
              }),
              expect.objectContaining({
                method: 'Network.disable',
                sessionId: '2',
              }),
            ]
          : [],
      );
      const dialogRequests = requests.filter(
        ({sessionId}) => sessionId === '1',
      );
      const replayRequests = requests.filter(
        ({sessionId}) => sessionId === '2',
      );
      if (operation !== 'take over') {
        expect(
          dialogRequests.some(({params}) =>
            params.expression?.includes('"action":"readReplay"'),
          ),
        ).toBe(false);
        expect(
          requests
            .filter(({method}) => method === 'Target.closeTarget')
            .map(({params}) => params.targetId)
            .sort(),
        ).toEqual(['1', '2']);
      }
      if (changesDialog) {
        const saveClick = dialogRequests.findIndex(({params}) =>
          params.expression?.includes('"action":"save"'),
        );
        expect(dialogRequests[saveClick + 1]?.params.expression).toContain(
          '"action":"saved"',
        );
        expect(dialogRequests[saveClick + 2]?.params.expression).toContain(
          '"action":"open"',
        );
      }
      if (!changesReplay) {
        expect(requests.some(({method}) => method === 'Page.reload')).toBe(
          false,
        );
        expect(
          replayRequests.some(({params}) =>
            /"action":"(?:disableReplay|saveReplay)"/u.test(
              params.expression ?? '',
            ),
          ),
        ).toBe(false);
        return;
      }
      const replayClick = replayRequests.findIndex(({params}) =>
        params.expression?.includes('"action":"enableReplay"'),
      );
      const enableNetwork = replayRequests.findIndex(
        ({method}) => method === 'Network.enable',
      );
      expect(enableNetwork).toBe(replayClick - 1);
      expect(replayRequests[enableNetwork - 1]?.params.expression).toContain(
        '"action":"readReplay"',
      );
      const reload = replayRequests.findIndex(
        ({method}) => method === 'Page.reload',
      );
      expect(replayRequests[reload - 1]?.method).toBe('Network.disable');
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
    const tab = await cdp.openTab(signal);
    expect(await tab.captureScreenshot(signal)).toEqual(image);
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

it.runIf(process.platform === 'win32').each([
  {shutdown: 'graceful', replayVisibility: 'hidden'},
  {shutdown: 'fallback', replayVisibility: 'visibility unknown'},
])(
  'applies both tabs after API setup with $shutdown browser shutdown',
  async ({shutdown, replayVisibility}) => {
    const browser = new StudioBrowser(await makeTempDir());
    const startup = Promise.withResolvers<undefined>();
    const apiSetup = Promise.withResolvers<undefined>();
    const replayClosed = Promise.withResolvers<undefined>();
    const dialogWaiting = Promise.withResolvers<undefined>();
    const stderr = new PassThrough();
    const child = Object.assign(new ChildProcess(), {stderr, pid: 1234});
    const exit = () => {
      Object.assign(child, {exitCode: 0});
      child.emit('exit', 0, null);
    };
    if (shutdown === 'fallback') {
      mockTaskkill.mockImplementationOnce((...[, , , done]) => {
        exit();
        done(null);
      });
    }
    vi.mocked(spawn).mockImplementation(() => {
      stderr.write(
        'DevTools listening on ws://127.0.0.1:1234/devtools/browser/1234',
      );
      return child;
    });
    const timeline = new StudioTimeline();
    let targets = 0;
    let toast = false;
    const command = mockDevTools(({method, params, sessionId}) => {
      if (method === 'Target.createTarget') {
        return {targetId: String(++targets)};
      }
      if (method === 'Target.attachToTarget') {
        return {sessionId: params.targetId};
      }
      if (method === 'Target.closeTarget' && params.targetId === '2') {
        replayClosed.resolve(undefined);
      }
      if (method === 'Browser.close' && shutdown === 'graceful') {
        queueMicrotask(exit);
      }
      if (method === 'Runtime.evaluate') {
        const action = params.expression ?? '';
        if (action === 'document.visibilityState') {
          if (sessionId === '1') return {result: {value: 'visible'}};
          return replayVisibility === 'hidden'
            ? {result: {value: replayVisibility}}
            : {result: {}, exceptionDetails: {}};
        }
        let state = 'done';
        if (action.includes('"action":"read"')) state = toast ? 'off' : 'on';
        if (/"action":"read(?:Comments|Replay)"/u.test(action)) state = 'off';
        if (action.includes('"action":"saved"')) {
          if (!toast) dialogWaiting.resolve(undefined);
          state = toast ? 'done' : 'waiting';
        }
        return {result: {value: {state, document: 1}}};
      }
      return {};
    });
    const recording = timeline.record.bind(timeline);
    const observeTimeline = vi
      .spyOn(timeline, 'record')
      .mockImplementation((step, start, end) => {
        recording(step, start, end);
        if (step === 'studioTarget') startup.resolve(undefined);
      });
    const run = browser.applySettings(
      'video',
      {comments: false, unlistReplay: false},
      {
        apiSetupDone: apiSetup.promise,
        timeline,
      },
    );
    try {
      await startup.promise;
      expect(command).not.toHaveBeenCalled();
      expect(spawn).toHaveBeenCalledWith(
        expect.any(String),
        [
          expect.stringMatching(/^--user-data-dir=.*[\\/]msedge$/u),
          '--no-first-run',
          '--no-startup-window',
          '--no-error-dialogs',
          '--disable-background-mode',
          '--headless=new',
          '--window-size=1920,1080',
          '--remote-debugging-address=127.0.0.1',
          '--remote-debugging-port=0',
        ],
        {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']},
      );
      apiSetup.resolve(undefined);
      await Promise.all([replayClosed.promise, dialogWaiting.promise]);
      const methods = command.mock.calls.map(([request]) => request.method);
      expect(
        methods.filter(method => method === 'Target.closeTarget'),
      ).toHaveLength(1);
      expect(methods).not.toContain('Browser.close');
      expect(methods).not.toContain('Network.enable');
      const requests = command.mock.calls.map(([request]) => request);
      for (const sessionId of ['1', '2']) {
        const tabRequests = requests.filter(
          request => request.sessionId === sessionId,
        );
        expect(
          tabRequests.filter(
            ({params}) => params.expression === 'document.visibilityState',
          ),
        ).toHaveLength(1);
        expect(tabRequests[0]?.method).toBe('Page.navigate');
        expect(tabRequests[1]).toMatchObject({
          method: 'Runtime.evaluate',
          params: {
            expression: 'document.visibilityState',
            returnByValue: true,
            awaitPromise: true,
          },
        });
      }
      expect(
        timeline
          .snapshot()
          .steps.filter(([step]) =>
            /^(?:dialog|replay)\.(?:visible|hidden|visibility unknown)$/u.test(
              step,
            ),
          )
          .map(([step, [, duration]]) => [step, duration]),
      ).toEqual([
        ['dialog.visible', 0],
        [`replay.${replayVisibility}`, 0],
      ]);
    } finally {
      toast = true;
      apiSetup.resolve(undefined);
      try {
        await expect(run).resolves.toEqual({
          chat: {status: 'off'},
          comments: {status: 'off'},
          replay: {status: 'off'},
        });
        expect(
          command.mock.calls
            .slice(-2)
            .map(([{method, params}]) => [method, params.targetId]),
        ).toEqual([
          ['Target.closeTarget', '1'],
          ['Browser.close', undefined],
        ]);
        if (shutdown === 'fallback') {
          expect(mockTaskkill).toHaveBeenCalledExactlyOnceWith(
            'taskkill.exe',
            ['/pid', '1234', '/t', '/f'],
            {windowsHide: true, timeout: 1500},
            expect.any(Function),
          );
        } else {
          expect(mockTaskkill).not.toHaveBeenCalled();
        }
      } finally {
        await browser.dispose();
        observeTimeline.mockRestore();
        vi.mocked(spawn).mockReset();
        mockTaskkill.mockReset();
        vi.unstubAllGlobals();
      }
    }
  },
);
