import {screen as displays, type WebContents} from 'electron';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import type {Rect, Size} from '../../displays/rect';
import type {Logger} from '../../base/log';
import type {OutputWindowEvents} from '../outputWindow';
import type {OutputScreen} from '../screens';
import type {PlaybackProblemBoard} from '../health/playbackProblems';
import {
  PRESENTER_STALL_MS,
  PresenterFrames,
  type PageTexture,
} from './presenterFrames';
import {PresenterMirror} from './presenterMirror';
import {PresenterPage} from './presenterPage';
import {PresenterProcess, type PresenterMessage} from './presenterProcess';

const UTILITY_TIMEOUT_MS = 5000;
const FIRST_PICTURE_TIMEOUT_MS = 5000;
const DEFAULT_REFRESH_HZ = 60;
const SIZE_CORRECTION_INTERVAL_MS = 250;
const SIZE_FAILURE_MS = 2000;
const CHANGE_SILENCE_MS = 1500;
const REPAINT_TIMEOUT_MS = 1000;

// NOTE(0913vision): Chromium paces every window by the primary display's
// vblank on Windows. A full screen output on a monitor with another refresh
// rate therefore shows its frames unevenly, and a moving wipe edge reads as a
// band. Full screen outputs draw their page offscreen and hand each frame to a
// presenter window on the monitor, which shows it at that monitor's own
// refresh and blends slide transitions there.

/** Hands a slide transition of one screen's page to its presenter. */
const transitionTargets = new Map<string, (effect: SlideTransition) => void>();

/** Ends the transition `screenId` is in and starts this one, unless it's a cut. */
export function presentTransition(
  screenId: string,
  effect: SlideTransition,
): void {
  transitionTargets.get(screenId)?.(effect);
}

/** One screen's page drawn offscreen and shown by its presenter process. */
export interface PresenterPart {
  previewContents(): WebContents | null;
  prepare(bounds: Rect): void;
  show(bounds: Rect, onTop: boolean): void;
  refresh(): void;
  setOnTop(onTop: boolean): void;
  hide(): void;
  contentSize(): Size;
  bounds(): Rect | null;
  configure(screen: OutputScreen): void;
  reload(): Promise<void>;
  crashRenderer(): void;
  ping(): Promise<void>;
  destroy(): void;
}

/** What a presenter part uses from outside. */
export interface PresenterPartOptions {
  readonly log: Logger;
  readonly playbackProblems: PlaybackProblemBoard | undefined;
  /** It cannot go on; the screen falls back to its output window. */
  readonly fail: (reason: unknown) => void;
  /** The first fresh frame of the current show has reached the swap chain. */
  readonly picture: () => void;
}

/**
 * The presenter of one screen: its page drawn offscreen, the frames on their
 * way, and the presenter process that shows them on the monitor. `fail` runs
 * when it cannot go on, and the screen falls back to its output window.
 */
export function createPresenterPart(
  screen: OutputScreen,
  events: OutputWindowEvents,
  options: PresenterPartOptions,
): PresenterPart {
  return new Presenter(screen, events, options);
}

