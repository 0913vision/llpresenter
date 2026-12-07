import {app, clipboard, shell} from 'electron';
import {join} from 'node:path';
import {youtubeEndpoints} from '@contracts/ipc/youtube';
import {IpcHost, pushToWindow, type Caller} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {credentialStore} from './credentials';
import {OAuth} from './oauth';
import {YoutubeClient} from './client';
import {YoutubeController} from './controller';
import {youtubePersistence} from './persistence';
import {youtubePreferencesFile} from './preferences';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {windowModeFrom} from '../base/renderers/windowMode';
import {StudioBrowser} from './studioBrowser';

/** Sends a state update only when the current control window is available. */
export function pushYoutubeState(
  contents: () => Pick<Electron.WebContents, 'isDestroyed' | 'send'> | null,
  state: YoutubeState,
  log: Pick<Logger, 'warn' | 'error'>,
): void {
  try {
    const current = contents();
    if (current !== null) {
      pushToWindow(current, youtubeEndpoints.changed, {value: state, log});
    }
  } catch (error) {
    log.warn('Could not send YouTube state to the control window', error);
  }
}

/** Registers the control window's YouTube IPC endpoints. */
export function registerYoutube(
  control: {readonly webContents: Electron.WebContents | null},
  log: Logger,
  options: {
    settings: Parameters<typeof youtubePersistence>[1];
    apply: Parameters<typeof youtubePersistence>[2];
    settingsContents: () => Electron.WebContents | undefined;
    templateHelpContents?: () => Electron.WebContents | undefined;
  },
): () => Promise<void> {
  const oauth = new OAuth({
    store: credentialStore(
      join(app.getPath('userData'), 'youtube-credentials.dat'),
    ),
    openBrowser: url => shell.openExternal(url),
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    fetch,
  });
  const client = new YoutubeClient({
    baseUrl: 'https://www.googleapis.com/youtube/v3/',
    fetch,
    oauth,
    log: entry => log.info('YouTube call', entry),
  });
  const persistence = youtubePersistence(
    join(app.getPath('userData'), 'youtube-broadcast.json'),
    options.settings,
    options.apply,
  );
  const studio =
    windowModeFrom(process.env, app.isPackaged) === 'normal'
      ? new StudioBrowser(join(app.getPath('userData'), 'studio-browser'))
      : undefined;
  const controller = new YoutubeController(oauth, client, {
    log,
    writeClipboard: text => clipboard.writeText(text),
    openBrowser: url => shell.openExternal(url),
    ...(studio ? {studio} : {}),
    changed: state => {
      pushYoutubeState(() => control.webContents, state, log);
      const settings = options.settingsContents();
      if (settings) pushYoutubeState(() => settings, state, log);
      const help = options.templateHelpContents?.();
      if (help) pushYoutubeState(() => help, state, log);
    },
    persistence,
    preferences: youtubePreferencesFile(
      join(app.getPath('userData'), 'youtube-preferences.json'),
    ),
  });
  const ready = controller.initialize();
  const ipc = new IpcHost(log);
  const allowed = ({contents, isMainFrame}: Caller): boolean =>
    isMainFrame &&
    (contents === control.webContents ||
      contents === options.settingsContents());
  ipc.query(youtubeEndpoints.state, async caller => {
    if (
      !allowed(caller) &&
      !(
        caller.isMainFrame &&
        caller.contents === options.templateHelpContents?.()
      )
    ) {
      throw new Error('This window cannot read YouTube state');
    }
    await ready;
    return controller.get();
  });
  ipc.request(youtubeEndpoints.command, async (command, caller) => {
    if (!allowed(caller)) {
      throw new Error('Only the control window may access YouTube');
    }
    await ready;
    return controller.command(command);
  });
  return async () => {
    controller.dispose();
    ipc.close();
    await studio?.dispose();
  };
}
