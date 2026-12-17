import {BrowserWindow, screen as displays} from 'electron';
import {singleLineName} from '@core/common/singleLineName';
import {
  centeredRect,
  sameRect,
  type Rect,
  type Size,
} from '../../displays/rect';
import {appIconPath} from '../../base/renderers/appIcon';
import type {Logger} from '../../base/log';
import {logWindowResponsiveness} from '../../base/renderers/responsiveness';
import {
  blockNavigation,
  loadPage,
  startLoading,
  type PageRequest,
} from '../../base/renderers/page';
import {APP_PAGE} from '../../base/renderers/pagePreferences';
import {
  discardTestFrames,
  windowTestOptions,
  type WindowMode,
} from '../../base/renderers/windowMode';
import {CHROMA_KEY_COLOR} from '@core/screens';
import {
  type OutputWindowEvents,
  type OutputWindowHandle,
  OUTPUT_BACKGROUND,
} from '../outputWindow';
import type {OutputScreen} from '../screens';
import {OnTopKeeper} from './onTopKeeper';
import {captureContentWithFrame} from '../placement';
import {WindowPlacement} from './windowPlacement';
import {forwardOutputKeys, type OutputKeyControl} from './outputKeys';
import {
  watchPlaybackProblems,
  type PlaybackProblemBoard,
} from '../health/playbackProblems';

// NOTE(0913vision): The design token `chroma` spells the same green in lower
// case, and a test pins the window color to the token. If the token is ever
// written in upper case, drop this `toLowerCase()` and that test's token lookup
// together.
const CAPTURE_BACKGROUND = CHROMA_KEY_COLOR.toLowerCase();
const PING_SCRIPT = '0';
const WINDOW_ASPECT_RATIO = 16 / 9;

function halfOf({width, height}: Rect): Size {
  return {width: Math.round(width / 2), height: Math.round(height / 2)};
}

/** What an Electron output window needs besides its screen and events. */
export interface ElectronOutputWindowOptions {
  readonly playbackProblems?: PlaybackProblemBoard;
  readonly log: Logger;
  readonly mode: WindowMode;
  readonly control: Pick<BrowserWindow, 'isDestroyed' | 'moveAbove'> &
    OutputKeyControl;
}

function createBrowserWindow(
  screen: OutputScreen,
  mode: WindowMode,
): BrowserWindow {
  const {webPreferences: testPreferences, ...testOptions} =
    windowTestOptions(mode);
  return new BrowserWindow({
    show: false,
    paintWhenInitiallyHidden: true,
    focusable: true,
    title: singleLineName(screen.name),
    icon: appIconPath,
    backgroundColor:
      screen.method === 'capture' ? CAPTURE_BACKGROUND : OUTPUT_BACKGROUND,
    minimizable: screen.method !== 'capture',
    maximizable: screen.method !== 'capture',
    resizable: screen.method !== 'capture',
    ...testOptions,
    webPreferences: {
      ...APP_PAGE,
      spellcheck: false,
      // NOTE(0913vision): An output keeps drawing at full rate even when
      // Windows reports it as covered or in the background.
      backgroundThrottling: false,
      ...testPreferences,
      ...(mode === 'offscreen' && process.env['LLP_TEST_PREVIEW_BITMAP'] === '1'
        ? {offscreen: true}
        : {}),
    },
  });
}

function enterFullScreen(win: BrowserWindow, monitorBounds: Rect): void {
  if (win.isFullScreen() && sameRect(win.getBounds(), monitorBounds)) return;
  if (win.isFullScreen()) win.setFullScreen(false);
  // NOTE(0913vision): Windows makes a window full screen on the monitor it
  // overlaps most. A smaller window in the middle of the monitor stays on it
  // even when setBounds sizes it wrong across monitors with different scale
  // factors.
  if (!sameRect(win.getContentBounds(), monitorBounds)) {
    win.setBounds(centeredRect(monitorBounds, halfOf(monitorBounds)));
  }
  win.setFullScreen(true);
}

