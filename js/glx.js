import { fetchBlob } from './net.js';
// WebGL2 的小工具：編譯著色器、照名稱把全域參數（sky.js 的 U）送進去、貼圖、畫面緩衝
export function makeGL(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('這個瀏覽器不支援 WebGL2');
    return gl;
}

// 著色器：叫 program() 只是排隊，用到的那一刻才編；其他的每一格編一支（pump）。以前一打開就把 30 幾支全部編完才做別的事，慢的手機上相機要多等好幾秒才出現
//   瀏覽器會自己在背景編的（KHR_parallel_shader_compile），編好了才去拿，主畫面不用等；不會的就一格一支
const fast = [], slow = [], fly = []; let late = false, par, era = 0;
export function lateOn(on) { late = on; }                              // 這之後排進來的不急（街景才用得到的），最後再編
export function first(q) { const i = fast.indexOf(q); if (i > 0) fast.unshift(...fast.splice(i, 1)); }
export function clearQueue() { era++; fast.length = slow.length = fly.length = 0; par = undefined; late = false; }      // 顯示卡資源被收回：還在排的都不算數了
const compiled = (gl, q) => { if (par === undefined) par = gl.getExtension('KHR_parallel_shader_compile'); return !par || gl.getProgramParameter(q._p, par.COMPLETION_STATUS_KHR); };
class Prog {
    constructor(gl, vs, fs, name, keep) { Object.assign(this, { gl, src: [vs, fs], name, keep, missing: new Set(), era, _p: null, _s: null, _uni: null }); }
    get p() { this.make(); return this._p; }
    get uni() { return this._uni || this.make(); }
    start() {                                                          // 送出去編，不等
        if (this._p) return; const gl = this.gl, p = this._p = gl.createProgram();
        this._s = this.src.map((src, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; });
        if (this.keep) gl.transformFeedbackVaryings(p, this.keep, gl.INTERLEAVED_ATTRIBS);
        gl.linkProgram(p);
    }
    make() {                                                           // 要用了：編好、檢查、記下有哪些參數
        if (this._uni) return this._uni; this.start(); const gl = this.gl, p = this._p;
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            if (gl.isContextLost()) return [];                         // 不是編錯，是顯示卡資源被收回：等一下會整份重建
            this.src.forEach((src, i) => {
                const s = this._s[i]; if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return;
                const log = gl.getShaderInfoLog(s) || '', m = /ERROR: \d+:(\d+)/.exec(log); let ctx = '';
                if (m) { const ln = +m[1], L = src.split('\n'); ctx = '\n' + L.slice(Math.max(0, ln - 3), ln + 2).map((t, k) => (Math.max(0, ln - 3) + k + 1) + ': ' + t).join('\n'); }
                throw new Error('著色器編譯失敗 [' + this.name + (i ? ' 像素' : ' 頂點') + ']\n' + log + ctx);
            });
            throw new Error('著色器連結失敗 [' + this.name + ']\n' + gl.getProgramInfoLog(p));
        }
        const uni = [], n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let unit = 0;
        for (let i = 0; i < n; i++) {
            const a = gl.getActiveUniform(p, i), u = { name: a.name.replace(/\[0\]$/, ''), type: a.type, size: a.size, loc: gl.getUniformLocation(p, a.name) };
            if (a.type === gl.SAMPLER_2D) u.unit = unit++;
            uni.push(u);
        }
        return this._uni = uni;
    }
}
export function program(gl, vsSrc, fsSrc, name = '', keep = null) {     // keep＝頂點程式算好要存起來的東西（transform feedback）
    const q = new Prog(gl, vsSrc, fsSrc, name, keep); (late ? slow : fast).push(q); return q;
}
// 每一格畫完叫一次
export function pump(gl) {
    for (let i = fly.length; i--;) if (fly[i]._uni || compiled(gl, fly[i])) { fly.splice(i, 1)[0].make(); if (!par) break; }
    while (fly.length < (par ? 4 : 1) && (fast.length || slow.length)) { const q = fast.shift() || slow.shift(); if (!q._uni) { q.start(); fly.push(q); } }
}
// 等到這一支編好（中間畫面照常）
export async function ready(gl, q) {
    const same = () => { if (q.era !== era) throw Object.assign(new Error('顯示卡資源被收回過，這一份不算數了'), { stale: true }); };
    same(); q.start(); do { await new Promise(r => setTimeout(r, 0)); same(); } while (!q._uni && !compiled(gl, q)); q.make();
}

