/**
 * Purge every cache entry this origin controls, then ask the service worker
 * to drop its own state. Safe to call from any sign-out path.
 *
 * This function is intentionally defensive: if the Cache API is unavailable
 * (older browsers, SSR), it silently no-ops rather than throwing and aborting
 * the logout flow.
 */
export async function clearAllCaches(): Promise<void> {
  if (typeof window === 'undefined') return;

  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    } catch (error) {
      console.error('[clearAllCaches] Failed to clear Cache Storage', error);
    }
  }

  if ('serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      const worker = registration.active ?? registration.waiting ?? registration.installing;
      worker?.postMessage({ type: 'CLEAR_ALL_CACHES' });
    } catch {
      // Direct cache clear above already covered the sensitive state.
    }
  }
}
