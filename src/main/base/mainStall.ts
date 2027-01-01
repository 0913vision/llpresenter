import type {Logger} from './log';

const INTERVAL_MS = 500;
const LIMIT_MS = 1000;
const COOLDOWN_MS = 10_000;
const HISTORY_SIZE = 32;
const REPORT_SIZE = 8;

type Job =
  | 'dialog'
  | 'powerpoint'
  | 'text import'
  | 'bundle import'
  | 'library'
  | 'update check'
  | 'update download'
  | 'update install'
  | 'display'
  | 'save'
  | 'backup'
  | 'media scan'
  | 'media image'
  | 'youtube'
  | 'output open'
  | 'output close';

interface Command {
  readonly kind: string;
  readonly start: number;
  taken: number | null;
}

interface Activity {
  count: number;
  ended: number;
}

export class MainStall {
  private readonly recent: Command[] = [];
  private readonly pending: Command[] = [];
  private readonly jobs = new Map<Job, Activity>();
  private due = Infinity;
  private after = 0;
  private lastWarning = -Infinity;

  constructor(private readonly now = () => performance.now()) {}

  start(
    log: Pick<Logger, 'warn'>,
    context: () => object = () => ({}),
  ): () => void {
    this.due = this.now() + INTERVAL_MS;
    const timer = setInterval(() => {
      const now = this.now();
      const start = this.due;
      const taken = now - start;
      this.due = now + INTERVAL_MS;
      const after = this.after;
      this.after = 0;
      const warning = taken > LIMIT_MS && now - this.lastWarning >= COOLDOWN_MS;
      const recent = warning ? this.recent.slice(-REPORT_SIZE).reverse() : [];
      this.recent.push(...this.pending.splice(0));
      if (this.recent.length > HISTORY_SIZE) {
        this.recent.splice(0, this.recent.length - HISTORY_SIZE);
      }
      if (!warning) return;
      this.lastWarning = now;
      const busy = [...this.jobs]
        .filter(([, job]) => job.count > 0 || job.ended >= start)
        .map(([kind]) => kind);
      log.warn('main loop stalled', {
        start: new Date(Date.now() - taken).toISOString(),
        taken: Math.round(taken),
        busy,
        ...context(),
        after,
        recent: recent.map(command => ({
          kind: command.kind,
          start: new Date(Date.now() - (now - command.start)).toISOString(),
          taken: command.taken,
        })),
      });
    }, INTERVAL_MS);
    timer.unref();
    return () => {
      clearInterval(timer);
      this.due = Infinity;
      this.after = 0;
    };
  }

  command(kind: string): () => number {
    const entry: Command = {kind, start: this.now(), taken: null};
    const history = entry.start > this.due ? this.pending : this.recent;
    if (history === this.pending) this.after++;
    history.push(entry);
    if (history.length > HISTORY_SIZE) history.shift();
    return () => {
      const taken = this.now() - entry.start;
      entry.taken = Math.round(taken);
      return taken;
    };
  }

  busy(kind: Job): () => void {
    const job = this.jobs.get(kind) ?? {count: 0, ended: -Infinity};
    this.jobs.set(kind, job);
    job.count++;
    return () => {
      job.count--;
      job.ended = this.now();
    };
  }
}

export const mainStall = new MainStall();
