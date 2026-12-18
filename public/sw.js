// Service worker: cai app ra man hinh + nhan thong bao day khi thoat app
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', (e) => {
  let data = { title: 'Yahoo Chat', body: 'Bạn có tin nhắn mới' };
  try { data = e.data.json(); } catch (err) {}
  const hien = () => self.registration.showNotification(data.title, {
    body: data.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: data.call ? [500, 200, 500, 200, 500, 200, 500, 200, 500] : [200, 100, 200],
    requireInteraction: !!data.call,
    tag: data.call ? 'cuoc-goi-den' : undefined,
    renotify: !!data.call
  });
  e.waitUntil(data.callEnd
    ? self.registration.getNotifications({ tag: 'cuoc-goi-den' })
        .then(ds => { ds.forEach(n => n.close()); return hien(); })
        .catch(() => hien())
    : hien());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return clients.openWindow('/');
  }));
});
