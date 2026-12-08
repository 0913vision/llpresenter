import {app, shell} from 'electron';
import {readFile} from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import {join} from 'node:path';
import {youtubeEndpoints} from '@contracts/ipc/youtube';
import type {Caller, IpcHost} from '../base/ipcHost';
import type {Logger} from '../base/log';
import type {WindowMode} from '../base/renderers/windowMode';

interface TemplateHelpOptions {
  readonly allowed: (caller: Caller) => boolean;
  readonly mode: WindowMode;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

const PAGE = '/youtube-templates.html';

function templateHelpFile(): string {
  const resources = app.isPackaged
    ? process.resourcesPath
    : join(app.getAppPath(), 'resources');
  return join(resources, 'help', 'youtube-templates.html');
}

/**
 * Serves the one shipped help page on IPv4 loopback. The default web browser
 * is registered for http on every PC, while a file URL opens through the .html
 * file association, which may be unset and then asks the user for an app.
 */
export class HelpPageServer {
  private server: Server | undefined;
  private listening: Promise<number> | undefined;

  constructor(private readonly file: () => string) {}

  /** The page's address, starting the server on first use. */
  async url(): Promise<string> {
    return `http://127.0.0.1:${String(await this.port())}${PAGE}`;
  }

  close(): void {
    this.server?.close();
    this.server = undefined;
    this.listening = undefined;
  }

  private port(): Promise<number> {
    this.listening ??= new Promise<number>((resolve, reject) => {
      const server = createServer((request, response) => {
        this.answer(request, response).catch(() => response.destroy());
      });
      this.server = server;
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        const address = server.address();
        if (address === null || typeof address === 'string') {
          reject(new Error('The help page server has no TCP address'));
          return;
        }
        resolve(address.port);
      });
    }).catch((error: unknown) => {
      this.close();
      throw error;
    });
    return this.listening;
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (
      path !== PAGE ||
      (request.method !== 'GET' && request.method !== 'HEAD')
    ) {
      response.writeHead(404).end();
      return;
    }
    const body = await readFile(this.file());
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  }
}

/** Opens the fixed, shipped help page for requests from YouTube's windows. */
export function registerTemplateHelp(
  ipc: IpcHost,
  {allowed, mode, log}: TemplateHelpOptions,
  server = new HelpPageServer(templateHelpFile),
): () => void {
  async function open(): Promise<void> {
    const url = await server.url();
    if (mode === 'normal') await shell.openExternal(url);
    log.info(`Opened the template help: ${url}`);
  }

  ipc.signal(youtubeEndpoints.openTemplateHelp, caller => {
    if (!allowed(caller)) return;
    open().catch((error: unknown) => {
      log.warn('Could not open the template help', error);
    });
  });
  return () => server.close();
}
