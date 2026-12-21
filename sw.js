// Cadence service worker: makes the app shell available offline.
// It only ever serves this site's own files. Model files are cached separately by the AI runtime.
const VERSION = 'cadence-v10';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/fonts/fraunces-latin-wght-normal.woff2', 'vendor/fonts/fraunces-latin-wght-italic.woff2', 'vendor/fonts/dm-sans-latin-wght-normal.woff2',
  'js/main.js', 'js/ui.js', 'js/store.js', 'js/crypto.js', 'js/llm.js', 'js/llm-worker.js', 'js/models.js', 'js/text.js', 'js/context.js', 'js/convo.js', 'js/generate.js', 'js/modes.js', 'js/onboarding.js', 'js/ocr.js', 'js/appearance.js', 'js/version.js', 'js/cloud.js', 'js/export-md.js',
  'js/views/auth.js', 'js/views/pages.js', 'js/views/match.js', 'js/views/recs.js', 'js/views/import.js', 'js/views/voice.js', 'js/views/settings.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('cadence-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // never touch cross-origin (model download) requests
  const big = url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (big) { // large, versioned libraries: cache first, fetched once when first needed
      if (hit) return hit;
      const res = await fetch(e.request); if (res.ok) cache.put(e.request, res.clone()); return res;
    }
    try { // app code: network first so updates arrive, cache when offline
      const res = await fetch(e.request); if (res.ok) cache.put(e.request, res.clone()); return res;
    } catch { return hit || (e.request.mode === 'navigate' ? cache.match('index.html') : Response.error()); }
  })());
});
