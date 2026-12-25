// 相機 AR：一般的相機畫面（getUserMedia）＋自己的辨識引擎（背景執行緒）＋手機方向感測器
//   為什麼不用瀏覽器內建的 AR（WebXR）：iPhone 的 Safari 不支援，所以兩種手機都走這條路
//   顯示的方式：有認到模型時，畫面顯示的是「引擎剛算完的那一張」＋那一張的位置 → 光點和畫面永遠是同一張，不會滑動
//     （代價：畫面更新速度＝辨識速度）；還沒認到時直接顯示即時畫面
//   座標：引擎的相機＝OpenCV（x 右、y 下、z 往前）、模型座標 x 東、y 上、z＝−北；光點（Content）x 東、y 上、z 北 → 差一個 z 反向
import * as G from './glx.js';
import { FS_VS } from './shaders.js';

const D2R = Math.PI / 180;
const VIDEO_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uTex; uniform vec2 uCover, uOff; uniform float uDim;
void main() { vec2 uv = 0.5 + (vUV - 0.5) * uCover + uOff; o = vec4(texture(uTex, vec2(uv.x, 1.0 - uv.y)).rgb * uDim, 1.0); }`;
const EDGE_VS = `#version 300 es
layout(location = 0) in vec3 aV; uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aV, 1.0); }`;
const EDGE_FS = `#version 300 es
precision highp float; out vec4 o; uniform vec4 uCol;
void main() { o = uCol; }`;

export class AR {
    constructor(gl, T) {
        this.gl = gl; this.T = T;
        this.initGPU();
        this.video = null; this.rec = null; this.worker = null; this.ready = false; this.busy = false; this.net = false;
        this.w = 0; this.h = 0; this.vw = 0; this.vh = 0; this.fx = 0; this.fy = 0; this.cx = 0; this.cy = 0;
        this.hfov = 68.4;                                         // 相機長邊的視角（度）。網頁拿不到真正的相機參數，用一般手機主鏡頭的數值；A22 量到的是 68.4
        this.pose = null; this.alpha = 0; this.sure = true; this.last = null; this.shownSize = [1, 1]; this.id = 0; this.sent = new Map();
        this.ori = null; this.oriOk = false; this.stats = { fps: 0, engMs: 0, netMs: 0, state: 0, conf: 0, source: 0 }; this.lastDone = 0;
        this.c2d = document.createElement('canvas'); this.ctx = this.c2d.getContext('2d', { willReadFrequently: true });
        this.onStatus = () => { }; this.edges = null; this.showEdges = false; this.sensor = 'gyro';
        this.zoom = 1; this.pan = [0, 0];                         // 兩指放大（App 的 DzZoom）：畫面點 s＝原本的點 u × zoom ＋ pan（0…1、y 朝上）
        this.pieces = 15; this.pm = null; this.focT = 0; this.hold = 0; this.onGrant = null;          // pieces：新四塊現在看得到哪幾片（1 A1、2 A2、4 B1、8 B2）
    }
    // 顯示卡上的東西（被收回之後會再呼叫一次）
    initGPU() {
        const gl = this.gl;
        this.pVideo = G.program(gl, FS_VS, VIDEO_FS, '相機畫面'); this.pEdge = G.program(gl, EDGE_VS, EDGE_FS, '模型輪廓'); G.first(this.pVideo);      // 相機畫面第一個編
        this.quad = gl.createVertexArray();
        this.texA = this._tex(); this.texB = this._tex();          // texA＝正在顯示的、texB＝送去辨識中的
    }
    _tex() {
        const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return t;
    }

    // 開始：rec＝測試用的錄影資料夾網址（手機錄的那種：frames.u8、gyro.csv、meta.csv、intrinsics.txt）；沒給就開相機
    async start({ rec = null, base = 'data/ar/', mesh = null, model = 'T21' } = {}) {
        this.model = model; this.worker = new Worker(new URL('./ar.worker.js', import.meta.url), { type: 'module' });
        const net = this.netWorker = new Worker(new URL('./ar.net.js', import.meta.url), { type: 'module' }), ch = new MessageChannel();      // AI 自己一條執行緒，兩條之間拉一條專線
        const ready = new Promise((res, rej) => {
            this.worker.onmessage = e => {
                const m = e.data;
                if (m.type === 'status') this.onStatus(m.text);
                else if (m.type === 'ready') { this.ready = true; this.net = m.net; this.dl = m.dl || []; res(m); }
                else if (m.type === 'result') this._result(m);
                else if (m.type === 'error') { console.error('辨識執行緒：' + m.text); this.busy = false; if (!this.ready) rej(new Error(m.text)); }
            };
            this.worker.onerror = e => rej(new Error(e.message || '辨識執行緒啟動失敗'));
            net.onerror = e => { const text = e.message || 'AI 執行緒停了'; this.worker?.postMessage({ type: 'netdown', text }); rej(new Error(text)); };
        });
        const at = new URL(base, location.href).href;
        net.postMessage({ type: 'init', base: at, model, port: ch.port1 }, [ch.port1]); this.worker.postMessage({ type: 'init', base: at, model, port: ch.port2 }, [ch.port2]);
        if (mesh) this._edges(mesh);
        if (rec) await this._openRec(rec); else await this.openCam();
        await ready;
    }
    // 相機可以先開（按按鈕的當下），辨識的資料晚一點再下載
    openCam() { this.camP ??= this._openCamera(); return this.camP; }
    async _openCamera() {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('這個瀏覽器開不了相機（要用 https 或 localhost）');
        const first = window.__cam0; window.__cam0 = null;         // 手機一打開網頁就先要的那一次（index.html）：接著用
        const stream = await (first || window.__openCam());        // 挑主鏡頭（不要超廣角）也在 index.html
        if (this.dead) { stream.getTracks().forEach(t => t.stop()); throw new Error('相機已經關掉'); }      // 鏡頭還沒開好就按了關
        const v = document.getElementById('cam0') || document.createElement('video'); v.playsInline = true; v.muted = true; if (v.srcObject !== stream) v.srcObject = stream;
        this.lens = stream.getVideoTracks()[0]?.label || ''; this.stream = stream; await v.play(); this.video = v; if (this.dead) { stream.getTracks().forEach(t => t.stop()); throw new Error('相機已經關掉'); }
        this._listenOrientation();
    }
    async _openRec(url) {
        const txt = async f => (await fetch(url + f)).text();
        const csv = s => s.split(/\r?\n/).filter(l => l.length).map(l => l.split(',').map(Number));
        const [fx, fy, cx, cy, w, h] = (await txt('intrinsics.txt')).trim().split(/\s+/).map(Number);
        const frames = new Uint8Array(await (await fetch(url + 'frames.u8')).arrayBuffer());
        this.rec = { w, h, fx, fy, cx, cy, frames, n: Math.floor(frames.length / (w * h)), gyro: csv(await txt('gyro.csv')), meta: csv(await txt('meta.csv')).slice(1), i: 0, t0: performance.now(), fps: 15, loop: true, step: -1 };
    }
    // 切到別的 App、關螢幕再回來：瀏覽器會停掉相機。先叫它繼續，1.2 秒內沒有新畫面就重開一次；位置重新認（手機已經移動過了）。回傳 false＝相機沒有回來
    async resume() {
        const v = this.video; if (!v || this.dead) return true; this.reset();
        const t = v.currentTime; v.play().catch(() => { }); await new Promise(r => setTimeout(r, 1200));
        if (this.dead || document.hidden || v !== this.video || v.currentTime !== t && this.stream.getVideoTracks().every(k => k.readyState === 'live')) return true;
        this.stream.getTracks().forEach(k => k.stop()); this.camP = null;
        try { await this.openCam(); return true; } catch (e) { if (this.dead) return true; console.warn('相機沒有回來', e); return false; }
    }
    stop() {
        if (this.dead) return; this.dead = true; removeEventListener('deviceorientation', this.oriFn);
        this.stream?.getTracks().forEach(t => t.stop()); if (this.video && this.video.srcObject === this.stream) this.video.srcObject = null; document.body.classList.remove('cam0'); this.worker?.terminate(); this.netWorker?.terminate(); this.video = null; this.rec = null; this.worker = null; this.ready = false; this.pose = null;
        for (const t of [this.texA, this.texB]) this.gl.deleteTexture(t);
    }

    // ---- 手機方向 → 相機到世界的旋轉（OpenCV 相機軸、世界 y 朝上、沒有位移）＋世界的「上」在相機座標的方向
    async askOrientation() {   // iPhone 要在使用者按按鈕的當下問
        try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) { const ok = (await DeviceOrientationEvent.requestPermission()) === 'granted'; if (ok) this.onGrant?.(); return ok; } } catch (e) { return false; }
        return true;
    }
    // 一打開就自動開相機的時候不能問（要手指點下去才行）：第一次碰畫面再問。沒有方向感測器也認得到，只是手歪著拿比較難認
    askLater() {
        if (this.asked || typeof DeviceOrientationEvent === 'undefined' || !DeviceOrientationEvent.requestPermission) return; this.asked = true;
        DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted' && !this.dead) { this._listenOrientation(); this.onGrant?.(); } }, () => { this.asked = false; });      // 被擋掉（不算點下去）：下一次碰再問
    }
    _listenOrientation() {
        if (this.oriFn) removeEventListener('deviceorientation', this.oriFn);
        this.oriFn = e => { if (e.beta !== null && e.gamma !== null) { this.ori = [e.alpha || 0, e.beta, e.gamma]; this.oriOk = true; } };
        addEventListener('deviceorientation', this.oriFn);
    }
    _sensor() {
        if (!this.oriOk) return { T: null, up: null };
        const [al, be, ga] = this.ori, a = al * D2R, b = be * D2R, g = ga * D2R, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
        // 裝置的三個軸在「東、北、上」裡的方向（W3C 的定義：R＝Rz(α)·Rx(β)·Ry(γ)）
        const dx = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg], dy = [-sa * cb, ca * cb, sb], dz = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
        const ang = (screen.orientation && screen.orientation.angle) || 0, neg = v => [-v[0], -v[1], -v[2]];
        const up = ang === 90 ? dx : ang === 270 ? neg(dx) : ang === 180 ? neg(dy) : dy, right = ang === 90 ? neg(dy) : ang === 270 ? dy : ang === 180 ? neg(dx) : dx;
        const X = right, Y = neg(up), Z = neg(dz), W = v => [v[0], v[2], v[1]];         // 相機三軸（東北上）→ 世界（東、上、北）
        const x = W(X), y = W(Y), z = W(Z);
        const T = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1];
        return { T, up: [x[1], y[1], z[1]] };
    }

    // ---- 每幀呼叫：辨識有空就送一張新的畫面過去
    tick() {
        const gl = this.gl;
        if (this.rec) return this._tickRec();
        const v = this.video; if (!v || v.readyState < 2 || !v.videoWidth) return;
        if (v.videoWidth !== this.vw || v.videoHeight !== this.vh) {
            if (this.vw) { this.sent.clear(); this.hold = performance.now() + 400; }      // 手機轉過來了：還在算的那一張是舊的大小，不要用；等 0.4 秒畫面穩了再認（App 也是）
            this.vw = v.videoWidth; this.vh = v.videoHeight;
            const s = 640 / Math.max(this.vw, this.vh);
            this.w = Math.round(this.vw * s); this.h = Math.round(this.vh * s); this.c2d.width = this.w; this.c2d.height = this.h;
            this.fx = this.fy = Math.max(this.w, this.h) * 0.5 / Math.tan(this.hfov * 0.5 * D2R); this.cx = this.w * 0.5 - 0.5; this.cy = this.h * 0.5 - 0.5;
            this.pose = null;
        }
        const live = !this.pose;      // 還沒認到：顯示即時畫面
        if (live) this.grab();
        if (!this.ready || this.busy || performance.now() < this.hold) return;
        // 同一刻的畫面：一份留在顯示卡（之後顯示用）、一份縮小成灰階給引擎
        gl.bindTexture(gl.TEXTURE_2D, this.texB); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, v);
        this.ctx.drawImage(v, 0, 0, this.w, this.h);
        const px = this.ctx.getImageData(0, 0, this.w, this.h).data, n = this.w * this.h, gray = new Uint8Array(n);
        for (let i = 0, j = 0; i < n; i++, j += 4) gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
        const s = this.sensor === 'off' ? { T: null, up: null } : this._sensor();
        this._send(gray, s.T && this.sensor === 'gyro' ? s.T : null, s.T && this.sensor === 'gyro' ? 2 : 0, s.up, performance.now() / 1000, [this.vw, this.vh]);
    }
    // 相機現在的畫面放上來（還沒認到的時候，和換到「抬頭看星空」淡出的那 0.6 秒）
    grab() {
        const gl = this.gl, v = this.video; if (!v || v.readyState < 2 || !v.videoWidth) return false;
        gl.bindTexture(gl.TEXTURE_2D, this.texA); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, v); this.shownSize = [v.videoWidth, v.videoHeight]; return true;
    }
    _tickRec() {
        const r = this.rec, gl = this.gl;
        if (!this.ready || this.busy) return;
        let i = r.step >= 0 ? r.step : Math.floor((performance.now() - r.t0) / 1000 * r.fps);
        if (r.step < 0) { if (r.loop) i %= r.n; else if (i >= r.n) return; }
        if (i === r.last) return; r.last = i;
        if (r.w !== this.w) { this.w = r.w; this.h = r.h; this.vw = r.w; this.vh = r.h; this.fx = r.fx; this.fy = r.fy; this.cx = r.cx; this.cy = r.cy; }
        const gray = r.frames.slice(i * r.w * r.h, (i + 1) * r.w * r.h), rgba = new Uint8Array(gray.length * 4);
        for (let k = 0, j = 0; k < gray.length; k++, j += 4) { rgba[j] = rgba[j + 1] = rgba[j + 2] = gray[k]; rgba[j + 3] = 255; }
        gl.bindTexture(gl.TEXTURE_2D, this.texB); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, r.w, r.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        const g = r.gyro[i], ok = g && g.length >= 16 && g[15] !== 0, m = r.meta[i];
        const up = m ? [m[6], m[7], m[8]] : null;
        const useGyro = this.sensor === 'gyro' && ok;
        this._send(gray, useGyro ? g : null, useGyro ? 2 : 0, this.sensor === 'off' ? null : up, m ? m[2] : i / 30, [r.w, r.h], i);
    }
    _send(gray, T, vio, up, ts, size, frameNo = -1) {
        const id = ++this.id; this.busy = true;
        this.sent.set(id, { size, frameNo, t: performance.now() });
        this.worker.postMessage({ type: 'frame', id, gray: gray.buffer, w: this.w, h: this.h, fx: this.fx, fy: this.fy, cx: this.cx, cy: this.cy, f0: this._focal0(), T, vio, up, ts }, [gray.buffer]);
    }
    // 焦距（網頁問不到，引擎看著模型自己校正）：這支手機、這種畫面大小上次校正好的，下次從那裡開始
    _focKey() { return 'dz_foc_' + (/(\d+),/.exec(this.lens || '')?.[1] ?? '') + '_' + Math.max(this.vw, this.vh) + 'x' + Math.min(this.vw, this.vh); }      // 每一顆鏡頭分開記
    _focal0() { if (this.rec) return 0; try { const k = +localStorage.getItem(this._focKey()); return k > 0.7 && k < 1.4 ? k * this.fx : 0; } catch (e) { return 0; } }
    _focSave(f, now) {
        if (this.rec || now - this.focT < 4000) return; this.focT = now;
        try { localStorage.setItem(this._focKey(), (f / this.fx).toFixed(4)); } catch (e) { }
    }
    _result(m) {
        const s = this.sent.get(m.id); this.sent.delete(m.id); this.busy = false;
        if (!s) return;
        const now = performance.now();
        if (this.lastDone) this.stats.fps += (1000 / Math.max(now - this.lastDone, 1) - this.stats.fps) * 0.2;
        this.lastDone = now;
        Object.assign(this.stats, { engMs: m.engMs, netMs: m.netMs || this.stats.netMs, state: m.state, conf: m.conf, source: m.source, frameNo: s.frameNo, npts: m.npts });
        this.last = m;
        const had = !!this.pose;
        // 新四塊：引擎說「不確定」（狀態 3）或跟丟了，附的位置是猜的（差 20～300 像素）→ 光點留在最後一個確定的位置、0.15 秒淡掉（fade），認回來再淡入
        const p = m.state !== 0 ? { R: m.R, t: m.t, state: m.state, conf: m.conf, f: m.f || this.fx } : null;      // f：算這個位置時用的焦距，畫的時候要用同一個
        this.sure = m.pieces === undefined || m.state === 1 || m.state === 2;
        if (this.sure) this.pose = p; else if (this.alpha <= 0) this.pose = null;
        if (m.pieces !== undefined && m.state !== 0) this.pieces = m.pieces || 15;
        if (this.sure) this._each(m);
        if (m.f && m.state === 1) { if (!had) this.focT = now; else this._focSave(m.f, now); } else this.focT = now;      // 連續追蹤 4 秒才算數
        if ((this.sure || this.alpha <= 0) && (this.pose || this.rec || had)) { const t = this.texA; this.texA = this.texB; this.texB = t; this.shownSize = s.size; }   // 顯示剛算完的那一張。光點正在淡掉（位置停在最後確定的那一張）的時候畫面也先停住，不然光點會跟模型錯開
    }
    // 每一片自己的位置：主要那組（＝m.R／m.t）的幾片是 null，沒拼在一起的那幾片存「多出來的位置」（光點座標、直排 4×4，給 table.setPieces）。剛不見的那片留在最後的地方淡掉
    _each(m) {
        const e = m.each; if (!e) { this.pm = null; return; }
        const old = this.pm || [null, null, null, null], pm = [...old], Rl = m.R, tl = m.t; let lead = -1;
        for (let q = 0; q < 4; q++) if (e[q]) {
            const { R, t } = e[q], d = [t[0] - tl[0], t[1] - tl[1], t[2] - tl[2]], r = new Float32Array(16); let far = 0; r[15] = 1;
            for (let i = 0; i < 3; i++) { const si = i === 2 ? -1 : 1; for (let j = 0; j < 3; j++) r[j * 4 + i] = (Rl[i] * R[j] + Rl[3 + i] * R[3 + j] + Rl[6 + i] * R[6 + j]) * si * (j === 2 ? -1 : 1); r[12 + i] = (Rl[i] * d[0] + Rl[3 + i] * d[1] + Rl[6 + i] * d[2]) * si; }
            for (let i = 0; i < 16; i++) far = Math.max(far, Math.abs(r[i] - (i % 5 ? 0 : 1)));
            if (far < 1e-4) { lead = q; pm[q] = null; } else pm[q] = r;
        }
        const b = lead >= 0 ? old[lead] : null;                    // 主要那組換人了：沒看到的那幾片，記著的位置換成跟新的主要那組比
        if (b) for (let q = 0; q < 4; q++) if (!e[q]) { const c = old[q], r = new Float32Array(16), v = c || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; r[15] = 1; for (let k = 0; k < 4; k++) { const x = k < 3 ? [v[k * 4], v[k * 4 + 1], v[k * 4 + 2]] : [v[12] - b[12], v[13] - b[13], v[14] - b[14]]; for (let i = 0; i < 3; i++) r[k * 4 + i] = b[i * 4] * x[0] + b[i * 4 + 1] * x[1] + b[i * 4 + 2] * x[2]; } pm[q] = r; }
        this.pm = pm.some(x => x) ? pm : null;
    }
    fade(dt) { this.alpha = !this.pose ? 0 : this.last && this.last.pieces === undefined ? 1 : Math.min(1, Math.max(0, this.alpha + (this.sure ? dt : -dt) / 0.15)); if (!this.sure && this.alpha <= 0) this.pose = null; return this.alpha; }      // 每一格叫一次：光點現在幾成亮
    reset() { this.worker?.postMessage({ type: 'reset' }); this.pose = null; }
    // 對照測試用：固定一張圖＋一個已知的相機參數和姿態（不開相機、不跑辨識）
    setStill(img, k, R, t) {
        const gl = this.gl;
        if (img) { gl.bindTexture(gl.TEXTURE_2D, this.texA); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img); }
        Object.assign(this, { w: k.w, h: k.h, vw: k.w, vh: k.h, fx: k.fx, fy: k.fy, cx: k.cx, cy: k.cy }); this.shownSize = [k.w, k.h];
        this.pose = { R, t, state: 1, conf: 1 }; this.sure = true; this.alpha = 1;
    }

    // ---- 兩指放大：整個畫面（相機＋光點）一起放大，對位不會跑掉。1～4 倍，拉回 1 倍就回到原本的樣子
    setZoom(z, x, y) {
        z = Math.min(Math.max(z, 1), 4); if (z <= 1.001) { this.zoom = 1; this.pan = [0, 0]; return; }
        const c = v => Math.min(Math.max(v, 1 - z), 0); this.zoom = z; this.pan = [c(x), c(y)];
    }
    // ---- 畫相機畫面（填滿畫布，多的裁掉），回傳裁切比例給投影用
    cover(cw, ch) {
        const Av = this.shownSize[0] / this.shownSize[1], Ac = cw / ch;
        return Ac > Av ? [1, Av / Ac] : [Ac / Av, 1];
    }
    drawVideo(cw, ch, dim = 1) {
        const gl = this.gl;
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);
        const cv = this.cover(cw, ch), z = this.zoom, off = i => ((0.5 - this.pan[i]) / z - 0.5) * cv[i];
        G.use(gl, this.pVideo, {}, this.T, { uTex: this.texA, uCover: [cv[0] / z, cv[1] / z], uOff: [off(0), off(1)], uDim: dim });
        gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (!this.seen && this.shownSize[0] > 1) { this.seen = true; document.body.classList.remove('cam0'); }      // 從這一張開始由這裡畫，一打開先放著的那個影片收起來
    }
    // 畫面的半個視角（正切）：橫、直
    tan(cw, ch) { const [sx, sy] = this.cover(cw, ch), z = this.zoom; return this.fx ? [this.w * sx / (2 * this.fx * z), this.h * sy / (2 * this.fy * z)] : null; }
    // 現在顯示的那一張的相機（給光點的著色器用；世界＝光點座標，x 東、y 上、z 北，單位＝實體公尺）
    camera(cw, ch, near = 0.01, far = 20) {
        const p = this.pose; if (!p) return null;
        const R = p.R, t = p.t, [sx, sy] = this.cover(cw, ch), k = p.f ? p.f / this.fx : 1, fx = this.fx * k, fy = this.fy * k;
        const Rc = [R[0], R[1], -R[2], R[3], R[4], -R[5], R[6], R[7], -R[8]];      // X_cam＝Rc·X_content＋t
        const z = this.zoom, zx = z + 2 * this.pan[0] - 1, zy = z + 2 * this.pan[1] - 1;      // 放大：x'＝z·x＋zx、y'＝z·y＋zy（−1…1 的座標）
        const A = 2 * fx / (this.w * sx) * z, B = (2 * (this.cx + 0.5) / this.w - 1) / sx * z + zx, C = 2 * fy / (this.h * sy) * z, D = (2 * (this.cy + 0.5) / this.h - 1) / sy * z - zy;
        const a = (far + near) / (far - near), b = -2 * far * near / (far - near);
        // clip＝P·(Rc·X＋t)：P 的四列＝(A,0,B,0)、(0,−C,−D,0)、(0,0,a,b)、(0,0,1,0)
        const row = (k0, k1, k2, k3) => [k0 * Rc[0] + k1 * Rc[3] + k2 * Rc[6], k0 * Rc[1] + k1 * Rc[4] + k2 * Rc[7], k0 * Rc[2] + k1 * Rc[5] + k2 * Rc[8], k0 * t[0] + k1 * t[1] + k2 * t[2] + k3];
        const r0 = row(A, 0, B, 0), r1 = row(0, -C, -D, 0), r2 = row(0, 0, a, b), r3 = row(0, 0, 1, 0);
        const uVP = new Float32Array([r0[0], r1[0], r2[0], r3[0], r0[1], r1[1], r2[1], r3[1], r0[2], r1[2], r2[2], r3[2], r0[3], r1[3], r2[3], r3[3]]);
        const pos = [-(Rc[0] * t[0] + Rc[3] * t[1] + Rc[6] * t[2]), -(Rc[1] * t[0] + Rc[4] * t[1] + Rc[7] * t[2]), -(Rc[2] * t[0] + Rc[5] * t[1] + Rc[8] * t[2])];
        return { uVP, uCamPos: pos, uCamR: [Rc[0], Rc[1], Rc[2]], uCamU: [-Rc[3], -Rc[4], -Rc[5]], uCamF: [Rc[6], Rc[7], Rc[8]], uP11: C, uScreen: [cw, ch], A, B, C, D, Rc };
    }
    // 螢幕上的一點（0…1，左上角是原點）→ 光點座標裡的一條射線（點兩下進街景用）
    ray(nx, ny, cw, ch) {
        const c = this.camera(cw, ch); if (!c) return null;
        const d = [((nx * 2 - 1) - c.B) / c.A, -((1 - ny * 2) + c.D) / c.C, 1], Rc = c.Rc;
        const w = [Rc[0] * d[0] + Rc[3] * d[1] + Rc[6] * d[2], Rc[1] * d[0] + Rc[4] * d[1] + Rc[7] * d[2], Rc[2] * d[0] + Rc[5] * d[1] + Rc[8] * d[2]], l = Math.hypot(...w);
        return { o: c.uCamPos, d: [w[0] / l, w[1] / l, w[2] / l] };
    }
    // ---- 檢查用：把模型的稜線畫在畫面上（對不對得上一看就知道）
    _edges(meshBytes) {
        const gl = this.gl, dv = new DataView(meshBytes), nv = dv.getInt32(4, true), nt = dv.getInt32(8, true), ne = dv.getInt32(12, true);
        const src = new Float32Array(meshBytes, 16 + nv * 12 + nt * 12, ne * 6), v = new Float32Array(src);
        for (let i = 2; i < v.length; i += 3) v[i] = -v[i];                         // z＝−北 → z＝北
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
        this.edges = { vao, n: ne * 2 };
    }
    drawEdges(cam, col = [0.2, 1, 0.6, 1]) {
        if (!this.edges || !cam) return;
        const gl = this.gl; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
        G.use(gl, this.pEdge, {}, this.T, { uVP: cam.uVP, uCol: col });
        gl.bindVertexArray(this.edges.vao); gl.drawArrays(gl.LINES, 0, this.edges.n);
    }
}
