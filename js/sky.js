// 天空與燈光的計算：Unity 版 DzSky.cs、DzSkyGlow.cs、DzColorWave.cs，以及 DzSkyMode.cs 裡跟畫面亮度有關的算式
//   座標跟 Unity 版一樣：x 東、y 上、z 北（公尺）；向量一律用 [x, y, z] 陣列
//   U＝全域著色器參數（等同 Unity 的 Shader.SetGlobal*，名稱也一樣）；畫的時候每個著色器自己去 U 找同名的值
import { Plan } from './plan.js';
export const U = {};
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const clamp01 = x => clamp(x, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const lerpC = (a, b, t) => a + (b - a) * clamp01(t);                 // Mathf.Lerp（t 夾在 0…1）
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const log10 = x => Math.log(x) / Math.LN10;
const v3lerp = (a, b, t) => { t = clamp01(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const v3mul = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const v3s = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const v3add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const LUMA = [0.2126, 0.7152, 0.0722];

// ------------------------------------------------------------------ 調光面板（DzSplatParams）
export const prm = {
    density: 0.8, bright: 1.0, temp: 0, sat: 1, hue: 0,
    // 街景用的是真實燈色（REAL_*）；下面三個是桌上模型光點的顏色
    colHome: [1.0, 0.70, 0.42], colShop: [1.0, 0.55, 0.26], colTower: [0.80, 0.86, 1.0],
};
// 0.76 換顏色：三種光（住家、店面、高樓）各自換成一個指定的顏色，亮度照原本的
//   mode 0＝原本的顏色、1＝整體同一個色相（「色相」滑桿）、2＝隨機配色。cur＝畫面上現在的（慢慢換過去）、k＝DEMO 和「我的設計」開著時退到 0
//   一個顏色記成一個數：彩度 0…100 × 1000 ＋ 色相 0…360（著色器的 PaintCol 用同一種）
export const Paint = {
    mode: 0, tint: 210, pal: [[250, 100], [330, 45], [80, 100]], k: 1, cur: null, amt: 0, mono: 0, v: [0, 0, 0, 0],
    // 整體一個色相：彩度分三層，亮的地方淡一點，才看得出層次
    want() { return Paint.mode === 1 ? [[Paint.tint, 100], [Paint.tint, 84], [Paint.tint, 55]] : Paint.pal; },
    // 正要換過去的顏色（滑桿的漸層用：不用等畫面慢慢換完）
    aim() { return Paint.mode ? [...Paint.want().map(c => Math.round(c[1]) * 1000 + Math.min(c[0], 359.99)), Math.round(clamp01(Paint.k) * 100)] : [0, 0, 0, 0]; },
    // 隨機：住家（最多的那一種）鮮豔，店面換一個色相、淡一點，高樓跳到對面。跟上一次至少差 50°
    random(rnd = Math.random) {
        const was = Paint.want()[0][0], h = (was + 50 + rnd() * 260) % 360, s = rnd() < 0.5 ? 1 : -1, at = d => ((h + s * d) % 360 + 360) % 360, R = (a, b) => a + (b - a) * rnd();
        Paint.pal = [[h, Math.round(R(88, 100))], [at(R(45, 95)), Math.round(R(35, 70))], [at(R(150, 215)), Math.round(R(85, 100))]]; Paint.mode = 2;
    },
    tick(dt, snap = false) {
        const w = Paint.want(), on = Paint.mode > 0;
        if (!Paint.cur || snap || Paint.amt <= 0) Paint.cur = w.map(c => [...c]);
        else if (on) { const q = 1 - Math.exp(-dt / 0.07); Paint.cur.forEach((c, i) => { const d = ((w[i][0] - c[0]) % 360 + 540) % 360 - 180; c[0] = (c[0] + d * q + 360) % 360; c[1] += (w[i][1] - c[1]) * q; }); }
        const to = (a, b) => snap ? b : a + clamp(b - a, -dt / 0.25, dt / 0.25); Paint.amt = to(Paint.amt, on ? 1 : 0); if (on) Paint.mono = Paint.amt <= dt / 0.25 ? +(Paint.mode === 1) : to(Paint.mono, Paint.mode === 1 ? 1 : 0);
        const a = Math.round(Paint.amt * clamp01(Paint.k) * 100); Paint.v = a > 0 ? [...Paint.cur.map(c => Math.round(c[1]) * 1000 + Math.min(c[0], 359.99)), a + Paint.mono * 0.99] : [0, 0, 0, 0]; U._DzPaint = Paint.v;
    },
};
export function PaintCol(e) { const s = Math.floor(e / 1000), h = (e - s * 1000) / 60; return [0, 4, 2].map(o => { const k = lerp(1, clamp01(Math.abs((h + o) % 6 - 3) - 1), s * 0.01); return k * k; }); }
const paintI = c => { c = c.map(v => Math.max(v, 0)); return 0.35 * Math.max(...c) + 0.4 * dot(c, LUMA) + (c[0] + c[1] + c[2]) / 12; };      // 看起來多亮：每種顏色換上去都差不多亮（只看能量的話，綠的會特別亮）
export function PaintC(c, kind, P = Paint.v) { const am = Math.floor(P[3]) * 0.01; if (am <= 0) return c; const q = PaintCol(P[kind]); return v3lerp(c, v3s(q, paintI(c) / Math.max(paintI(q), 0.05)), am); }
export function applyParams() {
    U._DzDensity = prm.density; U._DzBright = prm.bright;
    U._DzTemp = prm.temp; U._DzSat = prm.sat; U._DzHue = prm.hue;
    U._DzColHome = [...prm.colHome, 1]; U._DzColShop = [...prm.colShop, 1]; U._DzColTower = [...prm.colTower, 1];
}

// DzControlUI.Grade：白平衡、色相、彩度（彩度不夾上限）
export function Grade(c, temp, hue, sat, clampSat = false) {
    const tw = clamp(temp, -1, 1);
    const wb = tw >= 0 ? v3lerp([1, 1, 1], [1.22, 1, 0.62], tw) : v3lerp([1, 1, 1], [0.68, 0.88, 1.32], -tw);
    c = v3mul(c, wb);
    const a = hue * D2R, ca = Math.cos(a), sa = Math.sin(a), k = [0.57735, 0.57735, 0.57735];
    const kc = cross(k, c), kd = dot(k, c) * (1 - ca);
    c = [c[0] * ca + kc[0] * sa + k[0] * kd, c[1] * ca + kc[1] * sa + k[1] * kd, c[2] * ca + kc[2] * sa + k[2] * kd];
    const l = dot(c, LUMA); let s = Math.max(sat, 0); if (clampSat) s = Math.min(s, 1);
    return [Math.max(l + (c[0] - l) * s, 0), Math.max(l + (c[1] - l) * s, 0), Math.max(l + (c[2] - l) * s, 0)];
}
// DzSkyMode.GradeC：跟著色器的 Grade 一樣，但彩度用 Vector3.Lerp（夾在 1 以內）
const GradeC = (c, kind) => Grade(PaintC(c, kind), U._DzTemp ?? 0, U._DzHue ?? 0, U._DzSat ?? 1, true);

// ------------------------------------------------------------------ DzSky
export const Site = { lat: 25.080, lon: 121.553, sqm: 17.8, k: 0.30, domeAz: 200, dome: 1.0 };   // 大直・現在
const L_DARK = Math.pow(10, 0.4 * (22 - 21.2));
const L_CITY = Math.pow(10, 0.4 * (22 - 17.8)) - L_DARK;
export const Eq = (raDeg, decDeg) => { const a = raDeg * D2R, d = decDeg * D2R; return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; };
const GAL_N = Eq(192.85948, 27.12825), GAL_C = Eq(266.40500, -28.93617), GAL_H = Eq(318.00439, 48.32964);
export function LightAmount(bright, density, temp) {
    const spec = temp < 0 ? 1 + 0.6 * -temp : 1 - 0.35 * temp;
    return Math.max(bright, 0) * Math.max(density, 0) / 0.8 * spec;
}
export const SqmFromLight = f => clamp(22 - 2.5 * log10(L_DARK + L_CITY * Math.max(f, 0)), 16, 21.6);
export const SrcW = [7239, 10539, 15];
export function CityTint(home, shop, tower, temp, hue, sat) {
    const mix0 = v3add(v3add(v3s(home, SrcW[0]), v3s(shop, SrcW[1])), v3s(tower, SrcW[2]));
    const mixG = v3add(v3add(v3s(Grade(PaintC(home, 0), temp, hue, sat), SrcW[0]), v3s(Grade(PaintC(shop, 1), temp, hue, sat), SrcW[1])), v3s(Grade(PaintC(tower, 2), temp, hue, sat), SrcW[2]));
    let r = [mixG[0] / Math.max(mix0[0], 1e-4), mixG[1] / Math.max(mix0[1], 1e-4), mixG[2] / Math.max(mix0[2], 1e-4)];
    const l = dot(r, LUMA);
    if (l < 1e-4) return [1, 1, 1];
    return [clamp(r[0] / l, 0.15, 3), clamp(r[1] / l, 0.15, 3), clamp(r[2] / l, 0.15, 3)];
}
export const Nelm = sqm => 7.93 - 5 * log10(Math.pow(10, 4.316 - sqm / 5) + 1);
export const City = sqm => clamp01((21.4 - sqm) / 3.5);
export const SqmAt = (sqm, sinAlt) => sqm - (0.4 + 1.4 * City(sqm)) * Math.pow(1 - clamp01(sinAlt), 3);
export function SqmAtDir(sqm, w, s) {
    let da = Math.atan2(w[0], w[2]) - s.domeAz * D2R;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    return SqmAt(sqm, w[1]) - s.dome * 1.3 * Math.exp(-da * da / 0.5) * Math.pow(1 - clamp01(w[1]), 5);
}
export const Airmass = sinAlt => { const s = Math.max(sinAlt, 0); return 1 / (s + 0.025 * Math.exp(-11 * s)); };
export function LstDeg(utcMs, lonDeg) {
    const jd = utcMs / 86400000 + 2440587.5;
    const g = (280.46061837 + 360.98564736629 * (jd - 2451545.0) + lonDeg) % 360.0;
    return g < 0 ? g + 360 : g;
}
// 赤道直角座標 → 世界。回傳三列（東、上、北）；world＝M × eq
export function EqToWorld(utcMs, lat, lon) {
    const L = LstDeg(utcMs, lon) * D2R, p = lat * D2R;
    const sL = Math.sin(L), cL = Math.cos(L), sp = Math.sin(p), cp = Math.cos(p);
    return [[-sL, cL, 0], [cp * cL, cp * sL, sp], [-sp * cL, -sp * sL, cp]];
}
export function SkyApply(M, sqm, s, fade, tint = [1, 1, 1]) {
    U._DzSkyCityTint = [tint[0], tint[1], tint[2], 1];
    U._DzSkyDome = [s.domeAz * D2R, s.dome, 0, 0];
    U._DzSkyM = new Float32Array([M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]]);   // GLSL mat3（直排）
    U._DzSkySqm = sqm; U._DzSkyK = s.k; U._DzSkyCity = City(sqm); U._DzSkyFade = fade;
    U._DzGalN = [...GAL_N, 0]; U._DzGalC = [...GAL_C, 0]; U._DzGalH = [...GAL_H, 0];
}
// 星表（DzStars.bytes）：每顆 7 個 float＝赤道單位向量 x y z、星等、顏色 r g b
export function CountVisible(s, M, sqm, site) {
    let n = 0; const k = site.k;
    for (let i = 0; i + 7 <= s.length; i += 7) {
        const sa = M[1][0] * s[i] + M[1][1] * s[i + 1] + M[1][2] * s[i + 2];
        if (sa <= 0) continue;
        const me = s[i + 3] + k * (Airmass(sa) - 1);
        const w = [M[0][0] * s[i] + M[0][1] * s[i + 1] + M[0][2] * s[i + 2], sa, M[2][0] * s[i] + M[2][1] * s[i + 1] + M[2][2] * s[i + 2]];
        if (me <= Nelm(SqmAtDir(sqm, w, site))) n++;
    }
    return n;
}
// 晚上（19:00–05:00）用現在；白天改用「今晚 21:00」
export const test = { utcMs: 0, snap: false };   // 對照測試用：固定時刻、適應亮度不要慢慢追
export function SimTime() {
    if (test.utcMs) return { ms: test.utcMs, sim: true, local: new Date(test.utcMs) };
    const now = new Date(), sim = now.getHours() >= 5 && now.getHours() < 19;
    if (!sim) return { ms: now.getTime(), sim, local: now };
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21, 0, 0);
    return { ms: t.getTime(), sim, local: t };
}

// ------------------------------------------------------------------ DzSkyGlow：街景裡往上的光 → 大氣散射 → 天空亮度
export const SkyGlow = (() => {
    const AZ = 48, EL = 12, CH = 5;
    const BA0 = 3.0e-4, HA = 1500, BR0 = 1.16e-5, HR = 8000, GHG = 0.65, NAT = 1.71e-4;
    let nx = 0, ny = 0, G = 0, Ug = null;
    let ZF = null; const NZ = Plan.N;                   // 0.54 每格四區各佔幾成（Plan）→ Trace 另外分區記一份，「我的設計」照每區的上限加起來
    const Mbar = new Float32Array(CH);
    const st = { AZ, EL, CH, Ready: false, Kc: 0, LocZen0: 0, Cal: 0, CityShare: 0, PhysRatio: 0, T0: null, tex: new Float32Array(AZ * EL * 4), texDirty: false, LastFlux: 0, LastLocalZen: 0, Mbar };
    const PhA = c => (1 - GHG * GHG) / (4 * Math.PI * Math.pow(1 + GHG * GHG - 2 * GHG * c, 1.5));
    const PhR = c => 3 / (16 * Math.PI) * (1 + c * c);
    const Ext = h => BA0 * Math.exp(-h / HA) + BR0 * Math.exp(-h / HR);
    const ElDeg = j => 90 * Math.pow((j + 0.5) / EL, 1.5);

    function CityKernel(r0, r1) {
        const NH = 40, NR = 40; let sum = 0;
        const qh = Math.pow(30000 / 5, 1 / NH), qr = Math.pow(r1 / r0, 1 / NR);
        for (let a = 0; a < NH; a++) {
            const h0 = 5 * Math.pow(qh, a), h = h0 * Math.sqrt(qh), dh = h0 * (qh - 1);
            const tUp = Math.exp(-(BA0 * HA * (1 - Math.exp(-h / HA)) + BR0 * HR * (1 - Math.exp(-h / HR))));
            for (let c = 0; c < NR; c++) {
                const ra = r0 * Math.pow(qr, c), r = ra * Math.sqrt(qr), dr = ra * (qr - 1);
                const rho = Math.sqrt(r * r + h * h), ct = h / rho;
                const tIn = Math.exp(-rho * 0.5 * (Ext(0) + Ext(h)));
                const cs = -ct;
                sum += 2.0 * Math.PI * r * dr * (ct / Math.PI) / (rho * rho) * tIn * (BA0 * Math.exp(-h / HA) * PhA(cs) + BR0 * Math.exp(-h / HR) * PhR(cs)) * dh * tUp;
            }
        }
        return sum;
    }
    // 站在 stand：模型裡每一格往上的光，在每個方向的天空造成多少亮度。回傳 [種類][高度][方位]
    function Trace(stand) {
        const T = new Float32Array((ZF ? 1 + NZ : 1) * CH * EL * AZ);
        if (!Ug) return T;
        const NS = 16, q = Math.pow(6000 / 4, 1 / NS); let soft = 0.35 * G; soft *= soft;
        const acc = new Float64Array(CH), accz = new Float64Array(NZ * CH), ext0 = Ext(0), pa = (1 - GHG * GHG) / (4 * Math.PI), pb = 1 + GHG * GHG, pc = 2 * GHG;
        // 先把有光的格子挑出來，記下每格的中心
        const cells = [];
        for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) { const o = (cy * nx + cx) * CH; if (Ug[o] + Ug[o + 1] + Ug[o + 2] + Ug[o + 3] + Ug[o + 4] > 0) cells.push(cy * nx + cx); }
        const n = cells.length, CX = new Float64Array(n), CZ = new Float64Array(n), WC = new Float64Array(n);
        for (let c = 0; c < n; c++) { CX[c] = (cells[c] % nx + 0.5) * G; CZ[c] = (Math.floor(cells[c] / nx) + 0.5) * G; }
        for (let j = 0; j < EL; j++) {
            const el = ElDeg(j) * D2R, ce = Math.cos(el), se = Math.sin(el);
            for (let i = 0; i < AZ; i++) {
                const az = (i + 0.5) / AZ * 2 * Math.PI;
                const dx = Math.sin(az) * ce, dz = Math.cos(az) * ce, dy = se;
                acc.fill(0); accz.fill(0); WC.fill(0);
                let tau = 0;
                // 這個方向上，每一格的光有多少散射進眼睛（跟光的種類、分區無關）→ 先整條視線加完，最後才乘每格的光
                for (let a = 0; a < NS; a++) {
                    const s0 = 4 * Math.pow(q, a), s = s0 * Math.sqrt(q), ds = s0 * (q - 1);
                    const px = stand[0] + dx * s, pz = stand[2] + dz * s, h = 1.6 + dy * s;
                    if (h > 8000) break;
                    const ext = Ext(h); tau += ext * ds;
                    const ba = BA0 * Math.exp(-h / HA), br = BR0 * Math.exp(-h / HR), tEye = Math.exp(-tau + ext * ds * 0.5);
                    const k0 = G * G / Math.PI * ds * tEye, ke = -0.5 * (ext0 + ext), h2 = h * h + soft, hdy = h * dy;
                    for (let c = 0; c < n; c++) {
                        const rx = px - CX[c], rz = pz - CZ[c];
                        const r2 = rx * rx + rz * rz + h2, rho = Math.sqrt(r2), ct = h / rho;
                        if (ct < 0.12) continue;
                        const cs = -(rx * dx + rz * dz + hdy) / rho, pd = pb - pc * cs;                    // pd^1.5＝pd·√pd（PhA）
                        WC[c] += k0 * ct / r2 * Math.exp(rho * ke) * (ba * pa / (pd * Math.sqrt(pd)) + br * PhR(cs));
                    }
                }
                for (let c = 0; c < n; c++) {
                    const w = WC[c]; if (w === 0) continue;
                    const o = cells[c] * CH, zo = cells[c] * NZ;
                    for (let k = 0; k < CH; k++) acc[k] += Ug[o + k] * w;
                    if (ZF) for (let z = 0; z < NZ; z++) { const fz = ZF[zo + z]; if (fz <= 0) continue; for (let k = 0; k < CH; k++) accz[z * CH + k] += Ug[o + k] * w * fz; }
                }
                for (let k = 0; k < CH; k++) T[(k * EL + j) * AZ + i] = acc[k];
                if (ZF) for (let z = 0; z < NZ; z++) for (let k = 0; k < CH; k++) T[(((1 + z) * CH + k) * EL + j) * AZ + i] = accz[z * CH + k];
            }
        }
        return T;
    }
    // 載入分三段：Prepare（讀檔）→ Trace（模型正中央那一份，在背景執行緒算）→ Finish（校正）
    //   背景執行緒用 SetSource 拿到同一份資料，之後每站到一個新地方就在那裡 Trace（主畫面才不會卡住）
    const Source = () => ({ nx, ny, G, Ug, ZF });
    function SetSource(s) { nx = s.nx; ny = s.ny; G = s.G; Ug = s.Ug; ZF = s.ZF; }
    const Center = () => [nx * G * 0.5, 0, ny * G * 0.5];
    // 分區資料比天空晚到：補上每格屬於哪一區（之後要重新 Trace）
    function SetZones() { ZF = Plan.CellFrac(nx, ny, G); }
    function Prepare(buf) {
        if (!buf || buf.byteLength < 12) return false;
        const dv = new DataView(buf);
        nx = dv.getInt32(0, true); ny = dv.getInt32(4, true); G = dv.getFloat32(8, true);
        Ug = new Float32Array(nx * ny * CH);
        Ug.set(new Float32Array(buf.slice(12, 12 + Math.min(Ug.length * 4, (buf.byteLength - 12) & ~3))));
        for (let k = 0; k < CH; k++) { let s = 0; for (let o = 0; o < nx * ny; o++) s += Ug[o * CH + k]; Mbar[k] = s / (nx * ny); }
        SetZones();
        return true;
    }
    function Finish(T0) {
        const R0 = Math.sqrt(nx * G * ny * G / Math.PI);
        st.Kc = CityKernel(R0, 30000);
        st.T0 = T0;
        st.LocZen0 = 0; for (let i = 0; i < AZ; i++) st.LocZen0 += (st.T0[(0 * EL + EL - 1) * AZ + i] + st.T0[(1 * EL + EL - 1) * AZ + i]) / AZ;
        const F0 = Mbar[0] + Mbar[1], phys = st.Kc * F0 + st.LocZen0;
        if (phys <= 0) return;
        st.PhysRatio = L_CITY * NAT / phys; st.Cal = L_CITY / phys; st.CityShare = st.Kc * F0 / phys;
        st.Ready = true;
    }
    function Coef(bright, density, c) {
        const b = Math.max(bright, 0), d = Math.max(density, 0), wx = WinFrac(b, d);
        const bins = Bins(Math.min(wx, 1)), m = Math.max(wx, 1);
        c[0] = b * d / 0.8; c[1] = bins[0] * m; c[2] = bins[1] * m; c[3] = bins[2] * m; c[4] = bins[3] * m;
    }
    const Lum = c => Math.max(dot(c, LUMA), 1e-5);
    // 0.54 我的設計：模型裡的光照分區上限重新加起來（mix＝0 現在、1 我的設計）；回傳的陣列只有前面那一份（CH 種光）
    let planT = null, planSrc = null, planKey = '';
    function PlanT(T, bright, mix) {
        const n = CH * EL * AZ;
        if (mix <= 0 || !T || T.length < (1 + NZ) * n) return T;
        const key = bright + ',' + mix;
        if (planT && planSrc === T && planKey === key) return planT;
        const out = new Float32Array(n);
        const sk = new Float32Array(NZ * CH);
        for (let z = 0; z < NZ; z++) for (let k = 0; k < CH; k++) sk[z * CH + k] = k === 0 ? Plan.LampK(z, bright) * Plan.QUOTA_LAMP : Plan.WinK(z, bright);   // 街燈：開幾成 × 燈具全遮光後往上只剩三成
        for (let k = 0; k < CH; k++) for (let o = 0; o < EL * AZ; o++) {
            let d = 0;
            for (let z = 0; z < NZ; z++) d += sk[z * CH + k] * T[((1 + z) * CH + k) * EL * AZ + o];
            const a = T[k * EL * AZ + o]; out[k * EL * AZ + o] = a + (d - a) * mix;
        }
        planT = out; planSrc = T; planKey = key;                    // 每次新開一份：Eval 用 T !== lastT 判斷要不要重算貼圖
        return out;
    }
    // 我的設計：光色照規劃變暖（不跟白平衡滑桿）→ 散射少一些
    const PlanSpec = (spec, mix) => spec + (1 - 0.35 * Plan.WARM - spec) * mix;
    // 模型外的臺北：我的設計＝全臺北夜空額度（往上的光固定只剩現在的 QUOTA，亮度滑桿再推也不會變多）
    const CityPart = (F, spec, mix) => {
        const a = st.Kc * F * st.Cal * spec / L_CITY, b = st.Kc * (Plan.QUOTA_LAMP * Mbar[0] + Plan.QUOTA_WIN * Mbar[1]) * st.Cal * PlanSpec(spec, 1) / L_CITY;
        return a + (b - a) * mix;
    };
    // 比較用（不動貼圖）：站在 T 那裡，天頂的燈量（城市＋模型裡的光；1＝大直現在）
    function Zenith(T, bright, density, temp, mix) {
        if (!st.Ready) return LightAmount(bright, density, temp);
        if (!T) T = st.T0;
        const c = new Float32Array(CH); Coef(bright, density, c);
        const spec = temp < 0 ? 1 + 0.6 * -temp : 1 - 0.35 * temp;
        const F = c[0] * Mbar[0] + c[1] * Mbar[1] + c[2] * Mbar[2] + c[3] * Mbar[3] + c[4] * Mbar[4];
        const Tp = PlanT(T, bright, mix), k = st.Cal * PlanSpec(spec, mix); let zen = 0;
        for (let o = AZ * (EL - 1); o < AZ * EL; o++) for (let q = 0; q < CH; q++) zen += c[q] * Tp[q * AZ * EL + o] * k / AZ;
        return CityPart(F, spec, mix) + zen / L_CITY;
    }
    const cf = new Float32Array(CH); let lastT = null, lastKey = '';
    // 回傳「城市那一部分」的燈量（1＝大直現在）；tint＝往上的光的顏色跟預設比；模型內的光照方向存進 st.tex（_DzSkyLocal）
    function Eval(T, bright, density, temp, lamp0, win0, lampG, winG) {
        if (!st.Ready) return { f: LightAmount(bright, density, temp), tint: [1, 1, 1] };
        if (!T) T = st.T0;
        const pm = Plan.M;
        T = PlanT(T, bright, pm);
        Coef(bright, density, cf);
        const spec = temp < 0 ? 1 + 0.6 * -temp : 1 - 0.35 * temp;
        const fl = cf[0] * Mbar[0], fw = cf[1] * Mbar[1] + cf[2] * Mbar[2] + cf[3] * Mbar[3] + cf[4] * Mbar[4], F = fl + fw;
        st.LastFlux = F;
        let ref0 = v3add(v3s(lamp0, Mbar[0]), v3s(win0, Mbar[1])); ref0 = v3s(ref0, 1 / Lum(ref0));
        let rl = v3s(lampG, 1 / Lum(lampG)), rw = v3s(winG, 1 / Lum(winG));
        rl = [rl[0] / ref0[0], rl[1] / ref0[1], rl[2] / ref0[2]]; rw = [rw[0] / ref0[0], rw[1] / ref0[1], rw[2] / ref0[2]];
        let tint = [1, 1, 1];
        if (F > 1e-6) { const c = v3s(v3add(v3s(rl, fl), v3s(rw, fw)), 1 / F); tint = [clamp(c[0], 0.15, 3), clamp(c[1], 0.15, 3), clamp(c[2], 0.15, 3)]; }
        const key = [bright, density, temp, pm, ...rl, ...rw].map(x => x.toFixed(5)).join(',');
        if (T !== lastT || key !== lastKey) {
            lastT = T; lastKey = key;
            const k = st.Cal * PlanSpec(spec, pm), N = AZ * EL; let zen = 0;
            for (let o = 0; o < N; o++) {
                const l = cf[0] * T[o] * k, w = (cf[1] * T[N + o] + cf[2] * T[2 * N + o] + cf[3] * T[3 * N + o] + cf[4] * T[4 * N + o]) * k;
                st.tex[o * 4] = l * rl[0] + w * rw[0]; st.tex[o * 4 + 1] = l * rl[1] + w * rw[1]; st.tex[o * 4 + 2] = l * rl[2] + w * rw[2]; st.tex[o * 4 + 3] = 1;
                if (o >= AZ * (EL - 1)) zen += (l + w) / AZ;
            }
            st.LastLocalZen = zen; st.texDirty = true;
        }
        U._DzSkyLocalK = 1;
        return { f: CityPart(F, spec, pm), tint };
    }
    return Object.assign(st, { Prepare, Finish, Source, SetSource, SetZones, Center, Trace, Coef, Eval, Zenith });
})();

