import {mainStall} from '../base/mainStall';
import {OUTPUT_REVEAL_DEADLINE_MS} from '@core/output';
import {sameRect, type Rect, type Size} from '../displays/rect';
import type {FrameReadyReport} from '@core/schema/app/ipcPayloads';
import type {Logger} from '../base/log';
import {setPinnedOutputBounds} from '../base/renderers/pinnedOutputs';
import type {ShownPlacement} from './placement';
import {ANSWER_LIMIT_MS, FRAME_SILENCE_MS, HangWatch} from './health/hangWatch';
import {
  RendererRecovery,
  type RendererGoneDetails,
  type RendererState,
} from './health/rendererRecovery';
import type {OutputScreen} from './screens';
import type {WebContents} from 'electron';

/** The background color of an output window. */
export const OUTPUT_BACKGROUND = '#000000';

/** The Electron window of one output, reduced to what the output needs. */
export interface OutputWindowHandle {
  /** The page feeding this output, when it exists. */
  previewContents?(): WebContents | null;
  configure(screen: OutputScreen): void;
  prepare(bounds: Rect, kind: ShownPlacement['kind']): void;
  /** Wakes the hidden compositor for a pending frame without showing the window. */
  requestFrame(): void;
  contentSize(): Size;
  /** Changes only this window's stacking, without moving it or taking focus. */
  setAlwaysOnTop(onTop: boolean): void;
  /** Shows the window without taking focus, full screen on the monitor with these bounds. */
  showFullScreen(monitorBounds: Rect, alwaysOnTop: boolean): void;
  /** Rechecks display metrics when a full screen placement keeps its bounds. */
  refreshFullScreen?(): void;
  /** Shows the window without taking focus as a normal window, moved to the bounds when given. */
  showWindowed(bounds: Rect | null, alwaysOnTop?: boolean): void;
  /** Shows fixed-resolution capture content without minimizing or taking focus. */
  showCapture(contentBounds: Rect, alwaysOnTop?: boolean): void;
  /** Drops always on top and places the control directly above this output without focus. */
  prepareForMonitorRemoval(): void;
  /**
   * Raises the shown window above the other windows without taking focus,
   * restoring it first when it is minimized.
   */
  bringToFront(): void;
  /** Where the window is now on screen, or null while it never shows. */
  bounds(): Rect | null;
  hide(): void;
  /**
   * Loads the page again, in a new renderer process if the old one died.
   * Rejects when the page fails to load.
   */
  reload(): Promise<void>;
  /** Ends a hung renderer process, so the crash path starts it again. */
  crashRenderer(): void;
  /**
   * Asks the page's main thread for an answer. Resolves when it answers;
   * never resolves while it is stuck.
   */
  ping(): Promise<void>;
  destroy(): void;
}

/**
 * What an output window tells its owner: its renderer is gone, the operator
 * asked to close it, or its size changed.
 */
export interface OutputWindowEvents {
  readonly onRendererGone: (details: RendererGoneDetails) => void;
  /** The operator clicked the close button of a window-mode output. */
  readonly onCloseRequested: () => void;
  readonly onSizeChanged?: () => void;
  readonly onBoundsChanged?: (bounds: Rect) => void;
}

/** Makes the window handle of an output screen. */
export type CreateOutputWindowHandle = (
  screen: OutputScreen,
  events: OutputWindowEvents,
) => OutputWindowHandle;

/** The arguments of the {@link OutputWindow} constructor. */
export interface OutputWindowOptions {
  readonly screen: OutputScreen;
  readonly createHandle: CreateOutputWindowHandle;
  readonly onCloseRequested: () => void;
  readonly log: Logger;
  readonly liveVersion: () => number;
  /** Hears every change of the renderer state. */
  readonly onRendererState?: (state: RendererState) => void;
  readonly onSizeChanged?: () => void;
}

