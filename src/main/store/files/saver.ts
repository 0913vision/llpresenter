import {constants} from 'node:fs';
import {copyFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {InTurnByKey} from '@core/common/inTurn';
import {ioFailureDetails} from '@core/common/ioFailure';
import {backupFolderName} from './backup';
import {mainStall} from '../../base/mainStall';
import {
  writeFileAtomically,
  type WriteProblem,
} from '../../base/files/atomicWrite';
import {FileWriter, type WriteFile, type WriteResult} from './fileWriter';
import type {RecoveryCopies, RecoveryTarget} from './recoveryCopies';

/** The text to write over a file, and where its recovery copies go. */
export interface SaveRequest {
  readonly target: RecoveryTarget;
  readonly text: string;
}

/**
 * What the saver uses: the recovery copies, where copy problems go, an optional
 * hook for the result of a copy, and optionally the text writer.
 */
export interface SaverOptions {
  readonly copies: Pick<RecoveryCopies, 'keepPrevious'>;
  readonly reportCopyProblem: (problem: WriteProblem) => void;
  readonly onCopyResult?: (file: string, ok: boolean) => void;
  /** Writes the text. An atomic write by default. */
  readonly writeText?: WriteFile<string>;
}

/**
 * Saves a file the safe way: it keeps a recovery copy of the previous version,
 * then writes the new text atomically. The copy and the write of a file run as
 * one step, one save at a time and in the order asked for, so a copy that
 * finishes late can never let an older text win. A recovery copy that fails is
 * reported, and the save still goes ahead, because losing the operator's edit
 * is worse than missing one copy.
 */
export class Saver {
  private readonly broken = new Set<string>();
  private readonly preserving = new InTurnByKey<string>();
  private readonly writer = new FileWriter<SaveRequest>((_file, request) =>
    this.copyThenWrite(request),
  );
  private readonly writeText: WriteFile<string>;

  constructor(private readonly options: SaverOptions) {
    this.writeText = options.writeText ?? writeFileAtomically;
  }

  save(request: SaveRequest): Promise<WriteResult> {
    return this.writer.write(request.target.file, request);
  }

  /** Records a failed primary settings read, independently of recovery preferences. */
  markBroken(file: string): void {
    this.broken.add(file);
  }

  /** Also used before a bundle transaction replaces settings files. */
  async preserveBroken(file: string): Promise<WriteResult> {
    if (!this.broken.has(file)) return {ok: true, value: undefined};
    return this.preserving.run(file, async () => {
      if (!this.broken.has(file)) return {ok: true, value: undefined};
      const extension = extname(file);
      const stamp = backupFolderName(new Date())
        .replaceAll('-', '')
        .replace('_', '-');
      const copy = `${file.slice(0, -extension.length)}.broken-${stamp}${extension}`;
      try {
        await copyFile(file, copy, constants.COPYFILE_EXCL);
        this.broken.delete(file);
        return {ok: true, value: undefined};
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        const problem = {
          file,
          message: `Could not preserve ${file} as ${copy}: ${reason}`,
          ...ioFailureDetails(error),
        };
        this.options.reportCopyProblem(problem);
        return {ok: false, error: problem};
      }
    });
  }

  /** Resolves once every save asked for so far has finished. */
  idle(): Promise<void> {
    return this.writer.idle();
  }

  private async copyThenWrite({
    target,
    text,
  }: SaveRequest): Promise<WriteResult> {
    const finish = mainStall.busy('save');
    try {
      const preserved = await this.preserveBroken(target.file);
      if (!preserved.ok) return preserved;
      const copied = await this.options.copies.keepPrevious(target);
      this.options.onCopyResult?.(target.file, copied.ok);
      if (!copied.ok) {
        this.options.reportCopyProblem(copied.error);
      }
      return await this.writeText(target.file, text);
    } finally {
      finish();
    }
  }
}