// ------------------------------------------------------------------ DzSkyMode 的設定值（手機版用的就是程式裡的預設值）
export const K = {
    AMB: 2.2, WALL: 4.0, CORE: 1.5, HALO: 0.03, STREAK: 0.5, GS_L: 1.0, GS_AMB: 1.6,
    WIN: 1.6, BODY: 0.85, BLOOM: 0.45, DOT_A: 0.9, SPARK: 5, LINE: 1.8, LINE_GLOW: 1.1, SOLID: 0.12, SHADOW: 0.85,
    FX_ENTER: 4.5, REST: 1, PT_SIZE: 0.8, PT_GAIN: 1.6, VEIL_C: 0, VEIL_A: 0, HARD: 1,
    DENS: 1, DENS_DARK: 0.9, PT_PX: 0.7, COPIES: 13,
    P3_WAVE: 0.5, P3_FAR: 4, P3_NEAR: 1, GRADE: 0.75, SPEC: 1.4, SPEC_N: 20, TURB: 1, EDGE_GLOW: 0.5, EDGE_HOLD: 0.6,
    P3_R: 0.005, P3_RHO: 20000, P3_MINPX: 0.8, P3_MAXPX: 2.5, P3_GROW: 9, P3_LOOSE: 0.16, P3_SHADE: 1, P3_AMB: 0.45, P3_DIF: 1.1,
    PAR_MAX: 1.2, PAR_BACK: 10,
    TRAIL: 1.9, HOLD: 0.9, DIM: 0.35, STIR_ON: 4, STIR_GAP: 12, STIR: -1,      // 0.86 拖影：抖的時候光點走過的路留幾秒（0＝完全不留）；平常點狀的時候留幾秒、留幾成亮（只墊在縫裡）；隔多久抖一次、抖多久（trail.js 的 Stir）；STIR＝測試用，0 一直點狀、1 一直抖
    BRIGHT_SHOW: 0.65, E0: 0.0102, AE: 0.4, STAR_K: 2600, L_REF: 150, GLARE_L: 146,
    STAR_TEX_K: 1, SKY_AE: 0.45, SKY_AE0: 0.72, SKY_E0: 0.0087, STAR_EXTRA: 2.5,
    BLACK: 1.0, MW_GAIN: 8.5, VEIL: 0.011, GRAIN_ADD: 0.0028, GRAIN_MUL: 0.04, VIGNETTE: 0.30, FOG_M: 1500,
    GLARE: 0.32, SPIKE: 0.16, GLARE_PX: 20,
    NAT: 1.71e-4, WIN_CD: 40, LM_GAIN: 1, LM_SKY: 1, WIN_SHOW: 0.15, STREET_ADAPT: 1, STREET_ALBEDO: 0.3, S0: 0.005, AS: 0.6,
    WIN_FULL: 4, HILL_AMB: 3,
    CLOUD: 0, CLOUD_K: 2.8, CLOUD_PT: 0.9, CLOUD_SMOOTH: 0, CLOUD_HDR: 0.8, CLOUD_LREF: 77, CLOUD_WIND: 6,
};
const REAL_HOME = [1.0, 0.80, 0.58, 1], REAL_SHOP = [1.0, 0.88, 0.72, 1], REAL_TOWER = [0.84, 0.91, 1.0, 1];
// 街景模組（street.js）載入後給的數字：光照圖的單位、整個模型的平均
export const St = { LM_LAMP_MAX: 1, LM_WIN_MAX: 1, LM_SKY_MAX: 1, LmMean: 0 };

