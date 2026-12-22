// 0.54「我的設計」＋ 0.55／0.56「規劃圖」（Unity 版 DzPlan.cs、DiyZone.BuildFine 的房子分區、DzZone.shader）
//   分區（data/T21_zone.bytes，4 m 一格）：0 E1 保護區、1 山腳緩衝帶、2 E2 住宅／文教、3 E3 北安路南段
//   每一區：光的顏色（色溫）、每盞光的上限（窗、招牌、建築的光；街燈另外一個上限）
//   天空：模型裡照分區的上限算；模型外的臺北照「全臺北夜空額度」＝往上的光只剩現在的 QUOTA
//   著色器拿到的：_DzPlan（0…1，切換時慢慢變）、_DzZoneTex（每格四個通道＝四區，雙線性取樣 → 邊界是軟的）、_DzZoneSize（600, 500, 1/600, 1/500）
//     _DzZoneCol[4]＝(光的顏色（線性）, 窗／招牌的上限)、_DzZoneLamp＝四區街燈的上限（已經換算成「現在的亮度滑桿」要乘多少）
import { fetchBytes } from './net.js';

const N = 4;
const sstep = x => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
const moveTo = (c, t, d) => Math.abs(t - c) <= d ? t : c + Math.sign(t - c) * d;

export const Plan = {
    On: false, Diagram: false, Mix: 0, DMix: 0, ForceMix: -1,
    get DFade() { return sstep(this.DMix); },
    get M() { return this.ForceMix >= 0 ? this.ForceMix : this.Mix; },
    // 全臺北夜空額度（文件的情境 ④）：2040 年全市往上的光——路燈剩三成（燈具全遮光）、窗戶與招牌剩四成；光色全面變暖
    QUOTA_LAMP: 0.3, QUOTA_WIN: 0.4, QUOTA: 0.4, WARM: 0.7, N,
    NAME: ['E1 保護區', '山腳緩衝帶', 'E2 住宅・文教', 'E3 北安路'],
    // 光的顏色（線性 RGB，黑體色溫換算）：2200K、2200K、3000K、3000K
    COL: [[1, 0.292, 0.025], [1, 0.292, 0.025], [1, 0.456, 0.147], [1, 0.456, 0.147]],
    // 每盞窗／招牌／建築光的上限（1＝大直現在一般的一盞＝光點亮度的中位數 TYP）；街燈開幾成（1＝現在的路燈）
    // 我的設計用的固定設定：不管滑桿之前調到哪，打開就是這一組（光的分區上限以這組為準）；鑰匙＝dock.js 的滑桿名稱
    //   12-22 使用者：「照理來說要暗而且是點狀」「光點大小、所有面板都鎖死」→ 每一條滑桿和動態都有自己的值，之前調的（線條、特效…）不會混進來
    SET: { bright: 1, dens: 0.8, temp: 0, sat: 1, hue: 0, size: 0.8, line: 0, glow: 1.2, glowR: 1.8, streak: 0, motAmp: 0.6, motSpd: 1 }, MODE: 0,
    CAP_WIN: [0.0, 0.35, 0.35, 0.70],
    CAP_LAMP: [0.10, 0.70, 1.00, 1.00],
    TYP: 0.77,
    Grid: null, GW: 0, GH: 0, GC: 4, Fine: null, anc: null,
    // 模型的範圍（公尺；原點＝原本大直街那塊的西南角）、檔名開頭、規劃圖鋪多遠、模型中央到角落、標籤釘在哪（E1、緩衝帶）
    A: { x0: 0, z0: 0, w: 600, h: 500, name: 'T21', far: 520, r: 0, e1: [110, 470], buf: [330, 440] },
    AREA50: { x0: 0, z0: -375, w: 1250, h: 1250, name: 'M50', far: 1180, r: 884, e1: [380, 700], buf: [790, 432] },
    get Ready() { return this.Grid !== null; },

    async load(base) {
        const [b, f] = await Promise.all([fetchBytes(base + this.A.name + '_zone.bytes'), fetchBytes(base + this.A.name + '_zone_fine.bytes')]);
        const u = new Uint8Array(b), dv = new DataView(b);
        if (u.length < 16 || u[0] !== 68 || u[1] !== 90 || u[2] !== 90 || u[3] !== 78) throw new Error('分區資料格式不對');
        this.GW = dv.getInt32(4, true); this.GH = dv.getInt32(8, true); this.GC = dv.getFloat32(12, true);
        this.Grid = u.slice(16, 16 + this.GW * this.GH);
        const fu = new Uint8Array(f), fd = new DataView(f);
        if (fu.length >= 16 && fu[3] === 70) { const w = fd.getInt32(4, true), h = fd.getInt32(8, true); this.Fine = { w, h, b: fu.slice(16, 16 + w * h), x0: this.A.x0, z0: this.A.z0 }; }
        this.anchors();
    },
    // 規劃圖的標籤釘在哪：E1 釘在雞南山西段、緩衝帶釘在中段（兩個標籤才不會疊在一起；都在那一條的正中間），其他兩區用重心；
    //   找離目標點最近、周圍 3×3 都是這一區的格子
    anchors() {
        const { GW, GH, GC, Grid, A } = this; this.anc = [];
        for (let z = 0; z < N; z++) {
            let sx = 0, sy = 0, n = 0;
            for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (Grid[j * GW + i] === z) { sx += i; sy += j; n++; }
            if (!n) { this.anc.push([A.x0 + A.w / 2, A.z0 + A.h / 2]); continue; }
            let cx = sx / n, cy = sy / n, best = 1e9, bi = cx | 0, bj = cy | 0;
            if (z < 2) { const t = z ? A.buf : A.e1; cx = (t[0] - A.x0) / GC; cy = (t[1] - A.z0) / GC; }
            for (let j = 1; j < GH - 1; j++) for (let i = 1; i < GW - 1; i++) {
                let all = true;
                for (let dj = -1; dj <= 1 && all; dj++) for (let di = -1; di <= 1; di++) if (Grid[(j + dj) * GW + i + di] !== z) { all = false; break; }
                if (!all) continue;
                const d = (i - cx) * (i - cx) + (j - cy) * (j - cy);
                if (d < best) { best = d; bi = i; bj = j; }
            }
            this.anc.push([A.x0 + (bi + 0.5) * GC, A.z0 + (bj + 0.5) * GC]);
        }
    },
    ZoneAt(x, z) {                                   // x、z 從模型的西南角算起
        if (!this.Grid) return 2;
        const i = Math.min(Math.max(Math.floor(x / this.GC), 0), this.GW - 1), j = Math.min(Math.max(Math.floor(z / this.GC), 0), this.GH - 1);
        return this.Grid[j * this.GW + i];
    },
    // 天空的格子（SkyGlow，G 公尺一格）裡四區各佔幾成
    CellFrac(nx, ny, G) {
        if (!this.Grid) return null;
        const f = new Float32Array(nx * ny * N), c = new Int32Array(N);
        for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
            let n = 0; c.fill(0);
            for (let z = cy * G + 2; z < (cy + 1) * G; z += 4) for (let x = cx * G + 2; x < (cx + 1) * G; x += 4) { c[this.ZoneAt(x, z)]++; n++; }
            for (let k = 0; k < N; k++) f[(cy * nx + cx) * N + k] = n > 0 ? c[k] / n : (k === 2 ? 1 : 0);
        }
        return f;
    },
    // 天空用：亮度滑桿在 bright 時，這一區的窗／街燈實際開到幾成（跟現在比）
    WinK(z, bright) { return Math.min(1, this.CAP_WIN[z] / Math.max(bright, 1e-3)); },
    LampK(z, bright) { return Math.min(1, this.CAP_LAMP[z] / Math.max(bright, 1e-3)); },

    // 貼圖：四個通道＝四區（雙線性 → 邊界是軟的）
    makeTex(gl) {
        if (this.tex || !this.Grid) return this.tex;
        const { GW, GH, Grid } = this, px = new Uint8Array(GW * GH * 4);
        for (let i = 0; i < GW * GH; i++) px[i * 4 + Grid[i]] = 255;
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GW, GH, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return this.tex = t;
    },
    // 0.56 規劃圖用的 1 m 分區（點取樣，邊緣不糊）：每格 0–3 ＋ 4×是不是山 → 存 ×30
    makeFine(gl) {
        if (this.fineTex || !this.Fine) return this.fineTex;
        const { w, h, b } = this.Fine, px = new Uint8Array(w * h);
        for (let i = 0; i < px.length; i++) px[i] = b[i] * 30;
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, px);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return this.fineTex = t;
    },

    // 顯示卡資源被收回：貼圖要重建
    dropGPU() { this.tex = this.fineTex = null; },
    // 每幀：慢慢切過去、送參數給著色器（U＝共用的參數表、T＝共用的貼圖表）
    tick(dt, bright, gl, U, T) {
        this.Mix = moveTo(this.Mix, this.On && this.Ready ? 1 : 0, dt / 0.9);
        U._DzPlan = this.Ready ? sstep(this.Mix) : 0;
        this.DMix = moveTo(this.DMix, this.Diagram && this.Ready ? 1 : 0, dt / 0.7);
        U._DzDiagram = this.Ready ? this.DFade : 0;
        const A = this.A; U._DzZoneSize = [A.w, A.h, 1 / A.w, 1 / A.h];
        U._DzZoneOrg = [A.x0, A.z0, A.far, 0];
        U._DzPlanTyp = this.TYP;
        const zc = new Float32Array(16);
        for (let k = 0; k < N; k++) { zc[k * 4] = this.COL[k][0]; zc[k * 4 + 1] = this.COL[k][1]; zc[k * 4 + 2] = this.COL[k][2]; zc[k * 4 + 3] = this.CAP_WIN[k]; }
        U._DzZoneCol = zc;
        const b = Math.max(bright, 1e-3), CW = this.CAP_WIN, CL = this.CAP_LAMP;
        // 規劃圖的明度：房子＝窗戶招牌上限、街道地面＝路燈上限
        U._DzZoneBW = [CW[0], CW[1], CW[2], CW[3]];
        U._DzZoneBL = [CL[0], CL[1], CL[2], CL[3]];
        // 街燈：亮度滑桿 × 上限（滑桿再往上推，燈也不會超過上限）
        U._DzZoneLamp = [Math.min(1, CL[0] / b), Math.min(1, CL[1] / b), Math.min(1, CL[2] / b), Math.min(1, CL[3] / b)];
        if (gl && this.Ready) { T._DzZoneTex = this.makeTex(gl); const f = this.makeFine(gl); if (f) T._DzZoneFine = f; }
    },
};

