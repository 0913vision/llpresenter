import {app, shell} from 'electron';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {youtubeEndpoints} from '@contracts/ipc/youtube';
import type {Caller, IpcHost} from '../base/ipcHost';
import type {Logger} from '../base/log';
import type {WindowMode} from '../base/renderers/windowMode';

interface TemplateHelpOptions {
  readonly allowed: (caller: Caller) => boolean;
  readonly mode: WindowMode;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

function templateHelpUrl(): string {
  const resources = app.isPackaged
    ? process.resourcesPath
    : join(app.getAppPath(), 'resources');
  return pathToFileURL(join(resources, 'help', 'youtube-templates.html')).href;
}

/** Opens the fixed, shipped help page for requests from YouTube's windows. */
export function registerTemplateHelp(
  ipc: IpcHost,
  {allowed, mode, log}: TemplateHelpOptions,
): void {
  async function open(): Promise<void> {
    const url = templateHelpUrl();
    if (mode === 'normal') await shell.openExternal(url);
    log.info(`Opened the template help: ${url}`);
  }

  ipc.signal(youtubeEndpoints.openTemplateHelp, caller => {
    if (!allowed(caller)) return;
    open().catch((error: unknown) => {
      log.warn('Could not open the template help', error);
    });
  });
}