/**
 * One screen's preloaded output window. It stays hidden until the current
 * complete frame is ready, keeps it across hides, moves it when placement changes, and
 * brings its renderer back after crashes.
 */
export class OutputWindow {
  private screen: OutputScreen;
  private handle: OutputWindowHandle | null = null;
  private applied: ShownPlacement | null = null;
  private visible = false;
  private disposed = false;
  private drewSinceLoad = false;
  private startupPrepared = false;
  private readyVersion = -1;
  private readySize: Size | null = null;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private warnedRevealFallback = false;
  private wanted: ShownPlacement | null = null;
  private prepared: ShownPlacement | null = null;
  private readonly recovery: RendererRecovery;
  private readonly hangWatch = new HangWatch({
    ping: () => this.handle?.ping() ?? Promise.resolve(),
    onHung: () => this.handleHang(),
    onSilentButAnswering: () => this.reportSilence(),
  });

  constructor(private readonly options: OutputWindowOptions) {
    this.screen = options.screen;
    this.recovery = new RendererRecovery({
      screenId: options.screen.id,
      reload: () => this.reloadPage(),
      log: options.log,
      ...(options.onRendererState === undefined
        ? {}
        : {onStateChange: options.onRendererState}),
    });
  }

  get rendererState(): RendererState {
    return this.recovery.state;
  }

  previewContents(): WebContents | null {
    return this.handle?.previewContents?.() ?? null;
  }

  /** Whether this window has accepted its first complete current frame. */
  get framePrepared(): boolean {
    return !this.disposed && this.startupPrepared;
  }

  preload(placement?: ShownPlacement): void {
    if (this.disposed) return;
    this.ensureHandle();
    if (placement !== undefined && !this.visible) this.prepare(placement);
  }

  /**
   * The page reported its frame rate: it has drawn the output state since its
   * last load, and it is still drawing.
   */
  frameReported(): void {
    this.drewSinceLoad = true;
    this.recovery.pageDrawn();
    this.watchIfRunning();
  }

  frameReady(
    version: number,
    frame: Pick<FrameReadyReport, 'width' | 'height' | 'ready'>,
  ): boolean {
    if (this.disposed) return false;
    if (version === this.options.liveVersion() && frame.ready) {
      this.startupPrepared = true;
    }
    // NOTE(0913vision): Deadline reveal can precede a complete frame. Keep the
    // renderer reporting until startup preparation is actually acknowledged.
    if (this.visible) return this.startupPrepared;
    if (version !== this.options.liveVersion()) return false;
    if (!frame.ready) {
      this.handle?.requestFrame();
      return false;
    }
    this.readyVersion = version;
    this.readySize = frame;
    this.frameReported();
    if (this.wanted !== null) this.show(this.wanted);
    return this.visible;
  }

  /** 다시 시도: while the restart limit waits, an attempt starts at once. */
  retry(): void {
    this.recovery.retry();
  }

  /** Shows the window at the placement, or hides it for null. */
  update(placement: ShownPlacement | null, screen = this.screen): void {
    const changed = screen !== this.screen;
    this.screen = screen;
    if (this.disposed) return;
    this.ensureHandle();
    if (changed) this.handle?.configure(screen);
    this.wanted = placement;
    if (placement === null) this.hide();
    else this.show(placement);
  }

  prepareForMonitorRemoval(): void {
    if (this.disposed || !this.visible || this.applied?.kind !== 'fullscreen') {
      return;
    }
    this.applied = null;
    this.handle?.prepareForMonitorRemoval();
    setPinnedOutputBounds(this, null);
  }

  /** Rechecks display metrics after the monitor list has settled. */
  refreshFullScreen(): void {
    if (this.visible && this.applied?.kind === 'fullscreen') {
      this.handle?.refreshFullScreen?.();
    }
  }

  /** Raises a shown output after an operator click or 창 보기. */
  bringToFront(): void {
    if (this.disposed || !this.visible) {
      return;
    }
    this.handle?.bringToFront();
  }

