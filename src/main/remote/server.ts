import {mainStall} from '../base/mainStall';
import type {Logger} from '../base/log';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type {Socket} from 'node:net';
import {parseRemoteRoute, type RemoteRoute} from '@core/schema/remote/routes';
import {remoteError, type RemoteErrorCode} from '@core/remote';

/** The application boundary used by the loopback HTTP server. */
export interface RemoteServerPort {
  readonly diagnostics?: Pick<Logger, 'warn'>;
  readonly handle: (route: RemoteRoute) => Promise<RemoteAnswer>;
  readonly status: () => unknown;
  readonly subscribe: (listener: () => void) => () => void;
  readonly info: (client: string, route: string, outcome: string) => void;
  readonly warn: (client: string, route: string) => void;
}

/** An application's answer to a parsed request. */
export type RemoteAnswer =
  | {readonly ok: true; readonly value?: unknown}
  | {
      readonly ok: false;
      readonly code: RemoteErrorCode;
      readonly message?: string;
    };

const SLOW_MS = 1000;
const MAX_BODY = 16 * 1024;
const MAX_CONNECTIONS = 64;
const INTERVAL = 100;
const HEARTBEAT = 15_000;
const HEARTBEAT_CHECK_INTERVAL = 1_000;

/** An IPv4-loopback server, independent of Electron. */
export class RemoteServer {
  private readonly sockets = new Set<Socket>();
  private readonly streams = new Map<ServerResponse, number>();
  private readonly draining = new Set<ServerResponse>();
  private readonly server = createServer((request, response) => {
    this.request(request, response).catch(() => response.destroy());
  });
  private readonly unsubscribe: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private lastStatusSent = 0;

  constructor(
    private readonly port: RemoteServerPort,
    private readonly timing = {interval: INTERVAL, heartbeat: HEARTBEAT},
  ) {
    this.server.maxConnections = MAX_CONNECTIONS;
    this.server.on('connection', socket => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    this.unsubscribe = port.subscribe(() => this.changed());
  }

  /** Binds only to IPv4 loopback; port zero is for tests. */
  listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const failed = (error: Error) => reject(error);
      this.server.once('error', failed);
      this.server.listen(port, '127.0.0.1', () => {
        this.server.off('error', failed);
        const address = this.server.address();
        if (address === null || typeof address === 'string') {
          reject(new Error('Remote server has no TCP address'));
          return;
        }
        this.heartbeat = setInterval(
          () => this.sendHeartbeats(),
          Math.max(
            1,
            Math.min(
              HEARTBEAT_CHECK_INTERVAL,
              (this.timing.heartbeat * HEARTBEAT_CHECK_INTERVAL) / HEARTBEAT,
            ),
          ),
        );
        resolve(address.port);
      });
    });
  }

  /** Closes every stream and connection immediately. */
  close(): void {
    this.unsubscribe();
    if (this.timer !== undefined) clearTimeout(this.timer);
    if (this.heartbeat !== undefined) clearInterval(this.heartbeat);
    for (const socket of this.sockets) socket.destroy();
    this.server.close();
  }

  private async request(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    let kind = 'unparsed';
    response.once('close', () => {
      if (!response.writableFinished && kind !== 'updates') {
        this.port.diagnostics?.warn(
          'remote connection closed with pending request',
          {kind},
        );
      }
    });
    const path = request.url ?? '';
    const client = request.headers['x-llp-client'];
    const address = this.server.address();
    const host = request.headers.host;
    if (
      address === null ||
      typeof address === 'string' ||
      (host !== `127.0.0.1:${String(address.port)}` &&
        host !== `localhost:${String(address.port)}`) ||
      Object.hasOwn(request.headers, 'origin')
    ) {
      this.port.warn(typeof client === 'string' ? client : '', path);
      const error = remoteError('forbidden');
      this.json(response, error.status, error.body);
      request.resume();
      return;
    }
    if (
      typeof client !== 'string' ||
      client.trim() === '' ||
      client.length > 200
    ) {
      this.bad(response, '', path);
      request.resume();
      return;
    }
    request.setEncoding('utf8');
    let raw = '';
    try {
      for await (const chunk of request) {
        raw += String(chunk);
        if (Buffer.byteLength(raw) > MAX_BODY) {
          throw new Error('body too large');
        }
      }
      const body: unknown = raw === '' ? undefined : JSON.parse(raw);
      const route = parseRemoteRoute(request.method ?? '', path, body);
      if (route === null) {
        this.bad(response, client, path);
        return;
      }
      kind = route.kind;
      if (route.kind === 'updates') {
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        response.on('close', () => {
          this.streams.delete(response);
          this.draining.delete(response);
        });
        this.lastStatusSent = Date.now();
        this.streams.set(response, this.lastStatusSent);
        this.writeStatus(response);
        return;
      }
      const result = await this.handle(route);
      if (!result.ok) {
        const error = remoteError(result.code, result.message);
        this.json(response, error.status, error.body);
      } else {
        this.json(response, 200, {
          ok: true,
          ...(result.value === undefined ? {} : {data: result.value}),
        });
      }
      if (request.method !== 'GET') {
        this.port.info(client, path, result.ok ? 'ok' : result.code);
      }
    } catch {
      if (!response.headersSent && !response.destroyed) {
        this.bad(response, client, path);
      }
    }
  }

  private async handle(route: RemoteRoute): Promise<RemoteAnswer> {
    const finish = mainStall.command(`remote:${route.kind}`);
    try {
      return await this.port.handle(route);
    } finally {
      const taken = finish();
      if (taken > SLOW_MS) {
        this.port.diagnostics?.warn('slow remote request', {
          kind: route.kind,
          taken: Math.round(taken),
        });
      }
    }
  }

  private bad(response: ServerResponse, client: string, path: string): void {
    this.port.warn(client, path);
    const error = remoteError('bad-request');
    this.json(response, error.status, error.body);
  }

  private json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify(body));
  }

  private changed(): void {
    if (this.timer !== undefined || this.streams.size === 0) return;
    const delay = Math.max(
      0,
      this.timing.interval - (Date.now() - this.lastStatusSent),
    );
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.lastStatusSent = Date.now();
      for (const stream of this.streams.keys()) this.writeStatus(stream);
    }, delay);
  }

  private sendHeartbeats(): void {
    const now = Date.now();
    for (const [stream, lastWrite] of this.streams) {
      if (
        now - lastWrite >= this.timing.heartbeat &&
        !stream.writableNeedDrain
      ) {
        stream.write(': heartbeat\n\n');
        this.streams.set(stream, now);
      }
    }
  }

  private writeStatus(stream: ServerResponse): void {
    if (stream.writableNeedDrain) {
      if (!this.draining.has(stream)) {
        this.draining.add(stream);
        stream.once('drain', () => {
          this.draining.delete(stream);
          if (!stream.destroyed) this.writeStatus(stream);
        });
      }
      return;
    }
    stream.write(
      `data: ${JSON.stringify({ok: true, data: this.port.status()})}\n\n`,
    );
    this.streams.set(stream, Date.now());
  }
}
