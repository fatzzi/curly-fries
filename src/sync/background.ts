import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { getAuthService } from '@/auth';
import { getBooleanSetting } from '@/db';
import { getDb } from '@/db/client';
import { log } from '@/lib/logger';

import { getSyncEngine } from './index';

export const BACKGROUND_SYNC_TASK = 'curly-fries-background-sync';
/** Minutes. Android (WorkManager) runs it at most this often; iOS decides on its own. */
const INTERVAL_MINUTES = 60;

/**
 * Must run at module load (imported from the root layout) so the OS can wake the app into it.
 * The task restores the saved session itself: in the background no screen has run `init()`.
 */
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const auth = getAuthService();
    if (auth.getState().status === 'loading') await auth.init();
    if (auth.getState().status !== 'signedIn') return BackgroundTask.BackgroundTaskResult.Success;
    const outcome = await getSyncEngine().run({ reason: 'background' });
    return outcome.status === 'failed'
      ? BackgroundTask.BackgroundTaskResult.Failed
      : BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    log.warn('background sync crashed', { reason: (e as Error).name });
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export const backgroundSyncSupported = true;

/** Registers or cancels the periodic task to match the user's setting (default on). */
export async function applyBackgroundSync(signedIn: boolean): Promise<void> {
  try {
    const wanted = signedIn && getBooleanSetting(getDb(), 'backgroundSync', true);
    const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (wanted && !registered) {
      if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available)
        return;
      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: INTERVAL_MINUTES,
      });
    } else if (!wanted && registered) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
    }
  } catch (e) {
    log.warn('background sync registration failed', { reason: (e as Error).name });
  }
}
