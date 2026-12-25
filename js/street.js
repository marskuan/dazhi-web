// street.js —— Unity 版 Assets/Glow/Scripts/DzStreet.cs（靜態類別 DzStreet）的移植
//
//   純計算：不碰 DOM、不碰 WebGL，瀏覽器主執行緒／Web Worker／Node 都能跑。
//   公開的函式、常數名稱和參數順序跟 C# 一樣；C# 的 out 參數改成回傳物件。
//
//   ■ 向量
//     Vector3＝{x, y, z}、Vector2＝{x, y}、Vector4＝{x, y, z, w}（輸入也收 [x, y, z] 陣列，回傳一律是物件）。
//     真實座標（公尺）：x 東、y 上、z 北；原點＝模型西南角、平地高度。
//
//   ■ 輸入
//     二進位資料一律是 ArrayBuffer 或 TypedArray（Uint8Array…）；文字是字串。
//       Load(bld, gnd, pts, phys)      T21_bld.bytes、T21_gnd.bytes、T21_street_pts.bytes（只檢查有沒有給）、T21_mesh.bytes
//       LoadOrtho(T21_ortho.bytes)、LoadTrees(T21_trees.bytes)、SetLmAvg(T21_lmavg.bytes)、LoadPanos(pmx_list.txt 的文字)、LoadGS(T21_gs.bytes，沒有就不用呼叫)
//     順序照 DzSkyMode：LoadOrtho → LoadTrees → Load → LoadGS → LoadPanos → SetLmAvg。
//     （C# 的 Load 在 Unity 編輯器裡會自己去讀 ortho／trees 的檔案；這裡沒有那一段，要自己先呼叫。）
//
//   ■ 實景照片 PanoPix（圖片解碼由呼叫端做）
//       { p,            // LoadPanos 讀出來的那一筆（PanoAt 的回傳值）
//         px, w, h,     // 照片像素：Uint8Array，RGBA（長度 w*h*4）或 RGB（長度 w*h*3）都可以，看長度自動判斷
//         mask, mw, mh, // 遮罩（0 可用、128 車頂、255 天空）：RGBA、RGB 或單色（長度 mw*mh）都可以，只用第一個通道
//         topDown }     // 列的順序。預設 false＝跟 Unity 的 GetPixels32 一樣「第 0 列在最下面」；
//                       // canvas 的 getImageData 是「第 0 列在最上面」，那種資料要給 topDown: true
//
//   ■ 數值
//     這裡每一步四則運算都包 Math.fround（＝每一步都是 32 位元），三角函數／pow 是「用 double 算完再轉 float」（跟 Mathf 一樣）。
//     ★ 跟 Unity 編輯器不是逐位元相同：實測 Unity 編輯器的 Mono 算 float 時，一個運算式的中間值是用 double 算的，
//       只有存進變數／欄位／陣列、傳參數、回傳、明確轉型時才變回 32 位元（而且編譯器會把少數區域變數留在堆疊上不截斷）。
//       所以數值跟 Unity 差在第 7 位有效數字左右；剛好落在門檻上的點會判成另一邊 → 潑濺數差幾十到幾百顆（萬分之幾）。
//       差多少看 test/street.test.mjs 的輸出。
//     System.Random＝.NET 的 Knuth 減法產生器；Array.Sort(keys, items)＝.NET 的 introsort（這兩個跟 Unity 逐筆相同，已測）。
//     Half（float → half）跟 C# 的寫法一樣是直接截掉尾數、不進位（已測，逐筆相同）。
//
//   ■ 可調的參數（C# 裡是 public static 欄位）放在 cfg 物件裡：cfg.SG、cfg.EDGE_K…（改完下一次 BuildData 生效；SMOOTH、ROAD_* 要在 Load 之前改）

const f = Math.fround;
const sqrt = Math.sqrt, abs = Math.abs, floor = Math.floor, ceil = Math.ceil;

import { FarOn, FarPoints, HILLTOP } from './far.js';
// ---------------------------------------------------------------- 常數
export const MM = 2.5;
export const NX = 600, NY = 500;
export const EYE = f(1.6);
const CMM = f(1 / MM);
const HILL = 6;
const PI = f(Math.PI), TAU = f(PI * 2), Deg2Rad = f(TAU / 360), Rad2Deg = f(1 / Deg2Rad);
const KEPS = f(0.00001);
const LC = 6;
const WC = 3, WNZ = 30, WY0 = -6;
const LAMP_EQ = 30;
const FH = f(3.2), PARAPET = f(0.9);
export const PANO_SNAP = 26;
export const LM = 2048;
export const LM_UNDER = { x: f(2030 / LM), y: f(2044 / LM) };
export const LM_LAMP_MAX = 16, LM_WIN_MAX = 4, LM_SKY_MAX = 1.5;
const LM_DUMMY = -2, LM_ROOF = -1;
const LM_NONE = { x: f(2045.5 / LM), y: f(2045.5 / LM) };
const EDGE_WMAX = 3.5, EC = 4;
export const BUDGET = 240000;
const HB = 2048, HR = 800;
const T_DOT = 0, T_SQ = 1, T_GND = 2, T_GS = 3, T_STREAK = 6, T_WIN = 7, T_WGLOW = 8, T_LAMP = 9;
export const Kind = { Street: 0, House: 1, Hill: 2 };
export const KindName = ['Street', 'House', 'Hill'];

// C# 裡可以改的 public static 欄位
export const cfg = {
    GLOW_K: 0.015, GLOW_H: 18, LAMP_P: 6, WIN_K: 0.45, SG: 0.50,
    ORTHO: true, ORTHO_GAIN: 0.62, ORTHO_GAMMA: 0.7,
    ROAD_LAMPS: true, ROAD_GAP: 28,
    SMOOTH: true, SMOOTH_R: 7, SM_NEAR: 3, SM_FAR: 10, SM_MAX: 4,
    EDGE_K: 5, EDGE_W: 0.8,
    SCAN: true, SCAN_WALL: 0.38, SCAN_STRAY: 0.015, SCAN_TREE_K: 1.6,
    SHELL: true, SHELL_NEAR: 8, SHELL_FAR: 80, SHELL_H: 6, SHELL_MAXL: 0.22, SHELL_PALE: 0.16,
};

// ---------------------------------------------------------------- 狀態（C# 的 static 欄位）
export let Loaded = false;
let orgX = 0, orgZ = 0;                 // 這個視窗的原點在整區的哪裡（公尺，遠景用）
export function SetOrigin(x, z) { orgX = x; orgZ = z; }
export let IsWin = false;       // 載入的是新四塊的街景視窗（不是原本大直街那一塊）
export let PlainMM = 0;
export let LoadInfo = '';
export let WinInfo = '';
export let SmoothInfo = '';
export let LmInfo = '';
export let GsInfo = '';
export let HasOrtho = false;       // C#：ORTHO && ortho != null（LoadOrtho 時更新；之後才改 cfg.ORTHO 的話用 hasOrtho()）
export let HasGS = false;
export let LmMean = 0;
export let LmWallScale = 0;
export let lmHidden = 0;
export let nRoadLamps = 0;
export let nEdgeSeg = 0;
export let dbgGf = 0, nPhoto = 0;
export let WinRk = new Float32Array(0);
export let Panos = [];
export let GsSpot = { x: 0, y: 0 }, GsStand = { x: 0, y: 0 }, GsR = 0;
export let SrcW = { x: 7239, y: 10539, z: 15 };     // C# 的 DzSky.SrcW：三種燈各有多少光（Load 之後換成街景裡真的量）

let bv = null, gv = null, bt = null, gt = null;      // Float32Array（每個頂點 3 個）、Int32Array
let hG = null, hT = null, hP = null;
let lp = null, lb = null, lph = null, lk = null;     // lp：Float32Array（每盞 3 個）
let lcStart = null, lcItems = null, LNX = 0, LNY = 0;
let centerLight = 1;
let glow = null;
let lampBase = null;
let WNX = 0, WNY = 0, wl = null, wcol = null;
let triComp = null, vComp = null, cBase = null, cTop = null, nComp = 0;
let ortho = null, OW = 0, OH = 0;
let wg = null, triGrp = null, gDummy = null, gOut = null;
let lmAvg = null, lmAx = 0, lmAy = 0;
let lampOut = [];
let gsP = null, gsC = null, gsCol = null, gsN = 0;
let curPano = null;
let treeH = null;
let egA = null, egD = null, egL2 = null, egStart = null, egItems = null, ENX = 0, ENY = 0;
let nOrtho = 0;
const seenWin = new Set();
let winGlow = null;

export function hasOrtho() { return cfg.ORTHO && ortho !== null; }

// ---------------------------------------------------------------- 數學（跟 UnityEngine.Mathf／Vector3 一樣的算法，32 位元）
const mn = (a, b) => (a < b ? a : b);
const mx = (a, b) => (a > b ? a : b);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => f(a + f(f(b - a) * clamp01(t)));
function smoothStep(from, to, t) {
    t = clamp01(t);
    t = f(f(f(f(-2 * t) * t) * t) + f(f(3 * t) * t));
    return f(f(to * t) + f(from * f(1 - t)));
}
const inverseLerp = (a, b, v) => (a !== b ? clamp01(f(f(v - a) / f(b - a))) : 0);
// Math.Round：剛好 .5 時取偶數
function rnd(x) { const fl = floor(x), d = x - fl; return d < 0.5 ? fl : d > 0.5 ? fl + 1 : (fl % 2 === 0 ? fl : fl + 1); }

const V3 = (x, y, z) => ({ x, y, z });
const UP = Object.freeze(V3(0, 1, 0)), RIGHT = Object.freeze(V3(1, 0, 0));
const vadd = (a, b) => V3(f(a.x + b.x), f(a.y + b.y), f(a.z + b.z));
const vsub = (a, b) => V3(f(a.x - b.x), f(a.y - b.y), f(a.z - b.z));
const vmul = (a, s) => V3(f(a.x * s), f(a.y * s), f(a.z * s));
const vdiv = (a, s) => V3(f(a.x / s), f(a.y / s), f(a.z / s));
const vneg = (a) => V3(-a.x, -a.y, -a.z);
const vdot = (a, b) => f(f(f(a.x * b.x) + f(a.y * b.y)) + f(a.z * b.z));
const vcross = (a, b) => V3(f(f(a.y * b.z) - f(a.z * b.y)), f(f(a.z * b.x) - f(a.x * b.z)), f(f(a.x * b.y) - f(a.y * b.x)));
const vsqr = (a) => f(f(f(a.x * a.x) + f(a.y * a.y)) + f(a.z * a.z));
const vmag = (a) => f(sqrt(vsqr(a)));
function vnorm(a) { const m = vmag(a); return m > KEPS ? vdiv(a, m) : V3(0, 0, 0); }
function vlerp(a, b, t) { t = clamp01(t); return V3(f(a.x + f(f(b.x - a.x) * t)), f(a.y + f(f(b.y - a.y) * t)), f(a.z + f(f(b.z - a.z) * t))); }
const P3 = (arr, i) => V3(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
// 公開函式的輸入：{x,y,z} 或 [x,y,z] → 32 位元的 {x,y,z}
function inV3(v) { return Array.isArray(v) || ArrayBuffer.isView(v) ? V3(f(v[0]), f(v[1]), f(v[2])) : V3(f(v.x), f(v.y), f(v.z)); }

function HI(a, b, c, d) {
    let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2246822519) + Math.imul(d, 3266489917)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h & 0xFFFFFF) / 16777216;
}
function Hash(x, y) { const s = f(f(Math.sin(f(f(x * f(12.9898)) + f(y * f(78.233))))) * f(43758.5453)); return f(s - f(floor(s))); }

// float → half（跟 C# 的 Half 一樣：直接截掉尾數，不進位；太小的變 0）
const _fb = new Float32Array(1), _ub = new Uint32Array(_fb.buffer);
function Half(v) {
    _fb[0] = v; const x = _ub[0];
    const sign = (x >>> 16) & 0x8000, exp = ((x >>> 23) & 0xFF) - 127 + 15, man = x & 0x7FFFFF;
    if (exp <= 0) return sign;
    if (exp >= 31) return sign | 0x7BFF;
    return sign | (exp << 10) | (man >>> 13);
}
// half → float（Mathf.HalfToFloat；查表）
let _h2f = null;
function halfTable() {
    if (_h2f) return _h2f;
    const t = new Float32Array(65536);
    for (let h = 0; h < 65536; h++) {
        const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
        t[h] = e === 0 ? s * m * Math.pow(2, -24) : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * Math.pow(2, e - 15);
    }
    return (_h2f = t);
}

// System.Random(seed)：.NET Framework／Mono 的 Knuth 減法產生器
export class NetRandom {
    constructor(seed) {
        const sa = (this.sa = new Int32Array(56));
        const sub = seed === -2147483648 ? 2147483647 : Math.abs(seed);
        let mj = (161803398 - sub) | 0, mk = 1;
        sa[55] = mj;
        for (let i = 1; i < 55; i++) {
            const ii = (21 * i) % 55;
            sa[ii] = mk; mk = (mj - mk) | 0; if (mk < 0) mk = (mk + 2147483647) | 0; mj = sa[ii];
        }
        for (let k = 1; k < 5; k++)
            for (let i = 1; i < 56; i++) {
                let v = (sa[i] - sa[1 + (i + 30) % 55]) | 0; if (v < 0) v = (v + 2147483647) | 0; sa[i] = v;
            }
        this.inext = 0; this.inextp = 21;
    }
    NextDouble() {
        const sa = this.sa;
        let a = this.inext, b = this.inextp;
        if (++a >= 56) a = 1;
        if (++b >= 56) b = 1;
        let r = (sa[a] - sa[b]) | 0;
        if (r === 2147483647) r--;
        if (r < 0) r = (r + 2147483647) | 0;
        sa[a] = r; this.inext = a; this.inextp = b;
        return r * (1.0 / 2147483647);
    }
}

// Array.Sort(keys, items)：.NET 的 introsort（不穩定；鍵一樣的項目最後的順序要跟 C# 一樣，所以照抄）
export function sortKeysItems(keys, items, n = keys.length) {
    if (n < 2) return;
    let lg = 0; for (let m = n; m >= 1; m = (m / 2) | 0) lg++;
    introSort(keys, items, 0, n - 1, 2 * lg);
}
function swapKV(k, v, i, j) { if (i !== j) { const t = k[i]; k[i] = k[j]; k[j] = t; const u = v[i]; v[i] = v[j]; v[j] = u; } }
function swapIfGreater(k, v, a, b) { if (a !== b && k[a] > k[b]) { const t = k[a]; k[a] = k[b]; k[b] = t; const u = v[a]; v[a] = v[b]; v[b] = u; } }
function introSort(k, v, lo, hi, depth) {
    while (hi > lo) {
        const size = hi - lo + 1;
        if (size <= 16) {
            if (size === 1) return;
            if (size === 2) { swapIfGreater(k, v, lo, hi); return; }
            if (size === 3) { swapIfGreater(k, v, lo, hi - 1); swapIfGreater(k, v, lo, hi); swapIfGreater(k, v, hi - 1, hi); return; }
            for (let i = lo; i < hi; i++) {
                let j = i; const t = k[i + 1], tv = v[i + 1];
                while (j >= lo && t < k[j]) { k[j + 1] = k[j]; v[j + 1] = v[j]; j--; }
                k[j + 1] = t; v[j + 1] = tv;
            }
            return;
        }
        if (depth === 0) { heapSort(k, v, lo, hi); return; }
        depth--;
        const mid = lo + ((hi - lo) >> 1);
        swapIfGreater(k, v, lo, mid); swapIfGreater(k, v, lo, hi); swapIfGreater(k, v, mid, hi);
        const pivot = k[mid];
        swapKV(k, v, mid, hi - 1);
        let left = lo, right = hi - 1;
        while (left < right) {
            while (pivot > k[++left]);
            while (pivot < k[--right]);
            if (left >= right) break;
            swapKV(k, v, left, right);
        }
        swapKV(k, v, left, hi - 1);
        introSort(k, v, left + 1, hi, depth);
        hi = left - 1;
    }
}
function heapSort(k, v, lo, hi) {
    const n = hi - lo + 1;
    for (let i = n >> 1; i >= 1; i--) downHeap(k, v, i, n, lo);
    for (let i = n; i > 1; i--) { swapKV(k, v, lo, lo + i - 1); downHeap(k, v, 1, i - 1, lo); }
}
function downHeap(k, v, i, n, lo) {
    const d = k[lo + i - 1], dv = v[lo + i - 1];
    while (i <= (n >> 1)) {
        let child = 2 * i;
        if (child < n && k[lo + child - 1] < k[lo + child]) child++;
        if (k[lo + child - 1] < d) break;
        k[lo + i - 1] = k[lo + child - 1]; v[lo + i - 1] = v[lo + child - 1];
        i = child;
    }
    k[lo + i - 1] = d; v[lo + i - 1] = dv;
}

// 數字 → 字串（只給 info 用；C# 的 float.ToString() 是最多 7 位有效數字）
const fstr = (v) => String(parseFloat(Number(v).toPrecision(7)));
function U8(b) { return b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b); }
function DV(b) { const u = U8(b); return new DataView(u.buffer, u.byteOffset, u.byteLength); }
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---------------------------------------------------------------- 空拍影像
// T21_ortho.bytes：開頭兩個 int＝寬、高，後面是 RGB，第 0 列＝z=0
export function LoadOrtho(b) {
    ortho = null; HasOrtho = false;
    if (b == null) return;
    const u = U8(b); if (u.length < 8) return;
    const d = DV(u), w = d.getInt32(0, true), h = d.getInt32(4, true);
    if (w < 2 || h < 2 || u.length < 8 + w * h * 3) return;
    OW = w; OH = h; ortho = u; HasOrtho = hasOrtho();
}
let _ox = 0, _oy = 0, _oz = 0;     // OrthoCol 的結果
function OrthoCol(x, z) {
    const fx = clamp(f(f(f(x / NX) * OW) - 0.5), 0, f(OW - f(1.001))), fy = clamp(f(f(f(z / NY) * OH) - 0.5), 0, f(OH - f(1.001)));
    const x0 = fx | 0, y0 = fy | 0, tx = f(fx - x0), ty = f(fy - y0);
    const i = 8 + (y0 * OW + x0) * 3, j = i + OW * 3;
    const w00 = f(f(1 - tx) * f(1 - ty)), w10 = f(tx * f(1 - ty)), w01 = f(f(1 - tx) * ty), w11 = f(tx * ty);
    const o = ortho, L = LINF;
    let cx = f(f(f(f(L[o[i]] * w00) + f(L[o[i + 3]] * w10)) + f(L[o[j]] * w01)) + f(L[o[j + 3]] * w11));
    let cy = f(f(f(f(L[o[i + 1]] * w00) + f(L[o[i + 4]] * w10)) + f(L[o[j + 1]] * w01)) + f(L[o[j + 4]] * w11));
    let cz = f(f(f(f(L[o[i + 2]] * w00) + f(L[o[i + 5]] * w10)) + f(L[o[j + 2]] * w01)) + f(L[o[j + 5]] * w11));
    const l = mx(f(f(f(cx * f(0.2126)) + f(cy * f(0.7152))) + f(cz * f(0.0722))), f(1e-4));
    const sat = lerp(f(0.35), 1, smoothStep(f(0.03), f(0.15), l));        // 註：Unity 的 SmoothStep(from, to, t) 是「在 from、to 之間內插」，照抄
    cx = f(l + f(f(cx - l) * sat)); cy = f(l + f(f(cy - l) * sat)); cz = f(l + f(f(cz - l) * sat));
    const k = f(f(f(Math.pow(l, f(cfg.ORTHO_GAMMA))) / l) * f(cfg.ORTHO_GAIN));
    _ox = f(cx * k); _oy = f(cy * k); _oz = f(cz * k);
}

// ---------------------------------------------------------------- 載入
export function Load(bld, gnd, pts, phys = null) {
    if (Loaded || bld == null || gnd == null || pts == null) return;
    const t0 = now();
    const B = ReadMesh(bld), G = ReadMesh(gnd);
    const bm = B.v, gm = G.v; bt = B.t; gt = G.t;
    const bFlip = SignedVolume(bm, bt) < 0, gFlip = SignedVolume(gm, gt) < 0;   // 法線要朝外
    if (bFlip) FlipWinding(bt);
    if (gFlip) FlipWinding(gt);

    const N = NX * NY;
    const g = new Float32Array(N), tp = new Float32Array(N);
    g.fill(-1e9); tp.fill(-1e9);
    const M8 = f(-1e8);
    Raster(gm, gt, g); Raster(bm, bt, tp);
    const vals = [];
    for (let i = 0; i < N; i++) if (g[i] > M8) vals.push(g[i]);
    const sv = Float32Array.from(vals).sort();
    PlainMM = sv.length > 0 ? sv[sv.length >> 1] : 8;
    // 新四塊的街景視窗：檔尾 "PLAN"＋平地高度（山坡多的視窗，中位數不是平地）；山路補燈的座標只屬於原本大直街那一塊
    const gu = U8(gnd), ge = 8 + gm.length * 4 + gt.length * 4;
    IsWin = gu.length >= ge + 8 && gu[ge] === 80 && gu[ge + 1] === 76 && gu[ge + 2] === 65 && gu[ge + 3] === 78;
    if (IsWin) PlainMM = DV(gnd).getFloat32(ge + 4, true);
    const gz0 = new Float32Array(gm.length / 3); for (let i = 0; i < gz0.length; i++) gz0[i] = gm[i * 3 + 2];
    if (cfg.SMOOTH) { SmoothGround(gm, g, tp); g.fill(-1e9); Raster(gm, gt, g); }
    hG = new Float32Array(N); hT = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        const gz = g[i] > M8 ? g[i] : PlainMM;
        hG[i] = f(f(gz - PlainMM) * MM);
        hT[i] = mx(hG[i], tp[i] > M8 ? f(f(tp[i] - PlainMM) * MM) : hG[i]);
    }
    hP = hT;
    if (phys != null) {   // 追蹤器的網格（"DZMS"＋頂點數、三角形數、稜線數；公尺，z＝−北）→ 模型 mm（x 東、y 北、z 上）
        const d = DV(phys), nv = d.getInt32(4, true), nt = d.getInt32(8, true);
        const pm = new Float32Array(nv * 3), pt = new Int32Array(nt * 3);
        for (let i = 0; i < nv; i++) {
            pm[i * 3] = f(d.getFloat32(16 + i * 12, true) * 1000);
            pm[i * 3 + 1] = f(-d.getFloat32(24 + i * 12, true) * 1000);
            pm[i * 3 + 2] = f(d.getFloat32(20 + i * 12, true) * 1000);
        }
        for (let i = 0; i < nt * 3; i++) pt[i] = d.getInt32(16 + nv * 12 + i * 4, true);
        const pz = new Float32Array(N); pz.fill(-1e9);
        Raster(pm, pt, pz);
        hP = new Float32Array(N); for (let i = 0; i < N; i++) hP[i] = pz[i] > M8 ? f(f(pz[i] - PlainMM) * MM) : 0;
    }
    // Real(mm)＝(x·MM, (z − PlainMM)·MM, y·MM)
    bv = new Float32Array(bm.length); for (let i = 0; i < bm.length; i += 3) { bv[i] = f(bm[i] * MM); bv[i + 1] = f(f(bm[i + 2] - PlainMM) * MM); bv[i + 2] = f(bm[i + 1] * MM); }
    gv = new Float32Array(gm.length); for (let i = 0; i < gm.length; i += 3) { gv[i] = f(gm[i] * MM); gv[i + 1] = f(f(gm[i + 2] - PlainMM) * MM); gv[i + 2] = f(gm[i + 1] * MM); }
    step = Steps(gm, gz0, gt);

    Components();
    LmInit();

    // 光源：只有街燈和窗戶
    const dh = DistHouse();
    const lampP = []; lampBase = []; lampOut = []; nRoadLamps = 0;
    StreetLamps(dh, lampP, lampBase);
    const n = lampP.length;
    lp = new Float32Array(n * 3); lb = new Float32Array(n); lph = new Float32Array(n); lk = new Uint8Array(n);
    for (let i = 0; i < n; i++) { lp[i * 3] = lampP[i].x; lp[i * 3 + 1] = lampP[i].y; lp[i * 3 + 2] = lampP[i].z; lb[i] = 2.5; lk[i] = 1; lph[i] = HI(i, 11, 0, 0); }
    lampBase = Float32Array.from(lampBase);
    WindowLight();
    LNX = ceil(f(NX / LC)) + 1; LNY = ceil(f(NY / LC)) + 1;
    const cnt = new Int32Array(LNX * LNY + 1);
    for (let i = 0; i < n; i++) cnt[LCell(lp[i * 3], lp[i * 3 + 2]) + 1]++;
    for (let i = 1; i < cnt.length; i++) cnt[i] += cnt[i - 1];
    lcStart = cnt.slice(); lcItems = new Int32Array(n);
    const fill = cnt.slice();
    for (let i = 0; i < n; i++) lcItems[fill[LCell(lp[i * 3], lp[i * 3 + 2])]++] = i;
    centerLight = mx(LightSum(f(NX * 0.5), f(NY * 0.5)), f(1e-3));
    // 街上的燈往上散的光：每格（6 m）記附近三種燈各有多少
    glow = new Float32Array(LNX * LNY * 3);
    for (let i = 0; i < n; i++) {
        const cx = clamp(f(lp[i * 3] / LC) | 0, 0, LNX - 1), cy = clamp(f(lp[i * 3 + 2] / LC) | 0, 0, LNY - 1);
        for (let dj = -3; dj <= 3; dj++)
            for (let di = -3; di <= 3; di++) {
                const x = cx + di, y = cy + dj; if (x < 0 || y < 0 || x >= LNX || y >= LNY) continue;
                const w = f(lb[i] / f(f(1 + di * di) + dj * dj));
                glow[(y * LNX + x) * 3 + (lk[i] === 0 ? 0 : lk[i] === 1 ? 1 : 2)] += w;
            }
    }

    let houses = 0; for (let i = 0; i < N; i++) if (f(hT[i] - hG[i]) > 2) houses++;
    const cap = (b) => (b ? 'True' : 'False');
    LoadInfo = (cfg.SMOOTH ? SmoothInfo + '；' : '') + '平地 ' + PlainMM.toFixed(2) + ' mm、房子 ' + bt.length / 3 + ' 面、地面 ' + gt.length / 3 + ' 面、街燈 ' + n + ' 盞（其中山路 ' + nRoadLamps + ' 盞）、' + WinInfo + '、房子 ' + nComp + ' 棟'
        + '、房子格 ' + houses + '、翻面 ' + cap(bFlip) + '/' + cap(gFlip) + '、' + Math.round(now() - t0) + ' ms';
    Loaded = true;
}