  /** Where a shown capture window is now, which other windows must not cover. */
  captureArea(): Rect | null {
    if (this.disposed || !this.visible || this.applied?.kind !== 'capture') {
      return null;
    }
    return this.handle?.bounds() ?? null;
  }

  /** The actual bounds and method of a currently shown output. */
  shownPlacement(): ShownPlacement | null {
    if (this.disposed || !this.visible || this.applied === null) return null;
    const bounds = this.handle?.bounds();
    return bounds == null ? null : {...this.applied, bounds};
  }

  /** The shown output's client area in DIP, excluding native window chrome. */
  shownContentSize(): Size | null {
    if (this.disposed || !this.visible) return null;
    const size = this.handle?.contentSize();
    return size === undefined ? null : {width: size.width, height: size.height};
  }

  dispose(): void {
    const finish = mainStall.busy('output close');
    try {
      if (this.disposed) return;
      this.disposed = true;
      this.hangWatch.stop();
      this.recovery.dispose();
      this.cancelReveal();
      this.handle?.destroy();
      this.handle = null;
      setPinnedOutputBounds(this, null);
    } finally {
      finish();
    }
  }

  private show(placement: ShownPlacement): void {
    const finish = mainStall.busy('output open');
    try {
      const handle = this.ensureHandle();
      if (!this.visible) {
        this.recovery.resume();
        this.prepare(placement);
        const size = handle.contentSize();
        if (
          this.readyVersion !== this.options.liveVersion() ||
          this.readySize?.width !== size.width ||
          this.readySize.height !== size.height
        ) {
          this.waitToReveal();
          return;
        }
        this.reveal(placement);
        return;
      } else if (this.changes(placement)) {
        this.place(handle, placement);
      } else if (!!this.applied?.alwaysOnTop !== !!placement.alwaysOnTop) {
        if (placement.alwaysOnTop) this.protectPinnedOutput(placement);
        handle.setAlwaysOnTop(placement.alwaysOnTop ?? false);
      }
      this.applied = placement;
      this.protectPinnedOutput(placement);
    } finally {
      finish();
    }
  }

  private prepare(placement: ShownPlacement): void {
    if (this.keepsOperatorBounds(placement)) return;
    if (
      this.prepared?.kind === placement.kind &&
      sameRect(this.prepared.bounds, placement.bounds)
    ) {
      return;
    }
    this.ensureHandle().prepare(placement.bounds, placement.kind);
    this.prepared = placement;
  }

  private reveal(placement: ShownPlacement): void {
    this.cancelReveal();
    this.place(this.ensureHandle(), placement);
    this.applied = placement;
    this.visible = true;
    this.protectPinnedOutput(placement);
    this.options.onSizeChanged?.();
    this.watchIfRunning();
  }

  private waitToReveal(): void {
    if (this.revealTimer !== null) return;
    this.revealTimer = setTimeout(() => {
      this.revealTimer = null;
      if (this.disposed || this.visible || this.wanted === null) return;
      if (!this.warnedRevealFallback) {
        this.warnedRevealFallback = true;
        this.options.log.warn(
          'output frame preparation timed out; revealing the drawn frame',
          {screen: this.screen.id},
        );
      }
      try {
        this.reveal(this.wanted);
      } catch (error) {
        this.options.log.error(
          'could not reveal an output at its frame deadline',
          error,
        );
      }
    }, OUTPUT_REVEAL_DEADLINE_MS);
  }

  private cancelReveal(): void {
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    this.revealTimer = null;
  }

  private watchIfRunning(): void {
    // NOTE(0913vision): Only a page that has drawn since its last load is
    // watched. A page that hasn't drawn yet is loading, and the recovery's
    // draw limit covers a reload.
    if (!this.visible || !this.drewSinceLoad) return;
    if (this.recovery.state !== 'running') return;
    this.hangWatch.beat();
  }

