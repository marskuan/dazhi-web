// 0.80「原貌」：光點 ↔ 真實的樣子（App 的 DzReal.cs、DzReal.shader 是同一套）
//   滑桿 0＝只有光點、100%＝白天真正的樣子；中間像傍晚，看得到真的街道，燈也還亮著
//   街景：這個位置有實景照片（Panoramax 的 360° 照片）就用照片；沒有的地方、桌上的模型，用真實的房子高度和空拍圖畫成白天
import { DayScene } from './day.js';

const clamp01 = x => Math.min(Math.max(x, 0), 1), s01 = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
// want＝滑桿要的（0…1）；last＝上一次開著的時候是多少；k＝現在畫面上的（慢慢追過去）
export const Real = {
    want: 0, last: 1, k: 0, load: 0,                                  // load＝還在等幾個檔
    get on() { return this.want > 0.004; },
    set(v) { this.want = clamp01(v); if (this.want > 0.02) this.last = this.want; },
    toggle() { this.want = this.on ? 0 : this.last < 0.3 ? 1 : this.last; return this.on; },      // 滑桿拉到底關掉的：下次按要看得出來，回到 100%
    // ok＝要畫的東西都載好了；還沒好就停在光點
    tick(dt, ok) { const to = ok ? this.want : 0, d = to - this.k, s = dt / 1.15; this.k = Math.abs(d) <= s ? to : this.k + Math.sign(d) * s; },
};
// 白天那一層蓋上去幾成、光點留幾成（k＝滑桿）。顏色在線性亮度裡混，所以前半段要慢一點，眼睛看起來才是平均的
export const dayA = k => Math.pow(clamp01(k), 1.9), dotA = k => 1 - s01((k - 0.5) / 0.5);

const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
const DIR_VS = HEAD + `
uniform vec3 uCamR, uCamU, uCamF; uniform vec2 uTan; out vec3 vD; out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)), n = p * 2.0 - 1.0; vUV = p; vD = uCamF + uCamR * (n.x * uTan.x) + uCamU * (n.y * uTan.y); gl_Position = vec4(n, 1.0, 1.0); }`;
// 實景照片：站在拍照的位置，往哪看就是照片的哪裡。螢幕比照片細，用 Catmull-Rom 放大（5 次取樣），線條才不會糊
const PHOTO_FS = HEAD + `
in vec3 vD; out vec4 oC; uniform sampler2D uPho; uniform vec4 uPhoK; uniform vec3 uPhoO; uniform vec2 uPhoD;      // x＝照片正中央朝哪（弧度）、y＝蓋上去幾成；O＝鏡頭離拍照的位置多遠（走路時）、D＝往哪走
vec3 Cub(vec2 uv)
{
    vec2 S = vec2(textureSize(uPho, 0)), p = uv * S - 0.5, i = floor(p) + 0.5, f = p - floor(p), I = 1.0 / S;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w = w1 + w2;
    vec2 a = (i - 1.0) * I, b = (i + w2 / w) * I, c = (i + 2.0) * I;
    vec4 r = vec4(textureLod(uPho, b, 0.0).rgb, 1.0) * (w.x * w.y);
    r += vec4(textureLod(uPho, vec2(b.x, a.y), 0.0).rgb, 1.0) * (w.x * w0.y); r += vec4(textureLod(uPho, vec2(a.x, b.y), 0.0).rgb, 1.0) * (w0.x * w.y);
    r += vec4(textureLod(uPho, vec2(c.x, b.y), 0.0).rgb, 1.0) * (w3.x * w.y); r += vec4(textureLod(uPho, vec2(b.x, c.y), 0.0).rgb, 1.0) * (w.x * w3.y);
    return max(r.rgb / r.a, 0.0);
}
void main()
{
    vec3 d = normalize(vD);
    // 走路：把照片當成貼在地面（鏡頭離地 2 公尺）和兩邊的房子（左右 14 公尺、前後 70 公尺）上，鏡頭在裡面往前移 → 旁邊往後退、遠方慢慢變大
    if (dot(uPhoO, uPhoO) > 1e-4)
    {
        vec2 q = vec2(dot(uPhoO.xz, uPhoD) / 70.0, (uPhoO.x * uPhoD.y - uPhoO.z * uPhoD.x) / 14.0), e = vec2(dot(d.xz, uPhoD) / 70.0, (d.x * uPhoD.y - d.z * uPhoD.x) / 14.0); q *= min(1.0, 0.85 / max(length(q), 1e-4));
        float A = max(dot(e, e), 1e-9), B = dot(q, e), s = (-B + sqrt(max(B * B + A * (1.0 - dot(q, q)), 0.0))) / A; if (d.y < -1e-4) s = min(s, 2.0 / -d.y);
        vec2 w = vec2(q.x * 70.0, q.y * 14.0); d = normalize(vec3(uPhoD.x * w.x + uPhoD.y * w.y, 0.0, uPhoD.y * w.x - uPhoD.x * w.y) + d * s);
    }
    vec2 uv = vec2((atan(d.x, d.z) - uPhoK.x) / 6.2831853 + 0.5, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.1415927);
    oC = vec4(Cub(uv), uPhoK.y);
}`;

