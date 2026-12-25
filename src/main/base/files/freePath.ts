import {access} from 'node:fs/promises';
import {extname, join} from 'node:path';
/** How many numbered names a copy tries before it gives up. */
export const MAX_NAME_TRIES = 1000;

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * A free path for a file name in a folder: the name itself, else the name with
 * " (2)", " (3)", and so on before its extension.
 *
 * @returns Null when every numbered name up to {@link MAX_NAME_TRIES} exists.
 */
export async function freePath(
  folder: string,
  fileName: string,
  reserved?: Set<string>,
): Promise<string | null> {
  const extension = extname(fileName);
  const stem = fileName.slice(0, fileName.length - extension.length);
  for (let number = 1; number <= MAX_NAME_TRIES; number++) {
    const suffix = number === 1 ? '' : ` (${number})`;
    const limit = 255 - extension.length - suffix.length;
    const base = stem
      .slice(0, limit)
      .replace(/[\uD800-\uDBFF]$/u, '')
      .trimEnd();
    if (base === '') return null;
    const name = base + suffix + extension;
    const path = join(folder, name);
    if (!(await exists(path)) && !reserved?.has(path.toLowerCase())) {
      reserved?.add(path.toLowerCase());
      return path;
    }
  }
  return null;
}
