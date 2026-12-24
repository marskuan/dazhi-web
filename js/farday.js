// 0.80「原貌」：站在這裡看出去，模型範圍（1250×1250 公尺）以外的山、城市、河 → 一張白天的環景圖（街景的背景執行緒算；App 的 DzReal.cs 是同一套）
//   資料＝far.js 的遠景地圖（內政部地形、OpenStreetMap 房子和道路）。每個方向從近往遠走，露出來的部分才畫；房子的牆有樓層和窗、照太陽算亮面暗面，越遠越霧
import { FarDebug, FarOn } from './far.js';

const X0 = 0, X1 = 1250, Z0 = -375, Z1 = 875, R1 = 7800, TAU = Math.PI * 2, FH = 3.2;
const AZ = 146 * Math.PI / 180, EL = 43 * Math.PI / 180, SX = Math.sin(AZ) * Math.cos(EL), SY = Math.sin(EL), SZ = Math.cos(AZ) * Math.cos(EL), SH = Math.hypot(SX, SZ);
const hash = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const ENC = new Uint8ClampedArray(4097); for (let i = 0; i <= 4096; i++) { const v = i / 4096; ENC[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }
const tone = c => c * (1 + c * 0.16) / (1 + c * 0.60);
// 牆、屋頂的顏色（線性亮度）
const WALL = [[.42, .40, .355], [.52, .515, .49], [.30, .235, .19], [.20, .145, .105], [.36, .37, .36], [.17, .215, .235], [.46, .43, .37], [.27, .27, .265]], ROOF = [[.33, .32, .30], [.27, .265, .255], [.40, .39, .365], [.17, .25, .20], [.27, .13, .10], [.20, .27, .33]];
const FLAT = { 0: [.255, .25, .215], 160: [.17, .168, .165], 161: [.145, .145, .15], 162: [.24, .24, .235], 163: [.10, .165, .165], 164: [.15, .205, .075], 165: [.26, .265, .25] };

export function FarDay(ex, ey, ez, W = 3072, H = 512) {
    if (!FarOn()) return null;
    const { F, C, D } = FarDebug(), Fd = F.d, Cd = C.d, Dd = D.d;
    const ground = (x, z) => { let u = (x - D.x0) / D.c, v = (z - D.z0) / D.c; u = u < 0 ? 0 : u > D.nx - 1.001 ? D.nx - 1.001 : u; v = v < 0 ? 0 : v > D.nz - 1.001 ? D.nz - 1.001 : v; const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * D.nx + i; return ((Dd[o] * (1 - a) + Dd[o + 1] * a) * (1 - b) + (Dd[o + D.nx] * (1 - a) + Dd[o + D.nx + 1] * a) * b) * 0.1; };
    const code = (x, z) => { let a = (x - F.x0) / F.c, b = (z - F.z0) / F.c; if (a >= 0 && b >= 0 && a < F.nx && b < F.nz) return Fd[(b | 0) * F.nx + (a | 0)]; a = (x - C.x0) / C.c; b = (z - C.z0) / C.c; return a >= 0 && b >= 0 && a < C.nx && b < C.nz ? Cd[(b | 0) * C.nx + (a | 0)] : -1; };
    const tall = c => c < 1 ? 0 : c < 160 ? c * FH : c === 162 ? 8 : c >= 170 ? c - 168 : 0;
    const exit = (dx, dz) => Math.max(Math.min(Math.abs(dx) < 1e-6 ? 1e9 : ((dx > 0 ? X1 : X0) - ex) / dx, Math.abs(dz) < 1e-6 ? 1e9 : ((dz > 0 ? Z1 : Z0) - ez) / dz), 5);
    // 先粗略看一圈：最低、最高的仰角
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < 360; i++) { const a = (i + 0.5) / 360 * TAU, dx = Math.sin(a), dz = Math.cos(a), r0 = exit(dx, dz); for (let r = r0; r < R1; r += Math.max(6, r * 0.015)) { const x = ex + dx * r, z = ez + dz * r, c = code(x, z); if (c < 0) break; const g = ground(x, z), s = (g + tall(c) - ey) / r; if (r === r0) lo = Math.min(lo, (g - ey) / r); if (s > hi) hi = s; } }
    const e0 = Math.max(Math.atan(lo) - 0.01, -1.35), e1 = Math.min(Math.atan(hi) + 0.03, 1.2), k = H / (e1 - e0), px = new Uint8Array(W * H * 4);
    for (let i = 0; i < W; i++) {
        const a = ((i + 0.5) / W - 0.5) * TAU, dx = Math.sin(a), dz = Math.cos(a), cs = Math.max((dx * SX + dz * SZ) / SH, 0), hz = [.50 + .16 * cs * cs * .7, .64 + .08 * cs * cs * .7, .80 - .02 * cs * cs * .7];
        let row = 0, last = [0, 0, 0], prev = -1e9, r = exit(dx, dz), part = 0;
        for (; r < R1 && row < H; r += r < 1500 ? Math.max(2.4, r * 0.004) : Math.max(6, r * 0.0055)) {
            const x = ex + dx * r, z = ez + dz * r, c = code(x, z); if (c < 0) break;
            const g = ground(x, z), h = tall(c), y = g + h, f = (Math.atan((y - ey) / r) - e0) * k, wall = y - prev > 1.6 && c > 0 && c < 163; prev = y;
            if (f <= row + part) continue;
            const fog = 1 - Math.exp(-Math.max(r - 25, 0) / 2700); let q0 = 0, q1 = 0, q2 = 0, nl, cells = false;
            if (c > 0 && c < 160 || c === 162) {
                const u = hash(x / 15, z / 15, c), m = wall ? c === 162 ? [.34, .34, .33] : WALL[(u * 8) | 0] : c === 162 ? FLAT[161] : ROOF[((u * 11) | 0) % 6]; [q0, q1, q2] = m; const t = 0.84 + 0.32 * hash(x / 15, z / 15, 7); q0 *= t; q1 *= t; q2 *= t;
                if (wall) { const s = 4, gx = tall(code(x - s, z)) - tall(code(x + s, z)), gz = tall(code(x, z - s)) - tall(code(x, z + s)), l = Math.hypot(gx, gz); nl = l > 0.1 ? Math.max((gx * SX + gz * SZ) / l, 0) : Math.max(-(dx * SX + dz * SZ), 0); cells = c !== 162; } else nl = SY;
            } else if (c >= 170) { const u = hash(x / 5, z / 5), v = hash(x / 23, z / 23, 3); q0 = .046 + .034 * v; q1 = .078 + .030 * v; q2 = .024 + .008 * v; const t = 0.55 + 0.75 * u; q0 *= t; q1 *= t; q2 *= t; nl = 0.62 + 0.25 * -(dx * SX + dz * SZ); }
            else { [q0, q1, q2] = FLAT[c] || FLAT[0]; const t = 0.9 + 0.2 * hash(x / 9, z / 9); q0 *= t; q1 *= t; q2 *= t; nl = SY; }
            const amb = wall ? 0.42 : 0.55, put = (j, w) => {
                const fg = 1 - fog, o = (j * W + i) * 4; let a0 = q0 * w, a1 = q1 * w, a2 = q2 * w;
                a0 = tone(a0 * (1.86 * nl + amb * .86)) * fg + hz[0] * .98 * fog; a1 = tone(a1 * (1.72 * nl + amb)) * fg + hz[1] * .98 * fog; a2 = tone(a2 * (1.50 * nl + amb * 1.24)) * fg + hz[2] * .98 * fog;
                last[0] = ENC[(a0 * 4096) | 0]; last[1] = ENC[(a1 * 4096) | 0]; last[2] = ENC[(a2 * 4096) | 0]; px[o] = last[0]; px[o + 1] = last[1]; px[o + 2] = last[2]; px[o + 3] = 255;
            };
            const end = Math.min(f, H), n = Math.floor(end), bx = cells ? Math.floor((x * 0.9 + z * 0.9) / 3.4) : 0;
            for (let j = row; j < n; j++) { let w = 1; if (cells) { const yy = ey + Math.tan(e0 + (j + 0.5) / k) * r - g, fl = yy / FH, t = fl - Math.floor(fl); w = t > 0.30 && t < 0.80 ? 0.52 + 0.30 * hash(bx, Math.floor(fl), 5) : 1.04; } put(j, w); }
            if (n > row) row = n; part = end - n;
            if (row < H) { const o = (row * W + i) * 4; put(row, 1); px[o + 3] = Math.round(part * 255); }
        }
        for (let j = row + 1; j < Math.min(row + 5, H); j++) { const o = (j * W + i) * 4; px[o] = last[0]; px[o + 1] = last[1]; px[o + 2] = last[2]; }      // 上緣往上補幾格顏色（透明的），放大時邊緣才不會黑
    }
    return { px, w: W, h: H, e0, k: 1 / (e1 - e0) };
}