export const EnterMix = t => 1 - smooth(0, 1, t / K.FX_ENTER);
export const TripDur = (dist, real = false) => real ? clamp(1.9 + dist / 130, 2, 3.2) : clamp(1.8 + dist / 250, 1.9, 2.6);      // 0.86 走到下一個地方幾秒（以前 5.5～8 秒，而且要先等算完）。原貌照實走完，久一點
export const GlareL = f => K.GLARE_L * Math.max(f, 0);
export const GlareView = camUp => lerpC(1, 0.4, camUp);
export const AdaptTarget = (sqm, f, camUp) => Math.pow(10, -0.4 * (sqm - 22)) + GlareL(f) * GlareView(camUp);
export const EyeSqm = (sqm, f) => 22 - 2.5 * log10(Math.pow(10, -0.4 * (sqm - 22)) + GlareL(f) * 0.6);
export const Exposure = L => K.E0 * Math.pow(Math.max(L, 0.5), -K.AE);
export const Bins = t => [clamp01(t * 4), clamp01(t * 4 - 1), clamp01(t * 4 - 2), clamp01(t * 4 - 3)];
export const WinFrac = (bright, density) => Math.max(bright, 0) / K.WIN_FULL * Math.max(density, 0) / 0.8;
// lum＝street.js 的 StreetLum(eye)：{ ok, lamp, win:[4] }
export function StreetL(lum, camUp) {
    if (!lum || !lum.ok) return 0;
    const b = Math.max(U._DzBright, 0), d = Math.max(U._DzDensity, 0), wx = WinFrac(b, d), bn = Bins(Math.min(wx, 1));
    const v = lum.lamp * b * d / 0.8 + (lum.win[0] * bn[0] + lum.win[1] * bn[1] + lum.win[2] * bn[2] + lum.win[3] * bn[3]) * Math.max(wx, 1);
    // 注意：Unity 的 Mathf.SmoothStep(0.1, 0.9, t)＝0.1 到 0.9 之間的平滑內插（不是著色器的 smoothstep）
    return v * K.STREET_ALBEDO / K.NAT * K.LM_GAIN * K.STREET_ADAPT * lerp(1, 0.03, 0.1 + 0.8 * smooth(0, 1, camUp));
}
// 相機本來會把亮度的變化補掉將近九成 → 補完再乘 亮度^BRIGHT_SHOW（100% 時＝1），拉滑桿才看得出來（App 0.53 同一套）
export function AdaptCombine(Lsky, Lstreet) {
    const kL = Math.pow(Math.max(U._DzBright, 0.05), -K.BRIGHT_SHOW / K.AE);
    if (Lstreet <= 1e-3) return Lsky * kL;
    const es = Exposure(Lsky), et = K.S0 * Math.pow(Lstreet, -K.AS), e = 1 / (1 / es + 1 / et);
    return Math.pow(K.E0 / e, 1 / K.AE) * kL;
}
export function LensGlobals(sqm, f, tint, Ladapt, camUp, time) {
    U._DzLens = 1;
    const E = Exposure(Ladapt), eRel = E / Exposure(K.L_REF);
    U._DzCloud = [K.CLOUD, K.CLOUD_K * Math.pow(Math.max(Exposure(K.CLOUD_LREF) / E, 1), K.CLOUD_HDR), time * K.CLOUD_WIND, K.CLOUD_PT];
    U._DzCloudB = [K.CLOUD_SMOOTH, 0, time, K.CLOUD_WIND];
    const Lsk = Math.max(AdaptTarget(sqm, f, camUp), 2);
    const Esky = K.SKY_E0 * Math.pow(Math.min(Lsk, K.L_REF) / 2, -K.SKY_AE0) * Math.pow(Math.max(Lsk / K.L_REF, 1), -K.SKY_AE);
    U._DzExp = Esky; U._DzSkyStarsOn = 0; U._DzSkyDirect = 1; U._DzSkyStarsK = K.STAR_TEX_K / K.SKY_E0; U._DzSkyStarsX = K.STAR_EXTRA;
    U._DzStarK = K.STAR_K; U._DzBlack = K.BLACK; U._DzMwGain = K.MW_GAIN;
    const cityC = v3mul([1.30, 0.95, 0.66], tint), gl = GlareL(f);
    U._DzGlare = [cityC[0] * gl, cityC[1] * gl, cityC[2] * gl, 0];
    const onSensor = Math.max(f, 0) * eRel;
    const veil = Math.min(K.VEIL * onSensor * lerpC(1, 0.35, camUp), 0.07);
    U._DzVeil = [cityC[0] * veil, cityC[1] * veil, cityC[2] * veil, Math.min(veil * 1.6, 0.3)];
    const gk = Math.sqrt(clamp(eRel, 0.3, 4));
    U._DzLensK = [K.VIGNETTE, K.GRAIN_ADD * gk, K.GRAIN_MUL * gk, time];
    const Lh = Math.pow(10, -0.4 * (SqmAt(sqm, 0.05) - 22)) * Esky;
    const th = Lh * (1 + Lh / 16) / (1 + Lh);
    const fogC = v3s(v3lerp([0.80, 1.0, 1.45], cityC, City(sqm)), th * 0.6);
    U._DzStreetFog = [fogC[0], fogC[1], fogC[2], 1 / K.FOG_M];
    const lampK = Math.pow(clamp(onSensor, 0, 4), 0.6);
    U._DzStreetLens = [K.GLARE * lampK, K.SPIKE * lampK, K.GLARE_PX * (0.7 + 0.3 * lampK), 0];
}
// lum＝StreetLum(stand)；lightFactor＝DzStreet.LightFactor(stand)
export function LocalLight(lum, lightFactor, bright, density, temp) {
    if (St.LmMean <= 0 || !lum || !lum.ok) return LightAmount(bright, density, temp) * lightFactor;
    const c = new Float32Array(5); SkyGlow.Coef(bright, density, c);
    const spec = temp < 0 ? 1 + 0.6 * -temp : 1 - 0.35 * temp;
    const b = Math.max(bright, 0) * Math.max(density, 0) / 0.8;
    const here = lum.lamp * c[0] + lum.win[0] * c[1] + lum.win[1] * c[2] + lum.win[2] * c[3] + lum.win[3] * c[4];
    return clamp(here / St.LmMean, 0.3 * b, 2.5 * Math.max(b, 0.25)) * spec;
}
export function SkyLight(T, bright, density, temp) {
    const cS = REAL_SHOP.slice(0, 3), cH = REAL_HOME.slice(0, 3), cW = v3lerp(cH, cS, 0.3);
    return SkyGlow.Eval(T, bright, density, temp, cS, cW, GradeC(cS, 1), GradeC(cW, 0));
}
export function StreetGlobals(sqm, tint, Ladapt) {
    const L = Math.pow(10, -0.4 * (sqm - 22));
    const city = v3mul([0.9, 0.64, 0.47], tint);
    const E = Exposure(Ladapt), eRel = E / Exposure(K.L_REF);
    const col = v3s(v3lerp([0.36, 0.48, 0.9], city, City(sqm)), L * E * 1.1);
    U._DzStreetAmb = [col[0], col[1], col[2], 0];
    U._DzStColHome = REAL_HOME; U._DzStColShop = REAL_SHOP; U._DzStColTower = REAL_TOWER;
    U._DzStreetK = [K.WALL * eRel, K.CORE * Math.max(eRel, 0.6), K.HALO * eRel, 0];
    const wb = Math.max(U._DzBright, 0), wd = Math.max(U._DzDensity, 0), wx = WinFrac(wb, wd);
    const Ex = Exposure(Ladapt), unit = Ex / K.NAT * K.LM_GAIN;
    U._DzLmK = [St.LM_LAMP_MAX * wb * wd / 0.8 * unit, St.LM_WIN_MAX * Math.max(wx, 1) * unit, St.LM_SKY_MAX * K.LM_SKY, 1];
    U._DzLmBin = Bins(Math.min(wx, 1));
    const cShop = REAL_SHOP.slice(0, 3), cHome = REAL_HOME.slice(0, 3), cWin = v3lerp(cHome, cShop, 0.3);
    U._DzLmLampCol = [...GradeC(cShop, 1), 0]; U._DzLmWinCol = [...GradeC(cWin, 0), 0];
    U._DzLmLampCol0 = [...cShop, 0]; U._DzLmWinCol0 = [...cWin, 0];
    U._DzStreetWin = [K.WIN_CD / K.NAT * Ex * K.WIN_SHOW * Math.max(wx, 1), K.BODY, K.BLOOM, Math.min(wx, 1)];
    U._DzStreetK2 = [K.DOT_A, K.SPARK, K.LINE, K.LINE_GLOW];
    U._DzStreetSolid = [col[0] * K.SOLID, col[1] * K.SOLID, col[2] * K.SOLID, 1];
    U._DzStreetShadow = [K.SHADOW, 0, 0, 0];
    U._DzStreetGS = [K.GS_L, K.GS_AMB, 0, 0];
}