// 窗戶的光：把每面牆用 1.25 m 的格子掃一遍，問立面「這裡是不是會亮的窗」，是的話把光放進窗外 1.5 m 那一格（照燈的種類分開記），然後每個方向模糊兩次
function WindowLight() {
    WNX = ceil(f(NX / WC)) + 1; WNY = ceil(f(NY / WC)) + 1;
    wl = new Float32Array(WNX * WNY * WNZ * 3);
    const S = 1.25; let nWin = 0;
    for (let i = 0; i < bt.length; i += 3) {
        const a = P3(bv, bt[i]), b = P3(bv, bt[i + 1]), c = P3(bv, bt[i + 2]);
        const cr = vcross(vsub(b, a), vsub(c, a)), ar2 = vmag(cr);
        if (ar2 < 0.5) continue;
        const n = vdiv(vneg(cr), ar2);
        if (abs(n.y) > f(0.35)) continue;
        const comp = triComp[i / 3];
        const tx = vnorm(vcross(n, UP)), ty = vcross(n, tx), w0 = vdot(a, n);
        const ua = vdot(a, tx), va = vdot(a, ty), ub = vdot(b, tx), vb = vdot(b, ty), uc = vdot(c, tx), vc = vdot(c, ty);
        const den = f(f(f(vb - vc) * f(ua - uc)) + f(f(uc - ub) * f(va - vc)));
        if (abs(den) < f(1e-9)) continue;
        const inv = f(1 / den);
        const j0 = floor(f(mn(va, mn(vb, vc)) / S)), j1 = floor(f(mx(va, mx(vb, vc)) / S));
        const i0 = floor(f(mn(ua, mn(ub, uc)) / S)), i1 = floor(f(mx(ua, mx(ub, uc)) / S));
        if ((j1 - j0 + 1) * (i1 - i0 + 1) > 200000) continue;
        for (let j = j0; j <= j1; j++)
            for (let k = i0; k <= i1; k++) {
                const u = f(f(k + 0.5) * S), w = f(f(j + 0.5) * S);
                const l1 = f(f(f(f(vb - vc) * f(u - uc)) + f(f(uc - ub) * f(w - vc))) * inv), l2 = f(f(f(f(vc - va) * f(u - uc)) + f(f(ua - uc) * f(w - vc))) * inv);
                if (l1 < 0 || l2 < 0 || f(l1 + l2) > 1) continue;
                const p = vadd(vadd(vmul(tx, u), vmul(ty, w)), vmul(n, w0));
                if (!Inside(p.x, p.z) || p.y < f(Ground(p.x, p.z) + f(0.1))) continue;
                const fa = Facade(p, n, comp);
                if (fa.zone !== 4) continue;
                const q = vadd(p, vmul(n, 1.5));
                const cx = f(q.x / WC) | 0, cy = f(q.z / WC) | 0, cz = f(f(q.y - WY0) / WC) | 0;
                if (cx < 0 || cy < 0 || cz < 0 || cx >= WNX || cy >= WNY || cz >= WNZ) continue;
                const e = f(f(f(fa.em * f(S * S)) * f(0.8)) * fa.lw), o = (cz * WNY + cy) * WNX + cx;
                wl[o * 3 + (fa.kind === 0 ? 0 : fa.kind === 1 ? 1 : 2)] += e;
                nWin++;
            }
    }
    // 每一直行共有多少窗戶的光 → 算「這附近燈多不多」時用；三種燈各佔多少 → 天空的顏色用
    const NL = WNX * WNY * WNZ, NC = WNX * WNY;
    wcol = new Float32Array(NC); let sx = 0, sy = 0, sz = 0;
    for (let o = 0; o < NL; o++) {
        wcol[o % NC] += f(f(wl[o * 3] + wl[o * 3 + 1]) + wl[o * 3 + 2]);
        sx = f(sx + wl[o * 3]); sy = f(sy + wl[o * 3 + 1]); sz = f(sz + wl[o * 3 + 2]);
    }
    sy = f(sy + f(lp.length / 3 * LAMP_EQ));
    SrcW = { x: sx, y: sy, z: sz };
    let tmp = new Float32Array(wl.length);
    const step = [1, WNX, WNX * WNY], len = [WNX, WNY, WNZ];
    for (let rep = 0; rep < 2; rep++)
        for (let ax = 0; ax < 3; ax++) {
            const st = step[ax] * 3, ln = len[ax];
            for (let z = 0; z < WNZ; z++)
                for (let y = 0; y < WNY; y++)
                    for (let x = 0; x < WNX; x++) {
                        const o = ((z * WNY + y) * WNX + x) * 3, pos = ax === 0 ? x : ax === 1 ? y : z;
                        for (let c = 0; c < 3; c++) {
                            let m = f(wl[o + c] * 0.5);
                            if (pos > 0) m = f(m + f(wl[o + c - st] * 0.25));
                            if (pos < ln - 1) m = f(m + f(wl[o + c + st] * 0.25));
                            tmp[o + c] = m;
                        }
                    }
            const sw = wl; wl = tmp; tmp = sw;
        }
    WinInfo = '窗戶（每扇都能亮）' + f(f(nWin * S) * S).toFixed(0) + ' 平方公尺';
}
// 某個位置收到多少窗戶的光（三種燈分開）：取表面外 1.2 m 那一點，八格之間內插
function WinAt(p, n) {
    const q = vadd(p, vmul(n, f(1.2)));
    let fx = f(f(q.x / WC) - 0.5), fy = f(f(q.z / WC) - 0.5), fz = f(f(f(q.y - WY0) / WC) - 0.5);
    const x0 = floor(fx), y0 = floor(fy), z0 = floor(fz);
    fx = f(fx - x0); fy = f(fy - y0); fz = f(fz - z0);
    let sx = 0, sy = 0, sz = 0;
    for (let k = 0; k < 8; k++) {
        const x = x0 + (k & 1), y = y0 + ((k >> 1) & 1), z = z0 + (k >> 2);
        if (x < 0 || y < 0 || z < 0 || x >= WNX || y >= WNY || z >= WNZ) continue;
        const w = f(f(((k & 1) !== 0 ? fx : f(1 - fx)) * (((k >> 1) & 1) !== 0 ? fy : f(1 - fy))) * ((k >> 2) !== 0 ? fz : f(1 - fz)));
        const o = ((z * WNY + y) * WNX + x) * 3;
        sx = f(sx + f(wl[o] * w)); sy = f(sy + f(wl[o + 1] * w)); sz = f(sz + f(wl[o + 2] * w));
    }
    const K = f(cfg.WIN_K);
    return V3(f(sx * K), f(sy * K), f(sz * K));
}

// 街燈：先排路邊（離房子 2.5–3.5 m、而且旁邊夠寬），再補窄巷（離房子 1.2–2.5 m）；用固定的亂數順序挑，太近的不要；最後補山路
const HILL_ROAD = [469.5, 496.8, 476.1, 485.6, 478.0, 471.9, 485.5, 456.1, 488.5, 444.3, 500.1, 433.4, 508.8, 425.9, 506.7, 406.8,
    507.7, 394.8, 507.5, 379.8, 507.4, 366.7, 506.2, 352.8, 503.7, 338.5, 501.1, 328.0, 493.5, 320.2, 489.4, 304.9].map(f);
// 新視窗的山路路燈（glow_50/roads/hill_lamps.py：照片裡看得到的燈照真的位置，其他沿劍南路、自強隧道引道每 28 公尺一盞）：整區座標 x、z，朝馬路的方向 x、z。DzStreet.cs 同一份
const HILL_LAMPS = [1043.7, 514.1, -0.03, -1.00, 1111.2, 524.2, 0.70, -0.72, 1141.9, 555.6, 0.70, -0.72, 1158.6, 569.8, 0.60, -0.80, 1184.2, 585.9, 0.60, -0.80, 900.2, 737.5, -0.24, -0.97, 955.1, 411.0, 0.96, -0.27, 964.0, 438.0, 0.94, -0.35, 973.9, 464.2, 0.94, -0.35, 985.9, 492.7, 0.71, -0.70, 1012.6, 507.5, 0.43, -0.90, 1070.7, 511.2, -0.25, -0.97, 1094.2, 510.9, 0.36, -0.93, 1204.1, 596.0, 0.24, -0.97, 1235.1, 590.8, -0.63, -0.78, 1224.8, 660.3, 0.04, -1.00, 1196.8, 658.1, 0.04, -1.00, 1169.0, 658.0, 0.00, -1.00, 1139.5, 656.2, 0.33, -0.94, 1113.0, 647.0, 0.33, -0.94, 1087.7, 644.9, -0.06, -1.00, 1060.0, 647.3, -0.09, -1.00, 1033.7, 652.0, -0.30, -0.95, 1015.9, 669.9, -0.72, -0.69, 996.1, 689.8, -0.72, -0.69, 973.0, 708.8, -0.40, -0.92, 947.9, 720.1, -0.48, -0.88, 921.2, 732.1, -0.23, -0.97, 870.8, 750.8, -0.52, -0.86, 851.1, 779.4, -0.89, -0.46, 834.7, 803.7, -0.74, -0.67, 815.1, 823.8, -0.74, -0.67, 794.8, 843.8, -0.66, -0.76, 763.4, 840.3, 0.63, -0.78, 746.5, 833.0, -0.34, -0.94, 723.1, 842.7, -0.70, -0.71, 707.9, 862.1, -0.95, -0.30, 879.4, 868.2, -0.12, 0.99, 568.3, 496.9, -0.56, -0.83, 530.1, 494.5, 0.72, 0.69, 534.1, 531.0, -0.90, -0.44, 504.0, 549.6, 0.97, 0.24, 445.1, 544.5, 1.00, 0.08, 471.9, 520.6, -0.97, -0.24, 460.2, 486.6, 0.90, 0.43, 492.7, 471.2, -0.90, -0.44, 484.2, 435.9, 0.90, 0.44, 816.6, 444.8, -0.31, -0.95, 789.8, 453.0, -0.31, -0.95, 762.5, 461.1, -0.27, -0.96, 733.3, 468.2, -0.10, -1.00, 705.0, 470.1, -0.07, -1.00, 675.3, 448.1, 0.07, 1.00, 649.2, 476.1, -0.07, -1.00, 589.9, 454.9, 0.19, 0.98, 599.1, 398.1, 0.91, -0.40, 604.9, 419.6, 1.00, 0.05, 621.0, 453.2, -0.87, -0.50, 568.6, 464.8, 0.33, 0.94, 536.8, 459.2, -0.48, 0.88, 522.0, 444.7, -0.88, 0.47].map(f);
function StreetLamps(dh, outP, outBase) {
    const GAP = 22, gx = ceil(f(NX / GAP)) + 1, gy = ceil(f(NY / GAP)) + 1;
    const cell = new Array(gx * gy).fill(null);
    const Near = (x, z, r) => {
        const cx = f(x / GAP) | 0, cy = f(z / GAP) | 0, rr = f(r * r);
        for (let dj = -2; dj <= 2; dj++)
            for (let di = -2; di <= 2; di++) {
                const a = cx + di, b = cy + dj; if (a < 0 || b < 0 || a >= gx || b >= gy) continue;
                const l = cell[b * gx + a]; if (l === null) continue;
                for (let q = 0; q < l.length; q += 2) { const ex = f(l[q] - x), ez = f(l[q + 1] - z); if (f(f(ex * ex) + f(ez * ez)) < rr) return true; }
            }
        return false;
    };
    for (let pass = 0; pass < 2; pass++) {
        const cand = [], key = [];
        for (let j = 4; j < NY - 4; j++)
            for (let i = 4; i < NX - 4; i++) {
                const q = j * NX + i, d = dh[q];
                if (hG[q] > HILL + 4) continue;
                if (pass === 0) {
                    if (d < 2.5 || d >= 3.5) continue;
                    if (dh[q + 3] < f(4.2) && dh[q - 3] < f(4.2) && dh[q + 3 * NX] < f(4.2) && dh[q - 3 * NX] < f(4.2)) continue;   // 旁邊不夠寬：留給窄巷那一輪
                } else if (d < f(1.2) || d >= 2.5) continue;
                cand.push(q); key.push(HI(i, j, pass, 7));
            }
        const ca = Int32Array.from(cand), ka = Float32Array.from(key); sortKeysItems(ka, ca);
        const gap = pass === 0 ? GAP : 26, h = pass === 0 ? 8 : 5;
        for (let ci = 0; ci < ca.length; ci++) {
            const q = ca[ci], x = (q % NX) + 0.5, z = ((q / NX) | 0) + 0.5;
            if (Near(x, z, gap)) continue;
            const c = (f(z / GAP) | 0) * gx + (f(x / GAP) | 0);
            (cell[c] || (cell[c] = [])).push(x, z);
            outP.push(V3(x, f(hG[q] + h), z)); outBase.push(hG[q]);
            // 這盞燈朝哪邊照：離房子越來越遠的方向＝馬路那一側
            const go = V3(f(dh[q + 2] - dh[q - 2]), 0, f(dh[q + 2 * NX] - dh[q - 2 * NX]));
            lampOut.push(vsqr(go) > f(1e-6) ? vnorm(go) : V3(0, 0, 0));
        }
    }
    // 山路的街燈：沿著這條路每隔 ROAD_GAP m 在路邊（離路中心 5 m，左右交錯）立一盞 8 m 的燈；18 m 內已經有燈就不立
    if (cfg.ROAD_LAMPS && !IsWin) {
        const RG = f(cfg.ROAD_GAP);
        let acc = f(RG * 0.5), nth = 0;
        for (let i = 0; i + 3 < HILL_ROAD.length; i += 2) {
            const a0x = HILL_ROAD[i], a0y = HILL_ROAD[i + 1], b0x = HILL_ROAD[i + 2], b0y = HILL_ROAD[i + 3];
            const ddx = f(b0x - a0x), ddy = f(b0y - a0y);
            const len = f(sqrt(f(f(ddx * ddx) + f(ddy * ddy)))); if (len < f(0.1)) continue;
            const tx = f(ddx / len), ty = f(ddy / len), sdx = ty, sdy = -tx;
            while (acc <= len) {
                const cx = f(a0x + f(tx * acc)), cy = f(a0y + f(ty * acc)); acc = f(acc + RG);
                for (let tr = 0; tr < 2; tr++) {
                    const sg = ((nth + tr) & 1) === 0 ? 1 : -1, x = f(cx + f(f(sdx * 5) * sg)), z = f(cy + f(f(sdy * 5) * sg));
                    if (x < 4 || z < 4 || x >= NX - 4 || z >= NY - 4) continue;
                    const q = (z | 0) * NX + (x | 0);
                    if (dh[q] < 2 || Near(x, z, 18)) continue;
                    const cc = (f(z / GAP) | 0) * gx + (f(x / GAP) | 0);
                    (cell[cc] || (cell[cc] = [])).push(x, z);
                    outP.push(V3(x, f(hG[q] + 8), z)); outBase.push(hG[q]);
                    lampOut.push(V3(f(-sdx * sg), 0, f(-sdy * sg)));
                    nRoadLamps++; break;
                }
                nth++;
            }
            acc = f(acc - len);
        }
    }
    if (cfg.ROAD_LAMPS && IsWin)
        for (let i = 0; i + 3 < HILL_LAMPS.length; i += 4) {
            const x = f(HILL_LAMPS[i] - orgX), z = f(HILL_LAMPS[i + 1] - orgZ); if (x < 4 || z < 4 || x >= NX - 4 || z >= NY - 4) continue;
            const q = (z | 0) * NX + (x | 0); if (dh[q] < 1 || Near(x, z, 18)) continue;
            const cc = (f(z / GAP) | 0) * gx + (f(x / GAP) | 0); (cell[cc] || (cell[cc] = [])).push(x, z);
            outP.push(V3(x, f(hG[q] + 8), z)); outBase.push(hG[q]); lampOut.push(V3(HILL_LAMPS[i + 2], 0, HILL_LAMPS[i + 3])); nRoadLamps++;
        }
}

// 每格離最近的房子幾公尺（兩趟掃描的近似距離）
function DistHouse() {
    const d = new Float32Array(NX * NY), D = f(1.414);
    for (let i = 0; i < d.length; i++) d[i] = f(hT[i] - hG[i]) > 2 ? 0 : 1e6;
    for (let j = 0; j < NY; j++)
        for (let i = 0; i < NX; i++) {
            const q = j * NX + i; let v = d[q];
            if (i > 0) v = mn(v, f(d[q - 1] + 1));
            if (j > 0) { v = mn(v, f(d[q - NX] + 1)); if (i > 0) v = mn(v, f(d[q - NX - 1] + D)); if (i < NX - 1) v = mn(v, f(d[q - NX + 1] + D)); }
            d[q] = v;
        }
    for (let j = NY - 1; j >= 0; j--)
        for (let i = NX - 1; i >= 0; i--) {
            const q = j * NX + i; let v = d[q];
            if (i < NX - 1) v = mn(v, f(d[q + 1] + 1));
            if (j < NY - 1) { v = mn(v, f(d[q + NX] + 1)); if (i < NX - 1) v = mn(v, f(d[q + NX + 1] + D)); if (i > 0) v = mn(v, f(d[q + NX - 1] + D)); }
            d[q] = v;
        }
    return d;
}

// 房子分棟：網格裡頂點相連的算同一棟；每棟記地面高（腳印裡最低的地面）和最高點
function Components() {
    const nv = bv.length / 3, par = new Int32Array(nv);
    for (let i = 0; i < nv; i++) par[i] = i;
    const Find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let i = 0; i < bt.length; i += 3) { const a = Find(bt[i]), b = Find(bt[i + 1]), c = Find(bt[i + 2]); par[b] = a; par[c] = a; }
    const id = new Int32Array(nv).fill(-1);
    nComp = 0; vComp = new Int32Array(nv);
    for (let i = 0; i < nv; i++) { const r = Find(i); if (id[r] < 0) id[r] = nComp++; vComp[i] = id[r]; }
    triComp = new Int32Array(bt.length / 3);
    for (let i = 0; i < bt.length; i += 3) triComp[i / 3] = vComp[bt[i]];
    cBase = new Float32Array(nComp).fill(1e9); cTop = new Float32Array(nComp).fill(-1e9);
    for (let i = 0; i < nv; i++) {
        const c = vComp[i], px = bv[i * 3], py = bv[i * 3 + 1], pz = bv[i * 3 + 2];
        if (py > cTop[c]) cTop[c] = py;
        if (Inside(px, pz)) { const g = Ground(px, pz); if (g < cBase[c]) cBase[c] = g; }
    }
    for (let i = 0; i < nComp; i++) if (cBase[i] > f(1e8)) cBase[i] = 0;
}

// ---- 立面：牆上的一個點落在哪裡（牆、樓板線、窗框、暗的玻璃、亮著的窗）----
//   zone：0 牆 1 樓板線 2 窗框 3 暗的玻璃 4 亮窗。key（C# 是 long）拆成 keyLo（無號 32 位元）、keyHi（有號 32 位元）
const FA0 = Object.freeze({ zone: 0, kind: 0, em: 0, rk: 0, lw: 0, tint: Object.freeze(V3(0, 0, 0)), keyLo: 0, keyHi: 0, wc: Object.freeze(V3(0, 0, 0)), wt: Object.freeze(V3(0, 0, 0)), wn: Object.freeze(V3(0, 0, 0)), hw: 0, hh: 0, gf: false });
const FA1 = Object.freeze({ ...FA0, zone: 1 }), FA2 = Object.freeze({ ...FA0, zone: 2 });
const TINT_CURTAIN = Object.freeze(V3(1, f(0.80), f(0.55))), TINT_A = Object.freeze(V3(1, f(0.95), f(0.86))), TINT_B = Object.freeze(V3(1, 1, 1)), TINT_C = Object.freeze(V3(f(0.86), 1, f(0.94)));
function Facade(p, n, comp) {
    const bse = cBase[comp], H = f(cTop[comp] - bse), v = f(p.y - bse);
    if (H < 5 || v < 0) return FA0;
    const gf = H >= 9 ? 4.0 : FH;
    const tower = H > 45, shop = !IsWin && !tower && H >= 9 && HI(comp, 5, 0, 0) < 0.5;     // 新視窗不亮店面：原本那一塊的一樓埋在地下、店面燈從來沒出現過，兩邊要一樣亮
    let fl, fy;
    if (v < gf) { fl = 0; fy = f(v / gf); }
    else {
        const k = f(f(v - gf) / FH) | 0;
        if (f(gf + f((k + 1) * FH)) > f(f(H - PARAPET) + f(0.05))) return FA0;      // 女兒牆、屋突
        fl = k + 1; fy = f(f(f(v - gf) - f(k * FH)) / FH);
    }
    const flH = fl === 0 ? gf : FH;
    const zone1 = fl > 0 && f(fy * flH) < f(0.14);
    const R0 = zone1 ? FA1 : FA0;
    let nhx = n.x, nhz = n.z; const nl = f(sqrt(f(f(f(nhx * nhx) + 0) + f(nhz * nhz)))); if (nl < f(1e-4)) return R0;
    nhx = f(nhx / nl); nhz = f(nhz / nl);
    const nhy = f(0 / nl);
    const tX = nhz, tZ = -nhx;                                   // t＝(nh.z, 0, −nh.x)
    const bw = f(3.0 + f(f(1.2) * HI(comp, 1, 0, 0)));
    const u = f(f(f(p.x * tX) + f(p.y * 0)) + f(p.z * tZ)), bi = f(floor(f(u / bw))), fx = f(f(u / bw) - bi);
    const front = fl === 0 && shop;
    let x0, x1, y0, y1;
    if (tower) { x0 = f(0.05); x1 = f(0.95); y0 = f(0.28); y1 = f(0.88); }
    else if (front) { x0 = f(0.07); x1 = f(0.93); y0 = f(0.06); y1 = f(0.72); }
    else { x0 = f(0.22); x1 = f(0.78); y0 = f(f(0.9) / flH); y1 = f(f(2.4) / flH); }
    if (fx < x0 || fx > x1 || fy < y0 || fy > y1) return R0;
    // 這扇窗的中心（同一扇窗的每個點算出來都一樣）→ 檢查窗的左右兩端：裡面要是房子、外面要是空的
    const uc = f(f(bi + 0.5) * bw), vc = f(f(bse + (fl === 0 ? 0 : f(gf + f((fl - 1) * FH)))) + f(f(f(y0 + y1) * 0.5) * flH));
    const du0 = f(uc - u);
    const pcx = f(p.x + f(tX * du0)), pcz = f(p.z + f(tZ * du0)), pcy = vc;
    const hw = f(f(f(f(x1 - x0) * 0.5) * bw) + f(0.4));
    for (let sgn = -1; sgn <= 1; sgn += 2) {
        const sh = f(sgn * hw), qx = f(pcx + f(tX * sh)), qz = f(pcz + f(tZ * sh));
        const ix = f(qx - f(nhx * f(1.3))), iz = f(qz - f(nhz * f(1.3))), ox = f(qx + f(nhx * f(1.6))), oz = f(qz + f(nhz * f(1.6)));
        if (!Inside(ix, iz) || Top(ix, iz) < f(vc + f(0.4))) return R0;
        if (Inside(ox, oz) && Top(ox, oz) > f(vc - f(0.8))) return R0;
    }
    const du = f(mn(f(fx - x0), f(x1 - fx)) * bw), dv = f(mn(f(fy - y0), f(y1 - fy)) * flH);
    const mull = f(abs(f(fx - 0.5)) * bw) < (tower || front ? f(0.035) : f(0.045));
    if (du < f(0.09) || dv < f(0.09) || mull) return FA2;
    const wall = rnd(f(f(f(Math.atan2(nhz, nhx)) * 8) / PI)) * 4096 + floor(f(f(f(f(f(p.x * nhx) + f(p.y * nhy)) + f(p.z * nhz)) / 1.5) + f(0.37)));
    const ib = bi | 0;
    const lit = tower ? 0.5 : front ? f(0.8) : f(0.34);      // 這種窗排多前面
    const h2 = HI(comp, wall, ib, fl * 4 + 2), h3 = HI(comp, wall, ib, fl * 4 + 3);
    // key＝comp·73856093 ^ wall·19349663 ^ ib·83492791 ^ fl·2654435761（64 位元）：每一項都在 2^53 內，拆成高低 32 位元再 XOR
    const k1 = comp * 73856093, k2 = wall * 19349663, k3 = ib * 83492791, k4 = fl * 2654435761;
    const h1 = floor(k1 / 4294967296), hh2 = floor(k2 / 4294967296), hh3 = floor(k3 / 4294967296), h4 = floor(k4 / 4294967296);
    const keyLo = ((k1 - h1 * 4294967296) ^ (k2 - hh2 * 4294967296) ^ (k3 - hh3 * 4294967296) ^ (k4 - h4 * 4294967296)) >>> 0;
    const keyHi = (h1 ^ hh2 ^ hh3 ^ h4) | 0;
    const rk = mx(f(HI(comp, wall, ib, fl * 4 + 1) * f(f(0.34) / lit)), f(1e-4));
    const curtain = !tower && !front && h3 < f(0.35);                   // 拉著窗簾：暗一點、顏色濃一點
    let em = f((front ? f(0.8) : f(0.45)) + f(0.5 * h2)); if (curtain) em = f(em * f(0.55));
    const tint = curtain ? TINT_CURTAIN : h3 < f(0.7) ? TINT_A : h3 < f(0.88) ? TINT_B : TINT_C;
    if (!front) em = f(em * f(f(0.85) + f(f(f(0.35) * f(fy - y0)) / mx(f(y1 - y0), f(1e-3)))));        // 住家：燈在天花板，窗的上半亮一點
    return {
        zone: 4, kind: tower ? 2 : front ? 1 : 0, em, rk, lw: lit, tint, keyLo, keyHi,
        wc: V3(pcx, pcy, pcz), wt: V3(tX, 0, tZ), wn: V3(nhx, nhy, nhz),
        hw: f(f(f(x1 - x0) * 0.5) * bw), hh: f(f(f(y1 - y0) * 0.5) * flH), gf: fl === 0,
    };
}
function WallTone(comp) {
    const v = f(0.5 * f(f(0.78) + f(f(0.42) * HI(comp, 2, 0, 0)))), warm = f(f(HI(comp, 3, 0, 0) - 0.5) * f(0.14));
    return V3(f(v * f(1 + warm)), v, f(v * f(1 - warm)));
}

