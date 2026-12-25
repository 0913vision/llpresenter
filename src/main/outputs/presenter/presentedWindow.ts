import {THEME_CANVAS} from '@core/schema/screens/screens';
import type {Rect, Size} from '../../displays/rect';
import type {Logger} from '../../base/log';
import type {OutputWindowEvents, OutputWindowHandle} from '../outputWindow';
import type {OutputScreen} from '../screens';
import type {PlaybackProblemBoard} from '../health/playbackProblems';
import {createPresenterPart, type PresenterPart} from './presenterPart';

const DEFAULT_SIZE: Size = THEME_CANVAS;
const PRESENTER_RETRY_MS = 10_000;

/**
 * What a presented window uses: the log, the optional playback problem board,
 * and the maker of the ordinary output window.
 */
export interface PresentedWindowOptions {
  readonly log: Logger;
  readonly playbackProblems?: PlaybackProblemBoard;
  /** The ordinary output window, for window and capture placements and as the fallback. */
  readonly window: () => OutputWindowHandle;
}

/**
 * The output of one screen. In full screen it is drawn by a presenter at the
 * monitor's refresh; in window and capture placements, or when the presenter
 * cannot run, it is the ordinary Electron output window. A full screen
 * fallback stays visible during one timed retry.
 */
export function createPresentedOutputWindow(
  screen: OutputScreen,
  events: OutputWindowEvents,
  options: PresentedWindowOptions,
): OutputWindowHandle {
  let current = screen;
  let window: OutputWindowHandle | null = null;
  let presenter: PresenterPart | null = null;
  let failed = false;
  let retried = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFullScreen: {bounds: Rect; onTop: boolean} | null = null;
  const closePresenter = (): void => {
    presenter?.destroy();
    presenter = null;
  };
  const closeWindow = (): void => {
    window?.destroy();
    window = null;
  };
  const ensureWindow = (): OutputWindowHandle => {
    if (window !== null) return window;
    window = options.window();
    window.configure(current);
    return window;
  };
  const fallBack = (reason: unknown): void => {
    const alreadyShowingFallback = failed;
    failed = true;
    options.log.warn('output presenter unavailable; using the output window', {
      screen: current.id,
      reason: String(reason),
    });
    closePresenter();
    if (lastFullScreen === null || alreadyShowingFallback) return;
    const handle = ensureWindow();
    handle.prepare(lastFullScreen.bounds, 'fullscreen');
    handle.showFullScreen(lastFullScreen.bounds, lastFullScreen.onTop);
    scheduleRetry();
  };
  const ensurePresenter = (): PresenterPart => {
    if (presenter !== null) return presenter;
    if (!failed) closeWindow();
    const part = createPresenterPart(
      current,
      {
        ...events,
        onRendererGone: details => {
          if (failed) fallBack(details.reason);
          else events.onRendererGone(details);
        },
      },
      {
        log: options.log,
        playbackProblems: options.playbackProblems,
        fail: fallBack,
        picture: () => {
          if (!failed) return;
          failed = false;
          closeWindow();
        },
      },
    );
    presenter = part;
    return part;
  };
  function scheduleRetry(): void {
    if (retried || retryTimer !== null) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (lastFullScreen === null) return;
      retried = true;
      try {
        ensurePresenter().show(lastFullScreen.bounds, lastFullScreen.onTop);
      } catch (error) {
        fallBack(error);
      }
    }, PRESENTER_RETRY_MS);
  }
  const leaveFullScreen = (): void => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
    lastFullScreen = null;
    failed = false;
    retried = false;
  };
  const active = (): OutputWindowHandle | PresenterPart | null =>
    window ?? presenter;
  return {
    previewContents: () => active()?.previewContents?.() ?? null,
    configure: next => {
      current = next;
      window?.configure(next);
      presenter?.configure(next);
    },
    prepare: (bounds, kind) => {
      if (kind === 'fullscreen' && !failed) {
        ensurePresenter().prepare(bounds);
        return;
      }
      closePresenter();
      ensureWindow().prepare(bounds, kind);
    },
    requestFrame: () => window?.requestFrame(),
    contentSize: () =>
      active()?.contentSize() ?? current.resolution ?? DEFAULT_SIZE,
    setAlwaysOnTop: onTop => {
      if (lastFullScreen !== null) lastFullScreen.onTop = onTop;
      presenter?.setOnTop(onTop);
      window?.setAlwaysOnTop(onTop);
    },
    showFullScreen: (bounds, onTop) => {
      lastFullScreen = {bounds, onTop};
      if (!failed) {
        ensurePresenter().show(bounds, onTop);
        return;
      }
      ensureWindow().showFullScreen(bounds, onTop);
      presenter?.show(bounds, onTop);
      scheduleRetry();
    },
    refreshFullScreen: () => {
      try {
        presenter?.refresh();
      } catch (error) {
        fallBack(error);
      }
    },
    showWindowed: (bounds, onTop) => {
      leaveFullScreen();
      closePresenter();
      ensureWindow().showWindowed(bounds, onTop);
    },
    showCapture: (bounds, onTop) => {
      leaveFullScreen();
      closePresenter();
      ensureWindow().showCapture(bounds, onTop);
    },
    prepareForMonitorRemoval: () => {
      leaveFullScreen();
      closePresenter();
      window?.prepareForMonitorRemoval();
    },
    bringToFront: () => {
      if (presenter !== null && lastFullScreen !== null) {
        presenter.setOnTop(lastFullScreen.onTop);
      } else window?.bringToFront();
    },
    bounds: () => active()?.bounds() ?? null,
    hide: () => {
      if (failed || presenter?.rebuilding) closePresenter();
      leaveFullScreen();
      presenter?.hide();
      window?.hide();
    },
    reload: () => active()?.reload() ?? Promise.resolve(),
    crashRenderer: () => active()?.crashRenderer(),
    ping: () => active()?.ping() ?? Promise.resolve(),
    destroy: () => {
      leaveFullScreen();
      closePresenter();
      closeWindow();
    },
  };
}
