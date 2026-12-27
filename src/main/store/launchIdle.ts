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
  ): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    return new Promise(resolve => {
      let cancel: (() => void) | undefined;
      const finish = (ready: boolean): void => {
        stop();
        cancel?.();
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
      this.cancelRetry = () => finish(false);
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
