// 桌上模型的光點（Unity 版 DiyGlow.BuildMeshes、DzGlow、DzSplatParams、DzTouchPlay 的搬移）
//   模型座標：x 東、y 上、z 北；網格頂點單位＝實體公尺（真實 1 m＝1/2500）
//   這個檔案上半部（System.Random、半精度、生網格）不碰 WebGL，Node 也能直接 import 來測（test/table.test.mjs）
import { U, prm } from './sky.js';
import { Plan, planVertexZones } from './plan.js';
import { fetchBytes } from './net.js';
import * as SH from './table-shaders.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
// C# 的 float：Unity 的 Mono 算式中間是用倍精度算的，只有在「存進 float 變數、當 float 參數傳出去、(float) 轉型」時才收成單精度
//   （用 Unity 生出來的網格實測過：每一步都收成單精度的話，phase 會有 150 顆差一階）。下面每個 f() 的位置就是照這個規則放的
const f = Math.fround;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const clamp01 = x => clamp(x, 0, 1);
const moveTowards = (a, b, d) => Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d;   // Mathf.MoveTowards

// ================================================================ .NET 的小東西（要跟 Unity 生出來的網格一模一樣）
// System.Random（.NET Framework／Unity Mono 的舊演算法：Knuth 減法產生器，種子表 56 格，inextp＝21）
export class DotNetRandom {
    constructor(seed) {
        const MBIG = 2147483647, MSEED = 161803398;
        const sa = this.sa = new Int32Array(56);
        const sub = seed === -2147483648 ? 2147483647 : Math.abs(seed | 0);
        let mj = (MSEED - sub) | 0, mk = 1;
        sa[55] = mj;
        for (let i = 1; i < 55; i++) {
            const ii = (21 * i) % 55;
            sa[ii] = mk;
            mk = (mj - mk) | 0; if (mk < 0) mk = (mk + MBIG) | 0;
            mj = sa[ii];
        }
        for (let k = 1; k < 5; k++)
            for (let i = 1; i < 56; i++) {
                let v = (sa[i] - sa[1 + (i + 30) % 55]) | 0;
                if (v < 0) v = (v + MBIG) | 0;
                sa[i] = v;
            }
        this.inext = 0; this.inextp = 21;
    }
    Next() {                                             // InternalSample()：0 … 2147483646
        const MBIG = 2147483647, sa = this.sa;
        let a = this.inext, b = this.inextp;
        if (++a >= 56) a = 1;
        if (++b >= 56) b = 1;
        let r = (sa[a] - sa[b]) | 0;
        if (r === MBIG) r--;
        if (r < 0) r = (r + MBIG) | 0;
        sa[a] = r; this.inext = a; this.inextp = b;
        return r;
    }
    NextDouble() { return this.Next() * (1.0 / 2147483647); }
}

// Mathf.RoundToInt：四捨六入五成雙
export function roundToInt(x) {
    const r = Math.floor(x), d = x - r;
    return d < 0.5 ? r : d > 0.5 ? r + 1 : (r % 2 === 0 ? r : r + 1);
}

// Mathf.FloatToHalf：單精度 → 半精度（16 位元）。Unity 的做法是四捨五入到最近，「剛好一半時一律進位」（不是 IEEE 標準的取偶數；用 Unity 生出來的網格實測過）
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
export function floatToHalf(v) {
    _f32[0] = v;
    const x = _u32[0], sign = (x >>> 16) & 0x8000, e = (x >>> 23) & 0xff, man = x & 0x7fffff;
    if (e === 255) return sign | 0x7c00 | (man ? 0x200 : 0);            // 無限大、NaN
    const he = e - 112;                                                 // 半精度的指數（偏移 15）
    if (he >= 31) return sign | 0x7c00;                                 // 太大 → 無限大
    if (he <= 0) {                                                      // 太小 → 次正規數或 0
        if (he < -10) return sign;
        const m = man | 0x800000, sh = 14 - he;
        let h = m >>> sh;
        const rem = m & ((1 << sh) - 1), half = 1 << (sh - 1);
        if (rem >= half) h++;
        return sign | h;
    }
    let h = (he << 10) | (man >>> 13);
    if ((man & 0x1fff) >= 0x1000) h++;                                  // 進位會自己帶到指數（到 0x7c00 就是無限大）
    return sign | h;
}
export function halfToFloat(h) {
    const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
    if (e === 0) return s * m * 5.960464477539063e-8;                   // 2^-24
    if (e === 31) return m ? NaN : s * Infinity;
    return s * (1 + m / 1024) * Math.pow(2, e - 15);
}

// List<T>.Sort(Comparison)＝內省排序（不穩定）：距離一樣的兩顆誰排前面要照 .NET 的走法，所以整個照搬
//   16 顆以下插入排序、以上三數取中的快速排序、太深改堆積排序。d＝距離、j＝編號（一起搬）
function dotnetSort(d, j, n) {
    if (n < 2) return;
    const gt = (a, b) => d[a] > d[b];
    const swap = (a, b) => { if (a !== b) { const t = d[a]; d[a] = d[b]; d[b] = t; const u = j[a]; j[a] = j[b]; j[b] = u; } };
    const swapIfGreater = (a, b) => { if (a !== b && gt(a, b)) swap(a, b); };
    const insertion = (lo, hi) => {
        for (let i = lo; i < hi; i++) {
            let k = i; const td = d[i + 1], tj = j[i + 1];
            while (k >= lo && td < d[k]) { d[k + 1] = d[k]; j[k + 1] = j[k]; k--; }
            d[k + 1] = td; j[k + 1] = tj;
        }
    };
    const downHeap = (i, m, lo) => {
        const td = d[lo + i - 1], tj = j[lo + i - 1];
        while (i <= (m >> 1)) {
            let c = 2 * i;
            if (c < m && d[lo + c - 1] < d[lo + c]) c++;
            if (!(td < d[lo + c - 1])) break;
            d[lo + i - 1] = d[lo + c - 1]; j[lo + i - 1] = j[lo + c - 1];
            i = c;
        }
        d[lo + i - 1] = td; j[lo + i - 1] = tj;
    };
    const heap = (lo, hi) => {
        const m = hi - lo + 1;
        for (let i = m >> 1; i >= 1; i--) downHeap(i, m, lo);
        for (let i = m; i > 1; i--) { swap(lo, lo + i - 1); downHeap(1, i - 1, lo); }
    };
    const partition = (lo, hi) => {
        const mid = lo + ((hi - lo) >> 1);
        swapIfGreater(lo, mid); swapIfGreater(lo, hi); swapIfGreater(mid, hi);
        const pv = d[mid];
        swap(mid, hi - 1);
        let left = lo, right = hi - 1;
        while (left < right) {
            while (d[++left] < pv);
            while (pv < d[--right]);
            if (left >= right) break;
            swap(left, right);
        }
        swap(left, hi - 1);
        return left;
    };
    const intro = (lo, hi, depth) => {
        while (hi > lo) {
            const size = hi - lo + 1;
            if (size <= 16) {
                if (size === 1) return;
                if (size === 2) { swapIfGreater(lo, hi); return; }
                if (size === 3) { swapIfGreater(lo, hi - 1); swapIfGreater(lo, hi); swapIfGreater(hi - 1, hi); return; }
                insertion(lo, hi); return;
            }
            if (depth === 0) { heap(lo, hi); return; }
            depth--;
            const p = partition(lo, hi);
            intro(p + 1, hi, depth);
            hi = p - 1;
        }
    };
    intro(0, n - 1, 2 * (Math.floor(Math.log2(n)) + 1));
}

