import type { KvStore } from '@/lib/idb';

import type { SecretStore } from './secrets';

/**
 * Browser secret store: values are AES-GCM encrypted with a WebCrypto key that is stored
 * non-extractable in IndexedDB, so the raw key bytes can't be read back out of the browser.
 *
 * Honest limits: this protects against someone reading the IndexedDB files off the disk; it does NOT
 * protect against script running on the page (XSS) or against someone using the unlocked browser.
 * That is why the web app keeps "stay signed in" off by default.
 */
const KEY_ID = 'aes-key';
const PREFIX = 'secret:';

interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

export function createWebSecretStore(
  kv: KvStore,
  subtle: SubtleCrypto = crypto.subtle,
): SecretStore {
  const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

  async function key(): Promise<CryptoKey> {
    const existing = await kv.get<CryptoKey>(KEY_ID);
    if (existing) return existing;
    const fresh = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    await kv.set(KEY_ID, fresh);
    return fresh;
  }

  return {
    async get(name) {
      const sealed = await kv.get<Sealed>(PREFIX + name);
      if (!sealed) return null;
      try {
        const plain = await subtle.decrypt(
          { name: 'AES-GCM', iv: sealed.iv },
          await key(),
          sealed.data,
        );
        return new TextDecoder().decode(plain);
      } catch {
        return null; // wrong/lost key or tampered data: treat as absent
      }
    },
    async set(name, value) {
      const iv = random(12);
      const data = await subtle.encrypt(
        { name: 'AES-GCM', iv },
        await key(),
        new TextEncoder().encode(value),
      );
      await kv.set(PREFIX + name, { iv, data } satisfies Sealed);
    },
    async delete(name) {
      await kv.delete(PREFIX + name);
    },
  };
}
