import {safeStorage} from 'electron';
import {readFile, unlink, writeFile} from 'node:fs/promises';
import type {CredentialStore, OAuthCredentials} from './oauth';

/** Stores the OAuth credential in a safeStorage-encrypted file. */
export function credentialStore(path: string): CredentialStore {
  return {
    async read() {
      let data: Buffer;
      try {
        data = await readFile(path);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('암호화 저장소를 사용할 수 없습니다.');
      }
      const value: unknown = JSON.parse(safeStorage.decryptString(data));
      if (!isCredentials(value)) {
        throw new Error('저장된 로그인 정보를 읽을 수 없습니다.');
      }
      return value;
    },
    async write(value) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('암호화 저장소를 사용할 수 없습니다.');
      }
      await writeFile(path, safeStorage.encryptString(JSON.stringify(value)), {
        mode: 0o600,
      });
    },
    async clear() {
      try {
        await unlink(path);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    },
  };
}

function isCredentials(value: unknown): value is OAuthCredentials {
  if (!value || typeof value !== 'object') return false;
  return (
    'clientId' in value &&
    typeof value.clientId === 'string' &&
    'clientSecret' in value &&
    typeof value.clientSecret === 'string' &&
    'refreshToken' in value &&
    typeof value.refreshToken === 'string'
  );
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