// AR 裡 Content 的局部座標（模型 m：x 東、y 上、z 北）↔ 真實座標
export function LocalToReal(l) { l = inV3(l); return V3(f(f(l.x * 1000) * MM), f(f(f(l.y * 1000) - PlainMM) * MM), f(f(l.z * 1000) * MM)); }
export function RealToLocal(r) { r = inV3(r); return V3(f(r.x / 2500), f(f(f(r.y / MM) + PlainMM) / 1000), f(r.z / 2500)); }

function ReadMesh(b) {
    const d = DV(b), nv = d.getInt32(0, true), nt = d.getInt32(4, true);
    const v = new Float32Array(nv * 3), t = new Int32Array(nt * 3);
    for (let i = 0; i < nv * 3; i++) v[i] = d.getFloat32(8 + i * 4, true);
    const o = 8 + nv * 12;
    for (let i = 0; i < nt * 3; i++) t[i] = d.getInt32(o + i * 4, true);
    return { v, t };
}
function SignedVolume(v, t) {
    let s = 0;
    for (let i = 0; i < t.length; i += 3) s += vdot(P3(v, t[i]), vcross(P3(v, t[i + 1]), P3(v, t[i + 2])));
    return f(s);
}
function FlipWinding(t) { for (let i = 0; i < t.length; i += 3) { const a = t[i + 1]; t[i + 1] = t[i + 2]; t[i + 2] = a; } }

// 三角形（mm）投影到格子上，每格留最高的 z；直立的面不算
function Raster(v, t, grid) {
    const E4 = -f(1e-4);
    for (let i = 0; i < t.length; i += 3) {
        const ia = t[i] * 3, ib = t[i + 1] * 3, ic = t[i + 2] * 3;
        const ax = v[ia], ay = v[ia + 1], az = v[ia + 2], bx = v[ib], by = v[ib + 1], bz = v[ib + 2], cx = v[ic], cy = v[ic + 1], cz = v[ic + 2];
        const ux = f(bx - ax), uy = f(by - ay), uz = f(bz - az), wx = f(cx - ax), wy = f(cy - ay), wz = f(cz - az);
        const nx = f(f(uy * wz) - f(uz * wy)), ny = f(f(uz * wx) - f(ux * wz)), nz = f(f(ux * wy) - f(uy * wx));
        const nl = f(sqrt(f(f(f(nx * nx) + f(ny * ny)) + f(nz * nz))));
        if (nl < f(1e-9) || f(abs(nz) / nl) < 0.25) continue;
        const d2 = f(f(ux * wy) - f(wx * uy));
        if (abs(d2) < f(1e-12)) continue;
        const inv = f(1 / d2);
        const i0 = Math.max(0, floor(f(mn(ax, mn(bx, cx)) / CMM))), i1 = Math.min(NX - 1, floor(f(mx(ax, mx(bx, cx)) / CMM)));
        const j0 = Math.max(0, floor(f(mn(ay, mn(by, cy)) / CMM))), j1 = Math.min(NY - 1, floor(f(mx(ay, mx(by, cy)) / CMM)));
        for (let j = j0; j <= j1; j++)
            for (let k = i0; k <= i1; k++) {
                const px = f(f(k + 0.5) * CMM), py = f(f(j + 0.5) * CMM);
                const w0 = f(f(f(f(bx - px) * f(cy - py)) - f(f(cx - px) * f(by - py))) * inv);
                const w1 = f(f(f(f(cx - px) * f(ay - py)) - f(f(ax - px) * f(cy - py))) * inv);
                const w2 = f(f(1 - w0) - w1);
                if (w0 < E4 || w1 < E4 || w2 < E4) continue;
                const z = f(f(f(w0 * az) + f(w1 * bz)) + f(w2 * cz));
                const q = j * NX + k; if (z > grid[q]) grid[q] = z;
            }
        // 很小的三角形可能一個格心都沒蓋到：至少把重心那格算進去
        const mx_ = f(f(f(ax + bx) + cx) / 3), my_ = f(f(f(ay + by) + cy) / 3), mz_ = f(f(f(az + bz) + cz) / 3);
        const mi = floor(f(mx_ / CMM)), mj = floor(f(my_ / CMM));
        if (mi >= 0 && mj >= 0 && mi < NX && mj < NY && mz_ > grid[mj * NX + mi]) grid[mj * NX + mi] = mz_;
    }
}

// 地形平滑：載入時把離房子遠的地面（一階一階的列印模型）改成平滑的坡
function BoxBlur(a, r) {
    const t = new Float32Array(Math.max(NX, NY) + 1);
    for (let j = 0; j < NY; j++) {
        t[0] = 0; for (let i = 0; i < NX; i++) t[i + 1] = t[i] + a[j * NX + i];
        for (let i = 0; i < NX; i++) { const i0 = Math.max(0, i - r), i1 = Math.min(NX - 1, i + r); a[j * NX + i] = t[i1 + 1] - t[i0]; }
    }
    for (let i = 0; i < NX; i++) {
        t[0] = 0; for (let j = 0; j < NY; j++) t[j + 1] = t[j] + a[j * NX + i];
        for (let j = 0; j < NY; j++) { const j0 = Math.max(0, j - r), j1 = Math.min(NY - 1, j + r); a[j * NX + i] = t[j1 + 1] - t[j0]; }
    }
}
function Bil(a, fx, fy) {
    fx = clamp(fx, 0, f(NX - f(1.001))); fy = clamp(fy, 0, f(NY - f(1.001)));
    const i = fx | 0, j = fy | 0, tx = f(fx - i), ty = f(fy - j), q = j * NX + i;
    return lerp(lerp(a[q], a[q + 1], tx), lerp(a[q + NX], a[q + NX + 1], tx), ty);
}
// 0.83 山坡一階一階的側面（只有「原貌」的白天用，晚上的畫面不變）：磨平的時候側面的下緣也一起被抬高，那面牆就縮不見，剩一片懸空的邊
//   → 上緣用磨平後的高度、下緣留在原來的高度（再往土裡多 50 公分，不會留縫）。回傳三個一組的頂點（真實公尺）
let step = null;
export const StepWalls = () => step || new Float32Array(0);
function Steps(m, z0, t) {
    const o = [];
    for (let i = 0; i < t.length; i += 3) {
        const a = t[i], b = t[i + 1], c = t[i + 2], hi = Math.max(z0[a], z0[b], z0[c]), lo = Math.min(z0[a], z0[b], z0[c]), mid = (hi + lo) * 0.5; if (hi - lo < 0.2) continue;
        const A = a * 3, B = b * 3, C = c * 3; if (Math.abs((m[B] - m[A]) * (m[C + 1] - m[A + 1]) - (m[C] - m[A]) * (m[B + 1] - m[A + 1])) > 1e-3) continue;      // 只要直的面
        if (![a, b, c].some(k => z0[k] < mid && m[k * 3 + 2] - z0[k] > 0.04)) continue;
        for (const k of [a, b, c]) o.push(m[k * 3] * MM, ((z0[k] < mid ? z0[k] - 0.2 : m[k * 3 + 2]) - PlainMM) * MM, m[k * 3 + 1] * MM);
    }
    return new Float32Array(o);
}
function SmoothGround(gm, g, tp) {
    const n = NX * NY, INF = 1e6, M8 = f(-1e8), D = f(1.414);
    const dist = new Float32Array(n), sv = new Float32Array(n), sw = new Float32Array(n);
    const thr = f(2 / MM);
    for (let i = 0; i < n; i++) {
        const ok = g[i] > M8;
        dist[i] = tp[i] > M8 && (!ok || f(tp[i] - g[i]) > thr) ? 0 : INF;
        sv[i] = ok ? g[i] : 0; sw[i] = ok ? 1 : 0;
    }
    for (let j = 0; j < NY; j++)
        for (let i = 0; i < NX; i++) {
            const q = j * NX + i; let d = dist[q];
            if (i > 0) d = mn(d, f(dist[q - 1] + 1));
            if (j > 0) { d = mn(d, f(dist[q - NX] + 1)); if (i > 0) d = mn(d, f(dist[q - NX - 1] + D)); if (i < NX - 1) d = mn(d, f(dist[q - NX + 1] + D)); }
            dist[q] = d;
        }
    for (let j = NY - 1; j >= 0; j--)
        for (let i = NX - 1; i >= 0; i--) {
            const q = j * NX + i; let d = dist[q];
            if (i < NX - 1) d = mn(d, f(dist[q + 1] + 1));
            if (j < NY - 1) { d = mn(d, f(dist[q + NX] + 1)); if (i < NX - 1) d = mn(d, f(dist[q + NX + 1] + D)); if (i > 0) d = mn(d, f(dist[q + NX - 1] + D)); }
            dist[q] = d;
        }
    for (let k = 0; k < 2; k++) { BoxBlur(sv, cfg.SMOOTH_R); BoxBlur(sw, cfg.SMOOTH_R); }
    for (let i = 0; i < n; i++) sv[i] = sw[i] > f(1e-3) ? sv[i] / sw[i] : (g[i] > M8 ? g[i] : PlainMM);
    let moved = 0, skipped = 0, maxD = 0, maxAt = V3(0, 0, 0), skipAt = V3(0, 0, 0), skipD = 0;
    const NEAR = f(cfg.SM_NEAR), FAR = f(cfg.SM_FAR), SMX = f(f(cfg.SM_MAX) / MM);
    const nv = gm.length / 3;
    for (let k = 0; k < nv; k++) {
        const vx = gm[k * 3], vy = gm[k * 3 + 1], vz = gm[k * 3 + 2];
        const ci = clamp(f(vx / CMM) | 0, 0, NX - 1), cj = clamp(f(vy / CMM) | 0, 0, NY - 1);
        let m = INF;
        for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
                const x = ci + di, y = cj + dj; if (x < 0 || y < 0 || x >= NX || y >= NY) continue;
                const gz = g[y * NX + x]; if (gz > M8 && gz < m) m = gz;
            }
        if (m >= INF || vz < f(m - f(0.05))) continue;                       // 底板、被蓋在下面的層：不動
        const fx = f(f(vx / CMM) - 0.5), fy = f(f(vy / CMM) - 0.5);
        const w = smoothStep(0, 1, f(f(Bil(dist, fx, fy) - NEAR) / mx(f(FAR - NEAR), f(0.1))));
        if (w <= 0) continue;
        const z = lerp(vz, Bil(sv, fx, fy), w), dz = abs(f(z - vz));
        if (dz > SMX) { skipped++; if (dz > skipD) { skipD = dz; skipAt = V3(vx, vy, vz); } continue; }   // 差太多：不是台階（擋土牆、橋、邊框之類），不動
        if (dz > f(1e-4)) { moved++; if (dz > maxD) { maxD = dz; maxAt = V3(vx, vy, vz); } }
        gm[k * 3 + 2] = z;
    }
    SmoothInfo = '地形平滑：動了 ' + moved + '／' + nv + ' 個頂點、最多 ' + f(maxD * MM).toFixed(1) + ' m（在 ' + f(maxAt.x * MM).toFixed(0) + ', ' + f(maxAt.y * MM).toFixed(0) + '）、差太多沒動 ' + skipped
        + ' 個（最多差 ' + f(skipD * MM).toFixed(1) + ' m，在 ' + f(skipAt.x * MM).toFixed(0) + ', ' + f(skipAt.y * MM).toFixed(0) + '、原高 ' + f(f(skipAt.z - PlainMM) * MM).toFixed(1) + ' m）';
}

const Cell = (x, z) => clamp(z | 0, 0, NY - 1) * NX + clamp(x | 0, 0, NX - 1);
const Inside = (x, z) => x >= 0 && z >= 0 && x < NX && z < NY;
export function Ground(x, z) { return hG[Cell(x, z)]; }
export function Top(x, z) { return hT[Cell(x, z)]; }
export function IsHill(x, z) { return hG[Cell(x, z)] > HILL; }
// 山路補的街燈（排在街燈清單最後 nRoadLamps 盞）附近
export function NearRoadLamp(x, z, r) {
    if (lp === null) return false;
    x = f(x); z = f(z); r = f(r);
    const n = lp.length / 3, rr = f(r * r);
    for (let i = n - nRoadLamps; i < n; i++) { const dx = f(lp[i * 3] - x), dz = f(lp[i * 3 + 2] - z); if (f(f(dx * dx) + f(dz * dz)) < rr) return true; }
    return false;
}
const Phys = (x, z) => hP[Cell(x, z)];

// ---------------------------------------------------------------- 點兩下：射線 → 站的地方
// 回傳 { ok, hit }
export function Raycast(o, d) {
    o = inV3(o); d = vnorm(inV3(d));
    let t = 0;
    if (o.y > 160 && d.y < 0) t = f(f(o.y - 160) / -d.y);
    const ST = f(0.4);
    for (let s = 0; s < 8000; s++, t = f(t + ST)) {
        const px = f(o.x + f(d.x * t)), py = f(o.y + f(d.y * t)), pz = f(o.z + f(d.z * t));
        if (py < -40) break;
        if (!Inside(px, pz)) continue;
        if (py > Phys(px, pz)) continue;
        let a = mx(f(t - ST), 0), b = t;
        for (let k = 0; k < 10; k++) {
            const m = f(f(a + b) * 0.5), qx = f(o.x + f(d.x * m)), qy = f(o.y + f(d.y * m)), qz = f(o.z + f(d.z * m));
            if (Inside(qx, qz) && qy <= Phys(qx, qz)) b = m; else a = m;
        }
        return { ok: true, hit: V3(f(o.x + f(d.x * b)), f(o.y + f(d.y * b)), f(o.z + f(d.z * b))) };
    }
    return { ok: false, hit: V3(0, 0, 0) };
}

// ---------------------------------------------------------------- 真實照片的 3DGS
//   T21_gs.bytes：'DZGS' 版本 n 中心x 中心z 半徑 站點x 站點z；每顆 位置 f32×3、3D 共變異數 half×6、sRGB u8×3、不透明度 u8
export function LoadGS(b) {
    gsN = 0; HasGS = false;
    if (b == null) return;
    const u = U8(b);
    if (u.length < 32 || u[0] !== 68 || u[1] !== 90 || u[2] !== 71 || u[3] !== 83) return;
    const d = DV(u), n = d.getInt32(8, true);
    GsSpot = { x: d.getFloat32(12, true), y: d.getFloat32(16, true) }; GsR = d.getFloat32(20, true);
    GsStand = { x: d.getFloat32(24, true), y: d.getFloat32(28, true) };
    const REC = 28;
    if (u.length < 32 + n * REC) return;
    gsP = new Float32Array(n * 3); gsC = new Float32Array(n * 6); gsCol = new Uint8Array(n * 4);
    const h2f = halfTable();
    for (let k = 0; k < n; k++) {
        const o = 32 + k * REC;
        gsP[k * 3] = d.getFloat32(o, true); gsP[k * 3 + 1] = d.getFloat32(o + 4, true); gsP[k * 3 + 2] = d.getFloat32(o + 8, true);
        for (let m = 0; m < 6; m++) gsC[k * 6 + m] = h2f[d.getUint16(o + 12 + m * 2, true)];
        gsCol[k * 4] = u[o + 24]; gsCol[k * 4 + 1] = u[o + 25]; gsCol[k * 4 + 2] = u[o + 26]; gsCol[k * 4 + 3] = u[o + 27];
    }
    gsN = n; HasGS = n > 0;
    GsInfo = '真實 3DGS ' + n + ' 顆，中心 (' + GsSpot.x.toFixed(0) + ', ' + GsSpot.y.toFixed(0) + ') 半徑 ' + GsR.toFixed(0) + ' m';
}
const Hz = (px, pz, q) => { const a = f(px - q.x), b = f(pz - q.y); return f(sqrt(f(f(a * a) + f(b * b)))); };
const LIN = (() => { const t = new Uint8Array(256); for (let i = 0; i < 256; i++) t[i] = rnd(f(f(Math.pow(f(i / 255), f(2.2))) * 255)); return t; })();
const LINF = (() => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = Math.pow(f(i / 255), f(2.2)); return t; })();

// ---------------------------------------------------------------- 實景照片（Panoramax 的 360 環景）
// pmx_list.txt：每列「k x z yaw gain roadR roadG roadB who」（tab 分隔）
export function LoadPanos(txt) {
    const l = [];
    if (txt != null)
        for (const ln of txt.split('\n')) {
            const s = ln.trim().split('\t'); if (s.length < 9) continue;
            l.push({ k: parseInt(s[0], 10), x: f(parseFloat(s[1])), z: f(parseFloat(s[2])), yaw: f(parseFloat(s[3])), gain: f(parseFloat(s[4])),
                road: V3(f(parseFloat(s[5])), f(parseFloat(s[6])), f(parseFloat(s[7]))), who: s[8] });
        }
    Panos = l;
}
// 新四塊的清單（M50_pmx.txt）是整區座標：挑出落在這個視窗裡的，換成視窗自己的座標
export function PanosIn(txt, ox, oz) {
    if (txt == null) return null;
    return txt.split('\n').map(l => l.split('\t')).filter(s => s.length >= 9 && s[1] - ox > 3 && s[1] - ox < NX - 3 && s[2] - oz > 3 && s[2] - oz < NY - 3).map(s => [s[0], (s[1] - ox).toFixed(2), (s[2] - oz).toFixed(2), ...s.slice(3)].join('\t')).join('\n');
}
// 回傳 Panos 的索引（−1＝沒有）
export function NearestPano(x, z, maxD) {
    x = f(x); z = f(z); maxD = f(maxD);
    let best = -1, bd = f(maxD * maxD);
    for (let i = 0; i < Panos.length; i++) {
        const dx = f(Panos[i].x - x), dz = f(Panos[i].z - z), d = f(f(dx * dx) + f(dz * dz));
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}
// 回傳 Panos 裡的那一筆（沒有＝null）
export function PanoAt(stand) { stand = inV3(stand); const k = NearestPano(stand.x, stand.z, f(0.6)); return k >= 0 ? Panos[k] : null; }

function normPano(pp) {
    if (pp == null) return null;
    const w = pp.w, h = pp.h, mw = pp.mw, mh = pp.mh;
    const ps = pp.px.length / (w * h), ms = pp.mask.length / (mw * mh);
    if ((ps !== 3 && ps !== 4) || (ms !== 1 && ms !== 3 && ms !== 4)) throw new Error('PanoPix：px 要是 RGBA 或 RGB（長度 w*h*4 或 w*h*3），mask 要是 RGBA、RGB 或單色');
    return { p: pp.p, px: pp.px, w, h, ps, mask: pp.mask, mw, mh, ms, flip: !!pp.topDown };
}
// 從眼睛看出去的方向 d → 照片上的顏色（線性、乘過亮度校正）；回傳 0＝可用、1＝車頂、2＝天空；顏色放在 _pcx、_pcy、_pcz
let _pcx = 0, _pcy = 0, _pcz = 0;
function PanoCol(pp, dx, dy, dz, strict) {
    const az = f(f(Math.atan2(dx, dz)) * Rad2Deg);
    const dm = f(sqrt(f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz))));
    const el = f(f(Math.asin(clamp(f(dy / dm), -1, 1))) * Rad2Deg);
    let u = f(f(f(az - pp.p.yaw) / 360) + 0.5); u = f(u - f(floor(u)));
    let v = clamp01(f(0.5 + f(el / 180)));                      // Unity 的圖：第 0 列在最下面
    const mw = pp.mw, mh = pp.mh, mask = pp.mask, ms = pp.ms, flip = pp.flip;
    const mxi = Math.min(f(u * mw) | 0, mw - 1), my = Math.min(f(v * mh) | 0, mh - 1);
    const MR = (y, x) => mask[((flip ? mh - 1 - y : y) * mw + x) * ms];
    const m = MR(my, mxi);
    _pcx = 0; _pcy = 0; _pcz = 0; let dim = 1;
    if (m > 200 && strict) return 2;       // 補景用：天空就是天空，不往下借顏色
    if (strict) {   // 補景用：天空邊緣 3 格內都不要
        for (let ddy = -3; ddy <= 3; ddy += 3) for (let ddx = -3; ddx <= 3; ddx += 3) {
            const qx = ((mxi + ddx) % mw + mw) % mw, qy = clamp(my + ddy, 0, mh - 1);
            if (MR(qy, qx) > 60) return 2;
        }
    }
    if (m > 200) {   // 照片上這裡是天空：往下找到房子的頂，用那裡的顏色往上延伸
        let s2 = 1;
        for (; s2 <= 70 && my - s2 >= 0; s2++) if (MR(my - s2, mxi) <= 200) break;
        if (s2 > 70 || my - s2 < 1) return 2;
        if (MR(my - s2, mxi) > 60) return 1;
        v = f(f(my - s2 - 0.5) / mh); dim = f(0.85);
    } else if (m > 60) return 1;
    const w = pp.w, h = pp.h, px = pp.px, ps = pp.ps;
    const fx = f(f(u * w) - 0.5), fy = f(f(v * h) - 0.5);
    const x0 = floor(fx), y0 = clamp(floor(fy), 0, h - 2);
    const tx = f(fx - x0), ty = clamp01(f(fy - y0));
    const xa = (x0 % w + w) % w, xb = (xa + 1) % w;
    const r0 = (flip ? h - 1 - y0 : y0) * w, r1 = (flip ? h - 2 - y0 : y0 + 1) * w;
    const a = (r0 + xa) * ps, b = (r0 + xb) * ps, c = (r1 + xa) * ps, e = (r1 + xb) * ps;
    const w00 = f(f(1 - tx) * f(1 - ty)), w10 = f(tx * f(1 - ty)), w01 = f(f(1 - tx) * ty), w11 = f(tx * ty), g = f(pp.p.gain * dim);
    const L = LINF;
    _pcx = f(f(f(f(f(L[px[a]] * w00) + f(L[px[b]] * w10)) + f(L[px[c]] * w01)) + f(L[px[e]] * w11)) * g);
    _pcy = f(f(f(f(f(L[px[a + 1]] * w00) + f(L[px[b + 1]] * w10)) + f(L[px[c + 1]] * w01)) + f(L[px[e + 1]] * w11)) * g);
    _pcz = f(f(f(f(f(L[px[a + 2]] * w00) + f(L[px[b + 2]] * w10)) + f(L[px[c + 2]] * w01)) + f(L[px[e + 2]] * w11)) * g);
    return 0;
}
// 測試／除錯用：{ code, col }
export function PanoColAt(panoPix, d, strict = false) { d = inV3(d); const code = PanoCol(normPano(panoPix), d.x, d.y, d.z, strict); return { code, col: V3(_pcx, _pcy, _pcz) }; }

// 對齊用：從 eye 看出去，每個方位（n 格，北＝0、順時針）模型的天際線仰角（度）
export function Skyline(eye, n, range = 420) {
    eye = inV3(eye);
    const s = new Float32Array(n);
    for (let b = 0; b < n; b++) {
        const az = f(f(f(f(b + 0.5) / n) * PI) * 2), cx = f(Math.sin(az)), cz = f(Math.cos(az)); let m = 0;
        for (let r = 1.5; r < range; r = f(r + (r < 60 ? 0.5 : 1))) {
            const x = f(eye.x + f(cx * r)), z = f(eye.z + f(cz * r));
            if (x < 0 || z < 0 || x >= NX || z >= NY) break;
            const sl = f(f(hT[(z | 0) * NX + (x | 0)] - eye.y) / r);
            if (sl > m) m = sl;
        }
        s[b] = f(f(Math.atan(m)) * Rad2Deg);
    }
    return s;
}
// 站在這裡，72 個方位各看得到多遠（公尺，最多 80；高過眼睛的房子就擋住）：一進街景不要正對著牆
export function OpenDist(p) {
    p = inV3(p); const o = new Float32Array(72), ey = p.y + 1.7;
    for (let a = 0; a < 72; a++) {
        const s = Math.sin(a * Math.PI / 36), c = Math.cos(a * Math.PI / 36); let d = 1;
        for (; d < 80; d += 0.5) { const x = Math.floor(p.x + s * d), z = Math.floor(p.z + c * d); if (x < 0 || z < 0 || x >= NX || z >= NY) { d = 80; break; } const k = z * NX + x; if (hT[k] - hG[k] > 1 && hT[k] > ey) break; }
        o[a] = d;
    }
    return o;
}
export function OpenAt(x, z, r) { x = f(x); z = f(z); return Inside(x, z) && Open(x | 0, z | 0, r); }

