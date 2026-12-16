// Service worker toi thieu de trinh duyet cho phep cai app ra man hinh chinh
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
