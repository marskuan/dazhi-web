// 右上角的 3D 位置圖（0.72）：站的地方四周的房子，跟小地圖同一種風格 —— 只有線和點，沒有框、沒有面
//   資料 data/T21_map3d.bytes、M50_map3d.bytes：房子一塊一塊的外框、屋頂高、牆腳高，加山坡的等高線（App 用同一個檔、同一套算法：DzMap3D.cs／DzMap3D.shader）
//   畫法：先把房子的面畫進深度（不上色，只用來擋住後面的線），再畫白線（沒有黑邊）；越靠外圈，線就一段一段散成點
//   鏡頭：從你後上方往下看，你面對的方向永遠朝上
const VS_FACE = `#version 300 es
precision highp float; layout(location=0) in vec3 aP; uniform vec3 uC, uR, uU, uF; uniform vec4 uK;
void main() { vec3 q = aP - uC; float w = dot(q, uF); gl_Position = vec4(dot(q, uR) * uK.x, dot(q, uU) * uK.y, uK.z * w + uK.w, w); }`;
const FS_FACE = `#version 300 es
precision mediump float; out vec4 o; void main() { o = vec4(0.0); }`;
// 一段線＝一個長方形，在畫面上量粗細；uW＝線多寬（半寬，像素）、再加寬多少、往鏡頭拉近多少
const VS_LINE = `#version 300 es
precision highp float; layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec2 aP;
uniform vec3 uC, uR, uU, uF; uniform vec4 uK; uniform vec4 uV; uniform vec3 uW;
out vec2 vL; flat out vec4 vS;
vec4 view(vec3 p) { vec3 q = p - uC; return vec4(dot(q, uR), dot(q, uU), dot(q, uF), 1.0); }
void main() {
    vec4 a = view(aA), b = view(aB); float n = uV.z;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vL = vec2(0.0); vS = vec4(0.0);
    if (a.z < n && b.z < n) return;
    if (a.z < n) a = mix(b, a, (b.z - n) / (b.z - a.z)); else if (b.z < n) b = mix(a, b, (a.z - n) / (a.z - b.z));
    vec2 pa = a.xy * uK.xy / a.z * uV.xy, pb = b.xy * uK.xy / b.z * uV.xy, d = pb - pa; float l = length(d); d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    float hw = uW.x * aP.x + uW.y, e = hw + 1.0; vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2.0 - 1.0;
    vec2 p = (c.x < 0.0 ? pa : pb) + d * c.x * e + vec2(-d.y, d.x) * c.y * e; float z = (c.x < 0.0 ? a.z : b.z) - uW.z;       // 往鏡頭拉近一點：自己的邊不會被自己的面擋住
    gl_Position = vec4(p / uV.xy, uK.z + uK.w / z, 1.0);
    vL = vec2(c.x < 0.0 ? -e : l + e, c.y * e); vS = vec4(l, hw, aP.y, 0.0);
}`;
const FS_LINE = `#version 300 es
precision highp float; in vec2 vL; flat in vec4 vS; uniform vec4 uM; uniform vec4 uCol; uniform vec4 uGray; uniform vec2 uD; out vec4 o;
float h21(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
    float d = length(vec2(max(max(-vL.x, vL.x - vS.x), 0.0), vL.y)), a = clamp(vS.y + 0.5 - d, 0.0, 1.0);
    if (uD.x > 0.0) {      // 外圈散成點
        vec2 q = gl_FragCoord.xy / uD.x, c = floor(q), f = q - c - 0.5; float r = length(((c + 0.5) * uD.x - uM.xy) * uM.zw), k = clamp((r - 0.60) / 0.40, 0.0, 1.0);
        if (k > 0.0) { if (h21(c + uD.y) < k) discard; a *= clamp((mix(0.72, 0.40, min(k * 3.0, 1.0)) - length(f)) * uD.x + 0.5, 0.0, 1.0); }
    }
    vec4 c = vS.z > 0.5 ? uGray : uCol; o = vec4(c.rgb, 1.0) * (a * c.a); if (o.a < 0.004) discard;
}`;