// ================================================================ DiyGlow.BuildMeshes：T21_pts.bytes → 光點、線條
//   T21_pts.bytes：int32 顆數＋每顆 12 個 float（x 東、y 北、z 上，單位 mm；3＝段、4＝phase、5/6＝流向、7＝種類、8＝亮度、9＝往上飄、10＝到最近亮樓的距離）
//   回傳：
//     splat＝每顆光點 28 位元組（位置 float×3＋半精度 ×8：UV1、UV2、UV3、UV4）；Unity 每顆存 4 個頂點（多一組 UV0＝角），這裡只存一筆
//     lines＝每個端點 32 位元組（位置 float×3＋半精度 ×10：UV0…UV4），跟 Unity 的頂點格式一樣
export const SPLAT_STRIDE = 28, LINE_STRIDE = 32;
export function buildTableMeshes(ptsBuf) {
    const n = new DataView(ptsBuf).getInt32(0, true);
    const F = 12, D = new Float32Array(ptsBuf, 4, n * F);
    const R = (i, k) => D[i * F + k];
    const H = floatToHalf;
    const MM = f(0.001);                                 // M2U：模型座標（mm，x 東、y 北、z 上）→（m，x 東、y 上、z 北）
    // 加密成「光群」：每顆原始光點散成 SUB_MIN～SUB_MAX 顆細小的點（越亮越多），在真實尺度上散開幾公尺
    const SUB_MIN = 6, SUB_MAX = 12;
    const SIG_H = f(1.6), SIG_V = f(1.1);                // 散開的標準差（真實公尺）
    const K = f(1 / 2500);
    const rng = new DotNetRandom(20261215);
    const Gauss = () => { const u1 = 1.0 - rng.NextDouble(), u2 = rng.NextDouble(); return f(Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2)); };
    const subs = new Int32Array(n); let total = 0;
    const A55 = f(0.55);
    for (let i = 0; i < n; i++) {
        const br = clamp01(f((R(i, 8) - A55) / (1 - A55)));                       // Mathf.InverseLerp(0.55f, 1f, …)
        subs[i] = roundToInt(f(SUB_MIN + (SUB_MAX - SUB_MIN) * br)); total += subs[i];      // RoundToInt(Lerp(6, 12, br))
    }
    const splat = new ArrayBuffer(total * SPLAT_STRIDE), sf = new Float32Array(splat), sh = new Uint16Array(splat);
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    const N04 = f(-0.4), P04 = f(0.4), PHI = f(0.6180339), P05 = f(0.05);
    let s = 0;
    for (let i = 0; i < n; i++) {
        const p0x = f(R(i, 0) * MM), p0y = f(R(i, 2) * MM), p0z = f(R(i, 1) * MM);
        const h1 = H(R(i, 3)), h4 = H(R(i, 5)), h5 = H(R(i, 6)), h6 = H(R(i, 7)), h7 = H(R(i, 8)), h8 = H(R(i, 9)), h9 = H(R(i, 10));
        for (let j = 0; j < subs[i]; j++, s++) {
            const ox = f(Gauss() * SIG_H); let oy = f(Gauss() * SIG_V); const oz = f(Gauss() * SIG_H);
            if (oy < N04) oy = f(N04 - (oy + P04) * 0.25);                        // 不要鑽到地面下太多
            const px = j === 0 ? p0x : f(p0x + f(ox * K)), py = j === 0 ? p0y : f(p0y + f(oy * K)), pz = j === 0 ? p0z : f(p0z + f(oz * K));
            const t = f(R(i, 4) + PHI * j + f(rng.NextDouble()) * P05);           // 整條式子用倍精度算完，傳給 Mathf.Repeat 時才收成單精度
            const ph = clamp(f(t - Math.floor(t)), 0, 1);                         // Mathf.Repeat(t, 1)
            if (px < mn[0]) mn[0] = px; if (py < mn[1]) mn[1] = py; if (pz < mn[2]) mn[2] = pz;
            if (px > mx[0]) mx[0] = px; if (py > mx[1]) mx[1] = py; if (pz > mx[2]) mx[2] = pz;
            const a = s * 7, b = s * 14 + 6;
            sf[a] = px; sf[a + 1] = py; sf[a + 2] = pz;
            sh[b] = h1; sh[b + 1] = H(ph);                                        // UV1＝(段, phase)
            sh[b + 2] = h4; sh[b + 3] = h5;                                       // UV2＝流向 (E, N)
            sh[b + 4] = h6; sh[b + 5] = h7;                                       // UV3＝(種類, 亮度)
            sh[b + 6] = h8; sh[b + 7] = h9;                                       // UV4＝(往上飄, 到最近亮樓的距離)
        }
    }

    // ---- 線條（像 TD 的 plexus）：每顆原始光點連到最近的三顆（3.2 mm 內＝真實約 8 m），越短越亮 ----
    const RL = f(3.2), KN = 3, D005 = f(0.05);
    const cells = new Map();
    const cellOf = v => Math.floor(f(v / RL));
    const key = (cx, cy) => (cx + 32768) * 65536 + (cy + 32768);
    for (let i = 0; i < n; i++) {
        const k = key(cellOf(R(i, 0)), cellOf(R(i, 1)));
        let l = cells.get(k); if (!l) cells.set(k, l = []);
        l.push(i);
    }
    const pairs = new Set(), segA = [], segB = [], segW = [];
    let bd = new Float32Array(64), bj = new Int32Array(64);
    for (let i = 0; i < n; i++) {
        const xi = R(i, 0), yi = R(i, 1), zi = R(i, 2), cx = cellOf(xi), cy = cellOf(yi);
        let nb = 0;
        for (let ox = -1; ox <= 1; ox++)
            for (let oy = -1; oy <= 1; oy++) {
                const l = cells.get(key(cx + ox, cy + oy)); if (!l) continue;
                for (const j of l) {
                    if (j === i) continue;
                    const dx = f(R(j, 0) - xi), dy = f(R(j, 1) - yi), dz = f(R(j, 2) - zi);
                    const d = f(Math.sqrt(f(dx * dx + dy * dy + dz * dz)));               // Mathf.Sqrt(float)
                    if (d < RL && d > D005) {
                        if (nb === bd.length) { const d2 = new Float32Array(nb * 2), j2 = new Int32Array(nb * 2); d2.set(bd); j2.set(bj); bd = d2; bj = j2; }
                        bd[nb] = d; bj[nb++] = j;
                    }
                }
            }
        dotnetSort(bd, bj, nb);
        for (let b2 = 0; b2 < Math.min(KN, nb); b2++) {
            const j = bj[b2], pk = Math.min(i, j) * n + Math.max(i, j);
            if (pairs.has(pk)) continue;
            pairs.add(pk);
            segA.push(i); segB.push(j); segW.push(f(Math.pow(f(1 - bd[b2] / RL), 1.5)));   // Mathf.Pow(float, 1.5f)
        }
    }
    const ns = segA.length;
    const lines = new ArrayBuffer(ns * 2 * LINE_STRIDE), lf = new Float32Array(lines), lh = new Uint16Array(lines);
    const PV = (v, i, w) => {
        const a = v * 8, b = v * 16 + 6;
        lf[a] = f(R(i, 0) * MM); lf[a + 1] = f(R(i, 2) * MM); lf[a + 2] = f(R(i, 1) * MM);
        lh[b] = H(w); lh[b + 1] = H(0);                                           // UV0＝(長度淡出, 0)
        lh[b + 2] = H(R(i, 3)); lh[b + 3] = H(R(i, 4));
        lh[b + 4] = H(R(i, 5)); lh[b + 5] = H(R(i, 6));
        lh[b + 6] = H(R(i, 7)); lh[b + 7] = H(R(i, 8));
        lh[b + 8] = H(R(i, 9)); lh[b + 9] = H(R(i, 10));
    };
    for (let q = 0; q < ns; q++) { PV(q * 2, segA[q], segW[q]); PV(q * 2 + 1, segB[q], segW[q]); }
    return { n, total, subs, splat, segments: ns, lines, min: mn, max: mx };
}

