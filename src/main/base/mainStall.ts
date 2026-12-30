import type {Logger} from './log';

const INTERVAL_MS = 500;
const LIMIT_MS = 1000;
const COOLDOWN_MS = 10_000;
const HISTORY_SIZE = 8;

type Job =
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
  private readonly jobs = new Map<Job, Activity>();
  private lastWarning = -Infinity;

  constructor(private readonly now = () => performance.now()) {}

  start(log: Pick<Logger, 'warn'>): () => void {
    let due = this.now() + INTERVAL_MS;
    const timer = setInterval(() => {
      const now = this.now();
      const taken = now - due;
      const start = due;
      due = now + INTERVAL_MS;
      if (taken <= LIMIT_MS || now - this.lastWarning < COOLDOWN_MS) return;
      this.lastWarning = now;
      const busy = [...this.jobs]
        .filter(([, job]) => job.count > 0 || job.ended >= start)
        .map(([kind]) => kind);
      log.warn('main loop stalled', {
        start: new Date(Date.now() - taken).toISOString(),
        taken: Math.round(taken),
        busy,
        recent: this.recent.map(command => ({
          kind: command.kind,
          start: new Date(Date.now() - (now - command.start)).toISOString(),
          taken: command.taken,
        })),
      });
    }, INTERVAL_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  command(kind: string): () => number {
    const entry: Command = {kind, start: this.now(), taken: null};
    this.recent.push(entry);
    if (this.recent.length > HISTORY_SIZE) this.recent.shift();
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
