/* HANAI Books 오프라인 실행: 앱 화면(books.html)과 부품(lib)을 받아 두었다가 인터넷이 없을 때 꺼내 줌.
   인터넷이 되면 언제나 새것을 먼저 받음(네트워크 우선). 책 정리 문서는 앱이 IndexedDB에 따로 보관함. */
const CACHE = 'hanai-books-v2';
const IMG = 'hanai-books-img';   // 책 표지 그림 (오프라인에서도 보이게)
const BASE = new URL('./', self.location).pathname;
const SHELL = ['books.html', 'lib/moa.css', 'lib/moa-common.js', 'lib/moa-pdf.js', 'lib/pdfjs.js', 'lib/pdfjs-worker.js', 'lib/pdfjs-data.js', 'books.webmanifest', 'books-icon-192.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => fetch(u, {cache:'no-cache'}).then(r => r.ok && c.put(BASE + u, r)).catch(() => {})))));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hanai-books-') && k !== CACHE && k !== IMG) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (r.destination === 'image' && (u.origin !== location.origin || /\.(jpe?g|png|webp|gif)$/i.test(u.pathname))){
    e.respondWith((async () => {
      const c = await caches.open(IMG);
      try { const res = await fetch(r); if (res.ok || res.type === 'opaque') c.put(r.url, res.clone()); return res; }
      catch(err){ const hit = await c.match(r.url); if (hit) return hit; throw err; }
    })());
    return;
  }
  if (u.origin !== location.origin) return;
  const p = u.pathname;
  const mine = p === BASE + 'books.html' || p === BASE || p.startsWith(BASE + 'lib/') || p.startsWith(BASE + 'books-icon') || p === BASE + 'books.webmanifest';
  if (!mine) return;
  const key = p === BASE ? BASE + 'books.html' : p;
  e.respondWith((async () => {
    try {
      const res = await fetch(r);
      if (res.ok && !u.searchParams.has('vcheck')){ const c = await caches.open(CACHE); c.put(key, res.clone()); }
      return res;
    } catch(err){
      const hit = await caches.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});
