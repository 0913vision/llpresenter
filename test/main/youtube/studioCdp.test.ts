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
  result: (
    command: v.InferOutput<typeof COMMAND>,
    emit: (message: object) => void,
  ) => unknown,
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
      const emit = (data: object) =>
        this.dispatchEvent(
          new MessageEvent('message', {data: JSON.stringify(data)}),
        );
      emit({id: request.id, result: command(request, emit)});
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
  'uses one Studio tab and watches each save when asked to %s',
  async operation => {
    let document = 1;
    let tabs = 0;
    let replayReads = 0;
    let chatSaved = false;
    const changesReplay = operation === 'change both';
    const changesDialog = changesReplay || operation === 'change dialog';
    const timeline = new StudioTimeline();
    const command = mockDevTools(({method, params}, emit) => {
      if (method === 'Target.createTarget') return {targetId: String(++tabs)};
      if (method === 'Target.attachToTarget') {
        return {sessionId: params.targetId};
      }
      if (method === 'Page.reload') {
        document += 1;
        replayReads = 0;
      }
      if (method === 'Network.getRequestPostData') {
        expect(params.requestId).toBe('dialog');
        return {
          postData:
            '{"encryptedVideoId":"private id","commentOptions":{"private":true},"context":"private token"}',
        };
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
        if (
          expression.includes('"action":"save"') ||
          expression.includes('"action":"enableReplay"')
        ) {
          const dialog = expression.includes('"action":"save"');
          const requestId = dialog ? 'dialog' : 'replay';
          const event = {
            sessionId: '1',
            method: 'Network.requestWillBeSent',
            params: {
              requestId,
              timestamp: 10,
              wallTime: (performance.timeOrigin + performance.now()) / 1000,
              request: {
                method: 'POST',
                url: 'https://studio.youtube.com/youtubei/v1/video_manager/metadata_update?private=token',
                ...(dialog ? {} : {postData: 'unreadable private body'}),
              },
            },
          };
          emit(event);
          emit(event);
          if (dialog) chatSaved = true;
        }
        if (expression.includes('"action":"saved"')) {
          emit({
            sessionId: '1',
            method: 'Network.loadingFinished',
            params: {requestId: 'dialog', timestamp: 11},
          });
        }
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
      const page = studioPage(await cdp.openTab(signal), url);
      const result =
        operation === 'take over'
          ? await readStudioSettings(page, signal, {})
          : await applyStudioSettings(page, signal, {
              comments: false,
              unlistReplay: changesReplay,
              timeline,
            });
      expect(result).toEqual({
        chat: {status: 'off'},
        comments: {status: 'off'},
        replay: {status: changesReplay ? 'on' : 'off'},
      });
      const requests = command.mock.calls.map(([request]) => request);
      expect(new Set(requests.map(({id}) => id)).size).toBe(requests.length);
      expect(tabs).toBe(1);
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
      expect(network.map(({method}) => method)).toEqual([
        ...(changesDialog
          ? ['Network.enable', 'Network.getRequestPostData', 'Network.disable']
          : []),
        ...(changesReplay ? ['Network.enable', 'Network.disable'] : []),
      ]);
      expect(network.every(({sessionId}) => sessionId === '1')).toBe(true);
      expect(
        timeline
          .snapshot()
          .steps.map(([step]) => step)
          .filter(step => step.includes('.save keys:')),
      ).toEqual([
        ...(changesDialog
          ? ['dialog.save keys: commentOptions,context,encryptedVideoId']
          : []),
        ...(changesReplay ? ['replay.save keys: unknown'] : []),
      ]);
      const pageRequests = requests.filter(({sessionId}) => sessionId === '1');
      const actionIndex = (action: string) =>
        pageRequests.findIndex(({params}) =>
          params.expression?.includes(JSON.stringify({action}).slice(1, -1)),
        );
      expect(actionIndex('readReplay')).toBeLessThan(actionIndex('open'));
      if (changesDialog) {
        const saveClick = pageRequests.findIndex(({params}) =>
          params.expression?.includes('"action":"save"'),
        );
        expect(pageRequests[saveClick - 1]?.method).toBe('Network.enable');
        const savedToast = actionIndex('saved');
        expect(savedToast).toBeGreaterThan(saveClick);
        expect(pageRequests[savedToast + 1]?.method).toBe('Network.disable');
        expect(pageRequests[savedToast + 2]?.params.expression).toContain(
          '"action":"open"',
        );
      }
      if (!changesReplay) {
        expect(requests.some(({method}) => method === 'Page.reload')).toBe(
          false,
        );
        expect(
          pageRequests.some(({params}) =>
            /"action":"(?:disableReplay|saveReplay)"/u.test(
              params.expression ?? '',
            ),
          ),
        ).toBe(false);
        return;
      }
      const replayClick = pageRequests.findIndex(({params}) =>
        params.expression?.includes('"action":"enableReplay"'),
      );
      const enableNetwork = pageRequests.findLastIndex(
        ({method}) => method === 'Network.enable',
      );
      expect(enableNetwork).toBe(replayClick - 1);
      expect(pageRequests[enableNetwork - 1]?.params.expression).toContain(
        '"action":"closeDialog"',
      );
      const verified = pageRequests.findLastIndex(
        ({params}, index) =>
          index < enableNetwork &&
          params.expression?.includes('"action":"read"'),
      );
      expect(verified).toBeGreaterThan(actionIndex('saved'));
      expect(verified).toBeLessThan(enableNetwork);
      const reload = pageRequests.findIndex(
        ({method}) => method === 'Page.reload',
      );
      expect(pageRequests[reload - 1]?.method).toBe('Network.disable');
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
    expect(command.mock.lastCall?.[0]).toEqual({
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
  {shutdown: 'graceful', visibility: 'visible'},
  {shutdown: 'fallback', visibility: 'visibility unknown'},
])(
  'applies settings in one tab after API writes with $shutdown browser shutdown',
  async ({shutdown, visibility}) => {
    const browser = new StudioBrowser(await makeTempDir());
    const startup = Promise.withResolvers<undefined>();
    const apiSetup = Promise.withResolvers<undefined>();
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
    const command = mockDevTools(({method, params}) => {
      if (method === 'Target.createTarget') {
        return {targetId: String(++targets)};
      }
      if (method === 'Target.attachToTarget') {
        return {sessionId: params.targetId};
      }
      if (method === 'Browser.close' && shutdown === 'graceful') {
        queueMicrotask(exit);
      }
      if (method === 'Runtime.evaluate') {
        const action = params.expression ?? '';
        if (action === 'document.visibilityState') {
          return visibility === 'visible'
            ? {result: {value: visibility}}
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
      await dialogWaiting.promise;
      const requests = command.mock.calls.map(([request]) => request);
      const methods = requests.map(request => request.method);
      expect(targets).toBe(1);
      expect(methods).not.toContain('Browser.close');
      expect(methods.filter(method => method.startsWith('Network.'))).toEqual([
        'Network.enable',
      ]);
      const tabRequests = requests.filter(request => request.sessionId === '1');
      const saveClick = tabRequests.findIndex(({params}) =>
        params.expression?.includes('"action":"save"'),
      );
      expect(tabRequests[saveClick - 1]?.method).toBe('Network.enable');
      expect(tabRequests[0]?.method).toBe('Page.navigate');
      expect(tabRequests[1]).toMatchObject({
        method: 'Runtime.evaluate',
        params: {
          expression: 'document.visibilityState',
          returnByValue: true,
          awaitPromise: true,
        },
      });
      expect(timeline.snapshot().steps).toContainEqual([
        visibility,
        [expect.any(Number), 0],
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
        const methods = command.mock.calls.map(([request]) => request.method);
        expect(methods.filter(method => method.startsWith('Network.'))).toEqual(
          ['Network.enable', 'Network.disable'],
        );
        expect(methods.slice(-2)).toEqual(['Network.disable', 'Browser.close']);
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
