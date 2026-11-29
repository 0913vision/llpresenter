import {randomUUID} from 'node:crypto';
import {remoteEndpoints} from '@contracts/ipc/remote';
import type {
  RemoteControlReply,
  RemoteControlRequest,
} from '@core/schema/remote/control';
import {IpcHost, pushToWindow} from '../base/ipcHost';
import type {WebContents} from 'electron';

interface ControlOwner {
  readonly webContents: WebContents;
}
import type {Logger} from '../base/log';

/** Main-to-control request/reply bridge, bounded and reset on navigation. */
export class RemoteBridge {
  private readonly ipc: IpcHost;
  private ready: WebContents | null = null;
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
    control.webContents.on('did-start-loading', this.reset);
    control.webContents.on('render-process-gone', this.reset);
  }

  /** Requests a command or service snapshot, returning null until ready. */
  ask(
    request: Omit<RemoteControlRequest, 'requestId'>,
  ): Promise<RemoteControlReply | null> {
    if (this.ready !== this.control.webContents || this.pending.size >= 32) {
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
        !pushToWindow(this.control.webContents, remoteEndpoints.requests, {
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
    this.control.webContents.removeListener('did-start-loading', this.reset);
    this.control.webContents.removeListener('render-process-gone', this.reset);
    this.ipc.close();
  }

  private readonly reset = (): void => {
    this.ready = null;
    for (const finish of this.pending.values()) finish(null);
  };
}