// T21_mesh.bytes（追蹤器用的同一份網格）："DZMS"＋頂點數、三角形數、稜線數；頂點 float×3（z＝−北）、三角形 int×3
//   → 遮擋網格：z 反過來（z＝北）、三角形順序跟著反
export function parseOccluder(buf) {
    const dv = new DataView(buf), nv = dv.getInt32(4, true), nt = dv.getInt32(8, true);
    const pos = new Float32Array(nv * 3), idx = new Uint32Array(nt * 3);
    for (let i = 0; i < nv; i++) {
        pos[i * 3] = dv.getFloat32(16 + i * 12, true); pos[i * 3 + 1] = dv.getFloat32(20 + i * 12, true); pos[i * 3 + 2] = -dv.getFloat32(24 + i * 12, true);
    }
    const ob = 16 + nv * 12;
    for (let i = 0; i < nt; i++) {
        idx[i * 3] = dv.getInt32(ob + i * 12, true); idx[i * 3 + 1] = dv.getInt32(ob + i * 12 + 8, true); idx[i * 3 + 2] = dv.getInt32(ob + i * 12 + 4, true);
    }
    return { nv, nt, pos, idx };
}

// ================================================================ DzSplatParams：所有參數、風格、六種動態
//   欄位名＝原本中文欄位名的英文（旁邊註解原名和 Inspector 的範圍）；預設值＝C# 欄位的初始值
//   密度、亮度、白平衡、彩度、色相、三個顏色放在 sky.js 的 prm（那邊的 applyParams() 會送）：這裡只是轉接過去，不另外存一份
export const tablePrm = {
    get density() { return prm.density; }, set density(v) { prm.density = v; },       // 密度 0…1（0.8）
    size: 1.0,                // 大小 0…4
    sizeVar: 0.25,            // 大小差異 0…1
    get bright() { return prm.bright; }, set bright(v) { prm.bright = v; },           // 亮度 0…4（1.0）
    waveStr: 1.0,             // 波動強度 0…3
    wavePeriod: 4.0,          // 波動週期秒 0.2…20
    flow: 1.0,                // 流動速度 0…4
    cityLight: 1.0,           // 城市的光 0…1：調低時亮燈的房子一棟棟熄掉
    get colHome() { return prm.colHome; }, set colHome(v) { prm.colHome = v; },       // 住家顏色（線性）(1.0, 0.70, 0.42)
    get colShop() { return prm.colShop; }, set colShop(v) { prm.colShop = v; },       // 店面顏色 (1.0, 0.55, 0.26)
    get colTower() { return prm.colTower; }, set colTower(v) { prm.colTower = v; },   // 高樓顏色 (0.80, 0.86, 1.0)
    get temp() { return prm.temp; }, set temp(v) { prm.temp = v; },                   // 白平衡 −1…1（0）
    get sat() { return prm.sat; }, set sat(v) { prm.sat = v; },                       // 彩度 0…2（1）
    get hue() { return prm.hue; }, set hue(v) { prm.hue = v; },                       // 色相 −180…180（0）
    glow: 2.2,                // 柔焦 0…3（0＝關掉、1＝預設、3＝很霧）
    glowSize: 1.8,            // 柔焦範圍 0.3…3（模糊半徑，倍）
    streak: 1.5,              // 拖影 0…3（0＝圓的、越大光越往上下拉長）
    drip: 0.5,                // 條紋 0…2
    dripThr: 0.35,            // 條紋門檻 0…2（多亮的光才拉成條紋）
    dripLen: 0.35,            // 條紋長度 0.05…0.8（畫面高度的比例）
    dripW: 1,                 // 條紋寬 1…6（1/4 解析度的像素）
    line: 0,                  // 線條 0…2（0＝關）
    glowMix: [0.22, 0.30],    // 柔焦層比例（窄的一層、寬的一層）
    style: 1,                 // 風格 0＝原本、1＝藍紫絲霧（啟動時由調光介面套用一次：applyStyle）
    silk: 0,                  // 絲霧 0…1
    silkLen: 170,             // 絲霧長度 20…400（真實公尺）
    silkCol: [0.06, 0.14, 0.85],   // 絲霧顏色
    motionMode: 0,            // 動態模式 0 呼吸、1 游動、2 漩渦、3 上升、4 波紋、5 閃爍
    motAmp: 1,                // 動態強度 0…2
    motSpeed: 1,              // 動態速度 0…3
    swimScale: 35,            // 漩渦大小 5…200（真實公尺）
    breathPeriod: 6,          // 呼吸週期秒 1…20
    switchSec: 1.2,           // 切換秒數（切換模式時交叉淡化幾秒）
    timeOverride: -1,         // 固定時間（≥0 時畫面停在這個時間；−1＝真實時間）
    pxK: 0.0009,              // 遠處點大小係數
    brightMul: 1.2,           // 亮度倍率
    waveLen: 30,              // 波長公尺
    meter: 1 / 2500,          // 比例（真實 1 公尺＝幾公尺實體）
};

// 六種動態：切換時舊的淡出、新的淡入（DzSplatParams.Update／SnapMode）。每幀呼叫 Modes.update(dt)
export const Modes = {
    names: ['呼吸', '游動', '漩渦', '上升', '波紋', '閃爍'],
    w: new Float32Array(6), init: false,
    set(index) { tablePrm.motionMode = clamp(Math.round(index) || 0, 0, 5); if (!Modes.init) Modes.snap(); Modes.push(); },
    snap() { for (let i = 0; i < 6; i++) Modes.w[i] = i === tablePrm.motionMode ? 1 : 0; Modes.init = true; Modes.push(); },   // 立刻切到目前的模式（不過渡）
    update(dt) {
        if (!Modes.init) Modes.snap();
        const st = dt / Math.max(tablePrm.switchSec, 0.01);
        for (let i = 0; i < 6; i++) Modes.w[i] = moveTowards(Modes.w[i], i === tablePrm.motionMode ? 1 : 0, st);
        Modes.push();
    },
    push() { const w = Modes.w; U._DzModeA = [w[0], w[1], w[2], w[3]]; U._DzModeB = [w[4], w[5], 0, 0]; },
};