// 點到房子：站到最近、比較開闊的街上；點到街道／山坡：就站那裡（貼著牆就挪開一點）
//   snap＝false：不吸到實景照片的拍照點／真實照片那一圈
// 回傳 { stand, kind }（kind：0 Street、1 House、2 Hill）
export function Place(hit, snap = true) {
    hit = inV3(hit);
    const pk = snap ? NearestPano(hit.x, hit.z, FarOn() && Ground(hit.x, hit.z) > HILLTOP ? 14 : PANO_SNAP) : -1;      // 山上：點在路上才站到拍照點，其他地方找視野好的（far.js 的 Overlook）
    if (pk >= 0) {   // 點到有實景照片的那條街：站到最近的拍照點
        const s = V3(Panos[pk].x, 0, Panos[pk].z); s.y = Ground(s.x, s.z); return { stand: s, kind: Kind.Street };
    }
    if (snap && gsN > 0 && Hz(hit.x, hit.z, GsSpot) < f(GsR * f(0.7))) {   // 點到真實照片那一圈：站到拍照的車子走過的位置
        const s = V3(GsStand.x, 0, GsStand.y); s.y = Ground(s.x, s.z); return { stand: s, kind: Kind.Street };
    }
    const i = clamp(hit.x | 0, 0, NX - 1), j = clamp(hit.z | 0, 0, NY - 1);
    const house = f(hT[j * NX + i] - hG[j * NX + i]) > 2 && hit.y > f(hG[j * NX + i] + 1);
    let stand;
    if (house) { stand = NearestOpen(hit.x, hit.z, 50, 5); if (!Open(stand.x | 0, stand.z | 0, 5)) stand = NearestOpen(hit.x, hit.z, 90, 2); }
    else if (!Open(i, j, 2)) stand = NearestOpen(hit.x, hit.z, 90, 2);
    else stand = V3(i + 0.5, 0, j + 0.5);
    if (Ledge(stand.x | 0, stand.z | 0)) { const s = NearestOpen(stand.x, stand.z, 6, 2, true); if (!Ledge(s.x | 0, s.z | 0)) stand = s; }
    stand.y = Ground(stand.x, stand.z);
    return { stand, kind: house ? Kind.House : stand.y > HILL ? Kind.Hill : Kind.Street };
}
// 街景裡點兩下：點哪個方向就往那個方向走。回傳 { ok, stand, kind, at }；ok＝false＝這個方向已經到模型邊緣
const STEPS = [20, 35, 50, 70, 10];
export function PlaceToward(from, hasHit, hit, dh) {
    from = inV3(from); hit = inV3(hit); dh = inV3(dh);
    const res = { ok: false, stand: from, kind: Kind.Street, at: hit };
    dh.y = 0; if (vsqr(dh) < f(1e-6)) return res; dh = vnorm(dh);
    if (hasHit)
        for (let s = 0; s < 2; s++) {   // 點到的地方：先照原本的規則（會吸到拍照點），不行再試不吸的；落腳點要在點的那一側
            const pl = Place(hit, s === 0), st = pl.stand;
            const mv = vsub(st, from); mv.y = 0; const far = vmag(mv);
            if (far < 3 || vdot(vdiv(mv, far), dh) < 0.5) continue;
            res.ok = true; res.stand = st; res.kind = pl.kind; return res;
        }
    for (let tol = 0; tol < 2; tol++)                                   // 先找方向很準的（差 37 度內），沒有再放寬到 60 度
        for (let s = 0; s < 2; s++)
            for (const L of STEPS) {
                const p = vadd(from, vmul(dh, L)); if (!Inside(p.x, p.z)) continue;
                p.y = Ground(p.x, p.z);
                const pl = Place(p, s === 0), st = pl.stand;
                const mv = vsub(st, from); mv.y = 0; const far = vmag(mv);
                if (far < 6 || vdot(vdiv(mv, far), dh) < (tol === 0 ? f(0.8) : 0.5)) continue;
                res.ok = true; res.stand = st; res.kind = pl.kind; res.at = p; return res;
            }
    return res;
}

// 預設（還沒點過）：模型中央附近最開闊的街口
export function DefaultStand() {
    const ci = NX / 2, cj = NY / 2; let best = -1e9; const bp = V3(ci + 0.5, 0, cj + 0.5);
    for (let j = cj - 100; j <= cj + 100; j += 4)
        for (let i = ci - 100; i <= ci + 100; i += 4) {
            if (i < 0 || j < 0 || i >= NX || j >= NY || !Open(i, j, 2)) continue;
            let r = 2; while (r < 14 && Open(i, j, r + 1)) r++;
            const d = f(sqrt((i - ci) * (i - ci) + (j - cj) * (j - cj)));
            const sc = f(r - f(d / 20));
            if (sc > best) { best = sc; bp.x = i + 0.5; bp.z = j + 0.5; }
        }
    bp.y = Ground(bp.x, bp.z);
    return bp;
}

// 0.86 旁邊那一格高出 1 公尺以上（擋土牆、坡坎）：貼著站的話牆就在眼前半公尺，光點離眼睛太近會縮小，整片露出黑縫 → 6 公尺內有離得開的地方就換過去站
function Ledge(i, j) {
    const g = hG[j * NX + i];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < NX && y < NY && f(hG[y * NX + x] - g) > 1) return true; }
    return false;
}
// 這格四周 r m 內沒有房子
function Open(i, j, r) {
    for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
            if (di * di + dj * dj > r * r + r) continue;
            const x = i + di, y = j + dj;
            if (x < 0 || y < 0 || x >= NX || y >= NY) continue;
            const k = y * NX + x;
            if (f(hT[k] - hG[k]) > 1) return false;
        }
    return true;
}
function NearestOpen(x, z, maxR, clear, flat = false) {      // flat：也要離開坡坎
    const ci = clamp(x | 0, 0, NX - 1), cj = clamp(z | 0, 0, NY - 1);
    let best = 3.4028234663852886e38; const bp = V3(ci + 0.5, 0, cj + 0.5);
    for (let r = 0; r <= maxR; r++) {
        for (let dj = -r; dj <= r; dj++)
            for (let di = -r; di <= r; di++) {
                if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
                const i = ci + di, j = cj + dj;
                if (i < 0 || j < 0 || i >= NX || j >= NY || !Open(i, j, clear) || flat && Ledge(i, j)) continue;
                const ex = f(f(i + 0.5) - x), ez = f(f(j + 0.5) - z), d = f(f(ex * ex) + f(ez * ez));
                if (d < best) { best = d; bp.x = i + 0.5; bp.z = j + 0.5; }
            }
        if (best < (r + 1) * (r + 1)) break;   // 再外一圈不會更近
    }
    return bp;
}

// 這裡附近的燈有多少（跟模型中央比）：天空的光害跟著變
export function LightFactor(p) { p = inV3(p); return clamp(f(LightSum(p.x, p.z) / centerLight), f(0.35), f(1.8)); }
function LightSum(px, pz) {
    let s = 0; const n = lp.length / 3;
    for (let k = 0; k < n; k++) {
        const dx = f(lp[k * 3] - px), dz = f(lp[k * 3 + 2] - pz);
        s = f(s + f(lb[k] / f(1 + f(f(f(dx * dx) + f(dz * dz)) / 14400))));
    }
    if (wcol !== null) {
        const C = f(2.5 / LAMP_EQ);
        for (let y = 0; y < WNY; y++)
            for (let x = 0; x < WNX; x++) {
                const w = wcol[y * WNX + x]; if (w <= 0) continue;
                const dx = f(f(f(x + 0.5) * WC) - px), dz = f(f(f(y + 0.5) * WC) - pz);
                s = f(s + f(f(w * C) / f(1 + f(f(f(dx * dx) + f(dz * dz)) / 14400))));
            }
    }
    return s;
}
const LCell = (x, z) => clamp(f(z / LC) | 0, 0, LNY - 1) * LNX + clamp(f(x / LC) | 0, 0, LNX - 1);

// 某片表面被三種燈各照到多少
function LightAt(p, n) {
    const ci = clamp(f(p.x / LC) | 0, 0, LNX - 1), cj = clamp(f(p.z / LC) | 0, 0, LNY - 1);
    const e = [0, 0, 0];
    const R2 = 784, LP = f(cfg.LAMP_P);
    for (let dj = -5; dj <= 5; dj++) {
        const y = cj + dj; if (y < 0 || y >= LNY) continue;
        for (let di = -5; di <= 5; di++) {
            const x = ci + di; if (x < 0 || x >= LNX) continue;
            const c = y * LNX + x;
            for (let q = lcStart[c]; q < lcStart[c + 1]; q++) {
                const k = lcItems[q];
                const dx = f(lp[k * 3] - p.x), dy = f(lp[k * 3 + 1] - p.y), dz = f(lp[k * 3 + 2] - p.z), r2 = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
                if (r2 > R2) continue;
                const cs = f(f(f(f(n.x * dx) + f(n.y * dy)) + f(n.z * dz)) / f(sqrt(f(r2 + f(1e-4)))));
                const w = f(f(f(f(LP * lb[k]) * mx(cs, f(0.06))) / f(r2 + 25)) * f(1 - f(r2 / R2)));
                const ch = lk[k] === 0 ? 0 : lk[k] === 1 ? 1 : 2; e[ch] = f(e[ch] + w);
            }
        }
    }
    return V3(e[0], e[1], e[2]);
}

// ---------------------------------------------------------------- 光照圖
//   一張 2048×2048 的圖，每個表面在上面有自己的位置：地面＝俯視（1 m 兩格）、屋頂＝俯視（1 m 一格）、牆＝每面牆攤平成一個長方形
function LmInit() {
    const nt = bt.length / 3; triGrp = new Int32Array(nt);
    const map = new Map(), gl = [];
    for (let i = 0; i < nt; i++) {
        const a = P3(bv, bt[i * 3]), b = P3(bv, bt[i * 3 + 1]), c = P3(bv, bt[i * 3 + 2]);
        const cr = vcross(vsub(b, a), vsub(c, a)), m = vmag(cr);
        if (m < f(1e-9)) { triGrp[i] = LM_DUMMY; continue; }
        const n = vdiv(vneg(cr), m);
        if (n.y > f(0.35)) { triGrp[i] = LM_ROOF; continue; }
        if (n.y < -f(0.35)) { triGrp[i] = LM_DUMMY; continue; }
        let ab = rnd(f(f(Math.atan2(n.z, n.x)) * Rad2Deg)); if (ab <= -180) ab += 360;
        const ar = f(ab * Deg2Rad), nb = V3(f(Math.cos(ar)), 0, f(Math.sin(ar))), tb = V3(nb.z, 0, -nb.x);
        // Unity（Mono）這一行的點積和除法是用雙精度算完才取整，中間沒有收成單精度：
        //   有的牆算出來剛好在整數邊上（雙精度 301.9999991、收成單精度就變 302）→ 差一格就多分出一面牆，後面所有牆在光照圖上的位置全部錯開
        const gc = vdiv(vadd(vadd(a, b), c), 3);
        const comp = triComp[i], pb = floor((gc.x * nb.x + gc.y * nb.y + gc.z * nb.z) / 1.5);
        const pk = pb + 100000;
        // C#：((long)comp << 40) ^ ((long)(ab + 180) << 28) ^ (long)(pb + 100000)；三段不重疊時就是相加
        const key = pk >= 0 && pk < 268435456 ? comp * 1099511627776 + (ab + 180) * 268435456 + pk : (BigInt(comp) << 40n) ^ (BigInt(ab + 180) << 28n) ^ BigInt(pk);
        let g = map.get(key);
        if (g === undefined) { g = gl.length; map.set(key, g); gl.push({ t: tb, t0: f(1e9), t1: f(-1e9), y0: f(1e9), y1: f(-1e9), ox: 0, oy: 0, w: 0, h: 0 }); }
        const w = gl[g], fl = f(cBase[comp] - 1);
        for (let k = 0; k < 3; k++) {
            const p = k === 0 ? a : k === 1 ? b : c, t = vdot(p, tb), y = mx(p.y, fl);
            if (t < w.t0) w.t0 = t; if (t > w.t1) w.t1 = t; if (y < w.y0) w.y0 = y; if (y > w.y1) w.y1 = y;
        }
        triGrp[i] = g;
    }
    const ng = gt.length / 3;
    gDummy = new Uint8Array(ng); gOut = new Float32Array(ng * 2); lmHidden = 0;
    for (let i = 0; i < ng; i++) {
        const a = P3(gv, gt[i * 3]), b = P3(gv, gt[i * 3 + 1]), c = P3(gv, gt[i * 3 + 2]);
        const cr = vcross(vsub(b, a), vsub(c, a)), m = vmag(cr);
        let dummy = m < f(1e-9) || f(-cr.y / m) < f(0.2);
        // 地面裡的直立面（路緣、台階的側面）：沒有自己的格子，用它腳邊那塊地面的光
        const hox = -cr.x, hoy = -cr.z, hs = f(f(hox * hox) + f(hoy * hoy));
        if (dummy && m > f(1e-9) && f(-cr.y / m) > -f(0.2) && hs > f(1e-12)) {
            const hm = f(sqrt(hs));
            let nx = 0, ny = 0; if (hm > KEPS) { nx = f(hox / hm); ny = f(hoy / hm); }
            gOut[i * 2] = f(nx * f(1.2)); gOut[i * 2 + 1] = f(ny * f(1.2));
        }
        // 被另一層地面蓋在底下的面：看不到，也不能跟上面那層搶光照圖的格子
        if (!dummy) {
            const g0 = vdiv(vadd(vadd(a, b), c), 3); let hid = true;
            for (let k = 0; k < 7 && hid; k++) {
                const s = k === 0 ? g0 : k < 4 ? vlerp(k === 1 ? a : k === 2 ? b : c, g0, f(0.2)) : vlerp(vmul(k === 4 ? vadd(a, b) : k === 5 ? vadd(b, c) : vadd(c, a), 0.5), g0, f(0.1));
                hid = Inside(s.x, s.z) && s.y < f(hG[Cell(s.x, s.z)] - f(0.3));
            }
            if (hid) { dummy = true; lmHidden++; }
        }
        gDummy[i] = dummy ? 1 : 0;
    }
    // 牆的長方形排進剩下的空位（一排一排放，高的先放）；放不下就把牆的解析度調低一點再試
    const ord = new Array(gl.length); for (let i = 0; i < ord.length; i++) ord[i] = i;
    const reg = [[2, 1002, 1196, 1040], [1202, 502, 838, 1538], [1802, 2, 240, 496]];
    const tries = [1.5, 1.35, 1.2, 1.1, 1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3].map(f);
    let used = 0;
    for (const s of tries) {
        for (let i = 0; i < gl.length; i++) { const w = gl[i]; w.w = ceil(f(f(w.t1 - w.t0) * s)) + 1; w.h = ceil(f(f(w.y1 - w.y0) * s)) + 1; }
        ord.sort((p, q) => (gl[q].h !== gl[p].h ? gl[q].h - gl[p].h : p - q));
        let r = 0, cx = 0, cy = 0, sh = 0, ok = true; used = 0;
        for (const i of ord) {
            const w = gl[i], rw = w.w + 2, rh = w.h + 2;
            while (true) {
                if (r >= reg.length) { ok = false; break; }
                if (rw > reg[r][2] || rh > reg[r][3]) { r++; cx = cy = sh = 0; continue; }
                if (cx + rw > reg[r][2]) { cy += sh; cx = 0; sh = 0; }
                if (cy + rh > reg[r][3]) { r++; cx = cy = sh = 0; continue; }
                break;
            }
            if (!ok) break;
            w.ox = reg[r][0] + cx + 1; w.oy = reg[r][1] + cy + 1;
            cx += rw; if (rh > sh) sh = rh; used += rw * rh;
        }
        if (ok) { LmWallScale = s; break; }
    }
    wg = gl;
    LmInfo = '光照圖：牆 ' + wg.length + ' 面、牆每公尺 ' + fstr(LmWallScale) + ' 格、牆用掉 ' + used + ' 格';
}
// 表面上一個點在光照圖上的位置（0–1）；tri＝它在哪個三角形上；結果放在 _u、_v
let _u = 0, _v = 0;
function lmUV(px, py, pz, tri, bld, bake) {
    if (!bld) {
        if (!gDummy[tri]) { lmGround(px, pz); return; }
        const ox = gOut[tri * 2], oy = gOut[tri * 2 + 1];
        if (!bake && f(f(ox * ox) + f(oy * oy)) > 0) { lmGround(f(px + ox), f(pz + oy)); return; }
        _u = LM_NONE.x; _v = LM_NONE.y; return;
    }
    const g = triGrp[tri];
    if (g === LM_ROOF) { _u = f(f(1200 + clamp(px, 0, f(NX - f(0.01)))) / LM); _v = f(clamp(pz, 0, f(NY - f(0.01))) / LM); return; }
    if (g < 0) { _u = LM_UNDER.x; _v = LM_UNDER.y; return; }      // 朝下的面（陽台、樓板的底面）：吃地面反射上來的光
    const w = wg[g], t = w.t;
    const d = f(f(f(px * t.x) + f(py * t.y)) + f(pz * t.z));
    _u = f(f(f(w.ox + 0.5) + clamp(f(f(d - w.t0) * LmWallScale), 0, w.w - 1)) / LM);
    _v = f(f(f(w.oy + 0.5) + clamp(f(f(py - w.y0) * LmWallScale), 0, w.h - 1)) / LM);
}
function lmGround(x, z) { _u = f(f(clamp(x, 0, f(NX - f(0.01))) * 2) / LM); _v = f(f(clamp(z, 0, f(NY - f(0.01))) * 2) / LM); }
// bake＝烘焙用的模型：地面的直立面一律放到角落那一格；顯示時才去借腳邊地面的光。回傳 {x, y}
export function LmUV(p, tri, bld, bake = false) { p = inV3(p); lmUV(p.x, p.y, p.z, tri, bld, bake); return { x: _u, y: _v }; }
export function LmGround(x, z) { lmGround(f(x), f(z)); return { x: _u, y: _v }; }

// 房子＋地面的網格，帶光照圖座標（同一面牆／屋頂／地面裡的頂點共用，不同面之間分開）；烘焙和畫本體都用這一份
// 回傳 { v: Float32Array(×3), nr: Float32Array(×3), uv: Float32Array(×2), col: Uint8Array(×4), tr: Int32Array }
export function LitMesh(bake = false) {
    const map = new Map(), lv = [], lu = [], lc = [], ln = [];
    const tr = new Int32Array(bt.length + gt.length);
    const nbv = bv.length / 3;
    for (let pass = 0; pass < 2; pass++) {
        const sv = pass === 0 ? bv : gv, stt = pass === 0 ? bt : gt, off = pass === 0 ? 0 : bt.length;
        for (let i = 0; i < stt.length; i += 3) {
            const tri = i / 3;
            let gid;
            if (pass === 0) gid = triGrp[tri] >= 0 ? triGrp[tri] : triGrp[tri] === LM_ROOF ? 1000000 + triComp[tri] : 2000000;
            else { const ox = gOut[tri * 2], oy = gOut[tri * 2 + 1]; gid = !gDummy[tri] ? 3000000 : !bake && f(f(ox * ox) + f(oy * oy)) > 0 ? 3000001 + tri : 2000001; }
            const p0 = P3(sv, stt[i]);
            const cr = vcross(vsub(P3(sv, stt[i + 1]), p0), vsub(P3(sv, stt[i + 2]), p0)), m = vmag(cr);
            const n = m > f(1e-9) ? vdiv(vneg(cr), m) : UP;
            for (let k = 0; k < 3; k++) {
                const vi = stt[i + k];
                const key = gid * 4000000 + vi + (pass === 1 ? nbv : 0);
                let idx = map.get(key);
                if (idx === undefined) {
                    idx = lv.length / 3; map.set(key, idx);
                    const px = sv[vi * 3], py = sv[vi * 3 + 1], pz = sv[vi * 3 + 2];
                    lv.push(px, py, pz); lmUV(px, py, pz, tri, pass === 0, bake); lu.push(_u, _v); ln.push(0, 0, 0);
                    if (pass === 0) { const w = WallTone(vComp[vi]); lc.push(B8(w.x), B8(w.y), B8(w.z), 255); }
                    else {
                        const gz = Inside(px, pz) ? Ground(px, pz) : 0;
                        if (gz > HILL) lc.push(B8(f(0.07)), B8(f(0.10)), B8(f(0.06)), 0); else lc.push(B8(f(0.13)), B8(f(0.13)), B8(f(0.135)), 0);
                    }
                }
                ln[idx * 3] = f(ln[idx * 3] + n.x); ln[idx * 3 + 1] = f(ln[idx * 3 + 1] + n.y); ln[idx * 3 + 2] = f(ln[idx * 3 + 2] + n.z);
                tr[off + i + k] = idx;
            }
        }
    }
    const nr = new Float32Array(ln.length);
    for (let i = 0; i < ln.length; i += 3) {
        const a = V3(ln[i], ln[i + 1], ln[i + 2]), q = vsqr(a) > f(1e-12) ? vnorm(a) : UP;
        nr[i] = q.x; nr[i + 1] = q.y; nr[i + 2] = q.z;
    }
    return { v: Float32Array.from(lv), nr, uv: Float32Array.from(lu), col: Uint8Array.from(lc), tr };
}

// 整區所有的窗（烘焙用）：每面牆用 S 公尺的格子掃一遍，問立面，同一扇窗只記一次
// 回傳陣列，每筆 { c, t, n, hw, hh, rk, em, kind }
export function Windows(S = 0.6) {
    S = f(S);
    const seen = new Set(), list = [];
    for (let i = 0; i < bt.length; i += 3) {
        const a = P3(bv, bt[i]), b = P3(bv, bt[i + 1]), c = P3(bv, bt[i + 2]);
        const cr = vcross(vsub(b, a), vsub(c, a)), ar2 = vmag(cr);
        if (ar2 < 0.5) continue;
        const n = vdiv(vneg(cr), ar2);
        if (abs(n.y) > f(0.35)) continue;
        const comp = triComp[i / 3];
        const tx = vnorm(vcross(n, UP)), ty = vcross(n, tx), w0 = vdot(a, n);
        const ua = vdot(a, tx), va = vdot(a, ty), ub = vdot(b, tx), vb = vdot(b, ty), uc = vdot(c, tx), vc = vdot(c, ty);
        const den = f(f(f(vb - vc) * f(ua - uc)) + f(f(uc - ub) * f(va - vc)));
        if (abs(den) < f(1e-9)) continue;
        const inv = f(1 / den);
        const j0 = floor(f(mn(va, mn(vb, vc)) / S)), j1 = floor(f(mx(va, mx(vb, vc)) / S));
        const i0 = floor(f(mn(ua, mn(ub, uc)) / S)), i1 = floor(f(mx(ua, mx(ub, uc)) / S));
        if ((j1 - j0 + 1) * (i1 - i0 + 1) > 2000000) continue;
        for (let j = j0; j <= j1; j++)
            for (let k = i0; k <= i1; k++) {
                const u = f(f(k + 0.5) * S), w = f(f(j + 0.5) * S);
                const l1 = f(f(f(f(vb - vc) * f(u - uc)) + f(f(uc - ub) * f(w - vc))) * inv), l2 = f(f(f(f(vc - va) * f(u - uc)) + f(f(ua - uc) * f(w - vc))) * inv);
                if (l1 < 0 || l2 < 0 || f(l1 + l2) > 1) continue;
                const p = vadd(vadd(vmul(tx, u), vmul(ty, w)), vmul(n, w0));
                if (!Inside(p.x, p.z) || p.y < f(Ground(p.x, p.z) + f(0.1))) continue;
                const fa = Facade(p, n, comp);
                if (fa.zone !== 4) continue;
                const key = fa.keyHi * 4294967296 + fa.keyLo;
                if (seen.has(key)) continue; seen.add(key);
                list.push({ c: fa.wc, t: fa.wt, n: fa.wn, hw: fa.hw, hh: fa.hh, rk: fa.rk, em: fa.em, kind: fa.kind });
            }
    }
    return list;
}
// 每 6 m 一格：附近地面平均收到多少街燈、四組窗的光（烘焙時算好的 T21_lmavg）→ 決定曝光用
export function SetLmAvg(b) {
    if (b == null) return;
    const u = U8(b); if (u.length < 8) return;
    const d = DV(u);
    lmAx = d.getInt32(0, true); lmAy = d.getInt32(4, true);
    const a = new Float32Array(lmAx * lmAy * 5), nb = Math.min(a.length * 4, u.length - 8);
    new Uint8Array(a.buffer).set(u.subarray(8, 8 + nb));
    lmAvg = a;
    let s = 0; for (let o = 0; o < lmAx * lmAy; o++) s += f(a[o * 5] + a[o * 5 + 1]);
    LmMean = IsWin ? f(1.2336445) : f(s / (lmAx * lmAy));     // 新視窗用原本那一塊的平均當基準：同樣的光到哪裡都一樣亮
}
// 回傳 { ok, lamp, win: {x, y, z, w} }
export function StreetLum(p) {
    if (lmAvg === null) return { ok: false, lamp: 0, win: { x: 0, y: 0, z: 0, w: 0 } };
    p = inV3(p);
    const i = clamp(f(p.x / 6) | 0, 0, lmAx - 1), j = clamp(f(p.z / 6) | 0, 0, lmAy - 1), o = (j * lmAx + i) * 5;
    return { ok: true, lamp: lmAvg[o], win: { x: lmAvg[o + 1], y: lmAvg[o + 2], z: lmAvg[o + 3], w: lmAvg[o + 4] } };
}
export function LampOut(k) { return lampOut[k]; }
export function LampCount() { return lp.length / 3; }       // C# 是屬性，這裡是函式
export function LampPos(k) { return P3(lp, k); }
export function LampHeight(k) { return f(lp[k * 3 + 1] - lampBase[k]); }

