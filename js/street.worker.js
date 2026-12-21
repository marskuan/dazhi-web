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
let base = 'data/';
async function load() {
    const say = text => postMessage({ type: 'status', text });
    say('載入街景資料…');
    const [bld, gnd, pts, phys, ortho, trees, lmavg, list] = await Promise.all([
        bytes(base + 'T21_bld.bytes'), bytes(base + 'T21_gnd.bytes'), bytes(base + 'T21_street_pts.bytes'), bytes(base + 'T21_mesh.bytes'),
        orthoJpg(base + 'T21_ortho.jpg'), bytes(base + 'T21_trees.bytes', false), bytes(base + 'T21_lmavg.bytes', false),
        fetchText(base + 'Pmx/pmx_list.txt').catch(() => null),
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
const ops = {
    async load(m) { base = m.base || base; const r = await load(); r.dl = NETLOG.splice(0); return r; },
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
    // 街景裡點兩下（DzSkyMode.WalkTo）：從眼睛往 d 看過去
    walk(m) {
        const hit = S.Raycast(m.eye, m.d), has = !!hit && hit.ok !== false, h = has ? (hit.hit || hit) : { x: 0, y: 0, z: 0 };
        const r = S.PlaceToward(m.stand, has, h, m.dh);
        return { ok: r.ok, stand: V(r.stand), kind: r.kind, houseAt: V(r.at), far: Math.hypot(r.stand.x - m.stand[0], r.stand.z - m.stand[2]) };
    },
    async build(m) { const r = await build(m.pl); r.skyT = skyOn ? SkyGlow.Trace(m.pl.stand) : null; r.dl = NETLOG.splice(0); return r; },
    // 天空光照（sky.js 的 SkyGlow.Trace）：在這裡算，主畫面才不會停一下
    sky(m) { SkyGlow.SetSource(m.src); skyOn = true; return { T: SkyGlow.Trace(SkyGlow.Center()) }; },
    skyAt(m) { return { T: SkyGlow.Trace(m.stand) }; },
    // 0.60 小人放到地圖上（DzSkyMode.RequestStreetAt）：真實公尺 (x, z) 從正上方往下找落腳點，跟點兩下一樣站上去
    enterAt(m) {
        const hit = S.Raycast({ x: m.x, y: 2000, z: m.z }, { x: 0, y: -1, z: 0 });
        if (!hit || hit.ok === false) return null;
        const h = hit.hit, r = S.Place(h);
        return { stand: V(r.stand), kind: r.kind, houseAt: V(h) };
    },
    // 0.59 小地圖的圖層（DzControlUI.BuildMapPixels）：房子外框、雞南山邊界、模型邊界畫成細線；回傳每格的不透明度（第 0 列＝z＝0）
    async mapPixels() {
        let zf = null;
        try { zf = new Uint8Array(await bytes(base + 'T21_zone_fine.bytes', false) || new ArrayBuffer(0)); } catch (e) { zf = null; }
        return { w: S.NX * MAP_PX, h: S.NY * MAP_PX, a: buildMapPixels(zf) };
    },
};
// ---------------------------------------------------------------- 小地圖（DzControlUI 0.59／0.63）：等值線（marching squares）→ 細線（反鋸齒）
const MAP_PX = 2;                       // 1 m＝2 px
function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1) : 0;
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
function seg(a, W, H, x0, y0, x1, y1, wid, alpha) {
    const r = wid * 0.5 + 1;
    const ia = Math.max(0, (Math.min(x0, x1) - r) | 0), ib = Math.min(W - 1, (Math.max(x0, x1) + r) | 0);
    const ja = Math.max(0, (Math.min(y0, y1) - r) | 0), jb = Math.min(H - 1, (Math.max(y0, y1) + r) | 0);
    for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) {
        const d = segDist(i + 0.5, j + 0.5, x0, y0, x1, y1), cov = Math.min(Math.max(wid * 0.5 + 0.5 - d, 0), 1) * alpha, k = j * W + i;
        if (cov > a[k]) a[k] = cov;
    }
}
function contour(a, W, H, NX, NY, inside, wid, alpha) {
    const S2 = MAP_PX, h = 0.5 * S2;
    for (let j = 0; j + 1 < NY; j++) for (let i = 0; i + 1 < NX; i++) {
        const c = (inside(j * NX + i) ? 1 : 0) | (inside(j * NX + i + 1) ? 2 : 0) | (inside((j + 1) * NX + i + 1) ? 4 : 0) | (inside((j + 1) * NX + i) ? 8 : 0);
        if (c === 0 || c === 15) continue;
        const x0 = (i + 0.5) * S2, y0 = (j + 0.5) * S2;
        const B = [x0 + h, y0], Rt = [x0 + S2, y0 + h], T = [x0 + h, y0 + S2], L = [x0, y0 + h];
        const g = (p, q) => seg(a, W, H, p[0], p[1], q[0], q[1], wid, alpha);
        switch (c) {
            case 1: case 14: g(L, B); break;
            case 2: case 13: g(B, Rt); break;
            case 3: case 12: g(L, Rt); break;
            case 4: case 11: g(Rt, T); break;
            case 6: case 9: g(B, T); break;
            case 7: case 8: g(L, T); break;
            case 5: g(L, T); g(B, Rt); break;
            case 10: g(L, B); g(Rt, T); break;
        }
    }
}
function buildMapPixels(zf) {
    const NX = S.NX, NY = S.NY, W = NX * MAP_PX, H = NY * MAP_PX, a = new Float32Array(W * H), bm = new Uint8Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = i + 0.5, z = j + 0.5; bm[j * NX + i] = S.Top(x, z) > S.Ground(x, z) + 2.5 ? 1 : 0; }
    contour(a, W, H, NX, NY, k => bm[k] === 1, 1.4, 0.95);
    if (zf && zf.length >= 16 + NX * NY) {
        const dv = new DataView(zf.buffer, zf.byteOffset, zf.byteLength);
        if (dv.getInt32(4, true) === NX && dv.getInt32(8, true) === NY) contour(a, W, H, NX, NY, k => (zf[16 + k] & 3) === 0, 1.4, 0.6);   // 雞南山（E1）的邊界：淡一點的線
    }
    const m = 1.5 * MAP_PX;                                                    // 模型邊界（往內縮一點）
    seg(a, W, H, m, m, W - m, m, 1.4, 0.9); seg(a, W, H, W - m, m, W - m, H - m, 1.4, 0.9);
    seg(a, W, H, W - m, H - m, m, H - m, 1.4, 0.9); seg(a, W, H, m, H - m, m, m, 1.4, 0.9);
    const out = new Uint8Array(W * H);
    for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) out[j * W + i] = Math.round(Math.min(Math.max(a[j * W + i], 0), 1) * 255);   // 0.63 最外兩圈清空
    return out;
}
const transfers = r => { const t = []; if (r) for (const v of Object.values(r)) { if (v instanceof ArrayBuffer) t.push(v); else if (ArrayBuffer.isView(v)) t.push(v.buffer); } return [...new Set(t)]; };
onmessage = async e => {
    const m = e.data;
    try { const r = await ops[m.op](m); postMessage({ id: m.id, ok: true, r }, transfers(r)); }
    catch (err) { console.error(err); postMessage({ id: m.id, ok: false, error: String(err && err.message || err) }); }
};
