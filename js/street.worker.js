// 街景的背景執行緒：載資料、算站的位置、生成粒子（street.js＝Unity 的 DzStreet.cs 搬過來的；這裡只做 DzSkyMode 裡呼叫它的那幾段）
//   收：{ id, op, ... }　回：{ id, ok, ... }；進度另外發 { type: 'status', text }
import * as S from './street.js';
import { fetchBytes, fetchBlob, fetchText, NETLOG } from './net.js';
import { SkyGlow } from './sky.js';
import { LoadFar, FarOn, Overlook, HILLTOP } from './far.js';
import { FarDay } from './farday.js';

const V = v => [v.x, v.y, v.z];
// Unity 的網格（每片 4 個頂點、每個頂點 40 bytes）→ 網頁版的資料（每顆 40 bytes：中心 3f、軸 a 3h、軸 b 3h、e 4h、顏色＋種類 4 bytes、飄多遠＋容不容易飄 2 個 16 位元）
function toInst(b) {
    const n = b.n, out = new ArrayBuffer(n * 40), oi = new Int32Array(out), ou = new Uint16Array(out);
    const vi = new Int32Array(b.vbuf), vu = new Uint16Array(b.vbuf);
    const put = (s, q) => {                              // q＝來源第幾片 → s＝寫到第幾顆
        const f = q * 40, u = q * 80, o = s * 10, w = s * 20;
        oi[o] = vi[f]; oi[o + 1] = vi[f + 1]; oi[o + 2] = vi[f + 2];
        ou[w + 6] = vu[u + 8]; ou[w + 7] = vu[u + 9]; ou[w + 8] = vu[u + 10]; ou[w + 9] = vu[u + 12]; ou[w + 10] = vu[u + 13]; ou[w + 11] = vu[u + 14];
        ou[w + 12] = vu[u + 16]; ou[w + 13] = vu[u + 17]; ou[w + 14] = vu[u + 18]; ou[w + 15] = vu[u + 19];
        oi[o + 8] = vi[f + 3]; ou[w + 18] = b.h[q * 2]; ou[w + 19] = b.h[q * 2 + 1];
    };
    for (let s = 0; s < n; s++) put(s, s);
    return { inst: out, n, nPt: b.nPt, seg: b.seg };
}