function listen(
  win: BrowserWindow,
  events: OutputWindowEvents,
  {log, screenId}: {readonly log: Logger; readonly screenId: string},
): () => void {
  win.on('close', event => {
    event.preventDefault();
    // NOTE(0913vision): A full screen output has no close button, so a close
    // there is not the operator's: Windows or another program sent it (a
    // presenter window vanished that way at a monitor dropout, church Nov 25).
    // Only a window placement turns the output off.
    if (win.isFullScreen()) {
      log.warn('output window close request ignored in full screen', {
        screen: screenId,
      });
      return;
    }
    events.onCloseRequested();
  });
  win.on('page-title-updated', event => event.preventDefault());
  const onResize = (): void => events.onSizeChanged?.();
  win.on('resize', onResize);
  const reportBounds = (): void => events.onBoundsChanged?.(win.getBounds());
  win.on('move', reportBounds);
  win.on('resize', reportBounds);
  win.webContents.on('render-process-gone', (_event, {reason, exitCode}) =>
    events.onRendererGone({reason, exitCode}),
  );
  return () => {
    win.removeListener('resize', onResize);
    win.removeListener('move', reportBounds);
    win.removeListener('resize', reportBounds);
  };
}

type OutputPresentation = Pick<
  OutputWindowHandle,
  | 'showFullScreen'
  | 'showWindowed'
  | 'showCapture'
  | 'prepareForMonitorRemoval'
  | 'bringToFront'
  | 'bounds'
  | 'hide'
  | 'setAlwaysOnTop'
> & {readonly dispose: () => void};

function presentOnScreen(
  win: BrowserWindow,
  {control, log}: ElectronOutputWindowOptions,
): OutputPresentation {
  const placement = new WindowPlacement(win, log);
  const onTop = new OnTopKeeper(win, log);
  let unplacedBounds: Rect | null = null;
  let wantedOnTop = false;
  let demoted = false;
  const setAlwaysOnTop = (on: boolean): void => {
    demoted = false;
    wantedOnTop = on;
    onTop.set(on);
  };
  const raise = (): void => {
    if (win.isMinimized()) win.showInactive();
    else if (!win.isVisible()) return;
    win.moveTop();
  };
  const showOnce = (): void => {
    if (win.isVisible()) return;
    win.showInactive();
    win.moveTop();
  };
  const orderWindow = (): void => {
    onTop.set(wantedOnTop);
    if (demoted && !control.isDestroyed()) {
      control.moveAbove(win.getMediaSourceId());
    }
  };
  const placeBehindControl = (): void => {
    placement.cancel();
    setAlwaysOnTop(false);
    demoted = true;
    if (!control.isDestroyed()) control.moveAbove(win.getMediaSourceId());
  };
  const profile = (method: 'window' | 'capture') => {
    const normal = method === 'window';
    win.setBackgroundColor(normal ? OUTPUT_BACKGROUND : CAPTURE_BACKGROUND);
    win.setMinimizable(normal);
    win.setMaximizable(normal);
    win.setResizable(normal);
  };
  return {
    setAlwaysOnTop,
    showFullScreen: (monitorBounds, alwaysOnTop) => {
      unplacedBounds = null;
      demoted = false;
      wantedOnTop = alwaysOnTop;
      const place = () => {
        profile('window');
        win.setAspectRatio(0);
        if (process.platform === 'win32') win.setFocusable(false);
        win.setSkipTaskbar(true);
        // NOTE(0913vision): The keeper lets go while Windows moves the window
        // into full screen, so a level change mid-move is no loss.
        onTop.release();
        enterFullScreen(win, monitorBounds);
        orderWindow();
        showOnce();
        win.setSkipTaskbar(true);
      };
      placement.fullscreen(place);
    },
    showWindowed: (bounds, alwaysOnTop = false) => {
      if (alwaysOnTop) demoted = false;
      wantedOnTop = alwaysOnTop;
      if (bounds !== null) unplacedBounds = bounds;
      const place = () => {
        profile('window');
        win.setAspectRatio(WINDOW_ASPECT_RATIO);
        win.setFocusable(true);
        win.setSkipTaskbar(false);
        const wantedBounds = unplacedBounds;
        if (wantedBounds !== null) {
          win.setContentBounds(wantedBounds);
          placement.verifyContentBounds(wantedBounds, orderWindow, () => {
            demoted = false;
          });
        }
        unplacedBounds = null;
        showOnce();
        win.setSkipTaskbar(false);
        orderWindow();
        if (wantedBounds === null) demoted = false;
      };
      onTop.set(false);
      placement.windowed(place);
    },
    showCapture: (bounds, alwaysOnTop = false) => {
      unplacedBounds = null;
      demoted = false;
      wantedOnTop = alwaysOnTop;
      onTop.set(false);
      placement.windowed(() => {
        profile('capture');
        win.setAspectRatio(0);
        win.setFocusable(true);
        win.setSkipTaskbar(false);
        win.setContentBounds(bounds);
        placement.verifyContentBounds(bounds, orderWindow);
        showOnce();
        win.setSkipTaskbar(false);
        orderWindow();
      });
    },
    prepareForMonitorRemoval: placeBehindControl,
    bounds: () => (win.isDestroyed() ? null : win.getBounds()),
    bringToFront: () => {
      demoted = false;
      raise();
    },
    hide: () => {
      demoted = false;
      placement.cancel();
      onTop.release();
      win.hide();
    },
    dispose: () => {
      unplacedBounds = null;
      placement.dispose();
      onTop.dispose();
    },
  };
}

