// Konnexa: minimal service worker so phones offer "Instalar app".
// It caches nothing (the panel always shows live data); it only answers network requests as usual.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
// Tapping a notice (or its button) opens, or focuses, the panel on that chat or order.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/crm';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.navigate(url).then((w) => (w || c).focus());
      return self.clients.openWindow(url);
    }),
  );
});

// How each kind of notice looks: orders and "needs a person" vibrate hard and stay on screen until touched.
const STYLE = {
  order: { vibrate: [400, 120, 400, 120, 800], sticky: true, action: 'Ver pedido' },
  test: { vibrate: [400, 120, 400, 120, 800], sticky: true, action: 'Ver pedidos' },
  handoff: { vibrate: [300, 100, 300, 100, 300], sticky: true, action: 'Responder' },
  call: { vibrate: [300, 100, 300], sticky: true, action: 'Llamar' },
  message: { vibrate: [200, 100, 200], sticky: false, action: 'Responder' },
};

// A notice sent by the server (Konnexa can be closed). Open tabs also get it to show the animated alert; if the
// panel is in front on that same chat, the system notice stays quiet.
self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch (e) {}
  const url = d.url || '/crm';
  const kind = STYLE[d.kind] ? d.kind : 'message';
  const st = STYLE[kind];
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) c.postMessage({ type: 'konnexa-push', kind, title: d.title || 'Konnexa', body: d.body || '', url });
      const watching = list.some((c) => c.visibilityState === 'visible' && c.focused && c.url.indexOf(url) !== -1);
      if (watching && kind !== 'order' && kind !== 'test' && kind !== 'call') return;
      return self.registration.showNotification(d.title || 'Konnexa', {
        body: d.body || '',
        icon: '/pwa/icon-192.png',
        badge: '/pwa/icon-192.png',
        tag: d.tag || url,
        renotify: true,
        vibrate: st.vibrate,
        requireInteraction: st.sticky,
        actions: [{ action: 'open', title: st.action }],
        timestamp: Date.now(),
        data: { url },
      });
    }),
  );
});
