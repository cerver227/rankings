// Permite que la app abra sin internet. Subí la versión al cambiar archivos.
const CACHE = 'rankings-v16';
const FILES = ['./', './index.html', './app.js', './estilos.css', './config.js', './manifest.json', './icon.svg',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const CDN = 'https://cdn.jsdelivr.net/';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = req.url;
  // Librerías del CDN: versión fija, se guardan una vez.
  if (url.startsWith(CDN)) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res;
    })));
    return;
  }
  // Archivos de la app: primero la red, preguntando siempre si cambió (GitHub guarda copias 10 min);
  // sin conexión, lo guardado.
  if (new URL(url).origin === self.location.origin) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
  }
  // Todo lo demás (Supabase, mapas, Google) pasa directo.
});
