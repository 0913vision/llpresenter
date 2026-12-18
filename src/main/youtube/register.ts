import {app, BrowserWindow, clipboard, shell} from 'electron';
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
import type {WindowMode} from '../base/renderers/windowMode';
import {registerTemplateHelp} from './openTemplateHelp';
import {StudioBrowser} from './studioBrowser';
import {StudioFailurePictures} from './studioFailurePicture';
import {YoutubeCallCounter} from './callCounter';
import {describeYoutubeFailure} from './failure';
import {watchBroadcastVisibility} from './broadcastVisibility';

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
    serviceName: (id: string) => Promise<string | undefined>;
    settingsContents: () => Electron.WebContents | undefined;
    windowMode: WindowMode;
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
  const calls = new YoutubeCallCounter(counts =>
    log.info('YouTube API calls in the last hour', counts),
  );
  const client = new YoutubeClient({
    baseUrl: 'https://www.googleapis.com/youtube/v3/',
    fetch,
    oauth,
    log: entry => log.debug?.('YouTube call', entry),
    logInfo: (message, fields) => log.info(message, fields),
    onRequest: kind => calls.record(kind),
    onQuotaExceeded: (): void => controller.pauseForQuota(),
  });
  const persistence = youtubePersistence(
    join(app.getPath('userData'), 'youtube-broadcast.json'),
    options.settings,
    options.apply,
  );
  const studio =
    options.windowMode === 'normal'
      ? new StudioBrowser(
          join(app.getPath('userData'), 'studio-browser'),
          (broadcastId, milliseconds) =>
            log.info(
              broadcastId
                ? `Studio settings timings for ${broadcastId} (ms)`
                : 'Studio settings timings (ms)',
              milliseconds,
            ),
          new StudioFailurePictures(join(app.getPath('userData'), 'logs'), log),
        )
      : undefined;
  const controller = new YoutubeController(oauth, client, {
    log,
    serviceName: options.serviceName,
    writeClipboard: text => clipboard.writeText(text),
    openBrowser: url => shell.openExternal(url),
    ...(studio ? {studio} : {}),
    changed: state => {
      pushYoutubeState(() => control.webContents, state, log);
      const settings = options.settingsContents();
      if (settings) pushYoutubeState(() => settings, state, log);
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
  const closeHelp = registerTemplateHelp(ipc, {
    allowed,
    mode: options.windowMode,
    log,
  });
  let stopWatchingTab: (() => void) | undefined;
  for (const [endpoint, visible] of [
    [youtubeEndpoints.refreshBroadcast, true],
    [youtubeEndpoints.hideBroadcast, false],
  ] as const) {
    ipc.signal(endpoint, caller => {
      if (!caller.isMainFrame || caller.contents !== control.webContents) {
        return;
      }
      void ready
        .then(() => {
          const {contents} = caller;
          if (contents !== control.webContents || contents.isDestroyed()) {
            return;
          }
          stopWatchingTab?.();
          const window = visible
            ? BrowserWindow.fromWebContents(contents)
            : null;
          stopWatchingTab = window
            ? watchBroadcastVisibility(window, contents, shown =>
                controller.setBroadcastTabVisible(shown),
              )
            : undefined;
        })
        .catch((error: unknown) => {
          log.warn(
            'Could not update YouTube tab visibility',
            describeYoutubeFailure(error),
          );
        });
    });
  }
  ipc.query(youtubeEndpoints.state, async caller => {
    if (!allowed(caller)) {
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
    stopWatchingTab?.();
    calls.dispose();
    closeHelp();
    ipc.close();
    await controller.flushBroadcastWrites();
    await studio?.dispose();
  };
}
