/*
 * Summa service worker: makes the app open without internet.
 * Network first, so a new version shows up as soon as you're online (Safari kept old files before);
 * the cache is only the fallback when offline. Change VERSION with every release.
 */
var VERSION = 'summa-0.9.63';
var FILES = ['./', 'index.html', 'style.css', 'config.js', 'logic.js', 'statement.js', 'invoice.js', 'files.js', 'pet.js', 'app.js', 'analytics.js', 'logo.png', 'coins.png',
             'fonts/manrope-latin-wght-normal.woff2', 'fonts/manrope-latin-ext-wght-normal.woff2',
             'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(VERSION).then(function (c) { c.put(req, copy); });
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || caches.match('index.html'); });
    })
  );
});

// Push notifications. The text is built here from the copy of the user's data (see mirrorForPush
// in app.js): overdue first, then what's due today, otherwise "Test". The server sends no personal content;
// only a message the admin writes for everyone comes as text.
importScripts('logic.js');

function textFromData() {
  return caches.open('summa-data').then(function (c) { return c.match('state.json'); })
    .then(function (res) { return res ? res.json() : { items: [], paid: [] }; })
    .then(function (d) {
      var L = self.SummaLogic;
      var paid = (d.paid || []).concat(L.settleAuto(d.items || [], d.paid || [], L.todayISO()));
      return L.notificationText(d.items || [], paid, L.todayISO());
    })
    .catch(function () { return { title: '\ud83e\uddea Test', body: 'Nothing is due or late today' }; });
}

function countDue(d) {
  var L = self.SummaLogic, today = L.todayISO(), items = d.items || [], paid = d.paid || [];
  var manual = items.filter(function (it) { return !L.isAuto(it); });
  return L.overdue(items, paid, today).length + L.openPayments(manual, paid, today, today).length;
}

function readPayload(e) {
  try { return e.data ? e.data.json() : {}; } catch (err) { return {}; }
}

self.addEventListener('push', function (e) {
  var p = readPayload(e);
  // The admin's own text goes out as written; anything else is filled in from this phone's data.
  var text = p.mode === 'text' && p.title
    ? Promise.resolve({ kind: 'news', title: String(p.title), body: String(p.body || '') })
    : textFromData();
  e.waitUntil(text.then(function (n) {
    // Keep the icon badge in step too, where the worker is allowed to set it.
    caches.open('summa-data').then(function (c) { return c.match('state.json'); })
      .then(function (r) { return r ? r.json() : null; })
      .then(function (d) { if (d && self.navigator && self.navigator.setAppBadge) { var k = countDue(d); return k ? self.navigator.setAppBadge(k) : self.navigator.clearAppBadge(); } })
      .catch(function () {});
    return self.registration.showNotification(n.title, {
      body: n.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'summa-' + n.kind
    });
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) return list[i].focus();
    return self.clients.openWindow('./');
  }));
});
