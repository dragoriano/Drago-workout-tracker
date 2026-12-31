// Loaded by the generated service worker. Tapping an alert returns to the open app, or opens it.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { scope } = self.registration;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(scope));
      return open ? open.focus() : self.clients.openWindow(scope);
    }),
  );
});