// ---------------------------------------------------------------- 潑濺
// 這個點主要被哪個方向的街燈照到 → 小球的亮面朝那邊；結果放在 _lx、_ly、_lz
let _lx = 0, _ly = 0, _lz = 0, nearLamp = null, nearOf = null;      // nearLamp＝每一格 28 公尺內有哪些燈（用到才列；換一份資料就重來）
function LampsBy(c, ci, cj) {
    const L = [], rc = 5, x0 = ci * LC - 28.1, x1 = (ci + 1) * LC + 28.1, z0 = cj * LC - 28.1, z1 = (cj + 1) * LC + 28.1;         // rc＝CeilToInt(28 / LC)
    for (let y = Math.max(cj - rc, 0); y <= Math.min(cj + rc, LNY - 1); y++) for (let x = Math.max(ci - rc, 0); x <= Math.min(ci + rc, LNX - 1); x++) {
        const a = y * LNX + x; for (let q = lcStart[a]; q < lcStart[a + 1]; q++) { const k = lcItems[q] * 3; if (lp[k] > x0 && lp[k] < x1 && lp[k + 2] > z0 && lp[k + 2] < z1) L.push(k); }
    }
    return nearLamp[c] = Int32Array.from(L);
}
function LampDir(px, py, pz, nx, ny, nz) {
    const ci = clamp(f(px / LC) | 0, 0, LNX - 1), cj = clamp(f(pz / LC) | 0, 0, LNY - 1), cell = cj * LNX + ci;
    if (nearOf !== lcItems) { nearOf = lcItems; nearLamp = new Array(LNX * LNY).fill(null); }
    const near = nearLamp[cell] || LampsBy(cell, ci, cj);
    let sx = 0, sy = 0, sz = 0;
    const R2 = 784;
    for (let q = 0; q < near.length; q++) {
        const k = near[q], dx = f(lp[k] - px), dy = f(lp[k + 1] - py), dz = f(lp[k + 2] - pz), r2 = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
        if (r2 > R2 || r2 < f(1e-4)) continue;
        const inv = f(1 / f(sqrt(r2))), cs = f(f(f(f(nx * dx) + f(ny * dy)) + f(nz * dz)) * inv);
        if (cs <= f(0.02)) continue;
        const w = f(f(f(inv * cs) / f(r2 + 4)) * f(1 - f(r2 / R2)));
        sx = f(sx + f(dx * w)); sy = f(sy + f(dy * w)); sz = f(sz + f(dz * w));
    }
    if (f(f(f(sx * sx) + f(sy * sy)) + f(sz * sz)) > f(1e-12)) {
        const m = f(sqrt(f(f(f(sx * sx) + f(sy * sy)) + f(sz * sz))));
        if (m > KEPS) { _lx = f(sx / m); _ly = f(sy / m); _lz = f(sz / m); } else { _lx = 0; _ly = 0; _lz = 0; }
    } else {
        const ax = f(nx + f(0 * f(0.8))), ay = f(ny + f(0.8)), az = f(nz + f(0 * f(0.8)));
        const m = f(sqrt(f(f(f(ax * ax) + f(ay * ay)) + f(az * az))));
        if (m > KEPS) { _lx = f(ax / m); _ly = f(ay / m); _lz = f(az / m); } else { _lx = 0; _ly = 0; _lz = 0; }
    }
}
// 方向 → 0…1023（八面體展開，32 × 32 格）
function OctCode(dx, dy, dz) {
    const s = f(f(abs(dx) + abs(dy)) + abs(dz)); if (s < f(1e-6)) return 16 + 32 * 16;
    let x = f(dx / s), z = f(dz / s);
    if (dy < 0) { const ox = f(f(1 - abs(z)) * (x >= 0 ? 1 : -1)), oz = f(f(1 - abs(x)) * (z >= 0 ? 1 : -1)); x = ox; z = oz; }
    const iu = clamp(f(f(f(x * 0.5) + 0.5) * 32) | 0, 0, 31), iv = clamp(f(f(f(z * 0.5) + 0.5) * 32) | 0, 0, 31);
    return iu + 32 * iv;
}
const OCT_UP = 16 + 32 * 16 === OctCode(0, 1, 0) ? OctCode(0, 1, 0) : OctCode(0, 1, 0);

// ---- 邊緣加密：從房子的網格找出「折線」（兩個面夾角大的邊），越靠近折線點越多 ----
function EdgeInit() {
    if (egA !== null) return;
    const nv = bv.length / 3;
    const vid = new Map(), wid = new Int32Array(nv);
    for (let i = 0; i < nv; i++) {   // 位置一樣的頂點當成同一個（5 公分內）
        const kx = rnd(f(bv[i * 3] * 20)) + 100000, ky = rnd(f(bv[i * 3 + 1] * 20)) + 100000, kz = rnd(f(bv[i * 3 + 2] * 20)) + 100000;
        // C#：kx·2000003² + ky·2000003 + kz（long）。三個數都在 0…131071 時換成一樣不會撞的編號；否則用 BigInt 照算
        const key = kx >= 0 && ky >= 0 && kz >= 0 && kx < 131072 && ky < 131072 && kz < 131072 ? (kx * 131072 + ky) * 131072 + kz
            : BigInt.asIntN(64, BigInt(kx) * 2000003n * 2000003n + BigInt(ky) * 2000003n + BigInt(kz));
        let id = vid.get(key);
        if (id === undefined) { id = vid.size; vid.set(key, id); }
        wid[i] = id;
    }
    const map = new Map();
    const eN = [], eCnt = [], eFeat = [], eA = [], eB = [];
    const NV = vid.size + 1;
    for (let i = 0; i < bt.length; i += 3) {
        const a = P3(bv, bt[i]), b = P3(bv, bt[i + 1]), c = P3(bv, bt[i + 2]);
        const cr = vcross(vsub(b, a), vsub(c, a)), l = vmag(cr); if (l < f(1e-6)) continue;
        const n = vdiv(cr, l);
        for (let k = 0; k < 3; k++) {
            const i0 = bt[i + k], i1 = bt[i + (k + 1) % 3], u = wid[i0], v = wid[i1]; if (u === v) continue;
            const key = u < v ? u * NV + v : v * NV + u;
            const e = map.get(key);
            if (e === undefined) { map.set(key, eN.length); eN.push(n); eCnt.push(1); eFeat.push(false); eA.push(i0); eB.push(i1); }
            else { eCnt[e]++; if (vdot(n, eN[e]) < 0.5) eFeat[e] = true; }     // 夾角超過 60° 才算折線
        }
    }
    const A = [], D = [], L2 = [];
    for (let e = 0; e < eN.length; e++) {
        if (!(eFeat[e] || eCnt[e] === 1)) continue;
        const a = P3(bv, eA[e]), d = vsub(P3(bv, eB[e]), a), l2 = vsqr(d); if (l2 < f(f(0.05) * f(0.05))) continue;
        A.push(a.x, a.y, a.z); D.push(d.x, d.y, d.z); L2.push(l2);
    }
    const nS = L2.length;
    ENX = ceil(f(NX / EC)); ENY = ceil(f(NY / EC));
    const cnt = new Int32Array(ENX * ENY + 1);
    let start = null, items = null;
    for (let pass = 0; pass < 2; pass++) {
        for (let s = 0; s < nS; s++) {
            const ax = A[s * 3], az = A[s * 3 + 2], bx = f(ax + D[s * 3]), bz = f(az + D[s * 3 + 2]);
            const x0 = clamp(floor(f(f(mn(ax, bx) - EDGE_WMAX) / EC)), 0, ENX - 1), x1 = clamp(floor(f(f(mx(ax, bx) + EDGE_WMAX) / EC)), 0, ENX - 1);
            const z0 = clamp(floor(f(f(mn(az, bz) - EDGE_WMAX) / EC)), 0, ENY - 1), z1 = clamp(floor(f(f(mx(az, bz) + EDGE_WMAX) / EC)), 0, ENY - 1);
            if (mx(ax, bx) < -EDGE_WMAX || mx(az, bz) < -EDGE_WMAX || mn(ax, bx) > NX + EDGE_WMAX || mn(az, bz) > NY + EDGE_WMAX) continue;
            for (let z = z0; z <= z1; z++)
                for (let x = x0; x <= x1; x++) {
                    const c = z * ENX + x;
                    if (pass === 0) cnt[c + 1]++; else items[cnt[c]++] = s;
                }
        }
        if (pass === 0) {
            for (let i = 1; i < cnt.length; i++) cnt[i] += cnt[i - 1];
            start = cnt.slice(); items = new Int32Array(cnt[cnt.length - 1]);
        }
    }
    egStart = start; egItems = items;
    egD = Float32Array.from(D); egL2 = Float32Array.from(L2); nEdgeSeg = nS;
    egA = Float32Array.from(A);
}
// 離最近的折線多遠（公尺）；flat＝只算水平距離（地面上的點：離牆腳多遠）。超過 EDGE_WMAX 就回傳 EDGE_WMAX
function EdgeDist(x, y, z, flat) {
    const cx = clamp(f(x / EC) | 0, 0, ENX - 1), cz = clamp(f(z / EC) | 0, 0, ENY - 1), c = cz * ENX + cx;
    let best = 12.25;
    const A = egA, D = egD;
    for (let k = egStart[c], k1 = egStart[c + 1]; k < k1; k++) {
        const s = egItems[k], s3 = s * 3, dx = D[s3], dy = D[s3 + 1], dz = D[s3 + 2];
        const px = f(x - A[s3]), py = f(y - A[s3 + 1]), pz = f(z - A[s3 + 2]);
        let d2;
        if (flat) {
            const l2 = f(f(dx * dx) + f(dz * dz)), t = l2 > f(1e-6) ? clamp01(f(f(f(px * dx) + f(pz * dz)) / l2)) : 0;
            const ex = f(px - f(dx * t)), ez = f(pz - f(dz * t)); d2 = f(f(ex * ex) + f(ez * ez));
        } else {
            const t = clamp01(f(f(f(f(px * dx) + f(py * dy)) + f(pz * dz)) / egL2[s]));
            const ex = f(px - f(dx * t)), ey = f(py - f(dy * t)), ez = f(pz - f(dz * t)); d2 = f(f(f(ex * ex) + f(ey * ey)) + f(ez * ez));
        }
        if (d2 < best) best = d2;
    }
    return f(sqrt(best));
}

// 樹冠高度圖 T21_trees.bytes：兩個 int（NX、NY）＋每格一個 byte（×0.1 m）
export function LoadTrees(b) {
    treeH = null; if (b == null) return;
    const u = U8(b); if (u.length < 8 + NX * NY) return;
    const d = DV(u);
    if (d.getInt32(0, true) !== NX || d.getInt32(4, true) !== NY) return;
    const t = new Float32Array(NX * NY); for (let i = 0; i < t.length; i++) t[i] = f(u[8 + i] * f(0.1));
    treeH = t;
}
const TreeAt = (x, z) => (treeH !== null && Inside(x, z) ? treeH[Cell(x, z)] : 0);

// 一份潑濺的清單：每片 13 個 float（位置 3、軸 a 3、軸 b 3、e 4）＋顏色 4 個 byte
class SpList {
    constructor(cap = 4096) { this.f = new Float32Array(cap * 13); this.c = new Uint8Array(cap * 4); this.n = 0; this.cap = cap; }
    grow(need) {
        let cap = this.cap; while (cap < need) cap *= 2;
        const nf = new Float32Array(cap * 13); nf.set(this.f.subarray(0, this.n * 13)); this.f = nf;
        const nc = new Uint8Array(cap * 4); nc.set(this.c.subarray(0, this.n * 4)); this.c = nc; this.cap = cap;
    }
    add(px, py, pz, ax, ay, az, bx, by, bz, e0, e1, e2, e3, r, g, b, a) {
        if (this.n >= this.cap) this.grow(this.n + 1);
        const F = this.f, o = this.n * 13, C = this.c, q = this.n * 4;
        F[o] = px; F[o + 1] = py; F[o + 2] = pz; F[o + 3] = ax; F[o + 4] = ay; F[o + 5] = az; F[o + 6] = bx; F[o + 7] = by; F[o + 8] = bz;
        F[o + 9] = e0; F[o + 10] = e1; F[o + 11] = e2; F[o + 12] = e3;
        C[q] = r; C[q + 1] = g; C[q + 2] = b; C[q + 3] = a;
        this.n++;
    }
    copyFrom(src, i) {
        if (this.n >= this.cap) this.grow(this.n + 1);
        this.f.set(src.f.subarray(i * 13, i * 13 + 13), this.n * 13); this.c.set(src.c.subarray(i * 4, i * 4 + 4), this.n * 4); this.n++;
    }
    addAll(src) {
        if (this.n + src.n > this.cap) this.grow(this.n + src.n);
        this.f.set(src.f.subarray(0, src.n * 13), this.n * 13); this.c.set(src.c.subarray(0, src.n * 4), this.n * 4); this.n += src.n;
    }
    removeAll(pred) {       // List.RemoveAll：照順序每筆問一次
        let w = 0;
        for (let i = 0; i < this.n; i++) {
            if (pred(i)) continue;
            if (w !== i) { this.f.copyWithin(w * 13, i * 13, i * 13 + 13); this.c.copyWithin(w * 4, i * 4, i * 4 + 4); }
            w++;
        }
        this.n = w;
    }
}
// 候選點的清單：每點 9 個 float（位置 3、法線 3、間距、地面高、邊緣）＋3 個 int（是不是房子、哪一棟、哪個三角形）
class CdList {
    constructor(cap = 8192) { this.f = new Float32Array(cap * 9); this.i = new Int32Array(cap * 3); this.g = new Float32Array(cap * 2); this.feet = 0; this.n = 0; this.bare = 0; this.near = 0; this.cap = cap; }
    add(px, py, pz, nx, ny, nz, sp, gz, ef, bld, b, tri) {
        if (sp < 0.04) this.near += 1 - sp * sp * 625;
        if (this.n >= this.cap) {
            const cap = this.cap * 2;
            const nf = new Float32Array(cap * 9); nf.set(this.f.subarray(0, this.n * 9)); this.f = nf;
            const ni = new Int32Array(cap * 3); ni.set(this.i.subarray(0, this.n * 3)); this.i = ni; this.cap = cap; const ng = new Float32Array(cap * 2); ng.set(this.g.subarray(0, this.n * 2)); this.g = ng;
        }
        const F = this.f, o = this.n * 9, I = this.i, q = this.n * 3;
        F[o] = px; F[o + 1] = py; F[o + 2] = pz; F[o + 3] = nx; F[o + 4] = ny; F[o + 5] = nz; F[o + 6] = sp; F[o + 7] = gz; F[o + 8] = ef;
        I[q] = bld ? 1 : 0; I[q + 1] = b; I[q + 2] = tri;
        this.n++;
    }
    removeAll(pred) {
        let w = 0;
        for (let i = 0; i < this.n; i++) {
            if (pred(i)) continue;
            if (w !== i) { this.f.copyWithin(w * 9, i * 9, i * 9 + 9); this.i.copyWithin(w * 3, i * 3, i * 3 + 3); this.g.copyWithin(w * 2, i * 2, i * 2 + 2); }
            w++;
        }
        this.n = w;
    }
}

// 樹冠的點：每格照距離決定放幾個，大多在樹冠表面、少數在裡面；顏色＝空拍影像，越低越暗；亮度查樹腳地面的光照圖
function Trees(eye, A, H, ST = 1) {
    const l = new SpList(); if (treeH === null) return l;
    const oc = hasOrtho(), ex = eye.x, ey = eye.y, ez = eye.z;
    const SG = f(cfg.SG), TK = f(cfg.SCAN_TREE_K);
    for (let z = 0; z < NY; z++)
        for (let x = 0; x < NX; x++) {
            const h = treeH[z * NX + x]; if (h <= 0 || (ST > 1 && (x * 3 + z * 5) % ST !== 0)) continue;
            const g = hG[z * NX + x];
            const d0x = f(f(x + 0.5) - ex), d0y = f(f(g + f(h * f(0.7))) - ey), d0z = f(f(z + 0.5) - ez);
            const d = f(sqrt(f(f(f(d0x * d0x) + f(d0y * d0y)) + f(d0z * d0z)))); if (d < f(1.2)) continue;
            const dh = f(sqrt(f(f(d0x * d0x) + f(d0z * d0z))));
            const nearK = smoothStep(0, 1, inverseLerp(7, 22, dh)); if (nearK <= 0) continue;      // 站位周圍不放樹冠
            const s = Spacing(d, A), cnt = f(f(TK * nearK) / f(s * s));
            let k = cnt | 0; if (HI(x, z, 5, 93) < f(cnt - k)) k++;
            if (k > 300) k = 300;
            for (let q = 0; q < k; q++) {
                const fr = f(1 - f(f(Math.pow(HI(x, z, q, 96), f(2.2))) * f(0.85)));
                const px = f(f(x + HI(x, z, q, 94)) + f(f(HI(x, z, q, 97) - 0.5) * 0.5)), py = f(g + f(h * fr)), pz = f(f(z + HI(x, z, q, 95)) + f(f(HI(x, z, q, 98) - 0.5) * 0.5));
                let dvx = f(px - ex), dvy = f(py - ey), dvz = f(pz - ez); const dd = f(sqrt(f(f(f(dvx * dvx) + f(dvy * dvy)) + f(dvz * dvz))));
                if (dd < f(0.9) || !Inside(px, pz) || !Visible(H, ex, ey, ez, px, py, pz, f(0.3))) continue;
                dvx = f(dvx / dd); dvy = f(dvy / dd); dvz = f(dvz / dd);
                const sp = Spacing(dd, A), r = HI(x, z, q, 99), sg = f(f(SG * sp) * f(f(0.85) + f(f(f(0.45) * r) * r)));
                const ang = f(HI(x, z, q, 100) * PI), ca = f(Math.cos(ang)), sa = f(Math.sin(ang));
                // tx＝Cross(dv, up)
                let tx = f(f(dvy * 0) - f(dvz * 1)), ty = f(f(dvz * 0) - f(dvx * 0)), tz = f(f(dvx * 1) - f(dvy * 0));
                if (f(f(f(tx * tx) + f(ty * ty)) + f(tz * tz)) < f(1e-6)) { tx = 1; ty = 0; tz = 0; }
                const tm = f(sqrt(f(f(f(tx * tx) + f(ty * ty)) + f(tz * tz))));
                if (tm > KEPS) { tx = f(tx / tm); ty = f(ty / tm); tz = f(tz / tm); } else { tx = 0; ty = 0; tz = 0; }
                const ux = f(f(dvy * tz) - f(dvz * ty)), uy = f(f(dvz * tx) - f(dvx * tz)), uz = f(f(dvx * ty) - f(dvy * tx));     // ty＝Cross(dv, tx)
                const km = f(f(f(0.35) + f(f(0.95) * fr)) * f(f(0.8) + f(f(0.4) * HI(x, z, q, 101))));
                let cr, cg, cb;
                if (oc) { OrthoCol(px, pz); cr = f(_ox * km); cg = f(_oy * km); cb = f(_oz * km); } else { cr = f(f(0.07) * km); cg = f(f(0.10) * km); cb = f(f(0.06) * km); }
                lmGround(px, pz); const u0 = _u, v0 = _v;
                LampDir(px, f(g + 1), pz, 0, 1, 0);
                l.add(px, py, pz,
                    f(f(f(tx * ca) + f(ux * sa)) * sg), f(f(f(ty * ca) + f(uy * sa)) * sg), f(f(f(tz * ca) + f(uz * sa)) * sg),
                    f(f(f(ux * ca) - f(tx * sa)) * sg), f(f(f(uy * ca) - f(ty * sa)) * sg), f(f(f(uz * ca) - f(tz * sa)) * sg),
                    u0, v0, OctCode(_lx, _ly, _lz), f(f(0.4) + f(f(0.6) * fr)), B8(cr), B8(cg), B8(cb), T_DOT);
            }
        }
    return l;
}

// ---- 被擋住的先丟掉：從眼睛往四周 2048 個方向，沿著高度格走出去，記下「到這個距離為止最高的仰角（斜率）」
function Horizon(eye) {
    const H = new Float32Array(HB * HR), ex = eye.x, ey = eye.y, ez = eye.z;
    for (let b = 0; b < HB; b++) {
        const th = f(f(f(f(b + 0.5) / HB) * PI) * 2), cx = f(Math.cos(th)), cz = f(Math.sin(th));
        let m = -1e9; const o = b * HR; let inside = true;
        for (let k = 0; k < HR; k++) {
            if (inside)
                for (let h = 0; h < 2; h++) {
                    const r = k - 0.5 + h * 0.5; if (r <= 0.25) continue;
                    const x = f(ex + f(cx * r)), z = f(ez + f(cz * r));
                    if (x < 0 || z < 0 || x >= NX || z >= NY) { inside = false; break; }
                    const sl = f(f(hT[(z | 0) * NX + (x | 0)] - ey) / r);
                    if (sl > m) m = sl;
                }
            H[o + k] = m;
        }
    }
    return H;
}
function Visible(H, ex, ey, ez, px, py, pz, tol) {
    const dx = f(px - ex), dz = f(pz - ez), r2 = f(f(dx * dx) + f(dz * dz));
    if (r2 < 4) return true;
    const r = f(sqrt(r2));
    let k = f(r - EYE) | 0; if (k < 0) return true; if (k >= HR) k = HR - 1;
    const b = (f(f(f(f(Math.atan2(dz, dx)) / TAU) + 1) * HB) | 0) % HB;
    return f(f(f(py - ey) + tol) / r) >= H[b * HR + k];
}

// 0.71 把粒子排成一組一組：鏡頭看哪邊就只送那幾段給顯示卡（畫面一樣，只是看不到的不用白算）
//   一組＝離眼睛多遠 × 平常會不會飄 × 最多飄出多大的角度；組裡照方向分 32 區，區裡先照多容易飄分 5 級（0.74：手機的顯示卡一次算 16 顆，一起停得下來才省得到），再由遠到近。燈那幾種排在最後
//   「容不容易飄」h4、「飄多遠」h3 改在這裡決定（原本是著色器裡的亂數）：同一個方向的粒子照數列平均分配，每一小塊裡飄的比例跟原本一樣
//   LOOSE_*、0.0516 那些要跟著色器第 9 道（loose、sm、LA）一致
const SEC_T = [1, 2, 3, 4, 5, 6, 7].map(k => f(Math.tan(k * Math.PI / 16)));
const LOOSE_MAX = 0.73, LOOSE_FAR = 0.4, LOOSE_HOLD = 0.6, FLY = 2.84;          // 飄的速度上限（橫的）＝0.97＋1.87 × 亂流
const GRP_D = [40, 15, 0], GRP_R = [[0.12, 0.2, 0.3, 0.45, 0.65], [0.2, 0.3, 0.45, 0.65, 0.85], [0.3, 0.45, 0.65, 0.85]];   // 遠、中、近；飄出的角度（sin）分幾級
const GRP_AT = [0, 8, 16], GRP_N = 23, GRP_P = 10;                             // 每段距離：不會飄的（低、高）2 組、會飄的幾組、哪個方向都可能的 1 組
function Arrange(ord, n, LF, LCc, ex, ey, ez) {
    const hh = new Uint16Array(n * 2);
    {   // 照方向（八面體展開後的 Z 字順序）排一次，順著給數列
        const cell = new Uint16Array(n), at = new Int32Array(65537), sp = x => { x = (x | (x << 4)) & 0x0f0f; x = (x | (x << 2)) & 0x3333; return (x | (x << 1)) & 0x5555; };
        for (let i = 0; i < n; i++) {
            let x = LF[i * 13] - ex, y = LF[i * 13 + 1] - ey, z = LF[i * 13 + 2] - ez; const m = abs(x) + abs(y) + abs(z) + 1e-9; x /= m; z /= m;
            if (y < 0) { const u = (1 - abs(z)) * (x >= 0 ? 1 : -1); z = (1 - abs(x)) * (z >= 0 ? 1 : -1); x = u; }
            const c = sp(Math.min(255, ((x + 1) * 128) | 0)) | (sp(Math.min(255, ((z + 1) * 128) | 0)) << 1); cell[i] = c; at[c + 1]++;
        }
        for (let c = 0; c < 65536; c++) at[c + 1] += at[c];
        for (let i = 0; i < n; i++) { const r = at[cell[i]]++, u = 0.5 + r * 0.7548776662466927, v = 0.5 + r * 0.5698402909980532; hh[i * 2] = ((u - Math.floor(u)) * 65536) | 0; hh[i * 2 + 1] = ((v - Math.floor(v)) * 65536) | 0; }
    }
    const grp = new Uint16Array(n), NE = 5, EZ = [0.16, 0.28, 0.42, 0.58], at = new Int32Array(GRP_N * 32 * NE + 2), par = new Float32Array(GRP_N * GRP_P);
    for (let g = 0; g < GRP_N; g++) { par[g * GRP_P + 6] = 9; par[g * GRP_P + 7] = -9; par[g * GRP_P + 8] = 1e9; }
    for (let i = 0; i < n; i++) {
        const o = i * 13, t = LCc[i * 4 + 3]; let c = GRP_N * 32 * NE;
        if (t < 4 || t === T_WIN || t === T_LAMP) {
            const dx = f(LF[o] - ex), dy = LF[o + 1] - ey, dz = f(LF[o + 2] - ez), ax = abs(dx), az = abs(dz);
            let k = 0; while (k < 7 && ax > f(SEC_T[k] * az)) k++;                 // 離南北軸幾格（一格 11.25°）
            const sec = dx >= 0 ? (dz >= 0 ? k : 15 - k) : (dz < 0 ? 16 + k : 31 - k);
            const dh = Math.max(Math.hypot(dx, dz), 0.05), d0 = Math.hypot(dh, dy) * 1.03, inv = 1 / dh, dk = (0.6 + d0 * 0.015) * inv;
            const jit = 1.7 * (Math.hypot(LF[o + 3], LF[o + 4], LF[o + 5]) + Math.hypot(LF[o + 6], LF[o + 7], LF[o + 8])) * inv, sw = jit + (0.0516 + 0.0312 * d0) * inv;   // 平常的晃動＋13 份之間錯開多少
            const fr = t === T_WIN ? LF[o + 11] < 0 : t >= T_GS && LF[o + 12] < 0;             // 遠景（far.js）：著色器裡不太飄
            const h3 = hh[i * 2] / 65535, h4 = hh[i * 2 + 1] / 65535, edge = fr ? 1 : Math.floor(LF[o + 12] * 0.5 + 1e-3) / 15, la = (1.5 + 6 * h3) * dk * (fr ? 0.2 : 1);
            const fk = clamp((d0 - 45) / 155, 0, 1), loose = LOOSE_MAX + LOOSE_FAR * fk * fk * (3 - 2 * fk) - LOOSE_HOLD * edge > h4, rr = la * FLY + sw, el = Math.atan2(dy, dh);
            const b = dh >= GRP_D[0] ? 0 : dh >= GRP_D[1] ? 1 : 2, E = GRP_R[b]; let g = E.length + 2;
            if (!loose && sw < 0.12) g = el < 0.17 ? 0 : 1; else if (loose) { let q = 0; while (q < E.length && rr >= E[q]) q++; g = q + 2; }
            let z = 0; while (z < NE - 1 && h4 + LOOSE_HOLD * edge >= EZ[z]) z++;
            g += GRP_AT[b]; c = (g * 32 + sec) * NE + z;
            const p = g * GRP_P, M = (j, v) => { if (v > par[p + j]) par[p + j] = v; };
            if (loose) par[p] = 1; M(1, sw); M(2, la); M(3, dk); M(4, (0.5 + 0.03 * d0) * 1.26 * inv); M(5, inv); if (el < par[p + 6]) par[p + 6] = el; if (el > par[p + 7]) par[p + 7] = el; if (d0 < par[p + 8]) par[p + 8] = d0; M(9, d0);
        }
        grp[i] = c; at[c + 1]++;
    }
    for (let c = 0; c <= GRP_N * 32 * NE; c++) at[c + 1] += at[c];
    const off = new Int32Array(GRP_N * 32 + 1); for (let c = 0; c <= GRP_N * 32; c++) off[c] = at[c * NE];
    const out = new Int32Array(n), h = new Uint16Array(n * 2);
    for (let s = 0; s < n; s++) { const i = ord[s], q = at[grp[i]]++; out[q] = i; h[q * 2] = hh[i * 2]; h[q * 2 + 1] = hh[i * 2 + 1]; }
    ord.set(out);
    return { nPt: off[GRP_N * 32], h, seg: { n: GRP_N, off, par } };                // off[組 × 32＋區]＝從第幾顆開始；par＝每組 10 個上限（見 app.js 的 cloudRanges）
}

