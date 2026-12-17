// VERSION wird von docs\hochladen.ps1 ersetzt. 'lokal' = Entwicklung: der Worker fasst dann nichts an.
const VERSION = '20261217105159';
const CACHE = 'todos-' + VERSION;
const DATEIEN = ['index.html', 'app.js', 'daten.js', 'bild.js', 'logik.js', 'karte.js', 'grundriss.js', 'grundriss.css', 'stil.css', 'leaflet.css', 'leaflet.js', 'supabase.js', 'manifest.json', 'icon.png'];

self.addEventListener('install', e => {
  // cache: 'reload' umgeht den HTTP-Zwischenspeicher (GitHub Pages: 10 Minuten)
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // Nur eigene alte Caches löschen: unter derselben Adresse liegen andere Apps.
  e.waitUntil(caches.keys()
    .then(namen => Promise.all(namen.filter(n => n.startsWith('todos-') && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (VERSION === 'lokal' || r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  // Nur den eigenen Cache fragen (caches.match würde auch fremde durchsuchen).
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: true }))
    .then(treffer => treffer || fetch(r)));
});
