import {THEME_CANVAS} from '@core/schema/screens/screens';
import {singleLineName} from '@core/common/singleLineName';
import {BrowserWindow, type WebContents} from 'electron';
import type {Rect, Size} from '../../displays/rect';
import {
  blockNavigation,
  startLoading,
  type PageRequest,
} from '../../base/renderers/page';
import {offscreenWindowOptions} from '../../base/renderers/windowMode';
import {APP_PAGE} from '../../base/renderers/pagePreferences';
import {
  watchPlaybackProblems,
  type PlaybackProblemBoard,
} from '../health/playbackProblems';
import {type OutputWindowEvents, OUTPUT_BACKGROUND} from '../outputWindow';
import type {OutputScreen} from '../screens';
import type {PageTexture} from './presenterFrames';

const DEFAULT_SIZE: Size = THEME_CANVAS;
const PING_SCRIPT = '0';
/** The most frames a second Chromium paints a page. */
const MAX_FRAME_RATE = 240;

/** Only the replacement renderer can release its first settled picture. */
const awaitingReady = new WeakMap<WebContents, () => void>();

export function presenterPageReady(
  contents: WebContents,
  ready: boolean,
  shown: boolean,
): boolean {
  const release = awaitingReady.get(contents);
  if (release === undefined) return shown;
  // NOTE(0913vision): The monitor still shows the old picture. Acknowledging
  // that visibility on the first incomplete report stops the new page polling.
  if (!ready) return false;
  release();
  return shown;
}

/** How the page has painted, for the log when its presenter gets no picture. */
export interface PagePaints {
  /** Paints with a shared texture, the only ones a presenter can show. */
  readonly textured: number;
  /** Paints without a texture, which the presenter never gets. */
  readonly bare: number;
  /** Milliseconds since the last paint with a texture, or null before one. */
  readonly sinceTextured: number | null;
}

/** What the page of a presenter tells and reads from outside. */
export interface PresenterPageOptions {
  readonly events: OutputWindowEvents;
  /** Software-rendered Electron checks can read bitmap paints directly. */
  readonly offscreen?: {
    readonly useSharedTexture: boolean;
    readonly deviceScaleFactor: number;
  };
  readonly playbackProblems: PlaybackProblemBoard | undefined;
  /** The name of the screen now, for its playback problems. */
  readonly name: () => string;
}

/**
 * The output page of one screen, drawn offscreen into shared textures that
 * its presenter shows. It never shows a window of its own.
 */
export class PresenterPage {
  private readonly win: BrowserWindow;
  private readonly request: PageRequest;
  private readonly releaseProblems: (() => void) | undefined;
  private textured = 0;
  private bare = 0;
  private lastTexturedAt: number | null = null;

  constructor(
    screen: OutputScreen,
    {
      events,
      playbackProblems,
      name,
      offscreen = {useSharedTexture: true, deviceScaleFactor: 1},
    }: PresenterPageOptions,
  ) {
    const size = screen.resolution ?? DEFAULT_SIZE;
    this.win = new BrowserWindow({
      ...offscreenWindowOptions(),
      width: size.width,
      height: size.height,
      useContentSize: true,
      backgroundColor: OUTPUT_BACKGROUND,
      webPreferences: {
        ...APP_PAGE,
        backgroundThrottling: false,
        offscreen,
      },
    });
    this.request = {
      name: 'output',
      query: {screen: screen.id, presenter: '1'},
    };
    blockNavigation(this.win);
    this.win.on('page-title-updated', event => event.preventDefault());
    this.win.webContents.on('render-process-gone', (_event, details) =>
      events.onRendererGone(details),
    );
    this.releaseProblems =
      playbackProblems === undefined
        ? undefined
        : watchPlaybackProblems(playbackProblems, this.win.webContents, {
            source: screen.id,
            name,
            retry: () => this.win.webContents.reload(),
          });
  }

  /** Wait for the current live picture before sending a replacement's paints. */
  waitForLivePicture(): void {
    const contents = this.win.webContents;
    awaitingReady.set(contents, () => {
      awaitingReady.delete(contents);
      this.repaint();
    });
  }

  canPresent(): boolean {
    return !this.win.isDestroyed() && !awaitingReady.has(this.win.webContents);
  }

  /** Hands each frame the page paints to `paint`. */
  onPaint(paint: (texture: PageTexture, size: Size) => void): void {
    this.win.webContents.on('paint', event => {
      const texture = event.texture;
      if (!texture) {
        this.bare += 1;
        return;
      }
      this.textured += 1;
      this.lastTexturedAt = performance.now();
      paint(texture, texture.textureInfo.visibleRect);
    });
  }

  paints(): PagePaints {
    return {
      textured: this.textured,
      bare: this.bare,
      sinceTextured:
        this.lastTexturedAt === null
          ? null
          : Math.round(performance.now() - this.lastTexturedAt),
    };
  }

  /** Loads the page; `failed` is told when it cannot. */
  load(failed: (error: unknown) => void): void {
    void this.reload().catch(failed);
  }

  reload(): Promise<void> {
    return startLoading(this.win, this.request);
  }

  /**
   * Has the page paint a full frame again. invalidate() can paint a bitmap
   * without a texture in shared texture mode; restarting the painting gives a
   * full texture frame.
   */
  repaint(): void {
    if (this.win.isDestroyed()) return;
    this.win.webContents.stopPainting();
    this.win.webContents.startPainting();
  }

  /** Draws the page at the size of `bounds`, `hz` frames a second. */
  fit(bounds: Rect, hz: number): Size {
    const {width, height} = bounds;
    this.resize({width, height});
    this.win.webContents.setFrameRate(
      Math.min(MAX_FRAME_RATE, Math.max(1, hz)),
    );
    return {width, height};
  }

  private resize({width, height}: Size): void {
    this.win.setSize(width, height);
    this.win.setContentSize(width, height);
  }

  /** Restore both sizes and compensate for a residual native frame offset. */
  correctSize(expected: Size, painted: Size, previous: Size | null): void {
    const content = this.contentSize();
    this.resize(expected);
    if (
      previous?.width === painted.width &&
      previous.height === painted.height &&
      content.width === expected.width &&
      content.height === expected.height
    ) {
      const width = expected.width + (expected.width - painted.width);
      const height = expected.height + (expected.height - painted.height);
      if (width > 0 && height > 0) this.resize({width, height});
    }
    this.repaint();
  }

  windowSize(): Size {
    const [width, height] = this.win.getSize();
    return {width: width ?? 0, height: height ?? 0};
  }

  contents(): WebContents | null {
    return this.win.isDestroyed() ? null : this.win.webContents;
  }

  contentSize(): Size {
    const {width, height} = this.win.getContentBounds();
    return {width, height};
  }

  setTitle(title: string): void {
    this.win.setTitle(singleLineName(title));
  }

  crash(): void {
    if (!this.win.isDestroyed()) this.win.webContents.forcefullyCrashRenderer();
  }

  async ping(): Promise<void> {
    await this.win.webContents.executeJavaScript(PING_SCRIPT);
  }

  destroy(): void {
    this.releaseProblems?.();
    if (this.win.isDestroyed()) return;
    awaitingReady.delete(this.win.webContents);
    this.win.destroy();
  }
}
