import {screen as displays, type WebContents} from 'electron';
import {PUSH_CURVE} from '@core/output';
import type {LiveState} from '@core/schema/live/live';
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
const REBUILT_PICTURE_MS = 3000;

// NOTE(0913vision): Chromium paces every window by the primary display's
// vblank on Windows. A full screen output on a monitor with another refresh
// rate therefore shows its frames unevenly, and a moving wipe edge reads as a
// band. Full screen outputs draw their page offscreen and hand each frame to a
// presenter window on the monitor, which shows it at that monitor's own
// refresh and blends slide transitions there.

/** The current presenter for each screen, including its hidden standby page. */
const presenters = new Map<string, Presenter>();

/** A live change reaches main even when the page cannot send a transition. */
export function presenterLiveChanged(before: LiveState, next: LiveState): void {
  for (const [id, presenter] of presenters) {
    if (!before.outputs[id] || !next.outputs[id]) continue;
    presenter.liveChanged(before, next);
  }
}

/** Ends the transition `screenId` is in and starts this one, unless it's a cut. */
export function presentTransition(
  screenId: string,
  effect: SlideTransition,
  page?: true,
): void {
  presenters.get(screenId)?.transition(effect, page);
}

/** One screen's page drawn offscreen and shown by its presenter process. */
export interface PresenterPart {
  previewContents(): WebContents | null;
  prepare(bounds: Rect): void;
  show(bounds: Rect, onTop: boolean): void;
  refresh(): void;
  setOnTop(onTop: boolean): void;
  hide(): void;
  readonly rebuilding: boolean;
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
    timer: ReturnType<typeof setTimeout>;
    corrected: number;
    painted: Size;
  } | null = null;
  private shown: Rect | null = null;
  private onTop = true;
  private page: PresenterPage;
  private hz = DEFAULT_REFRESH_HZ;
  private rebuiltAt: number | null = null;
  private sentBeforeCrash: number | null = null;
  private awaitingShow = false;
  private needsCut = false;

  get rebuilding(): boolean {
    return this.rebuiltAt !== null;
  }
  private readonly process: PresenterProcess;
  private readonly frames: PresenterFrames;
  private readonly mirror: PresenterMirror;
  private readonly deadline: Deadline;
  private pictureTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveryStarted: number | null = null;
  private pendingPing: symbol | null = null;
  private sentBeforeChange = 0;
  liveChanged(before: LiveState, next: LiveState): void {
    const stage = this.current.kind === 'stage';
    const changed =
      before.layers.slide !== next.layers.slide ||
      before.layers.media !== next.layers.media ||
      before.layers.prop !== next.layers.prop ||
      before.layers.message !== next.layers.message ||
      before.themeOutput !== next.themeOutput ||
      before.themePicturesCleared !== next.themePicturesCleared ||
      before.blackScreen !== next.blackScreen ||
      before.clearEffects !== next.clearEffects ||
      before.timers !== next.timers ||
      before.testPatterns?.some(id => id === this.screenId) !==
        next.testPatterns?.some(id => id === this.screenId) ||
      (stage &&
        (before.stageMessage !== next.stageMessage ||
          before.stageTimerId !== next.stageTimerId));
    if (!changed) return;
    if (this.pictureTimer !== null && !this.rebuilding) {
      this.sentBeforeChange = this.frames.counts().sent;
      this.frames.discardWaiting();
    }
    this.watchPicture();
  }

  private watchPicture(): void {
    if (
      !this.canWatchPicture() ||
      this.rebuilding ||
      this.sentBeforeCrash !== null
    ) {
      return;
    }
    if (this.pictureTimer !== null) return;
    this.sentBeforeChange = this.frames.counts().sent;
    this.pictureTimer = setTimeout(
      () => this.recoverPicture(),
      CHANGE_SILENCE_MS,
    );
  }

  transition(effect: SlideTransition, page?: true): void {
    if (this.rebuilding) return;
    this.watchPicture();
    this.post({
      type: 'transition',
      ...(page === true ? {page} : {}),
      kind: effect.kind,
      dir: effect.dir ?? 'left',
      sec: effect.sec,
      ...(effect.kind === 'push' ? {curve: PUSH_CURVE} : {}),
    });
  }

  constructor(
    screen: OutputScreen,
    private readonly events: OutputWindowEvents,
    private readonly options: PresenterPartOptions,
  ) {
    this.screenId = screen.id;
    this.current = screen;
    this.page = this.createPage();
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
    presenters.set(this.screenId, this);
    this.loadPage();
  }

  private createPage(): PresenterPage {
    const page = new PresenterPage(this.current, {
      events: {
        ...this.events,
        onRendererGone: details => {
          if (this.closed || this.page !== page) return;
          if (this.sentBeforeCrash !== null) {
            this.failWith(details.reason);
            return;
          }
          this.frames.discardWaiting();
          this.sentBeforeCrash =
            this.shown === null ? null : this.frames.counts().sent;
          if (!this.rebuilding) this.stopWatchingPicture();
          this.clearSizeFault();
          this.events.onRendererGone(details);
        },
      },
      playbackProblems: this.options.playbackProblems,
      name: () => this.current.name,
    });
    page.onPaint((texture, size) => {
      if (this.page !== page) texture.release();
      else this.painted(texture, size);
    });
    return page;
  }

  private loadPage(): void {
    const page = this.page;
    page.load(error => {
      if (this.page === page) this.failWith(error);
    });
  }

  private rebuild(reason: 'no new picture' | 'wrong size'): void {
    if (this.rebuilding || this.closed) return;
    this.rebuiltAt = performance.now();
    this.options.log.warn('output presenter page rebuilt', {
      screen: this.screenId,
      reason,
      ...this.diagnosis(),
    });
    this.stopWatchingPicture();
    const timeout = `presenter page rebuild timed out after ${REBUILT_PICTURE_MS} ms: ${reason}`;
    this.awaitingShow = this.deadline.running;
    this.deadline.stop();
    this.pictureTimer = setTimeout(
      () => this.failWith(timeout),
      REBUILT_PICTURE_MS,
    );

    this.clearSizeFault();
    this.frames.discardWaiting();
    this.sentBeforeChange = this.frames.counts().sent;
    this.needsCut = true;
    try {
      const old = this.page;
      this.page = this.createPage();
      old.destroy();
      this.wrongSize = {count: 0, last: null};
      if (this.shown === null) {
        throw new Error('Missing presenter page');
      }
      this.page.waitForLivePicture();
      this.pageSize = this.page.fit(this.shown, this.hz);
      this.loadPage();
    } catch (error) {
      this.failWith(error);
    }
  }

  private clearSizeFault(): void {
    if (this.sizeFault !== null) clearTimeout(this.sizeFault.timer);
    this.sizeFault = null;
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
    this.sentBeforeCrash = null;
    this.stopWatchingPicture();
    this.clearSizeFault();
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
    this.clearSizeFault();
    this.stopWatchingPicture();
    if (presenters.get(this.screenId) === this) {
      presenters.delete(this.screenId);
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
      this.clearSizeFault();
      this.options.log.info('output presenter page size recovered', {
        screen: this.current.id,
        expected,
      });
    }
    if (this.rebuilding) {
      if (!this.page.canPresent()) {
        texture.release();
        return;
      }
      if (this.needsCut) {
        this.needsCut = false;
        this.post({type: 'transition', kind: 'cut'});
      }
    }
    this.frames.take(
      texture,
      this.process.running && this.ready && this.pendingPing === null,
    );
  }

  private correctSize(expected: Size, painted: Size): void {
    const now = performance.now();
    const fault = this.sizeFault;
    if (fault !== null && now - fault.corrected < SIZE_CORRECTION_INTERVAL_MS) {
      return;
    }
    const timer =
      fault?.timer ??
      setTimeout(() => this.rebuild('wrong size'), SIZE_FAILURE_MS);
    this.sizeFault = {timer, corrected: now, painted};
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
    this.pendingPing = null;
    this.sentBeforeChange = 0;
  }

  private recoverPicture(): void {
    if (
      !this.canWatchPicture() ||
      this.recoveryStarted !== null ||
      this.rebuilding
    ) {
      return;
    }
    if (this.pictureTimer !== null) clearTimeout(this.pictureTimer);
    this.recoveryStarted = performance.now();
    this.sentBeforeChange = this.frames.counts().sent;
    this.frames.discardWaiting();
    // NOTE(0913vision): Probe during the repaint interval. An answering page
    // can lose paints, while a hung renderer needs the usual crash and reload.
    const ping = Symbol('repaint');
    this.pendingPing = ping;
    void this.page.ping().then(
      () => {
        if (this.pendingPing !== ping) return;
        this.pendingPing = null;
        this.frames.sendWaiting();
      },
      () => undefined,
    );
    this.pictureTimer = setTimeout(() => {
      if (this.pendingPing === null) {
        this.rebuild('no new picture');
        return;
      }
      this.options.log.error(
        'output presenter page stopped answering; restarting its renderer',
        {
          screen: this.screenId,
          ...this.diagnosis(),
        },
      );
      this.frames.discardWaiting();
      this.stopWatchingPicture();
      this.crashRenderer();
    }, REPAINT_TIMEOUT_MS);
    try {
      this.page.repaint();
    } catch (error) {
      this.failWith(error);
    }
  }

  private copied(id: unknown): void {
    const canSend =
      this.ready && this.shown !== null && this.pendingPing === null;
    if (!this.frames.copied(id, canSend)) return;
    if (typeof id !== 'number') return;
    if (this.sentBeforeCrash !== null && id > this.sentBeforeCrash) {
      this.sentBeforeCrash = null;
    }
    if (this.pictureTimer === null || id <= this.sentBeforeChange) return;
    const started = this.rebuiltAt ?? this.recoveryStarted;
    if (this.awaitingShow) {
      this.awaitingShow = false;
      this.deadline.start(FIRST_PICTURE_TIMEOUT_MS, 'no new presenter picture');
    }
    this.rebuiltAt = null;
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
    if (!this.rebuilding) this.stopWatchingPicture();
    this.frames.discardWaiting();
    this.showId += 1;
    if (this.rebuilding) this.awaitingShow = true;
    else {
      this.deadline.start(FIRST_PICTURE_TIMEOUT_MS, 'no new presenter picture');
    }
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
    this.clearSizeFault();
    this.hz = hz;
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
          (!this.deadline.running && !this.awaitingShow)
        ) {
          break;
        }
        this.awaitingShow = false;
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
          this.rebuilding ||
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
      case 'output-pacing':
        log.info('output presenter pacing changed', {
          screen: this.current.id,
          ...message,
        });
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