// DzSplatParams.Apply()：把 tablePrm 寫進全域參數表
//   _DzDensity/_DzBright/_DzTemp/_DzSat/_DzHue/_DzColHome/_DzColShop/_DzColTower 由 sky.js 的 applyParams() 送，這裡不重複
export function applyTableParams() {
    const p = tablePrm;
    U._DzSize = p.size; U._DzSizeVar = p.sizeVar;
    U._DzWaveStr = p.waveStr; U._DzWavePeriod = p.wavePeriod; U._DzFlow = p.flow;
    U._DzCityLight = p.cityLight; U._DzTimeOverride = p.timeOverride;
    U._DzPxK = p.pxK; U._DzBR = p.brightMul; U._DzWL = p.waveLen; U._DzMeter = p.meter;
    U._DzGlow = p.glow; U._DzGlowSize = p.glowSize; U._DzStreak = p.streak; U._DzLine = p.line;
    U._DzDripAmt = p.drip; U._DzDripThr = p.dripThr; U._DzDripLen = p.dripLen; U._DzDripW = p.dripW;
    U._DzGlowMix = [p.glowMix[0], p.glowMix[1], 0, 0];
    p.motionMode = clamp(Math.round(p.motionMode) || 0, 0, 5);
    if (!Modes.init) Modes.snap(); else Modes.push();
    U._DzMotAmp = p.motAmp; U._DzMotSpeed = p.motSpeed; U._DzSwimScale = p.swimScale; U._DzBreathPeriod = p.breathPeriod;
    U._DzSilk = p.silk; U._DzSilkLen = p.silkLen; U._DzSilkCol = [p.silkCol[0], p.silkCol[1], p.silkCol[2], 1];
}

// 風格（DzSplatParams.套用風格）：整組外觀一次換掉（只改表現：顏色、粒子粗細、柔光、動態；不加也不減物件）
//   set＝會改到的欄位；顏色會改到 sky.js 的 prm.colHome／colShop／colTower
export const STYLES = [
    { name: '原本', set: {
        colHome: [1.0, 0.70, 0.42], colShop: [1.0, 0.55, 0.26], colTower: [0.80, 0.86, 1.0],
        size: 1.0, sizeVar: 0.25, glow: 2.2, glowSize: 1.8, streak: 1.5, drip: 0.5, motionMode: 0, motAmp: 1, silk: 0, brightMul: 1.2 } },
    // 深藍→紫→白的極細粒子，亮的地方偏白紫、散開的地方偏藍，外圍是圓的柔光，沒有硬邊直條
    { name: '藍紫絲霧', set: {
        colHome: [0.20, 0.34, 1.0], colShop: [0.58, 0.34, 1.0], colTower: [0.88, 0.90, 1.0], silkCol: [0.06, 0.14, 0.85],
        size: 0.6, sizeVar: 0.5, glow: 2.4, glowSize: 2.4, streak: 0, drip: 0, motionMode: 1, motAmp: 1, silk: 1, silkLen: 230, brightMul: 3.2 } },
];
export function applyStyle(name) {                       // 名稱（'原本'、'藍紫絲霧'）或編號（0、1）
    const i = typeof name === 'number' ? clamp(Math.round(name), 0, STYLES.length - 1) : STYLES.findIndex(s => s.name === name);
    if (!(i >= 0)) { console.warn('沒有這個風格：' + name); return; }
    tablePrm.style = i;
    for (const [k, v] of Object.entries(STYLES[i].set)) tablePrm[k] = Array.isArray(v) ? [...v] : v;
    Modes.snap(); applyTableParams();
}

