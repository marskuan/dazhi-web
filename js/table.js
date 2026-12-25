// 桌上模型的光點（Unity 版 DiyGlow.BuildMeshes、DzGlow、DzSplatParams、DzTouchPlay 的搬移）
//   模型座標：x 東、y 上、z 北；網格頂點單位＝實體公尺（真實 1 m＝1/2500）
//   這個檔案上半部（System.Random、半精度、生網格）不碰 WebGL，Node 也能直接 import 來測（test/table.test.mjs）
import { U, prm } from './sky.js';
import { Plan, planVertexZones } from './plan.js';
import { fetchBytes, FILES } from './net.js';
import * as SH from './table-shaders.js';
import { Flow } from './flow.js';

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

// 密度滑桿：每顆光點自己一個亂數，≤ 密度的才畫。照亂數排好 → 只要把前面那幾成交給顯示卡，畫不到的完全不用算；線條照兩端比較小的那個排
//   新四塊（four）先照哪一片分組、每組裡面再照亂數：桌上沒擺的那幾片整組不送，不用算完才丟掉。線條的第五組＝兩端在不同片
//   回傳 splat、lines（重新排過的）、dotKey、segKey（排好的亂數，×2^20 的整數）、dotAt、segAt（每一組從第幾個開始，最後一個＝總數）
const RQ = 1048576, Z01 = f(0.1);
const pieceOf = (x, z) => (z > Z01 ? 0 : 2) + (x < 0.25 ? 0 : 1);          // 跟著色器的 PieceK 一樣：0 A1、1 A2、2 B1、3 B2
const rk = h => { const v = Math.sin(halfToFloat(h) * 78.233 + 3.1) * 24634.6345; return v - Math.floor(v); };
const I4T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const mat4Mul = (a, b) => { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3]; return r; };      // 直排 4×4：a·b
export function orderByRand(m, four = false) {
    const sort = (n, ng, grp, key) => {
        const k = new Float64Array(n), idx = new Uint32Array(n), out = new Uint32Array(n), at = new Array(ng + 1).fill(0);
        for (let i = 0; i < n; i++) { const g = grp(i); at[g + 1]++; k[i] = (g * RQ + Math.floor(key(i) * RQ)) * RQ + i; }
        k.sort();
        for (let i = 0; i < n; i++) { const q = Math.floor(k[i] / RQ); out[i] = q % RQ; idx[i] = k[i] - q * RQ; }
        for (let g = 0; g < ng; g++) at[g + 1] += at[g];
        return [idx, out, at];
    };
    const take = (buf, stride, idx) => {
        const w = stride / 4, a = new Uint32Array(buf), b = new Uint32Array(idx.length * w);
        for (let i = 0, o = 0; i < idx.length; i++) for (let k = 0, s = idx[i] * w; k < w; k++) b[o++] = a[s++];
        return b;
    };
    const sh = new Uint16Array(m.splat), lh = new Uint16Array(m.lines), sf = new Float32Array(m.splat), lf = new Float32Array(m.lines);
    const gd = four ? i => pieceOf(sf[i * 7], sf[i * 7 + 2]) : () => 0, gl = four ? i => { const a = pieceOf(lf[i * 16], lf[i * 16 + 2]); return a === pieceOf(lf[i * 16 + 8], lf[i * 16 + 10]) ? a : 4; } : () => 0;
    const [di, dotKey, dotAt] = sort(m.total, four ? 4 : 1, gd, i => rk(sh[i * 14 + 7]));
    for (let v = 0; v < m.segments * 2; v++) lh[v * 16 + 7] = floatToHalf(rk(lh[v * 16 + 9]));      // UV0.y＝這個端點的亂數
    const [li, segKey, segAt] = sort(m.segments, four ? 5 : 1, gl, i => Math.min(rk(lh[i * 32 + 9]), rk(lh[i * 32 + 25])));
    return { splat: take(m.splat, SPLAT_STRIDE, di), lines: take(m.lines, LINE_STRIDE * 2, li), dotKey, segKey, dotAt, segAt };
}
export function countUpTo(key, d, s = 0, e = key.length) {      // 從第 s 個到第 e 個（照亂數排好的一組）裡，亂數 ≤ d 的有幾個
    const q = Math.floor(d * RQ); let a = s, b = e;
    while (a < b) { const c = (a + b) >> 1; if (key[c] <= q) a = c + 1; else b = c; }
    return a - s;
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
// 新四塊的遮擋網格照片分組：0…3＝整個在同一片裡、4＝跨過兩片的交界。只擺幾片的時候，沒擺的那幾組不送，跨交界的才一格一格看
export function groupTris(o) {
    const g = new Uint8Array(o.nt), at = [0, 0, 0, 0, 0, 0], P = o.pos, I = o.idx, idx = new Uint32Array(I.length), pc = v => pieceOf(P[v * 3], P[v * 3 + 2]);
    for (let t = 0; t < o.nt; t++) { const a = pc(I[t * 3]); g[t] = a === pc(I[t * 3 + 1]) && a === pc(I[t * 3 + 2]) ? a : 4; at[g[t] + 1]++; }
    for (let k = 0; k < 5; k++) at[k + 1] += at[k];
    const w = at.slice(); for (let t = 0; t < o.nt; t++) { const q = w[g[t]]++ * 3; for (let k = 0; k < 3; k++) idx[q + k] = I[t * 3 + k]; }
    o.idx = idx; return at;
}

// 下載來的光點排成要畫的樣子。純計算，慢的手機要算一兩秒 → 在背景執行緒算（table.worker.js），主畫面（相機）不用停；背景開不起來才在這裡算
export function arrange(pts, mesh, four) {
    const m = buildTableMeshes(pts), o = parseOccluder(mesh), r = orderByRand(m, four), triAt = four ? groupTris(o) : null;
    return { n: m.n, total: m.total, segments: m.segments, o, r, triAt };
}
function openArranger() {
    try {
        const w = new Worker(new URL('./table.worker.js', import.meta.url), { type: 'module' }); let up;
        const open = new Promise(res => { up = res; }), out = new Promise((res, rej) => { w.onmessage = e => e.data === 'open' ? up(true) : res(e.data); w.onerror = e => { up(false); rej(new Error(e.message || '出錯')); }; }); out.catch(() => { });
        const calc = async (pts, mesh, four) => {
            try {
                if (!await Promise.race([open, new Promise(r => setTimeout(r, 4000))])) throw new Error('開不起來');      // 只等它開起來；開起來以後在算的，慢也等它（主畫面照常）
                w.postMessage({ pts, mesh, four }); return await out;
            } catch (e) { w.terminate(); console.warn('光點的排列改在主畫面算', e); return arrange(pts, mesh, four); } finally { w.terminate(); }
        };
        calc.stop = () => w.terminate(); return calc;
    } catch { return async (...a) => arrange(...a); }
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
    model: 'T21',             // 桌上是哪個模型（線條多寡不同，亮度要分開算）
    cam: 0,                   // 1＝疊在相機畫面上：背景本來就有光，光點加亮成 2 倍才看得到
    show: 0,                  // DEMO 接到幾成：DEMO 有自己的一套燈光（原本的顏色和亮度）
    calm: 0,                  // 我的設計切到幾成：飄出去的光絲收回原地
};
// 12-22 使用者：「預設用我剛剛給你的影片」。那支影片的設定（亮度 1.8%、線條 160%、白平衡暖 46、色相 −34°、彩度 185%、大小 1.0）＝現在的預設，滑桿顯示 100%、中性、0°
//   （滑桿的 100% 還是「現在的大直」：街景、天空、看得到幾顆星不跟著變）
//   顏色＝三種光和絲霧先套好影片的白平衡、色相、彩度；可以是負的，跟原本一樣最後才夾到 0
const VIDEO = { home: [-0.2074, 0.6274, 0.9387], shop: [0.4693, 0.4124, 1.2236], tower: [1.0662, 0.8297, 0.8422], silk: [-0.3889, 0.4393, 0.8767] };
// 12-24 使用者：「我希望我截圖的是對準模型的預設值」。那張截圖的設定：亮度 167%、線條 29%、柔焦 37%、彩度約 52%、隨機配色（住家 166°／95、店面 212°／50、高樓 355°／88）
//   12-25 換成手機存下來的確切數字（亮度 167.3%、線條 29.18%、柔焦 37.2%、範圍 0.73、彩度 62.35%、白平衡 −5.1 已經乘進顏色、住家 164.2°／88、店面 222.0°／44、高樓 351.6°／95）
//   → 跟上面一樣直接當成模型新的 100%、「原本」：街景、天空、看得到幾顆星不跟著變；「我的設計」和 DEMO 還是用自己原本的。App 的 DzSplatParams.LOOK_* 是同一組數字，改要一起改
//   顏色＝VIDEO 換好顏色（sky.js 的 PaintC）；彩度在著色器的 GradeP 乘，之後按「隨機」、調色相也一樣淡
const LOOK = { home: [0.0120, 0.8395, 0.5067], shop: [0.3553, 0.5482, 1.1706], tower: [1.7936, 0.0045, 0.0621], silk: [0.0102, 0.7157, 0.4320], gain: 1.673, sat: 0.6235 };
//   亮度：線條只是把光分到線上去，不是多出來的光 → 線條調多少，整體都一樣亮。[沒有線條時的亮度, 線條每 100% 多出幾倍的光]（量的）
const GAIN = { T21: [0.0503, 1.905], M50: [0.0437, 0.895] };

// 六種動態：切換時舊的淡出、新的淡入（DzSplatParams.Update／SnapMode）。每幀呼叫 Modes.update(dt)
export const Modes = {
    names: ['呼吸', '游動', '漩渦', '上升', '波紋', '閃爍'],
    w: new Float32Array(6), init: false,
    t: 0,                     // 動態走到第幾秒：每一格加「過了幾秒 × 速度」，調速度的時候光點不會整個跳一下
    set(index) { tablePrm.motionMode = clamp(Math.round(index) || 0, 0, 5); if (!Modes.init) Modes.snap(); Modes.push(); },
    snap() { for (let i = 0; i < 6; i++) Modes.w[i] = i === tablePrm.motionMode ? 1 : 0; Modes.init = true; Modes.push(); },   // 立刻切到目前的模式（不過渡）
    update(dt) {
        if (!Modes.init) Modes.snap();
        Modes.t += dt * Math.max(tablePrm.motSpeed, 0);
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
    const look = p.style === 1 ? 1 - p.show : 0, g = GAIN[p.model] || GAIN.T21, now = look * (1 - p.calm), C = (a, k) => [0, 1, 2].map(i => { const v = a[i] + (VIDEO[k][i] - a[i]) * look; return v + (LOOK[k][i] - v) * now; });      // now＝截圖那組樣子套幾成（我的設計、DEMO 用原本的）
    U._DzColHome = [...C(p.colHome, 'home'), 1]; U._DzColShop = [...C(p.colShop, 'shop'), 1]; U._DzColTower = [...C(p.colTower, 'tower'), 1]; U._DzLookS = (LOOK.sat - 1) * now;      // 只有桌上模型用（街景用的是真實燈色）
    U._DzPxK = p.pxK; U._DzBR = p.brightMul * (1 + (g[0] * (1 + p.cam) * (1 + (LOOK.gain - 1) * now) / (1 + g[1] * p.line) - 1) * look); U._DzWL = p.waveLen; U._DzMeter = p.meter;
    U._DzGlow = p.glow; U._DzGlowSize = p.glowSize; U._DzStreak = p.streak; U._DzLine = p.line;
    U._DzGlowMix = [p.glowMix[0], p.glowMix[1], 0, 0];
    p.motionMode = clamp(Math.round(p.motionMode) || 0, 0, 5);
    if (!Modes.init) Modes.snap(); else Modes.push();
    U._DzMotAmp = p.motAmp; U._DzMotT = p.timeOverride >= 0 ? p.timeOverride * p.motSpeed : Modes.t; U._DzSwimScale = p.swimScale; U._DzBreathPeriod = p.breathPeriod;
    U._DzSilk = p.silk * (1 - p.calm); U._DzSilkLen = p.silkLen; U._DzSilkCol = [...C(p.silkCol, 'silk'), 1];
}

// 風格（DzSplatParams.套用風格）：整組外觀一次換掉（只改表現：顏色、粒子粗細、柔光、動態；不加也不減物件）
//   set＝會改到的欄位；顏色會改到 sky.js 的 prm.colHome／colShop／colTower
export const STYLES = [
    { name: '原本', set: {
        colHome: [1.0, 0.70, 0.42], colShop: [1.0, 0.55, 0.26], colTower: [0.80, 0.86, 1.0],
        size: 1.0, sizeVar: 0.25, glow: 2.2, glowSize: 1.8, streak: 1.5, line: 0, motionMode: 0, motAmp: 1, silk: 0, brightMul: 1.2 } },
    // 深藍→紫→白的極細粒子，亮的地方偏白紫、散開的地方偏藍，外圍是圓的柔光
    { name: '藍紫絲霧', set: {
        colHome: [0.20, 0.34, 1.0], colShop: [0.58, 0.34, 1.0], colTower: [0.88, 0.90, 1.0], silkCol: [0.06, 0.14, 0.85],
        size: 1.0, sizeVar: 0.5, glow: 0.372, glowSize: 0.73, streak: 0, line: 0.2918, motionMode: 1, motAmp: 1, silk: 1, silkLen: 230, brightMul: 3.2 } },
];
export function applyStyle(name) {                       // 名稱（'原本'、'藍紫絲霧'）或編號（0、1）
    const i = typeof name === 'number' ? clamp(Math.round(name), 0, STYLES.length - 1) : STYLES.findIndex(s => s.name === name);
    if (!(i >= 0)) { console.warn('沒有這個風格：' + name); return; }
    tablePrm.style = i;
    for (const [k, v] of Object.entries(STYLES[i].set)) tablePrm[k] = Array.isArray(v) ? [...v] : v;
    Modes.snap(); applyTableParams();
}

// ================================================================ DzTouchPlay：用手玩光點
//   一指滑過：光點像水一樣跟著手指流、在兩邊轉出漩渦，手指離開後再滑一段、慢慢流回原位（0.74，flow.js）　點一下：從那裡炸開一圈大波紋
//   兩指轉：手指中間的光點跟著轉成漩渦，放開後慢慢轉回原位　兩指捏合：放大（這裡只回報倍率，放大本身在 onPinch）
//   兩指時先看哪個動作先明顯（轉超過 10° 或距離變超過 12%），那次手勢就固定是轉或捏；從認出來的那一刻開始算，不會先跳一段
//
//   用法：手指按下／移動／放開時呼叫 down／move／up(id, x, z, sx, sy)，每幀呼叫 update(dt, time)（time 要跟 Table.draw 的同一個）
//     x、z＝手指指到的模型地面那一點，模型座標、真實公尺（x 東、z 北）；視線沒打到地面就給 null
//     sx、sy＝螢幕上的位置（y 往下）。原本的門檻（25、20、90 像素）是手機的實體像素，所以請給「CSS 像素 × devicePixelRatio」
//     mpp＝手指那裡一個 CSS 像素是模型上的幾公尺（手指有多粗：遠看粗、放大看細）
//     從按鈕／滑桿開始的觸控不要送進來（原本用 OverUI 擋掉）；抬頭／街景時也不要送
//   螢幕點 → 模型座標，原本 C#（DzTouchPlay.Hit）是這樣換的：
//     plane＝通過 Content 局部座標 (0, 0.008, 0)（板子上表面，實體公尺）、法線＝Content 的上方 的平面
//     ray＝Camera.main.ScreenPointToRay(DzZoom.Unzoom(screen))（畫面有數位放大時先換回放大前的位置）
//     視線跟平面平行或交點在鏡頭後面 → 沒打到；否則 real＝Content.InverseTransformPoint(交點) ÷ 比例(1/2500)
//     也就是：把視線換到模型座標（乘 objToWorld 的反矩陣），求它跟 y＝0.008 的交點，x、z 各乘 2500（y 固定是 20 公尺）
export const TouchPlay = (() => {
    const NR = 8, rips = new Float32Array(NR * 4), flow = new Flow(), FING = 15;      // FING＝手指的粗細（CSS 像素，水流推力剩六成的地方）
    let ripNext = 0;
    let touchP = [0, 0, 0], vel = [0, 0, 0], lastP = [0, 0, 0], haveLast = false;
    let strength = 0, lastRipT = 0, moved = 0, tBegin = 0;
    let scene1 = false, lastTapT = -9, lastTapPos = [0, 0];
    let hapStep = null;                                  // 上次喀的那一格
    let scene2 = false, mode2 = 0, d0 = 0, a0 = 0, twistAng = 0, twistTo = 0, twistRad = 120, twistC = [0, 0], press = 0;
    const touches = new Map();                           // id → 這根手指（順序＝按下的先後，等同 Input.GetTouch(0)、(1)）
    const api = {
        onToast: null,        // (文字)：原本的 ui.ShowToast（「漩渦 12°」）
        onPinch: null,        // (倍率, [sx, sy], 開始)：兩指捏合。原本是 DzZoom：開始時記下 z0＝目前倍率、u0＝(手指中間的 uv − 位移)／倍率；之後 z＝clamp(z0×倍率, 1, 最大)、位移＝uv − u0×z
        onDoubleTap: null,    // (sx, sy, x, z)：0.45 秒內、90 像素內點第二下（原本是走進街景 sky.RequestStreet）
        onHaptic: null,       // ('touch'｜'tick'｜'tap'｜'double')：震動，時機跟 App 的 DzTouchPlay 一樣
        onScene: null,        // ()：手指碰到模型（不是介面）：原本會把開著的滑桿卡收起來（ui.Close）
        hitTest: null,        // (sx, sy) → [x, z] 或 null：有給的話，漩渦中心用「兩指中間那一點」打到的地面（跟原本一樣）；沒給就用兩指各自那一點的中間
        down, move, up, update, reset, ghost, flow,
    };
    // 0.73 DEMO：自己動的手指。每幀給一次 { p 手指在哪、k 用力幾成、rip 換一個數就炸開一圈、r 在哪炸開、c a rad 漩渦的中心、角度、半徑 }，null＝沒有；真的手指碰到模型就讓給真的
    let gh = null, ghRip = -1;
    function ghost(g) { gh = g; if (!g) ghRip = -1; }
    const planeY = () => 0.008 / Math.max(tablePrm.meter, 1e-6);
    function put(id, x, z, sx, sy, mpp) {
        const t = touches.get(id); if (!t) return null;
        t.sx = sx; t.sy = sy; t.hit = x !== null && x !== undefined && Number.isFinite(x) && Number.isFinite(z);
        if (t.hit) { t.x = x; t.z = z; if (mpp > 0) t.mpp = mpp; if (t.way.length < 32) t.way.push([x, z]); } else t.way.length = 0;
        return t;
    }
    function down(id, x, z, sx, sy, mpp) { touches.set(id, { id, x: 0, z: 0, hit: false, sx, sy, px: sx, py: sy, began: true, ended: false, way: [], mpp: 0 }); put(id, x, z, sx, sy, mpp); }
    function move(id, x, z, sx, sy, mpp) { put(id, x, z, sx, sy, mpp); }
    function up(id, x, z, sx, sy, mpp) { const t = sx === undefined ? touches.get(id) : put(id, x, z, sx, sy, mpp); if (t) t.ended = true; }
    function reset() { touches.clear(); haveLast = false; strength = press = 0; flow.clear(); vel = [0, 0, 0]; twistAng = twistTo = 0; mode2 = 0; scene2 = false; d0 = 0; rips.fill(0); push(0); }

    const BEGAN = 0, MOVED = 1, ENDED = 2;
    const Ang = (a, b) => Math.atan2(-(b.sy - a.sy), b.sx - a.sx) * R2D;          // 原本螢幕 y 往上，這裡 y 往下 → 反號
    const dist2 = (a, b) => Math.hypot(a.sx - b.sx, a.sy - b.sy);
    const deltaAngle = (a, b) => { let d = (b - a) - Math.floor((b - a) / 360) * 360; if (d > 180) d -= 360; return d; };   // Mathf.DeltaAngle

    const big = () => Plan.A.w / 600;                    // 新四塊比原本那塊大幾倍
    function addRipple(p, s, now) { rips[ripNext * 4] = p[0]; rips[ripNext * 4 + 1] = p[2]; rips[ripNext * 4 + 2] = now; rips[ripNext * 4 + 3] = s; ripNext = (ripNext + 1) % NR; }

    function oneFinger(t, dt, now) {
        if (t.phase === BEGAN) { scene1 = true; moved = 0; tBegin = now; haveLast = false; api.onScene?.(); api.onHaptic?.('touch'); }
        if (!scene1) return;
        const step = Math.hypot(t.sx - t.px, t.sy - t.py); moved += step;                        // 撥光點的震動在 app.js 的 pointermove（跟著手指真的滑的距離），這裡不再震一次
        const tap = t.phase === ENDED && moved < 25 && now - tBegin < 0.35;
        if (tap) {   // 點兩下
            if (now - lastTapT < 0.45 && Math.hypot(t.sx - lastTapPos[0], t.sy - lastTapPos[1]) < 90) { lastTapT = -9; api.onHaptic?.('double'); api.onDoubleTap?.(t.sx, t.sy, t.hit ? t.x : null, t.hit ? t.z : null); }
            else { lastTapT = now; lastTapPos = [t.sx, t.sy]; api.onHaptic?.('tap'); }
        }
        if (!t.hit) { haveLast = false; return; }
        const p = [t.x, planeY(), t.z], way = t.way.splice(0); if (!way.length) way.push([t.x, t.z]);      // 手指這一格走過的路（一格可能來好幾個點）
        if (!haveLast) { lastP = [way[0][0], 0, way[0][1]]; haveLast = true; vel = [0, 0, 0]; press = 0; }
        press = moveTowards(press, 1, dt / 0.08);
        const d = dt / way.length, q = 1 - Math.exp(-d / 0.045), s = clamp(FING * (t.mpp || 2 * big()), 0, 0.09 * Plan.A.w);
        for (const [x, z] of way) {
            vel = [vel[0] + ((x - lastP[0]) / d - vel[0]) * q, 0, vel[2] + ((z - lastP[2]) / d - vel[2]) * q];
            flow.brush(lastP[0], lastP[2], x, z, vel[0], vel[2], s, press, d); lastP = [x, 0, z];
        }
        // 滑動時沿路留下波紋（隔開一點，每一圈都走完，不會被下一圈蓋掉）
        if (moved > 20 && now - lastRipT > 0.45 && Math.hypot(vel[0], vel[2]) > 20) { addRipple(p, 10.5, now); lastRipT = now; }
        // 點一下：大波紋
        if (tap) addRipple(p, 11.4, now);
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
        let ds = dist2(a, b) / d0, da = deltaAngle(a0, Ang(a, b));
        if (mode2 === 0) {      // 認出是轉還是捏：從這一刻的角度、距離開始算
            if (Math.abs(da) > 10) { mode2 = 2; a0 = Ang(a, b); da = 0; }
            else if (Math.abs(ds - 1) > 0.12) { mode2 = 1; d0 = Math.max(dist2(a, b), 1); ds = 1; api.onPinch?.(1, mid, true); }
        }
        const hs = mode2 === 1 ? Math.round(Math.log2(Math.max(ds, 1e-3)) * 4) : mode2 === 2 ? Math.round(da / 15) : null;   // 縮放每 1/4 倍程、漩渦每 15° 喀一下
        if (hs !== null) { if (hapStep !== null && hs !== hapStep) api.onHaptic?.('tick'); hapStep = hs; }
        if (mode2 === 1) api.onPinch?.(ds, mid, false);
        else if (mode2 === 2) {
            // 螢幕上逆時針轉 → 模型上也逆時針（從南邊看過去，東在右、北在上）
            twistTo = da * D2R * 1.3;
            const c = api.hitTest ? api.hitTest(mid[0], mid[1]) : (a.hit && b.hit ? [(a.x + b.x) * 0.5, (a.z + b.z) * 0.5] : null);
            if (c) twistC = [c[0], c[1]];
            if (a.hit && b.hit) twistRad = clamp(Math.hypot(a.x - b.x, a.z - b.z) * 0.6, 50 * big(), 260 * big());
            api.onToast?.('漩渦 ' + String(roundToInt(da)).replace('-', '−') + '°');
        }
    }

    function push(now) {
        U._DzTouch = [touchP[0], touchP[1], touchP[2], strength];
        U._DzTouchV = [vel[0], vel[1], vel[2], 0];
        U._DzTwist = [twistC[0], twistC[1], twistAng, twistRad];
        U._DzRips = rips; U._DzRipS = big();
        const L = flow.h * 3.6; U._DzFlowBox = [flow.x0, flow.z0, 1 / flow.side, 1 / flow.side]; U._DzFlowK = [flow.on ? 1 : 0, L * 0.42, L * 0.8, L * 0.09];
        let any = false;
        for (let i = 0; i < NR; i++) if (rips[i * 4 + 3] > 0 && now - rips[i * 4 + 2] < 4.2) any = true;
        U._DzRipOn = any ? 1 : 0;                        // 沒有波紋在跑：著色器就不算那 8 圈
    }

    // 每幀一次（DzTouchPlay.Update）。time＝著色器用的同一個時鐘（波紋的起始時間記的是它）
    function update(dt, time) {
        dt = Math.max(dt, 1e-3); flow.area(Plan.A);
        const list = [...touches.values()];
        for (const t of list) t.phase = t.began ? BEGAN : t.ended ? ENDED : MOVED;
        const n = list.length;
        if (!(n === 0 && gh)) strength = moveTowards(strength, 0, dt / 0.6);              // DEMO 的手指（畫法跟原本一樣）讓給真的手指
        if (n === 1) oneFinger(list[0], dt, time);
        else if (n === 0 && gh) {
            const p = [gh.p[0], planeY(), gh.p[1]]; if (!haveLast) { lastP = p; haveLast = true; }
            vel = vel.map((v, i) => v + (clamp((p[i] - lastP[i]) / dt, -150, 150) - v) * 0.35); lastP = touchP = p; strength = moveTowards(strength, gh.k, dt / 0.3);
            if (time - lastRipT > 0.5) { addRipple(p, 0.55 * gh.k, time); lastRipT = time; }                     // 沿路留下小波紋
            if (gh.rip !== ghRip) { ghRip = gh.rip; addRipple([gh.r[0], 0, gh.r[1]], 1.4 * gh.k, time); }        // 每一拍炸開一圈大的
        }
        else { haveLast = false; press = 0; const k = Math.exp(-dt * 4); vel = [vel[0] * k, vel[1] * k, vel[2] * k]; }
        flow.step(dt);
        if (n === 2) twoFingers(list[0], list[1]);
        else {
            mode2 = 0; scene2 = false; d0 = 0;
            twistTo *= Math.exp(-dt * 1.4);              // 放開後慢慢轉回來
        }
        twistAng += (twistTo - twistAng) * (1 - Math.exp(-dt * 22));
        if (n === 0 && gh) { twistAng = twistTo = gh.a; twistC = gh.c; twistRad = gh.rad; }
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
const LINE_PX = 1.3;      // 連線多粗（像素，短邊 1080 時）
export class Table {
    // G＝glx.js 模組；U＝sky.js 的全域參數表；T＝貼圖表（T.__black 是 1×1 黑）
    constructor(gl, G, U, T, { once = true } = {}) {
        this.gl = gl; this.G = G; this.U = U; this.T = T;
        this.P = {
            depth: G.program(gl, SH.DEPTH_VS, SH.DEPTH_FS, '桌上遮擋'), depthP: G.program(gl, SH.DEPTHP_VS, SH.DEPTHP_FS, '桌上遮擋（只擺幾片）'),
            blur: G.program(gl, SH.BLIT_VS, SH.BLUR_FS, '柔焦模糊'),
            down: G.program(gl, SH.BLIT_VS, SH.DOWN_FS, '柔焦縮小'),
            comp: G.program(gl, SH.BLIT_VS, SH.COMP_FS, '柔焦疊回'),
            zone: G.program(gl, SH.ZONE_VS, SH.ZONE_FS, '規劃圖'),
        };
        // 一格只算一次（table-shaders.js 的 DOT_VS 那一段）；很舊、畫不了的顯示卡用原本的畫法（畫面一樣，比較慢）
        this.once = once && gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] >= 64;
        if (this.once) {
            const S = ['tP', 'tC'];
            Object.assign(this.P, {
                sim: G.program(gl, SH.SIM_VS, SH.SIM_FS, '桌上光點（算）', S), simL: G.program(gl, SH.SIML_VS, SH.SIM_FS, '桌上線條（算）', S),
                dot: G.program(gl, SH.DOT_VS, SH.DOT_FS, '桌上光點'), dotG: G.program(gl, SH.DOT_VS, SH.DOTG_FS, '桌上光點柔焦層'),
                lineQ: G.program(gl, SH.LINEQ_VS, SH.LINE2_FS, '桌上線條'), lineG: G.program(gl, SH.LINEG_VS, SH.LINES_FS, '桌上線條柔焦層'),
            });
        } else this._oldWay();
        this.quad = gl.createVertexArray();
        // 小圖優先用半精度浮點（Unity：ARGBHalf），不能畫進去就退回 8 位元
        this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
        this.rt = null; this.splat = null; this.lines = null; this.occ = null; this.ready = false; this.cur = null; this.ring = 0;
        this.fadeA = 1; this.pm = null; this.pieces = [1, 1, 1, 1];       // 新四塊 A1、A2、B1、B2 各亮幾成（對著實體模型看的時候，桌上沒有的那幾片不畫）
        // 手指攪動的水流（TouchPlay.flow）：每格一點，線性取樣
        const F = TouchPlay.flow; this.flowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.flowTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, F.N, F.N); F.dirty = true;
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        // 「只算」的時候綁一張 1×1 的小圖：不要讓手機的顯示卡為了它把整張畫面搬進搬出
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
        this.tiny = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.tiny); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    _oldWay() {
        const gl = this.gl, G = this.G; this.once = false;
        Object.assign(this.P, {
            splat: G.program(gl, SH.SPLAT_VS, SH.SPLAT_FS, '桌上光點'), glow: G.program(gl, SH.GLOW_VS, SH.GLOW_FS, '桌上光點柔焦層'),
            lines: G.program(gl, SH.LINES_VS, SH.LINES_FS, '桌上線條'), line2: G.program(gl, SH.LINE2_VS, SH.LINE2_FS, '桌上線條（修平）'),
        });
    }

    // 畫模型要用的著色器都先編好（一支一支來，中間畫面照常）。「一格只算一次」的那幾支編不起來：換原本的畫法
    async _compiled() {
        const gl = this.gl, G = this.G, S = ['sim', 'simL', 'dot', 'dotG', 'lineQ', 'lineG'];
        if (this.once) try { for (const k of S) await G.ready(gl, this.P[k]); } catch (e) { if (e.stale) throw e; console.warn('桌上光點改用原本的畫法', e); for (const k of S) delete this.P[k]; this._oldWay(); }
        for (const [k, q] of Object.entries(this.P)) if (k !== 'zone') await G.ready(gl, q);
    }

    // 光點＋遮擋，建好所有緩衝。T21＝原本那一塊；M50＝新的四塊 A1 A2 B1 B2（C:/Android/glow_50/tools 產生，格式和座標都一樣）
    load(...a) { return this.loading ??= this._load(...a).catch(e => { this.loading = null; throw e; }); }      // 同一份不會載兩次；失敗了可以再叫一次
    async _load(base = 'data/', onStatus, model = 'T21') {
        const gl = this.gl;
        onStatus?.('載入桌上模型的光點…');
        const get = fetchBytes, four = model !== 'T21', calc = openArranger();      // 下載的時候就先把背景執行緒開好
        const [pts, mesh] = await Promise.all([get(base + FILES[model] + '_pts.bytes'), get(base + FILES[model] + (model === 'T21' ? '_mesh.bytes' : '_occ.bytes'))]).catch(e => { calc.stop?.(); throw e; });
        onStatus?.('生成光點…');
        const { o, r, triAt, ...m } = await calc(pts, mesh, four); await this._compiled();
        const buf = (data, use = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); return b; };
        const A = (loc, n, type, stride, off, div) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, false, stride, off); gl.vertexAttribDivisor(loc, div); };
        const VAO = f => { const v = gl.createVertexArray(); gl.bindVertexArray(v); f(); return v; };
        // 算好的東西放哪（每筆 24 位元組）；兩份輪流用，這一格在寫的時候上一格還在讀
        const TF = 24, keep = (n, vaos) => [0, 1].map(() => {
            const b = buf(n * TF, gl.DYNAMIC_COPY), tf = gl.createTransformFeedback();
            const v = vaos.map(f => VAO(() => { gl.bindBuffer(gl.ARRAY_BUFFER, b); f(); }));
            gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
            gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, b); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
            return { b, tf, v };
        });
        const each = (l, stride, off, div) => { A(l, 4, gl.FLOAT, stride, off, div); A(l + 1, 4, gl.HALF_FLOAT, stride, off + 16, div); };

        // 光點：每顆一筆（28 位元組）。原本的畫法＝一筆畫四個角（gl_VertexID 算角），所以 div＝1
        const div = this.once ? 0 : 1, vb = buf(r.splat);
        const vao = VAO(() => { A(0, 3, gl.FLOAT, SPLAT_STRIDE, 0, div); for (let k = 0; k < 4; k++) A(2 + k, 2, gl.HALF_FLOAT, SPLAT_STRIDE, 12 + k * 4, div); });
        this.splat = { vao, vb, key: r.dotKey, at: r.dotAt, out: this.once ? keep(m.total, [() => each(0, TF, 0, 0)]) : null };

        // 線條：每個端點一筆（32 位元組）；一條線段兩筆＝64 位元組，畫成細長方形
        const vbL = buf(r.lines), S2 = LINE_STRIDE * 2;
        const vaoL = VAO(() => { A(0, 3, gl.FLOAT, LINE_STRIDE, 0, 0); for (let k = 0; k < 5; k++) A(1 + k, 2, gl.HALF_FLOAT, LINE_STRIDE, 12 + k * 4, 0); });
        const vao2 = this.once ? null : VAO(() => { for (const [l, o] of [[0, 0], [6, LINE_STRIDE]]) { A(l, 3, gl.FLOAT, S2, o, 1); for (let k = 0; k < 5; k++) A(l + 1 + k, 2, gl.HALF_FLOAT, S2, o + 12 + k * 4, 1); } });
        this.lines = { vao: vaoL, vao2, vb: vbL, key: r.segKey, at: r.segAt, out: this.once ? keep((m.segments + (four ? 3 * (r.segAt[5] - r.segAt[4]) : 0)) * 2, [() => each(0, TF, 0, 0), () => { each(0, TF * 2, 0, 1); each(2, TF * 2, TF, 1); }]) : null };

        // 遮擋（實體模型）
        const vbO = buf(o.pos), ib = gl.createBuffer(), vaoO = VAO(() => { A(0, 3, gl.FLOAT, 0, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, o.idx, gl.STATIC_DRAW); });
        this.occ = { vao: vaoO, vb: vbO, ib, n: o.nt * 3, at: triAt };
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
    // 一張小圖。depth＝要不要深度
    _target(w, h, depth) {
        const gl = this.gl, fb = gl.createFramebuffer(), tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        // 沒有浮點：用 sRGB 的 8 位元（寫進去自動從線性轉、讀出來自動轉回，暗的地方不會一階一階的；Unity 退回 ARGB32 時也是這樣存）
        gl.texStorage2D(gl.TEXTURE_2D, 1, this.half ? gl.RGBA16F : gl.SRGB8_ALPHA8, w, h);
        const fl = gl.LINEAR;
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

    // 主畫面大小變了：重建 1/4、1/8 的小圖（DzGlow 的 A、B＝1/4；C、D＝1/8；只有 A 有深度）
    resize(w, h) {
        const gl = this.gl, keep = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        this._free();
        const w4 = Math.max(1, Math.floor(w / 4)), h4 = Math.max(1, Math.floor(h / 4)), w8 = Math.max(1, Math.floor(w / 8)), h8 = Math.max(1, Math.floor(h / 8));
        const make = () => ({
            A: this._target(w4, h4, true), B: this._target(w4, h4, false),
            C: this._target(w8, h8, false), D: this._target(w8, h8, false), w, h,
        });
        this.rt = make();
        if (this.half && !this.rt.A.ok) { this._free(); this.half = false; this.rt = make(); }   // 浮點小圖畫不進去 → 退回 8 位元
        if (!this.rt.A.ok) console.warn('桌上光點：柔焦用的小圖建立失敗，柔焦不會畫');
        gl.bindFramebuffer(gl.FRAMEBUFFER, keep);
    }

    // 桌上有哪幾片（1 A1、2 A2、4 B1、8 B2）：0.6 秒淡入淡出；snap＝剛對到的那一刻，直接到位
    setPieces(mask, dt, snap, a = 1, pm = null) { this.fadeA = a; this.pm = pm; for (let i = 0; i < 4; i++) { const g = mask >> i & 1; this.pieces[i] = snap ? g : clamp01(this.pieces[i] + (g ? dt : -dt) / 0.6); } }

    // 沒拼在一起的幾片各有各的位置（pm[q]＝第 q 片多出來的 4×4，直排，光點座標；null＝跟主要的一樣）。位置一樣的算一組，各組分開畫：
    //   m＝模型座標 → 世界、k＝這一組的幾片各亮幾成（別組的是 0）。跨交界的線和三角形每組各畫一次，另一頭是別組的就暗掉（跟桌上只有這幾片時一樣）
    _groups(O, fa = 1, dots = 1) {      // fa＝整體淡入淡出、dots＝只有光點和線條再乘的（_DzDotFade：看「原貌」的時候光點淡掉）
        const P = this.pieces, pm = this.pm, r = [], K = P.map(v => v * fa * dots), Z = P.map(v => v * fa), one = m => [{ m, k: K, z: Z, on: [1, 1, 1, 1] }]; if (!pm || !pm.some(m => m)) return one(O);
        for (let q = 0; q < 4; q++) { if (P[q] <= 0) continue; let g = r.find(g => g.a === pm[q] || g.a && pm[q] && g.a.every((v, i) => v === pm[q][i])); if (!g) r.push(g = { a: pm[q], m: pm[q] ? mat4Mul(O, pm[q]) : O, k: [0, 0, 0, 0], z: [0, 0, 0, 0], on: [0, 0, 0, 0] }); g.k[q] = K[q]; g.z[q] = Z[q]; g.on[q] = 1; }
        return r.length > 1 ? r : one(r.length ? r[0].m : O);
    }
    // 光點座標裡的一條視線 → 每一組自己的模型座標（點模型、進街景用）：[{ o, d, k }]
    rays(o, d) { return this._groups(I4T).map(g => { if (g.m === I4T) return { o, d, k: g.k }; const m = g.m, p = [o[0] - m[12], o[1] - m[13], o[2] - m[14]], t = v => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]]; return { o: t(p), d: t(d), k: g.k }; }); }
    // 模型座標的一點（公尺）→ 現在畫在哪（沒拼在一起的那幾片跟著自己的位置）
    at(p) { const m = this.pm && this.pm[pieceOf(p[0], p[2])]; return m ? [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]] : p; }

    // 一格開始時先叫一次（要在開始畫背景之前）：每顆光點、每條線的兩端各算一次，存在顯示卡裡。draw() 拿來畫；忘了叫也沒關係，draw() 會自己補
    sim(cam, objToWorld, time) {
        if (!this.ready) return;
        const gl = this.gl, G = this.G, U = this.U, T = this.T, P = this.P, W = cam.uScreen[0], H = cam.uScreen[1];
        // ---- DzGlow.Pre：一個像素在 1 公尺外有多寬（公尺）
        const m11 = Math.max(Math.abs(cam.uP11), 1e-4), pxAng = 2 / (m11 * Math.max(H, 1)), V = cam.uVP;
        U._DzCrispPxK = 0.6 * pxAng;                     // 實心點至少 1.2 像素寬
        U._DzGlowPxK = 0.75 * 4 * pxAng;                 // 柔焦層的點至少 1.5 個（1/4 貼圖的）像素
        // 深度 z＝uZw.x × w ＋ uZw.y（從相機矩陣的第三、四列算）
        const a = (V[2] * V[3] + V[6] * V[7] + V[10] * V[11]) / (V[3] * V[3] + V[7] * V[7] + V[11] * V[11]);
        const F = TouchPlay.flow;
        if (F.dirty) { F.dirty = false; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.flowTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, F.N, F.N, gl.RGBA, gl.FLOAT, F.data); }
        const ex = { _DzFlowTex: this.flowTex, _DzFlowCam: [cam.uCamPos[0] / U._DzMeter, cam.uCamPos[1] / U._DzMeter, cam.uCamPos[2] / U._DzMeter, 0.008 / U._DzMeter], uVP: V, uCamPos: cam.uCamPos, uCamR: cam.uCamR, uCamU: cam.uCamU, uObjToWorld: objToWorld, uTime: time, _DzLineK: 1, uScreen: [W, H], _DzLineW: LINE_PX * Math.max(Math.min(W, H) / 1080, 0.7) / 2, uZw: [a, V[14] - a * V[15]], _DzPieces: this.fadeA < 1 ? this.pieces.map(k => k * this.fadeA) : this.pieces };
        if (this.model !== 'T21') {                      // 新四塊大一倍，要站遠看：離超過 0.55 m 就少畫一些點（每顆自己的亂數決定，走近又全部回來），不然整片擠成白的
            const c = cam.uCamPos, pm = this.pm; let o = [0.25, 0, 0.1];
            if (pm && pm.some(m => m)) { const q = [0, 0, 0]; let n = 0; for (let i = 0; i < 4; i++) if (this.pieces[i] > 0) { const m = pm[i]; for (let j = 0; j < 3; j++) q[j] += m ? m[j] * 0.25 + m[8 + j] * 0.1 + m[12 + j] : o[j]; n++; } if (n) o = q.map(v => v / n); }      // 分開擺：離桌上那幾片多遠（DzModel50.Step）
            const d = Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]); ex._DzDensity = U._DzDensity * clamp(0.55 / d, 0.35, 1);
        }
        const lineOn = (U._DzLine ?? 0) > 0.001;         // 線條亮度 0 的時候畫了也是加 0，就不畫
        // 要畫的那幾段（從第幾個開始、幾個）：桌上有的每一片各一段；跨交界的線（第五組）只要有一片在就要畫。算好的東西會緊緊排在一起，後面還是一次畫完
        const dens = ex._DzDensity ?? U._DzDensity, gs = this._groups(objToWorld, this.fadeA, U._DzDotFade ?? 1);
        const cut = o => { const r = []; for (const w of gs) for (let g = 0; g < o.at.length - 1; g++) if (o.at.length === 2 || (g < 4 ? w.k[g] > 0 : w.k.some(k => k > 0))) { const n = countUpTo(o.key, dens, o.at[g], o.at[g + 1]); if (n) r.push([o.at[g], n, w]); } return r; }, sum = r => r.reduce((a, q) => a + q[1], 0);
        const rd = cut(this.splat), rs = lineOn ? cut(this.lines) : [], nd = sum(rd), ns = sum(rs);
        this.cur = { cam, ex, nd, ns, rd, rs, m11, gs };
        if (!this.once) return;
        this.ring ^= 1; if (!this.tried) for (let i = 0; i < 9 && gl.getError(); i++);      // 下面第一次會檢查有沒有出錯：別的地方留下來的先清掉
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tiny); gl.viewport(0, 0, 1, 1); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.RASTERIZER_DISCARD);
        for (const [pr, o, r, k] of [[P.sim, this.splat, rd, 1], [P.simL, this.lines, rs, 2]]) {
            if (!r.length) continue;
            G.use(gl, pr, U, T, ex); gl.bindVertexArray(o.vao); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, o.out[this.ring].tf);
            gl.beginTransformFeedback(gl.POINTS); for (const [a, n, w] of r) { this._own(pr, w); gl.drawArrays(gl.POINTS, a * k, n * k); } gl.endTransformFeedback();
        }
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null); gl.disable(gl.RASTERIZER_DISCARD); gl.bindVertexArray(null);
        if (!this.tried && nd) {                         // 第一次：看看這台的顯示卡是不是真的有寫進去（沒有就換回原本的畫法）
            this.tried = true; const q = new Float32Array(6 * 16); gl.bindBuffer(gl.ARRAY_BUFFER, this.splat.out[this.ring].b); gl.getBufferSubData(gl.ARRAY_BUFFER, 0, q); gl.bindBuffer(gl.ARRAY_BUFFER, null);
            let good = 0; for (let i = 0; i < 16; i++) if (Number.isFinite(q[i * 6]) && q[i * 6 + 3] !== 0) good++;
            if (gl.getError() || good < Math.min(nd, 16)) { console.warn('桌上光點改用原本的畫法（這台算不出來）'); this._oldWay(); this._oldVao(); }
        }
    }
    _own(pr, w, k = w.k) { const gl = this.gl; for (const u of pr.uni) if (u.name === 'uObjToWorld') gl.uniformMatrix4fv(u.loc, false, w.m); else if (u.name === '_DzPieces') gl.uniform4fv(u.loc, k); }      // 換成這一組自己的位置
    _oldVao() {      // 換回原本的畫法：同一份資料改成一筆畫四個角
        const gl = this.gl;
        gl.bindVertexArray(this.splat.vao); for (const l of [0, 2, 3, 4, 5]) gl.vertexAttribDivisor(l, 1);
        this.lines.vao2 = gl.createVertexArray(); this._from2(0);
        gl.bindVertexArray(null); this._freeOut();
    }
    _A(l, n, type, stride, off) { const gl = this.gl; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, type, false, stride, off); gl.vertexAttribDivisor(l, 1); }
    _from1(a) { const gl = this.gl, S = SPLAT_STRIDE; gl.bindVertexArray(this.splat.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.splat.vb); this._A(0, 3, gl.FLOAT, S, a * S); for (let k = 0; k < 4; k++) this._A(2 + k, 2, gl.HALF_FLOAT, S, a * S + 12 + k * 4); }                      // 光點從第 a 顆開始
    _from2(a) { const gl = this.gl, S = LINE_STRIDE * 2; gl.bindVertexArray(this.lines.vao2); gl.bindBuffer(gl.ARRAY_BUFFER, this.lines.vb); for (const [l, o] of [[0, a * S], [6, a * S + LINE_STRIDE]]) { this._A(l, 3, gl.FLOAT, S, o); for (let k = 0; k < 5; k++) this._A(l + 1 + k, 2, gl.HALF_FLOAT, S, o + 12 + k * 4); } }      // 線條從第 a 條開始
    _freeOut() { const gl = this.gl; for (const o of [this.splat, this.lines]) { for (const q of o?.out || []) { gl.deleteBuffer(q.b); gl.deleteTransformFeedback(q.tf); q.v.forEach(v => gl.deleteVertexArray(v)); } if (o) o.out = null; } }

    // 遮擋（只寫深度）＋光點＋線條，畫進目前綁定的畫面緩衝（高 h 像素）。soft＝柔焦層。clear：0＝不清、1＝只清深度、2＝顏色和深度都清
    _scene(soft, h, clear) {
        const gl = this.gl, G = this.G, U = this.U, T = this.T, P = this.P, { ex, nd, ns, rd, rs, m11, gs } = this.cur;
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.colorMask(true, true, true, true);
        if (clear) { gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(clear === 2 ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.DEPTH_BUFFER_BIT); }
        // DzDepthOnly：ZWrite On、ColorMask 0、Cull Off
        gl.disable(gl.BLEND); gl.colorMask(false, false, false, false);
        // 遮擋看的是「那片在不在」，不跟著淡掉。只擺幾片：在的那幾組照平常畫，跨交界的那一組一格一格看
        const O = this.occ, part = O.at && this.pieces.some(k => k < 0.5), tri = (a, b) => { if (b > a) gl.drawElements(gl.TRIANGLES, (b - a) * 3, gl.UNSIGNED_INT, a * 12); };
        gl.bindVertexArray(O.vao);
        if (gs.length > 1 || gs[0].m !== ex.uObjToWorld) for (const w of gs) { const e = { ...ex, uObjToWorld: w.m }, k = w.on.map((v, g) => v && this.pieces[g] >= 0.5 ? 1 : 0); G.use(gl, P.depth, U, T, e); for (let g = 0; g < 4; g++) if (k[g]) tri(O.at[g], O.at[g + 1]); if (k.some(v => v)) { G.use(gl, P.depthP, U, T, { ...e, _DzPieces: k }); tri(O.at[4], O.at[5]); } }
        else if (G.use(gl, P.depth, U, T, ex), !part) tri(0, O.n / 3); else { for (let g = 0; g < 4; g++) if (this.pieces[g] >= 0.5) tri(O.at[g], O.at[g + 1]); G.use(gl, P.depthP, U, T, { ...ex, _DzPieces: this.pieces }); tri(O.at[4], O.at[5]); }
        gl.colorMask(true, true, true, true);
        // DzSplat／DzSplatGlow／DzLines：Blend One One、ZWrite Off、ZTest LEqual、Cull Off
        gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        const lineK = soft ? 0.12 : 0.45 / ex._DzLineW;  // 柔焦層的線條亮度打折（1/4 小圖，一條線等於 4 倍粗）；畫面上修平的線比一個像素粗，亮度照粗細減 → 整體跟原本一樣亮
        if (this.once) {
            const D = this.splat.out[this.ring], L = this.lines.out[this.ring];
            if (nd) { G.use(gl, soft ? P.dotG : P.dot, U, T, { ...ex, _DzMinK: soft ? U._DzGlowPxK : U._DzCrispPxK, uPtK: m11 * h / 2 }); gl.bindVertexArray(D.v[0]); gl.drawArrays(gl.POINTS, 0, nd); }
            if (ns) {
                G.use(gl, soft ? P.lineG : P.lineQ, U, T, { ...ex, _DzLineK: lineK }); gl.bindVertexArray(L.v[soft ? 0 : 1]);
                if (soft) gl.drawArrays(gl.LINES, 0, ns * 2); else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ns);
            }
            return;
        }
        G.use(gl, soft ? P.glow : P.splat, U, T, ex);
        for (const [a, n, w] of rd) { this._own(soft ? P.glow : P.splat, w); this._from1(a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); }
        if (ns) {
            G.use(gl, soft ? P.lines : P.line2, U, T, { ...ex, _DzLineK: lineK }); if (soft) gl.bindVertexArray(this.lines.vao);
            for (const [a, n, w] of rs) if (this._own(soft ? P.lines : P.line2, w), soft) gl.drawArrays(gl.LINES, a * 2, n * 2); else { this._from2(a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); }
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

        if (!this.cur || this.cur.cam !== cam) { this.sim(cam, objToWorld, time); gl.bindFramebuffer(gl.FRAMEBUFFER, mainFb); }
        const ex = this.cur.ex;

        // ---- 主畫面：遮擋 → 光點 → 線條（Unity 是場景裡的三個物件）
        gl.viewport(0, 0, W, H);
        this._scene(false, H, opt.keepDepth ? 0 : 1);
        // ---- 0.56 規劃圖（DzZone：Transparent、ZWrite Off、ZTest LEqual、Cull Off、Offset −1 −1、一般的透明混色）
        if ((U._DzDiagram ?? 0) > 0.001 && this.ensureZone()) {
            gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
            gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -1);
            gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            this.G.use(gl, P.zone, U, T, ex); gl.bindVertexArray(this.zoneMesh.vao);
            for (const w of this.cur.gs) { this._own(P.zone, w, w.z); gl.drawElements(gl.TRIANGLES, this.zoneMesh.n, gl.UNSIGNED_INT, 0); }
            gl.disable(gl.POLYGON_OFFSET_FILL);
        }

        // ---- 柔焦（DzGlow）：光點畫到 1/4 小圖 → 高斯模糊 → 再縮一半、模糊更寬 → 兩層加起來疊回畫面
        const amt = U._DzGlow ?? 0;
        if (amt > 0.001 && this.rt.A.ok) {
            const size = Math.max(U._DzGlowSize, 0.1), streak = Math.max(U._DzStreak, 0);
            let rx = size / (1 + 0.5 * streak), ry = size * (1 + streak);
            const res = Math.min(W, H) / 1080;           // 解析度不同時模糊範圍看起來一樣：以短邊 1080 為準
            rx *= res; ry *= res;
            const { A, B, C, D } = this.rt;

            gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.viewport(0, 0, A.w, A.h);
            this._scene(true, A.h, 2);
            gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);

            this._blur(A, B, rx * 0.6, ry * 0.6, 1);         // 第一層（1/4）：窄
            this._blit(A, C, P.down);                        // 第二層（1/8）：寬
            this._blur(C, D, rx, ry, 2);
            gl.bindFramebuffer(gl.FRAMEBUFFER, mainFb); gl.viewport(0, 0, W, H);
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
            this.G.use(gl, P.comp, U, T, { _MainTex: A.tex, _DzGlow2: C.tex });
            gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(null);
    }

    free() {
        const gl = this.gl;
        this._free();
        this._freeOut(); this.cur = null;
        for (const m of [this.splat, this.lines, this.occ]) if (m) { gl.deleteVertexArray(m.vao); if (m.vao2) gl.deleteVertexArray(m.vao2); gl.deleteBuffer(m.vb); if (m.ib) gl.deleteBuffer(m.ib); }
        this.splat = this.lines = this.occ = null; this.ready = false;
    }
}
