const HOUR = 60 * 60 * 1000;

/** Reports attempted YouTube Data API requests by operation in each active hour. */
export class YoutubeCallCounter {
  private readonly counts = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextHour = 0;
  private disposed = false;

  constructor(
    private readonly report: (calls: Record<string, number>) => void,
  ) {}

  record(kind: string): void {
    if (this.disposed) return;
    const now = Date.now();
    if (now >= this.nextHour) this.flush();
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
    if (this.timer === undefined) {
      this.nextHour = (Math.floor(now / HOUR) + 1) * HOUR;
      this.timer = setTimeout(() => this.flush(), this.nextHour - now);
    }
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.counts.clear();
  }

  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.counts.size === 0) return;
    this.report(Object.fromEntries(this.counts));
    this.counts.clear();
  }
}
