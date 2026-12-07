import {randomUUID} from 'node:crypto';
import {remoteEndpoints} from '@contracts/ipc/remote';
import type {
  RemoteControlReply,
  RemoteControlRequest,
} from '@core/schema/remote/control';
import {IpcHost, pushToWindow} from '../base/ipcHost';
import type {Logger} from '../base/log';
import type {WebContents} from 'electron';

type ResetEvent = 'did-start-loading' | 'render-process-gone';

interface ControlContents extends Pick<WebContents, 'isDestroyed' | 'send'> {
  on(event: ResetEvent, listener: () => void): unknown;
  removeListener(event: ResetEvent, listener: () => void): unknown;
}

interface ControlOwner {
  readonly webContents: ControlContents | null;
}

/** Main-to-control request/reply bridge, bounded and reset on navigation. */
export class RemoteBridge {
  private readonly ipc: IpcHost;
  private readonly listeningContents: ControlContents | null;
  private ready: ControlContents | null = null;
  private readonly pending = new Map<
    string,
    (reply: RemoteControlReply | null) => void
  >();

  constructor(
    private readonly control: ControlOwner,
    private readonly log: Logger,
  ) {
    this.ipc = new IpcHost(log);
    this.ipc.signal(remoteEndpoints.ready, caller => {
      if (caller.isMainFrame && caller.contents === control.webContents) {
        this.ready = caller.contents;
      }
    });
    this.ipc.message(remoteEndpoints.reply, (reply, caller) => {
      if (!caller.isMainFrame || caller.contents !== control.webContents) {
        return;
      }
      this.pending.get(reply.requestId)?.(reply);
    });
    this.listeningContents = control.webContents;
    this.listeningContents?.on('did-start-loading', this.reset);
    this.listeningContents?.on('render-process-gone', this.reset);
  }

  /** Requests a command or service snapshot, returning null until ready. */
  ask(
    request: Omit<RemoteControlRequest, 'requestId'>,
  ): Promise<RemoteControlReply | null> {
    const contents = this.control.webContents;
    if (
      contents === null ||
      this.ready !== contents ||
      this.pending.size >= 32
    ) {
      return Promise.resolve(null);
    }
    const requestId = randomUUID();
    return new Promise(resolve => {
      const timer = setTimeout(() => finish(null), 3000);
      const finish = (reply: RemoteControlReply | null): void => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(reply);
      };
      this.pending.set(requestId, finish);
      if (
        !pushToWindow(contents, remoteEndpoints.requests, {
          value: {...request, requestId},
          log: this.log,
        })
      ) {
        finish(null);
      }
    });
  }

  /** Releases listeners and pending calls. */
  dispose(): void {
    this.reset();
    const contents = this.listeningContents;
    if (contents !== null && !contents.isDestroyed()) {
      contents.removeListener('did-start-loading', this.reset);
      contents.removeListener('render-process-gone', this.reset);
    }
    this.ipc.close();
  }

  private readonly reset = (): void => {
    this.ready = null;
    for (const finish of this.pending.values()) finish(null);
  };
}