// ------------------------------------------------------------------ DzColorWave：調色時新顏色像水波一樣往外傳
export const ColorWave = (() => {
    const N = 24, RATE = 15, T_MODEL = 1.2, T_STREET = 1.4, PULSE = 0.6, MODEL_R = 390;
    const MIN_PULSE = 0.5;   // 0.53：有在改顏色時，波的強度至少這麼多（0…1）
    const RIPPLE = 1, STIR = 1, TAIL = 8, RIP_P = 0.36, STIR_T = 0.13;
    let hist = [], activeUntil = -1, t0 = -1;
    const arr = new Float32Array(N * 4), arr2 = new Float32Array(N * 4), arr3 = new Float32Array(N * 4), ws = new Float32Array(N + TAIL + 1);
    function At(t) {
        const n = hist.length;
        if (t >= hist[n - 1].t) return hist[n - 1].v;
        for (let i = n - 2; i >= 0; i--)
            if (hist[i].t <= t) { const d = hist[i + 1].t - hist[i].t; return d > 1e-6 ? v3lerp(hist[i].v, hist[i + 1].v, (t - hist[i].t) / d) : hist[i + 1].v; }
        return hist[0].v;
    }
    const paintAt = t => { for (let i = hist.length - 1; i >= 0; i--) if (hist[i].t <= t) return hist[i].p; return hist[0].p; };      // 換的顏色不能內插（一個數裡有兩樣東西）：拿那一刻的；兩格之間由著色器把算好的顏色混在一起
    const paintD = (a, b) => { const x = Math.floor(a[3]) * 0.01, y = Math.floor(b[3]) * 0.01; let d = Math.abs(x - y); if (x > 0 && y > 0) for (let i = 0; i < 3; i++) { const h = Math.abs(a[i] % 1000 - b[i] % 1000); d = Math.max(d, Math.min(h, 360 - h) / 180, Math.abs(Math.floor(a[i] / 1000) - Math.floor(b[i] / 1000)) / 200); } return d; };
    function Push(now, temp, hue, sat) {
        const v = [temp, hue, sat], pn = Paint.v;
        if (hist.length > 0 && now < hist[hist.length - 1].t) hist = [];
        if (hist.length === 0) { hist.push({ t: now - 10, v, p: pn }); t0 = now; }
        const p = hist[hist.length - 1].v;
        const changed = (p[0] - v[0]) ** 2 + (p[1] - v[1]) ** 2 + (p[2] - v[2]) ** 2 > 1e-10 || paintD(hist[hist.length - 1].p, pn) > 1e-4;
        hist.push({ t: now, v, p: pn });
        const span = (N + TAIL + 2) / RATE;
        while (hist.length > 2 && hist[1].t < now - span) hist.shift();
        if (changed && now - t0 > 1) activeUntil = now + (N + TAIL) / RATE + 0.2;
        const on = now < activeUntil;
        U._DzCwK = [on ? 1 : 0, RATE, T_MODEL / (Plan.A.r || MODEL_R), T_STREET];
        if (!on) return;
        let a = At(now), pa = paintAt(now);
        for (let k = 0; k <= N + TAIL; k++) {
            const b = At(now - (k + 1) / RATE), pb = paintAt(now - (k + 1) / RATE);
            const rate = (Math.abs(a[0] - b[0]) / 2 + Math.abs(a[1] - b[1]) / 360 + Math.abs(a[2] - b[2]) / 2 + paintD(pa, pb) / 2) * RATE;
            ws[k] = rate > 0.02 ? Math.max(MIN_PULSE, clamp01(rate * PULSE)) : clamp01(rate * PULSE);   // 0.53 保底：慢慢拉也看得到
            if (k < N) { arr[k * 4] = a[0]; arr[k * 4 + 1] = a[1]; arr[k * 4 + 2] = a[2]; arr[k * 4 + 3] = ws[k]; arr3.set(pa, k * 4); }
            a = b; pa = pb;
        }
        // 0.38／0.39：波經過時鼓起來一次（RIP_P 秒）、被亂流攪一下（STIR_T 秒平息），之後不再動
        for (let j = 0; j < N; j++) {
            let keep = 1, rip = 0;
            for (let m = 0; m <= TAIL; m++) {
                const w = ws[j + m], tau = m / RATE;
                keep *= 1 - w * Math.exp(-tau / STIR_T);
                if (tau < RIP_P) { const sn = Math.sin(Math.PI * tau / RIP_P); rip += w * sn * sn; }
            }
            arr2[j * 4] = clamp01(rip) * RIPPLE; arr2[j * 4 + 1] = (1 - keep) * STIR;
        }
        U._DzCw = arr; U._DzCw2 = arr2; U._DzCw3 = arr3;
    }
    U._DzCwK = [0, RATE, T_MODEL / (Plan.A.r || MODEL_R), T_STREET]; U._DzCw = arr; U._DzCw2 = arr2; U._DzCw3 = arr3; U._DzPaint = [0, 0, 0, 0];
    return { Push, N };
})();

