import * as SecureStore from 'expo-secure-store';

import type { StoredCookie } from '@/sakai/cookies';
import type { SakaiUser } from '@/domain';

/** Key/value store for secrets. The app uses SecureStore; tests use an in-memory map. */
export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export const expoSecretStore: SecretStore = {
  get: (key) => SecureStore.getItemAsync(key),
  // AFTER_FIRST_UNLOCK so a background sync can read the session while the phone is locked.
  set: (key, value) =>
    SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  delete: (key) => SecureStore.deleteItemAsync(key),
};

export class MemorySecretStore implements SecretStore {
  readonly data = new Map<string, string>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.data.set(key, value);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}

const SESSION_KEY = 'curlyfries.session';
const CREDENTIALS_KEY = 'curlyfries.credentials';

export interface StoredSession {
  baseUrl: string;
  cookies: StoredCookie[];
  user: SakaiUser | null;
  savedAt: string;
}

export interface StoredCredentials {
  username: string;
  password: string;
}

export async function loadSession(store: SecretStore): Promise<StoredSession | null> {
  return parse<StoredSession>(
    await store.get(SESSION_KEY),
    (v) => typeof v.baseUrl === 'string' && Array.isArray(v.cookies),
  );
}

export const saveSession = (store: SecretStore, s: StoredSession) =>
  store.set(SESSION_KEY, JSON.stringify(s));
export const deleteSession = (store: SecretStore) => store.delete(SESSION_KEY);

export async function loadCredentials(store: SecretStore): Promise<StoredCredentials | null> {
  return parse<StoredCredentials>(
    await store.get(CREDENTIALS_KEY),
    (v) => typeof v.username === 'string' && typeof v.password === 'string',
  );
}

export const saveCredentials = (store: SecretStore, c: StoredCredentials) =>
  store.set(CREDENTIALS_KEY, JSON.stringify(c));
export const deleteCredentials = (store: SecretStore) => store.delete(CREDENTIALS_KEY);

function parse<T>(raw: string | null, valid: (v: T) => boolean): T | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as T;
    return v && typeof v === 'object' && valid(v) ? v : null;
  } catch {
    return null;
  }
}
