/* RouteArt offline: de hele app staat na het eerste bezoek op je telefoon. */
const NAME = 'routeart-b4126e91c6', FILES = ['./', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('routeart-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope) || u.pathname.includes('/k/') || u.pathname.endsWith('plaatsen.json')) return; // kaarten bewaart de app zelf
  const key = e.request.mode === 'navigate' ? './' : e.request;
  // Is de bewaarde kopie weg (een andere app op dit adres kan die wissen), dan halen we hem opnieuw en bewaren we hem weer.
  e.respondWith(caches.open(NAME).then(c => c.match(key, { ignoreSearch: true }).then(r => r || fetch(e.request).then(n => { if (n.ok) c.put(key, n.clone()); return n; }))));
});