  private changes(placement: ShownPlacement): boolean {
    if (placement.kind === 'capture') {
      return (
        this.applied?.kind !== 'capture' ||
        !sameRect(this.applied.bounds, placement.bounds)
      );
    }
    if (placement.kind === 'window') {
      return (
        this.applied?.kind !== 'window' ||
        (placement.reason !== 'method' &&
          (this.applied.reason !== placement.reason ||
            !sameRect(this.applied.bounds, placement.bounds)))
      );
    }
    return (
      this.applied?.kind !== 'fullscreen' ||
      !sameRect(this.applied.bounds, placement.bounds)
    );
  }

  private place(handle: OutputWindowHandle, placement: ShownPlacement): void {
    if (placement.alwaysOnTop) {
      this.protectPinnedOutput(placement, placement.bounds);
    }
    if (placement.kind === 'capture') {
      handle.showCapture(placement.bounds, placement.alwaysOnTop ?? false);
      return;
    }
    if (placement.kind === 'fullscreen') {
      handle.showFullScreen(placement.bounds, placement.alwaysOnTop);
      return;
    }
    // NOTE(0913vision): Normal windows keep an operator's placement. A lost
    // monitor fallback follows later work-area changes as Windows settles.
    if (placement.reason !== 'method') handle.prepareForMonitorRemoval();
    handle.showWindowed(
      this.keepsOperatorBounds(placement) ? null : placement.bounds,
      placement.alwaysOnTop ?? false,
    );
  }

  private keepsOperatorBounds(placement: ShownPlacement): boolean {
    const previous = this.applied;
    return (
      placement.kind === 'window' &&
      previous?.kind === 'window' &&
      (placement.reason === 'method' ||
        (previous.reason === placement.reason &&
          sameRect(previous.bounds, placement.bounds)))
    );
  }

  private hide(): void {
    const finish = mainStall.busy('output close');
    try {
      this.cancelReveal();
      if (!this.visible || this.handle === null) return;
      this.handle.hide();
      this.visible = false;
      setPinnedOutputBounds(this, null);
      this.options.onSizeChanged?.();
      this.hangWatch.stop();
    } finally {
      finish();
    }
  }

  private reloadPage(): Promise<void> {
    return this.handle?.reload() ?? Promise.resolve();
  }

  private ensureHandle(): OutputWindowHandle {
    if (this.handle !== null) return this.handle;
    const handle = this.options.createHandle(this.screen, {
      onRendererGone: details => {
        this.drewSinceLoad = false;
        this.readyVersion = -1;
        this.hangWatch.pageReplaced();
        if (!this.disposed) this.recovery.crashed(details);
      },
      onCloseRequested: this.options.onCloseRequested,
      onSizeChanged: () => this.options.onSizeChanged?.(),
      onBoundsChanged: bounds => {
        if (this.visible && this.applied !== null) {
          this.protectPinnedOutput(this.applied, bounds);
        }
      },
    });
    this.handle = handle;
    return handle;
  }

  private protectPinnedOutput(placement: ShownPlacement, bounds?: Rect): void {
    if (process.platform !== 'win32') return;
    setPinnedOutputBounds(
      this,
      placement.alwaysOnTop
        ? (bounds ?? this.handle?.bounds() ?? placement.bounds)
        : null,
    );
  }

  private reportSilence(): void {
    this.options.log.warn('output window answers but reports no frames', {
      screen: this.options.screen.id,
      silentForMs: FRAME_SILENCE_MS,
    });
  }

  private handleHang(): void {
    this.options.log.error(
      'output window stopped drawing and answering; restarting its renderer',
      {
        screen: this.options.screen.id,
        silentForMs: FRAME_SILENCE_MS + ANSWER_LIMIT_MS,
      },
    );
    this.handle?.crashRenderer();
    // NOTE(0913vision): A renderer that survives the forced crash sends no
    // render-process-gone, so the watch tries again after another timeout.
    this.hangWatch.beat();
  }
}
