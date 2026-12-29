/**
 * Register /sw.js once the window has finished loading.
 * Only runs in production builds — dev builds keep the cache off
 * so hot-reloading stays predictable.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch((error) => {
        console.error('[registerServiceWorker] Registration failed', error);
      });
  });
}
