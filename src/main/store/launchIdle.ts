const IDLE_DELAY_MS = 1000;
const BUSY_DELAY_MS = 100;

/**
 * Tells when the control window and the outputs are prepared, and when main is
 * quiet after that, so that the work that can wait does not slow the launch.
 */
export class LaunchIdle {
  private service = false;
  private outputs = false;
  private settled = false;
  private disposed = false;
  private cancelQuiet?: () => void;
  private cancelRetry?: () => void;
  private prepare: (prepared: boolean) => void = () => undefined;
  private finish: (ready: boolean) => void = () => undefined;
  /** The control window and the outputs are prepared. */
  readonly prepared = new Promise<boolean>(resolve => {
    this.prepare = resolve;
  });
  /** Main is quiet, so the work that can wait may begin. */
  readonly ready = new Promise<boolean>(resolve => {
    this.finish = resolve;
  });

  serviceReady(): void {
    this.service = true;
    this.schedule();
  }
  outputsReady(): void {
    this.outputs = true;
    this.schedule();
  }

  /** Wait for the last output to turn off and stay off through a quiet interval. */
  waitAfterOutputsOff(
    outputsOn: () => boolean,
    subscribe: (changed: () => void) => () => void,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (this.disposed || signal?.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      let cancel: (() => void) | undefined;
      const finish = (ready: boolean): void => {
        stop();
        cancel?.();
        signal?.removeEventListener('abort', cancelRetry);
        delete this.cancelRetry;
        resolve(ready);
      };
      const changed = (): void => {
        if (outputsOn()) {
          cancel?.();
          cancel = undefined;
        } else {
          cancel ??= whenQuiet(() => finish(true));
        }
      };
      const stop = subscribe(changed);
      const cancelRetry = (): void => finish(false);
      this.cancelRetry = cancelRetry;
      signal?.addEventListener('abort', cancelRetry, {once: true});
      changed();
    });
  }

  /** Cancels a not-yet-started backup; a running backup is still awaited by store shutdown. */
  dispose(): void {
    this.disposed = true;
    this.cancelQuiet?.();
    this.cancelRetry?.();
    if (!this.settled) {
      this.settled = true;
      this.prepare(false);
      this.finish(false);
    }
  }

  private schedule(): void {
    if (
      this.settled ||
      this.cancelQuiet !== undefined ||
      !this.service ||
      !this.outputs
    ) {
      return;
    }
    this.prepare(true);
    this.cancelQuiet = whenQuiet(() => {
      this.settled = true;
      this.finish(true);
    });
  }
}

/** Wait for the same quiet interval as launch, or stop when the store closes. */
export function waitForQuiet(signal: AbortSignal): Promise<void> {
  return waitUntil(signal, whenQuiet);
}

/** Owns one cancellable wait and releases it on completion or shutdown. */
export function waitUntil(
  signal: AbortSignal,
  schedule: (finish: () => void) => () => void,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const finish = (): void => {
      cancel();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const cancel = schedule(finish);
    signal.addEventListener('abort', finish, {once: true});
  });
}

function whenQuiet(ready: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = (): void => {
    const due = performance.now() + IDLE_DELAY_MS;
    timer = setTimeout(() => {
      if (performance.now() - due > BUSY_DELAY_MS) {
        schedule();
      } else {
        ready();
      }
    }, IDLE_DELAY_MS);
  };
  schedule();
  return () => clearTimeout(timer);
}