// 用這個著色器：每個用到的參數先找 extra、再找 U、貼圖找 T（都是照名稱）
export function use(gl, pr, U, T, extra) {
    gl.useProgram(pr.p);
    for (const u of pr.uni) {
        if (u.type === gl.SAMPLER_2D) {
            const tex = (extra && extra[u.name]) || T[u.name];
            gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(gl.TEXTURE_2D, tex || T.__black);
            gl.uniform1i(u.loc, u.unit);
            continue;
        }
        let v = extra && u.name in extra ? extra[u.name] : U[u.name];
        if (v === undefined) { if (!pr.missing.has(u.name)) { pr.missing.add(u.name); console.warn('著色器 ' + pr.name + ' 的參數沒給：' + u.name); } continue; }
        switch (u.type) {
            case gl.FLOAT: gl.uniform1f(u.loc, v); break;
            case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
            case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v.length > 3 ? v.slice(0, 3) : v); break;
            case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
            case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
            case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
            case gl.INT: gl.uniform1i(u.loc, v); break;
        }
    }
}
export function set1(gl, pr, name, v) { const u = pr.uni.find(x => x.name === name); if (u) gl.uniform1f(u.loc, v); }

export async function loadImage(url) {
    return await createImageBitmap(await fetchBlob(url), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
// srgb＝貼圖存的是顯示用的顏色（取樣時自動換成線性亮度，等同 Unity 匯入設定的 sRGB 打勾）
export function texFromImage(gl, img, { srgb = false, repeatU = false, nearest = false } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatU ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
}
export function texFloat(gl, w, h, data, { repeatU = false } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatU ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
}
export function texSolid(gl, rgba) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
}
// 畫面緩衝：顏色用 sRGB 格式（寫進去時自動從線性亮度轉、混色在線性亮度裡做，跟 Unity 的線性色彩空間一樣）＋深度
export function makeTarget(gl, w, h) {
    const fb = gl.createFramebuffer(), col = gl.createTexture(), dep = gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, col);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, dep); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('畫面緩衝建立失敗');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, col, dep, w, h, free() { gl.deleteFramebuffer(fb); gl.deleteTexture(col); gl.deleteRenderbuffer(dep); } };
}

// 半精度的小圖（天空的漸層用）；這台裝置不能畫進去就回傳 null
export function makeLow(gl, w, h) {
    if (!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
    const fb = gl.createFramebuffer(), col = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, col); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE, free = () => { gl.deleteFramebuffer(fb); gl.deleteTexture(col); }; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { free(); return null; } return { fb, col, w, h, free };
}
// 亂數圖（鏡頭顆粒用）
export function texNoise(gl, n) {
    const d = new Uint8Array(n * n * 4); let s = 1234567; for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = s >>> 24; }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t;
}

// ---- 相機：位置永遠在原點（街景的網格都是相對眼睛的座標）；世界座標跟 Unity 一樣 x 東、y 上、z 北（左手系）
//   R、Up、F＝相機的右、上、前在世界裡的方向；回傳直排的 4×4（clip＝VP × world）
export function viewProj(R, Up, F, fovYdeg, aspect, near, far) {
    const f = 1 / Math.tan(fovYdeg * Math.PI / 360), a = (far + near) / (far - near), b = -2 * far * near / (far - near);
    // clip.x＝dot(w,R)·f/aspect、clip.y＝dot(w,Up)·f、clip.z＝dot(w,F)·a＋b、clip.w＝dot(w,F)
    const x = f / aspect;
    return { m: new Float32Array([R[0] * x, Up[0] * f, F[0] * a, F[0], R[1] * x, Up[1] * f, F[1] * a, F[1], R[2] * x, Up[2] * f, F[2] * a, F[2], 0, 0, b, 0]), p11: f, tan: [aspect / f, 1 / f] };
}
// 相機不在原點的版本（桌上模型用）：C＝相機在世界裡的位置；clip＝VP × world
export function viewProjAt(C, R, Up, F, fovYdeg, aspect, near, far) {
    const v = viewProj(R, Up, F, fovYdeg, aspect, near, far), m = v.m;
    for (let r = 0; r < 4; r++) m[12 + r] -= m[r] * C[0] + m[4 + r] * C[1] + m[8 + r] * C[2];
    return v;
}
