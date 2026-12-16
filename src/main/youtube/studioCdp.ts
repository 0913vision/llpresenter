import {setTimeout as delay} from 'node:timers/promises';
import {
  parseStudioEvaluation,
  parseStudioNavigation,
  parseStudioNetworkEvent,
  parseStudioNewTarget,
  parseStudioRequestKeys,
  parseStudioResponse,
  parseStudioScreenshot,
  parseStudioSession,
  parseStudioTarget,
  type StudioCdpResponse,
  type StudioNetworkEvent,
} from '@core/schema/youtube/studioProtocol';

const DEVTOOLS_CHECK_INTERVAL_MS = 250;
const SCREENSHOT_QUALITY = 70;
/** The window bounds for Studio's desktop layout. */
export const HEADLESS_WINDOW_SIZE = {width: 1920, height: 1080} as const;

async function fetchStudioVersion(
  port: number,
  signal: AbortSignal,
): Promise<Response> {
  let lastError: TypeError | undefined;
  for (;;) {
    try {
      return await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal,
        redirect: 'error',
      });
    } catch (error) {
      if (signal.aborted) {
        throw lastError ? studioConnectionError(lastError) : error;
      }
      if (!(error instanceof TypeError)) throw error;
      lastError = error;
    }
    try {
      await delay(DEVTOOLS_CHECK_INTERVAL_MS, undefined, {signal});
    } catch {
      throw studioConnectionError(lastError);
    }
  }
}

function studioConnectionError(lastError: TypeError): Error {
  const cause: unknown = lastError.cause;
  const code =
    cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    typeof cause.code === 'string'
      ? ` (${cause.code})`
      : '';
  return new Error(`Studio DevTools did not respond${code}`, {
    cause: lastError,
  });
}

/** Waits for the socket event belonging to one DevTools operation. */
function socketReply<T>(
  socket: WebSocket,
  signal: AbortSignal,
  listen: (finish: (value: T) => void, listeners: AbortSignal) => void,
): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const fail = () => {
      listeners.abort();
      reject(new Error('Studio DevTools connection ended'));
    };
    socket.addEventListener('error', fail, {signal: listeners.signal});
    socket.addEventListener('close', fail, {signal: listeners.signal});
    signal.addEventListener('abort', fail, {signal: listeners.signal});
    listen(value => {
      listeners.abort();
      resolve(value);
    }, listeners.signal);
  });
}

type StudioCdpTab = Pick<
  StudioCdp,
  | 'navigate'
  | 'reload'
  | 'enableNetwork'
  | 'disableNetwork'
  | 'onNetworkEvent'
  | 'getRequestKeys'
  | 'captureScreenshot'
  | 'evaluate'
>;

export class StudioCdp implements Disposable {
  private constructor(
    private readonly connection: {socket: WebSocket; nextId: number},
    private readonly sessionId?: string,
  ) {}

  static async connect(port: number, signal: AbortSignal): Promise<StudioCdp> {
    const response = await fetchStudioVersion(port, signal);
    if (!response.ok) {
      throw new Error('Could not open a Studio DevTools target');
    }
    const {webSocketDebuggerUrl: endpoint} = parseStudioTarget(
      await response.json(),
    );
    const prefix = `ws://127.0.0.1:${port}/devtools/browser/`;
    if (
      !endpoint.startsWith(prefix) ||
      !/^[a-f0-9-]+$/iu.test(endpoint.slice(prefix.length))
    ) {
      throw new Error('Unexpected Studio DevTools target');
    }
    const socket = new WebSocket(endpoint);
    try {
      await socketReply<undefined>(socket, signal, (finish, listeners) =>
        socket.addEventListener('open', () => finish(undefined), {
          signal: listeners,
        }),
      );
      return new StudioCdp({socket, nextId: 0});
    } catch (error) {
      socket.close();
      throw error;
    }
  }

  async openTab(signal: AbortSignal): Promise<StudioCdpTab> {
    const {targetId} = parseStudioNewTarget(
      await this.send(
        {
          method: 'Target.createTarget',
          params: {
            url: 'about:blank',
            newWindow: true,
            ...HEADLESS_WINDOW_SIZE,
          },
        },
        signal,
      ),
    );
    const {sessionId} = parseStudioSession(
      await this.send(
        {method: 'Target.attachToTarget', params: {targetId, flatten: true}},
        signal,
      ),
    );
    return new StudioCdp(this.connection, sessionId);
  }