// ================================================================ DzTouchPlay：用手玩光點
//   一指滑過：手指附近的光點被撥開、順著手甩，後面拖出一圈圈波紋　點一下：從那裡炸開一圈大波紋
//   兩指轉：手指中間的光點跟著轉成漩渦，放開後慢慢轉回原位　兩指捏合：放大（這裡只回報倍率，放大本身在 onPinch）
//   兩指時先看哪個動作先明顯（轉超過 10° 或距離變超過 12%），那次手勢就固定是轉或捏
//
//   用法：手指按下／移動／放開時呼叫 down／move／up(id, x, z, sx, sy)，每幀呼叫 update(dt, time)（time 要跟 Table.draw 的同一個）
//     x、z＝手指指到的模型地面那一點，模型座標、真實公尺（x 東、z 北）；視線沒打到地面就給 null
//     sx、sy＝螢幕上的位置（y 往下）。原本的門檻（25、20、90 像素）是手機的實體像素，所以請給「CSS 像素 × devicePixelRatio」
//     從按鈕／滑桿開始的觸控不要送進來（原本用 OverUI 擋掉）；抬頭／街景時也不要送
//   螢幕點 → 模型座標，原本 C#（DzTouchPlay.Hit）是這樣換的：
//     plane＝通過 Content 局部座標 (0, 0.008, 0)（板子上表面，實體公尺）、法線＝Content 的上方 的平面
//     ray＝Camera.main.ScreenPointToRay(DzZoom.Unzoom(screen))（畫面有數位放大時先換回放大前的位置）
//     視線跟平面平行或交點在鏡頭後面 → 沒打到；否則 real＝Content.InverseTransformPoint(交點) ÷ 比例(1/2500)
//     也就是：把視線換到模型座標（乘 objToWorld 的反矩陣），求它跟 y＝0.008 的交點，x、z 各乘 2500（y 固定是 20 公尺）
export const TouchPlay = (() => {
    const NR = 8, rips = new Float32Array(NR * 4);
    let ripNext = 0;
    let touchP = [0, 0, 0], vel = [0, 0, 0], lastP = [0, 0, 0], haveLast = false;
    let strength = 0, lastRipT = 0, moved = 0, tBegin = 0;
    let scene1 = false, lastTapT = -9, lastTapPos = [0, 0];
    let hapMoved = 0, hapStep = null;                    // 滑過多少像素、上次喀的那一格
    let scene2 = false, mode2 = 0, d0 = 0, a0 = 0, twistAng = 0, twistRad = 120, twistC = [0, 0];
    const touches = new Map();                           // id → 這根手指（順序＝按下的先後，等同 Input.GetTouch(0)、(1)）
    const api = {
        onToast: null,        // (文字)：原本的 ui.ShowToast（「漩渦 12°」）
        onPinch: null,        // (倍率, [sx, sy], 開始)：兩指捏合。原本是 DzZoom：開始時記下 z0＝目前倍率、u0＝(手指中間的 uv − 位移)／倍率；之後 z＝clamp(z0×倍率, 1, 最大)、位移＝uv − u0×z
        onDoubleTap: null,    // (sx, sy, x, z)：0.45 秒內、90 像素內點第二下（原本是走進街景 sky.RequestStreet）
        onHaptic: null,       // ('touch'｜'tick'｜'tap'｜'double')：震動，時機跟 App 的 DzTouchPlay 一樣
        onScene: null,        // ()：手指碰到模型（不是介面）：原本會把開著的滑桿卡收起來（ui.Close）
        hitTest: null,        // (sx, sy) → [x, z] 或 null：有給的話，漩渦中心用「兩指中間那一點」打到的地面（跟原本一樣）；沒給就用兩指各自那一點的中間
        down, move, up, update, reset, ghost,
    };
    // 0.73 DEMO：自己動的手指。每幀給一次 { p 手指在哪、k 用力幾成、rip 換一個數就炸開一圈、r 在哪炸開、c a rad 漩渦的中心、角度、半徑 }，null＝沒有；真的手指碰到模型就讓給真的
    let gh = null, ghRip = -1;
    function ghost(g) { gh = g; if (!g) ghRip = -1; }
    const planeY = () => 0.008 / Math.max(tablePrm.meter, 1e-6);
    function put(id, x, z, sx, sy) {
        const t = touches.get(id); if (!t) return null;
        t.sx = sx; t.sy = sy; t.hit = x !== null && x !== undefined && Number.isFinite(x) && Number.isFinite(z);
        if (t.hit) { t.x = x; t.z = z; }
        return t;
    }
    function down(id, x, z, sx, sy) { touches.set(id, { id, x: 0, z: 0, hit: false, sx, sy, px: sx, py: sy, began: true, ended: false }); put(id, x, z, sx, sy); }
    function move(id, x, z, sx, sy) { put(id, x, z, sx, sy); }
    function up(id, x, z, sx, sy) { const t = sx === undefined ? touches.get(id) : put(id, x, z, sx, sy); if (t) t.ended = true; }
    function reset() { touches.clear(); haveLast = false; strength = 0; vel = [0, 0, 0]; twistAng = 0; mode2 = 0; scene2 = false; d0 = 0; rips.fill(0); push(0); }

    const BEGAN = 0, MOVED = 1, ENDED = 2;
    const Ang = (a, b) => Math.atan2(-(b.sy - a.sy), b.sx - a.sx) * R2D;          // 原本螢幕 y 往上，這裡 y 往下 → 反號
    const dist2 = (a, b) => Math.hypot(a.sx - b.sx, a.sy - b.sy);
    const deltaAngle = (a, b) => { let d = (b - a) - Math.floor((b - a) / 360) * 360; if (d > 180) d -= 360; return d; };   // Mathf.DeltaAngle

    function addRipple(p, s, now) { rips[ripNext * 4] = p[0]; rips[ripNext * 4 + 1] = p[2]; rips[ripNext * 4 + 2] = now; rips[ripNext * 4 + 3] = s; ripNext = (ripNext + 1) % NR; }

    function oneFinger(t, dt, now) {
        if (t.phase === BEGAN) { scene1 = true; moved = 0; tBegin = now; haveLast = false; hapMoved = 0; api.onScene?.(); api.onHaptic?.('touch'); }
        if (!scene1) return;
        const step = Math.hypot(t.sx - t.px, t.sy - t.py); moved += step; hapMoved += step;
        if (hapMoved > 140) { hapMoved = 0; api.onHaptic?.('tick'); }                  // 撥光點：每滑一段喀一下
        const tap = t.phase === ENDED && moved < 25 && now - tBegin < 0.35;
        if (tap) {   // 點兩下
            if (now - lastTapT < 0.45 && Math.hypot(t.sx - lastTapPos[0], t.sy - lastTapPos[1]) < 90) { lastTapT = -9; api.onHaptic?.('double'); api.onDoubleTap?.(t.sx, t.sy, t.hit ? t.x : null, t.hit ? t.z : null); }
            else { lastTapT = now; lastTapPos = [t.sx, t.sy]; api.onHaptic?.('tap'); }
        }
        if (!t.hit) return;
        const p = [t.x, planeY(), t.z];
        if (!haveLast) { lastP = p; haveLast = true; }
        const v = [(p[0] - lastP[0]) / dt, (p[1] - lastP[1]) / dt, (p[2] - lastP[2]) / dt]; lastP = p;
        vel = [vel[0] + (v[0] - vel[0]) * 0.35, vel[1] + (v[1] - vel[1]) * 0.35, vel[2] + (v[2] - vel[2]) * 0.35];
        const vm = Math.hypot(vel[0], vel[1], vel[2]);
        if (vm > 150) vel = [vel[0] / vm * 150, vel[1] / vm * 150, vel[2] / vm * 150];   // Vector3.ClampMagnitude
        touchP = p;
        strength = moveTowards(strength, 1, dt / 0.15);
        // 滑動時沿路留下波紋
        if (moved > 20 && now - lastRipT > 0.09 && Math.hypot(vel[0], vel[1], vel[2]) > 20) { addRipple(p, 0.55, now); lastRipT = now; }
        // 點一下：大波紋
        if (tap) addRipple(p, 1.4, now);
    }

    function twoFingers(a, b) {
        const mid = [(a.sx + b.sx) * 0.5, (a.sy + b.sy) * 0.5];
        if (a.phase === BEGAN || b.phase === BEGAN || (mode2 === 0 && !scene2 && d0 <= 0)) {
            scene2 = true; mode2 = 0;
            d0 = Math.max(dist2(a, b), 1);
            a0 = Ang(a, b);
            api.onPinch?.(1, mid, true);
            api.onScene?.(); api.onHaptic?.('touch'); hapStep = null;
        }
        if (!scene2) return;
        const ds = dist2(a, b) / d0, da = deltaAngle(a0, Ang(a, b));
        if (mode2 === 0) {
            if (Math.abs(da) > 10) mode2 = 2;
            else if (Math.abs(ds - 1) > 0.12) mode2 = 1;
        }
        const hs = mode2 === 1 ? Math.floor(Math.log2(Math.max(ds, 1e-3)) * 4) : mode2 === 2 ? Math.floor(da / 15) : null;   // 縮放每 1/4 倍程、漩渦每 15° 喀一下
        if (hs !== null) { if (hapStep !== null && hs !== hapStep) api.onHaptic?.('tick'); hapStep = hs; }
        if (mode2 === 1) api.onPinch?.(ds, mid, false);
        else if (mode2 === 2) {
            // 螢幕上逆時針轉 → 模型上也逆時針（從南邊看過去，東在右、北在上）
            twistAng = da * D2R * 1.3;
            const c = api.hitTest ? api.hitTest(mid[0], mid[1]) : (a.hit && b.hit ? [(a.x + b.x) * 0.5, (a.z + b.z) * 0.5] : null);
            if (c) twistC = [c[0], c[1]];
            if (a.hit && b.hit) twistRad = clamp(Math.hypot(a.x - b.x, a.z - b.z) * 0.6, 50, 260);
            api.onToast?.('漩渦 ' + String(roundToInt(da)).replace('-', '−') + '°');
        }
    }

    function push(now) {
        U._DzTouch = [touchP[0], touchP[1], touchP[2], strength];
        U._DzTouchV = [vel[0], vel[1], vel[2], 0];
        U._DzTwist = [twistC[0], twistC[1], twistAng, twistRad];
        U._DzRips = rips;
        let any = false;
        for (let i = 0; i < NR; i++) if (rips[i * 4 + 3] > 0 && now - rips[i * 4 + 2] < 4.2) any = true;
        U._DzRipOn = any ? 1 : 0;                        // 沒有波紋在跑：著色器就不算那 8 圈
    }

    // 每幀一次（DzTouchPlay.Update）。time＝著色器用的同一個時鐘（波紋的起始時間記的是它）
    function update(dt, time) {
        dt = Math.max(dt, 1e-3);
        const list = [...touches.values()];
        for (const t of list) t.phase = t.began ? BEGAN : t.ended ? ENDED : MOVED;
        const n = list.length;
        if (n === 1) oneFinger(list[0], dt, time);
        else if (n === 0 && gh) {
            const p = [gh.p[0], planeY(), gh.p[1]]; if (!haveLast) { lastP = p; haveLast = true; }
            vel = vel.map((v, i) => v + (clamp((p[i] - lastP[i]) / dt, -150, 150) - v) * 0.35); lastP = touchP = p; strength = moveTowards(strength, gh.k, dt / 0.3);
            if (time - lastRipT > 0.5) { addRipple(p, 0.55 * gh.k, time); lastRipT = time; }                     // 沿路留下小波紋
            if (gh.rip !== ghRip) { ghRip = gh.rip; addRipple([gh.r[0], 0, gh.r[1]], 1.4 * gh.k, time); }        // 每一拍炸開一圈大的
        }
        else { haveLast = false; strength = moveTowards(strength, 0, dt / 0.6); const k = Math.exp(-dt * 4); vel = [vel[0] * k, vel[1] * k, vel[2] * k]; }
        if (n === 2) twoFingers(list[0], list[1]);
        else {
            mode2 = 0; scene2 = false; d0 = 0;
            twistAng *= Math.exp(-dt * 1.4);             // 放開後慢慢轉回來
            if (n === 0 && gh) { twistAng = gh.a; twistC = gh.c; twistRad = gh.rad; }
        }
        push(time);
        for (const t of list) {                          // 這一幀看過了：放開的拿掉（同一幀內按下又放開的，下一幀才算放開）
            if (t.phase === ENDED) touches.delete(t.id);
            t.began = false; t.px = t.sx; t.py = t.sy;
        }
    }
    push(0);
    return api;
})();

