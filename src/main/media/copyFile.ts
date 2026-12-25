import {randomUUID} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {mkdir, open, rename, rm, stat} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {Result} from '@core/common/result';

const WHOLE = 100;

/**
 * One file copy: the source, the target, the signal that cancels it, the
 * percent callback, and an optional temporary path to copy through.
 */
export interface CopyOptions {
  readonly from: string;
  readonly to: string;
  readonly signal: AbortSignal;
  /** Receives each whole percent once, as the copy reaches it. */
  readonly onPercent: (percent: number) => void;
  /** An importer-owned temporary path already named in its durable journal. */
  readonly temporary?: string;
  readonly existingFolder?: true;
}

/** Writes a copied file through to the disk, closing it before it is moved. */
async function flushToDisk(file: string): Promise<void> {
  await using handle = await open(file, 'r+');
  await handle.sync();
}

/**
 * Copies a file through a temporary file in the target folder and then
 * renames it into place, so a cancelled or failed copy leaves nothing behind.
 *
 * @returns The size in bytes, or why the copy failed. Never throws.
 */
export async function copyWithProgress({
  from,
  to,
  signal,
  onPercent,
  existingFolder,
  temporary = join(dirname(to), `.${basename(to)}.${randomUUID()}.tmp`),
}: CopyOptions): Promise<Result<number, string>> {
  try {
    const {size} = await stat(from);
    if (!existingFolder) {
      await mkdir(dirname(to), {recursive: true});
    }
    let copied = 0;
    let reported = -1;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        copied += chunk.length;
        const percent =
          size === 0 ? WHOLE : Math.floor((copied * WHOLE) / size);
        if (percent > reported) {
          reported = percent;
          onPercent(percent);
        }
        done(null, chunk);
      },
    });
    await pipeline(
      createReadStream(from),
      counter,
      createWriteStream(temporary, {flags: 'wx'}),
      {signal},
    );
    await flushToDisk(temporary);
    await rename(temporary, to);
    return {ok: true, value: size};
  } catch (error: unknown) {
    await rm(temporary, {force: true});
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
