import {encryptedJson} from '../base/files/encryptedJson';
import type {CredentialStore, OAuthCredentials} from './oauth';

/** Stores the OAuth credential in a safeStorage-encrypted file. */
export function credentialStore(path: string): CredentialStore {
  return encryptedJson(
    path,
    isCredentials,
    '저장된 로그인 정보를 읽을 수 없습니다.',
  );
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
