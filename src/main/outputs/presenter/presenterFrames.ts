/**
 * How long a frame may wait for the presenter to take it. A presenter that
 * waits longer has stopped, and the screen falls back to its output window
 * instead of staying dark while its status says it runs (church, Nov 25).
 */
export const PRESENTER_STALL_MS = 3000;

/** The part of a shared texture of the page that the presenter needs. */
export interface PageTexture {
  readonly textureInfo: {
    readonly handle: {readonly ntHandle?: Buffer | undefined};
  };
  release(): void;
}

/** A page frame as the presenter process gets it. */
export interface FrameMessage {
  readonly type: 'frame';
  readonly pid: number;
  /** The shared texture's NT handle in the page's process, in hex. */
  readonly handle: string;
  /** The id the presenter gives back as 'copied'. */
  readonly id: number;
}

/** How many frames went to the presenter, for the log when no picture comes. */
export interface FrameCounts {
  readonly sent: number;
  readonly copied: number;
  /** Waiting frames a newer one replaced, or a placement or reveal dropped. */
  readonly discarded: number;
  /** A frame is with the presenter now. */
  readonly withPresenter: boolean;
  /** A frame waits for the presenter now. */
  readonly waiting: boolean;
}

/** Where the frames go, and what is told when they cannot. */
export interface PresenterFramesOptions {
  readonly post: (message: FrameMessage) => void;
  /** No frame was taken for PRESENTER_STALL_MS. */
  readonly stalled: () => void;
  /** A frame came that the presenter cannot open. */
  readonly failed: (reason: string) => void;
}

/**
 * The page frames on their way to one presenter. One frame can travel while the
 * presenter copies another. It gives each id back as
 * 'copied' once the frame can be freed, also when it dropped the frame with a
 * window that went away. Frames painted meanwhile wait, the newest replacing
 * the one before. A frame not taken in time means the presenter has stopped.
 */
export class PresenterFrames {
  private lastId = 0;
  private readonly sent = new Map<
    number,
    {
      readonly texture: PageTexture;
      readonly stall: ReturnType<typeof setTimeout>;
    }
  >();
  private waiting: PageTexture | null = null;
  private sentCount = 0;
  private copiedCount = 0;
  private discardedCount = 0;

  constructor(private readonly options: PresenterFramesOptions) {}

  /** Whether no frame is with the presenter or waiting for it. */
  get idle(): boolean {
    return this.sent.size === 0 && this.waiting === null;
  }

  counts(): FrameCounts {
    return {
      sent: this.sentCount,
      copied: this.copiedCount,
      discarded: this.discardedCount,
      withPresenter: this.sent.size > 0,
      waiting: this.waiting !== null,
    };
  }

  /** Discards a paint that belongs to an earlier placement or reveal. */
  discardWaiting(): void {
    if (this.waiting === null) return;
    this.discardedCount += 1;
    this.waiting.release();
    this.waiting = null;
  }

  /** Keep only the newest paint when both slots are full or sending is paused. */
  take(texture: PageTexture, canSend: boolean): void {
    this.discardWaiting();
    this.waiting = texture;
    if (canSend) this.sendWaiting();
  }

  /** Returns whether the presenter has a frame now. */
  sendWaiting(): boolean {
    if (this.sent.size >= 2) return true;
    const next = this.waiting;
    this.waiting = null;
    if (next !== null) this.send(next);
    return this.sent.size > 0;
  }

  /** The presenter is done with frame `id`; the waiting one goes next. */
  copied(id: unknown, canSend = true): boolean {
    if (typeof id !== 'number') return false;
    const sent = this.sent.get(id);
    if (sent === undefined) return false;
    this.sent.delete(id);
    clearTimeout(sent.stall);
    sent.texture.release();
    this.copiedCount += 1;
    if (canSend) this.sendWaiting();
    return true;
  }

  /** Frees every frame; the presenter is gone. */
  close(): void {
    for (const {texture, stall} of this.sent.values()) {
      clearTimeout(stall);
      texture.release();
    }
    this.sent.clear();
    this.discardWaiting();
  }

  private send(texture: PageTexture): void {
    const handle = texture.textureInfo.handle.ntHandle;
    if (handle?.length !== 8) {
      texture.release();
      this.options.failed('unsupported texture handle');
      return;
    }
    this.lastId += 1;
    this.sentCount += 1;
    const stall = setTimeout(() => {
      this.close();
      this.options.stalled();
    }, PRESENTER_STALL_MS);
    this.sent.set(this.lastId, {texture, stall});
    this.options.post({
      type: 'frame',
      pid: process.pid,
      handle: handle.readBigUInt64LE(0).toString(16),
      id: this.lastId,
    });
  }
}
