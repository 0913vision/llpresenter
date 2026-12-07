import {BrowserWindow, screen, type WebContents} from 'electron';
import {windowEndpoints} from '@contracts/ipc/window';
import {IpcHost} from '../base/ipcHost';
import {appIconPath} from '../base/renderers/appIcon';
import {logConsoleErrors} from '../base/renderers/consoleErrors';
import {blockNavigation, startLoading} from '../base/renderers/page';
import {APP_PAGE} from '../base/renderers/pagePreferences';
import {
  discardTestFrames,
  windowTestOptions,
} from '../base/renderers/windowMode';
import type {AppConfigFile} from '../store/locations/appConfigFile';
import type {SettingsWindowFrameOptions} from './settingsWindowFrame';
import {reloadAfterCrash} from './crashReload';

const PAGE = {name: 'index', query: {window: 'youtube-template-help'}} as const;
const TITLE = '방송 템플릿 도움말';
const DEFAULT_WIDTH = 680;
const DEFAULT_HEIGHT = 780;
const MIN_WIDTH = 420;
const MIN_HEIGHT = 320;

interface HelpWindowOptions extends SettingsWindowFrameOptions {
  readonly config: Pick<
    AppConfigFile,
    'youtubeTemplateHelpWindow' | 'setYoutubeTemplateHelpWindow'
  >;
  readonly settingsContents: () => WebContents | undefined;
}

function helpBounds({control, config}: HelpWindowOptions) {
  const saved = config.youtubeTemplateHelpWindow;
  const area = screen.getDisplayMatching(saved ?? control.getBounds()).workArea;
  const minWidth = Math.min(MIN_WIDTH, area.width);
  const minHeight = Math.min(MIN_HEIGHT, area.height);
  const width = Math.min(
    area.width,
    Math.max(minWidth, saved?.width ?? DEFAULT_WIDTH),
  );
  const height = Math.min(
    area.height,
    Math.max(minHeight, saved?.height ?? DEFAULT_HEIGHT),
  );
  return {
    minWidth,
    minHeight,
    width,
    height,
    x: Math.max(
      area.x,
      Math.min(
        saved?.x ?? area.x + area.width - width,
        area.x + area.width - width,
      ),
    ),
    y: Math.max(
      area.y,
      Math.min(saved?.y ?? area.y, area.y + area.height - height),
    ),
  };
}

function createHelpWindow(options: HelpWindowOptions): BrowserWindow {
  const {mode, log, zoom, config} = options;
  const {webPreferences, ...testOptions} = windowTestOptions(mode);
  const win = new BrowserWindow({
    ...helpBounds(options),
    title: TITLE,
    frame: false,
    show: false,
    maximizable: false,
    icon: appIconPath,
    backgroundColor: '#0e0e0e',
    ...testOptions,
    webPreferences: {
      ...APP_PAGE,
      spellcheck: false,
      backgroundThrottling: false,
      ...webPreferences,
    },
  });
  win.removeMenu();
  blockNavigation(win);
  discardTestFrames(win.webContents, mode);
  zoom.attachControl(win.webContents);
  const stopConsole = logConsoleErrors(win.webContents, {
    window: 'broadcast template help',
    log,
  });
  win.once('closed', stopConsole);
  reloadAfterCrash({win, page: PAGE, label: 'broadcast template help', log});
  if (mode === 'normal') {
    const remember = (): void =>
      config.setYoutubeTemplateHelpWindow({
        ...win.getNormalBounds(),
        maximized: false,
      });
    win.on('move', remember);
    win.on('resize', remember);
    win.on('close', remember);
  }
  return win;
}

/** Owns the single non-modal help window and its open and ready signals. */
export function registerYoutubeTemplateHelp(options: HelpWindowOptions) {
  const {log, mode} = options;
  const ipc = new IpcHost(log);
  let win: BrowserWindow | null = null;
  let ready = false;

  function bringForward(current: BrowserWindow): void {
    if (mode === 'offscreen') return;
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
  }

  ipc.signal(
    windowEndpoints.openYoutubeTemplateHelp,
    ({contents, isMainFrame}) => {
      const {control} = options;
      if (
        !isMainFrame ||
        control.isDestroyed() ||
        (contents !== control.webContents &&
          contents !== options.settingsContents())
      ) {
        return;
      }
      if (win !== null) {
        if (ready) bringForward(win);
        return;
      }
      const created = createHelpWindow(options);
      win = created;
      created.webContents.on('did-start-loading', () => {
        ready = false;
      });
      created.once('closed', () => {
        win = null;
        ready = false;
      });
      startLoading(created, PAGE).catch((error: unknown) => {
        if (created.isDestroyed() || ready) return;
        log.error('Could not load broadcast template help', error);
        created.destroy();
      });
    },
  );
  ipc.signal(
    windowEndpoints.youtubeTemplateHelpReady,
    ({contents, isMainFrame}) => {
      if (!isMainFrame || ready || contents !== win?.webContents) {
        return;
      }
      ready = true;
      bringForward(win);
    },
  );
  return {
    get webContents(): WebContents | undefined {
      return win?.webContents;
    },
    dispose: (): void => {
      ipc.close();
      win?.destroy();
    },
  };
}