function presentOffscreen(win: BrowserWindow): OutputPresentation {
  // NOTE(0913vision): An offscreen window takes the size it would have on
  // screen, so its page lays out the same, but it never shows, takes focus,
  // goes full screen, or stays on top.
  return {
    setAlwaysOnTop: () => undefined,
    showFullScreen: monitorBounds => {
      win.setAspectRatio(0);
      win.setContentBounds(monitorBounds);
    },
    showWindowed: bounds => {
      win.setAspectRatio(WINDOW_ASPECT_RATIO);
      if (bounds !== null) win.setContentBounds(bounds);
    },
    showCapture: bounds => {
      win.setAspectRatio(0);
      win.setContentBounds(bounds);
    },
    prepareForMonitorRemoval: () => undefined,
    bounds: () => (win.isDestroyed() ? null : win.getBounds()),
    bringToFront: () => undefined,
    hide: () => undefined,
    dispose: () => undefined,
  };
}

function presentationFor(
  win: BrowserWindow,
  options: ElectronOutputWindowOptions,
): OutputPresentation {
  switch (options.mode) {
    case 'normal':
      return presentOnScreen(win, options);
    case 'offscreen':
      return presentOffscreen(win);
  }
}

/**
 * Creates the hidden Electron window of one output and loads the output page
 * for its screen. It is a framed window that goes full screen, so moving
 * between full screen and window mode never reloads the page. Its close
 * button only reports the request; `destroy` closes it. In `offscreen` mode
 * it never appears, but its page still gets the size of its placement.
 */
