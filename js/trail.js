// 0.86 拖影：每顆光點走過的路會留一小段光，過一秒多再慢慢淡掉（使用者 12-25 選的樣子：光點各自亂抖、每一顆拖著一小段路）
//   一張畫面分三步，都只是鋪滿畫面的簡單計算，光點一顆都沒有少：
//   1. 這一刻的光點先畫在自己的一張圖（dots）
//   2. 疊進「走過的路」（hist）：每一點只記最近最亮的那顆的顏色，和這段光還剩幾成時間；時間還夠就照原本的亮度，最後三分之一才淡掉
//   3. 把「走過的路」疊在天空上，取比較亮的那個（跟長時間曝光的照片一樣）
//   鏡頭轉動時，走過的路要跟著景物走：路記在一個固定的方向（ref，四周多一圈），新的光點蓋上去、拿出來看都只對照一次，取最近的點 → 不會越轉越糊。轉出那一圈才換一個方向重記
//   兩指放大時，走過的路要跟著變大。每次都重抄會越抄越像方塊 → 放大到 1.35 倍才重抄一次，停下來再對準；放大多少，舊的路就提早淡掉多少
//   App 的同一套在 DzStreetLayer.cs、DzStreet.shader 的 DZPT_ADD／DZPT_SHOW
const M = 48;                                    // 四周多記幾個像素
const COM = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uHist, uDots; uniform mat3 uA, uB; uniform vec4 uSz; uniform float uDec, uK, uDim;
out vec4 oC;
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
// uDim＝走過的路留幾成亮（圓點狀態壓暗，只墊在縫裡：暗的地方留多一點才不會看到黑，亮的有上限才不會拖出一串珠子）；剛畫上去的那顆照原本的亮度
float life(vec4 h) { float a = min(h.a * 2.857, 1.0), l = max(dot(h.rgb * h.rgb, L), 1e-4); a = a * a * (3.0 - 2.0 * a); a *= a; return h.a > 0.998 ? a : a * min(clamp(0.0135 / l, uDim, max(uDim, 0.75)), 0.03 / ((1.0001 - uDim) * l)); }
vec4 at(sampler2D s, mat3 m, vec2 sz) { vec3 q = m * vec3(gl_FragCoord.xy, 1.0); vec2 p = q.xy / q.z; return q.z > 0.0 && p.x >= 0.0 && p.y >= 0.0 && p.x < sz.x && p.y < sz.y ? texelFetch(s, ivec2(p), 0) : vec4(0.0); }
`;
const ADD_FS = COM + `void main()
{
    vec4 h = at(uHist, uA, uSz.xy), d = at(uDots, uB, uSz.zw); h.a = max(h.a - uDec, 0.0);
    oC = d.a > 0.02 && dot(d.rgb, L) >= dot(h.rgb * h.rgb, L) * life(h) ? vec4(sqrt(d.rgb), 1.0) : h;      // 存開根號的亮度：暗的地方才夠細
}`;
const SHOW_FS = COM + `void main() { vec4 h = at(uHist, uA, uSz.xy); oC = vec4(h.rgb * h.rgb * (life(h) * uK), 1.0); }`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const viewOf = (c, m) => { const w = c.uScreen[0], h = c.uScreen[1]; return { R: [...c.uCamR], U: [...c.uCamU], F: [...c.uCamF], tx: c.uTan[0] * (w + 2 * m) / w, ty: c.uTan[1] * (h + 2 * m) / h, w: w + 2 * m, h: h + 2 * m }; };
// a 畫面上的像素 → b 畫面上的像素（直排 3×3）
function map(a, b) {
    const o = new Float32Array(9), v = [0, 1, 2].map(i => [a.R[i] * a.tx * 2 / a.w, a.U[i] * a.ty * 2 / a.h, a.F[i] - a.R[i] * a.tx - a.U[i] * a.ty]);
    for (let k = 0; k < 3; k++) { const c = [v[0][k], v[1][k], v[2][k]], z = dot(c, b.F); o[k * 3] = (dot(c, b.R) / b.tx + z) * b.w / 2; o[k * 3 + 1] = (dot(c, b.U) / b.ty + z) * b.h / 2; o[k * 3 + 2] = z; }
    return o;
}
const NONE = new Float32Array(9);

// ---- 兩種樣子輪流（使用者 12-25：平常是點狀，偶爾抖個幾秒就回到點狀；移動的時候抖，有時也用點狀）
//   點狀＝一顆一顆的圓點，走過的路壓到很暗（DIM），只墊在縫裡，不會看到黑；抖＝每顆拖著走過的路（TRAIL 秒，一樣亮）
//   平常隔 STIR_GAP～＋8 秒抖 STIR_ON 秒；走路、進場、轉得很快的時候抖，停下來 1.2 秒就縮回點狀；走三次有一次從頭到尾都是點狀
//   App 的同一套在 DzStreetLayer.cs 的 DzStir
export class Stir {
    constructor(K) { Object.assign(this, { K, k: 0, left: 0, gap: K.STIR_GAP, n: 0, walks: 0, use: true, was: false, w: 0, rest: 99, F: null }); }
    next() { const s = Math.sin(++this.n * 12.9898) * 43758.5453; return this.K.STIR_GAP + 8 * (s - Math.floor(s)); }
    // F＝鏡頭朝哪、walk＝正在走路（0～1＝走多快，沒在走是 -1）、enter＝散開幾成。回傳 [拖影留幾秒, 走過的路留幾成亮]
    tick(dt, F, walk, enter) {
        const K = this.K, go = walk >= 0, f = this.F, c = f ? f[0] * F[0] + f[1] * F[1] + f[2] * F[2] : 1; this.F = [F[0], F[1], F[2]];
        this.w += (Math.acos(Math.min(Math.max(c, -1), 1)) / Math.max(dt, 1e-3) - this.w) * (1 - Math.exp(-dt / 0.12));      // 轉多快（弧度／秒）
        if (go && !this.was) this.use = ++this.walks % 3 !== 0;
        const move = go ? this.use : enter > 0.02; if (move) { this.left = 1.2; this.rest = 0; } else if (go) this.left = 0;
        else if (this.left > 0) { this.left -= dt; this.rest = 0; if (this.left <= 0) this.gap = this.next(); }
        else { this.rest += dt; this.gap -= dt; if (this.gap <= 0) this.left = K.STIR_ON; else if (this.w > 1.05 && this.rest > 8) this.left = 3; }
        this.was = go; const on = K.STIR >= 0 ? K.STIR : move || this.left > 0 ? 1 : 0; this.k += (on - this.k) * (1 - Math.exp(-dt / (on > this.k ? 0.2 : 0.45)));
        const s = 1 - Math.max(0.8 * enter, go ? 0.5 * walk * this.k : 0); return [(K.HOLD + (K.TRAIL - K.HOLD) * this.k) * s, K.DIM + (1 - K.DIM) * this.k];      // 飛得很快的時候留短一點，不然整個畫面都是線
    }
}

export class Trail {
    constructor(gl, G, U, T, quad) { Object.assign(this, { gl, G, U, T, quad, ref: null, cur: 0, acc: 0, h: null, ty: 0, still: 1 }); this.add = G.program(gl, G.FS_VS_SRC, ADD_FS, '拖影：疊進去'); this.show = G.program(gl, G.FS_VS_SRC, SHOW_FS, '拖影：拿出來'); }
    free() { const gl = this.gl; if (this.h) for (const t of [...this.h, this.d]) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.col); } this.h = this.d = this.ref = null; }
    make(w, h, fmt, dep) {
        const gl = this.gl, fb = gl.createFramebuffer(), col = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, col); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0); if (dep) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
        return { fb, col, w, h };
    }
    clear() { this.ref = null; }                  // 走過的路不算數了（換地方、離開街景）
    // 開始畫這一刻的光點。深度跟主畫面共用（光點畫完主畫面才開始）
    begin(target, cam) {
        const gl = this.gl, w = target.w, h = target.h;
        if (!this.d || this.d.w !== w || this.d.h !== h || this.dep !== target.dep) { this.free(); this.dep = target.dep; this.d = this.make(w, h, gl.SRGB8_ALPHA8, target.dep); this.h = [0, 1].map(() => this.make(w + 2 * M, h + 2 * M, gl.RGBA8)); }
        this.v = viewOf(cam, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, this.d.fb); gl.viewport(0, 0, w, h); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.cam = cam;
    }
    // 光點畫完了：疊進走過的路。sec＝留幾秒、dim＝走過的路留幾成亮
    end(dt, [sec, dim]) {
        this.dim = dim;
        const z = this.ty > 0 && this.v ? Math.abs(Math.log(this.v.ty / this.ty)) : 0; this.ty = this.v.ty; this.still = z > 0.002 ? 0 : this.still + dt; dt += sec * 1.2 * z;
        const gl = this.gl, old = this.ref; gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); if (!old || !this.fits(old)) this.ref = viewOf(this.cam, M);
        this.acc += dt / Math.max(sec, 0.02) * 255; const n = Math.min(Math.floor(this.acc), 255); this.acc -= Math.floor(this.acc);
        const a = this.h[this.cur], b = this.h[this.cur ^= 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.viewport(0, 0, b.w, b.h);
        this.pass(this.add, { uHist: a.col, uDots: this.d.col, uA: old ? map(this.ref, old) : NONE, uB: map(this.ref, this.v), uSz: [a.w, a.h, this.d.w, this.d.h], uDec: n / 255, uDim: dim });
    }
    // 現在的畫面還在記的範圍裡嗎（放大縮小也要重記；正在放大的時候寬一點）
    fits(r) {
        const v = this.v, m = map(v, r), z = r.ty / (v.ty * r.h / v.h); if (r.w !== v.w + 2 * M || r.h !== v.h + 2 * M || z < 0.985 || z > (this.still < 0.25 ? 1.35 : 1.015)) return false;
        for (let i = 0; i < 4; i++) { const x = (i & 1) * v.w, y = (i >> 1) * v.h, z = m[2] * x + m[5] * y + m[8], px = (m[0] * x + m[3] * y + m[6]) / z, py = (m[1] * x + m[4] * y + m[7]) / z; if (!(z > 0.05) || px < 0 || py < 0 || px > r.w || py > r.h) return false; }
        return true;
    }
    // 疊在畫面上（主畫面已經綁好）。k＝幾成（原貌蓋上去的時候光點慢慢淡掉）
    draw(k) { const gl = this.gl, h = this.h[this.cur]; gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); this.pass(this.show, { uHist: h.col, uA: map(this.v, this.ref), uSz: [h.w, h.h, 0, 0], uK: k, uDim: this.dim }, true); gl.blendEquation(gl.FUNC_ADD); }
    pass(pr, ex, blend) { const gl = this.gl; gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); if (!blend) gl.disable(gl.BLEND); this.G.use(gl, pr, this.U, this.T, ex); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); }
}
