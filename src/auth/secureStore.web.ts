import { openKv } from '@/lib/idb';

import type { SecretStore } from './secrets';
import { createWebSecretStore } from './webSecretStore';

let store: SecretStore | null = null;

/** Web secret store: encrypted IndexedDB (see webSecretStore.ts for what that does and doesn't protect). */
export const appSecretStore: SecretStore = {
  get: (key) => (store ??= createWebSecretStore(openKv('curlyfries-secrets'))).get(key),
  set: (key, value) =>
    (store ??= createWebSecretStore(openKv('curlyfries-secrets'))).set(key, value),
  delete: (key) => (store ??= createWebSecretStore(openKv('curlyfries-secrets'))).delete(key),
};