  private send(
    {
      method,
      params,
      sessionId,
    }: {
      readonly method: string;
      readonly params: object;
      readonly sessionId?: string | undefined;
    },
    signal: AbortSignal,
  ): Promise<unknown> {
    const {socket} = this.connection;
    const id = ++this.connection.nextId;
    if (socket.readyState !== WebSocket.OPEN) {
      throw new Error('Studio DevTools socket is closed');
    }
    return socketReply<StudioCdpResponse>(
      socket,
      signal,
      (finish, listeners) => {
        socket.addEventListener(
          'message',
          event => {
            if (typeof event.data !== 'string') return;
            const parsed = parseStudioResponse(event.data);
            if (parsed?.id === id) finish(parsed);
          },
          {signal: listeners},
        );
        socket.send(JSON.stringify({id, method, params, sessionId}));
      },
    ).then(response => {
      if (response.error) {
        if (
          method === 'Runtime.evaluate' &&
          response.error.code === -32000 &&
          /context|navigat/iu.test(response.error.message)
        ) {
          return undefined;
        }
        throw new Error('Studio DevTools command failed');
      }
      return response.result;
    });
  }

  async navigate(url: string, signal: AbortSignal): Promise<void> {
    const result = parseStudioNavigation(
      await this.send(
        {
          method: 'Page.navigate',
          params: {url},
          sessionId: this.sessionId,
        },
        signal,
      ),
    );
    if (result.errorText) throw new Error('Could not load Studio');
  }

  async reload(signal: AbortSignal): Promise<void> {
    await this.send(
      {
        method: 'Page.reload',
        params: {ignoreCache: true},
        sessionId: this.sessionId,
      },
      signal,
    );
  }

  async enableNetwork(signal: AbortSignal): Promise<void> {
    await this.send(
      {
        method: 'Network.enable',
        params: {maxPostDataSize: 0},
        sessionId: this.sessionId,
      },
      signal,
    );
  }

  async disableNetwork(signal: AbortSignal): Promise<void> {
    await this.send(
      {
        method: 'Network.disable',
        params: {},
        sessionId: this.sessionId,
      },
      signal,
    );
  }

  async getRequestKeys(
    requestId: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    return parseStudioRequestKeys(
      await this.send(
        {
          method: 'Network.getRequestPostData',
          params: {requestId},
          sessionId: this.sessionId,
        },
        signal,
      ),
    );
  }

  onNetworkEvent(
    receive: (event: StudioNetworkEvent) => void,
    signal: AbortSignal,
  ): void {
    const sessionId = this.sessionId;
    if (!sessionId) return;
    this.connection.socket.addEventListener(
      'message',
      event => {
        if (typeof event.data !== 'string') return;
        const network = parseStudioNetworkEvent(event.data, sessionId);
        if (network) receive(network);
      },
      {signal},
    );
  }

  async captureScreenshot(signal: AbortSignal): Promise<Uint8Array> {
    const {data} = parseStudioScreenshot(
      await this.send(
        {
          method: 'Page.captureScreenshot',
          params: {
            format: 'jpeg',
            quality: SCREENSHOT_QUALITY,
            captureBeyondViewport: false,
          },
          sessionId: this.sessionId,
        },
        signal,
      ),
    );
    return Buffer.from(data, 'base64');
  }

  async evaluate(expression: string, signal: AbortSignal): Promise<unknown> {
    const response = await this.send(
      {
        method: 'Runtime.evaluate',
        params: {expression, returnByValue: true, awaitPromise: true},
        sessionId: this.sessionId,
      },
      signal,
    );
    if (response === undefined) return undefined;
    const result = parseStudioEvaluation(response);
    if (result.exceptionDetails !== undefined) {
      throw new Error('Studio page is unavailable');
    }
    return result.result.value;
  }

  async closeBrowser(signal: AbortSignal): Promise<void> {
    await this.send({method: 'Browser.close', params: {}}, signal);
  }

  [Symbol.dispose](): void {
    this.connection.socket.close();
  }
}