export const FOV = 34, NEAR = 4, FAR = 2400;
// 鏡頭：you＝腳下 [x, y, z]、az＝畫面上方朝哪（度）、pitch＝往下看幾度、R＝看得到四周幾公尺、asp＝寬 ÷ 高
export function view3D(you, az, pitch, R, asp) {
    const a = az * Math.PI / 180, p = pitch * Math.PI / 180, sa = Math.sin(a), ca = Math.cos(a), cp = Math.cos(p), sp = Math.sin(p), tan = Math.tan(FOV * Math.PI / 360);
    const D = R / tan / Math.min(1, asp) * 0.92, ah = R * 0.16, F = [sa * cp, -sp, ca * cp], Rt = [ca, 0, -sa], U = [sa * sp, cp, ca * sp];
    return { C: [you[0] + sa * ah - F[0] * D, you[1] - F[1] * D, you[2] + ca * ah - F[2] * D], R: Rt, U, F, K: [1 / (tan * asp), 1 / tan, (FAR + NEAR) / (FAR - NEAR), -2 * FAR * NEAR / (FAR - NEAR)] };
}
// 地面上的一點 → 畫面（−1…1，y 朝上）
export function toScreen(v, p) { const q = [p[0] - v.C[0], p[1] - v.C[1], p[2] - v.C[2]], d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], w = d(q, v.F); return [d(q, v.R) * v.K[0] / w, d(q, v.U) * v.K[1] / w, w]; }
// 畫面上的一點（−1…1）→ 高度 y0 的水平面上哪裡；看不到地面回傳 null
export function toGround(v, nx, ny, y0) {
    const d = [0, 1, 2].map(i => v.F[i] + v.R[i] * nx / v.K[0] + v.U[i] * ny / v.K[1]); if (d[1] > -1e-3) return null;
    const t = (y0 - v.C[1]) / d[1]; return [v.C[0] + d[0] * t, v.C[2] + d[2] * t];
}

// 讀資料檔 → { faces: 三角形的頂點、lines: 每段線 8 個數（A、B、粗細倍數、灰不灰） }
export function buildMap3D(buf) {
    const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x4d335a44) throw new Error('map3d 格式不對');
    let o = 8; const u32 = () => (o += 4, dv.getUint32(o - 4, true)), i32 = () => (o += 4, dv.getInt32(o - 4, true)), i16 = () => (o += 2, dv.getInt16(o - 2, true) / 10), u16 = () => (o += 2, dv.getUint16(o - 2, true));
    const X0 = i32(), Z0 = i32(); i32(); i32(); const nB = u32(), nL = u32(); u32(); const nC = u32(); u32();
    const B = []; for (let i = 0; i < nB; i++) B.push([i16(), u16()]);
    const cnt = []; for (let i = 0; i < nL; i++) cnt.push(u16());
    const F = [], L = []; let l = 0;
    const tri = (a, b, c) => F.push(...a, ...b, ...c), quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); }, line = (a, b, g) => L.push(...a, ...b, 1, g);
    for (const [top, k] of B) {
        const ed = [];                                                          // 這一塊所有的邊（算屋頂用）
        for (let q = 0; q < k; q++) {
            const n = cnt[l++], P = []; for (let i = 0; i < n; i++) P.push([X0 + u16() / 10, Z0 + u16() / 10, i16()]);
            for (let i = 0; i < n; i++) {
                const a = P[i], b = P[(i + 1) % n], c = P[(i + n - 1) % n]; ed.push([a, b]);
                if (a[2] < top - 0.3) quad([a[0], a[2], a[1]], [b[0], a[2], b[1]], [b[0], top, b[1]], [a[0], top, a[1]]);            // 牆
                line([a[0], top, a[1]], [b[0], top, b[1]], 0);                                                                          // 屋頂的邊
                if (a[2] < top - 1) line([a[0], a[2], a[1]], [b[0], a[2], b[1]], 1);                                                    // 牆腳：灰的
                const ux = a[0] - c[0], uy = a[1] - c[1], vx = b[0] - a[0], vy = b[1] - a[1], s = Math.abs(ux * vy - uy * vx), t = ux * vx + uy * vy, lo = Math.min(a[2], c[2]);
                if (Math.atan2(s, t) > 0.6 && lo < top - 1) line([a[0], lo, a[1]], [a[0], top, a[1]], 0);                             // 轉角的直線（轉不到 34° 的不畫）
            }
        }
        // 屋頂的面：照每個頂點的 z 切成一條一條的梯形（有洞也沒關係）
        const zs = [...new Set(ed.map(e => e[0][1]))].sort((a, b) => a - b);
        for (let i = 0; i + 1 < zs.length; i++) {
            const z0 = zs[i], z1 = zs[i + 1], m = (z0 + z1) / 2, at = (e, z) => e[0][0] + (e[1][0] - e[0][0]) * (z - e[0][1]) / (e[1][1] - e[0][1]);
            const c = ed.filter(e => (e[0][1] < m) !== (e[1][1] < m)).sort((p, q) => at(p, m) - at(q, m));
            for (let j = 0; j + 1 < c.length; j += 2) quad([at(c[j], z0), top, z0], [at(c[j + 1], z0), top, z0], [at(c[j + 1], z1), top, z1], [at(c[j], z1), top, z1]);
        }
    }
    const H = []; for (let i = 0; i < nC; i++) H.push([i16(), u16()]);
    for (const [h, n] of H) { let p = null; for (let i = 0; i < n; i++) { const q = [X0 + u16() / 10, h, Z0 + u16() / 10]; if (p) line(p, q, 1); p = q; } }
    return { faces: new Float32Array(F), lines: new Float32Array(L) };
}

