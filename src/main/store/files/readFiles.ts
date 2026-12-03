import {readdir, readFile} from 'node:fs/promises';
import type {Result} from '@core/common/result';
import {ioFailureDetails} from '@core/common/ioFailure';
import type {FileError, LoadedFile} from '@core/schema/common/fileFormat';
import {isMissingFile} from '../../base/files/fsErrors';

/** Reads one file's text the way the schemas do. Never throws. */
export type ParseFile<T> = (
  text: string,
  file: string,
) => Result<LoadedFile<T>, FileError>;

/**
 * A file's text, `null` when the file doesn't exist, or why it couldn't be
 * read. Never throws.
 */
export async function readTextFile(
  file: string,
): Promise<Result<string | null, FileError>> {
  try {
    const bytes = await readFile(file);
    const value = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return {ok: true, value};
  } catch (error: unknown) {
    return isMissingFile(error)
      ? {ok: true, value: null}
      : {ok: false, error: readProblem(file, error)};
  }
}

/**
 * A file read through its schema, `null` when the file doesn't exist, or why
 * it couldn't be read or failed the schema. Never throws.
 */
export async function loadFile<T>(
  file: string,
  parse: ParseFile<T>,
): Promise<Result<LoadedFile<T> | null, FileError>> {
  const text = await readTextFile(file);
  if (!text.ok) {
    return text;
  }
  if (text.value === null) return {ok: true, value: null};
  const loaded = parse(text.value, file);
  return loaded.ok
    ? loaded
    : {ok: false, error: {...loaded.error, reasonKind: 'invalid-content'}};
}

/**
 * The names in a folder in sorted order, none when the folder doesn't exist,
 * or why it couldn't be read. Never throws.
 */
export async function listFolder(
  folder: string,
): Promise<Result<readonly string[], FileError>> {
  try {
    return {ok: true, value: (await readdir(folder)).sort()};
  } catch (error: unknown) {
    return isMissingFile(error)
      ? {ok: true, value: []}
      : {ok: false, error: readProblem(folder, error)};
  }
}

function readProblem(file: string, error: unknown): FileError {
  const message = error instanceof Error ? error.message : String(error);
  return {kind: 'read', file, field: '', message, ...ioFailureDetails(error)};
}
