// More Life HQ on the phone: shows the notifications HQ sends and opens the right screen when one is tapped.
// It keeps no copy of any page or record: HQ always loads from the server, behind the sign-in.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  var url = typeof d.url === 'string' && /^\/hq(\?|$)/.test(d.url) ? d.url : '/hq';
  // one line per subject in the tray (a tag replaces the earlier one of the same event), and each still makes itself heard
  e.waitUntil(self.registration.showNotification(d.title || 'More Life HQ', { body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, icon: '/img/icon-192.png', badge: '/img/icon-48.png', data: { url: url } }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/hq';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (new URL(c.url).pathname === '/hq' && 'focus' in c) { c.postMessage({ hqGo: url }); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

// The push service gave this device a new address: HQ learns it the next time the app is opened (94-bildirim.js).
self.addEventListener('pushsubscriptionchange', function (e) {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) { list.forEach(function (c) { c.postMessage({ hqResubscribe: 1 }); }); }));
});
