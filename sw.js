// 離線使用：有網路時抓新版並更新快取，沒網路時用快取
const CACHE = 'roster-v19';
const FILES = ['./', 'index.html', 'app.js', 'scheduler.js', 'importer.js', 'demo.js', 'art.js', 'about.js', 'config.js', 'style.css', 'form.html', 'form.js', 'manifest.json', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
