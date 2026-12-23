// 遠景（0.78）：街景視窗（600×500 公尺）以外看得到的山、房子、馬路、河、路燈；站在山上往下看就是這些
//   檔案 M50_far.bin 由 C:\Android\glow_50\far\pack_far.py 產生：地形＝內政部 20 公尺 DTM，房子、馬路、河＝OpenStreetMap，模型範圍和東邊那一條的房子＝列印資料的真實高度
//   座標＝公尺，x 東、z 北，原點＝T21 西南角；高度＝比平地高幾公尺
//   一格一個 byte：0 空地；1–159 房子幾層（一層 3.2 公尺）；160 小路 161 大路 162 高架路 163 水 164 草地／公園 165 機場跑道；170–199 樹（高度＝值−168 公尺）
let F = null, C = null, D = null, L = null, G = null;
const FH = 3.2, TAU = Math.PI * 2, HB = 2048;                   // HB 要跟 street.js 的 Horizon 一樣
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const FarOn = () => F !== null;
export function LoadFar(u8) {
    F = C = D = L = G = null;
    if (!u8 || u8.length < 72 || u8[0] !== 68 || u8[1] !== 90 || u8[2] !== 70 || u8[3] !== 82) return false;
    const h = new DataView(u8.buffer, u8.byteOffset, 72), I = k => h.getInt32(4 + k * 4, true), at = k => ({ x0: I(k), z0: I(k + 1), c: I(k + 2) / 100, nx: I(k + 3), nz: I(k + 4) });
    if (I(0) !== 1) return false;
    let o = 72; const f = at(1), c = at(6), d = at(11), n = I(16);
    f.d = u8.subarray(o, o += f.nx * f.nz); c.d = u8.subarray(o, o += c.nx * c.nz);
    d.d = new Int16Array(u8.slice(o, o += d.nx * d.nz * 2).buffer); const q = new Uint16Array(u8.slice(o, o += n * 4).buffer);
    F = f; C = c; D = d;
    // 路燈：位置、燈有多高、種類（0 小路、1 大路、2 高架、3 跑道邊）；G＝每 40 公尺一格的路燈多寡（地面、屋頂被照得多亮）
    L = { n, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), k: new Uint8Array(n) };
    G = { c: 40, nx: Math.ceil(c.nx * c.c / 40), nz: Math.ceil(c.nz * c.c / 40) }; const g = new Float32Array(G.nx * G.nz);
    for (let i = 0; i < n; i++) {
        const big = q[i * 2] & 1, up = q[i * 2 + 1] & 1, x = c.x0 + (q[i * 2] & ~1) * 0.125, z = c.z0 + (q[i * 2 + 1] & ~1) * 0.125;
        L.x[i] = x; L.z[i] = z; L.k[i] = up ? (big ? 2 : 3) : big; L.y[i] = FarGround(x, z) + (up ? (big ? 17 : 0.6) : big ? 9 : 6);
        g[clamp(((z - c.z0) / 40) | 0, 0, G.nz - 1) * G.nx + clamp(((x - c.x0) / 40) | 0, 0, G.nx - 1)] += big ? 1.4 : 1;
    }
    G.d = new Float32Array(g.length);
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
        let s = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const p = i + a, q2 = j + b; if (p < 0 || q2 < 0 || p >= G.nx || q2 >= G.nz) continue; const k = (a ? 1 : 2) * (b ? 1 : 2); s += g[q2 * G.nx + p] * k; w += k; }
        G.d[j * G.nx + i] = s / w;
    }
    return true;
}
export function FarGround(x, z) {
    const u = clamp((x - D.x0) / D.c, 0, D.nx - 1.001), v = clamp((z - D.z0) / D.c, 0, D.nz - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * D.nx + i, d = D.d;
    return ((d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + D.nx] * (1 - a) + d[o + D.nx + 1] * a) * b) * 0.1;
}
// 這一點是什麼（上面的代碼）；範圍外＝−1
export function FarCode(x, z) {
    let a = (x - F.x0) / F.c, b = (z - F.z0) / F.c;
    if (a >= 0 && b >= 0 && a < F.nx && b < F.nz) return F.d[(b | 0) * F.nx + (a | 0)];
    a = (x - C.x0) / C.c; b = (z - C.z0) / C.c;
    return a >= 0 && b >= 0 && a < C.nx && b < C.nz ? C.d[(b | 0) * C.nx + (a | 0)] : -1;
}
const Tall = c => c < 1 ? 0 : c < 160 ? c * FH : c === 162 ? 8 : c >= 170 ? c - 168 : 0;
export const FarLight = (x, z) => G.d[clamp(((z - C.z0) / 40) | 0, 0, G.nz - 1) * G.nx + clamp(((x - C.x0) / 40) | 0, 0, G.nx - 1)];

