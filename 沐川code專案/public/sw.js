// 只負責手機通知，不快取任何頁面或資料
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* 內容讀不到時顯示一般提示 */ }
  e.waitUntil(self.registration.showNotification(d.title || '沐川有新的通知', { body: d.body || '請開啟系統查看。', icon: './img/icon-192.png', badge: './img/badge.png', tag: d.title, data: d.url || '/#/notices' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data, self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (w) => { if (!w[0]) return self.clients.openWindow(url); await w[0].focus(); return w[0].navigate(url); }));
});
