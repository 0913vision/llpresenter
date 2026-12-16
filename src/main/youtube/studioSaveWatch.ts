import {setTimeout as delay} from 'node:timers/promises';
import {
  STUDIO_SAVE_PATH,
  type StudioNetworkEvent,
} from '@core/schema/youtube/studioProtocol';
import type {StudioTiming} from './studioTimeline';
import type {StudioCdp} from './studioCdp';

export const REPLAY_SAVE_WAIT_MS = 8000;
const SAVE_SETTLE_MS = 1000;
const REQUEST_CHECK_MS = 100;
const REQUEST_LIMIT = 256;
const SAVE_PATH = '/video_manager/metadata_update';
export const NETWORK_TIMEOUT_MS = 1000;

export type StudioNetwork = Pick<
  StudioCdp,
  'enableNetwork' | 'disableNetwork' | 'onNetworkEvent' | 'getRequestKeys'
>;

interface SaveRequest {
  readonly id: string;
  readonly path: string;
  readonly start: number;
  readonly timestamp: number;
  result?: {readonly end: number; readonly finished: boolean};
}

export class StudioSaveWatch implements Disposable {
  private readonly listeners = new AbortController();
  readonly signal = this.listeners.signal;
  private readonly requests: SaveRequest[] = [];
  private readonly pendingKeys = new Map<
    string,
    (keys: string | null) => void
  >();

  constructor(
    private readonly network: StudioNetwork,
    private readonly timing?: StudioTiming,
  ) {}

  receive(event: StudioNetworkEvent): string | undefined {
    const prior = this.requests.findLast(
      request => request.id === event.requestId,
    );
    if (
      event.kind === 'end' &&
      prior &&
      !prior.result &&
      event.timestamp >= prior.timestamp
    ) {
      prior.result = {
        end: prior.start + (event.timestamp - prior.timestamp) * 1000,
        finished: event.finished,
      };
      return prior.path;
    }
    if (
      event.kind === 'start' &&
      event.method === 'POST' &&
      event.path.startsWith('/youtubei/') &&
      event.path.endsWith(SAVE_PATH) &&
      this.requests.length < REQUEST_LIMIT
    ) {
      const request = {
        id: event.requestId,
        path: event.path,
        start: event.wallTime * 1000 - performance.timeOrigin,
        timestamp: event.timestamp,
      };
      this.requests.push(request);
      if (!prior && event.path === STUDIO_SAVE_PATH && this.timing) {
        this.recordKeys(request, event.saveKeys);
      }
    }
    return undefined;
  }

  private recordKeys(
    request: SaveRequest,
    inline: string | null | undefined,
  ): void {
    const record = (keys: string | null) =>
      this.timing?.record(`save keys: ${keys ?? 'unknown'}`, request.start);
    if (inline !== undefined) {
      record(inline);
      return;
    }
    const complete = (keys: string | null) => {
      if (this.pendingKeys.delete(request.id)) record(keys);
    };
    this.pendingKeys.set(request.id, complete);
    const signal = AbortSignal.any([
      this.signal,
      AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    ]);
    void this.network
      .getRequestKeys(request.id, signal)
      .then(complete, () => complete(null));
  }

  async wait(
    clickedAt: number,
    signal: AbortSignal,
    timeline?: StudioTiming,
  ): Promise<boolean> {
    const deadline = clickedAt + REPLAY_SAVE_WAIT_MS;
    let request = this.replayRequest(clickedAt, deadline);
    while (!request?.result && performance.now() < deadline) {
      await waitUntil(
        Math.min(deadline, performance.now() + REQUEST_CHECK_MS),
        signal,
      );
      request ??= this.replayRequest(clickedAt, deadline);
    }
    const result = request?.result;
    const finished = result?.finished === true && result.end <= deadline;
    const reloadAt = finished ? result.end + SAVE_SETTLE_MS : deadline;
    await waitUntil(reloadAt, signal);
    if (request) {
      timeline?.record(
        `POST ${request.path}`,
        request.start,
        request.result?.end ?? reloadAt,
      );
    }
    timeline?.mark(finished ? 'replay save: request' : 'replay save: 8 s');
    return reloadAt < deadline;
  }

  private replayRequest(
    clickedAt: number,
    deadline: number,
  ): SaveRequest | undefined {
    return this.requests.find(
      ({start}) => start >= clickedAt && start < deadline,
    );
  }

  [Symbol.dispose](): void {
    for (const record of this.pendingKeys.values()) record(null);
    this.listeners.abort();
  }
}

export function watchDialogSave(
  network: StudioNetwork,
  signal: AbortSignal,
  timing: StudioTiming | undefined,
): Disposable {
  const save = new StudioSaveWatch(network, timing);
  const listener = new AbortController();
  const stop = () => {
    if (listener.signal.aborted) return;
    listener.abort();
    clearTimeout(timer);
    void network
      .disableNetwork(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      .catch(() => {
        timing?.mark('network disable failed');
      });
  };
  const timer = setTimeout(stop, REPLAY_SAVE_WAIT_MS);
  network.onNetworkEvent(event => {
    if (save.receive(event) === STUDIO_SAVE_PATH) stop();
  }, listener.signal);
  signal.addEventListener('abort', stop, {signal: listener.signal});
  void network
    .enableNetwork(
      AbortSignal.any([signal, AbortSignal.timeout(NETWORK_TIMEOUT_MS)]),
    )
    .catch(() => {
      timing?.mark('network unavailable');
      stop();
    });
  return {
    [Symbol.dispose]() {
      stop();
      save[Symbol.dispose]();
    },
  };
}

export async function waitUntil(
  time: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const remaining = Math.ceil(time - performance.now());
  if (remaining > 0) await delay(remaining, undefined, {signal});
}