// ---------------------------------------------------------------- 站在 (x, z)、眼睛高 y，看得到幾盞路燈（nb 個方向、隔 st 盞數一盞）；每個方向各幾盞
const NR = 96, R0 = 20, R1 = 8200, LR = NR / Math.log(R1 / R0);
const bin = r => r <= R0 ? 0 : Math.min(NR - 1, (Math.log(r / R0) * LR) | 0);
export function FarView(x, y, z, nb = 120, st = 3, out = null) {
    const S = new Float32Array(nb * NR).fill(-1e9), hit = out || new Float32Array(nb); hit.fill(0);
    for (let b = 0; b < nb; b++) {
        const th = (b + 0.5) / nb * TAU, cx = Math.cos(th), cz = Math.sin(th); let m = -1e9, k = 0;
        for (let r = 8; r < R1; r += Math.max(3, r * 0.012)) {
            const px = x + cx * r, pz = z + cz * r, c = FarCode(px, pz); if (c < 0) break;
            const q = bin(r); while (k < q) S[b * NR + ++k] = m;                  // S＝走到這一段之前，擋住的最高斜率
            if (r < 22 && c >= 170) continue;                                        // 站位周圍的樹不算（畫面上也不放）
            const s = (FarGround(px, pz) + Tall(c) - y) / r; if (s > m) m = s;
        }
        while (k < NR - 1) S[b * NR + ++k] = m;
    }
    let n = 0;
    for (let i = 0; i < L.n; i += st) {
        const dx = L.x[i] - x, dz = L.z[i] - z, r = Math.hypot(dx, dz); if (r < 30 || r > 6500) continue;
        const b = Math.min(nb - 1, (((Math.atan2(dz, dx) / TAU) + 1) % 1 * nb) | 0);
        if ((L.y[i] - y) / r >= S[b * NR + bin(r)]) { hit[b] += st; n += st; }
    }
    return n;
}
export const FarDebug = () => ({ F, C, D, L, G });

// ---------------------------------------------------------------- 山上的站位：附近找看得最遠的地方；真的被樹擋住才把眼睛抬高（最多 12 公尺，大約到樹頂）
//   ok(x, z)＝這裡可以站（沒有房子、在視窗裡）；maxR＝最遠挪幾公尺。回傳 { x, z, lift, az, alt, n }，az、alt＝一開始看的方向（度，北＝0、順時針）；不是山上＝null
export const HILLTOP = 15, LIFTS = [0, 3, 6, 9, 12];
export function Overlook(x, z, ok, maxR = 45) {
    if (!F || FarGround(x, z) < HILLTOP) return null;
    const cand = [];
    for (let j = -maxR; j <= maxR; j += 9) for (let i = -maxR; i <= maxR; i += 9) {
        const px = x + i, pz = z + j, d = Math.hypot(i, j); if (d > maxR + 0.1 || !ok(px, pz)) continue;
        const g = FarGround(px, pz); if (g < HILLTOP) continue;
        cand.push([Math.min(FarView(px, g + 1.6, pz, 48, 12), 4000) - d * 22, px, pz, g]);
    }
    if (!cand.length) cand.push([0, x, z, FarGround(x, z)]);
    cand.sort((a, b) => b[0] - a[0]);
    let [, px, pz, g] = cand[0]; const nb = 72, hit = new Float32Array(nb); let lift = 0, n = 0;
    const most = FarView(px, g + 1.6 + LIFTS[LIFTS.length - 1], pz, nb, 9);
    for (const l of LIFTS) { lift = l; n = FarView(px, g + 1.6 + l, pz, nb, 9, hit); if (n >= Math.min(2600, most * 0.75)) break; }
    // 看的方向：前後 30 度加起來燈最多的；往下看多少＝那一帶的燈平均在水平線下面幾度
    let best = -1, bb = 0; for (let b = 0; b < nb; b++) { let s = 0; for (let k = -6; k <= 6; k++) s += hit[(b + k + nb) % nb] * (7 - Math.abs(k)); if (s > best) { best = s; bb = b; } }
    const az = (450 - (bb + 0.5) / nb * 360) % 360, a0 = az * Math.PI / 180, y = g + 1.6 + lift; let sum = 0, w = 0;
    for (let i = 0; i < L.n; i += 9) { const dx = L.x[i] - px, dz = L.z[i] - pz, r = Math.hypot(dx, dz); if (r < 60 || r > 5000) continue; const d = Math.atan2(dx, dz) - a0; if (Math.cos(d) < 0.85) continue; sum += Math.atan2(L.y[i] - y, r); w++; }
    const alt = w ? clamp(sum / w * 180 / Math.PI - 1, -14, -3) : -5;
    return { x: px, z: pz, lift, az, alt, n };
}

