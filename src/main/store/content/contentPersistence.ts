import type {LibraryDisk} from './libraryDisk';
import {basename} from 'node:path';
import {ioFailureDetails, type IoFailureKind} from '@core/common/ioFailure';
import type {Logger} from '../../base/log';
import type {WriteResult} from '../files/fileWriter';
import type {RecoveryTarget} from '../files/recoveryCopies';
import {MAX_WAITING_SAVES, type SaveFailureSink} from '../files/saveFailures';
import type {SaveRequest} from '../files/saver';

/** Saves and deletes the files of documents, with recovery copies. */
export interface DocumentFiles {
  preserveBroken?(file: string): Promise<WriteResult>;
  write(request: SaveRequest): Promise<WriteResult>;
  remove(target: RecoveryTarget): Promise<WriteResult>;
  /** Hears which files couldn't be written, and which were written again. */
  readonly failures?: SaveFailureSink | undefined;
}

type Pending = {reasonKind?: IoFailureKind} & (
  | {readonly kind: 'write'; readonly request: SaveRequest}
  | {readonly kind: 'remove'; readonly target: RecoveryTarget}
);

/** A file that was written, and how the write ended. */
export interface PersistedFile {
  readonly file: string;
  readonly result: WriteResult;
}

/**
 * Keeps the newest failed operation per file for a retry, and reports each
 * such file to the files' failure sink until it is written. A file's later
 * operation replaces its earlier one, so a delete supersedes a write that
 * waits and only the newest intent is retried.
 */
export class ContentPersistence {
  private readonly pending = new Map<string, Pending>();
  // NOTE(0913vision): The files whose newest operation failed; pending also
  // holds the ones still running, which the cap doesn't count.
  private readonly waiting = new Set<string>();

  constructor(
    private readonly files: DocumentFiles,
    private readonly log: Logger,
    private readonly callbacks: {
      readonly disk?: LibraryDisk | undefined;
      readonly nameOf?: ((file: string) => string) | undefined;
      readonly onSaved?: (target: RecoveryTarget) => void;
    } = {},
  ) {}

  write(request: SaveRequest): Promise<WriteResult> {
    return this.perform({kind: 'write', request});
  }

  remove(target: RecoveryTarget): Promise<WriteResult> {
    return this.perform({kind: 'remove', target});
  }

  /**
   * Whether an edit may write or delete these files: each waits already, or
   * fewer than {@link MAX_WAITING_SAVES} files wait.
   */
  admits(files: readonly string[]): boolean {
    return (
      this.waiting.size < MAX_WAITING_SAVES ||
      files.every(file => this.waiting.has(file))
    );
  }

  /** Shows the waiting files again, after an edit was refused at the cap. */
  remind(): void {
    this.files.failures?.remind();
  }

  pendingPaths(): readonly string[] {
    return [...this.pending.keys()];
  }

  /** Retries each pending file once, in the order the operations were asked. */
  async flush(): Promise<void> {
    await this.retryPending();
  }

  /** Retries the newest pending operations and returns their durability results. */
  async retryPending(): Promise<readonly PersistedFile[]> {
    const written: PersistedFile[] = [];
    for (const file of [...this.pending.keys()]) {
      const operation = this.pending.get(file);
      if (operation !== undefined) {
        written.push({file, result: await this.perform(operation)});
      }
    }
    return written;
  }

  /** Retries the newest operation of one file, if it still waits. */
  async retry(file: string): Promise<void> {
    const operation = this.pending.get(file);
    if (operation !== undefined) await this.perform(operation);
  }

  private async perform(operation: Pending): Promise<WriteResult> {
    const file =
      operation.kind === 'write'
        ? operation.request.target.file
        : operation.target.file;
    this.pending.set(file, operation);
    const result = await this.tryOperation(operation, file);
    if (!result.ok) {
      this.log.warn('could not persist a content file', result.error);
    }
    if (this.pending.get(file) === operation) {
      this.report(file, operation, result);
    }
    return result;
  }

  private report(file: string, operation: Pending, result: WriteResult): void {
    if (result.ok) {
      this.pending.delete(file);
      this.waiting.delete(file);
      if (operation.kind === 'write') {
        this.callbacks.disk?.saved(operation.request);
        this.callbacks.onSaved?.(operation.request.target);
      } else if (operation.target.kind === 'song') {
        this.callbacks.disk?.removed(operation.target.id);
      }
      this.files.failures?.saved(file);
      return;
    }
    this.waiting.add(file);
    if (result.error.reasonKind !== undefined) {
      operation.reasonKind = result.error.reasonKind;
    }
    this.files.failures?.waiting({
      file,
      name: this.callbacks.nameOf?.(file) ?? basename(file),
      ...(operation.reasonKind === undefined
        ? {}
        : {reasonKind: operation.reasonKind}),
      retry: () => this.retry(file),
    });
  }

  private async tryOperation(
    operation: Pending,
    file: string,
  ): Promise<WriteResult> {
    try {
      if (
        operation.kind === 'write' &&
        this.callbacks.disk &&
        operation.request.target.kind === 'song'
      ) {
        const refused = await this.callbacks.disk.check(operation.request);
        if (refused) return refused;
      }
      return await (operation.kind === 'write'
        ? this.files.write(operation.request)
        : this.files.remove(operation.target));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return {ok: false, error: {file, message, ...ioFailureDetails(error)}};
    }
  }
}
