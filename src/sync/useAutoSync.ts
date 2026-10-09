import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth';

import { getSyncEngine, STALE_AFTER_MS } from './index';

/**
 * Syncs when the app is opened or brought back to the foreground (on the web: when the tab becomes
 * visible) and the last sync is older than 15 minutes. The very first sync is a full one.
 */
export function useAutoSync() {
  const status = useAuth((s) => s.status);

  useEffect(() => {
    if (status !== 'signedIn') return;
    const engine = getSyncEngine();
    const maybeSync = (reason: 'launch' | 'foreground') => {
      if (engine.getState().running || !engine.isStale(STALE_AFTER_MS)) return;
      void engine.run({ reason, full: engine.neverSynced() });
    };
    maybeSync('launch');
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') maybeSync('foreground');
    });
    return () => sub.remove();
  }, [status]);
}
