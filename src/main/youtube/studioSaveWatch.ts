import {setTimeout as delay} from 'node:timers/promises';
import type {StudioNetworkEvent} from '@core/schema/youtube/studioProtocol';
import type {StudioTiming} from './studioTimeline';

export const REPLAY_SAVE_WAIT_MS = 8000;
const SAVE_SETTLE_MS = 1000;
const REQUEST_CHECK_MS = 100;
const REQUEST_LIMIT = 256;
const SAVE_PATH = '/video_manager/metadata_update';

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

  receive(event: StudioNetworkEvent): void {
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
    }
    if (
      event.kind === 'start' &&
      event.method === 'POST' &&
      event.path.startsWith('/youtubei/') &&
      event.path.endsWith(SAVE_PATH) &&
      this.requests.length < REQUEST_LIMIT
    ) {
      this.requests.push({
        id: event.requestId,
        path: event.path,
        start: event.wallTime * 1000 - performance.timeOrigin,
        timestamp: event.timestamp,
      });
    }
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
    this.listeners.abort();
  }
}

export async function waitUntil(
  time: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const remaining = Math.ceil(time - performance.now());
  if (remaining > 0) await delay(remaining, undefined, {signal});
}
