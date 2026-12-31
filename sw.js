// Network first, so a push to GitHub shows up on the next launch; falls back to the
// saved copy when the gym has no signal. Add new files to FILES so they work offline.
const CACHE = 'workout-log-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['app', 'store', 'data', 'calc', 'ui', 'charts', 'stats', 'push'].map((f) => `js/${f}.js`)];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('workout-log-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    const saved = await cache.match(e.request, { ignoreSearch: true });
    if (!saved) return net;
    const slow = new Promise((ok) => setTimeout(ok, 2500, saved));
    return Promise.race([net.then((r) => (r.ok ? r : saved)).catch(() => saved), slow]);
  })());
});

// Rest alerts sent by js/push.js. iOS turns notifications off if a push shows nothing, so every push shows one.
self.addEventListener('push', (e) => {
  let expiring = false;
  try { expiring = e.data.json().event === 'subscription_expiring'; } catch { /* not JSON: treat it as a rest alert */ }
  const [title, body] = expiring ? ['Workout Log', 'Open the app to keep rest alerts on.'] : ['Rest over', 'Time for your next set.'];
  e.waitUntil(self.registration.showNotification(title, { body, icon: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => (open[0] ? open[0].focus() : self.clients.openWindow('./#/workout'))));
});
