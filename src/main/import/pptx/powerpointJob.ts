import {join} from 'node:path';
import {Worker} from 'node:worker_threads';

/**
 * One bounded operation of the archive worker: read the slides, read the slide
 * size, or write the listed pictures. A `pictures` job fails when the file no
 * longer has the `digest` (SHA-256) it had at preview.
 */
export type PowerPointJob =
  | {readonly kind: 'read'; readonly path: string}
  | {readonly kind: 'size'; readonly path: string}
  | {
      readonly kind: 'scorePictures';
      readonly path: string;
      readonly folder: string;
    }
  | {
      readonly kind: 'pictures';
      readonly path: string;
      readonly digest: string;
      readonly pictures: ReadonlyArray<{
        readonly part: string;
        readonly target: string;
      }>;
    };

/** Runs each bounded archive operation away from the main event loop. */
export class PowerPointJobs {
  private readonly workers = new Map<Worker, PowerPointJob['kind']>();
  private disposed = false;

  run(job: PowerPointJob): Promise<unknown> {
    if (this.disposed) {
      return Promise.reject(new Error('PowerPoint import closed'));
    }
    return new Promise((resolve, reject) => {
      const worker = new Worker(join(__dirname, 'powerpointWorker.js'), {
        workerData: job,
      });
      this.workers.set(worker, job.kind);
      let answered = false;
      worker.once('message', (value: unknown) => {
        answered = true;
        resolve(value);
      });
      worker.once('error', reject);
      worker.once('exit', code => {
        this.workers.delete(worker);
        if (!answered) reject(new Error(`PowerPoint worker exited: ${code}`));
      });
    });
  }

  cancel(kind: PowerPointJob['kind']): void {
    for (const [worker, workerKind] of this.workers) {
      if (workerKind === kind) worker.terminate().catch(() => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const worker of this.workers.keys()) {
      worker.terminate().catch(() => undefined);
    }
  }
}