async function bytes(url, need = true) {
    try { return await fetchBytes(url); } catch (e) { if (need) throw e; return null; }
}
// 房子底（看不見，只用來擋住後面的粒子）照「從這裡看」的方向排好（0.74）：第 0 段＝跨很多方向的，再來 32 個方向各一段 → 鏡頭外的方向不用送。off＝每段從第幾個索引開始（34 個）
let OW = null;
function occl(eye) {
    if (!OW) { const w = S.WorldMesh(); OW = { v: w.attrs.POSITION, t: w.index }; }
    const { v, t } = OW, nv = v.length / 3, nt = t.length / 3, an = new Float32Array(nv), key = new Uint8Array(nt), at = new Int32Array(35);
    for (let i = 0, j = 0; i < nv; i++, j += 3) an[i] = Math.atan2(v[j] - eye.x, v[j + 2] - eye.z) * 16 / Math.PI;
    for (let i = 0, j = 0; i < nt; i++, j += 3) {
        const a = an[t[j]]; let b = an[t[j + 1]] - a, c = an[t[j + 2]] - a, s = 0; b -= 32 * Math.round(b / 32); c -= 32 * Math.round(c / 32);
        const lo = Math.min(0, b, c); if (Math.max(0, b, c) - lo < 1.98) s = 1 + (((Math.floor(a + lo) % 32) + 32) % 32);              // 最多跨到後面兩個方向
        key[i] = s; at[s + 1]++;
    }
    for (let k = 0; k < 33; k++) at[k + 1] += at[k];
    const off = new Int32Array(34); for (let s = 0; s <= 33; s++) off[s] = at[s] * 3;
    const index = new Uint32Array(nt * 3); for (let i = 0, j = 0; i < nt; i++, j += 3) { const o = at[key[i]]++ * 3; index[o] = t[j]; index[o + 1] = t[j + 1]; index[o + 2] = t[j + 2]; }
    return { index, off };
}
let base = 'data/', W = null, skyO = [0, 0];                          // W＝新四塊的哪一個街景視窗（null＝原本大直街那一塊）；skyO＝這個視窗的原點離整區西南角多遠
// 遠景的地圖（整區共用一份，deflate 壓過）；瀏覽器不會解壓縮、或下載不到，就沒有遠景，其他照舊
async function farMap() {
    try { return new Uint8Array(await new Response(new Blob([await fetchBytes(base + 'M50_far.bin')]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    catch (e) { console.warn('遠景讀不到', e); return null; }
}
// 山上的站位：附近找看得最遠的地方，樹擋住才抬高眼睛（lift）；look＝一開始看哪邊
function hill(r, maxR = 45) {
    if (!FarOn() || S.PanoAt(r.stand)) return r;
    const [ox, oz] = org, o = Overlook(r.stand.x + ox, r.stand.z + oz, (x, z) => S.OpenAt(x - ox, z - oz, 2), maxR); if (!o) return r;
    const x = o.x - ox, z = o.z - oz; return { ...r, stand: { x, y: S.Ground(x, z), z }, lift: o.lift, look: [o.az, o.alt] };
}
const place = (r, at) => ({ stand: V(r.stand), kind: r.kind, houseAt: V(at), lift: r.lift || 0, look: r.look, open: r.look ? null : S.OpenDist(r.stand) });
let org = [0, 0];
async function load() {
    const say = text => postMessage({ type: 'status', text }), f = n => base + (W && W.name ? 'w/' + W.name : 'T21') + '_' + n;
    say('載入街景資料…');
    org = W ? [W.ox, W.oz] : [0, 0]; S.SetOrigin(org[0], org[1]);
    const [bld, gnd, pts, phys, ortho, trees, lmavg, list, fm] = await Promise.all([
        bytes(f('bld.bytes')), bytes(f('gnd.bytes')), W && W.name ? new Uint8Array(4) : bytes(base + 'T21_street_pts.bytes'), W && W.name ? null : bytes(base + 'T21_mesh.bytes'),
        orthoJpg(f('ortho.jpg')), bytes(f('trees.bytes'), false), bytes(f('lmavg' + (W && W.b || '') + '.bytes'), false),
        fetchText(base + (W ? 'Pmx/M50_pmx.txt' : 'Pmx/pmx_list.txt')).catch(() => null), farMap(),
    ]);
    LoadFar(fm);
    say('整理街道和房子…');
    // 順序照 DzSkyMode：LoadOrtho → LoadTrees → Load → LoadPanos；光照圖平均表（DzSkyMode.LoadLm）
    if (ortho) S.LoadOrtho(ortho);
    if (trees) S.LoadTrees(trees);
    S.Load(bld, gnd, pts, phys);
    S.LoadPanos(W ? S.PanosIn(list, org[0], org[1]) : list);
    if (lmavg) S.SetLmAvg(lmavg);
    return { st: { LM_LAMP_MAX: S.LM_LAMP_MAX, LM_WIN_MAX: S.LM_WIN_MAX, LM_SKY_MAX: S.LM_SKY_MAX, LmMean: S.LmMean }, info: S.LoadInfo, panos: S.Panos.length };
}
// 空拍圖：下載的是 JPEG（1.1 MB，tools/shrink_street.py 從 T21_ortho.bytes 轉的），解回 LoadOrtho 要的格式（寬、高兩個 int＋RGB，第 0 列在最上面）
async function orthoJpg(url) {
    try {
        const a = await pixels(url), n = a.w * a.h, out = new Uint8Array(8 + n * 3), dv = new DataView(out.buffer);
        dv.setInt32(0, a.w, true); dv.setInt32(4, a.h, true);
        for (let i = 0, j = 8, k = 0; i < n; i++, k += 4) { out[j++] = a.px[k]; out[j++] = a.px[k + 1]; out[j++] = a.px[k + 2]; }
        return out;
    } catch (e) { console.warn('空拍圖讀不到', e); return null; }
}
// 圖片解成像素（DzSkyMode.LoadPano）：照片和遮罩都是「第 0 列在最上面」
async function pixels(url) {
    const bmp = await createImageBitmap(await fetchBlob(url), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    x.drawImage(bmp, 0, 0); bmp.close();
    return { px: new Uint8Array(x.getImageData(0, 0, c.width, c.height).data.buffer), w: c.width, h: c.height };
}
const lum = p => { const r = S.StreetLum(p); return { ok: r.ok, lamp: r.lamp, win: [r.win.x, r.win.y, r.win.z, r.win.w] }; };
// DzSkyMode.SetPlace：站在 stand、眼睛高 1.6 公尺，生成那裡看出去的粒子
async function build(pl) {
    const stand = { x: pl.stand[0], y: pl.stand[1], z: pl.stand[2] }, eye = { x: stand.x, y: Math.fround(stand.y + S.EYE + (pl.lift || 0)), z: stand.z };
    const t0 = performance.now(), p = pl.lift ? null : S.PanoAt(stand);
    let pp = null, pano = null, panoInfo = null;
    if (p) {
        const k = String(p.k).padStart(2, '0'), url = base + 'Pmx/p_' + k + '.jpg', maskUrl = base + 'Pmx/p_' + k + '_m.png';
        try {
            const [a, m] = await Promise.all([pixels(url), pixels(maskUrl)]);
            pp = { p, px: a.px, w: a.w, h: a.h, mask: m.px, mw: m.w, mh: m.h, topDown: true };
            pano = { url, maskUrl }; panoInfo = { yaw: p.yaw, gain: p.gain, who: p.who };
        } catch (e) { console.warn('實景照片讀不到', e); }
    }
    const t1 = performance.now(), b = S.BuildData(eye, S.BUDGET, pp);
    const t2 = performance.now(), r = toInst(b), occ = occl(eye), t3 = performance.now();
    return {
        ...r, occ, edge: b.edge, spacing: b.A, eye: V(b.eye), stand: pl.stand, kind: pl.kind, houseAt: pl.houseAt || [0, 0, 0], isDefault: !!pl.isDefault, hill: FarOn() && stand.y > HILLTOP, src: pl, info: b.info, ms: b.stats.ms,
        pano, panoInfo, sky2: b.sky2, lumStand: lum(stand), lumEye: lum(eye), lightFactor: S.LightFactor(stand),
        tm: { pano: t1 - t0, build: t2 - t1, inst: t3 - t2 },
    };
}

let skyOn = false;
const skyP = s => [s[0] + skyO[0], s[1], s[2] + skyO[1]];
// 直直走過去會不會穿過（或擦到）房子：看路線和左右各 0.6 公尺（原貌：擋路的牆要開一個洞）
function through(a, b) {
    const dx = b.x - a[0], dz = b.z - a[2], L = Math.hypot(dx, dz), sx = -dz / L * 0.6, sz = dx / L * 0.6;
    for (let t = 0; t < L; t += 0.25) for (let k = -1; k < 2; k++) if (!S.OpenAt(a[0] + dx * t / L + sx * k, a[2] + dz * t / L + sz * k, 0)) return true;
    return false;
}
const ops = {
    async load(m) { base = m.base || base; W = m.win || null; skyO = W ? W.sky : [0, 0]; const r = await load(); r.dl = NETLOG.splice(0); return r; },
    // nb＝前面幾個頂點是房子（後面是地面）；sk＝最後面幾個頂點是山坡一階一階的側面（原貌的白天才畫）
    world() { const a = S.WorldMesh().attrs, s = S.StepWalls(), n = a.POSITION.length, pos = new Float32Array(n + s.length); pos.set(a.POSITION); pos.set(s, n); let nb = 0; while (a.COLOR[nb * 4 + 3] === 255) nb++; return { pos, nb, sk: s.length / 3 }; },
    // 0.80 原貌：從這裡看出去，模型範圍以外白天的樣子（整區座標）
    farDay(m) { return FarDay(m.eye[0], m.eye[1], m.eye[2], m.w) || {}; },
    // 測試用（DiyGlow.FxPlaces）：直接指定地面上的一點
    go(m) { const hit = { x: m.x, y: S.Ground(m.x, m.z), z: m.z }; return place(m.raw ? S.Place(hit) : hill(S.Place(hit)), hit); },
    defaultPlace() { return { stand: V(S.DefaultStand()), kind: S.Kind.Street, houseAt: [0, 0, 0], isDefault: true }; },
    // 在桌上模型點兩下（DzSkyMode.RequestStreet）：o、d＝光點座標（實體公尺，z 朝北）裡的視線
    enter(m) {
        const o = S.LocalToReal(m.o), hit = S.Raycast(o, m.d);
        if (!hit || hit.ok === false) return null;
        const h = hit.hit || hit; return place(hill(S.Place(h)), h);
    },
    // 新四塊：主程式已經算好打到模型的哪裡（視窗裡的真實公尺）。模型上的山比真的矮，高度不能直接用 → 從正上方往下找
    enterHit(m) { return ops.enterAt({ x: m.h[0], z: m.h[2] }); },
    // 街景裡點兩下（DzSkyMode.WalkTo）：從眼睛往 d 看過去
    walk(m) {
        if (m.fix) { const y = S.Ground(m.stand[0], m.stand[2]); m.stand = [m.stand[0], y, m.stand[2]]; m.eye = [m.eye[0], y + S.EYE + (m.lift || 0), m.eye[2]]; }   // 換視窗：地面高度用新視窗的
        const hit = S.Raycast(m.eye, m.d), has = !!hit && hit.ok !== false, h = has ? (hit.hit || hit) : { x: 0, y: 0, z: 0 };
        const r0 = S.PlaceToward(m.stand, has, h, m.dh), r = r0.ok ? hill(r0, 12) : r0;
        return { ok: r.ok, ...place(r, r.at), far: Math.hypot(r.stand.x - m.stand[0], r.stand.z - m.stand[2]), thru: through(m.stand, r.stand) };
    },
    async build(m) { const r = await build(m.pl); r.skyT = skyOn ? SkyGlow.Trace(skyP(m.pl.stand)) : null; r.dl = NETLOG.splice(0); return r; },
    // 天空光照（sky.js 的 SkyGlow.Trace）：在這裡算，主畫面才不會停一下
    skySrc(m) { SkyGlow.SetSource(m.src); skyOn = true; },
    sky(m) { SkyGlow.SetSource(m.src); skyOn = true; return { T: SkyGlow.Trace(SkyGlow.Center()) }; },
    skyAt(m) { return { T: SkyGlow.Trace(skyP(m.stand)) }; },
    // 0.60 小人放到地圖上（DzSkyMode.RequestStreetAt）：真實公尺 (x, z) 從正上方往下找落腳點，跟點兩下一樣站上去
    enterAt(m) {
        const hit = S.Raycast({ x: m.x, y: 2000, z: m.z }, { x: 0, y: -1, z: 0 });
        if (!hit || hit.ok === false) return null;
        return place(hill(S.Place(hit.hit)), hit.hit);
    },
    // 0.59 小地圖的圖層（DzControlUI.BuildMapPixels）：房子外框、雞南山邊界、模型邊界畫成細線；回傳每格的不透明度（第 0 列＝z＝0）
    async mapLines() {
        let zf = null;
        try { zf = new Uint8Array(await bytes(base + 'T21_zone_fine.bytes', false) || new ArrayBuffer(0)); } catch (e) { zf = null; }
        return buildMapLines(zf);
    },
};
// ---------------------------------------------------------------- 小地圖：房子外框、雞南山（E1）邊界 → 一條一條的折線（公尺，x 往東、z 往北）
//   畫的時候才決定粗細 → 放大縮小都一樣細、不會糊也不會斷。App（DzControlUI.BuildMapField）用同一張距離圖在顯示卡上畫，線的形狀一樣
const MAP_R = 9;
// 每一格離邊界幾公尺（裡面負、外面正，最多 MAP_R），再跟隔壁格平均一次：斜的牆不會一階一階的
function mapField(inside, NX, NY) {
    const g = new Uint8Array(NX * NY), d = new Float32Array(NX * NY), t = new Float32Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {               // 直的方向：最近的另一種格子離幾格
        const o = j * NX + i, v = inside[o]; let r = 1;
        while (r < MAP_R && !(j >= r && inside[o - r * NX] !== v) && !(j + r < NY && inside[o + r * NX] !== v)) r++;
        g[o] = r;
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {               // 橫的方向：合起來
        const o = j * NX + i, v = inside[o]; let b = g[o] * g[o];
        for (let r = 1; r < MAP_R && r * r < b; r++) for (const q of [i - r, i + r]) {
            if (q < 0 || q >= NX) continue;
            const p = j * NX + q, h = inside[p] !== v ? 0 : g[p]; b = Math.min(b, r * r + h * h);
        }
        d[o] = (v ? -1 : 1) * (Math.sqrt(b) - 0.5);
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const o = j * NX + i; t[o] = (d[i ? o - 1 : o] + 2 * d[o] + d[i < NX - 1 ? o + 1 : o]) / 4; }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const o = j * NX + i; d[o] = (t[j ? o - NX : o] + 2 * t[o] + t[j < NY - 1 ? o + NX : o]) / 4; }
    return d;
}
// 先把畫不出來的細節拿掉，線才不會斷斷續續、冒出小點：1 公尺寬的巷子併起來、1 公尺厚的牆拿掉、不到 16 平方公尺的一小塊併到旁邊
function mapClean(m, NX, NY) {
    const st = new Int32Array(NX * NY);
    for (let n = 0; n < 3; n++) {
        const d = mapField(m, NX, NY), seen = new Uint8Array(NX * NY); let ch = 0;
        for (let o = 0; o < d.length; o++) { const v = Math.abs(d[o]) < 0.02 ? 1 - m[o] : d[o] < 0 ? 1 : 0; if (v !== m[o]) { m[o] = v; ch++; } }
        for (let o0 = 0; o0 < d.length; o0++) {
            if (seen[o0]) continue;
            const v = m[o0]; let a = 0, z = 1; st[0] = o0; seen[o0] = 1;                   // 一塊一塊找（只算上下左右相連的）
            while (a < z) {
                const o = st[a++], i = o % NX;
                if (i > 0 && !seen[o - 1] && m[o - 1] === v) { seen[o - 1] = 1; st[z++] = o - 1; }
                if (i < NX - 1 && !seen[o + 1] && m[o + 1] === v) { seen[o + 1] = 1; st[z++] = o + 1; }
                if (o >= NX && !seen[o - NX] && m[o - NX] === v) { seen[o - NX] = 1; st[z++] = o - NX; }
                if (o + NX < d.length && !seen[o + NX] && m[o + NX] === v) { seen[o + NX] = 1; st[z++] = o + NX; }
            }
            if (z < 16) { for (let k = 0; k < z; k++) m[st[k]] = 1 - v; ch += z; }
        }
        if (!ch) break;
    }
    return m;
}
// 沿著 0 的地方描線（marching squares）、頭尾接起來、拿掉多餘的點（誤差 0.25 公尺以內）→ { p: [x, z, …], s: 每條從第幾點開始 }
function mapTrace(d, NX, NY) {
    const A = new Int32Array(NX * NY * 2).fill(-1), B = new Int32Array(NX * NY * 2).fill(-1), link = (a, b) => { if (A[a] < 0) A[a] = b; else B[a] = b; };
    for (let j = 0; j + 1 < NY; j++) for (let i = 0; i + 1 < NX; i++) {       // 格子的四個邊：交點的編號＝下面、左邊那一格的編號 × 2（＋1＝直的邊）
        const o = j * NX + i, c = (d[o] < 0 ? 1 : 0) | (d[o + 1] < 0 ? 2 : 0) | (d[o + NX + 1] < 0 ? 4 : 0) | (d[o + NX] < 0 ? 8 : 0); if (c === 0 || c === 15) continue;
        const b = o * 2, l = o * 2 + 1, t = (o + NX) * 2, r = (o + 1) * 2 + 1, g = (p, q) => { link(p, q); link(q, p); };
        switch (c) {
            case 1: case 14: g(l, b); break; case 2: case 13: g(b, r); break; case 3: case 12: g(l, r); break;
            case 4: case 11: g(r, t); break; case 6: case 9: g(b, t); break; case 7: case 8: g(l, t); break;
            case 5: g(l, t); g(b, r); break; case 10: g(l, b); g(r, t); break;
        }
    }
    const pt = e => { const o = e >> 1, i = o % NX, j = (o - i) / NX, q = e & 1 ? o + NX : o + 1, f = d[o] / (d[o] - d[q]); return e & 1 ? [i + 0.5, j + 0.5 + f] : [i + 0.5 + f, j + 0.5]; };
    const done = new Uint8Array(A.length), P = [], S = [];
    const walk = e0 => {
        const L = []; let e = e0, prev = -1;
        while (e >= 0 && !done[e]) { done[e] = 1; L.push(pt(e)); const n = A[e] !== prev ? A[e] : B[e]; prev = e; e = n; }
        if (L.length < 4) return;
        if (e === e0) L.push(L[0]);                                             // 繞回起點：接起來
        const keep = new Uint8Array(L.length), st = [[0, L.length - 1]]; keep[0] = keep[L.length - 1] = 1;
        if (e === e0) { const m = L.length >> 1; keep[m] = 1; st[0] = [0, m]; st.push([m, L.length - 1]); }
        while (st.length) {
            const [a, b] = st.pop(), x = L[b][0] - L[a][0], y = L[b][1] - L[a][1], n = Math.hypot(x, y); let w = 0.25, at = -1;
            for (let k = a + 1; k < b; k++) { const u = L[k][0] - L[a][0], v = L[k][1] - L[a][1], h = n > 1e-6 ? Math.abs(u * y - v * x) / n : Math.hypot(u, v); if (h > w) { w = h; at = k; } }
            if (at > 0) { keep[at] = 1; st.push([a, at], [at, b]); }
        }
        S.push(P.length / 2); L.forEach((q, k) => { if (keep[k]) P.push(q[0], q[1]); });
    };
    for (let e = 0; e < A.length; e++) if (A[e] >= 0 && B[e] < 0) walk(e);     // 先走有頭有尾的（碰到模型邊界的），再走繞一圈的
    for (let e = 0; e < A.length; e++) if (A[e] >= 0) walk(e);
    return { p: new Float32Array(P), s: new Uint32Array(S) };
}
function buildMapLines(zf) {
    const NX = S.NX, NY = S.NY, m = new Uint8Array(NX * NY), r = {};
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = i + 0.5, z = j + 0.5; m[j * NX + i] = S.Top(x, z) > S.Ground(x, z) + 2.5 ? 1 : 0; }
    const b = mapTrace(mapField(mapClean(m, NX, NY), NX, NY), NX, NY); r.bp = b.p; r.bs = b.s;
    if (zf && zf.length >= 16 + NX * NY) {
        const dv = new DataView(zf.buffer, zf.byteOffset, zf.byteLength);
        if (dv.getInt32(4, true) === NX && dv.getInt32(8, true) === NY) { const e = mapTrace(mapField(mapClean(m.map((_, k) => (zf[16 + k] & 3) === 0 ? 1 : 0), NX, NY), NX, NY), NX, NY); r.ep = e.p; r.es = e.s; }
    }
    return r;
}
const transfers = r => { const t = []; if (r) for (const v of Object.values(r)) { if (v instanceof ArrayBuffer) t.push(v); else if (ArrayBuffer.isView(v)) t.push(v.buffer); } return [...new Set(t)]; };
onmessage = async e => {
    const m = e.data;
    try { const r = await ops[m.op](m); postMessage({ id: m.id, ok: true, r }, transfers(r)); }
    catch (err) { console.error(err); postMessage({ id: m.id, ok: false, error: String(err && err.message || err) }); }
};
