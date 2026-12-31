// Web push
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(payload.title || 'Our Little Space ♡', {
      body: payload.body || 'You have a new message.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag || 'ols-message',
      data: { url: payload.url || '/chat' },
    });
    const shown = await self.registration.getNotifications();
    if (self.navigator.setAppBadge) await self.navigator.setAppBadge(shown.length).catch(() => undefined);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/chat';
  event.waitUntil((async () => {
    const [client] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!client) return self.clients.openWindow(url);
    await client.focus();
    if (client.navigate) await client.navigate(url).catch(() => undefined);
  })());
});

