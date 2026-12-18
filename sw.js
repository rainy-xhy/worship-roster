// 離線使用：有網路時一律抓最新版（不用瀏覽器暫存），沒網路時用快取
const CACHE = 'roster-v33';
const FILES = ['./', 'index.html', 'app.js', 'scheduler.js', 'importer.js', 'demo.js', 'art.js', 'about.js', 'config.js', 'style.css', 'form.html', 'form.js', 'manifest.json', 'icon-180.png', 'img/cross.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => fetch(new Request(f, { cache: 'reload' })).then(r => r.ok && c.put(f, r)).catch(() => {})))).then(() => self.skipWaiting())));
// 新版接手時：清掉舊快取，並讓已開著的頁面自己重新載入一次，這樣按一次重新整理就是最新版
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k !== CACHE);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  if (old.length) for (const c of await self.clients.matchAll({ type: 'window' })) { try { await c.navigate(c.url); } catch (e) {} }
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const same = new URL(e.request.url).origin === location.origin;
  e.respondWith(
    fetch(same ? new Request(e.request, { cache: 'no-store' }) : e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