// 路燈的光暈（0.72）：一顆一顆的點圍成一團，越靠近燈越密、越亮（以前是一片揉開的光圈）。這些點是另外加的，不佔原本粒子的份額
//   e＝燈的種類、亮度、離燈多遠（1＝亮度 100% 時光暈的邊；亮度調高會往外長，最多兩倍大）、0。兩條軸跟燈的方向垂直 → 13 份之間錯開時離燈一樣遠
function LampDots(k, px, py, pz, ex, ey, ez, list) {
    const dx = f(px - ex), dy = f(py - ey), dz = f(pz - ez), d2 = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)), d = f(sqrt(d2));
    const R = f(f(f(1.1) + f(f(0.006) * d)) * f(sqrt(mn(lb[k], 2.5)))), n = clamp(rnd(f(52000 / d2)), 16, 520), core = n * 0.3;
    for (let i = 0; i < n; i++) {
        const u = HI(k, i, 91, 1), y = f(f(HI(k, i, 91, 2) * 2) - 1), a = f(HI(k, i, 91, 3) * TAU), h = f(sqrt(mx(f(1 - f(y * y)), 0))), x = f(f(Math.cos(a)) * h), z = f(f(Math.sin(a)) * h);
        const q = i < core ? f(f(0.03) + f(f(0.11) * u)) : f(f(0.14) + f(f(1.86) * f(u * u))), r = f(q * R), w = f(r * f(0.3));
        const c = f(Math.cos(a)), s = f(Math.sin(a));                               // 軸 1＝水平的切線、軸 2＝往上的切線
        list.add(f(px + f(x * r)), f(py + f(y * r)), f(pz + f(z * r)), f(f(-s) * w), 0, f(c * w), f(f(-y * c) * w), f(h * w), f(f(-y * s) * w), lk[k], lb[k], q, 0, 0, 0, 0, T_LAMP);
    }
    return n;
}
// C# 的 Built：vbuf＝頂點資料（每個頂點 40 bytes，跟 Unity 的頂點緩衝區一模一樣）、idx＝索引、n＝潑濺數（每片 4 個頂點）、
//   A＝間距係數
// 站在 eye（真實座標）看出去：表面的點（看得到的才留，越遠越疏）＋樹＋燈＋往上竄的光
// 從眼睛看這塊地面，中間有沒有樹冠擋著（每 2 公尺看一格；樹冠＝樹高的四成以上）
function Behind(px, pz, ex, ez) {
    const dx = f(px - ex), dz = f(pz - ez), r = f(sqrt(f(f(dx * dx) + f(dz * dz)))), m = f(f(Ground(px, pz) - bareY) / r);
    for (let t = 7; t < r; t += 2) {
        const x = floor(f(ex + f(f(dx / r) * t))), z = floor(f(ez + f(f(dz / r) * t))); if (x < 0 || z < 0 || x >= NX || z >= NY) return false;
        const h = treeH[z * NX + x]; if (h <= 0) continue;
        const y = f(f(bareY + f(m * t)) - hG[z * NX + x]); if (y > f(h * f(0.4)) && y < h) return true;
    }
    return false;
}
// 照片裡哪裡是天空：256×128、從下往上排、0…255。先抹開約 1 度，給著色器把樹的邊散成點用
export function PanoSky(panoPix) {
    const p = normPano(panoPix), w = p.mw, h = p.mh; let a = new Float32Array(w * h), b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = p.mask[((p.flip ? h - 1 - y : y) * w + x) * p.ms] > 200 ? 1 : 0;
    for (let k = 0; k < 2; k++) {
        for (let y = 0; y < h; y++) {      // 橫的：離地平線越遠，一格的角度越小，抹的格數要多一點
            const R = Math.min(24, Math.round(1 / Math.max(Math.cos(((y + 0.5) / h - 0.5) * Math.PI), 0.05))), o = y * w; let s = 0;
            for (let x = -R; x <= R; x++) s += a[o + (x + w) % w];
            for (let x = 0; x < w; x++) { b[o + x] = s / (2 * R + 1); s += a[o + (x + R + 1) % w] - a[o + (x - R + w) % w]; }
        }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let q = -1; q <= 1; q++) s += b[Math.min(Math.max(y + q, 0), h - 1) * w + x]; a[y * w + x] = s / 3; }
    }
    const o = new Uint8Array(256 * 128), sx = w / 256, sy = h / 128;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) { let s = 0; for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) s += a[(y * sy + j) * w + x * sx + i]; o[y * 256 + x] = Math.min(255, s / (sx * sy) * 255 + 0.5) | 0; }
    return o;
}
export function BuildData(eye, budget = BUDGET, panoPix = null, inst = false) {      // inst＝直接寫成網頁要的「一顆一筆」（40 bytes：中心 3f、軸 a 3h、軸 b 3h、e 4h、顏色＋種類 4 bytes、飄多遠＋容不容易飄 2 個 16 位元）；不然是 Unity 的頂點（跟 App 對答案用）
    const t0 = now();
    eye = inV3(eye);
    const pano = normPano(panoPix);
    curPano = pano; nPhoto = 0; nOrtho = 0; bareY = pano !== null && treeH !== null && FarOn() && Ground(eye.x, eye.z) > HILLTOP ? eye.y : null;
    const SCAN = cfg.SCAN;
    if (SCAN && cfg.EDGE_K > 0) EdgeInit();
    const H = Horizon(eye);
    const tH = Math.round(now() - t0);
    const ex = eye.x, ey = eye.y, ez = eye.z;
    const gsOn = gsN > 0 && Hz(ex, ez, GsSpot) < f(GsR * f(0.85));
    const gsCut = f(GsR * f(0.9));
    if (gsOn) budget = Math.max(60000, budget - gsN);
    const most = f(budget * f(1.1)), treeMax = f(budget * f(0.4));      // 每個地點都排到滿：budget…budget × 1.1；樹最多佔四成
    const want = f(f(1.05) * budget);
    let A = f(0.0118), cd = null, trees = null, nD = 0, nT = 0, free = 0;       // free＝補在腳邊、樹底下的地面（Bare）：另外加，不從總數裡扣（最多 5%）
    const lay = ST => {                     // 用間距 A 排一次，回傳有幾顆（ST＞1：只排 1/ST，乘回來當估計）
        cd = new CdList(ST > 1 ? budget >> 2 : budget + (budget >> 1));
        const r0 = new NetRandom(20261215);
        Collect(bv, bt, true, eye, A, H, r0, cd, ST);
        feetR = 0; Feet(eye, A, H, cd, ST); Collect(gv, gt, false, eye, A, H, r0, cd, ST);
        if (gsOn) { const F = cd.f; cd.removeAll((i) => Hz(F[i * 9], F[i * 9 + 2], GsSpot) < gsCut); }
        trees = SCAN ? Trees(eye, A, H, ST) : null;
        if (gsOn && trees !== null) { const F = trees.f; trees.removeAll((i) => Hz(F[i * 13], F[i * 13 + 2], GsSpot) < gsCut); }
        free = Math.min(cd.bare * ST, budget * 0.05) + Math.min(cd.near * ST, budget * 0.25); nD = cd.n * ST - free; nT = trees !== null ? trees.n * ST : 0;
        const cap = Math.max(treeMax, f(want - nD));      // 樹林深處看得到的房子和地面太少：剩下的份額給樹，總數還是滿的
        if (ST === 1 && nT > cap) {
            const kt = f(cap / trees.n); let ti = 0;
            trees.removeAll(() => HI(ti++, 7, 3, 102) > kt);
        }
        return nD + Math.min(nT, cap);
    };
    // 顆數跟間距的平方成反比。樹超過四成的地方（山上）樹的顆數是固定的，不會再跟著變密 → 只照房子和地面去算，才能一次排到滿
    const fit = () => { const full = nT * want > treeMax * (nD + nT); A = clamp(f(A * f(sqrt(f(full ? nD / f(want - treeMax) : (nD + nT) / want)))), full ? f(0.005) : f(0.0025), f(0.05)); };
    lay(8); fit(); lay(8); fit();           // 先估兩次要多密（各只排八分之一，很快），通常接著排一次就剛好
    for (let it = 0; it < 3; it++) {
        const tot = lay(1);
        if ((tot >= budget && tot <= most) || it === 2) break;
        fit();
    }
    const nTree = trees !== null ? trees.n : 0;
    const nCand = cd.n + nTree;
    const rng = new NetRandom(7);
    const list = new SpList(budget + 40000);
    seenWin.clear(); winGlow = new SpList(1024); dbgGf = 0;
    const keep = mn(1, f(f(most + free) / Math.max(nCand, 1)));
    for (let i = 0; i < cd.n; i++)
        if (keep >= 1 || rng.NextDouble() < keep) Dot(cd, i, eye, rng, list);
    const nDot = list.n;
    if (trees !== null) for (let i = 0; i < trees.n; i++) if (keep >= 1 || rng.NextDouble() < keep) list.copyFrom(trees, i);
    const nGlow = winGlow.n; list.addAll(winGlow);
    { const rks = []; for (let i = 0; i < winGlow.n; i++) if (winGlow.f[i * 13 + 11] === 1) rks.push(winGlow.f[i * 13 + 12]); WinRk = Float32Array.from(rks); }
    // 真實照片的高斯：眼睛不動、只會轉頭 → 每顆投影到「垂直視線的平面」上的兩個軸是固定的，先算好
    let nGs = 0;
    if (gsOn)
        for (let k = 0; k < gsN; k++) {
            const p = P3(gsP, k); let r = vsub(p, eye); const d = vmag(r);
            if (d < f(0.3)) continue;
            r = vdiv(r, d);
            let u = vcross(r, UP); if (vsqr(u) < f(1e-6)) u = vcross(r, RIGHT); u = vnorm(u);
            const w = vcross(r, u);
            const o = k * 6, xx = gsC[o], xy = gsC[o + 1], xz = gsC[o + 2], yy = gsC[o + 3], yz = gsC[o + 4], zz = gsC[o + 5];
            const m3 = (a, b, c, v) => f(f(f(a * v.x) + f(b * v.y)) + f(c * v.z));
            const Su = V3(m3(xx, xy, xz, u), m3(xy, yy, yz, u), m3(xz, yz, zz, u));
            const Sw = V3(m3(xx, xy, xz, w), m3(xy, yy, yz, w), m3(xz, yz, zz, w));
            const a = vdot(u, Su), bb = vdot(u, Sw), c = vdot(w, Sw);
            const tr = f(f(a + c) * 0.5), disc = f(sqrt(mx(f(f(tr * tr) - f(f(a * c) - f(bb * bb))), 0)));
            const l1 = f(tr + disc), l2 = mx(f(tr - disc), f(1e-8));
            let e1x, e1y;
            if (abs(bb) > f(1e-12)) { e1x = f(l1 - c); e1y = bb; const em = f(sqrt(f(f(e1x * e1x) + f(e1y * e1y)))); if (em > KEPS) { e1x = f(e1x / em); e1y = f(e1y / em); } else { e1x = 0; e1y = 0; } }
            else if (a >= c) { e1x = 1; e1y = 0; } else { e1x = 0; e1y = 1; }
            const ax = vmul(vadd(vmul(u, e1x), vmul(w, e1y)), f(sqrt(l1)));
            const ay = vmul(vadd(vmul(u, -e1y), vmul(w, e1x)), f(sqrt(l2)));
            const L = LightAt(vsub(p, vmul(r, f(0.05))), vneg(r));
            list.add(p.x, p.y, p.z, ax.x, ax.y, ax.z, ay.x, ay.y, ay.z, L.x, L.y, L.z, f(gsCol[k * 4 + 3] / 255), LIN[gsCol[k * 4]], LIN[gsCol[k * 4 + 1]], LIN[gsCol[k * 4 + 2]], T_GS);
            nGs++;
        }
    // 照片補景：照片上不是天空、但模型在那個方向什麼都沒有（樹、電線桿、比模型高的房子、模型範圍外的遠景）→ 直接在那個方向放粒子，顏色取自照片
    let nShell = 0;
    if (pano !== null && cfg.SHELL) {
        const SG = f(cfg.SG), S_NEAR = f(cfg.SHELL_NEAR), S_FAR = f(cfg.SHELL_FAR), S_H = f(cfg.SHELL_H), S_MAXL = f(cfg.SHELL_MAXL), S_PALE = f(cfg.SHELL_PALE);
        const pitchA = f(f(1.0746) * A), rowA = f(f(0.8660) * pitchA);
        const j0 = floor(f(f(-35 * Deg2Rad) / rowA)), j1 = ceil(f(f(86 * Deg2Rad) / rowA));
        for (let j = j0; j <= j1; j++) {
            const el0 = f(f(j + 0.5) * rowA), cel = f(Math.cos(el0)); if (cel < f(0.05)) continue;
            const na = Math.max(1, rnd(f(f(TAU * cel) / pitchA))), stepAz = f(TAU / na);
            for (let k = 0; k < na; k++) {
                let az = f(f(f(f(k + ((j & 1) !== 0 ? 0.5 : 0)) + 0.5) + f(f(HI(k, j, 77, 1) - 0.5) * f(0.56))) * stepAz); az = f(az - f(f(floor(f(az / TAU))) * TAU));
                const el = f(el0 + f(f(f(HI(k, j, 77, 2) - 0.5) * f(0.56)) * rowA));
                const ce = mx(f(Math.cos(el)), f(0.02)), se = f(Math.sin(el)), cx = f(Math.cos(az)), cz = f(Math.sin(az));
                const b = Math.min(f(f(az / TAU) * HB) | 0, HB - 1), o = b * HR;
                const hmax = H[o + HR - 1];
                if (f(se / ce) <= f(hmax + f(0.004))) continue;                            // 模型在這個方向有東西
                const dx = f(cx * ce), dy = se, dz = f(cz * ce);
                if (PanoCol(pano, dx, dy, dz, true) !== 0) continue;           // 照片上是天空或拍照的車：不放
                let pcx = _pcx, pcy = _pcy, pcz = _pcz;
                let lo = 0, hi = HR - 1; const hthr = f(hmax - f(1e-4));
                while (lo < hi) { const mid = (lo + hi) >> 1; if (H[o + mid] >= hthr) hi = mid; else lo = mid + 1; }
                const h3 = HI(k, j, 77, 3);
                const dist = f(clamp(f(lo / ce), S_NEAR, S_FAR) * f(f(0.72) + f(f(0.6) * h3)));     // 前後錯開
                const px = f(ex + f(dx * dist)), py = f(ey + f(dy * dist)), pz = f(ez + f(dz * dist));
                const sp = Spacing(dist, A), r = h3, sg = f(f(SG * sp) * f(f(0.85) + f(f(f(0.45) * r) * r)));
                const ang = f(HI(k, j, 77, 4) * PI), ca = f(Math.cos(ang)), sa = f(Math.sin(ang)), ell = f(1 + f(f(0.3) * HI(k, j, 77, 5)));
                const tx = cz, ty = 0, tz = -cx;
                const ux = f(f(dy * tz) - f(dz * ty)), uy = f(f(dz * tx) - f(dx * tz)), uz = f(f(dx * ty) - f(dy * tx));     // ty＝Cross(dir, tx)
                lmGround(px, pz); const u0 = _u, v0 = _v;
                const fx = clamp(px, 0, NX - 1), fz = clamp(pz, 0, NY - 1), fy = f(Ground(fx, fz) + 1);
                const plum = f(f(f(pcx * f(0.2126)) + f(pcy * f(0.7152))) + f(pcz * f(0.0722))), pmx = mx(pcx, mx(pcy, pcz)), pmn = mn(pcx, mn(pcy, pcz));
                if (plum > S_PALE && f(pmx - pmn) < f(f(0.22) * pmx)) continue;          // 又亮又沒顏色＝雲、霧、過曝的牆：不補
                if (plum > S_MAXL) { const q = f(S_MAXL / plum); pcx = f(pcx * q); pcy = f(pcy * q); pcz = f(pcz * q); }   // 照片上過曝的地方：封頂
                const hh = f(mx(f(py - fy), 0) / S_H), q2 = f(1 / f(1 + f(hh * hh))); pcx = f(pcx * q2); pcy = f(pcy * q2); pcz = f(pcz * q2);      // 越高越暗
                const s1 = f(sg * ell), s2 = f(sg / ell);
                LampDir(fx, fy, fz, 0, 1, 0);
                list.add(px, py, pz,
                    f(f(f(tx * ca) + f(ux * sa)) * s1), f(f(f(ty * ca) + f(uy * sa)) * s1), f(f(f(tz * ca) + f(uz * sa)) * s1),
                    f(f(f(ux * ca) - f(tx * sa)) * s2), f(f(f(uy * ca) - f(ty * sa)) * s2), f(f(f(uz * ca) - f(tz * sa)) * s2),
                    u0, v0, OctCode(_lx, _ly, _lz), f(0.6), B8(pcx), B8(pcy), B8(pcz), T_DOT);
                nShell++;
            }
        }
    }
    // 燈：看得到的才畫芯＋光暈；往上竄的光：頂端看得到就畫
    let nLight = 0, nStreak = 0, nLampDot = 0;
    const nLamp = lp.length / 3, octUp = OctCode(0, 1, 0);
    for (let k = 0; k < nLamp; k++) {
        const px = lp[k * 3], py = lp[k * 3 + 1], pz = lp[k * 3 + 2];
        { const ax = f(px - ex), ay = f(py - ey), az = f(pz - ez); if (f(f(f(ax * ax) + f(ay * ay)) + f(az * az)) < 0.25) continue; }
        const e0 = lk[k], e1 = lb[k], e3 = lph[k];
        if (Visible(H, ex, ey, ez, px, py, pz, f(0.6))) {
            nLampDot += LampDots(k, px, py, pz, ex, ey, ez, list);
            nLight++;
        }
        // 燈桿：從地面到燈，一節一節細長的深色潑濺（朝著眼睛）
        {
            const hvx = f(px - ex), hvz = f(pz - ez), hl = f(sqrt(f(f(f(hvx * hvx) + 0) + f(hvz * hvz))));
            if (hl > 0.5) {
                const sdx = f(hvz / hl), sdy = f(0 / hl), sdz = f(-hvx / hl), bkx = f(-hvx / hl), bkz = f(-hvz / hl);
                const y0 = lampBase[k], top = f(py - f(0.15));
                for (let y = f(y0 + f(0.3)); y < top; y = f(y + f(0.55))) {
                    if (!Visible(H, ex, ey, ez, px, y, pz, f(0.3))) continue;
                    lmGround(f(px + f(bkx * 1.5)), f(pz + f(bkz * 1.5)));      // 燈桿：跟它腳邊的地面一樣亮
                    list.add(px, y, pz, f(0 * f(0.42)), f(0.42), f(0 * f(0.42)), f(sdx * f(0.055)), f(sdy * f(0.055)), f(sdz * f(0.055)), _u, _v, octUp, f(0.6), 22, 22, 24, T_DOT);
                }
            }
        }
        const u = rng.NextDouble();
        const ns = u < 0.5 ? 1 : (u < 0.75 ? 2 : 0);
        for (let s = 0; s < ns; s++) {
            const r = f(rng.NextDouble());
            const L = f(f(f(5 + f(f(26 * r) * r)) * f(f(0.6) + f(f(0.4) * mn(lb[k], 2)))) * (lk[k] === 2 ? f(1.8) : 1));
            const wdt = f(f(0.7) + f(1.5 * f(rng.NextDouble())));          // 寬度用像素（細線）
            const ox = f(f(f(rng.NextDouble()) - 0.5) * f(1.2)), oz = f(f(f(rng.NextDouble()) - 0.5) * f(1.2));
            const bx = f(px + ox), by = f(py + 0), bz = f(pz + oz);
            const L5 = f(L * f(0.55));
            if (!Visible(H, ex, ey, ez, f(bx + f(0 * L5)), f(by + f(1 * L5)), f(bz + f(0 * L5)), f(0.3)) && !Visible(H, ex, ey, ez, bx, by, bz, f(0.6))) continue;
            list.add(bx, by, bz, L, wdt, f(rng.NextDouble()), 0, 0, 0, e0, e1, 0, e3, 0, 0, 0, T_STREAK);
            nStreak++;
        }
    }
    // 遠景（0.78）：視窗外面的山、房子、馬路、路燈。另外加的，不佔原本粒子的份額
    const nBase = list.n, tF = now(), sky2 = bareY !== null ? PanoSky(panoPix) : null, fa = FarOn() ? FarPoints(eye, orgX, orgZ, NX, NY, H, HR, A, cfg.SG, list, pano !== null, sky2, pano !== null ? pano.p.yaw : 0) : null, tFar = Math.round(now() - tF);
    const n = list.n, LF = list.f, LCc = list.c;
    // 平均重疊幾層（整圈 360° 平均）→ 估手機要填多少像素（只寫在 info 裡）
    let cover = 0;
    if (!inst) for (let i = 0; i < nDot; i++) {
        const o = i * 13, dx = f(LF[o] - ex), dy = f(LF[o + 1] - ey), dz = f(LF[o + 2] - ez), d2 = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
        const ax = LF[o + 3], ay = LF[o + 4], az = LF[o + 5], bx = LF[o + 6], by = LF[o + 7], bz = LF[o + 8];
        const nx = f(f(ay * bz) - f(az * by)), ny = f(f(az * bx) - f(ax * bz)), nz = f(f(ax * by) - f(ay * bx)), ar = f(sqrt(f(f(f(nx * nx) + f(ny * ny)) + f(nz * nz))));
        if (d2 > f(1e-4) && ar > f(1e-12)) cover += 16.0 * abs(f(f(f(nx * dx) + f(ny * dy)) + f(nz * dz))) / f(f(sqrt(d2)) * d2);
    }
    cover /= 4.0 * Math.PI;
    const key = new Float32Array(n), ord = new Int32Array(n);
    for (let i = 0; i < n; i++) {   // 由遠到近畫；亮窗照出來的那片光排在同一面牆的點後面（當成近一點），才不會被牆點蓋掉
        const o = i * 13, dx = f(LF[o] - ex), dy = f(LF[o + 1] - ey), dz = f(LF[o + 2] - ez);
        let dd = f(sqrt(f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz))));
        if (LCc[i * 4 + 3] === T_WGLOW) { const ax = LF[o + 3], ay = LF[o + 4], az = LF[o + 5]; dd = mx(f(f(dd - f(sqrt(f(f(f(ax * ax) + f(ay * ay)) + f(az * az))))) - f(0.6)), 0); }
        key[i] = f(-dd * dd); ord[i] = i;
    }
    sortKeysItems(key, ord);
    const arr = Arrange(ord, n, LF, LCc, ex, ey, ez);
    const st = { nGs, nDot, nTree, nCand, nGlow, nLight, nLampDot, nStreak, nPhoto, nShell, nOrtho, nEdgeSeg, cover, horizonMs: tH }; if (inst) { const B = Pack(ord, n, LF, LCc, arr.h, ex, ey, ez); curPano = null; return { inst: B, n, nPt: arr.nPt, seg: arr.seg, eye, A, edge: fa ? fa.edge : null, sky2, stats: { ...st, ms: Math.round(now() - t0) }, info: '粒子 ' + n + '（樹 ' + nTree + '、遠景 ' + (n - nBase) + '）、間距係數 ' + A.toFixed(4) + '、' + Math.round(now() - t0) + ' ms' }; }
    const vbuf = new ArrayBuffer(n * 4 * 40), vf = new Float32Array(vbuf), vu = new Uint16Array(vbuf), vb = new Uint8Array(vbuf);
    const idx = new Uint32Array(n * 6);
    const P1 = Half(1), M1 = Half(-1);
    for (let s = 0; s < n; s++) {
        const q = ord[s], o13 = q * 13, c4 = q * 4;
        const px = f(LF[o13] - ex), py = f(LF[o13 + 1] - ey), pz = f(LF[o13 + 2] - ez);
        const a0 = Half(LF[o13 + 3]), a1 = Half(LF[o13 + 4]), a2 = Half(LF[o13 + 5]), b0 = Half(LF[o13 + 6]), b1 = Half(LF[o13 + 7]), b2 = Half(LF[o13 + 8]);
        const e0 = Half(LF[o13 + 9]), e1 = Half(LF[o13 + 10]), e2 = Half(LF[o13 + 11]), e3 = Half(LF[o13 + 12]);
        const cr = LCc[c4], cg = LCc[c4 + 1], cb = LCc[c4 + 2], ca = LCc[c4 + 3];
        const o = s * 4;
        for (let c = 0; c < 4; c++) {
            const fo = (o + c) * 10, uo = (o + c) * 20, bo = (o + c) * 40;
            vf[fo] = px; vf[fo + 1] = py; vf[fo + 2] = pz;
            vb[bo + 12] = cr; vb[bo + 13] = cg; vb[bo + 14] = cb; vb[bo + 15] = ca;
            vu[uo + 8] = a0; vu[uo + 9] = a1; vu[uo + 10] = a2; vu[uo + 11] = c === 1 || c === 2 ? P1 : M1;
            vu[uo + 12] = b0; vu[uo + 13] = b1; vu[uo + 14] = b2; vu[uo + 15] = c >= 2 ? P1 : M1;
            vu[uo + 16] = e0; vu[uo + 17] = e1; vu[uo + 18] = e2; vu[uo + 19] = e3;
        }
        const ix = s * 6;
        idx[ix] = o; idx[ix + 1] = o + 1; idx[ix + 2] = o + 2; idx[ix + 3] = o; idx[ix + 4] = o + 2; idx[ix + 5] = o + 3;
    }
    curPano = null;
    return {
        vbuf, idx, n, nPt: arr.nPt, h: arr.h, seg: arr.seg, eye, A, edge: fa ? fa.edge : null, sky2,
        stats: { ...st, ms: Math.round(now() - t0) },
        info: (fa ? '遠景 ' + (n - nBase) + '（面 ' + fa.nSurf + '、窗 ' + fa.nWin + '／' + fa.nWinAll + '、路燈 ' + fa.nLamp + '、' + tFar + ' ms）、' : '') + '潑濺 ' + n + '（真實 3DGS ' + nGs + '、點 ' + nDot + '、樹 ' + nTree + '／候選 ' + nCand + '、亮窗的光 ' + nGlow + '、燈 ' + nLight + '（光暈 ' + nLampDot + ' 顆）、往上的光 ' + nStreak
            + (pano !== null ? '、取到照片顏色 ' + nPhoto + '、照片補景 ' + nShell + '、空拍影像上色 ' + nOrtho : '') + '、折線 ' + nEdgeSeg + ' 段）間距係數 ' + A.toFixed(4) + '、整圈平均重疊 ' + cover.toFixed(2) + ' 層' + '、地平線 ' + tH + ' ms、共 ' + Math.round(now() - t0) + ' ms',
    };
}

