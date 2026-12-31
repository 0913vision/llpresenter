import type {Logger} from '../../base/log';
import {LlmServer} from './server';
import type {ServerOs} from './serverOs';
import {createLlmRequests} from './requests';

const IDLE_MS = 180_000;
type Request = 'available' | 'band' | 'picture';

/** Keep the server through queued requests and the gaps between pages. */
export function startScoreVision({
  log,
  isLive,
  subscribe,
  os,
}: {
  readonly os?: ServerOs;
  readonly log: Logger;
  readonly isLive: () => boolean;
  readonly subscribe: (changed: () => void) => () => void;
}) {
  const server = new LlmServer({log, os});
  const requests = createLlmRequests(server.endpoint, log);
  let users = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let starting: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let closed = false;

  function idle(): void {
    if (closed || users || starting || !server.getState().available) return;
    const live = isLive();
    if (!live && timer) return;
    clearTimeout(timer);
    timer = undefined;
    if (!live) {
      timer = setTimeout(() => {
        timer = undefined;
        release('idle');
      }, IDLE_MS);
      return;
    }
    release('live');
  }

  function release(reason: 'idle' | 'live'): void {
    log.info('score vision stopping', reason);
    stopping = server
      .release()
      .catch((error: unknown) => {
        log.error('score vision stop failed', error);
      })
      .finally(() => {
        stopping = undefined;
      });
  }

  function hold(): () => void {
    clearTimeout(timer);
    timer = undefined;
    users++;
    return () => {
      users--;
      idle();
    };
  }

  async function start(reason: Request): Promise<void> {
    const began = Date.now();
    log.info('score vision starting', reason);
    const state = await server.start();
    if (closed) return;
    if (!state.available) {
      log.error('score vision start failed', state.reason);
      return;
    }
    log.info('score vision ready', {ms: Date.now() - began});
  }

  async function use<T>(
    {
      reason,
      signal,
      loading,
    }: {
      readonly reason: Request;
      readonly signal: AbortSignal;
      readonly loading?: ((waiting: boolean) => void) | undefined;
    },
    read: (available: boolean) => T | Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const done = hold();
    const waiting = !server.getState().available;
    const cancelled = Promise.withResolvers<never>();
    const abort = (): void => {
      if (starting || stopping) cancelled.reject(signal.reason);
    };
    try {
      if (waiting) loading?.(true);
      signal.addEventListener('abort', abort, {once: true});
      if (stopping) await Promise.race([stopping, cancelled.promise]);
      signal.throwIfAborted();
      if (closed) throw new Error('Score vision closed');
      if (!server.getState().available) {
        starting ??= start(reason).finally(() => {
          starting = undefined;
          idle();
        });
        await Promise.race([starting, cancelled.promise]);
      }
      signal.throwIfAborted();
      if (waiting) loading?.(false);
      return await read(server.hasVision());
    } finally {
      signal.removeEventListener('abort', abort);
      done();
    }
  }

  const unsubscribe = subscribe(idle);
  return {
    stop: () => {
      closed = true;
      unsubscribe();
      clearTimeout(timer);
      return server.stop();
    },
    vision: {
      hold,
      async spacing(line: string, signal: AbortSignal) {
        if (!server.getState().available) return line;
        const done = hold();
        try {
          return await requests.spacing(line, signal);
        } finally {
          done();
        }
      },
      available: (signal: AbortSignal, loading?: (waiting: boolean) => void) =>
        use({reason: 'available', signal, loading}, available => available),
      band: (image: Buffer, signal: AbortSignal) =>
        use({reason: 'band', signal}, available =>
          available ? requests.band(image, signal) : '',
        ),
      picture: (image: Buffer, count: number, signal: AbortSignal) =>
        use({reason: 'picture', signal}, available =>
          available ? requests.picture(image, count, signal) : [],
        ),
    },
  };
}
