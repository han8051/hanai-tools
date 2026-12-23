/* HANAI Office: ① 폰 「공유 → HANAI Office」로 받은 문서를 넘겨줌 ② 인터넷이 없을 때도 열리게 앱 화면·부품을 받아 둠(네트워크 우선).
   문서 파일은 서버로 보내지 않고 이 기기 안(캐시)에서만 잠깐 보관했다가 화면이 열면 바로 지움. */
const CACHE = 'hanai-office-v3', SHARE = 'hanai-office-share';
const BASE = new URL('./', self.location).pathname;
const SHELL = ['office.html', 'office.webmanifest', 'office-icon-192.png', 'lib/moa.css', 'lib/moa-common.js', 'lib/moa-zip.js', 'lib/pako.min.js', 'lib/pdf-lib.min.js', 'lib/moa-pdf.js', 'lib/pdfjs.js', 'lib/pdfjs-worker.js', 'lib/pdfjs-data.js'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => fetch(u, {cache: 'no-cache'}).then(r => r.ok && c.put(BASE + u, r)).catch(() => {}))))); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('hanai-office-v') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method === 'POST' && u.pathname === BASE + 'office.html' && u.searchParams.has('share-target')){
    e.respondWith((async () => {
      try {
        const fd = await r.formData(); const files = fd.getAll('file').filter(f => f && f.size != null);
        const c = await caches.open(SHARE); for (const k of await c.keys()) await c.delete(k);
        let i = 0; for (const f of files) await c.put(BASE + 'shared/' + (i++), new Response(f, {headers: {'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'shared')}}));
        return Response.redirect(BASE + 'office.html?shared=' + files.length, 303);
      } catch(err){ return Response.redirect(BASE + 'office.html', 303); }
    })());
    return;
  }
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const p = u.pathname;
  const mine = p === BASE + 'office.html' || p.startsWith(BASE + 'lib/') || p.startsWith(BASE + 'office-');
  if (!mine) return;
  e.respondWith((async () => {
    // 앱 화면(office.html 등)은 브라우저 캐시를 건너뛰고 서버에 새 판이 있는지 꼭 확인(바뀐 게 없으면 304라 가벼움). 부품(lib)은 보통대로
    const fresh = !p.startsWith(BASE + 'lib/');
    try { const res = fresh ? await fetch(u.href, {cache: 'no-cache', credentials: 'same-origin'}) : await fetch(r); if (res.ok){ const c = await caches.open(CACHE); c.put(p, res.clone()); } return res; }
    catch(err){ const hit = await caches.match(p); if (hit) return hit; throw err; }
  })());
});
