import type {MonitorIdentity} from '@core/schema/screens/monitorIdentity';
import type {Logger} from '../base/log';
import {numberMonitors, sameMonitors, type DisplayInfo} from './monitor';
import {
  DISPLAY_SETTLE_MS,
  type DisplayChange,
  type DisplaySource,
} from './registry';
import {sameRect, type Rect} from './rect';
import type {NativeMonitorIdentity} from '@core/schema/screens/windowsMonitors';
import {MonitorQueryError} from './windowsMonitors';

const MAX_RETRY_DELAY_MS = 300_000;
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, MAX_RETRY_DELAY_MS];

interface IdentitySourceOptions {
  readonly source: DisplaySource;
  readonly query: (
    signal: AbortSignal,
  ) => Promise<readonly NativeMonitorIdentity[]>;
  readonly pixelBounds: (display: DisplayInfo) => Rect;
  readonly log: Logger;
}

function samePixels(a: Rect, b: Rect, tolerance: number): boolean {
  return (['x', 'y', 'width', 'height'] as const).every(
    key => Math.abs(a[key] - b[key]) <= tolerance,
  );
}

/** Attaches identity only when current pixel rectangles form a one-to-one join. */
export function joinMonitorIdentities(
  displays: readonly DisplayInfo[],
  native: readonly NativeMonitorIdentity[],
  pixelBounds: IdentitySourceOptions['pixelBounds'],
): ReadonlyMap<number, MonitorIdentity> {
  const candidates = displays.map(display => ({
    id: display.id,
    found: native.filter(row =>
      samePixels(
        pixelBounds(display),
        row.bounds,
        Math.ceil(display.scaleFactor),
      ),
    ),
  }));
  const result = new Map<number, MonitorIdentity>();
  for (const {id, found} of candidates) {
    const [only] = found;
    if (found.length !== 1 || only === undefined) continue;
    if (
      candidates.filter(candidate => candidate.found.includes(only)).length !==
      1
    ) {
      continue;
    }
    if (only.identity !== undefined) result.set(id, only.identity);
  }
  return result;
}

/** Caches monitor identities and retries failed queries until recovery or disposal. */
export class IdentityDisplaySource implements DisplaySource {
  private cache: ReadonlyMap<number, MonitorIdentity> = new Map();
  private verified: readonly DisplayInfo[] = [];
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | undefined;
  private pending = true;
  private known = false;
  private readonly failures = new Set<string>();
  private loggedSuccess = false;
  private failedSinceSuccess = false;
  private retried = false;
  private retryStep = 0;
  private stopped = false;
  private listener: ((change: DisplayChange) => void) | undefined;

  constructor(private readonly options: IdentitySourceOptions) {}

  read(): readonly DisplayInfo[] {
    return this.options.source.read().map(display => {
      const identity = this.identityFor(display);
      return {
        ...display,
        identityPending: this.pending,
        identityUnknown: !this.known,
        ...(identity === undefined ? {} : {identity}),
      };
    });
  }

  watch(listener: (change: DisplayChange) => void): () => void {
    this.listener = listener;
    const stop = this.options.source.watch(change => {
      this.generation++;
      this.retried = false;
      this.retryStep = 0;
      if (change.kind === 'removed' && this.cache.has(change.id)) {
        const retained = new Map(this.cache);
        retained.delete(change.id);
        this.cache = retained;
      }
      this.controller?.abort();
      this.pending = true;
      this.known = false;
      this.schedule(DISPLAY_SETTLE_MS);
      listener(change);
    });
    this.schedule(0);
    return () => {
      this.stopped = true;
      this.generation++;
      clearTimeout(this.timer);
      this.controller?.abort();
      this.cache = new Map();
      this.verified = [];
      this.listener = undefined;
      stop();
    };
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.refresh().catch((error: unknown) =>
        this.options.log.error('could not publish monitor identities', error),
      );
    }, delay);
  }

  private async refresh(): Promise<void> {
    const generation = this.generation;
    if (!this.isCurrent(generation) || this.controller !== undefined) return;
    const controller = new AbortController();
    this.controller = controller;
    try {
      const before = this.options.source.read();
      const native = await this.options.query(controller.signal);
      if (!this.isCurrent(generation)) return;
      const after = this.options.source.read();
      if (!sameMonitors(numberMonitors(before), numberMonitors(after))) {
        if (this.retried) throw new Error('Monitor topology did not settle');
        this.retried = true;
        this.generation++;
        this.schedule(DISPLAY_SETTLE_MS);
        return;
      }
      this.cache = joinMonitorIdentities(
        after,
        native,
        this.options.pixelBounds,
      );
      this.verified = after;
      this.known = true;
      if (!this.loggedSuccess || this.failedSinceSuccess) {
        this.options.log.info('monitor identity query succeeded', {
          identified: this.cache.size,
          total: after.length,
        });
        this.loggedSuccess = true;
      }
      this.failedSinceSuccess = false;
      this.failures.clear();
      this.retryStep = 0;
    } catch (error) {
      if (!this.isCurrent(generation)) return;
      this.known = false;
      const reason =
        error instanceof MonitorQueryError
          ? error.reason
          : error instanceof Error &&
              error.message === 'Monitor topology did not settle'
            ? 'topology unsettled'
            : 'query error';
      this.failedSinceSuccess = true;
      this.scheduleRetry(reason);
    } finally {
      this.controller = undefined;
      if (this.isCurrent(generation)) {
        const changed = this.pending || this.known;
        this.pending = false;
        if (changed) this.listener?.({kind: 'changed'});
      } else if (!this.stopped && this.timer === undefined) {
        this.schedule(DISPLAY_SETTLE_MS);
      }
    }
  }

  private scheduleRetry(reason: string): void {
    const delayMs = RETRY_DELAYS_MS[this.retryStep] ?? MAX_RETRY_DELAY_MS;
    this.schedule(delayMs);
    if (this.retryStep === RETRY_DELAYS_MS.length) return;
    this.retryStep++;

    if (!this.failures.has(reason)) {
      this.failures.add(reason);
      this.options.log.warn(
        'monitor identity query failed; using fallback matching',
        {reason},
      );
    }
    this.options.log.info('monitor identity query retry scheduled', {delayMs});
  }

  private isCurrent(generation: number): boolean {
    return !this.stopped && generation === this.generation;
  }

  private identityFor(display: DisplayInfo): MonitorIdentity | undefined {
    const previous = this.verified.find(entry => entry.id === display.id);
    return previous?.scaleFactor === display.scaleFactor &&
      sameRect(previous.bounds, display.bounds)
      ? this.cache.get(display.id)
      : undefined;
  }
}
