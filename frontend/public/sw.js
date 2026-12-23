/*
 * CROUS Monitor no longer uses browser push notifications (alerts are sent on
 * Telegram). This worker only exists to remove the one installed by version 1.0:
 * it unregisters itself and reloads the open tabs.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) client.navigate(client.url);
    })(),
  );
});