const SCRIM_FS = HEAD + `in vec2 vUV; out vec4 oC; uniform float uK, uTop, uFlat; void main() { float t = 1.0 - vUV.y; oC = vec4(0.0, 0.0, 0.0, max(uFlat, uK * max(0.66 * (1.0 - smoothstep(0.0, uTop, t)), 0.42 * (1.0 - smoothstep(0.05, 0.34, vUV.y))))); }`;

export class RealScene {
    // app＝主程式給的：far(眼睛)＝背景執行緒算遠景、ground()＝這個視窗的地面、tris(位置, 站著不動)＝把地面送去畫
    constructor(gl, G, U, T, model, app) { this.gl = gl; this.G = G; this.U = U; this.T = T; this.model = model; this.app = app; this.P = {}; this.day = new DayScene(gl, G, U, T); this.vao = gl.createVertexArray(); }
    prog(n, vs, fs) { return this.P[n] ??= this.G.program(this.gl, vs, fs, n); }

    // ---- 街景：這個位置有實景照片（車頂換成路面、放大兩倍的那一份）就用照片；沒有的地方畫白天的 3D。走到了、要看的時候才載
    ready(pl) { return !!pl && (!!pl.real || (!pl.realP && this.day.ok.street && pl.realK === undefined)); }
    prepare(pl) {
        if (!pl) return Promise.resolve(false);
        if (pl.realK === undefined) return this.modelled(pl);
        return pl.realP ??= (async () => {
            try {
                const img = await this.G.loadImage(`data/Pmx/r_${pl.realK}.webp`); if (pl.gone) { img.close?.(); return false; }
                pl.real = this.G.texFromImage(this.gl, img, { srgb: true, repeatU: true }); img.close?.(); return true;
            } catch (e) { console.warn('原貌的照片載不下來', e); setTimeout(() => { pl.realP = undefined; }, 3000); return false; }      // 3 秒後再試
        })();
    }
    // 沒有照片：3D 的資料，加上從這裡看出去的遠景（算好之前先只有天空）
    preload() { if (this.model === 'M50') this.day.load('street'); }      // 走到沒有照片的地方也接得上
    modelled(pl) {
        if (this.model !== 'M50') return Promise.resolve(false);
        pl.farP ??= this.app.far([pl.eye[0] + pl.org[0], pl.eye[1], pl.eye[2] + pl.org[1]], navigator.maxTouchPoints > 1 ? 2560 : 4096).then(f => { if (f.px && !pl.gone) { pl.far = this.farTex(f); pl.farT = performance.now(); } }, e => { setTimeout(() => { pl.farP = undefined; }, e?.message === '已停止' ? 0 : 3000); });
        return this.day.load('street');
    }
    farTex(f) {
        const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, f.w, f.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.px);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return { t, e0: f.e0, k: f.k };
    }
    // 圖還給顯示卡，位置留著（回到模型的時候，一張 33 MB）；free＝這個位置不要了
    drop(pl) { if (pl.real) { this.gl.deleteTexture(pl.real); pl.real = null; pl.realP = undefined; } if (pl.far) { this.gl.deleteTexture(pl.far.t); pl.far = null; pl.farP = undefined; } }
    free(pl) { this.drop(pl); pl.gone = true; }
    // 上下緣壓暗一點：白色的細線（刻度、指南針、三角形）在亮的天空和路面上才看得清楚
    // 上緣、下緣壓暗一點：白色的細線和字在亮的天空上才看得到。top＝小人和小地圖 [看得到幾成, 到畫面多高]：開著的時候往下多壓一段
    scrim(a, cam, top, flat = 0) { const gl = this.gl; this.G.use(gl, this.prog('原貌：上下緣', DIR_VS, SCRIM_FS), this.U, this.T, { ...cam, uK: a, uFlat: flat, uTop: 0.18 + (Math.min(Math.max(1.9 * top[1], 0.18), 0.95) - 0.18) * top[0] }); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); }
    // 夜空先退掉：滑桿前半段夜空慢慢暗下去、白天慢慢亮起來（像天亮），不然夜空會透過半透明的房子露出來，地平線那裡有一條硬硬的橫線
    dusk(a, cam) { this.scrim(0, cam, [0, 0.1], a); }
    // 白天的街道。站著：A 一張；走路：A＝出發地、B＝目的地，鏡頭各離它們 wa、wb 公尺，B 慢慢蓋上來（b＝蓋上去幾成）
    drawStreet(A, wa, a, B, wb, b, camU) {
        const w = B ? b / Math.max(a, 1e-4) : 0, gl = this.gl;
        if ((!A.real || (B && !B.real)) && this.day.ok.street) {      // 兩邊有一邊沒有照片：先畫 3D，鏡頭在裡面連續地走；有照片的那一邊再蓋上去（或淡掉）
            const e = [A.eye[0] + A.org[0] + wa[0], A.eye[1] + wa[1], A.eye[2] + A.org[1] + wa[2]], g = this.app.ground(), f = [A, B].map(p => p?.far);
            this.day.drawStreet(camU, e, a, { vao: g.vao, nb: g.nb, sk: g.sk, org: A.org, size: [600, 500], tri: () => this.app.tris(A, !B) }, f[0] || f[1], f[0] && f[1] ? f[1] : null, w, A, B);
            if (A.real && w < 1) this.photo(A, wa, a * (1 - w), camU, B ? wa : null);
            if (B?.real && w > 0) this.photo(B, wb, a * w, camU, wa);
            gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false); return;
        }
        if (A.real) this.photo(A, wa, a, camU, B ? wa : null);
        if (B && b > 0 && B.real) this.photo(B, wb, b, camU, wa);
    }
    photo(pl, off, a, camU, dir) {
        const gl = this.gl, l = dir ? Math.hypot(dir[0], dir[2]) : 0; gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this.G.use(gl, this.prog('實景照片', DIR_VS, PHOTO_FS), this.U, this.T, { ...camU, uPho: pl.real, uPhoK: [pl.panoInfo.yaw * Math.PI / 180, a, 0, 0], uPhoO: off, uPhoD: l > 0.01 ? [dir[0] / l, dir[2] / l] : [0, 1] });
        gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    }

    // ---- 桌上的模型（新四塊才有；原本單片的 T21 沒有這一份）
    modelReady() { return this.day.ok.model; }
    prepareModel() { return this.model === 'M50' ? this.day.load('model') : Promise.resolve(false); }
    drawModel(c, table, a) { this.day.drawModel(c, table.pieces, a, table.pm); }
}