// 0.56 實體模型網格（T21_mesh.bytes，跟遮擋網格同一份）每個頂點屬於哪一區（DiyZone.BuildFine）：
//   網格一塊一塊分開，最大的一塊是地形（＝4）；其他每一棟：屋頂（朝上的面）面積投票 → 這一棟的分區
//   pos：遮擋網格的頂點（模型公尺，z＝北）、idx：三角形；回傳每個頂點一個值（0–3＝分區、4＝地形）
export function planVertexZones(pos, idx, fine) {
    const nv = pos.length / 3, nt = idx.length / 3, par = new Int32Array(nv);
    for (let i = 0; i < nv; i++) par[i] = i;
    const F = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < nt; t++) { const a = F(idx[t * 3]), b = F(idx[t * 3 + 1]); par[b] = a; par[F(idx[t * 3 + 2])] = a; }
    const size = new Int32Array(nv);
    for (let i = 0; i < nv; i++) size[F(i)]++;
    let terrain = -1, best = -1; for (let i = 0; i < nv; i++) if (size[i] > best) { best = size[i]; terrain = i; }
    const K = 2500, FW = fine.w, FH = fine.h, votes = new Map();
    for (let t = 0; t < nt; t++) {
        const r = F(idx[t * 3]); if (r === terrain) continue;
        const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, area = Math.hypot(nx, ny, nz);
        if (area <= 0 || Math.abs(ny) / area < 0.9) continue;
        const ci = Math.min(Math.max(Math.floor((pos[a] + pos[b] + pos[c]) / 3 * K - (fine.x0 || 0)), 0), FW - 1);
        const cj = Math.min(Math.max(Math.floor((pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 * K - (fine.z0 || 0)), 0), FH - 1);
        let v = votes.get(r); if (!v) votes.set(r, v = new Float64Array(4));
        v[fine.b[cj * FW + ci] & 3] += area;
    }
    const bz = new Map();
    for (const [r, v] of votes) { let zb = 0; for (let z = 1; z < 4; z++) if (v[z] > v[zb]) zb = z; bz.set(r, zb); }
    const out = new Float32Array(nv);
    for (let i = 0; i < nv; i++) { const r = F(i); out[i] = r === terrain ? 4 : bz.has(r) ? bz.get(r) : 2; }
    return out;
}