applyTableParams();   // 先把預設值送進 U（之後改了 tablePrm 要再呼叫一次；Modes.update 每幀自己會送 _DzModeA/B）

// ================================================================ 畫（DzGlow＋四個材質）
export class Table {
    // G＝glx.js 模組；U＝sky.js 的全域參數表；T＝貼圖表（T.__black 是 1×1 黑）
    constructor(gl, G, U, T) {
        this.gl = gl; this.G = G; this.U = U; this.T = T;
        this.P = {
            splat: G.program(gl, SH.SPLAT_VS, SH.SPLAT_FS, '桌上光點'),
            glow: G.program(gl, SH.GLOW_VS, SH.GLOW_FS, '桌上光點柔焦層'),
            lines: G.program(gl, SH.LINES_VS, SH.LINES_FS, '桌上線條'),
            depth: G.program(gl, SH.DEPTH_VS, SH.DEPTH_FS, '桌上遮擋'),
            blur: G.program(gl, SH.BLIT_VS, SH.BLUR_FS, '柔焦模糊'),
            down: G.program(gl, SH.BLIT_VS, SH.DOWN_FS, '柔焦縮小'),
            comp: G.program(gl, SH.BLIT_VS, SH.COMP_FS, '柔焦疊回'),
            drip: G.program(gl, SH.BLIT_VS, SH.DRIP_FS, '柔焦直條'),
            zone: G.program(gl, SH.ZONE_VS, SH.ZONE_FS, '規劃圖'),
        };
        this.quad = gl.createVertexArray();
        // 小圖優先用半精度浮點（Unity：ARGBHalf），不能畫進去就退回 8 位元
        this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
        this.rt = null; this.splat = null; this.lines = null; this.occ = null; this.ready = false;
    }

