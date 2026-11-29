import {safeStorage} from 'electron';
import {readFile, rm} from 'node:fs/promises';
import {writeFileAtomically} from './atomicWrite';

export interface EncryptedJson<T> {
  read(): Promise<T | null>;
  write(value: T): Promise<void>;
  clear(): Promise<void>;
}

/** Reads and writes one JSON value protected by the current user's safeStorage. */
export function encryptedJson<T>(
  path: string,
  validate: (value: unknown) => value is T,
  invalid: string,
): EncryptedJson<T> {
  return {
    async read() {
      let data: Buffer;
      try {
        data = await readFile(path);
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ) {
          return null;
        }
        throw error;
      }
      checkEncryption();
      try {
        const value: unknown = JSON.parse(safeStorage.decryptString(data));
        if (validate(value)) return value;
      } catch {
        throw new Error(invalid);
      }
      throw new Error(invalid);
    },
    async write(value) {
      checkEncryption();
      const result = await writeFileAtomically(
        path,
        safeStorage.encryptString(JSON.stringify(value)),
      );
      if (!result.ok) throw new Error(result.error.message);
    },
    async clear() {
      await rm(path, {force: true});
    },
  };
}

function checkEncryption(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('암호화 저장소를 사용할 수 없습니다.');
  }
}
