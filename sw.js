// 把下載過的檔存在手機瀏覽器裡：第二次打開不用再下載（展覽前先開過一次就好）
//   data/、vendor/（大檔，換內容時一定換檔名或改 VERSION）：有存就直接用，沒有才下載
//   其他（網頁、程式，都很小）：先上網拿最新的，網路不通才用存的；每次都跟伺服器確認有沒有更新（不然剛更新的 10 分鐘內會新舊混著用）
//   資料有改就把 VERSION 加一，舊的存檔會整個清掉
const VERSION = 'dz-3';
const GONE = ['/vendor/dzm3/', '/vendor/dzm4/', '/vendor/dzm5/', '/vendor/dzm6/', '/vendor/dzm7/', '/vendor/dzm8/', '/vendor/dzm9/', '/vendor/dzm10/', '/data/ar/kpnet52.g', '/data/ar/kpnet52.w16', '/data/ar/kpnet52m.g', '/data/ar/kpnet52m.w16', '/data/ar/kpnet54c.g', '/data/ar/kpnet54c.w16', '/data/ar/kpnet57.g', '/data/ar/kpnet57.w16', '/data/DzHand2.woff', '/data/DzHand3.woff'];      // 換了名字或不用了的大檔（辨識引擎、AI、手寫字）：舊的從手機裡刪掉，其他的不用重新下載
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    const c = await caches.open(VERSION);
    for (const r of await c.keys()) if (GONE.some(g => r.url.endsWith(g) || (g.endsWith('/') && r.url.includes(g)))) await c.delete(r);
    await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
    const req = e.request, url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
    const scope = new URL(self.registration.scope).pathname, rel = url.pathname.slice(scope.length);
    const big = rel.startsWith('data/') || rel.startsWith('vendor/');
    e.respondWith((async () => {
        const c = await caches.open(VERSION);
        if (big) {
            const hit = await c.match(req, { ignoreSearch: true });
            if (hit) return hit;
            const r = await fetch(req);
            if (r.ok) c.put(req, r.clone()).catch(() => { });
            return r;
        }
        try {
            const r = await fetch(req, { cache: 'no-cache' });
            if (r.ok) c.put(req, r.clone()).catch(() => { });
            return r;
        } catch (err) {
            const hit = await c.match(req, { ignoreSearch: true });
            if (hit) return hit;
            throw err;
        }
    })());
});