export function makeMap3D(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: true, premultipliedAlpha: true }); if (!gl) return null;
    const prog = (vs, fs) => {
        const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
        gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = [gl.getUniformLocation(p, a.name), a.type]; } return { p, u };
    };
    const set = (P, v) => { gl.useProgram(P.p); for (const [k, x] of Object.entries(v)) { const a = P.u[k]; if (a) gl['uniform' + x.length + 'fv'](a[0], x); } };
    let PF, PL, faces = null, lines = null, you = null, nF = 0, nL = 0, lost = false, gen = 0;
    const vaoL = buf => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, buf); [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o); gl.vertexAttribDivisor(i, 1); }); return v; };
    let data = null, youBuf = null;
    function setup() {
        PF = prog(VS_FACE, FS_FACE); PL = prog(VS_LINE, FS_LINE);
        youBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, youBuf); gl.bufferData(gl.ARRAY_BUFFER, 96, gl.DYNAMIC_DRAW); you = vaoL(youBuf);
        if (data) upload();
    }
    function upload() {
        const fb = gl.createBuffer(); faces = gl.createVertexArray(); gl.bindVertexArray(faces); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, data.faces, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); nF = data.faces.length / 3;
        const lb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, lb); gl.bufferData(gl.ARRAY_BUFFER, data.lines, gl.STATIC_DRAW); lines = vaoL(lb); nL = data.lines.length / 8; gl.bindVertexArray(null);
    }
    setup();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; }); canvas.addEventListener('webglcontextrestored', () => { lost = false; gen++; setup(); });
    return {
        load(buf) { data = buildMap3D(buf); if (!lost) upload(); },
        get ready() { return !!data; },
        get gen() { return gen; },                                              // 手機把繪圖收回再還回來過幾次：變了就要重畫
        // v＝view3D(…)、s＝1u 是幾個像素、p＝你 [x, y, z]、head＝你面對的方向（度）、R＝看得到幾公尺（決定兩條視線多長）
        draw(v, s, p, head, col) {
            if (lost || !data) return; const W = canvas.width, H = canvas.height, cam = { uC: v.C, uR: v.R, uU: v.U, uF: v.F, uK: v.K };
            gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.colorMask(false, false, false, false);
            set(PF, cam); gl.bindVertexArray(faces); gl.drawArrays(gl.TRIANGLES, 0, nF);
            gl.colorMask(true, true, true, true); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            const m = [W / 2, H * 0.47, 2 / W, 2 / H], base = { ...cam, uV: [W / 2, H / 2, NEAR, 0], uM: m };
            set(PL, { ...base, uW: [0.75 * s, 0, 1.5], uCol: col.t, uGray: col.d, uD: [4.5 * s, 0] }); gl.bindVertexArray(lines); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nL);
            // 你：一個點＋兩條線夾出看的方向（畫在最上面，不會被房子擋住）
            const c = toScreen(v, p), len = 40 * s / (H / 2) / v.K[1] * c[2], a = new Float32Array(24);
            [-28, 28].forEach((da, i) => { const q = (head + da) * Math.PI / 180; a.set([p[0], p[1], p[2], p[0] + Math.sin(q) * len, p[1], p[2] + Math.cos(q) * len, 4 / 3, 0], i * 8); }); a.set([...p, ...p, 8, 0], 16);
            gl.disable(gl.DEPTH_TEST); gl.bindBuffer(gl.ARRAY_BUFFER, youBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a); gl.bindVertexArray(you);
            set(PL, { uW: [0.75 * s, 0, 0], uCol: col.t, uGray: col.d, uD: [0, 0] }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 3);
            gl.bindVertexArray(null);
        },
    };
}
