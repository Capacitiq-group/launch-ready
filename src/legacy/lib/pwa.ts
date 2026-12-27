const DELEGATED_PREVIEW_HOST = "id-preview--bae1593b-69a8-47d3-aa8a-c7f1e2e3fd86.lovable.app";

function isPreviewOrDevelopmentHost(hostname: string): boolean {
  return (
    /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+\.(?:lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(hostname) ||
    /^project--[a-z0-9-]+-dev\.(?:lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(hostname) ||
    hostname === "lovableproject.com" || hostname.endsWith(".lovableproject.com") ||
    hostname === "lovableproject-dev.com" || hostname.endsWith(".lovableproject-dev.com") ||
    hostname === "beta.lovable.dev" || hostname.endsWith(".beta.lovable.dev")
  );
}

async function unregisterAppWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations
    .filter((registration) => registration.active?.scriptURL.endsWith("/sw.js"))
    .map((registration) => registration.unregister()));
}

export async function registerAppPwa(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const hostname = window.location.hostname.toLowerCase();
  const blocked = !import.meta.env.PROD || window.self !== window.top ||
    isPreviewOrDevelopmentHost(hostname) ||
    hostname === DELEGATED_PREVIEW_HOST ||
    new URL(window.location.href).searchParams.get("sw") === "off";

  if (blocked) {
    await unregisterAppWorker().catch(() => undefined);
    return;
  }

  const registration = await navigator.serviceWorker.register("/sw.js");
  const cache = await caches.open(`workbox-runtime-${registration.scope}`);
  await cache.match(window.location.pathname).then(async (entry) => {
    if (!entry) await cache.add(window.location.pathname);
  }).catch(() => undefined);
}