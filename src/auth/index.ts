import { useStore } from 'zustand';

import { getDb } from '@/db/client';

import { createAuthService, type AuthService, type AuthState } from './authService';
import { platformDeps } from './platform';

export type { AuthState, AuthStatus, ConnectResult } from './authService';
export { platformDeps };

let instance: AuthService | null = null;

/** The app-wide auth service (lazy: opens the database on first use). */
export function getAuthService(): AuthService {
  instance ??= createAuthService({
    db: getDb(),
    secrets: platformDeps.secrets,
    createJar: platformDeps.createJar,
    clientOptions: platformDeps.clientOptions,
  });
  return instance;
}

export function useAuth<T>(selector: (s: AuthState) => T): T {
  return useStore(getAuthService().store, selector);
}