// ------------------------------------------------------------------ 每幀：調光面板 → 天空亮度、曝光、街景的光（DzSkyMode.Update 中段）
//   place＝{ lumStand, lumEye, lightFactor, skyT }（站的位置算好的那幾個量）；camFwdY＝鏡頭朝上多少；回傳畫面上要顯示的數字
export const frame = { sqm: 17.8, eyeSqm: 17.8, adaptL: -1, f: 1, tint: [1, 1, 1], M: null, sim: null };
export function updateLight(place, camFwdY, dt, time, fade) {
    applyParams();
    const f = place ? LocalLight(place.lumStand, place.lightFactor, prm.bright, prm.density, prm.temp) : LightAmount(prm.bright, prm.density, prm.temp);
    let fSky = f, tint = CityTint(prm.colHome, prm.colShop, prm.colTower, prm.temp, prm.hue, prm.sat);
    if (SkyGlow.Ready) { const r = SkyLight(place ? place.skyT : null, prm.bright, prm.density, prm.temp); fSky = r.f; tint = r.tint; }
    const sqm = SqmFromLight(fSky);
    const s = { ...Site, dome: clamp(fSky, 0, 1.4) };
    const sim = SimTime();
    const M = EqToWorld(sim.ms, s.lat, s.lon);
    SkyApply(M, sqm, s, fade, tint);
    const Lnow = AdaptCombine(AdaptTarget(sqm, f, camFwdY), place ? StreetL(place.lumEye, camFwdY) : 0);
    frame.eyeSqm = EyeSqm(sqm, f);
    frame.adaptL = frame.adaptL < 0 || test.snap ? Lnow : Math.exp(lerp(Math.log(frame.adaptL), Math.log(Lnow), 1 - Math.exp(-dt / 0.9)));
    LensGlobals(sqm, f, tint, frame.adaptL, camFwdY, time);
    StreetGlobals(sqm, tint, frame.adaptL);
    frame.sqm = sqm; frame.f = f; frame.tint = tint; frame.M = M; frame.sim = sim; frame.site = s;
    return frame;
}
