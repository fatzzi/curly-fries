/**
 * Browsers (including iPhone home-screen web apps) cannot run periodic background work, so the web
 * build syncs when opened and whenever the tab becomes visible again (see useAutoSync).
 */
export const BACKGROUND_SYNC_TASK = 'curly-fries-background-sync';
export const backgroundSyncSupported = false;

export async function applyBackgroundSync(_signedIn: boolean): Promise<void> {}