// ---------------------------------------------------------------- 站在 eye 看出去的遠景 → 加進粒子清單
//   eye＝視窗裡的座標、(ox, oz)＝視窗原點、W×Z＝視窗大小；H＝street.js 的 Horizon（視窗裡的房子和地面擋到多高）；list＝street.js 的 SpList
//   每顆的 e：T_GS＝[0, 被燈照到多少, 0, −份數]；T_WIN＝[種類, 亮度, −份數, 第幾個亮]；T_LAMP＝[種類, 亮度, 離燈心, −份數]。負的＝遠景：著色器照這個份數畫、不飄走
//   離得遠的往眼睛拉近（方向不變，最遠 1,050 公尺）：看起來一樣，但不會被霧蓋掉、也不會跑到鏡頭看不到的地方
//   回傳的 edge＝每個方向兩個數（斜率）：天空從哪裡開始（遠山、近坡、樹三個取最高）、近的坡和樹有多高（這下面不放遠處的霧光）
const T_GS = 3, T_WIN = 7, T_LAMP = 9, NEAR = 800;
const pull = r => r <= NEAR ? r : NEAR + 250 * (1 - Math.exp((NEAR - r) / 1200));
const HI = (a, b, c, d) => {                                        // 0…1 的亂數，同樣的輸入每次都一樣
    let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791) ^ Math.imul(d | 0, 2654435761 | 0);
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const far = { SURF: 7, WIN: 2, LAMP: 5, LK: 2.2, WINMAX: 26000, RK: 0.6, A0: 0.0088, A1: 0.0125, WK: 1, LB: 1.6 };
const B8 = v => clamp(v * 255, 0, 255) | 0;
// 一圈的高度抹順兩次：w[b]＝這個方向往左右各看幾格（0＝不抹，也不拿來平均）
function Even(h, w) {
    const s = new Float64Array(HB * 3 + 1), n = new Int32Array(HB * 3 + 1), g = new Float32Array(HB);
    for (let p = 0; p < 2; p++) {
        for (let i = 0; i < HB * 3; i++) { const b = i % HB, t = w[b] > 0; s[i + 1] = s[i] + (t ? h[b] : 0); n[i + 1] = n[i] + (t ? 1 : 0); }
        for (let b = 0; b < HB; b++) { if (!(w[b] > 0)) { g[b] = h[b]; continue; } const k = Math.max(1, Math.round(w[b])), a = b + HB - k, z = b + HB + k + 1; g[b] = (s[z] - s[a]) / (n[z] - n[a]); }
        h.set(g);
    }
}
//   photo＝這裡有照片（面用照片補，不自己畫）；psky＝山路站位照片的天空範圍（street.js 的 PanoSky，256×128）、yaw＝照片的方位：那個方向往上 5 度內照片有天空，才看得到遠處的燈
export function FarPoints(eye, ox, oz, W, Z, H, HR, A, SG, list, photo = false, psky = null, yaw = 0) {
    const open = (th, slope) => {
        if (psky === null) return true;
        const u = (90 - th * 57.29578 - yaw) / 360 + 0.5, x = Math.min(255, ((u - Math.floor(u)) * 256) | 0), el = Math.atan(slope) * 57.29578;
        for (const d of [1.5, 3, 5]) if (psky[Math.min(127, ((0.5 + (el + d) / 180) * 128) | 0) * 256 + x] > 76) return true;
        return false;
    };
    const ex = eye.x + ox, ey = eye.y, ez = eye.z + oz, edge = new Float32Array(HB).fill(-9), S = new Float32Array(HB * NR), tree = new Float32Array(HB).fill(-9), er = new Float32Array(HB), tr = new Float32Array(HB);
    // 1. 面（牆、屋頂、地、樹、水）：照角度排的蜂巢格，先算好每一顆朝哪邊，再依方向分組
    const As = clamp(A, far.A0, far.A1), pitch = 1.0746 * As, row = 0.866 * pitch, dir = [], at = new Int32Array(HB + 1);
    if (!photo) for (let j = Math.floor(-55 / 57.3 / row); j <= Math.ceil(20 / 57.3 / row); j++) {
        const el0 = (j + 0.5) * row, na = Math.max(1, Math.round(TAU * Math.cos(el0) / pitch)), st = TAU / na;
        for (let k = 0; k < na; k++) { const th = ((k + ((j & 1) ? 0.5 : 0) + 0.5 + (HI(k, j, 77, 11) - 0.5) * 0.56) * st) % TAU, el = el0 + (HI(k, j, 77, 12) - 0.5) * 0.56 * row, b = Math.min(HB - 1, (th / TAU * HB) | 0); dir.push(b, th, Math.tan(el), HI(k, j, 77, 13)); at[b + 1]++; }
    }
    for (let b = 0; b < HB; b++) at[b + 1] += at[b];
    const nd = dir.length / 4, D4 = new Float32Array(nd * 3), fill = at.slice(); for (let i = 0; i < nd; i++) { const o = fill[dir[i * 4]]++ * 3; D4[o] = dir[i * 4 + 1]; D4[o + 1] = dir[i * 4 + 2]; D4[o + 2] = dir[i * 4 + 3]; }
    const seen = new Set(), wins = []; let nSurf = 0;
    // 視窗裡的樹擋住多高（20 公尺以外；跟照片對齊的地方連近的也算）。樹不是一塊板子：每一顆往旁邊、往下錯開一點再比，樹邊就有參差、有縫
    for (let b = 0; b < HB; b++) {
        const th = (b + 0.5) / HB * TAU, cx = Math.cos(th), cz = Math.sin(th), re = Math.min(cx > 1e-6 ? (W - eye.x) / cx : cx < -1e-6 ? -eye.x / cx : 1e9, cz > 1e-6 ? (Z - eye.z) / cz : cz < -1e-6 ? -eye.z / cz : 1e9);
        for (let r = photo ? 5 : 20; r < re; r += 2.5) { const x = ex + cx * r, z = ez + cz * r, c = FarCode(x, z); if (c >= 170) { const s = (FarGround(x, z) + c - 168 - ey) / r; if (s > tree[b]) { tree[b] = s; tr[b] = Math.min(2.5 / r / TAU * HB, 60); } } }
    }
    const leaf = (th, slope, q) => { const u = HI(q, th * 9000, 5, 61), v = HI(q, slope * 9000, 5, 62), g = (HI(q, th * 7000, 5, 63) + u - 1) * 14, b = ((((th / TAU * HB) | 0) + Math.round(g)) % HB + HB) % HB; return slope < tree[b] - 0.035 * v * v; };      // true＝被樹葉擋住
    const face = (th, slope, r, w, h, e0, e1, e2, e3, cr, cg, cb, t) => {      // 在這個方向、水平距離 r 的地方放一顆；w、h＝半寬、半高（弧度），轉個角度
        const c = Math.cos(th), s = Math.sin(th), q = pull(r), d = q * Math.sqrt(1 + slope * slope); w *= d; h *= d;
        list.add(eye.x + c * q, ey + slope * q, eye.z + s * q, -s * w, 0, c * w, 0, h, 0, e0, e1, e2, e3, cr, cg, cb, t);
    };
    const surf = (th, slope, r, x, z, c, g, y, wall, h1) => {
        if (leaf(th, slope, h1 * 4096)) return;
        const l = Math.min(FarLight(x, z), 3), h2 = HI(th * 5000, slope * 5000, 7, 14), v = 0.8 + 0.4 * h2; let cr, cg, cb, e;
        if (c >= 160 && c <= 162) { const k = c === 160 ? 0.07 : 0.09; cr = k * 1.04; cg = k; cb = k * 0.95; e = c === 160 ? 0.55 : 1.1; }
        else if (c > 0 && c < 160) { if (wall) { const t = 0.32 + 0.22 * HI(x / 12, z / 12, 3, 15); cr = t * 1.05; cg = t; cb = t * 0.94; e = 0.02 + l * 0.2 * Math.exp((g - y) / 8); } else { cr = cg = cb = 0.2; e = 0.02 + l * 0.03; } if (Tall(c) > 150) e = 0.45; }
        else if (c >= 170) { const k = 0.7 + 0.6 * h1; cr = 0.035 * k; cg = 0.055 * k; cb = 0.028 * k; e = l * 0.15; }
        else if (c === 163) { cr = 0.014; cg = 0.018; cb = 0.026; e = l * 0.05; }
        else if (c === 164) { cr = 0.05; cg = 0.075; cb = 0.038; e = l * 0.14; }
        else if (c === 165) { cr = cg = 0.09; cb = 0.1; e = 0.3; }
        else { cr = 0.1; cg = 0.1; cb = 0.095; e = l * 0.16; }
        const sg = SG * As * (0.85 + 0.45 * h1 * h1); face(th, slope, r, sg, sg, 0, e * v * far.LK, 0, -far.SURF, B8(cr * v), B8(cg * v), B8(cb * v), T_GS); nSurf++;
    };
    const flat = FarGround(ex, ez) < HILLTOP;                           // 平地：近的房子把遠方整個擋住的方向不畫剪影（牆是一顆一顆的點，剪影會從縫裡透出來變成一塊一塊的）
    for (let b = 0; b < HB; b++) {
        const th = (b + 0.5) / HB * TAU, cx = Math.cos(th), cz = Math.sin(th), dth = TAU / HB;
        let m = H[b * HR + HR - 1]; const m0 = m, re = Math.min(cx > 1e-6 ? (W - eye.x) / cx : cx < -1e-6 ? -eye.x / cx : 1e9, cz > 1e-6 ? (Z - eye.z) / cz : cz < -1e-6 ? -eye.z / cz : 1e9);
        let q = at[b]; const q1 = at[b + 1]; while (q < q1 && D4[q * 3 + 1] <= m) q++;
        let k = 0, prev = 1e9; for (; k < bin(re); k++) S[b * NR + k] = m; S[b * NR + k] = m;
        for (let r = re + 0.6; r < R1;) {
            const x = ex + cx * r, z = ez + cz * r, c = FarCode(x, z); if (c < 0) break;
            const kb = bin(r); while (k < kb) S[b * NR + ++k] = m;
            const g = FarGround(x, z), top = g + Tall(c), s = (top - ey) / r;
            if (s > edge[b]) { edge[b] = s; er[b] = c >= 170 ? Math.min((x >= F.x0 && z >= F.z0 && x < F.x0 + F.nx * F.c && z < F.z0 + F.nz * F.c ? F.c : C.c) / r / dth, 60) : 0; }      // er＝最高的地方是樹的話，那一格佔幾個方向
            if (s > m) {
                const wall = c > 0 && c < 160 && top > prev + 2;
                if (wall) {      // 正面看到的牆：一格窗一格窗放亮窗
                    const hb = top - g, tower = hb > 45, lit = tower ? 0.5 : 0.34, y0 = Math.max(ey + m * r, g + 0.5), w = r * dth, n = Math.min(3, Math.max(1, Math.round(w / 3.4)));
                    const thin = Math.min(1, (hb > 100 ? 3 : tower ? 1.8 : 1) * (900 / r) * (900 / r) * (w > 3.4 ? w / 3.4 / n : 1));      // 遠到一扇窗不到一個像素：照距離抽稀，才看得出一棟一棟
                    for (let fl = Math.floor((hb - 4.9) / FH) - 1; fl >= -1; fl--) {
                        const yc = fl < 0 ? g + 2 : g + 4 + fl * FH + 1.65; if (yc < y0) break;
                        for (let i = 0; i < n; i++) {
                            const a = Math.floor(x / 3.4), d = Math.floor(z / 3.4), h = HI(a, d, fl * 4 + i, 51), rk = h * 0.34 / lit; if (rk > far.RK || HI(a, d, fl * 4 + i, 55) > thin) continue;
                            const key = ((a + 4096) * 8192 + d + 4096) * 256 + (fl + 2) * 4 + i; if (seen.has(key)) continue; seen.add(key);
                            wins.push(rk, th + (HI(a, d, fl, 54 + i) - 0.5 + (n > 1 ? i - (n - 1) / 2 : 0)) * dth * 0.8, (yc - ey) / r, r, tower ? 2 : 0, HI(a, d, fl * 4 + i, 52), HI(a, d, fl * 4 + i, 53));
                        }
                    }
                }
                while (q < q1 && D4[q * 3 + 1] <= s) { const sl = D4[q * 3 + 1]; surf(D4[q * 3], sl, r, x, z, c, g, ey + sl * r, wall, D4[q * 3 + 2]); q++; }
                m = s;
            }
            prev = top; r += r < 420 ? 1.6 : Math.max(3, r * 0.005);
        }
        while (k < NR - 1) S[b * NR + ++k] = m;
        if (flat && m <= m0) edge[b] = -9;
    }
    // 天際線：樹頂一格一格的抹順（房子不抹）；山上近處的坡和樹也算進去，天空的光才不會從山坡透出來
    const line = new Float32Array(HB * 2).fill(-9);
    if (!flat) { Even(edge, er); Even(tree, tr); }
    for (let b = 0; b < HB; b++) { const near = flat ? -9 : Math.max(H[b * HR + HR - 1], tree[b] - 0.02); line[b * 2] = Math.max(edge[b], near); line[b * 2 + 1] = near; }
    // 2. 亮著的窗：太多的話，先亮的留下（調亮時本來就是一扇一扇亮起來）
    const nw = wins.length / 7; let cut = 9; if (nw > far.WINMAX) { const a = new Float32Array(nw); for (let i = 0; i < nw; i++) a[i] = wins[i * 7]; a.sort(); cut = a[far.WINMAX]; }
    let nWin = 0;
    for (let i = 0; i < nw; i++) {
        const o = i * 7, r = wins[o + 3]; if (wins[o] >= cut || leaf(wins[o + 1], wins[o + 2], i) || !open(wins[o + 1], wins[o + 2])) continue;
        const kind = wins[o + 4], h2 = wins[o + 5], h3 = wins[o + 6], cur = kind < 1 && h3 < 0.35; let em = (0.45 + 0.5 * h2) * (cur ? 0.55 : 1) * far.WK * clamp(1100 / r, 0.35, 1);
        const t = cur ? [255, 204, 140] : h3 < 0.7 ? [255, 242, 219] : h3 < 0.88 ? [255, 255, 255] : [219, 255, 240], hw = Math.max(0.00034, 0.75 / r), hh = Math.max(0.00026, 0.5 / r);
        face(wins[o + 1], wins[o + 2], r, hw, hh, kind, em, -far.WIN, Math.max(wins[o], 1e-4), t[0], t[1], t[2], T_WIN); nWin++;
    }
    // 3. 路燈
    let nLamp = 0;
    for (let i = 0; i < L.n; i++) {
        const lx = L.x[i], lz = L.z[i]; if (lx > ox && lx < ox + W && lz > oz && lz < oz + Z) continue;      // 視窗裡的燈 street.js 自己放
        const dx = lx - ex, dz = lz - ez, r = Math.hypot(dx, dz); if (r < 3 || r > 6500) continue;
        const th = (Math.atan2(dz, dx) + TAU) % TAU, b = Math.min(HB - 1, (th / TAU * HB) | 0), s = (L.y[i] - ey) / r; if (s < S[b * NR + bin(r)] || leaf(th, s, i) || !open(th, s)) continue;
        const k = L.k[i], lum = [2, 2.5, 2.5, 1.6][k] * far.LB / 1.6 * clamp(1500 / r, 0.4, 1), kind = k === 3 ? 2 : 1;
        if (r < 260) {      // 近的跟街上的路燈一樣是一團光點
            const n = clamp(Math.round(16000 / (r * r)), 6, 160), R = (1.1 + 0.006 * r) * 1.5;
            for (let a = 0; a < n; a++) { const y = HI(i, a, 91, 2) * 2 - 1, t = HI(i, a, 91, 3) * TAU, h = Math.sqrt(1 - y * y), u = HI(i, a, 91, 1), qq = a < n * 0.3 ? 0.03 + 0.11 * u : 0.14 + 1.86 * u * u, f = qq * R; list.add(lx - ox + Math.cos(t) * h * f, L.y[i] + y * f, lz - oz + Math.sin(t) * h * f, -Math.sin(t) * f * 0.3, 0, Math.cos(t) * f * 0.3, 0, f * 0.3, 0, kind, lum, qq, -13, 0, 0, 0, T_LAMP); }
        } else face(th, s, r, r < 900 ? 0.0011 : 0.0008, r < 900 ? 0.0009 : 0.0006, kind, lum, 0.06, -far.LAMP, 0, 0, 0, T_LAMP);
        nLamp++;
    }
    return { edge: line, nSurf, nWin, nWinAll: nw, nLamp };
}