/** One time limit at a time; when it runs out, the presenter cannot go on. */
class Deadline {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly ranOut: (reason: string) => void) {}

  get running(): boolean {
    return this.timer !== null;
  }

  start(ms: number, reason: string): void {
    this.stop();
    this.timer = setTimeout(() => this.ranOut(reason), ms);
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

class Presenter implements PresenterPart {
  /** The screen it presents, under which its transitions are found. */
  private readonly screenId: string;
  private current: OutputScreen;
  private closed = false;
  /** The presenter process has its window open on the monitor. */
  private ready = false;
  /** The monitor place and refresh the presenter was opened for. */
  private openKey = '';
  private openId = 0;
  private showId = 0;
  private pageSize: Size | null = null;
  /** Paints dropped because their size was not the page's. */
  private wrongSize: {count: number; last: Size | null} = {
    count: 0,
    last: null,
  };
  private sizeFault: {
    started: number;
    corrected: number;
    painted: Size;
  } | null = null;
  private shown: Rect | null = null;
  private onTop = true;
  private readonly page: PresenterPage;
  private readonly process: PresenterProcess;
  private readonly frames: PresenterFrames;
  private readonly mirror: PresenterMirror;
  private readonly deadline: Deadline;
  private pictureTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveryStarted: number | null = null;
  private sentBeforeChange = 0;
  private readonly transition = (effect: SlideTransition): void => {
    if (this.canWatchPicture() && this.pictureTimer === null) {
      this.sentBeforeChange = this.frames.counts().sent;
      this.pictureTimer = setTimeout(
        () => this.recoverPicture(),
        CHANGE_SILENCE_MS,
      );
    }
    this.post({
      type: 'transition',
      kind: effect.kind,
      dir: effect.dir ?? 'left',
      sec: effect.sec,
    });
  };

  constructor(
    screen: OutputScreen,
    events: OutputWindowEvents,
    private readonly options: PresenterPartOptions,
  ) {
    this.screenId = screen.id;
    this.current = screen;
    this.page = new PresenterPage(screen, {
      events: {
        ...events,
        onRendererGone: details => {
          if (!this.closed) events.onRendererGone(details);
        },
      },
      playbackProblems: options.playbackProblems,
      name: () => this.current.name,
    });
    this.deadline = new Deadline(reason => {
      this.failWith(`${reason} ${JSON.stringify(this.diagnosis())}`);
    });
    this.mirror = new PresenterMirror(
      () => this.current.id,
      message => this.post(message),
    );
    this.frames = new PresenterFrames({
      post: message => this.post({...message, showId: this.showId}),
      failed: reason => this.failWith(reason),
      stalled: () => {
        this.failWith(
          `presenter stopped taking frames (${PRESENTER_STALL_MS} ms)`,
        );
      },
    });
    this.process = new PresenterProcess({
      message: message => this.heard(message),
      failed: reason => this.failWith(reason),
      exited: code => {
        this.mirror.stop();
        this.failWith(`presenter exited ${code}`);
      },
    });
    this.page.onPaint((texture, size) => this.painted(texture, size));
    transitionTargets.set(this.screenId, this.transition);
    this.page.load(error => this.failWith(error));
  }

  previewContents(): WebContents | null {
    return this.page.contents();
  }

  prepare(bounds: Rect): void {
    this.open(bounds);
  }

  show(bounds: Rect, onTop: boolean): void {
    this.onTop = onTop;
    this.open(bounds);
    this.shown = bounds;
    this.reveal();
  }

  refresh(): void {
    if (this.shown !== null && this.open(this.shown)) this.reveal();
  }

  setOnTop(onTop: boolean): void {
    this.onTop = onTop;
    this.post({type: 'top', topmost: onTop});
  }

  hide(): void {
    this.shown = null;
    this.stopWatchingPicture();
    this.sizeFault = null;
    this.mirror.stop();
    this.deadline.stop();
    this.frames.discardWaiting();
    this.post({type: 'hide'});
  }

  contentSize(): Size {
    return this.page.contentSize();
  }

  bounds(): Rect | null {
    return this.shown;
  }

  configure(next: OutputScreen): void {
    this.current = next;
    this.page.setTitle(next.name);
  }

  reload(): Promise<void> {
    return this.page.reload();
  }

  crashRenderer(): void {
    this.page.crash();
  }

  ping(): Promise<void> {
    return this.page.ping();
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopWatchingPicture();
    if (transitionTargets.get(this.screenId) === this.transition) {
      transitionTargets.delete(this.screenId);
    }
    this.mirror.stop();
    this.deadline.stop();
    this.frames.close();
    this.process.stop();
    this.page.destroy();
  }

  private failWith(reason: unknown): void {
    if (!this.closed) this.options.fail(reason);
  }

  /**
   * Where the frames of the page stand, for the log when the presenter gets
   * no new picture: painted with or without a texture, dropped, sent, copied.
   */
  private diagnosis(): Record<string, unknown> {
    return {
      showId: this.showId,
      ready: this.ready,
      running: this.process.running,
      pageSize: this.pageSize,
      wrongSize: this.wrongSize,
      paints: this.page.paints(),
      frames: this.frames.counts(),
    };
  }

  private post(message: Record<string, unknown>): void {
    this.process.post(message);
  }

  /**
   * A frame of the page. A still page paints once, so its latest frame waits
   * until the presenter is ready instead of being dropped.
   */
  private painted(texture: PageTexture, size: Size): void {
    const expected = this.pageSize;
    if (this.closed || this.shown === null || expected === null) {
      texture.release();
      return;
    }
    if (size.width !== expected.width || size.height !== expected.height) {
      texture.release();
      const painted = {width: size.width, height: size.height};
      this.wrongSize = {count: this.wrongSize.count + 1, last: painted};
      this.correctSize(expected, painted);
      return;
    }
    if (this.sizeFault !== null) {
      this.sizeFault = null;
      this.options.log.info('output presenter page size recovered', {
        screen: this.current.id,
        expected,
      });
    }
    this.frames.take(texture, this.process.running && this.ready);
  }

  private correctSize(expected: Size, painted: Size): void {
    const now = performance.now();
    const fault = this.sizeFault;
    if (fault !== null && now - fault.started >= SIZE_FAILURE_MS) {
      this.failWith('presenter page paints the wrong size');
      return;
    }
    if (fault !== null && now - fault.corrected < SIZE_CORRECTION_INTERVAL_MS) {
      return;
    }
    this.sizeFault = {started: fault?.started ?? now, corrected: now, painted};
    try {
      if (fault === null) {
        this.options.log.warn('output presenter page size corrected', {
          screen: this.current.id,
          painted,
          expected,
          windowSize: this.page.windowSize(),
          contentSize: this.page.contentSize(),
        });
      }
      this.page.correctSize(expected, painted, fault?.painted ?? null);
    } catch (error) {
      this.failWith(error);
    }
  }

  private canWatchPicture(): boolean {
    return (
      !this.closed && this.shown !== null && this.ready && this.process.running
    );
  }

  private stopWatchingPicture(): void {
    if (this.pictureTimer !== null) clearTimeout(this.pictureTimer);
    this.pictureTimer = null;
    this.recoveryStarted = null;
    this.sentBeforeChange = 0;
  }

  private recoverPicture(): void {
    if (!this.canWatchPicture() || this.recoveryStarted !== null) return;
    if (this.pictureTimer !== null) clearTimeout(this.pictureTimer);
    this.recoveryStarted = performance.now();
    this.pictureTimer = setTimeout(() => {
      this.failWith('no new presenter picture after a slide change');
    }, REPAINT_TIMEOUT_MS);
    try {
      this.page.repaint();
    } catch (error) {
      this.failWith(error);
    }
  }

  private copied(id: unknown): void {
    if (!this.frames.copied(id, this.ready && this.shown !== null)) return;
    if (
      this.pictureTimer === null ||
      typeof id !== 'number' ||
      id <= this.sentBeforeChange
    ) {
      return;
    }
    const started = this.recoveryStarted;
    this.stopWatchingPicture();
    if (started !== null) {
      this.options.log.info('output presenter picture recovered', {
        screen: this.screenId,
        taken: Math.round(performance.now() - started),
      });
    }
  }

  private reveal(): void {
    if (this.closed) return;
    this.stopWatchingPicture();
    this.frames.discardWaiting();
    this.showId += 1;
    this.deadline.start(FIRST_PICTURE_TIMEOUT_MS, 'no new presenter picture');
    this.post({type: 'show', showId: this.showId, topmost: this.onTop});
    if (this.ready) this.page.repaint();
  }

  /** Opens the presenter on the monitor of `bounds`, at its refresh. */
  private open(bounds: Rect): boolean {
    const display = displays.getDisplayMatching(bounds);
    const pixels = displays.dipToScreenRect(null, bounds);
    const hz = Math.round(display.displayFrequency) || DEFAULT_REFRESH_HZ;
    const key = JSON.stringify([
      display.id,
      display.scaleFactor,
      bounds,
      pixels,
      hz,
    ]);
    if (key === this.openKey) return false;
    this.openKey = key;
    this.ready = false;
    this.openId += 1;
    this.sizeFault = null;
    this.pageSize = this.page.fit(bounds, hz);
    this.start();
    if (this.closed) return false;
    this.post({
      type: 'open',
      openId: this.openId,
      bounds: pixels,
      hz,
      topmost: this.onTop,
    });
    this.options.log.info('output presenter opened', {
      screen: this.current.id,
      ...pixels,
      hz,
    });
    return true;
  }

  private start(): void {
    if (this.process.running || this.closed) return;
    if (!this.process.start()) return;
    this.deadline.start(UTILITY_TIMEOUT_MS, 'presenter startup timeout');
  }

  /** What the presenter process says about the window, frames and preview. */
  private heard(message: PresenterMessage): void {
    const {log} = this.options;
    switch (message.type) {
      case 'ready':
        if (message.openId !== this.openId || this.ready) break;
        this.ready = true;
        if (this.shown === null) this.deadline.stop();
        else {
          this.frames.sendWaiting();
          if (!this.closed) this.page.repaint();
        }
        break;
      case 'copied':
        this.copied(message.id);
        break;
      case 'shown':
        if (
          this.shown === null ||
          message.showId !== this.showId ||
          !this.deadline.running
        ) {
          break;
        }
        this.deadline.stop();
        this.options.picture();
        this.mirror.start();
        break;
      case 'mirror-frame':
        this.mirror.frame(message.frame);
        break;
      case 'mirror-error':
        log.warn('presenter preview unavailable', message.message);
        this.mirror.stop();
        break;
      case 'reopened':
        if (message.openId !== this.openId) break;
        log.warn('output presenter window was gone; opened again', {
          screen: this.current.id,
        });
        if (this.shown !== null) this.reveal();
        break;
      case 'replaced':
        log.warn('output presenter window was moved or hidden; put back', {
          screen: this.current.id,
          was: message.was,
        });
        break;
      case 'transitioned':
        log.info('output presenter transition', {
          screen: this.current.id,
          ...message,
        });
        break;
      case 'frameless':
        if (
          !this.canWatchPicture() ||
          (message.showId !== undefined && message.showId !== this.showId)
        ) {
          break;
        }
        log.warn('output presenter transition began without a new frame', {
          screen: this.current.id,
          recovering: true,
          presenter: message,
          ...this.diagnosis(),
        });
        this.recoverPicture();
        break;
      case 'present-status':
        log.warn('output presenter present status changed', {
          screen: this.current.id,
          code: message.code,
          was: message.was,
        });
        break;
      case 'error':
        this.failWith(message.message);
        break;
      default:
        break;
    }
  }
}