// 一顆一筆（網頁用）
function Pack(ord, n, L, C, h, ex, ey, ez) {
    const buf = new ArrayBuffer(n * 40), F = new Float32Array(buf), W = new Uint16Array(buf), B = new Uint8Array(buf);
    for (let s = 0; s < n; s++) {
        const q = ord[s], o = q * 13, c = q * 4, a = s * 10, w = s * 20, b = s * 40;
        F[a] = f(L[o] - ex); F[a + 1] = f(L[o + 1] - ey); F[a + 2] = f(L[o + 2] - ez);
        for (let k = 0; k < 10; k++) W[w + 6 + k] = Half(L[o + 3 + k]);
        B[b + 32] = C[c]; B[b + 33] = C[c + 1]; B[b + 34] = C[c + 2]; B[b + 35] = C[c + 3]; W[w + 18] = h[s * 2]; W[w + 19] = h[s * 2 + 1];
    }
    return buf;
}

// 頂點配置（跟 Unity 的 Mesh 一樣；對應 DzStreet.shader 的 a2v）：
//   POSITION  float32×3  潑濺中心 − 眼睛（一片 4 個頂點都一樣）
//   COLOR     unorm8×4   rgb＝底色（線性 0–255）或亮窗的燈色、a＝種類（0 點、3 真實高斯、4 燈芯、5 光暈、6 往上的光、7 亮窗、8 亮窗照出來的光）
//   TEXCOORD0 half×4     xyz＝軸 a、w＝角落（−1／+1）
//   TEXCOORD1 half×4     xyz＝軸 b、w＝角落（−1／+1）
//   TEXCOORD2 half×4     e（點：光照圖 uv、燈的方向編碼、面的亮暗＋2×邊緣級數；燈：種類、亮度、0、相位；亮窗：種類、亮度、面的亮暗、順位）
// 回傳：
//   attrs：分開的陣列。POSITION Float32Array、COLOR Uint8Array（0–255，綁定時 normalized）、TEXCOORD0–2 Float32Array（half 解回來的值，跟顯示卡看到的一樣）
//   interleaved：原本那一塊交錯的頂點資料（40 bytes／頂點；TEXCOORD 是 half），想直接用 gl.HALF_FLOAT 綁就用這個（不用多佔記憶體）
//   opts.split＝false：不產生 attrs（只要 interleaved）
export const SPLAT_LAYOUT = Object.freeze({
    stride: 40,
    POSITION: Object.freeze({ offset: 0, size: 3, type: 'FLOAT', normalized: false }),
    COLOR: Object.freeze({ offset: 12, size: 4, type: 'UNSIGNED_BYTE', normalized: true }),
    TEXCOORD0: Object.freeze({ offset: 16, size: 4, type: 'HALF_FLOAT', normalized: false }),
    TEXCOORD1: Object.freeze({ offset: 24, size: 4, type: 'HALF_FLOAT', normalized: false }),
    TEXCOORD2: Object.freeze({ offset: 32, size: 4, type: 'HALF_FLOAT', normalized: false }),
});
export function ToMesh(b, opts = null) {
    const nv = b.n * 4;
    const res = {
        attrs: null,
        sizes: { POSITION: 3, COLOR: 4, TEXCOORD0: 4, TEXCOORD1: 4, TEXCOORD2: 4 },
        types: { POSITION: 'float32', COLOR: 'unorm8', TEXCOORD0: 'float16', TEXCOORD1: 'float16', TEXCOORD2: 'float16' },
        vertexCount: nv,
        index: b.idx,
        submeshes: [{ start: 0, count: b.idx.length }],
        spacing: b.A, eye: b.eye, info: b.info,
        bounds: { center: V3(0, 0, 0), size: V3(4000, 4000, 4000) },
        interleaved: { buffer: b.vbuf, layout: SPLAT_LAYOUT },
    };
    if (opts && opts.split === false) return res;
    const h2f = halfTable();
    const vf = new Float32Array(b.vbuf), vu = new Uint16Array(b.vbuf), vb = new Uint8Array(b.vbuf);
    const P = new Float32Array(nv * 3), C = new Uint8Array(nv * 4), T0 = new Float32Array(nv * 4), T1 = new Float32Array(nv * 4), T2 = new Float32Array(nv * 4);
    for (let i = 0; i < nv; i++) {
        const fo = i * 10, uo = i * 20, bo = i * 40, i3 = i * 3, i4 = i * 4;
        P[i3] = vf[fo]; P[i3 + 1] = vf[fo + 1]; P[i3 + 2] = vf[fo + 2];
        C[i4] = vb[bo + 12]; C[i4 + 1] = vb[bo + 13]; C[i4 + 2] = vb[bo + 14]; C[i4 + 3] = vb[bo + 15];
        T0[i4] = h2f[vu[uo + 8]]; T0[i4 + 1] = h2f[vu[uo + 9]]; T0[i4 + 2] = h2f[vu[uo + 10]]; T0[i4 + 3] = h2f[vu[uo + 11]];
        T1[i4] = h2f[vu[uo + 12]]; T1[i4 + 1] = h2f[vu[uo + 13]]; T1[i4 + 2] = h2f[vu[uo + 14]]; T1[i4 + 3] = h2f[vu[uo + 15]];
        T2[i4] = h2f[vu[uo + 16]]; T2[i4 + 1] = h2f[vu[uo + 17]]; T2[i4 + 2] = h2f[vu[uo + 18]]; T2[i4 + 3] = h2f[vu[uo + 19]];
    }
    res.attrs = { POSITION: P, COLOR: C, TEXCOORD0: T0, TEXCOORD1: T1, TEXCOORD2: T2 };
    return res;
}

// 房子＋地面的實心網格（真實座標）：畫成很暗的本體，擋住後面的星星，也讓被擋住的點畫不出來
//   POSITION float32×3、COLOR unorm8×4（房子：那一棟牆的顏色，alpha 255；地面：柏油或山坡，alpha 0）、TEXCOORD0 float32×2（光照圖上的位置）
//   （C# 的 WorldMesh 沒有設法線；要法線的話用 LitMesh().nr）
export function WorldMesh() {
    const m = LitMesh(false);
    return {
        attrs: { POSITION: m.v, COLOR: m.col, TEXCOORD0: m.uv },
        sizes: { POSITION: 3, COLOR: 4, TEXCOORD0: 2 },
        types: { POSITION: 'float32', COLOR: 'unorm8', TEXCOORD0: 'float32' },
        vertexCount: m.v.length / 3,
        index: new Uint32Array(m.tr.buffer, m.tr.byteOffset, m.tr.length),
        submeshes: [{ start: 0, count: m.tr.length }],
        bounds: { center: V3(NX * 0.5, 0, NY * 0.5), size: V3(NX + 200, 400, NY + 200) },
    };
}

const B8 = (x) => clamp(f(x * 255), 0, 255) | 0;
const Spacing = (d, A) => clamp(f(d * A), f(0.012), 12);

// 表面取樣：背面丟掉 → 三角形切到「每一小塊離眼睛的距離差不多」→ 每一小塊在它的平面上排蜂巢格（格距＝那個距離的間距）、每格抖一點
const _st = new Float32Array(9 * 8200);
let _t0 = 0, _t1 = 0, _t2 = 0, _t3 = 0, _t4 = 0, _t5 = 0;     // tangents 的結果：tx、ty
function tangents(nx, ny, nz) {
    // tx＝Cross(n, |n.y| < 0.9 ? up : right).normalized；ty＝Cross(n, tx)
    let bx, by, bz; if (abs(ny) < f(0.9)) { bx = 0; by = 1; bz = 0; } else { bx = 1; by = 0; bz = 0; }
    let x = f(f(ny * bz) - f(nz * by)), y = f(f(nz * bx) - f(nx * bz)), z = f(f(nx * by) - f(ny * bx));
    const m = f(sqrt(f(f(f(x * x) + f(y * y)) + f(z * z))));
    if (m > KEPS) { x = f(x / m); y = f(y / m); z = f(z / m); } else { x = 0; y = 0; z = 0; }
    _t0 = x; _t1 = y; _t2 = z;
    _t3 = f(f(ny * z) - f(nz * y)); _t4 = f(f(nz * x) - f(nx * z)); _t5 = f(f(nx * y) - f(ny * x));
}
function Collect(v, t, bld, eye, A, H, rng, list, ST = 1) {      // ST＞1：只排 1/ST，拿來估數量
    const ex = eye.x, ey = eye.y, ez = eye.z, st = _st;
    const SCAN = cfg.SCAN, JIT = SCAN ? 1 : f(0.56);
    const C13 = f(1.3), C035 = f(0.35), C03 = f(0.3), C02 = f(0.2), C06 = f(0.6), CP = f(1.0746), CR = f(0.8660);
    let pn = 0; const fr = f(f(feetR) - C035), fr2 = f(fr * fr), inR = (x, z) => { const dx = f(x - ex), dz = f(z - ez); return f(f(dx * dx) + f(dz * dz)) < fr2; };
    for (let i = 0; i < t.length; i += 3) {
        const ia = t[i] * 3, ib = t[i + 1] * 3, ic = t[i + 2] * 3;
        const ax = v[ia], ay = v[ia + 1], az = v[ia + 2], bx = v[ib], by = v[ib + 1], bz = v[ib + 2], cx = v[ic], cy = v[ic + 1], cz = v[ic + 2];
        {
            const ux = f(bx - ax), uy = f(by - ay), uz = f(bz - az), wx = f(cx - ax), wy = f(cy - ay), wz = f(cz - az);
            _cx = f(f(uy * wz) - f(uz * wy)); _cy = f(f(uz * wx) - f(ux * wz)); _cz = f(f(ux * wy) - f(uy * wx));
        }
        const area2 = f(sqrt(f(f(f(_cx * _cx) + f(_cy * _cy)) + f(_cz * _cz))));
        if (area2 < f(1e-6)) continue;
        const nx = f(-_cx / area2), ny = f(-_cy / area2), nz = f(-_cz / area2);
        {
            const gx = f(ex - f(f(f(ax + bx) + cx) / 3)), gy = f(ey - f(f(f(ay + by) + cy) / 3)), gz = f(ez - f(f(f(az + bz) + cz) / 3));
            if (f(f(f(nx * gx) + f(ny * gy)) + f(nz * gz)) <= 0) continue;
        }
        const comp = bld ? triComp[i / 3] : -1, tri = i / 3;
        tangents(nx, ny, nz);
        const txx = _t0, txy = _t1, txz = _t2, tyx = _t3, tyy = _t4, tyz = _t5;
        const w0 = f(f(f(ax * nx) + f(ay * ny)) + f(az * nz));
        const ofx = f(nx * f(0.1)), ofy = f(ny * f(0.1)), ofz = f(nz * f(0.1));
        const eh = f(f(f(f(ex * nx) + f(ey * ny)) + f(ez * nz)) - w0);                  // 眼睛離這個平面多遠
        const inF = !bld && ny >= 0.5 && feetR > 0;      // 腳邊那一圈由 Feet 排，這裡跳過
        st[0] = ax; st[1] = ay; st[2] = az; st[3] = bx; st[4] = by; st[5] = bz; st[6] = cx; st[7] = cy; st[8] = cz;
        let sn = 1, guard = 0;
        while (sn > 0 && guard++ < 8000) {
            const top = (sn - 1) * 9; sn--;
            const pax = st[top], pay = st[top + 1], paz = st[top + 2], pbx = st[top + 3], pby = st[top + 4], pbz = st[top + 5], pcx = st[top + 6], pcy = st[top + 7], pcz = st[top + 8];
            if (inF && inR(pax, paz) && inR(pbx, pbz) && inR(pcx, pcz)) continue;
            const da = dist3(pax, pay, paz, ex, ey, ez), db = dist3(pbx, pby, pbz, ex, ey, ez), dc = dist3(pcx, pcy, pcz, ex, ey, ez);
            const dmax = mx(da, mx(db, dc)), mX = f(f(f(pax + pbx) + pcx) / 3), mY = f(f(f(pay + pby) + pcy) / 3), mZ = f(f(f(paz + pbz) + pcz) / 3), dm = dist3(mX, mY, mZ, ex, ey, ez);
            const dmin = mn(mn(da, mn(db, dc)), mx(f(dm - f(sqrt(mx(sqr3(pax - mX, pay - mY, paz - mZ), mx(sqr3(pbx - mX, pby - mY, pbz - mZ), sqr3(pcx - mX, pcy - mY, pcz - mZ)))))), eh));      // 離眼睛最近的地方可能在三角形中間，不能只看三個角（0.86）
            const eab = sqr3(pbx - pax, pby - pay, pbz - paz), ebc = sqr3(pcx - pbx, pcy - pby, pcz - pbz), eca = sqr3(pax - pcx, pay - pcy, paz - pcz), emax = mx(eab, mx(ebc, eca));
            const sMin = Spacing(mx(dmin, C035), A);
            if (dmax > f(C13 * mx(dmin, C035)) && emax > f(f(9 * sMin) * sMin)) {   // 距離差太多：把最長的邊對半切
                let o = top;
                if (eab >= ebc && eab >= eca) {
                    const mx_ = f(f(pax + pbx) * 0.5), my_ = f(f(pay + pby) * 0.5), mz_ = f(f(paz + pbz) * 0.5);
                    st[o] = pax; st[o + 1] = pay; st[o + 2] = paz; st[o + 3] = mx_; st[o + 4] = my_; st[o + 5] = mz_; st[o + 6] = pcx; st[o + 7] = pcy; st[o + 8] = pcz; o += 9;
                    st[o] = mx_; st[o + 1] = my_; st[o + 2] = mz_; st[o + 3] = pbx; st[o + 4] = pby; st[o + 5] = pbz; st[o + 6] = pcx; st[o + 7] = pcy; st[o + 8] = pcz;
                } else if (ebc >= eca) {
                    const mx_ = f(f(pbx + pcx) * 0.5), my_ = f(f(pby + pcy) * 0.5), mz_ = f(f(pbz + pcz) * 0.5);
                    st[o] = pax; st[o + 1] = pay; st[o + 2] = paz; st[o + 3] = pbx; st[o + 4] = pby; st[o + 5] = pbz; st[o + 6] = mx_; st[o + 7] = my_; st[o + 8] = mz_; o += 9;
                    st[o] = pax; st[o + 1] = pay; st[o + 2] = paz; st[o + 3] = mx_; st[o + 4] = my_; st[o + 5] = mz_; st[o + 6] = pcx; st[o + 7] = pcy; st[o + 8] = pcz;
                } else {
                    const mx_ = f(f(pcx + pax) * 0.5), my_ = f(f(pcy + pay) * 0.5), mz_ = f(f(pcz + paz) * 0.5);
                    st[o] = pax; st[o + 1] = pay; st[o + 2] = paz; st[o + 3] = pbx; st[o + 4] = pby; st[o + 5] = pbz; st[o + 6] = mx_; st[o + 7] = my_; st[o + 8] = mz_; o += 9;
                    st[o] = mx_; st[o + 1] = my_; st[o + 2] = mz_; st[o + 3] = pbx; st[o + 4] = pby; st[o + 5] = pbz; st[o + 6] = pcx; st[o + 7] = pcy; st[o + 8] = pcz;
                }
                sn += 2;
                continue;
            }
            const s = Spacing(mx(dm, C035), A);
            let area;
            {
                const ux = f(pbx - pax), uy = f(pby - pay), uz = f(pbz - paz), wx = f(pcx - pax), wy = f(pcy - pay), wz = f(pcz - paz);
                const qx = f(f(uy * wz) - f(uz * wy)), qy = f(f(uz * wx) - f(ux * wz)), qz = f(f(ux * wy) - f(uy * wx));
                area = f(f(sqrt(f(f(f(qx * qx) + f(qy * qy)) + f(qz * qz)))) * 0.5);
            }
            const cnt = f(area / f(s * s));
            if (cnt < 12 && !Visible(H, ex, ey, ez, f(mX + ofx), f(mY + ofy), f(mZ + ofz), C03)
                && !Visible(H, ex, ey, ez, f(f(pax + f(f(mX - pax) * C02)) + ofx), f(f(pay + f(f(mY - pay) * C02)) + ofy), f(f(paz + f(f(mZ - paz) * C02)) + ofz), C03)
                && !Visible(H, ex, ey, ez, f(f(pbx + f(f(mX - pbx) * C02)) + ofx), f(f(pby + f(f(mY - pby) * C02)) + ofy), f(f(pbz + f(f(mZ - pbz) * C02)) + ofz), C03)
                && !Visible(H, ex, ey, ez, f(f(pcx + f(f(mX - pcx) * C02)) + ofx), f(f(pcy + f(f(mY - pcy) * C02)) + ofy), f(f(pcz + f(f(mZ - pcz) * C02)) + ofz), C03)) continue;
            const ua = f(f(f(pax * txx) + f(pay * txy)) + f(paz * txz)), va = f(f(f(pax * tyx) + f(pay * tyy)) + f(paz * tyz));
            const ub = f(f(f(pbx * txx) + f(pby * txy)) + f(pbz * txz)), vb = f(f(f(pbx * tyx) + f(pby * tyy)) + f(pbz * tyz));
            const uc = f(f(f(pcx * txx) + f(pcy * txy)) + f(pcz * txz)), vc = f(f(f(pcx * tyx) + f(pcy * tyy)) + f(pcz * tyz));
            const pitch = f(CP * s), row = f(CR * pitch);
            const j0 = floor(f(mn(va, mn(vb, vc)) / row)) - 1, j1 = floor(f(mx(va, mx(vb, vc)) / row)) + 1;
            const i0 = floor(f(mn(ua, mn(ub, uc)) / pitch)) - 1, i1 = floor(f(mx(ua, mx(ub, uc)) / pitch)) + 1;
            const cells = (j1 - j0 + 1) * (i1 - i0 + 1);
            const sk = ST > 1 ? (pn++ * 5) % ST : 0;
            if (cnt < C06 || cells > 40 * Math.trunc(f(cnt + 2))) {   // 很小或很細長的三角形：照面積用亂數決定放幾個
                if (sk !== 0) continue;
                let k = cnt | 0; if (rng.NextDouble() < f(cnt - k)) k++;
                for (let q = 0; q < k; q++) {
                    const r1 = f(sqrt(f(rng.NextDouble()))), r2 = f(rng.NextDouble());
                    const wa = f(1 - r1), wb = f(r1 * f(1 - r2)), wc = f(r1 * r2);
                    const X = f(f(f(pax * wa) + f(pbx * wb)) + f(pcx * wc)), Z = f(f(f(paz * wa) + f(pbz * wb)) + f(pcz * wc)); if (inF && inR(X, Z)) continue;
                    Emit(X, f(f(f(pay * wa) + f(pby * wb)) + f(pcy * wc)), Z,
                        nx, ny, nz, s, bld, comp, tri, ex, ey, ez, H, list);
                }
                continue;
            }
            const den = f(f(f(vb - vc) * f(ua - uc)) + f(f(uc - ub) * f(va - vc)));
            if (abs(den) < f(1e-12)) continue;
            const inv = f(1 / den), pk = f(pitch * 997) | 0;
            const vbc = f(vb - vc), ucb = f(uc - ub), vca = f(vc - va), uac = f(ua - uc);
            for (let j = j0 + sk; j <= j1; j += ST) {
                const jo = (j & 1) !== 0 ? 0.5 : 0;
                for (let k = i0; k <= i1; k++) {
                    const u = f(f(f(f(k + jo) + 0.5) + f(f(HI(k, j, pk, 1) - 0.5) * JIT)) * pitch);
                    const w = f(f(f(j + 0.5) + f(f(HI(k, j, pk, 2) - 0.5) * JIT)) * row);
                    const du = f(u - uc), dw = f(w - vc);
                    const l1 = f(f(f(vbc * du) + f(ucb * dw)) * inv), l2 = f(f(f(vca * du) + f(uac * dw)) * inv), l3 = f(f(1 - l1) - l2);
                    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
                    const X = f(f(f(txx * u) + f(tyx * w)) + f(nx * w0)), Z = f(f(f(txz * u) + f(tyz * w)) + f(nz * w0)); if (inF && inR(X, Z)) continue;
                    Emit(X, f(f(f(txy * u) + f(tyy * w)) + f(ny * w0)), Z,
                        nx, ny, nz, s, bld, comp, tri, ex, ey, ez, H, list);
                }
            }
        }
    }
}
let _cx = 0, _cy = 0, _cz = 0;
function dist3(px, py, pz, ex, ey, ez) { const x = f(px - ex), y = f(py - ey), z = f(pz - ez); return f(sqrt(f(f(f(x * x) + f(y * y)) + f(z * z)))); }
function sqr3(x, y, z) { x = f(x); y = f(y); z = f(z); return f(f(f(x * x) + f(y * y)) + f(z * z)); }

// 0.78 站在樹下（行道樹、山上的樹林）：站位周圍不放樹冠（Trees 的 7～22 公尺），那一圈的地面就要留著，不然腳下是一個黑洞
//   山路上有照片的站位：再遠一點的，只要前面沒有樹冠擋著也留著（山坡到樹之間才不會空一條黑的），顏色用照片的
let bareY = null;                      // 有值＝這次要這樣做（眼睛的高度）
function Bare(px, pz, ex, ez) {
    if (bareY !== null && !Behind(px, pz, ex, ez)) return true;
    const dx = f(px - ex), dz = f(pz - ez), k = smoothStep(0, 1, inverseLerp(7, 22, f(sqrt(f(f(dx * dx) + f(dz * dz))))));
    return HI(floor(f(px * 29)), floor(f(pz * 29)), 7, 170) >= k;
}

