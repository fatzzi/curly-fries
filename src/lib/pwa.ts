import { Platform } from 'react-native';

/** Registers the service worker on the web build (production only: in dev it would cache stale code). */
export function registerServiceWorker() {
  if (
    Platform.OS !== 'web' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return;
  }
  if (__DEV__) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((all) => all.forEach((r) => void r.unregister()))
      .catch(() => {});
    return;
  }
  const register = () => void navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** True on an iPhone/iPad browser tab that hasn't been added to the Home Screen yet. */
export function shouldShowIosInstallHint(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  return ios && !standalone;
}
