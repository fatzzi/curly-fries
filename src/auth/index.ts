import { useStore } from 'zustand';

import { getDb } from '@/db/client';
import { NativeCookieJar } from '@/sakai/nativeCookieJar';

import { createAuthService, type AuthService, type AuthState } from './authService';
import { expoSecretStore } from './secrets';

export type { AuthState, AuthStatus, ConnectResult } from './authService';

let instance: AuthService | null = null;

/** The app-wide auth service (lazy: opens the database on first use). */
export function getAuthService(): AuthService {
  instance ??= createAuthService({
    db: getDb(),
    secrets: expoSecretStore,
    createJar: (baseUrl) => new NativeCookieJar(baseUrl),
  });
  return instance;
}

export function useAuth<T>(selector: (s: AuthState) => T): T {
  return useStore(getAuthService().store, selector);
}