// 0.86 腳邊的地面：以人為中心一圈一圈排，每一格在畫面上看起來一樣大（離眼睛的角度相等）→ 從腳底到 FEET 公尺都一樣滿，不會腳邊空、遠一點又太擠
//   以前照三角形排：間距只看距離，低頭看腳邊時一格太大（黑），幾公尺外斜著看又疊很多層。坡地上看起來變大的格子再切開
const FEET = 6; let feetR = 0;
function Feet(eye, A, H, list, ST) {
    const ex = eye.x, ey = eye.y, ez = eye.z, a = A, h = EYE, R1 = FEET + 1, G = Math.ceil(R1) * 2 + 1, half = Math.ceil(R1), box = [];
    for (let i = 0; i < G * G; i++) box.push([]);
    for (let i = 0; i < gt.length; i += 3) {
        const A3 = gt[i] * 3, B3 = gt[i + 1] * 3, C3 = gt[i + 2] * 3, ax = gv[A3] - ex, az = gv[A3 + 2] - ez, bx = gv[B3] - ex, bz = gv[B3 + 2] - ez, cx = gv[C3] - ex, cz = gv[C3 + 2] - ez;
        const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
        if (x1 < -R1 || x0 > R1 || z1 < -R1 || z0 > R1) continue;
        const ay = gv[A3 + 1] - ey, ux = bx - ax, uy = gv[B3 + 1] - gv[A3 + 1], uz = bz - az, wx = cx - ax, wy = gv[C3 + 1] - gv[A3 + 1], wz = cz - az;
        let nx = -(uy * wz - uz * wy), ny = -(uz * wx - ux * wz), nz = -(ux * wy - uy * wx); const m = sqrt(nx * nx + ny * ny + nz * nz); if (m < 1e-6 || ny / m < 0.5) continue; nx /= m; ny /= m; nz /= m;
        const t = { ax, ay, az, nx, ny, nz, i: i / 3, e: [bx - ax, bz - az, cx - bx, cz - bz, ax - cx, az - cz], p: [ax, az, bx, bz, cx, cz] };
        for (let z = Math.max(0, Math.floor(z0) + half); z <= Math.min(G - 1, Math.floor(z1) + half); z++) for (let x = Math.max(0, Math.floor(x0) + half); x <= Math.min(G - 1, Math.floor(x1) + half); x++) box[z * G + x].push(t);
    }
    const find = (x, z) => {              // 這個位置最上面那一片地
        const b = box[(Math.floor(z) + half) * G + Math.floor(x) + half]; if (!b) return null; let best = null, by = -1e9;
        for (const t of b) { const e = t.e, p = t.p; if (e[0] * (z - p[1]) - e[1] * (x - p[0]) < -1e-6 || e[2] * (z - p[3]) - e[3] * (x - p[2]) < -1e-6 || e[4] * (z - p[5]) - e[5] * (x - p[4]) < -1e-6) continue;
            const y = t.ay - (t.nx * (x - t.ax) + t.nz * (z - t.az)) / t.ny; if (y > by && y < -0.15) { by = y; best = t; } }
        fy = by; return best;
    };
    let fy = 0, cnt = 0; const J = Math.max(4, Math.round(Math.atan(FEET / h) / a)), da = Math.atan(FEET / h) / J;
    for (let j = 0; j < J; j++) {
        const ps = (j + 0.5) * da, r0 = h * Math.tan(j * da), r1 = h * Math.tan((j + 1) * da), rm = (r0 + r1) * 0.5, n = Math.max(3, Math.round(TAU * Math.sin(ps) / da)), off = HI(j, 5, 9, 11), wt = TAU * rm / n;
        for (let k = 0; k < n; k++) {
            if ((cnt++ % ST) !== 0) continue;
            const an = (k + off) / n * TAU, c = Math.cos(an), s = Math.sin(an), t = find(c * rm, s * rm); if (!t) continue;
            const sr = -(t.nx * c + t.nz * s) / t.ny, x = c * rm, z = s * rm, d = sqrt(rm * rm + fy * fy), sl = sqrt(1 + sr * sr), lr = (r1 - r0) * sl, vr = Math.abs(t.nx * x + t.ny * fy + t.nz * z) / d;      // vr＝這片地有多正對著眼睛
            const mr = clamp(Math.round(lr * Math.min(1, vr * sl) / (d * da)), 1, 8), mt = clamp(Math.round(wt / (d * da)), 1, 4);
            for (let q = 0; q < mr; q++) for (let u = 0; u < mt; u++) {
                const r = r0 + (r1 - r0) * (q + 0.5) / mr, a2 = an + ((u + 0.5) / mt - 0.5) * TAU / n, c2 = Math.cos(a2), s2 = Math.sin(a2), px = c2 * r, pz = s2 * r, py = t.ay - (t.nx * (px - t.ax) + t.nz * (pz - t.az)) / t.ny, n0 = list.n;
                Emit(f(px + ex), f(py + ey), f(pz + ez), f(t.nx), f(t.ny), f(t.nz), f(Math.max(sqrt(px * px + py * py + pz * pz), 0.35) * a), false, -1, t.i, ex, ey, ez, H, list);
                if (list.n > n0) { list.g[n0 * 2] = (r1 - r0) / mr; list.g[n0 * 2 + 1] = TAU * r / n / mt; list.feet++; }
            }
        }
    }
    feetR = FEET;
}
// 0.86 多近、比眼睛低多少（0…1）：這種地方的縫隙後面是黑的，不是天空 → 要排滿
const LowNear = (px, py, pz, ex, ey, ez) => { const d = f(sqrt(f(f(f(px - ex) * f(px - ex)) + f(f(pz - ez) * f(pz - ez))))); return f(clamp01(f(f(f(ey + f(0.3)) - py) / f(0.8))) * clamp01(f(f(18 - d) / 10))); };
function Emit(px, py, pz, nx, ny, nz, s, bld, comp, tri, ex, ey, ez, H, list) {
    if (sqr3(px - ex, py - ey, pz - ez) < f(f(0.35) * f(0.35)) || !Inside(px, pz)) return;
    let gz = Ground(px, pz);
    if (!bld && ny < 0.5) gz = mn(gz, mn(Ground(f(px + f(nx * 0.75)), f(pz + f(nz * 0.75))), Ground(f(px + f(nx * 1.5)), f(pz + f(nz * 1.5)))));      // 0.86 坡坎、擋土牆的立面：跟前面那一側的地面比（以前跟上面那一階比，整片被當成埋在地下丟掉，看過去是一塊黑）
    if (bld ? py < f(gz + f(0.08)) : py < f(gz - f(0.3))) return;      // 房子埋在地下的部分、被地形蓋住的底板
    if (!Visible(H, ex, ey, ez, f(px + f(nx * f(0.1))), f(py + f(ny * f(0.1))), f(pz + f(nz * f(0.1))), 0.25)) return;
    const wall = bld && abs(ny) <= f(0.7);
    const SCAN = cfg.SCAN, EDGE_K = f(cfg.EDGE_K);
    let ef = 0, ed = EDGE_WMAX;
    if (SCAN && EDGE_K > 0 && egA !== null) {   // 邊緣：離折線越近 ef 越接近 1；這一圈的寬度沿著邊忽寬忽窄，遠處照點距放寬
        ed = EdgeDist(px, py, pz, !bld);
        if (wall) ed = mn(ed, f(py - gz));
        const W = f(mn(mx(f(cfg.EDGE_W), f(3 * s)), EDGE_WMAX) * f(f(f(0.8) + f(0.25 * f(Math.sin(f(f(px * f(1.31)) + f(py * f(0.83))))))) + f(f(0.2) * f(Math.sin(f(f(f(pz * f(1.07)) - f(py * f(1.9))) + f(1.3)))))));
        if (ed < W) { const x = f(1 - f(ed / W)); ef = f(x * f(sqrt(x))); }
    }
    if (SCAN) {
        if (wall) {   // 牆：上密下疏；沿著牆每 0.45 m 一條，每條散掉的快慢不一樣
            let hx = nx, hy = nz; const nl = f(sqrt(f(f(hx * hx) + f(hy * hy)))); if (nl > f(1e-4)) { hx = f(hx / nl); hy = f(hy / nl); }
            const ix = f(px - f(hx * f(0.9))), iz = f(pz - f(hy * f(0.9)));
            let top = Inside(ix, iz) ? Top(ix, iz) : f(py + 1); if (top < py) top = f(py + 0.5);
            const t = clamp01(f(f(py - gz) / mx(f(top - gz), 2)));
            const rc = HI(floor(f(f(f(px * hy) - f(pz * hx)) / f(0.45))), rnd(f(hx * 50)), rnd(f(hy * 50)), 91);
            const SW = f(cfg.SCAN_WALL);
            let keepW = f(SW + f(f(1 - SW) * f(Math.pow(t, f(f(0.9) + f(f(4.5 * rc) * f(sqrt(rc))))))));
            keepW = lerp(lerp(keepW, 1, ef), 1, LowNear(px, py, pz, ex, ey, ez));                 // 牆角、牆腳附近不往下散（輪廓要留著）
            if (HI(floor(f(px * 37)), floor(f(py * 37)), floor(f(pz * 37)), 92) > keepW) return;
        } else if (!bld && TreeAt(px, pz) > 0) { if (!Bare(px, pz, ex, ez)) return; list.bare++; }      // 樹底下的地面：換成樹冠的點（Trees）
    }
    list.add(px, py, pz, nx, ny, nz, s, gz, ef, bld, comp, tri);
    if (ef <= 0) return;
    // 邊緣多放的點：在同一個面上、這一點的周圍；離折線多遠就最多偏多遠
    const m = f(EDGE_K * ef); let nxt = m | 0;
    const hx = floor(f(px * 53)), hy = floor(f(py * 53)), hz = floor(f(pz * 53));
    if (HI(hx, hy, hz, 133) < f(m - nxt)) nxt++;
    if (nxt <= 0) return;
    tangents(nx, ny, nz);
    const txx = _t0, txy = _t1, txz = _t2, tyx = _t3, tyy = _t4, tyz = _t5;
    const rr = mn(f(f(0.6) * s), mx(ed, f(f(0.2) * s)));
    for (let q = 0; q < nxt; q++) {
        const ang = f(f(HI(hx, hy, hz, 140 + q) * PI) * 2), rad = f(rr * f(sqrt(HI(hx, hy, hz, 160 + q))));
        const ca = f(Math.cos(ang)), sa = f(Math.sin(ang));
        const p2x = f(px + f(f(f(txx * ca) + f(tyx * sa)) * rad)), p2y = f(py + f(f(f(txy * ca) + f(tyy * sa)) * rad)), p2z = f(pz + f(f(f(txz * ca) + f(tyz * sa)) * rad));
        if (!Inside(p2x, p2z)) continue;
        const g2 = !bld && ny < 0.5 ? gz : Ground(p2x, p2z);
        if (bld ? p2y < f(g2 + f(0.08)) : p2y < f(g2 - f(0.3))) continue;
        if (!bld && TreeAt(p2x, p2z) > 0) { if (!Bare(p2x, p2z, ex, ez)) continue; list.bare++; }
        list.add(p2x, p2y, p2z, nx, ny, nz, s, g2, ef, bld, comp, tri);
    }
}

// 一片潑濺：σ＝間距的 SG 倍、形狀是隨機方向的橢圓；斜看的牆有一部分沿視線拉長
//   牆上的點先問立面（Facade）：落在窗框、玻璃、亮窗就換成那個東西；亮窗＝會發光的潑濺（種類 7）
const KEY = vnorm(V3(f(-0.32), f(0.34), f(-0.88)));   // 光害最亮的方向（南南西 200°、低空）
function Dot(cd, ci, eye, rng, list) {
    const F = cd.f, o9 = ci * 9, I = cd.i;
    const cpx = F[o9], cpy = F[o9 + 1], cpz = F[o9 + 2], nx = F[o9 + 3], ny = F[o9 + 4], nz = F[o9 + 5], csp = F[o9 + 6], cgz = F[o9 + 7], cef = F[o9 + 8];
    const cbld = I[ci * 3] !== 0, cb = I[ci * 3 + 1], ctri = I[ci * 3 + 2];
    const ex = eye.x, ey = eye.y, ez = eye.z;
    let px = cpx, py = cpy, pz = cpz;
    const wallPt = cbld && abs(ny) < f(0.35);
    let fa = wallPt ? Facade(V3(cpx, cpy, cpz), V3(nx, ny, nz), cb) : FA0;
    let tintx = fa.tint.x, tinty = fa.tint.y, tintz = fa.tint.z;
    // 實景照片：這個點往照片上取得到顏色，就用照片的；亮著的窗照舊
    let pm = -1, pcx = 0, pcy = 0, pcz = 0;
    if (curPano !== null) {
        pm = PanoCol(curPano, f(cpx - ex), f(cpy - ey), f(cpz - ez), false); pcx = _pcx; pcy = _pcy; pcz = _pcz;
        if (pm === 0 && fa.zone !== 4) { fa = FA0; tintx = 0; tinty = 0; tintz = 0; }
        else if (pm === 0) {   // 亮著的窗：亮度照照片上那一塊的明暗起伏
            const pl = clamp01(f(f(f(f(pcx * f(0.2126)) + f(pcy * f(0.7152))) + f(pcz * f(0.0722))) / 0.25));
            const q = f(f(0.4) + f(f(0.6) * pl)); tintx = f(tintx * q); tinty = f(tinty * q); tintz = f(tintz * q);
        }
    }
    const zone = fa.zone, detail = zone >= 2;
    const SCAN = cfg.SCAN, SG = f(cfg.SG);
    rng.NextDouble();       // C#：double f = rng.NextDouble();（沒用到，但會消耗一個亂數）
    if (SCAN && !detail && rng.NextDouble() < f(cfg.SCAN_STRAY) && sqr3(cpx - ex, cpy - ey, cpz - ez) > 9) {     // 掃描的雜點：少數點飄在表面外面
        const jx = f(f(rng.NextDouble()) - 0.5), jy = f(f(rng.NextDouble()) - 0.5), jz = f(f(rng.NextDouble()) - 0.5);
        px = f(px + f(jx * f(1.2))); py = f(py + f(jy * f(1.2))); pz = f(pz + f(jz * f(1.2)));
    }
    let shade = f(f(f(0.15) + f(f(0.65) * mx(f(f(f(nx * KEY.x) + f(ny * KEY.y)) + f(nz * KEY.z)), 0))) + f(f(0.30) * mx(ny, 0)));
    tangents(nx, ny, nz);
    const txx = _t0, txy = _t1, txz = _t2, tyx = _t3, tyy = _t4, tyz = _t5;
    const r = f(rng.NextDouble());
    const sg = f(f(SG * csp) * (zone === 4 ? 1.25 : zone === 3 ? 1.0 : zone === 2 ? f(0.8) : f(f(0.85) + f(f(f(0.45) * r) * r))));   // 亮窗大一點，幾片連成一扇窗
    const ang = f(rng.NextDouble() * Math.PI), ca = f(Math.cos(ang)), sa = f(Math.sin(ang));
    const el = detail ? f(1.08) : f(1 + f(f(0.3) * f(rng.NextDouble())));
    const s1 = f(sg * el), s2 = f(sg / el);
    let axx = f(f(f(txx * ca) + f(tyx * sa)) * s1), axy = f(f(f(txy * ca) + f(tyy * sa)) * s1), axz = f(f(f(txz * ca) + f(tyz * sa)) * s1);
    let ayx = f(f(f(tyx * ca) - f(txx * sa)) * s2), ayy = f(f(f(tyy * ca) - f(txy * sa)) * s2), ayz = f(f(f(tyz * ca) - f(txz * sa)) * s2);
    const gR = cd.g[ci * 2], type = gR > 0 ? T_GND : T_DOT;
    if (gR > 0) {   // 腳邊：兩條軸＝那一格的長和寬（著色器把 13 份平均分在 ±1.7 軸的範圍裡）
        const dx = cpx - ex, dz = cpz - ez, m = sqrt(dx * dx + dz * dz), c = m > 1e-4 ? dx / m : 1, s = m > 1e-4 ? dz / m : 0, kr = gR / 3.4, kt = cd.g[ci * 2 + 1] / 3.4;
        axx = f(c * kr); axy = f(-(nx * c + nz * s) / ny * kr); axz = f(s * kr); ayx = f(-s * kt); ayy = f((nx * s - nz * c) / ny * kt); ayz = f(c * kt); px = cpx; py = cpy; pz = cpz;
    }
    let vdx = f(cpx - ex), vdy = f(cpy - ey), vdz = f(cpz - ez);
    { const m = f(sqrt(f(f(f(vdx * vdx) + f(vdy * vdy)) + f(vdz * vdz)))); if (m > KEPS) { vdx = f(vdx / m); vdy = f(vdy / m); vdz = f(vdz / m); } else { vdx = 0; vdy = 0; vdz = 0; } }
    const ndv = abs(f(f(f(nx * vdx) + f(ny * vdy)) + f(nz * vdz)));
    const u = rng.NextDouble();
    if (!detail && type === T_DOT && ndv < f(0.4) && u < 0.3) {
        const dvn = f(f(f(vdx * nx) + f(vdy * ny)) + f(vdz * nz));
        let tgx = f(vdx - f(nx * dvn)), tgy = f(vdy - f(ny * dvn)), tgz = f(vdz - f(nz * dvn));
        if (f(f(f(tgx * tgx) + f(tgy * tgy)) + f(tgz * tgz)) > f(1e-6)) {
            const m = f(sqrt(f(f(f(tgx * tgx) + f(tgy * tgy)) + f(tgz * tgz))));
            if (m > KEPS) { tgx = f(tgx / m); tgy = f(tgy / m); tgz = f(tgz / m); } else { tgx = 0; tgy = 0; tgz = 0; }
            const e2 = f(1.5 + f(f(1.2) * f(rng.NextDouble())));
            const sa2 = f(sg * e2), sb2 = f(sg * f(0.7));
            axx = f(tgx * sa2); axy = f(tgy * sa2); axz = f(tgz * sa2);
            ayx = f(f(f(ny * tgz) - f(nz * tgy)) * sb2); ayy = f(f(f(nz * tgx) - f(nx * tgz)) * sb2); ayz = f(f(f(nx * tgy) - f(ny * tgx)) * sb2);
        }
    }
    if (zone === 4) {   // 亮著的窗：e＝（哪種燈、多亮、面的亮暗、密度用的亂數）；顏色＝這戶的燈色偏差
        const em = f(fa.em * f(f(0.82) + f(f(0.36) * f(rng.NextDouble()))));
        const wkey = fa.keyHi * 4294967296 + fa.keyLo, isNew = !seenWin.has(wkey);
        if (isNew) seenWin.add(wkey);
        if (isNew) {   // 這扇窗照出來的光：貼在牆上的一大片柔光（比窗大一圈）；一樓的窗再加一片鋪在窗前地上。實景照片的地方也要有（App 0.53 起就是），調亮度才看得到窗的光跟著變
            const gr = B8(tintx), gg = B8(tinty), gb = B8(tintz);
            const wc = fa.wc, wt = fa.wt, wn = fa.wn;
            const ka = f(f(fa.hw * f(2.4)) + f(0.7)), kb = f(f(fa.hh * f(2.4)) + f(0.7));
            winGlow.add(f(wc.x + f(wn.x * f(0.06))), f(wc.y + f(wn.y * f(0.06))), f(wc.z + f(wn.z * f(0.06))),
                f(wt.x * ka), f(wt.y * ka), f(wt.z * ka), f(0 * kb), f(1 * kb), f(0 * kb), fa.kind, fa.em, 1, fa.rk, gr, gg, gb, T_WGLOW);
            if (fa.gf) {
                dbgGf++;
                const gx = f(wc.x + f(wn.x * 2.0)), gz2 = f(wc.z + f(wn.z * 2.0));
                if (Inside(gx, gz2) && Top(gx, gz2) < f(Ground(gx, gz2) + f(0.6))) {
                    const kc = f(f(fa.hw * f(1.6)) + f(1.2));
                    winGlow.add(gx, f(Ground(gx, gz2) + f(0.05)), gz2, f(wt.x * kc), f(wt.y * kc), f(wt.z * kc), f(wn.x * f(2.8)), f(wn.y * f(2.8)), f(wn.z * f(2.8)), fa.kind, fa.em, f(0.8), fa.rk, gr, gg, gb, T_WGLOW);
                }
            }
        }
        list.add(px, py, pz, axx, axy, axz, ayx, ayy, ayz, fa.kind, em, shade, fa.rk, B8(tintx), B8(tinty), B8(tintz), T_WIN);
        return;
    }
    let cr, cg, cbl;
    if (zone === 3) { const g = f(f(f(0.8) + f(f(0.4) * f(rng.NextDouble()))) * f(1 + f(f(1.4) * LowNear(cpx, cpy, cpz, ex, ey, ez)))); cr = B8(f(f(0.030) * g)); cg = B8(f(f(0.036) * g)); cbl = B8(f(f(0.048) * g)); shade = f(f(0.6) + shade); }   // 玻璃：很暗、映一點天空
    else if (zone === 2) { const g = f(f(0.8) + f(f(0.4) * f(rng.NextDouble()))); cr = B8(f(f(0.15) * g)); cg = B8(f(f(0.15) * g)); cbl = B8(f(f(0.16) * g)); }                       // 窗框
    else if (pm === 0) { nPhoto++; cr = B8(pcx); cg = B8(pcy); cbl = B8(pcz); }
    else if (pm === 1 && !cbld && ny > f(0.6) && (cgz <= HILL || sqr3(cpx - ex, 0, cpz - ez) < 49)) {   // 被拍照的車頂擋住的路面：用這張照片裡路面的顏色（山路：腳邊 7 公尺內）
        const g = f(f(0.8) + f(f(0.4) * f(rng.NextDouble()))), rd = curPano.p.road;
        cr = B8(f(rd.x * g)); cg = B8(f(rd.y * g)); cbl = B8(f(rd.z * g));
    } else {
        Albedo(cpx, cpy, cpz, ny, cbld, cgz, cb, rng); cr = _ar; cg = _ag; cbl = _ab;
        if (zone === 1) { cr = f(cr * f(0.80)) | 0; cg = f(cg * f(0.80)) | 0; cbl = f(cbl * f(0.80)) | 0; }                                               // 樓板線
    }
    // 這片表面收到多少光：去烘焙出來的光照圖上查（e.xy＝它在圖上的位置）
    lmUV(cpx, cpy, cpz, ctri, cbld, false); const u0 = _u, v0 = _v;
    LampDir(f(cpx + f(nx * f(0.05))), f(cpy + f(ny * f(0.05))), f(cpz + f(nz * f(0.05))), nx, ny, nz);
    // e.w＝面的亮暗（小於 2）＋ 2 × 「離邊緣多近」的級數（0…15）；著色器拆開來用
    list.add(px, py, pz, axx, axy, axz, ayx, ayy, ayz, u0, v0, OctCode(_lx, _ly, _lz), f(mn(shade, f(1.95)) + f(2 * f(rnd(f(clamp01(cef) * 15))))), cr, cg, cbl, type);
}

// 表面的底色（線性 0–1 存成 0–255）：牆淺灰、屋頂深一點、柏油很暗、山坡暗綠；結果放在 _ar、_ag、_ab
let _ar = 0, _ag = 0, _ab = 0;
function Albedo(px, py, pz, ny, bld, gz, comp, rng) {
    const h = Hash(f(floor(f(px / 11))), f(floor(f(pz / 11))));
    let cx, cy, cz;
    if (bld) { const w = WallTone(comp), k = ny > f(0.7) ? f(0.68) : 1; cx = f(w.x * k); cy = f(w.y * k); cz = f(w.z * k); }        // 每棟一個顏色；屋頂深一點
    else if (ny < f(0.6)) { cx = f(0.11); cy = f(0.11); cz = f(0.105); }                  // 地形的階（擋土牆）
    else if (gz > HILL) { const k = f(f(0.8) + f(f(0.4) * h)); cx = f(f(0.07) * k); cy = f(f(0.10) * k); cz = f(f(0.06) * k); }    // 山坡：樹
    else { const k = f(f(0.85) + f(f(0.3) * h)); cx = f(f(0.13) * k); cy = f(f(0.13) * k); cz = f(f(0.135) * k); }                  // 柏油、人行道
    if (hasOrtho() && (!bld || ny > f(0.7))) {   // 地面、山坡、屋頂：用空拍影像的顏色（地形的階暗一點）
        OrthoCol(px, pz);
        const k = f((!bld && ny < f(0.6) ? f(0.8) : 1) * f(f(0.88) + f(f(0.24) * f(rng.NextDouble())))); nOrtho++;
        _ar = clamp(f(f(_ox * k) * 255), 0, 255) | 0; _ag = clamp(f(f(_oy * k) * 255), 0, 255) | 0; _ab = clamp(f(f(_oz * k) * 255), 0, 255) | 0;
        return;
    }
    const k = bld ? f(f(0.82) + f(f(0.36) * f(rng.NextDouble()))) : f(f(0.65) + f(f(0.7) * f(rng.NextDouble())));
    _ar = clamp(f(f(cx * k) * 255), 0, 255) | 0; _ag = clamp(f(f(cy * k) * 255), 0, 255) | 0; _ab = clamp(f(f(cz * k) * 255), 0, 255) | 0;
}

// 方位（北＝0、東＝90）→ 八個方向
const COMPASS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
export function Compass(az) { az = f(az); return COMPASS[rnd(f(f(f(f(az % 360) + 360) % 360) / 45)) % 8]; }

// ---------------------------------------------------------------- 測試用：內部狀態和 private 函式（street.test.mjs 拿來跟 Unity 倒出來的資料比；正式程式不需要）
export const _test = {
    state: () => ({ hG, hT, hP, bv, gv, bt, gt, lp, lb, lph, lk, lampBase, lampOut, lcStart, lcItems, glow, wl, wcol, triComp, vComp, cBase, cTop, triGrp, gDummy, gOut, wg, treeH, LINF, LIN,
        centerLight, nComp, LNX, LNY, WNX, WNY, OW, OH, lmAx, lmAy, egA, egD, egStart, egItems }),
    HI, Hash, Half, OctCode: (d) => OctCode(d.x, d.y, d.z), Facade, LightAt, WinAt,
    LampDir: (p, n) => { LampDir(p.x, p.y, p.z, n.x, n.y, n.z); return V3(_lx, _ly, _lz); },
    OrthoCol: (x, z) => { OrthoCol(x, z); return V3(_ox, _oy, _oz); },
    EdgeInit, EdgeDist: (p, flat) => EdgeDist(p.x, p.y, p.z, flat),
    Horizon: (eye) => Horizon(inV3(eye)),
    Visible: (H, eye, p, tol) => Visible(H, eye.x, eye.y, eye.z, p.x, p.y, p.z, tol),
    Collect: (bld, eye, A, H, rng, list) => Collect(bld ? bv : gv, bld ? bt : gt, bld, inV3(eye), A, H, rng, list),
    Trees: (eye, A, H) => Trees(inV3(eye), A, H),
    CdList, SpList, halfTable,
};
