import type {StudioNetworkEvent} from '@core/schema/youtube/studioProtocol';
import type {StudioTimeline} from './studioTimeline';

export const REPLAY_SAVE_LIMIT_MS = 8000;
const REPLAY_SAVE_CAP_MS = 12000;
const REQUEST_QUIET_MS = 500;
const REQUEST_LIMIT = 2048;

interface ReplayRequest {
  readonly path: string;
  readonly method: string | undefined;
  readonly start: number;
  readonly timestamp: number;
  end?: number;
}

export class StudioReplaySave implements Disposable {
  private readonly listeners = new AbortController();
  readonly signal = this.listeners.signal;
  private readonly requests: ReplayRequest[] = [];
  private readonly active = new Map<string, ReplayRequest>();
  private check?: () => void;
  private overflow = false;

  receive(event: StudioNetworkEvent): void {
    const prior = this.active.get(event.requestId);
    if (prior) {
      prior.end = prior.start + (event.timestamp - prior.timestamp) * 1000;
      this.active.delete(event.requestId);
    }
    if (event.kind === 'start') {
      if (this.requests.length < REQUEST_LIMIT) {
        const request = {
          path: event.path,
          method: event.method,
          start: event.wallTime * 1000 - performance.timeOrigin,
          timestamp: event.timestamp,
        };
        this.requests.push(request);
        this.active.set(event.requestId, request);
      } else {
        this.overflow = true;
      }
    }
    this.check?.();
  }

  async wait(
    clickedAt: number,
    signal: AbortSignal,
    timeline?: StudioTimeline,
  ): Promise<void> {
    signal.throwIfAborted();
    const earliest = clickedAt + REPLAY_SAVE_LIMIT_MS;
    const deadline = clickedAt + REPLAY_SAVE_CAP_MS;
    const settled = Promise.withResolvers<'8 s' | 'cap' | 'requests'>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => settled.reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});

    this.check = () => {
      clearTimeout(timer);
      const now = performance.now();
      const lastActivity = this.lastActivity(clickedAt);
      const idleAt =
        lastActivity <= earliest ? earliest : lastActivity + REQUEST_QUIET_MS;
      const reloadAt = Math.min(deadline, idleAt);
      if (now >= reloadAt) {
        settled.resolve(
          reloadAt === earliest
            ? '8 s'
            : reloadAt === deadline
              ? 'cap'
              : 'requests',
        );
      } else {
        timer = setTimeout(() => this.check?.(), Math.ceil(reloadAt - now));
      }
    };
    try {
      this.check();
      const reason = await settled.promise;
      const reloadAt = performance.now();
      for (const {path, method, start, end} of this.requests) {
        if (start < clickedAt || start > reloadAt) continue;
        timeline?.record(
          method ? `${method} ${path}` : path,
          start,
          Math.min(end ?? reloadAt, reloadAt),
        );
      }
      if (this.overflow) timeline?.mark('replay request log limit');
      timeline?.mark(`replay save: ${reason}`);
    } finally {
      delete this.check;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  private lastActivity(clickedAt: number): number {
    if (this.overflow) return Infinity;
    let lastActivity = clickedAt;
    for (const request of this.requests) {
      if (request.start < clickedAt) continue;
      if (request.end === undefined) return Infinity;
      lastActivity = Math.max(lastActivity, request.start, request.end);
    }
    return lastActivity;
  }

  [Symbol.dispose](): void {
    this.listeners.abort();
  }
}
