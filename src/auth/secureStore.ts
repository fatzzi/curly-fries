import * as SecureStore from 'expo-secure-store';

import type { SecretStore } from './secrets';

/** Native secret store: iOS Keychain / Android Keystore via expo-secure-store. */
export const appSecretStore: SecretStore = {
  get: (key) => SecureStore.getItemAsync(key),
  // AFTER_FIRST_UNLOCK so a background sync can read the session while the phone is locked.
  set: (key, value) =>
    SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  delete: (key) => SecureStore.deleteItemAsync(key),
};
