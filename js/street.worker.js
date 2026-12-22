// 街景的背景執行緒：載資料、算站的位置、生成粒子（street.js＝Unity 的 DzStreet.cs 搬過來的；這裡只做 DzSkyMode 裡呼叫它的那幾段）
//   收：{ id, op, ... }　回：{ id, ok, ... }；進度另外發 { type: 'status', text }
import * as S from './street.js';
import { fetchBytes, fetchBlob, fetchText, NETLOG } from './net.js';
import { SkyGlow } from './sky.js';

const V = v => [v.x, v.y, v.z];
let h2f = null;
function halfTable() {   // 半精度 → 單精度（跟顯示卡解出來的一樣）
    if (h2f) return h2f;
    h2f = new Float32Array(65536);
    for (let h = 0; h < 65536; h++) {
        const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
        h2f[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
    }
    return h2f;
}
// Unity 的網格（每片 4 個頂點、每個頂點 40 bytes）→ 網頁版的實例資料（每片 56 bytes：中心 3f、軸 a 3f、軸 b 3f、e 4f、顏色＋種類 4 bytes）
//   燈再抄一份接在最後面（Unity 是第二個子網格：粒子畫完才單獨畫燈）
function toInst(b) {
    const T = halfTable(), n = b.n, nLamp = b.nLampIdx / 6;
    const out = new ArrayBuffer((n + nLamp) * 56), of = new Float32Array(out), ob = new Uint8Array(out);
    const vf = new Float32Array(b.vbuf), vu = new Uint16Array(b.vbuf), vb = new Uint8Array(b.vbuf);
    const put = (s, q) => {                              // q＝來源第幾片 → s＝寫到第幾片
        const fo = q * 40, uo = q * 80, bo = q * 160, o = s * 14, o8 = s * 56;
        of[o] = vf[fo]; of[o + 1] = vf[fo + 1]; of[o + 2] = vf[fo + 2];
        of[o + 3] = T[vu[uo + 8]]; of[o + 4] = T[vu[uo + 9]]; of[o + 5] = T[vu[uo + 10]];
        of[o + 6] = T[vu[uo + 12]]; of[o + 7] = T[vu[uo + 13]]; of[o + 8] = T[vu[uo + 14]];
        of[o + 9] = T[vu[uo + 16]]; of[o + 10] = T[vu[uo + 17]]; of[o + 11] = T[vu[uo + 18]]; of[o + 12] = T[vu[uo + 19]];
        ob[o8 + 52] = vb[bo + 12]; ob[o8 + 53] = vb[bo + 13]; ob[o8 + 54] = vb[bo + 14]; ob[o8 + 55] = vb[bo + 15];
    };
    for (let s = 0; s < n; s++) put(s, s);
    const i0 = b.idx.length - b.nLampIdx;
    for (let k = 0; k < nLamp; k++) put(n + k, b.idx[i0 + k * 6] >> 2);
    return { inst: out, n, nLamp, lampAt: n };
}

async function bytes(url, need = true) {
    try { return await fetchBytes(url); } catch (e) { if (need) throw e; return null; }
}
let base = 'data/', W = null, skyO = [0, 0];                          // W＝新四塊的哪一個街景視窗（null＝原本大直街那一塊）；skyO＝這個視窗的原點離整區西南角多遠
async function load() {
    const say = text => postMessage({ type: 'status', text }), f = n => base + (W && W.name ? 'w/' + W.name : 'T21') + '_' + n;
    say('載入街景資料…');
    const [bld, gnd, pts, phys, ortho, trees, lmavg, list] = await Promise.all([
        bytes(f('bld.bytes')), bytes(f('gnd.bytes')), W && W.name ? new Uint8Array(4) : bytes(base + 'T21_street_pts.bytes'), W && W.name ? null : bytes(base + 'T21_mesh.bytes'),
        orthoJpg(f('ortho.jpg')), bytes(f('trees.bytes'), false), bytes(f('lmavg.bytes'), false),
        W && W.name ? null : fetchText(base + 'Pmx/pmx_list.txt').catch(() => null),
    ]);
    say('整理街道和房子…');
    // 順序照 DzSkyMode：LoadOrtho → LoadTrees → Load → LoadPanos；光照圖平均表（DzSkyMode.LoadLm）
    if (ortho) S.LoadOrtho(ortho);
    if (trees) S.LoadTrees(trees);
    S.Load(bld, gnd, pts, phys);
    S.LoadPanos(list);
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
    const stand = { x: pl.stand[0], y: pl.stand[1], z: pl.stand[2] }, eye = { x: stand.x, y: Math.fround(stand.y + S.EYE), z: stand.z };
    const t0 = performance.now(), p = S.PanoAt(stand);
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
    const t2 = performance.now(), r = toInst(b), t3 = performance.now();
    return {
        ...r, spacing: b.A, eye: V(b.eye), stand: pl.stand, kind: pl.kind, houseAt: pl.houseAt || [0, 0, 0], isDefault: !!pl.isDefault, src: pl, info: b.info, ms: b.stats.ms,
        pano, panoInfo, lumStand: lum(stand), lumEye: lum(eye), lightFactor: S.LightFactor(stand),
        tm: { pano: t1 - t0, build: t2 - t1, inst: t3 - t2 },
    };
}

let skyOn = false;
const skyP = s => [s[0] + skyO[0], s[1], s[2] + skyO[1]];
const ops = {
    async load(m) { base = m.base || base; W = m.win || null; skyO = W ? W.sky : [0, 0]; const r = await load(); r.dl = NETLOG.splice(0); return r; },
    world() { const w = S.WorldMesh(); return { pos: w.attrs.POSITION, col: w.attrs.COLOR, uv: w.attrs.TEXCOORD0, index: w.index.slice() }; },
    // 測試用（DiyGlow.FxPlaces）：直接指定地面上的一點
    go(m) { const hit = { x: m.x, y: S.Ground(m.x, m.z), z: m.z }, r = S.Place(hit); return { stand: V(r.stand), kind: r.kind, houseAt: V(hit) }; },
    defaultPlace() { return { stand: V(S.DefaultStand()), kind: S.Kind.Street, houseAt: [0, 0, 0], isDefault: true }; },
    // 在桌上模型點兩下（DzSkyMode.RequestStreet）：o、d＝光點座標（實體公尺，z 朝北）裡的視線
    enter(m) {
        const o = S.LocalToReal(m.o), hit = S.Raycast(o, m.d);
        if (!hit || hit.ok === false) return null;
        const h = hit.hit || hit, r = S.Place(h);
        return { stand: V(r.stand), kind: r.kind, houseAt: V(h) };
    },
    // 新四塊：主程式已經算好打到模型的哪裡（視窗裡的真實公尺；y＝比平地高多少）
    enterHit(m) { const h = { x: m.h[0], y: m.h[1], z: m.h[2] }, r = S.Place(h); return { stand: V(r.stand), kind: r.kind, houseAt: V(h) }; },
    // 街景裡點兩下（DzSkyMode.WalkTo）：從眼睛往 d 看過去
    walk(m) {
        if (m.fix) { const y = S.Ground(m.stand[0], m.stand[2]); m.stand = [m.stand[0], y, m.stand[2]]; m.eye = [m.eye[0], y + S.EYE, m.eye[2]]; }   // 換視窗：地面高度用新視窗的
        const hit = S.Raycast(m.eye, m.d), has = !!hit && hit.ok !== false, h = has ? (hit.hit || hit) : { x: 0, y: 0, z: 0 };
        const r = S.PlaceToward(m.stand, has, h, m.dh);
        return { ok: r.ok, stand: V(r.stand), kind: r.kind, houseAt: V(r.at), far: Math.hypot(r.stand.x - m.stand[0], r.stand.z - m.stand[2]) };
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
        const h = hit.hit, r = S.Place(h);
        return { stand: V(r.stand), kind: r.kind, houseAt: V(h) };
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
