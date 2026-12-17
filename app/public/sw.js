// Service worker: bewaart alleen de app zelf (opmaak, scripts, iconen) zodat hij snel opent.
// Strava-gegevens (/api) en inloggen (/auth) gaan altijd rechtstreeks over het netwerk.
const CACHE = 'sf-shell-v1';
const SHELL = ['/', '/app.css', '/runtime.js', '/strava.js', '/vendor/d3.min.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  // Eerst het netwerk (altijd de nieuwste versie), bij geen verbinding de bewaarde kopie.
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