export function createElectronOutputWindow(
  screen: OutputScreen,
  events: OutputWindowEvents,
  options: ElectronOutputWindowOptions,
): OutputWindowHandle {
  const {log, mode} = options;
  const win = createBrowserWindow(screen, mode);
  logWindowResponsiveness(win, `output ${screen.id}`, log);
  let nativeFrame = {outer: win.getBounds(), content: win.getContentBounds()};
  const fitCapture = (bounds: Rect): Rect => {
    if (!win.isFullScreen()) {
      nativeFrame = {outer: win.getBounds(), content: win.getContentBounds()};
    }
    const area = displays.getDisplayMatching(bounds).workArea;
    return captureContentWithFrame(area, bounds, nativeFrame);
  };
  let windowLogged = false;
  let framePending = false;
  let frameFailureReported = false;
  let frameUnavailableReported = false;
  discardTestFrames(win.webContents, mode);
  const page: PageRequest = {name: 'output', query: {screen: screen.id}};
  const releaseProblems =
    options.playbackProblems === undefined
      ? undefined
      : watchPlaybackProblems(options.playbackProblems, win.webContents, {
          source: screen.id,
          name: () => win.getTitle(),
          retry: () => win.webContents.reload(),
        });
  win.removeMenu();
  blockNavigation(win);
  const releaseSize = listen(win, events, {log, screenId: screen.id});
  loadPage(win, page, log);
  const releaseKeys = forwardOutputKeys(win.webContents, options.control, log);
  const {dispose: releasePresentation, ...presentation} = presentationFor(
    win,
    options,
  );
  const dispose = (): void => {
    releaseProblems?.();
    releaseSize();
    releaseKeys();
    releasePresentation();
  };
  win.once('closed', dispose);
  return {
    ...presentation,
    previewContents: () => (win.isDestroyed() ? null : win.webContents),
    showWindowed: (bounds, alwaysOnTop) => {
      presentation.showWindowed(bounds, alwaysOnTop);
      if (!windowLogged) {
        log.info('output window content bounds', {
          screen: screen.id,
          ...(bounds ?? win.getContentBounds()),
        });
        windowLogged = true;
      }
    },
    hide: () => {
      windowLogged = false;
      presentation.hide();
    },
    showFullScreen: (bounds, alwaysOnTop) => {
      windowLogged = false;
      presentation.showFullScreen(bounds, alwaysOnTop);
    },
    showCapture: (bounds, alwaysOnTop) => {
      windowLogged = false;
      const fitted = fitCapture(bounds);
      log.info('capture window bounds', {screen: screen.id, ...fitted});
      presentation.showCapture(fitted, alwaysOnTop);
    },
    configure: screen => win.setTitle(singleLineName(screen.name)),
    prepare: (bounds, kind) => {
      if (mode === 'normal' && kind === 'fullscreen') {
        if (process.platform === 'win32') win.setFocusable(false);
        win.setSkipTaskbar(true);
      }
      win.setAspectRatio(kind === 'window' ? WINDOW_ASPECT_RATIO : 0);
      win.setContentBounds(kind === 'capture' ? fitCapture(bounds) : bounds);
      // NOTE(0913vision): The first reveal must paint after native fullscreen
      // setup, just like a window that stayed fullscreen across later hides.
      if (
        mode === 'normal' &&
        process.platform === 'win32' &&
        kind === 'fullscreen' &&
        !win.isFullScreen()
      ) {
        enterFullScreen(win, bounds);
      }
    },
    contentSize: () => win.getContentBounds(),
    requestFrame: () => {
      if (
        mode !== 'normal' ||
        framePending ||
        win.isDestroyed() ||
        win.isVisible()
      ) {
        return;
      }
      framePending = true;
      // NOTE(0913vision): A native hidden window can paint at 1 fps despite
      // backgroundThrottling:false. A one-pixel capture wakes its compositor
      // without showing the window; the renderer still confirms the full frame.
      void win.webContents
        .capturePage({x: 0, y: 0, width: 1, height: 1})
        .catch((error: unknown) => {
          if (win.isDestroyed()) return;
          if (error instanceof Error && error.message === 'UnknownVizError') {
            if (!frameUnavailableReported) {
              frameUnavailableReported = true;
              log.info('hidden output compositor is not ready; retrying');
            }
            return;
          }
          if (frameFailureReported) return;
          frameFailureReported = true;
          log.error('could not prepare a hidden output frame', error);
        })
        .finally(() => {
          framePending = false;
        });
    },
    reload: () => startLoading(win, page),
    crashRenderer: () => {
      if (!win.isDestroyed()) win.webContents.forcefullyCrashRenderer();
    },
    ping: async () => {
      await win.webContents.executeJavaScript(PING_SCRIPT);
    },
    destroy: () => {
      win.removeListener('closed', dispose);
      dispose();
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