    // 光點＋遮擋，建好所有緩衝。T21＝原本那一塊；M50＝新的四塊 A1 A2 B1 B2（C:/Android/glow_50/tools 產生，格式和座標都一樣）
    async load(base = 'data/', onStatus, model = 'T21') {
        const gl = this.gl;
        onStatus?.('載入桌上模型的光點…');
        const get = fetchBytes;
        const [pts, mesh] = await Promise.all([get(base + model + '_pts.bytes'), get(base + model + (model === 'T21' ? '_mesh.bytes' : '_occ.bytes'))]);
        onStatus?.('生成光點…');
        const m = buildTableMeshes(pts), o = parseOccluder(mesh);
        const buf = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
        const A = (loc, n, type, stride, off, div) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, false, stride, off); gl.vertexAttribDivisor(loc, div); };

        // 光點：每顆一筆（28 位元組），四個角由 gl_VertexID 算
        let vao = gl.createVertexArray(), vb = buf(m.splat);
        gl.bindVertexArray(vao);
        A(0, 3, gl.FLOAT, SPLAT_STRIDE, 0, 1);
        A(2, 2, gl.HALF_FLOAT, SPLAT_STRIDE, 12, 1); A(3, 2, gl.HALF_FLOAT, SPLAT_STRIDE, 16, 1); A(4, 2, gl.HALF_FLOAT, SPLAT_STRIDE, 20, 1); A(5, 2, gl.HALF_FLOAT, SPLAT_STRIDE, 24, 1);
        this.splat = { vao, vb, n: m.total };

        // 線條：每個端點一筆（32 位元組）
        vao = gl.createVertexArray(); vb = buf(m.lines);
        gl.bindVertexArray(vao);
        A(0, 3, gl.FLOAT, LINE_STRIDE, 0, 0); A(1, 2, gl.HALF_FLOAT, LINE_STRIDE, 12, 0);
        A(2, 2, gl.HALF_FLOAT, LINE_STRIDE, 16, 0); A(3, 2, gl.HALF_FLOAT, LINE_STRIDE, 20, 0); A(4, 2, gl.HALF_FLOAT, LINE_STRIDE, 24, 0); A(5, 2, gl.HALF_FLOAT, LINE_STRIDE, 28, 0);
        this.lines = { vao, vb, n: m.segments * 2 };

        // 遮擋（實體模型）
        vao = gl.createVertexArray(); vb = buf(o.pos);
        gl.bindVertexArray(vao);
        A(0, 3, gl.FLOAT, 0, 0, 0);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, o.idx, gl.STATIC_DRAW);
        this.occ = { vao, vb, ib, n: o.nt * 3 };
        gl.bindVertexArray(null);
        this.model = model; this.occData = o; this.zoneMesh = null; this.zoneAnchors = this.zoneHull = null;   // 規劃圖第一次打開時才算每棟的分區

        this.ready = true;
        return { points: m.n, subs: m.total, segments: m.segments, occTris: o.nt };
    }

    // 0.56 規劃圖：實體模型網格每個頂點的分區（planVertexZones）＋ 標籤釘的位置（Unity DzControlUI.EnsureAnchors）
    ensureZone() {
        if (this.zoneMesh || !this.occData || !Plan.Fine) return this.zoneMesh;
        const gl = this.gl, o = this.occData, z = planVertexZones(o.pos, o.idx, Plan.Fine);
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.occ.vb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 0);
        const zb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, zb); gl.bufferData(gl.ARRAY_BUFFER, z, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.occ.ib);
        gl.bindVertexArray(null);
        this.zoneMesh = { vao, zb, n: this.occ.n };
        // 標籤的點貼在那個位置真正的表面上（屋頂、街道、山，取最高的那個面）再高 1.5 mm
        //   以前找附近格子裡最高的頂點：平地中間沒有頂點，高度變成 0，點就往下掉到隔壁那一區
        const m = 1 / 2500, P = o.pos, I = o.idx, top = (x, z) => {
            let h = 0;
            for (let t = 0; t < I.length; t += 3) {
                const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = P[a] - x, az = P[a + 2] - z, bx = P[b] - x, bz = P[b + 2] - z, cx = P[c] - x, cz = P[c + 2] - z;
                const u = bx * cz - bz * cx, v = cx * az - cz * ax, w = ax * bz - az * bx, s = u + v + w;
                if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0) || Math.abs(s) < 1e-14) continue;
                h = Math.max(h, (u * P[a + 1] + v * P[b + 1] + w * P[c + 1]) / s);
            }
            return h;
        };
        this.zoneAnchors = Plan.anc.map(p => [p[0] * m, top(p[0] * m, p[1] * m) + 0.0015, p[1] * m]);
        // 模型外形的端點：每 8 m 一格留最高和最低的頂點，再挑出 160 個方向上最外面的（說明框離看得到的邊剛好 42，不是離一個方盒子）
        const C = 8, A = Plan.A, W = Math.ceil(A.w / 8) + 1, H = Math.ceil(A.h / 8) + 1, hi = new Int32Array(W * H).fill(-1), lo = new Int32Array(W * H).fill(-1);
        for (let v = 0; v < P.length; v += 3) {
            const c = Math.min(Math.max(Math.floor((P[v + 2] / m - A.z0) / C), 0), H - 1) * W + Math.min(Math.max(Math.floor((P[v] / m - A.x0) / C), 0), W - 1);
            if (hi[c] < 0 || P[v + 1] > P[hi[c] + 1]) hi[c] = v; if (lo[c] < 0 || P[v + 1] < P[lo[c] + 1]) lo[c] = v;
        }
        const cand = [...hi, ...lo].filter(v => v >= 0), hull = new Set();
        for (let k = 0; k < 160; k++) {
            const y = 1 - (k + 0.5) / 80, r = Math.sqrt(1 - y * y), dx = r * Math.cos(k * 2.399963), dz = r * Math.sin(k * 2.399963); let best = -9, at = 0;
            for (const v of cand) { const q = P[v] * dx + P[v + 1] * y + P[v + 2] * dz; if (q > best) { best = q; at = v; } }
            hull.add(at);
        }
        this.zoneHull = [...hull].map(v => [P[v], P[v + 1], P[v + 2]]);
        return this.zoneMesh;
    }
    // 一張小圖。depth＝要不要深度；nearest＝點取樣（直條要一格一格硬邊）
    _target(w, h, depth, nearest) {
        const gl = this.gl, fb = gl.createFramebuffer(), tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        // 沒有浮點：用 sRGB 的 8 位元（寫進去自動從線性轉、讀出來自動轉回，暗的地方不會一階一階的；Unity 退回 ARGB32 時也是這樣存）
        gl.texStorage2D(gl.TEXTURE_2D, 1, this.half ? gl.RGBA16F : gl.SRGB8_ALPHA8, w, h);
        const fl = nearest ? gl.NEAREST : gl.LINEAR;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fl); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, fl);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        let dep = null;
        if (depth) {
            dep = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, dep); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
        }
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        return { fb, tex, dep, w, h, ok };
    }
    _free() {
        const gl = this.gl;
        if (this.rt) for (const t of Object.values(this.rt)) { if (!t.fb) continue; gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); if (t.dep) gl.deleteRenderbuffer(t.dep); }
        this.rt = null;
    }

    // 主畫面大小變了：重建 1/4、1/8 的小圖（DzGlow 的 A、B、E、F＝1/4；C、D＝1/8；只有 A 有深度；E、F 點取樣）
    resize(w, h) {
        const gl = this.gl, keep = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        this._free();
        const w4 = Math.max(1, Math.floor(w / 4)), h4 = Math.max(1, Math.floor(h / 4)), w8 = Math.max(1, Math.floor(w / 8)), h8 = Math.max(1, Math.floor(h / 8));
        const make = () => ({
            A: this._target(w4, h4, true, false), B: this._target(w4, h4, false, false),
            C: this._target(w8, h8, false, false), D: this._target(w8, h8, false, false),
            E: this._target(w4, h4, false, true), F: this._target(w4, h4, false, true), w, h,
        });
        this.rt = make();
        if (this.half && !this.rt.A.ok) { this._free(); this.half = false; this.rt = make(); }   // 浮點小圖畫不進去 → 退回 8 位元
        if (!this.rt.A.ok) console.warn('桌上光點：柔焦用的小圖建立失敗，柔焦不會畫');
        gl.bindFramebuffer(gl.FRAMEBUFFER, keep);
    }

    // 遮擋（只寫深度）＋光點＋線條，畫進目前綁定的畫面緩衝。clear：0＝不清、1＝只清深度、2＝顏色和深度都清
    _scene(prSplat, ex, lineOn, lineK, clear) {
        const gl = this.gl, G = this.G, U = this.U, T = this.T, P = this.P;
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.colorMask(true, true, true, true);
        if (clear) { gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(clear === 2 ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.DEPTH_BUFFER_BIT); }
        // DzDepthOnly：ZWrite On、ColorMask 0、Cull Off
        gl.disable(gl.BLEND); gl.colorMask(false, false, false, false);
        G.use(gl, P.depth, U, T, ex);
        gl.bindVertexArray(this.occ.vao); gl.drawElements(gl.TRIANGLES, this.occ.n, gl.UNSIGNED_INT, 0);
        gl.colorMask(true, true, true, true);
        // DzSplat／DzSplatGlow／DzLines：Blend One One、ZWrite Off、ZTest LEqual、Cull Off
        gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        G.use(gl, prSplat, U, T, ex);
        gl.bindVertexArray(this.splat.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.splat.n);
        if (lineOn) {
            G.use(gl, P.lines, U, T, { ...ex, _DzLineK: lineK });
            gl.bindVertexArray(this.lines.vao); gl.drawArrays(gl.LINES, 0, this.lines.n);
        }
    }
    // Graphics.Blit：整張 src 用某一道處理畫到 dst
    _blit(src, dst, pr, extra) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
        this.G.use(gl, pr, this.U, this.T, { _MainTex: src.tex, _MainTex_TexelSize: [1 / src.w, 1 / src.h, src.w, src.h], ...extra });
        gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // DzGlow.Blur：橫、直各做 n 次；直向半徑大的時候多做幾次，避免一格一格
    _blur(src, tmp, rx, ry, n) {
        const ny = n + clamp(Math.ceil(f(f(ry) / f(2.2))) - 1, 0, 3), nx = n + clamp(Math.ceil(f(f(rx) / f(2.2))) - 1, 0, 2);
        const sx = rx / Math.sqrt(nx), sy = ry / Math.sqrt(ny);
        for (let i = 0; i < nx; i++) {
            this._blit(src, tmp, this.P.blur, { _DzBlurDir: [sx, 0, 0, 0] });
            this._blit(tmp, src, this.P.blur, { _DzBlurDir: [sx * 0.5, 0, 0, 0] });
        }
        for (let i = 0; i < ny; i++) {
            this._blit(src, tmp, this.P.blur, { _DzBlurDir: [0, sy, 0, 0] });
            this._blit(tmp, src, this.P.blur, { _DzBlurDir: [0, sy * 0.5, 0, 0] });
        }
    }

    // 每幀：遮擋（只寫深度）＋光點＋線條＋柔焦，畫進「目前綁定的畫面緩衝」（＝mainFb，大小 cam.uScreen）
    //   cam＝{ uVP, uCamPos, uCamR, uCamU, uCamF, uP11, uScreen }　objToWorld＝直排 4×4（模型座標→世界）
    //   time＝著色器的時鐘（Unity 的 _Time.y）　mainFb＝主畫面緩衝（柔焦畫完小圖之後綁回來疊上去）
    //   opt.keepDepth＝true 就不清主畫面的深度（預設會先清，跟 Unity 相機每幀清深度一樣；顏色不動）
    //   畫完留下的狀態：綁著 mainFb、viewport 整張、深度測試關、不寫深度、混色開（ONE, ONE）、沒有綁 VAO
    draw(cam, objToWorld, time, mainFb, opt = {}) {
        if (!this.ready) return;
        const gl = this.gl, U = this.U, T = this.T, P = this.P;
        const W = cam.uScreen[0], H = cam.uScreen[1];
        if (!this.rt || this.rt.w !== W || this.rt.h !== H) this.resize(W, H);

        // ---- DzGlow.Pre：一個像素在 1 公尺外有多寬（公尺）
        const m11 = Math.max(Math.abs(cam.uP11), 1e-4);
        const pxAng = 2 / (m11 * Math.max(H, 1));
        U._DzCrispPxK = 0.6 * pxAng;                     // 實心點至少 1.2 像素寬
        U._DzGlowPxK = 0.75 * 4 * pxAng;                 // 柔焦層的點至少 1.5 個（1/4 貼圖的）像素
        const ex = { uVP: cam.uVP, uCamPos: cam.uCamPos, uCamR: cam.uCamR, uCamU: cam.uCamU, uObjToWorld: objToWorld, uTime: time, _DzLineK: 1 };
        if (this.model !== 'T21') {                      // 新四塊大一倍，要站遠看：離超過 0.55 m 就少畫一些點（每顆自己的亂數決定，走近又全部回來），不然整片擠成白的
            const c = cam.uCamPos, d = Math.hypot(c[0] - 0.25, c[1], c[2] - 0.1); ex._DzDensity = U._DzDensity * clamp(0.55 / d, 0.35, 1);
        }
        const lineOn = (U._DzLine ?? 0) > 0.001;         // 線條亮度 0 的時候畫了也是加 0，就不畫

        // ---- 主畫面：遮擋 → 光點 → 線條（Unity 是場景裡的三個物件）
        gl.viewport(0, 0, W, H);
        this._scene(P.splat, ex, lineOn, 1, opt.keepDepth ? 0 : 1);
        // ---- 0.56 規劃圖（DzZone：Transparent、ZWrite Off、ZTest LEqual、Cull Off、Offset −1 −1、一般的透明混色）
        if ((U._DzDiagram ?? 0) > 0.001 && this.ensureZone()) {
            gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
            gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -1);
            gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            this.G.use(gl, P.zone, U, T, ex);
            gl.bindVertexArray(this.zoneMesh.vao); gl.drawElements(gl.TRIANGLES, this.zoneMesh.n, gl.UNSIGNED_INT, 0);
            gl.disable(gl.POLYGON_OFFSET_FILL);
        }

        // ---- 柔焦（DzGlow）：光點畫到 1/4 小圖 → 直條 → 高斯模糊 → 再縮一半、模糊更寬 → 兩層加起來疊回畫面
        const amt = U._DzGlow ?? 0, drip = U._DzDripAmt ?? 0;
        if (!(amt <= 0.001 && drip <= 0.001) && this.rt.A.ok) {
            const size = Math.max(U._DzGlowSize, 0.1), streak = Math.max(U._DzStreak, 0);
            let rx = size / (1 + 0.5 * streak), ry = size * (1 + streak);
            const res = Math.min(W, H) / 1080;           // 解析度不同時模糊範圍看起來一樣：以短邊 1080 為準
            rx *= res; ry *= res;
            const { A, B, C, D, E, F } = this.rt;

            gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.viewport(0, 0, A.w, A.h);
            this._scene(P.glow, ex, lineOn, 0.12, 2);    // 柔焦層的線條亮度打折（1/4 小圖，一條線等於 4 倍粗）
            gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);

            // 垂直條紋（pixel sorting 感）：先短短均勻拉一次補滿，再用每欄不同的長度拉長、淡出
            let dripTex = T.__black;
            if (drip > 0) {
                const len = Math.max(U._DzDripLen, 0.01), colW = Math.max(U._DzDripW, 1), tq = time;
                // 直條沿模型的「上方」立起來（不是螢幕的上方）：相機座標（x 右、y 上、z 朝後）→ 模型直立座標的轉法、投影參數
                const R = cam.uCamR, Up = cam.uCamU, Fw = cam.uCamF, vp = cam.uVP, o = objToWorld;
                const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
                const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
                const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
                const toView = w => [dot(w, R), dot(w, Up), -dot(w, Fw)];
                const Y = nrm(toView(nrm([o[4], o[5], o[6]])));                    // 模型的上方
                const Z = nrm(cross(toView(nrm([o[0], o[1], o[2]])), Y));          // 模型的右方 × 上方
                const X = cross(Y, Z);
                // 投影矩陣的 m00、m02、m12 從 uVP 拆出來（m11＝uP11）：clip.x＝m00·x＋m02·z、clip.y＝m11·y＋m12·z（z＝−前方）
                const r0 = [vp[0], vp[4], vp[8]], r1 = [vp[1], vp[5], vp[9]];
                const m00 = Math.max(Math.abs(dot(r0, R)), 1e-4), m02 = -dot(r0, Fw), m12 = -dot(r1, Fw);
                const cosEl = Math.sqrt(Math.max(0, 1 - Y[2] * Y[2]));             // 鏡頭中心那條視線的仰角（Y.z＝上方朝鏡頭多少）
                const fovH = 2 * Math.atan(1 / m00), fovV = 2 * Math.atan(1 / m11);
                const texel = 4 / Math.max(W, 1);                                  // 柔焦層是 1/4 大小
                const dx = {
                    _DzDripU0: [X[0], X[1], X[2], 0], _DzDripU1: [Y[0], Y[1], Y[2], 0], _DzDripU2: [Z[0], Z[1], Z[2], 0],
                    _DzDripK: [1 / m00, 1 / m11, m02, m12], _DzDripA: [colW * texel * fovH / Math.max(cosEl, 0.25), fovV, 0, 0],
                };
                this._blit(A, E, P.drip, { ...dx, _DzDripP: [len / 8, colW, tq, 0] });
                this._blit(E, F, P.drip, { ...dx, _DzDripP: [len, colW, tq, 1] });
                dripTex = F.tex;
            }
            if (amt > 0) {
                this._blur(A, B, rx * 0.6, ry * 0.6, 1);     // 第一層（1/4）：窄
                this._blit(A, C, P.down);                    // 第二層（1/8）：寬
                this._blur(C, D, rx, ry, 2);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, mainFb); gl.viewport(0, 0, W, H);
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
            // 柔焦強度 0（只剩直條）時那兩層乘出來是 0，就不模糊、直接給黑的
            this.G.use(gl, P.comp, U, T, { _MainTex: amt > 0 ? A.tex : T.__black, _DzGlow2: amt > 0 ? C.tex : T.__black, _DzDripTex: dripTex });
            gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(null);
    }

    free() {
        const gl = this.gl;
        this._free();
        for (const m of [this.splat, this.lines, this.occ]) if (m) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); if (m.ib) gl.deleteBuffer(m.ib); }
        this.splat = this.lines = this.occ = null; this.ready = false;
    }
}
