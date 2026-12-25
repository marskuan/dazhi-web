// 大直光害・網頁版主程式（對應 Unity 版的 DzSkyMode.cs：每幀排繪製順序、街景走動、介面）
import { fetchBytes, FILES, NETLOG, NETBYTES } from './net.js';
import { U, K, St, prm, Paint, applyParams, SkyGlow, ColorWave, updateLight, frame, EnterMix, TripDur, smooth, Nelm, CountVisible, test, Site, SimTime, EqToWorld, SqmFromLight } from './sky.js';
import { Plan } from './plan.js';
import * as G from './glx.js';
import * as SH from './shaders.js';
import { StreetLink } from './street-link.js';
import { Table, tablePrm, applyTableParams, applyStyle, Modes, TouchPlay } from './table.js';
import { H, makeUI, makeSwipe } from './dock.js';
import { U as uiUnit } from './tutorial.js';                 // 介面的單位（短邊 ÷ 1080）
import { AR } from './ar.js';
import { Real, RealScene, dayA, dotA } from './real.js';
import { Trail, Stir } from './trail.js';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const D2R = Math.PI / 180;
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = x => Math.min(Math.max(x, 0), 1);
const s01 = x => smooth(0, 1, x);

const canvas = $('gl');
let gl, T = {}, P = {}, target = null, low = null, quad, trail = null, stir = null;       // low＝天空漸層用的 1/8 小圖
const cam = { az: +(Q.get('az') ?? 20), alt: +(Q.get('alt') ?? 4), zoom: 1, R: [1, 0, 0], Up: [0, 1, 0], F: [0, 0, 1], fov: 55, sensor: false, sF: [0, 0, 1], sU: [0, 1, 0] };   // sF、sU＝手機指的方向（感測器）
const st = {
    ready: false, place: null,            // place＝現在站的地方（粒子、燈量、天空）
    old: null, trip: null, walkT: 1,      // 走路：出發地那一份、走到哪了（tripStart）、走了幾成（1＝沒有在走）
    going: false, dir: null,              // 街景裡正在往別的地方去（從點下去到走到）、往哪走（世界的水平方向）：小人跟著跑，往前走就是背對我們
    busy: false, fxIn: 99, leave: 0, copyNow: -1, copyAim: -1, copyDt: 1 / 30, copyTick: 0, copyCnt: 0, copyMax: 0, copySlow: 0, copyKeep: 0, stars: null, visible: 0, nextCount: 0,
    fixedCopies: Q.has('copies') ? +Q.get('copies') : 0, fixedTime: Q.has('t') ? +Q.get('t') : -1,
};
let link = null, table = null, ar = null, real = null;      // real＝「原貌」（白天真正的樣子）
// 畫面有三種：start＝載入中、table＝桌上模型的光點（手機一打開就是相機，對著實體模型看；沒開相機就用手轉著看）、street＝走進街景
st.mode = 'start'; st.streetReady = false; st.tcam = null;
st.sky = false;                                             // 還沒走進街景、抬頭看星空：畫面跟街景同一套（mode 也是 street），只是不能走、按鈕剩 5 顆
const FADE = 0.6, fd = { k: 0, to: 0, live: false, last: null, fb: null, tex: null, w: 0, h: 0, F: null, U: null, tan: null };      // 換畫面的淡入淡出（fadeTo）
const orb = { az: 0, el: 45, zoom: 1, va: 0, ve: 0, held: false };                      // 沒開相機時的觀看角度（跟 Unity 出圖用的一樣：從南邊斜 45° 看；距離看 seatNow）
// 桌上是哪個模型（預設＝最新列印的四塊 A1 A2 B1 B2，共 50×50 公分；網址加 ?m=21＝原本的 T21）。座標同一套：原點在 T21 的西南角，所以新的往南多 15 公分
const MODEL = Q.get('m') === '21' ? 'T21' : 'M50', BOX = MODEL === 'M50' ? { x0: 0, x1: 0.5, z0: -0.15, z1: 0.35 } : { x0: 0, x1: 0.24, z0: 0, z1: 0.2 };
if (MODEL === 'M50') Plan.A = Plan.AREA50;
// 新四塊的街景：1250×1250 公尺切成 9 個 600×500 公尺、互相重疊的視窗，站到哪裡才載哪一個。中間左邊那個就是原本大直街那一塊（有真的空拍圖和實景照片），資料不變
const WIN = [];
if (MODEL === 'M50') [-375, 0, 375].forEach((oz, j) => [0, 325, 650].forEach((ox, i) => WIN.push({ ox, oz, name: ox || oz ? 'W' + j + i : '', b: ['11', '12', '20', '21', '22'].includes(`${j}${i}`) ? 'b' : '', sky: [ox - Plan.A.x0, oz - Plan.A.z0] })));
let win = MODEL === 'M50' ? WIN.find(w => !w.name) : { ox: 0, oz: 0, name: '' };
// 站在 (x, z) 時離視窗邊緣多遠（視窗邊就是模型邊的不算）→ 挑最遠的那個；原本那一塊資料最好，多給 40 公尺
const winEdge = (w, x, z) => { const A = Plan.A, e = (v, lo, hi, a, b) => Math.min(lo <= a ? (v < lo ? v - lo : 1e3) : v - lo, hi >= b ? (v > hi ? hi - v : 1e3) : hi - v); return Math.min(e(x, w.ox, w.ox + 600, A.x0, A.x0 + A.w), e(z, w.oz, w.oz + 500, A.z0, A.z0 + A.h)) + (w.name ? 0 : 40); };
const winAt = (x, z) => WIN.length ? WIN.reduce((a, b) => winEdge(b, x, z) > winEdge(a, x, z) ? b : a) : win;
const winFile = (w, n) => 'data/' + (w.name ? 'w/' + w.name : 'tex/T21') + '_' + n.replace('.', (w.b || '') + '.');      // b＝0.78 加了山路路燈、重新烘過光照的視窗（檔名換掉，瀏覽器才不會拿到舊的）
const gpos = (pl, p) => [p[0] + pl.org[0], p[1], p[2] + pl.org[1]];              // 視窗裡的座標 → 整區的座標
const BOARD = [(BOX.x0 + BOX.x1) / 2, 0.008, (BOX.z0 + BOX.z1) / 2], I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
// 手機、平板：一打開就直接用相機，跟 App 一樣（12-25 使用者）。電腦的鏡頭對著人，維持先看模型，要用再按右上角的相機。?cam＝一定開、?nocam＝不要自己開（index.html 判斷的，相機在那裡就先要了）
const PHONE = !!window.__phone, AUTO = !!window.__auto;
if (Q.has('utc')) test.utcMs = Date.parse(Q.get('utc'));
if (Q.has('snap') || Q.has('t')) test.snap = true;

let ui = null;   // App 的介面（dock.js）
function toast(msg, ms = 1000) { ui?.toast(msg, ms); }
// 載入中的字；下載時每 0.3 秒在下面補一行「已下載幾 MB」（手機上才看得出是慢慢在下載，還是卡住了）
const LD = { msg: '', b0: 0, tick: 0 };
function status(msg) { LD.msg = msg; drawLoad(); }
function drawLoad() { const mb = (NETBYTES.n - LD.b0) / 1048576; $('load').textContent = LD.msg + (LD.tick && LD.msg && mb >= 0.05 ? '\n已下載 ' + mb.toFixed(1) + ' MB' : ''); }
function loadTicker(on) { clearInterval(LD.tick); LD.tick = 0; if (on) { LD.b0 = NETBYTES.n; LD.tick = setInterval(drawLoad, 300); } }
// ---- 載入時間：從按按鈕起算，每一段「下載了多少、最後一個檔幾秒下載完、幾秒可以用」（?timing 顯示在畫面上，也印在主控台）
const TM = {
    t0: 0, rows: [],
    now: () => performance.timeOrigin + performance.now(),
    start() { this.t0 = this.now(); this.rows = []; NETLOG.splice(0); },
    mark(label, dl = []) {
        if (!this.t0) return;
        const all = [...NETLOG.splice(0), ...dl], mb = all.reduce((a, e) => a + (e.b || 0), 0) / 1048576;
        const sec = t => ((t - this.t0) / 1000).toFixed(1);
        const lastDl = all.length ? Math.max(...all.map(e => e.e)) : 0;
        this.rows.push(label + '：' + sec(this.now()) + ' 秒' + (all.length ? `（下載 ${mb.toFixed(1)} MB，${all.length} 個檔，最後一個在 ${sec(lastDl)} 秒下載完）` : ''));
        this.show();
    },
    span(label, t1) { this.rows.push(label + '：' + ((this.now() - t1) / 1000).toFixed(1) + ' 秒'); this.show(); },
    show() { console.log('[載入時間]\n' + this.rows.join('\n')); if (Q.has('timing')) { $('timing').textContent = this.rows.join('\n'); $('timing').classList.add('on'); } },
};

// ---------------------------------------------------------------- 初始化
// 顯示卡上的東西：著色器和基本貼圖（顯示卡資源被收回之後要整份重建，見 restoreGPU）
let QUAD = false; const GUARD = 16;                          // 粒子用「點」畫；GUARD＝視窗往外多留幾個像素，中心剛好在畫面外的粒子才不會整顆不見
function makeGPU() {
    QUAD = Q.has('quad') || gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] < 64;      // 很舊的顯示卡畫不了夠大的點 → 用原本的方塊
    G.clearQueue();
    P.present = G.program(gl, SH.FS_VS, SH.PRESENT_FS, '送上螢幕'); P.over = G.program(gl, SH.FS_VS, SH.OVER_FS, '淡入淡出'); fd.fb = fd.last = null; fd.k = fd.to;
    G.lateOn(true);                                          // 從這裡到 lateOn(false)：街景才用得到的，等相機和模型的都編好了再編
    P.sky = G.program(gl, SH.FS_VS, SH.SKY_FS, '天空');
    P.skyLow = G.program(gl, SH.FS_VS, SH.SKY_LOW_FS, '天空漸層'); P.skyFast = G.program(gl, SH.SKY_FAST_VS, SH.SKY_FAST_FS, '天空（快）');
    P.lens = G.program(gl, SH.FS_VS, SH.LENS_FS, '送上螢幕＋鏡頭');
    {   // 除錯用（?dbg=）：把某一類粒子標成顏色或拿掉，找畫面差異用
        let vs = SH.P9_VS, fs = SH.P9_FS; const d = Q.get('dbg') || '';
        const rep = (src, a, b) => { if (!src.includes(a)) throw new Error('除錯開關對不到：' + a); return src.replace(a, b); };
        if (d === 'nowin') vs = rep(vs, 'if (!(type < 3.5 || isWin > 0.5)) return;', 'if (!(type < 3.5)) return;');
        if (d === 'nan') fs = rep(fs, 'oC = vec4(c, _DzSkyFade * cov * mix(1.0, sat(max(c.r, max(c.g, c.b)) * 3.0), _DzDay));', 'if (any(isnan(c)) || any(isinf(c))) c = vec3(1.0, 0.0, 1.0); oC = vec4(c, _DzSkyFade * cov);');
        if (d === 'copy') fs = rep(fs, 'oC = vec4(c, _DzSkyFade * cov * mix(1.0, sat(max(c.r, max(c.g, c.b)) * 3.0), _DzDay));', 'if (_DzCopy > 0.5) c = mix(c, vec3(0.0, 1.0, 0.0), 0.5); oC = vec4(c, _DzSkyFade * cov);');
        if (d === 'pano') vs = rep(vs, 'if (textureLod(_DzPanoM, uvP, 0.0).r < 0.04) alb = min(textureLod(_DzPano, uvP, 0.0).rgb * _DzPanoK.y, 1.0);', 'if (textureLod(_DzPanoM, uvP, 0.0).r < 0.04) alb = vec3(1.0, 0.0, 0.0); else alb = vec3(0.0, 0.0, 1.0);');
        if (d === 'raw') vs = rep(vs, 'c *= _DzBody.z * (0.7 + 0.6 * h2);', 'c = alb * 0.6; c *= _DzBody.z * (0.7 + 0.6 * h2);');
        if (d === 'lm') vs = rep(vs, 'c *= _DzBody.z * (0.7 + 0.6 * h2);', 'c = vec3(dot(c, vec3(0.333)) > 1e-4 ? 0.5 : 0.0, gCopy > 0.5 ? 0.4 : 0.0, isWin); c *= _DzBody.z * (0.7 + 0.6 * h2);');
        if (d === 'why') vs = rep(vs, 'c *= _DzBody.z * (0.7 + 0.6 * h2);', '{ float za = step(max(alb.r, max(alb.g, alb.b)), 0.03), zc = step(max(c.r, max(c.g, c.b)), 0.002); c = isWin > 0.5 ? vec3(0.05) : (zc > 0.5 ? (za > 0.5 ? vec3(0.0, 0.2, 3.0) : vec3(0.0, 3.0, 0.0)) : vec3(0.25)); } c *= _DzBody.z * (0.7 + 0.6 * h2);');
        if (d === 'c0') vs = rep(vs, 'vec3 hp = ov + gCopy * vec3(17.31, 5.73, 11.17);', 'if (gCopy < 0.5) return; vec3 hp = ov + gCopy * vec3(17.31, 5.73, 11.17);');
        const df = x => QUAD ? x.replace('#version 300 es\n', '#version 300 es\n#define QUAD\n') : x;
        P.p9 = G.program(gl, df(vs), df(fs), '立體粒子');
    }
    P.p8 = G.program(gl, SH.P8_VS, SH.P8_FS, '房子實體'); P.solid = G.program(gl, SH.SOLID_VS, SH.SOLID_FS, '房子實體（實心）');
    quad = gl.createVertexArray(); real = new RealScene(gl, G, U, T, MODEL, { far: (eye, w) => link.farDay(eye, w), ground: () => st.world, tris: baseTris });
    stir ??= new Stir(K); trail = K.TRAIL > 0 ? new Trail(gl, { ...G, FS_VS_SRC: SH.FS_VS }, U, T, quad) : null;
    G.lateOn(false); T.__black = G.texSolid(gl, [0, 0, 0, 255]); T.uNoise = G.texNoise(gl, 256);
    T._DzSkyLocal = G.texFloat(gl, SkyGlow.AZ, SkyGlow.EL, SkyGlow.tex, { repeatU: true });

    // 天空（銀河圖）、街景的光照圖只有街景用得到（共約 11 MB）→ 不在開頭等，走進街景前才載（loadSky）
    T._DzSkyMW = T._DzLm0 = T._DzLm1 = T.__black;
}
async function init() {
    gl = G.makeGL(canvas);
    for (const [k, v] of Q) if (k.startsWith('k.') && k.slice(2) in K) K[k.slice(2)] = +v;      // 測試用：?k.COPIES=1 這種寫法改參數（等同 Unity 出圖時的 DZ_FX_TUNE）
    makeGPU();
    U._DzSkyLocalK = 0; U._DzSkyFade = 1; U._DzWalkFade = 1; U._DzDay = 0; U._DzCopy = 0; U._DzCopyA = 1; U._DzPanoK = [0, 0, 0, 0];
    bindUI();
    resize(); addEventListener('resize', () => { if (gen.ok) resize(); });
    canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', restoreGPU);
    requestAnimationFrame(loop);

    // 下載過的檔存在瀏覽器裡（sw.js）；本機開發時不開，免得改了資料還讀到舊的（?sw 強制開）
    if ('serviceWorker' in navigator && (Q.has('sw') || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) && !Q.has('nosw'))
        navigator.serviceWorker.register('sw.js').catch(e => console.warn('離線存檔開不起來', e));
    table = new Table(gl, G, U, T, { once: !Q.has('old') });
    loadPlan().catch(e => console.warn('分區資料載入失敗（按「我的設計」時會再試一次）', e));
    status('');
    $('load').classList.add('off');
    if (Q.has('x') || Q.has('street')) await startStreetOnly();
    else { if (AUTO) camOn(); await startTable(); if (Q.has('rec')) camOn(); }
}

// ---- 桌上模型的光點（約 2 MB）。手機跟相機、辨識同時載，相機一好就看得到畫面（camOn）；沒有相機就光點載好先顯示。街景等這些都好了才預先載，不跟它們搶網路
let tableP = null;
function startTable() { return tableP = loadTable(); }
async function loadTable() {
    $('load').onclick = null; if (st.mode === 'start') $('load').classList.remove('off');
    if (!TM.t0) TM.start(); loadTicker(true); st.tableOn = true;
    try {
        for (let t; t !== table;) {                                // 載到一半顯示卡資源被收回過：等重建的那一份
            t = table; try { await t.load('data/', status, MODEL); } catch (e) { if (t === table && gen.ok) throw e; }
            while (!gen.ok) await new Promise(r => setTimeout(r, 100));
        }
        loadTicker(false);
        if (Q.has('style')) applyStyle(+Q.get('style'));
        for (const [k, v] of Q) if (k.startsWith('tp.')) tablePrm[k.slice(3)] = +v;
        const cam = (ar || st.arPending)?.camP;                       // 相機正在開（或在等使用者允許）：等它，不要先閃一下別的畫面；8 秒還沒好就先看模型
        if (st.mode === 'start' && cam) { status('正在打開相機…'); await Promise.race([cam.catch(() => { }), new Promise(r => setTimeout(r, 8000))]); }
        showTable(); TM.mark('光點可以用');
        if (st.camMsg) { toast(st.camMsg, 5000); st.camMsg = ''; } else if (!Q.has('shot') && !Q.has('rec') && !ar) toast('拖曳旁邊可以轉；在模型上點兩下可以走進街景', 5000);
        if (!Q.has('rec') && !ar && !st.arPending) prefetchStreet();
    } catch (e) {                                                  // 下載失敗：點一下再試
        console.error(e); loadTicker(false); status('下載不完整，檢查網路後點這裡再試一次'); $('load').classList.remove('off'); $('load').onclick = () => startTable();
    }
}
function showTable() { if (st.mode === 'start') setMode('table'); if (st.mode === 'table' && gen.ok) $('load').classList.add('off'); }
// ---- 相機：對著實體模型看（AR）。手機一打開就自動開；右上角的相機＝關掉（換成用手轉著看）、再打開
//   相機一好，畫面馬上就是相機；辨識（AI＋辨識資料，約 9 MB）同時下載，好了就開始認。開不起來（不允許、沒有相機）：用手轉著看
async function toggleCam() {
    const a = ar || st.arPending; if (a) { ar = st.arPending = null; a.stop(); ui.setCam(false); H.double(); ui.setStatus(''); if (!table.ready) $('load').classList.remove('off'); return; }
    H.heavy(); await camOn(true);
}
async function camOn(press) {                                         // press＝手指按的；不是的話就是一打開自動開的（不震，iPhone 的方向感測器也還不能問）
    const a = st.arPending = new AR(gl, T); ui.setCam(true); a.onGrant = () => { ori.ask = 'ok'; oriStart(); };
    try {
        if (press) { await a.askOrientation(); if (a.dead) return; }  // iPhone：方向感測器要在按按鈕的當下問
        if (press || !TM.t0) TM.start();
        if (Q.has('hfov')) a.hfov = +Q.get('hfov');
        if (Q.has('sensor')) a.sensor = Q.get('sensor');
        a.onStatus = () => { };
        const go = a.start({ rec: Q.get('rec'), model: MODEL }); go.catch(() => { });      // 辨識的資料馬上開始下載，不用等相機
        if (!Q.has('rec')) { await a.openCam(); if (a.dead) return; st.arPending = null; ar = a; st.camWas = true; if (PHONE) oriListen(); showTable(); TM.mark('看到相機畫面 ' + a.lens); }
        await go; if (a.dead) return;
        st.arPending = null; ar = a; TM.mark('辨識可以用', a.dl);
    } catch (e) {
        if (a.dead) return; a.stop();                              // 下載到一半自己關掉的：不用說什麼
        ar = st.arPending = null; ui.setCam(false); console.error(e); TM.mark('辨識失敗');
        const why = { NotAllowedError: '（沒有開相機的權限）', SecurityError: '（沒有開相機的權限）', NotFoundError: '（找不到相機）', OverconstrainedError: '（找不到相機）', NotReadableError: '（相機正被別的程式使用）' }[e.name] || '';
        const cam = why || e instanceof DOMException || /相機/.test(e.message);   // 相機的錯誤是 DOMException；下載和辨識執行緒的錯誤都包成 Error
        const msg = !navigator.mediaDevices?.getUserMedia ? '這個瀏覽器開不了相機，換 Safari 或 Chrome 打開；先用手轉著看' : cam ? '相機開不起來，先用手轉著看' + why : '辨識資料載不下來，先用手轉著看';   // 細節在 console，畫面上只講原因和接下來會怎樣
        if (st.mode === 'start') st.camMsg = msg; else toast(msg, 5000);      // 還在載入：畫面出來再說（loadTable），不然會被下一句蓋掉
    } finally { if (!Q.has('rec')) Promise.resolve(tableP).then(prefetchStreet); }
}
// ---- 螢幕不要自己暗掉（App 也是）：拿著手機看的時候手指沒碰螢幕，瀏覽器放一下就會關掉螢幕、相機也跟著停。切出去再回來要重新要一次
let wake = null, hidT = 0;
async function keepAwake() { if (!PHONE || document.hidden || wake && !wake.released || Q.has('shot')) return; try { wake = await navigator.wakeLock.request('screen'); } catch { } }
document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { hidT = performance.now(); return; } keepAwake();
    const a = ar; if (a && performance.now() - hidT > 500 && await a.resume() === false && ar === a) { ar = null; a.stop(); ui.setCam(false); ui.setStatus(''); toast('相機沒有回來，按右上角再開一次', 5000); }
});
function prefetchStreet() { loadStreet().then(prepSky, e => { console.error(e); }); }
// 抬頭看星空時站的地方：還沒走進過街景就是模型中央。App 也是一打開就在背景先準備好，真的抬頭的時候才不用等
let preP = null;
function prepSky() {
    if (!PHONE || st.place || st.busy || preP || !st.streetReady || !(ar || st.arPending)) return; const lk = link, n = gen.n, no = () => st.place || st.busy || lk !== link || n !== gen.n;      // no＝已經走進街景（或正要走）、顯示卡資源換過了：這一份不用了
    preP = (async () => { const bd = await lk.build(await lk.defaultPlace()); if (no()) return; const np = await makePlace(bd); if (no()) freePlace(np); else st.place = np; })().catch(e => console.warn('抬頭看星空的地方沒準備好', e)).finally(() => { preP = null; });
}
// 各種資料都只載一次；失敗就清掉，下次要用的時候再載（不然網路斷過一次就再也進不去）
let skyP = null, planP = null, streetP = null;
function loadPlan() { return planP ??= Plan.load('data/').catch(e => { planP = null; throw e; }); }      // 0.54 我的設計（19 KB＋300 KB）
const gen = { n: 0, ok: true };                                    // 顯示卡資源的第幾份（被收回一次就換一份）
async function loadSkyTex() {
    const [mw, lm0, lm1] = await Promise.all([G.loadImage('data/tex/mw_4k.jpg'), G.loadImage(winFile(win, 'lm0.webp')), G.loadImage(winFile(win, 'lm1.webp'))]);      // 無損 WebP，像素跟 png 一樣
    for (const k of ['_DzSkyMW', '_DzLm0', '_DzLm1']) if (T[k] && T[k] !== T.__black) gl.deleteTexture(T[k]);      // 上次載到一半斷線留下的
    T._DzSkyMW = G.texFromImage(gl, mw, { srgb: true, repeatU: true });
    T._DzLm0 = G.texFromImage(gl, lm0); T._DzLm1 = G.texFromImage(gl, lm1);
}
function loadSky(lk) {
    return skyP ??= Promise.all([
        loadSkyTex(),
        fetchBytes('data/' + (Plan.A.name === 'M50' ? 'M50b' : Plan.A.name) + '_up.bytes').catch(() => null),
        fetchBytes('data/DzStars.bytes').catch(() => null),
        loadPlan().catch(e => console.warn('分區資料載入失敗（按「我的設計」時會再試一次）', e)),      // 天空要先知道每格是哪一區（我的設計）
    ]).then(async ([, up, stars]) => {
        if (stars) st.stars = new Float32Array(stars);
        if (up && SkyGlow.Prepare(up)) { st.skyZoned = Plan.Ready; SkyGlow.Finish((await lk.sky(SkyGlow.Source())).T); }
    }).catch(e => { skyP = null; throw e; });
}
// 按「我的設計／規劃圖」時分區還沒載到：現在載，天空也補算每一區的光
async function needPlan() {
    await loadPlan();
    if (st.streetReady && SkyGlow.Ready && !st.skyZoned) {
        SkyGlow.SetZones(); SkyGlow.Finish((await link.sky(SkyGlow.Source())).T); st.skyZoned = true;
        const pl = st.place; if (pl) pl.skyT = (await link.skyAt(pl.stand)).T;
    }
}
function loadStreet() { return streetP ??= loadStreetOnce().catch(e => { streetP = skyP = null; link?.stop(); link = null; throw e; }); }
async function loadStreetOnce() {
    link = new StreetLink();
    const sky = loadSky(link); sky.catch(() => { });
    const info = await link.load(st.mode === 'street' ? status : () => { }, WIN.length ? win : undefined);
    await sky;
    Object.assign(St, info.st);
    st.world = makeWorld(await link.world());
    st.streetReady = true;
    TM.mark('街景資料好了', info.dl);
}
// 換到別的視窗：另開一條背景執行緒載資料，全部準備好才換過去（中間畫面不變）；換好之後舊的整條收掉，記憶體跟以前一樣只佔一份
async function openWin(w) {
    const lk = new StreetLink();
    try {
        const load = Promise.all([lk.load(null, w), SkyGlow.Ready ? lk.skySrc(SkyGlow.Source()) : null]);
        const [[info], lm0, lm1] = await Promise.all([load, G.loadImage(winFile(w, 'lm0.webp')), G.loadImage(winFile(w, 'lm1.webp'))]);
        return { w, link: lk, info, lm0, lm1, world: await lk.world() };
    } catch (e) { lk.stop(); throw e; }
}
function commitWin(n) {
    for (const k of ['_DzLm0', '_DzLm1']) if (T[k]) gl.deleteTexture(T[k]);
    T._DzLm0 = G.texFromImage(gl, n.lm0); T._DzLm1 = G.texFromImage(gl, n.lm1);
    const o = st.world; st.world = makeWorld(n.world); if (o) { o.bufs.forEach(b => gl.deleteBuffer(b)); gl.deleteVertexArray(o.vao); }
    Object.assign(St, n.info.st); link.stop(); link = n.link; win = n.w;
}
// ---- 顯示卡資源被收回（手機切到別的 App 再回來時可能發生）：瀏覽器通知可以重建時，把畫面上用到的東西全部重建，停在原本的地方
let lostTick = 0;
function onLost(e) {
    e.preventDefault(); gen.ok = false; gen.n++;
    status('畫面中斷了，正在恢復…'); $('load').classList.remove('off');
    clearInterval(lostTick); let sec = 0;
    lostTick = setInterval(() => {                                 // 回到這個分頁 8 秒還沒恢復：改成點一下重新整理（已經在重建的多等一下，慢的手機要十幾秒）
        if (document.hidden || ++sec < (gl.isContextLost() ? 8 : 30)) return;
        clearInterval(lostTick); status('畫面沒有恢復，點這裡重新整理'); $('load').onclick = () => location.reload();
    }, 1000);
}
async function restoreGPU() {
    const g = ++gen.n, old = () => g !== gen.n;                    // 恢復到一半又被收回：放棄這次，等下一次通知
    try {
        makeGPU(); target = low = null; resize();
        Plan.dropGPU(); SkyGlow.texDirty = true;
        table = new Table(gl, G, U, T, { once: !Q.has('old') });
        for (const a of new Set([ar, st.arPending])) a?.initGPU();
        if (st.tableOn) await table.load('data/', undefined, MODEL);
        if (old()) return;
        while (st.busy) { await new Promise(r => setTimeout(r, 100)); if (old()) return; }      // 正在走路／進街景：等那一份做完再重建
        if (streetP) await streetP.catch(() => { });
        if (st.streetReady) {
            st.busy = true;
            try {
                const [w] = await Promise.all([link.world(), loadSkyTex()]); if (old()) return;
                st.world = makeWorld(w);
                st.old = st.trip = null; st.walkT = 1;
                if (st.place) { const np = await makePlace(await link.build(st.place.src)); if (old()) return; st.place = np; }
            } finally { st.busy = false; }
        }
        if (old()) return;
        gen.ok = true; clearInterval(lostTick); $('load').onclick = null; status(''); $('load').classList.add('off');
    } catch (e) {
        if (old() || gl.isContextLost()) return;
        console.error(e); clearInterval(lostTick); status('畫面沒有恢復，點這裡重新整理'); $('load').onclick = () => location.reload();
    }
}
// 測試用：直接站到整區座標 (x, z)，需要的話先換視窗
async function goTo(x, z, raw = false) { const w = winAt(x, z); if (w !== win) commitWin(await openWin(w)); return link.go(x - win.ox, z - win.oz, raw); }
async function startStreetOnly() {
    $('load').classList.remove('off'); oriStart();
    try {
        status('載入街景資料…'); st.mode = 'street';
        TM.start();
        await loadStreet();
        status('生成粒子…');
        const x = Q.has('x') ? +Q.get('x') : null, z = Q.has('z') ? +Q.get('z') : null;
        const pl = x !== null && z !== null ? await goTo(x, z) : await link.defaultPlace();
        st.place = await makePlace(await link.build(pl));
        st.fxIn = Q.has('nofx') ? 99 : 0;
        st.ready = true; setMode('street'); $('load').classList.add('off');
        if (!Q.has('shot')) toast('往想去的方向點兩下，就會走過去', 1800);
    } catch (e) { console.error(e); status('街景載入失敗，檢查網路後重新整理'); }
}
// 進街景／在街景裡走路共用。find()＝問背景執行緒要站在哪裡（沒有就回傳 null）；在模型畫面＝走進街景、已經在街景＝走過去
//   to＝目的地在哪個視窗（跟現在的不一樣就先載那一個）；find 收到的 lk、w＝目的地的背景執行緒和視窗
//   dir＝往哪走（水平方向，小人跟著往那邊走）、done＝真的走過去了
//   hop＝小人跳下去（0.80）：不用走的。他往下掉、越來越小，街景一好就在半秒內縮到不見，同一時間原本的街景散開；落地的那一刻新的街景聚起來
async function travel(find, { miss, say = () => '走過去…', fail = '進不去', to = win, dir = null, done = null, jump = '', drop = null, over = false, hop = false }) {      // jump＝不用走的：原地散開、到新的地方再聚起來（DEMO 用；內容是等的時候顯示的字）；drop＝做好時已經不用去了；over＝到了山上就轉過去看山下（從地圖丟小人）
    if (st.busy || (st.mode === 'street' && st.walkT < 1)) { toast(st.mode === 'street' ? '正在走過去…' : '街景準備中…'); return; }
    st.busy = true; let nw = null, done1 = false, came = false, trip = null; const t0 = performance.now(), key = hopKey(to); if (!jump) oriStart();                                  // iPhone 要在手指點下去的當下問權限
    st.dir = st.mode !== 'street' ? null : dir && Math.hypot(dir[0], dir[2]) > 0.01 ? dir : headVec(); st.going = !hop;      // 小人從現在開始跑，到了（或走不成）才停：下載、生成要等多久都一樣
    try {
        if (!st.streetReady) { toast('街景資料下載中…', 20000); await loadStreet(); }   // 還沒預先載完（或上次沒載成功）就現在載
        const inS = st.mode === 'street' && !!st.place, walk = inS && !jump && !hop, from = st.place; if (hop) toast(inS ? '跳過去…' : '跳進街景…', 20000);
        if (to !== win) {
            if (!hop) toast(jump || (inS ? '走到下一區，載入街景…' : '載入這一區的街景…'), 20000);
            if (walk) trip = tripStart(from, add(gpos(from, from.eye), mul(norm(st.dir), 50)), from.stand[1]);      // 還不知道會站在哪裡：先往那個方向走
            nw = await openWin(to);
        }
        const lk = nw ? nw.link : link, pl = await find(lk, to);
        if (!pl) { if (trip) trip.back = true; toast(miss); return; }
        const eye = [pl.stand[0] + to.ox, pl.stand[1] + 1.6 + (pl.lift || 0), pl.stand[2] + to.oz]; if (walk && !nw) trip = tripStart(from, eye, pl.stand[1], pl.thru);
        if (!hop && (!inS || st.mode === 'street')) toast(jump || (walk ? nw ? '走到下一區，載入街景…' : say(pl) : '走進街景…'), jump || walk ? 20000 : 6000);
        const tb = TM.now(), bd = await lk.build(pl), tm = bd.tm, tc = TM.now(), gone = () => walk && st.trip !== trip; if (gone()) return; const np = await makePlace(bd, to);      // gone＝走到一半離開街景了：後面的（上傳、載照片）都不用做，馬上可以再去別的地方
        if (Real.on) { let ok = false; Promise.resolve(real.prepare(np)).catch(() => { }).then(() => { ok = true; }); for (const t = performance.now(); !ok && !gone() && performance.now() - t < 6000;) await new Promise(r => setTimeout(r, 20)); }
        if (jump) { if (!drop?.() && st.mode === 'street') { ui.toastOff(); st.leave = 0.001; for (let i = 0; i < 50 && st.leave < 1; i++) await new Promise(r => setTimeout(r, 30)); } if (drop?.() || st.mode !== 'street') { st.leave = 0; ui.toastOff(); freePlace(np); return; } }
        if (hop) { hopSec(key, (performance.now() - t0) / 1000); done1 = true; await ui.land(true, () => { if (inS) st.leave = 0.001; }); }      // 都好了：他在半秒內縮到不見，等他落地才換
        if (walk) { if (st.trip !== trip) { freePlace(np); return; } tripReady(trip, np, eye, nw); nw = null; done?.(); return; }      // 已經在路上了：接著走完（走到一半回到模型的話就不用了）
        freePlace(st.old); st.old = null; st.leave = 0;
        if (nw) { commitWin(nw); nw = null; }
        TM.span(`進街景（實景照片 ${(tm.pano / 1000).toFixed(1)}、生成粒子 ${(tm.build / 1000).toFixed(1)}、整理 ${(tm.inst / 1000).toFixed(1)}、上傳顯示卡 ${((TM.now() - tc) / 1000).toFixed(1)}）`, tb);
        freePlace(st.place); st.place = np; st.walkT = 1; st.dayIn = 0; came = true;
        ui.toastOff(); st.fxIn = jump ? K.FX_ENTER * 0.32 : hop && inS ? K.FX_ENTER * 0.5 : 0; st.ready = true;      // DEMO 換地方：前面已經散開過了，少等一段
        if (inS) { if (over && pl.look) face(...pl.look); else if (over) faceOpen(pl.open); done?.(); return; }      // 小人丟到山上：看著山下
        const g = gpos(np, np.stand); cam.az = (Math.atan2(Plan.A.x0 + Plan.A.w / 2 - g[0], Plan.A.z0 + Plan.A.h / 2 - g[2]) / D2R + 360) % 360; cam.alt = 4; cam.zoom = 1;
        st.aim = { look: !!pl.look, open: pl.open }; if (pl.look) face(pl.look[0], pl.look[1]); else cam.az = openAz(pl.open, cam.az);      // 站到山上：一開始就看著山下的城市；正對著牆：轉到開闊的那邊。手機拿著看的也一樣（oriTick），轉到那邊再跟著手機轉
        setMode('street'); if (history.state?.dz !== 'street') history.pushState({ dz: 'street' }, '');      // 手機的返回鍵＝回到模型（popstate），不是離開網頁
        toast('往想去的方向點兩下，就會走過去', 1800);
    } catch (e) { console.error(e); if (trip) trip.back = true; toast(fail + '，檢查網路後再試一次', 4000); }
    finally { nw?.link.stop(); st.busy = st.going = false; if (hop && !done1) ui.land(false); if (came && Real.on && st.mode === 'street') realWait(false); }      // 沒去成：他還是掉完，回到原來站的地方
}
// ---- 走到下一個地方（0.86）：點下去就出發，一邊走、一邊在背景算新的街景。以前要先等 2 秒算完，再走 5.5～8 秒
//   p＝時間走了幾成：新的還沒算好就慢下來，最多走到 wp；算好了接著走完。兩地的光點在路上一顆一顆換手
//   畫面只往前 WAY_V 公尺多：兩個地方腳邊都有一圈鋪滿的光點（半徑 6 公尺），走短一點腳下才一直是滿的，也不會一直有東西往臉上來。原貌看得到真的房子，照實走完
//   等的時候最多往前 WAIT_M 公尺；前面有牆就停在牆前面，牆先不開洞（牆後面是空的），算好了才穿過去
//   走到別的視窗，出發的地方也在新視窗裡面，所以一樣疊著換手；只有原貌的照片不能兩個視窗同時留著，要先散掉再換（swap）
const WAY_V = 9, WAIT_M = 3;
const waitP = (m, v) => (0.5 - Math.sin(Math.asin(1 - 2 * Math.min(Math.max(m / Math.max(v, 0.01), 0.002), 0.35)) / 3)) ** (1 / 1.3);      // 走 m 公尺是時間的幾成（s01(p^1.3)·v＝m 反過來算）
function tripStart(from, eye, y, thru = false) {                         // eye＝目的地的眼睛（整區座標）、y＝那裡的地面多高
    const g0 = gpos(from, from.eye), d = sub(eye, g0), D = Math.hypot(...d), h = Math.hypot(d[0], d[2]), v = Real.on ? D : Math.min(D, WAY_V + (D - WAY_V) * 0.02);
    freePlace(st.old); st.old = null; st.leave = 0; st.walkT = 0; if (h > 1) st.dir = d;                  // 真的走的方向
    const w = st.trip = { from, n: D > 0.01 ? mul(d, 1 / D) : [0, 0, 0], v, T: TripDur(D, Real.on), p: 0, m: 1, pr: -1, wp: Real.on ? 0.46 : waitP(WAIT_M, v), wall: 99, open: 99, ws: 0, vel: 0, out: 0, swap: null, back: false, came: false, at: [g0[0], from.stand[1], g0[2]], to: [eye[0], y, eye[2]], hole: { eye, org: [0, 0], src: { thru } } };
    if (!Real.on && h > 0.5) link.clear(from.eye, [d[0] / h, d[2] / h], d[1] / h).then(c => { if (st.trip !== w || w.pr >= 0 || c > 90) return; w.wall = c; if (c < 2.5) w.v = Math.min(v, 1.5); w.wp = waitP(Math.min(WAIT_M, Math.max(c - 3, Math.min(0.4, c - 1), 0)), w.v); }).catch(() => { });      // 前面幾公尺有牆：離牆不到 1 公尺就不往前（光點離眼睛太近會縮小，會看到黑），坡坎就在腳邊的話整段只往前 1.5 公尺
    return w;
}
function tripReady(w, np, eye, nw) {                                      // 新的街景算好了
    if (nw) {
        w.to = [eye[0], np.stand[1], eye[2]];
        if (Real.on) { w.swap = () => { w.swap = null; commitWin(nw); freePlace(w.from); st.place = np; st.dayIn = 0; w.pr = w.p; w.came = true; }; return; }
        commitWin(nw);
    }
    st.old = w.from; st.place = np; w.pr = w.p;
}
function tripStop() { const w = st.trip; if (!w) return; w.swap?.(); freePlace(st.old); st.old = st.trip = null; st.walkT = 1; }
// 每一幀走一點。回傳：兩地各看得到幾成（kOld、kNew）、鏡頭離兩地各多遠（a、b）、v3＝方向 × 讓出多寬的路
function tripTick(dt) {
    const w = st.trip; if (!w) return null;
    w.m += ((w.back || w.pr >= 0 ? 1 : clamp01((w.wp - w.p) / 0.2)) - w.m) * (1 - Math.exp(-dt / 0.12)); w.p = w.back ? Math.max(w.p - dt / 0.8, 0) : Math.min(w.p + dt * w.m / w.T, 1);
    if (w.swap) { w.out = Math.min(w.out + dt / 0.3, 1); if (w.out >= 1) w.swap(); }
    const p = w.p, ws = s01(p ** 1.3), pr = Math.min(Math.max(w.pr, 0.12), 0.8), left = 1 - w.ws, go = left > 1e-6 ? (ws - w.ws) / left : 1; st.walkT = Math.min(p, 0.999);
    w.at = lerp3(w.at, w.to, w.back ? 0 : go); w.vel = Math.abs(ws - w.ws) / Math.max(dt, 1e-3) * w.T; w.ws = ws;
    w.open = w.pr >= 0 ? Math.min(w.open + dt * 40, 99) : w.wall < 99 ? 0 : 99;      // 讓路讓到前面幾公尺：前面有牆的話，算好之前先不讓（牆後面是空的）
    const sp = s01(p / 0.2) * s01((1 - p) / 0.25), q = w.pr < 0 ? 0 : (p - pr) / (1 - pr), kOld = w.came ? 0 : (1 - 0.3 * s01(p / w.wp)) * (1 - s01((q - 0.3) / 0.6)) * (1 - s01(w.out)), kNew = w.pr < 0 ? 0 : s01(q / 0.6);      // 兩邊疊著換手：新的聚起來了，舊的才散完，中間不會空掉
    return { w, kOld, kNew, a: mul(w.n, ws * w.v), b: mul(w.n, (ws - 1) * w.v), v3: [w.n[0] * sp, w.n[1] * sp, w.n[2] * sp, w.open], go: Math.min(w.vel, 1), A: w.came ? null : w.from, B: w.pr < 0 ? null : st.place };
}
// 小人要掉多久：照前幾次實際等了幾秒估（同一區、別的區分開記）→ 掉得快慢跟得上
const hopKey = to => to !== win || !st.streetReady ? 'dz.hopN' : 'dz.hop', hopLen = {};
function hopSec(k, v) {
    if (hopLen[k] === undefined) { let s = 0; try { s = copyStore ? +localStorage.getItem(k) : 0; } catch (e) { } hopLen[k] = s > 0 && s < 13 ? s : 0; }      // 0＝還沒量過：先猜，量到第一次就直接用它
    const a = hopLen[k] || (k === 'dz.hop' ? 1.8 : 4); if (v === undefined) return a;
    v = Math.min(Math.max(v, 0.1), 12); hopLen[k] = hopLen[k] ? a + (v - a) * 0.5 : v; if (copyStore) try { localStorage.setItem(k, hopLen[k].toFixed(2)); } catch (e) { } return hopLen[k];
}
// 在桌上模型點兩下（DzSkyMode.RequestStreet）：o、d＝光點座標（實體公尺）裡的視線
//   新四塊：先看打到模型的哪裡，再決定進哪個視窗
// 0.74 DEMO：帶到最好看的那個街景，停的時候回到本來站的地方、本來看的方向
//   站得到的地方（原版 2,337 個、新四塊 17,325 個）每個看 72 個方向，照構圖打分數（中間往遠處延伸、兩側有房子、天空約三成、前後有層次、附近有燈），前幾名用滿的粒子畫出來挑的
const BEST = MODEL === 'M50' ? { x: 1063.5, z: 10.5, az: 264, alt: 9 } : { x: 551.5, z: 160.5, az: 175, alt: 9 };
let demoBack = null, demoWant = '';                                          // 本來的地方和方向；等著要去的（best＝最好看的、back＝回去）
function demoGo(on) { demoWant = on ? 'best' : demoBack ? 'back' : ''; }
function face(az, alt) { if (cam.sensor) { look.yaw = wrap180(look.yaw + az - heading()); look.pitch = alt - elev(cam.sF); look.mid = null; } else { cam.az = (az + 360) % 360; cam.alt = alt; } look.vx = look.vy = look.ease = 0; look.oct = look.to = null; cam.zoom = 1; }
// 剛進街景正對著很近的牆（9 公尺內）：轉到附近最開闊的方向；看得出去的時候照手機的方向，不動
//   o＝這裡 72 個方位各看得到多遠（street.js 的 OpenDist）
function openAz(o, h) {
    if (!o) return h; const w = a => { let m = 99; for (let i = -2; i <= 2; i++) m = Math.min(m, o[((Math.round(a / 5) + i) % 72 + 72) % 72]); return m; }; if (w(h) >= 9) return h;
    let best = -9, b = h; for (let a = 0; a < 360; a += 5) { const v = Math.min(w(a), 60) / 60 - Math.abs(wrap180(a - h)) / 360; if (v > best) { best = v; b = a; } } return b;
}
function faceOpen(o) { const h = heading(), b = openAz(o, h); if (b === h) return; if (cam.sensor) { look.yaw = wrap180(look.yaw + b - h); look.mid = null; } else cam.az = b; look.vx = look.vy = look.ease = 0; look.oct = look.to = null; }
// 走過去的 T 秒裡慢慢轉到那個方向（小人丟到山上）；手指一碰就停
function turnTo(az, alt, T) { look.to = { a: wrap180(az - heading()), p: alt - elev(cam.F), t: 0, T }; look.vx = look.vy = look.ease = 0; look.mid = null; }
function demoTick() {                                                          // 每幀：手邊沒有在走路、載入時才出發
    if (!demoWant || st.busy || st.walkT < 1) return;
    if (st.mode !== 'street' || !st.place) { demoWant = ''; demoBack = null; return; }      // 已經回到模型了
    const go = demoWant, g = gpos(st.place, st.place.stand); demoWant = '';
    if (go === 'best') {
        demoBack ??= { src: st.place.src, win, at: st.place, yaw: look.yaw, pitch: look.pitch, az: cam.az, alt: cam.alt, zoom: cam.zoom, s: cam.sensor, sky: st.sky }; if (st.sky) skyStreet(true);
        if (Math.hypot(g[0] - BEST.x, g[2] - BEST.z) < 4) { face(BEST.az, BEST.alt); return; }      // 本來就站在那裡：轉過去就好
        travel((lk, w) => lk.go(BEST.x - w.ox, BEST.z - w.oz), { to: winAt(BEST.x, BEST.z), jump: 'DEMO 開始，走到最好看的街景…', dir: [BEST.x - g[0], 0, BEST.z - g[2]], miss: '', fail: '最好看的街景載不到', drop: () => demoWant === 'back', done: () => face(BEST.az, BEST.alt) });
    } else {
        const b = demoBack, turnBack = () => { if (cam.sensor && b.s) { look.yaw = b.yaw; look.pitch = b.pitch; look.mid = null; } else if (!cam.sensor) { cam.az = b.az; cam.alt = b.alt; } else { look.yaw = wrap180(look.yaw + b.az - heading()); look.pitch = 0; } look.vx = look.vy = look.ease = 0; look.oct = null; cam.zoom = b.zoom; demoBack = null; if (b.sky) skyStreet(false); };
        if (st.place === b.at || Math.hypot(g[0] - gx(b), g[2] - gz(b)) < 1) { turnBack(); return; }      // 還沒走就停了、本來就在這裡
        travel(async () => b.src, { to: b.win, jump: '恢復原狀，走回剛剛的地方…', dir: [gx(b) - g[0], 0, gz(b) - g[2]], miss: '', fail: '回不去剛剛的地方', drop: () => demoWant === 'best', done: turnBack }).then(() => { if (demoBack === b && !demoWant) demoBack = null; });      // 沒走成（斷線）：留在這裡，下次開始再重新記
    }
}
const gx = b => b.src.stand[0] + b.win.ox, gz = b => b.src.stand[2] + b.win.oz;
//   hop＝小人從這裡跳下去；回傳估計幾秒後會到（0＝那裡不能去）
function requestStreet(o, d, hop = false) {
    const miss = '點在模型上再試一次'; if (!WIN.length) { travel(lk => lk.enter(o, d), { miss, hop }); return hopSec(hopKey(win)); }
    const h = modelHit(o, d); if (!h) { toast(miss); return 0; }
    const to = winAt(h[0], h[2]), s = hopSec(hopKey(to)); travel((lk, w) => lk.enterHit([h[0] - w.ox, h[1], h[2] - w.oz]), { to, miss, hop }); return s;
}
// 0.60 小人放到地圖上（DzSkyMode.RequestStreetAt）：真實公尺 (x, z)
const requestStreetAt = (x, z) => { const to = winAt(x, z), s = hopSec(hopKey(to)); travel((lk, w) => lk.enterAt(x - w.ox, z - w.oz), { to, miss: '放在模型範圍裡再試一次', over: true, hop: true }); return s; };
// 小地圖上「你在這裡」（DzControlUI.ArPose／DzSkyMode.MapPose）：真實公尺＋朝向（北＝0°、順時針）
//   run＝在走的話，往哪邊走（0＝往前、90＝往右、180＝往後退）；gait＝腳步 [一秒走幾圈（兩步）、步子多大]：等載入的時候慢慢走，畫面動多快就走多快
const GAIT_WAIT = [1, 0.85];
function mapPose() {
    if (st.mode === 'street' && st.place) {
        const w = st.trip, run = (st.going || w) && st.dir ? wrap180(Math.atan2(st.dir[0], st.dir[2]) / D2R - heading()) : null;
        if (w) return { x: w.at[0], y: w.at[1], z: w.at[2], head: heading(), run, gait: [1 + 0.35 * w.vel, 0.85 + 0.2 * Math.min(w.vel, 1)] };
        const p = st.place, e = gpos(p, p.eye); return { x: e[0], y: p.stand[1], z: e[2], head: heading(), run, gait: GAIT_WAIT };       // y＝腳下的地面（眼睛高 1.6，山上被樹擋住的地方會再高一點）
    }
    const c = st.tcam; if (st.mode !== 'table' || !c) return null;
    const d = add(c.uCamF, c.uCamU);                                         // 跟 App 一樣：前方＋上方（往下看的時候也有方向）
    return { x: c.uCamPos[0] * 2500, z: c.uCamPos[2] * 2500, head: Math.atan2(d[0], d[2]) / D2R, run: st.going ? 0 : null, gait: GAIT_WAIT, still: !!ar };      // still＝對著實體模型看：追蹤會有一點抖，方向的小變化不算轉頭
}
// 規劃圖的標籤：四個點的位置（模型座標）投影到畫面（CSS 像素），看不到是 null；.box＝模型的範圍
function zoneScreen() {
    const c = st.tcam, an = table && table.zoneAnchors; if (st.mode !== 'table' || !c || !an) return null;
    const r = canvas.getBoundingClientRect(), m = c.uVP;
    const at = q => {
        const p = table.at(q), x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
        if (w <= 0) return null;
        return [r.left + (x / w * 0.5 + 0.5) * r.width, r.top + (0.5 - y / w * 0.5) * r.height];
    };
    const out = an.map(p => pieceOn(p[0], p[2]) ? at(p) : null), b = [];     // box＝整塊模型在畫面上看得到的範圍：說明框排在它外面
    for (const p of table.zoneHull) { const q = pieceOn(p[0], p[2]) && at(p); if (q) b.push(q); }
    if (table.pieces.some(k => k <= 0.5)) for (let i = 0; i < 4; i++) if (table.pieces[i] > 0.5) for (let j = 0; j < 4; j++) { const q = at([(i & 1) * 0.25 + (j & 1) * 0.25, 0.008, (i < 2 ? 0.1 : -0.15) + (j >> 1) * 0.25]); if (q) b.push(q); }      // 只擺幾片：加上那幾片的四個角
    if (b.length) out.box = [Math.min(...b.map(q => q[0])), Math.min(...b.map(q => q[1])), Math.max(...b.map(q => q[0])), Math.max(...b.map(q => q[1]))];
    return out;
}
// 上方那顆的「看得到的星 a → b 顆」（DzSkyMode.PlanStars）：現在（cur＝使用者自己的設定）vs 我的設計（固定的 Plan.SET）
//   滑桿沒動、同一分鐘就用上次數好的（星星每秒只移動 0.004°）
let psKey = '', psVal = null;
function planStars(cur) {
    if (!st.stars || !SkyGlow.Ready) return null;
    const ms = SimTime().ms, b = cur.bright, d = cur.dens, t = cur.temp, S = Plan.SET, key = [b, d, t, Math.floor(ms / 60000), st.skyZoned].join();
    if (key === psKey) return psVal;
    psKey = key;
    const M = EqToWorld(ms, Site.lat, Site.lon);
    return psVal = [CountVisible(st.stars, M, SqmFromLight(SkyGlow.Zenith(null, b, d, t, 0)), Site), CountVisible(st.stars, M, SqmFromLight(SkyGlow.Zenith(null, S.bright, S.dens, S.temp, 1)), Site)];
}
// 小人放下來（DzControlUI.DropPeg）：地圖上＝那個位置；模型上＝跟點兩下一樣；街景裡＝往那裡走
//   回傳：估計幾秒後會到（小人跳下去，掉的快慢照這個）；0＝沒有要去，他回到原來站的地方
function pegDrop(r) {
    if (st.busy || (st.mode === 'street' && st.walkT < 1)) { toast(st.mode === 'street' ? '正在走過去…' : '街景準備中…'); return 0; }
    if (r.map) { const A = Plan.A; if (r.x < A.x0 || r.x > A.x0 + A.w || r.z < A.z0 || r.z > A.z0 + A.h) { toast('放在模型範圍裡再試一次'); return 0; } return requestStreetAt(r.x, r.z); }
    if (st.mode === 'street') { if (!st.ready || !st.place) return 0; walkTo(r.px, r.py, true); return hopSec('dz.hop'); }
    const h = tableHit(r.px, r.py), onB = h && h[0] > BOX.x0 * 2500 && h[0] < BOX.x1 * 2500 && h[1] > BOX.z0 * 2500 && h[1] < BOX.z1 * 2500;
    const ry = onB && tableRay(r.px, r.py); if (!ry) { toast('對準模型再放下小人'); return 0; }
    return requestStreet(ry.o, ry.d, true);
}
// 打開「原貌」：檔案還在下載就說一聲，載不下來也要說（不要按了沒反應）
//   走到新的地方、回到模型的時候也看一次（換了一份要看的東西）；同時有兩次在等，只有最後一次說話
let realNo = 0;
async function realWait(press = true) {
    const no = ++realNo, inS = st.mode === 'street', at = inS ? st.place : null, old = MODEL !== 'M50' && !(at && at.realK !== undefined), p = inS ? real.prepare(at) : real.prepareModel(table); let slow = false;
    if (old) { ui.realOff(); if (press) toast('舊的那一塊沒有「原貌」，新的四塊才有', 3000); return; }
    const t = setTimeout(() => { if (no === realNo && Real.on) { slow = true; toast('載入真實的樣子…', 20000); } }, 500), ok = await p; clearTimeout(t);
    if (no !== realNo || (st.mode === 'street') !== inS) { if (no === realNo && slow && st.sky) ui.toastOff(); return; }
    if (ok === false && Real.on && (!at || (st.place === at && !st.busy))) { ui.realOff(); toast('真實的樣子載不下來，檢查網路後再按一次', 4000); } else if (slow) ui.toastOff();      // 已經走到別的地方了＝那一張不用了，不算載不下來
}
function setMode(m) {
    fadeTo(m === 'street' ? 1 : 0, m === 'street' && !!st.sky && !!ar && !ar.pose);
    if (m !== 'street') { tripStop(); trail?.clear(); }                         // 拖影不帶到下一個地方
    upAsk = m === 'street' && !st.sky && !Q.has('shot') ? performance.now() : 0; if (upOn) { upOn = 0; ui.look(false); }
    if (m === 'street') { const t = st.mode === 'table' && !st.sky; document.body.dataset.from = st.sky ? 'sky' : t ? 'table' : 'direct'; ui.enterStreet(t, st.sky); }
    ui.skyHide = m === 'street'; lookReset();
    if (ar && m === 'table' && st.mode === 'street') { ar.pose = null; ar.alpha = 0; }      // 從街景回來：先看到現在的相機畫面，不要閃一下進去之前的舊畫面；光點認到再淡入
    st.mode = m; document.body.dataset.mode = m; keepAwake();
    TouchPlay.reset(); orb.va = orb.ve = 0;
    if (m !== 'street') cam.sensor = false;                                      // 街景每次進去都重新開始跟（oriTick）
}

function resize() {
    // 畫面高度（短邊）最多 1080 像素：手機螢幕密度很高，全畫的話粒子畫不動
    const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    const maxShort = +(Q.get('res') ?? 1080);
    const dpr = Math.min(devicePixelRatio || 1, maxShort / Math.min(cssW, cssH));
    const w = Q.has('w') ? +Q.get('w') : Math.max(2, Math.round(cssW * dpr)), h = Q.has('h') ? +Q.get('h') : Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (!target || target.w !== w || target.h !== h) { target?.free(); target = G.makeTarget(gl, w, h); low?.free(); low = G.makeLow(gl, Math.ceil(w / 8), Math.ceil(h / 8)); }
}

// ---------------------------------------------------------------- 街景的網格 → 顯示卡
const INST = 40;   // 每顆粒子 40 位元組：位置 3（float）、軸 3＋3、額外 4（半精度）＋顏色與種類 4（byte）＋飄多遠、容不容易飄（各 16 位元）
function instVAO(buf, firstByte, div = 1) {                     // div＝1：一筆資料畫一片（4 個角）；0：一筆資料一個點
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const A = (loc, n, type, nrm, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, nrm, INST, firstByte + off); gl.vertexAttribDivisor(loc, div); };
    A(0, 3, gl.FLOAT, false, 0); A(2, 3, gl.HALF_FLOAT, false, 12); A(3, 3, gl.HALF_FLOAT, false, 18); A(4, 4, gl.HALF_FLOAT, false, 24); A(1, 4, gl.UNSIGNED_BYTE, true, 32); A(5, 2, gl.UNSIGNED_SHORT, true, 36);
    gl.bindVertexArray(null);
    return vao;
}
async function makePlace(b, w = win) {                                // w＝這個位置在哪個街景視窗
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, b.inst, gl.STATIC_DRAW);
    gl.bindVertexArray(null); const ob = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ob); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.occ.index, gl.STATIC_DRAW);      // 房子底：照從這裡看的遠近和方向排好的
    const pl = { ...b, org: [w.ox, w.oz], buf, vao: instVAO(buf, 0, QUAD ? 1 : 0), occ: { ob, off: b.occ.off }, pano: null, panoM: null };       // skyT＝站在這裡時模型裡的光照亮天空多少（背景執行緒算好附上來）
    delete pl.inst;
    pl.edgeK = 0; pl.hill = !!b.hill;
    if (b.edge) {      // 遠方的天際線（far.js）：天空的著色器用，比它低的地方是山不是天
        const e = new Float32Array(b.edge.length); for (let i = 0; i < e.length; i++) { const s = i & 1 ? b.edge[i] : Math.max(b.edge[i], 0); e[i] = s / Math.sqrt(1 + s * s); if (!(i & 1)) pl.edgeK = Math.max(pl.edgeK, e[i]); }
        const t = pl.edgeT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, e.length / 2, 1, 0, gl.RG, gl.FLOAT, e);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    if (b.sky2) {      // 山路的照片站位：照片裡哪裡是天空
        const t = pl.skyT2 = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 128, 0, gl.RED, gl.UNSIGNED_BYTE, b.sky2);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    if (b.pano) {
        pl.realK = +/p_(\d+)/.exec(b.pano.url)[1];                       // 原貌用同一張照片的清楚版
        try {
            const [a, m] = await Promise.all([G.loadImage(b.pano.url), G.loadImage(b.pano.maskUrl)]);
            pl.pano = G.texFromImage(gl, a, { srgb: true, repeatU: true }); pl.panoM = G.texFromImage(gl, m, { srgb: true, repeatU: true, nearest: true });
        } catch (e) { console.warn('實景照片載入失敗', e); }
    }
    return pl;
}
function freePlace(pl) { if (!pl) return; real.free(pl); gl.deleteBuffer(pl.buf); gl.deleteBuffer(pl.occ.ob); gl.deleteVertexArray(pl.vao); if (pl.pano) gl.deleteTexture(pl.pano); if (pl.panoM) gl.deleteTexture(pl.panoM); if (pl.edgeT) gl.deleteTexture(pl.edgeT); if (pl.skyT2) gl.deleteTexture(pl.skyT2); }
function makeWorld(w) {
    const vao = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, w.pos, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao, bufs: [b], nb: w.nb, sk: w.sk ? [w.pos.length / 3 - w.sk, w.sk] : null };
}

// ---------------------------------------------------------------- 看四周（0.72，DzLook.cs 同一套）：手機轉到哪看到哪，手指也可以滑，兩個一起用
//   手指滑＝把畫面抓著走（1 比 1），放開會慢慢停。手指滑出來的角度加在手機方向上面：左右的一直留著；
//   上下的，手機自己抬起來或放下去超過 6 度就先還回去 → 從桌上拿起手機，手機指哪裡就是看哪裡
const LOOK_STOP = 0.45, LOOK_PLAY = 6, look = { yaw: 0, pitch: 0, mid: null, vx: 0, vy: 0, t: 0, held: false, oct: null, ease: 0, to: null };
const headVec = (F = cam.F, u = cam.Up) => { const x = F[0] * u[1] - u[0] * F[1], z = F[2] * u[1] - u[2] * F[1], l = Math.hypot(x, z); return l > 1e-4 ? [x / l, 0, z / l] : [0, 0, 1]; };   // 面對的水平方向：正下方、正上方也算得出來
const heading = () => { const h = headVec(); return (Math.atan2(h[0], h[2]) / D2R + 360) % 360; };
let grabId = null;                                       // 這根手指是從刻度尺那一排開始的
const swL = makeSwipe(150), swT = makeSwipe(), swO = makeSwipe();      // 滑的震動：看四周、撥光點、轉模型
function lookReset() { Object.assign(look, { yaw: 0, pitch: 0, mid: null, vx: 0, vy: 0, held: false, oct: null, ease: 0, to: null }); }
const elev = F => Math.asin(Math.min(Math.max(F[1], -1), 1)) / D2R, wrap180 = a => a - 360 * Math.round(a / 360);
function turn(da, dp) {
    if (cam.sensor) { look.yaw = (look.yaw + da) % 360; look.pitch += dp; }
    else { cam.az = (cam.az + da + 360) % 360; cam.alt = Math.min(Math.max(cam.alt + dp, -89), 89); }
}
// 手指動了 dx、dy（CSS 像素）：手機斜著拿的時候，左右還是沿著地平線
function lookDrag(dx, dy, dt) {
    const k = cam.fov / canvas.clientHeight, n = Math.hypot(cam.Up[1], cam.R[1]), c = n > 0.25 ? cam.Up[1] / n : 1, s = n > 0.25 ? cam.R[1] / n : 0;
    const da = -(dx * c + dy * s) * k, dp = (dy * c - dx * s) * k; turn(da, dp);
    const q = Math.min(1, dt / 0.06); look.vx += (da / Math.max(dt, 0.004) - look.vx) * q; look.vy += (dp / Math.max(dt, 0.004) - look.vy) * q;
}
function lookTick(dt) {
    if (look.to && look.held) look.to = null;
    if (look.to) { const g = look.to, k = s01(clamp01(g.t / g.T)); g.t += dt; const d = s01(clamp01(g.t / g.T)) - k; turn(g.a * d, g.p * d); if (g.t >= g.T) look.to = null; }
    if (look.ease) { const d = Math.abs(look.ease) < 0.05 ? look.ease : look.ease * (1 - Math.exp(-dt / 0.2)); look.ease -= d; look.yaw -= d; }      // 方向感測器晚一點才來：從現在看的方向慢慢轉過去
    const go = !look.held && (look.vx || look.vy);
    if (go) {
        turn(look.vx * dt, look.vy * dt); const e = Math.exp(-dt / LOOK_STOP); look.vx *= e; look.vy *= e;
        if (Math.hypot(look.vx, look.vy) < 1.5) look.vx = look.vy = 0;
    }
    const o = Math.floor(heading() / 15); if (look.oct !== null && o !== look.oct && go) swL.hit(); look.oct = o;      // 甩了一下還在轉：每過 15 度一下，越慢越疏
}
// ---------------------------------------------------------------- 每幀
let lastT = 0, camU = null;
function camBasis() {
    if (!cam.sensor) {
        const a = cam.az * D2R, p = cam.alt * D2R;
        cam.F = [Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)];
        cam.R = norm(cross([0, 1, 0], cam.F)); cam.Up = cross(cam.F, cam.R);
    } else {
        const F = cam.sF, u = cam.sU, e = elev(F);
        if (look.mid === null) look.mid = e;
        const m = Math.min(Math.max(look.mid, e - LOOK_PLAY), e + LOOK_PLAY), d = m - look.mid; look.mid = m;
        if (look.pitch * d > 0) look.pitch -= Math.sign(d) * Math.min(Math.abs(d), Math.abs(look.pitch));
        look.pitch = Math.min(Math.max(look.pitch, Math.min(-89 - e, 0)), Math.max(89 - e, 0));
        const y = look.yaw * D2R, cy = Math.cos(y), sy = Math.sin(y), Y = v => [v[0] * cy + v[2] * sy, v[1], v[2] * cy - v[0] * sy];
        cam.F = Y(F); cam.Up = Y(u); const h = headVec(), r = [h[2], 0, -h[0]], p = look.pitch * D2R, cp = Math.cos(p), sp = Math.sin(p);      // 再繞著水平的左右軸抬高
        const X = v => { const a = v[0] * h[0] + v[2] * h[2], b = v[0] * r[0] + v[2] * r[2], a2 = a * cp - v[1] * sp; return [h[0] * a2 + r[0] * b, a * sp + v[1] * cp, h[2] * a2 + r[2] * b]; };
        cam.F = norm(X(cam.F)); cam.Up = X(cam.Up); cam.R = norm(cross(cam.Up, cam.F)); cam.Up = cross(cam.F, cam.R);
    }
    const portrait = canvas.height > canvas.width;
    const fov0 = Q.has('fov') ? +Q.get('fov') : PHONE ? (portrait ? 68.4 : 2 * Math.atan(Math.tan(34.2 * D2R) * canvas.height / canvas.width) / D2R) : portrait ? 72 : 55;
    cam.fov = 2 * Math.atan(Math.tan(fov0 * D2R / 2) / cam.zoom) / D2R;
    const vp = G.viewProj(cam.R, cam.Up, cam.F, cam.fov, canvas.width / canvas.height, 0.1, 3000);
    camU = { uVP: vp.m, uP11: vp.p11, uTan: vp.tan, uCamPos: [0, 0, 0], uCamR: cam.R, uCamU: cam.Up, uCamF: cam.F, uScreen: [canvas.width, canvas.height] };
    // 畫面四個邊的平面（通過鏡頭、朝內），粒子用它判斷看不看得到
    const [tx, ty] = vp.tan, w = canvas.width, h = canvas.height, pl = new Float32Array(16);
    [[cam.R, -1, tx], [cam.R, 1, tx], [cam.Up, -1, ty], [cam.Up, 1, ty]].forEach(([a, s, t], i) => { const n = norm(add(mul(cam.F, t), mul(a, s))); pl.set([...n, Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])], i * 4); });
    camU.uPl = pl; camU.uGuard = [w / (w + 2 * GUARD), h / (h + 2 * GUARD)];
}
// 畫幾份（一份約 26 萬顆，滿的是 13 份）：跑得動就一直是滿的。每秒不到 12 張才少畫，有餘力（超過 13.2 張）就補回來，最少也有 8 份（0.74：原本 4 份，手機熱的時候會剩三成、看起來破破的）；一點一點增減，看不出跳動
//   0.72：粒子優先，畫得比較快省下來的時間拿去畫更多粒子（原本不到 15 張就少畫）。份數停穩了才量快慢，照差多少補多少：邊變邊量會減過頭。每次量的時候，最慢的那一張不算（偶爾卡一下不減粒子）；只慢一點點的，連兩次都慢才減
//   busy＝剛走進來、走路、調顏色的波紋（那幾秒要算的比較多）：不補，慢到每秒不到 9 張才少畫，結束後馬上回到之前的份數
//   demo＝0.73 DEMO：一直在波動，等不到結束 → 照忙的時候的標準（9 張），有餘力（超過 10.5 張）就補
//   這支手機跑得動幾份會記下來，下次一走進街景就從那裡開始
//   0.86 two＝走路時兩個地方疊在一起，要算的是站著的兩倍多：一開始就用這支手機跑得動的份數，過了馬上補回來（看得到的光點還是比站著多）。第一次照站著的快慢估；之後每走一次，照量到的調整（目標每秒 10 張），記起來
const COPY_MIN = 8, COPY_GO = 6, COPY_KEY = 'dz.copies3', COPY_KEYW = 'dz.copiesW', copyStore = !Q.has('nosave') && !Q.has('shot');
function walkCopies(d, two) {
    const c = st.cw || (st.cw = { n: 0, t: 0, m: 0, v: -1 }), lim = v => Math.max(COPY_GO, Math.min(K.COPIES, v));
    if (!two) {
        if (c.n > 5 && c.t > c.m) { c.v = lim(st.copyAim * Math.min(Math.max((c.n - 2) / (c.t - c.m) / 10, 0.75), 1.3)); if (copyStore) try { localStorage.setItem(COPY_KEYW, c.v.toFixed(1)); } catch (e) { } }
        if (c.n) { c.n = 0; st.copyAim = Math.max(st.copyAim, st.copyKeep); } return false;
    }
    if (c.v < 0) { let v = 0; try { v = copyStore ? +localStorage.getItem(COPY_KEYW) : 0; } catch (e) { } c.v = lim(v > 0 ? v : st.copyNow / (26 * Math.max(st.copyDt, 1e-3))); }
    if (!c.n++) c.t = c.m = 0; else { c.t += d; c.m = Math.max(c.m, d); } st.copyAim = Math.min(st.copyKeep, c.v); return true;
}
function adaptCopies(dt, busy, demo = false, low = COPY_MIN, two = false) {
    if (st.fixedCopies > 0) { st.copyNow = st.fixedCopies; return; }
    if (st.copyNow < 0) { let v = 0; try { v = copyStore ? +localStorage.getItem(COPY_KEY) : 0; } catch (e) { } st.copyNow = st.copyAim = v >= COPY_MIN && v < K.COPIES ? v : K.COPIES; }
    if (st.copyAim < low) st.copyAim = low;
    const d = Math.min(dt, 0.25); st.copyDt += (d - st.copyDt) * 0.1;
    if (busy) st.copyKeep = Math.max(st.copyKeep, st.copyAim);
    else if (st.copyKeep) { st.copyAim = st.copyKeep; st.copyKeep = st.copySlow = st.copyCnt = 0; st.copyTick = -0.6; }
    if (walkCopies(d, busy && two)) { st.copyNow += Math.max(-15 * dt, Math.min(15 * dt, st.copyAim - st.copyNow)); st.copyTick = -0.3; st.copyCnt = st.copyMax = 0; return; }
    if (Math.abs(st.copyAim - st.copyNow) > 0.02) { st.copyTick = Math.min(st.copyTick, 0); st.copyCnt = st.copyMax = 0; }
    else if (st.copyTick < 0) st.copyTick = Math.min(0, st.copyTick + d);
    else {
        st.copyTick += d; st.copyCnt++; st.copyMax = Math.max(st.copyMax, d);
        if (st.copyTick >= 0.6 && st.copyCnt >= 5) {
            const fps = (st.copyCnt - 1) / (st.copyTick - st.copyMax), lim = busy ? 9 : 12, n = st.copyNow, a = st.copyAim; st.copyTick = st.copyCnt = st.copyMax = 0;
            st.copySlow = fps < lim ? st.copySlow + 1 : 0;
            if (fps < lim && (st.copySlow > 1 || fps < lim * 0.85)) st.copyAim = Math.max(low, Math.min(a, n * Math.min(Math.max(fps / lim, 0.8), 0.95)));
            else if (busy ? demo && fps > 10.5 : fps > 13.2) st.copyAim = Math.min(K.COPIES, n * Math.min(fps / (busy ? 10 : 12.6), 1.35));
            if (copyStore && !busy && st.copyAim !== a) try { localStorage.setItem(COPY_KEY, st.copyAim.toFixed(1)); } catch (e) { }
        }
    }
    st.copyNow += Math.max(-4 * dt, Math.min(6 * dt, st.copyAim - st.copyNow));
}
function fsDraw(pr, extra) { G.use(gl, pr, U, T, { ...camU, ...extra }); gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3); }

// 鏡頭左右看得到哪些方向：中間 a0，往左 lo、往右 hi（弧度）；all＝正上方或正下方在畫面裡，每個方向都看得到
function viewAz() {
    const F = cam.F, tx = camU.uTan[0] * 1.03, ty = camU.uTan[1] * 1.03, P = camU.uPl, a0 = Math.atan2(F[0], F[2]); let all = false, lo = 0, hi = 0;
    for (const s of [1, -1]) all ||= s * P[1] > -0.03 && s * P[5] > -0.03 && s * P[9] > -0.03 && s * P[13] > -0.03;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const x = F[0] + cam.R[0] * sx * tx + cam.Up[0] * sy * ty, z = F[2] + cam.R[2] * sx * tx + cam.Up[2] * sy * ty; let d = Math.atan2(x, z) - a0; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
        if (d < lo) lo = d; if (d > hi) hi = d;
    }
    return { a0, lo, hi, all, tx, ty };
}
// 房子和地面只用來擋住後面的粒子，自己不顯示：只寫深度
//   0.74 站著不動時畫實心、只送看得到的方向。原本這時候也留一成的小洞，拿掉之後每張圖只有千分之 1 到 4 的像素不一樣，手機上卻省掉這一步三分之二的時間
//   進場和走路時照舊：洞越來越多、慢慢變透
function drawBase(pl, walk, mix) {
    const ox = pl.org[0] - win.ox, oz = pl.org[1] - win.oz, gone = ox !== 0 || oz !== 0;      // gone＝剛走到別的視窗：出發地的房子改用新視窗的（出發的地方也在裡面）
    const ex = { ...camU, uObj: [-pl.eye[0] - ox - walk[0], -pl.eye[1] - walk[1], -pl.eye[2] - oz - walk[2]] }, still = mix <= 0 && !walk[0] && !walk[1] && !walk[2], solid = still || mix <= 0 && U._DzFxV[3] <= 0;      // solid＝不用開洞（走路時路旁沒有房子、或新的還沒算好）
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.colorMask(false, false, false, false); gl.disable(gl.BLEND);
    G.use(gl, solid ? P.solid : P.p8, U, T, ex); gl.bindVertexArray(st.world.vao); baseTris(gone ? st.place : pl, still);
    gl.bindVertexArray(null); gl.colorMask(true, true, true, true); gl.enable(gl.BLEND);
}
// 只送看得到的方向；still＝鏡頭就在這個位置（走路途中全部送）
function baseTris(pl, still) {
    const O = pl.occ.off, tri = (a, b) => { if (b > a) gl.drawElements(gl.TRIANGLES, b - a, gl.UNSIGNED_INT, a * 4); }; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pl.occ.ob);
    const v = still ? viewAz() : null, W = Math.PI / 16, s0 = v ? Math.floor((v.a0 + v.lo) / W - 2.98) : 0, m = v ? Math.floor((v.a0 + v.hi) / W) - s0 + 1 : 32, s = ((s0 % 32) + 32) % 32;
    if (!v || v.all || m >= 32) tri(0, O[33]); else { tri(0, O[1]); tri(O[1 + s], O[1 + Math.min(32, s + m)]); if (s + m > 32) tri(O[1], O[1 + s + m - 32]); }
}
// 這一張要送哪幾段粒子（street.js 的 Arrange 排好的）：每一組算「最多會飄出多大的角度」，跟鏡頭左右看得到的方向有重疊的區才送
//   回傳 [從第幾顆, 幾顆, 從第幾顆, 幾顆, …]。這裡只是粗篩，寧可多送；真的看不看得到由著色器逐顆判斷
const rangeL = [], RANGE_ALL = Q.has('all') || [...Q.keys()].some(k => k.startsWith('k.'));      // ?all＝全部都送（對照用）
function cloudRanges(pl, obj) {
    const S = pl.seg, L = rangeL; L.length = 0;
    if (!S || RANGE_ALL || U._DzWalkFade < 0.999 || Math.hypot(U._DzFxV[0], U._DzFxV[1], U._DzFxV[2]) > 1e-4) { L.push(0, pl.nPt); return L; }      // 走路途中：全部送
    const mix = U._DzFx[0], rip = U._DzCwK[0] > 0.5, walk = Math.hypot(obj[0], obj[1], obj[2]), fly = 0.97 + 1.87 * K.TURB, e = clamp01(mix / 0.45), Dt = mix > 0 ? 11 * e * e * (3 - 2 * e) : 0;
    const F = cam.F, W = Math.PI / 16, { a0, lo, hi, all, tx, ty } = viewAz();
    // 調顏色的波紋從腳邊往外傳：這一組（離眼睛 d0～d1）現在有沒有碰到波（算法同著色器的 CwSet）
    const cw = U._DzCw, cw2 = U._DzCw2, at = d => Math.min(22.99, Math.max(0, U._DzCwK[3] * (1 - Math.exp(-Math.max(d, 0) / 45)) * U._DzCwK[1]));
    const hit = (d0, d1) => { for (let k = Math.floor(at(d0 * 0.94 - walk - 0.3)), e1 = Math.floor(at(d1 * 1.03 + walk + 0.3)) + 1; k <= e1; k++) if (cw[k * 4 + 3] > 5e-4 || Math.abs(cw2[k * 4]) > 5e-4 || cw2[k * 4 + 1] > 5e-4) return true; return false; };
    const el = Math.asin(Math.max(-1, Math.min(1, F[1]))), eh = Math.atan(Math.hypot(tx, ty)), put = (a, b) => { if (b <= a) return; const n = L.length; if (n && L[n - 2] + L[n - 1] === a) L[n - 1] += b - a; else L.push(a, b - a); };
    for (let g = 0; g < S.n; g++) {
        const q = g * 10, p = S.par, o = g * 32, i0 = S.off[o], i1 = S.off[o + 32]; if (i1 <= i0) continue;
        const wv = rip && hit(p[q + 8], p[q + 9]), fl = p[q] > 0 || wv; let r = p[q + 1] + walk * p[q + 5]; if (fl) r += p[q + 2] * fly; if (Dt) r += p[q + 3] * Dt * fly; if (wv) r += p[q + 4];
        if (r >= 0.985) { put(i0, i1); continue; }
        const dl = Math.asin(r) + 0.006;
        if (!fl && !Dt && (p[q + 7] + dl < el - eh || p[q + 6] - dl > el + eh)) continue;               // 整組都在畫面上面或下面
        const s0 = Math.floor((a0 + lo - dl) / W), m = Math.floor((a0 + hi + dl) / W) - s0 + 1;
        if (all || m >= 32) { put(i0, i1); continue; }
        const s = ((s0 % 32) + 32) % 32; put(S.off[o + s], S.off[o + Math.min(32, s + m)]); if (s + m > 32) put(i0, S.off[o + s + m - 32]);
    }
    return L;
}
// 畫一份粒子（DzSkyMode.DrawCloud）：立體粒子畫 n 份（0.72 起路燈的光暈也在裡面）
function drawCloud(pl, obj) {
    const ex = { ...camU, uObj: obj };
    if (pl.pano && pl.panoM) { ex._DzPano = pl.pano; ex._DzPanoM = pl.panoM; ex._DzPanoK = [pl.panoInfo.yaw * D2R, pl.panoInfo.gain, 1, 0]; } else ex._DzPanoK = [0, 0, 0, 0];
    const sc = canvas.height / 1080;
    const n = Math.max(1, st.copyNow > 0 ? Math.min(st.copyNow, K.COPIES) : K.COPIES);
    U._DzP3 = [K.P3_R, K.P3_RHO, K.P3_MINPX, pl.spacing]; U._DzP3b = [n, K.P3_GROW, K.P3_LOOSE, K.P3_MAXPX * sc];
    U._DzP3c = [K.P3_SHADE, K.P3_AMB, K.P3_DIF, K.P3_WAVE]; U._DzP3d = [K.P3_FAR, K.P3_NEAR, pl.hill ? 1 : 0, K.HILL_AMB];
    U._DzLook = [K.GRADE, K.SPEC, K.SPEC_N, K.TURB]; U._DzLook2 = [K.EDGE_GLOW, K.EDGE_HOLD, 0, 0];
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    G.use(gl, P.p9, U, T, { ...ex, _DzCopy: 0, _DzCopyA: 1 });
    gl.bindVertexArray(pl.vao);
    if (QUAD) for (let k = 0; k < n; k++) {
        if (k) { G.set1(gl, P.p9, '_DzCopy', k); G.set1(gl, P.p9, '_DzCopyA', clamp01(n - k)); }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pl.nPt);
    }
    else {      // 一段一段送；一次畫完所有份數（著色器用 gl_InstanceID 知道是第幾份）
        gl.viewport(-GUARD, -GUARD, target.w + 2 * GUARD, target.h + 2 * GUARD);
        const L = cloudRanges(pl, obj), nc = Math.ceil(n - 1e-4);
        for (let i = 0; i < L.length; i += 2) gl.drawArraysInstanced(gl.POINTS, L[i], L[i + 1], nc);
        gl.viewport(0, 0, target.w, target.h);
    }
}
// DzSkyMode.AppendStreet／AppendSplats。相機在原點：實心網格（真實座標）平移 −eye−walk；粒子（相對眼睛）平移 −walk
function appendStreet(pl, walk, splat, mix, fxT, fxv, withWorld) {
    U._DzFx = [mix, fxT, K.REST, K.PT_SIZE]; U._DzFxV = fxv;
    U._DzPlanOrg = [-pl.eye[0] - walk[0] - pl.org[0] + Plan.A.x0, -pl.eye[1] - walk[1], -pl.eye[2] - walk[2] - pl.org[1] + Plan.A.z0, 0];   // 0.54 我的設計：世界座標 − 真實座標（從模型西南角算起）
    U._DzPt = [1, K.DENS, K.PT_PX, K.DENS_DARK]; U._DzBody = [K.VEIL_C, K.VEIL_A, K.PT_GAIN, K.HARD];
    if (withWorld) {
        if (st.world && mix < 0.7) drawBase(pl, walk, mix);
    }
    U._DzWalkFade = splat;
    drawCloud(pl, [-walk[0], -walk[1], -walk[2]]);
}
function loop(now) { requestAnimationFrame(loop); if (gen.ok) { frameAt(now); G.pump(gl); } }
window.__frame = () => { if (gen.ok) frameAt(performance.now()); };   // 分頁沒顯示時瀏覽器不會自己畫，測試時手動畫一張
function frameAt(now) {
    const tNow = st.fixedTime >= 0 ? st.fixedTime : now / 1000;
    const dt = Math.min(Math.max(tNow - lastT, 0), 0.25) || 1 / 60; lastT = tNow;
    resize();
    Plan.tick(dt, prm.bright, gl, U, T);                     // 0.54 我的設計／0.55 規劃圖：慢慢切過去
    raise(dt); fd.k = fd.to > fd.k ? Math.min(1, fd.k + Math.min(dt, 0.1) / FADE) : Math.max(fd.to, fd.k - Math.min(dt, 0.1) / FADE);
    if (st.mode === 'table') { frameTable(tNow, dt); return; }
    if (st.mode === 'start') return;
    demoTick(); oriTick(dt); lookUp(now); lookTick(dt); camBasis();
    ui.canGo = st.ready && !st.sky && !st.busy && st.walkT >= 1;
    const wk = tripTick(dt), pl = st.place; U._DzSkyFade = 1;
    if (pl && Real.on && st.ready && !st.sky) { real.prepare(pl); if (real.ready(pl)) real.preload(); }
    if (!st.sky) Real.tick(dt, real.ready(pl)); st.dayIn = Math.min((st.dayIn ?? 1) + dt / 0.9, 1);
    const rk = st.sky ? 0 : Real.k * (st.leave > 0 ? 1 - s01(st.leave) : s01(st.dayIn)), day = pl ? dayA(rk) : 0, dots = dotA(rk); U._DzDay = s01(rk / 0.5);      // day＝白天那一層蓋上去幾成、dots＝光點留幾成；抬頭看星空沒有「原貌」
    Paint.tick(dt, st.fixedTime >= 0); updateLight(pl, cam.F[1], dt, tNow, 1);
    if (st.fixedTime < 0) ColorWave.Push(tNow, prm.temp, prm.hue, prm.sat);
    if (SkyGlow.texDirty) { SkyGlow.texDirty = false; gl.bindTexture(gl.TEXTURE_2D, T._DzSkyLocal); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SkyGlow.AZ, SkyGlow.EL, gl.RGBA, gl.FLOAT, SkyGlow.tex); }

    { const e = wk?.A && wk.kOld > wk.kNew ? wk.A : pl; T._DzSkyEdge = e?.edgeT || T.__black; U._DzSkyEdgeK = e?.edgeT ? e.edgeK + 0.012 : -9;
      const ph = e?.skyT2; T._DzSkyPhM = ph || T.__black; U._DzSkyPh = ph ? [e.panoInfo.yaw * D2R, 0, 0, 1] : [0, 0, 0, 0]; }
    // ---- 光點：站著看畫一個地方，走路時兩個地方一起畫（鏡頭從出發地飛到目的地，兩地的粒子在路上一顆一顆換手）
    let dotsNow = null;
    if (pl) {
        if (fd.k > 0.3) st.fxIn += dt;                                          // 上一個畫面淡掉一些了才開始聚，不然看不到開頭
        if (st.leave > 0) st.leave = Math.min(st.leave + dt / 0.5, 1);         // DEMO 換地方：先散開（0.5 秒），到了新的地方再聚起來
        const dm = ui.demo, enterMix = Math.max(EnterMix(st.fxIn), dm && !st.sky ? dm.fly : 0, st.leave > 0 ? s01(st.leave) : 0), fxT = tNow % 600;
        const go = !!wk || enterMix > 0.02;              // 走路、散開的時候每一顆都在飛，最花時間：這幾秒最少 6 份，其他時候最少 8 份
        if (dots > 0.5 || st.copyNow < 0) adaptCopies(dt, !!dm || go || U._DzCwK[0] > 0.5 || day > 0, !!dm, go ? COPY_GO : COPY_MIN, !!(wk && wk.A && wk.B && wk.kOld > 0.002 && wk.kNew > 0.002));      // 原貌蓋著、光點看不到的時候不量：白天那一層的快慢不能拿來減光點
        if (dots > 0.003) dotsNow = () => {
            if (!wk) { appendStreet(pl, [0, 0, 0], 1, enterMix, fxT, [0, 0, 0, 0], true); return; }
            [[wk.A, wk.a, wk.kOld], [wk.B, wk.b, wk.kNew]].filter(e => e[0] && e[2] > 0.002).sort((a, b) => b[2] - a[2]).forEach((e, i) => appendStreet(...e, enterMix, fxT, wk.v3, i === 0));      // 房子底照比較看得到的那一邊畫
        };
        if (trail && dotsNow) { trail.begin(target, camU); dotsNow(); trail.end(dt, stir.tick(dt, camU.uCamF, wk ? wk.go : -1, enterMix)); }      // 0.86 平常是圓點、偶爾抖幾秒；移動的時候抖（帶拖影）
    }
    if (trail && !dotsNow) trail.clear();

    // 天空：平滑的漸層先畫在 1/8 的小圖上，再放大鋪到原尺寸加星星（不能畫半精度小圖的裝置照原尺寸算）
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    if (low) { gl.bindFramebuffer(gl.FRAMEBUFFER, low.fb); gl.viewport(0, 0, low.w, low.h); fsDraw(P.skyLow); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, target.w, target.h);
    gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);      // 一次清完：手機的顯示卡不用先把上一張讀回來
    gl.depthMask(false); if (low) fsDraw(P.skyFast, { uSkyLow: low.col }); else fsDraw(P.sky);

    if (pl) {
        if (day > 0) {
            real.dusk(U._DzDay, camU);
            if (wk?.A) real.drawStreet(wk.A, wk.a, day, wk.B || wk.w.hole, wk.b, wk.B ? day * wk.kNew : 0, camU); else real.drawStreet(pl, wk ? wk.b : [0, 0, 0], day, null, null, 0, camU);
            real.scrim(day, camU, ui.mapTop);
        }
        if (dotsNow) { if (trail) trail.draw(dots); else { U._DzSkyFade = dots; dotsNow(); } }
        if (wk && (wk.w.back ? wk.w.p <= 0 : wk.w.p >= 1 && wk.w.pr >= 0)) { tripStop(); if (!wk.w.back) { ui.toastOff(); if (Real.on) realWait(false); } }
    }
    U._DzSkyFade = 1 - day; present(true); U._DzSkyFade = 1; fadeOver();

    if (tNow > st.nextCount || tNow < st.nextCount - 1) { st.nextCount = tNow + 0.5; countStars(); refreshUI(); }
    ui.tick(heading(), dt);
    window.__dz = { frames: (window.__dz?.frames || 0) + 1, real: Real.k, day, dots, copyNow: st.copyNow, dt, ready: st.ready, sqm: frame.sqm, adaptL: frame.adaptL, n: pl?.n, sky: !!st.sky, fade: fd.k };
}

// 看得到幾顆星：天空亮度變了、或過了一分鐘才重數
let csKey = '';
function countStars() {
    if (!st.stars) return;
    const key = [frame.eyeSqm.toFixed(4), frame.site.dome.toFixed(4), Math.floor(frame.sim.ms / 60000)].join();
    if (key !== csKey) { csKey = key; st.visible = CountVisible(st.stars, frame.M, frame.eyeSqm, frame.site); }
}
function present(lens, to = null) {                                       // lens＝街景、天空：鏡頭的薄霧、暗角、顆粒也在這一步做；to＝不是送上螢幕，是拍下來（fadeTo）
    if (!to) { gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); fd.last = { lens, sky: U._DzSkyFade, tan: lens ? camU.uTan : ar ? ar.tan(canvas.width, canvas.height) : null }; }      // 深度用完了，不用存回記憶體
    const g = Math.floor(U._DzLensK ? U._DzLensK[3] * 24 : 0), h = k => (Math.imul(g + 1, k) >>> 13) & 255;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    G.use(gl, lens ? P.lens : P.present, U, T, { uTex: target.col, uGrain: [h(1640531527), h(1974919909)] }); gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
// ---------------------------------------------------------------- 模型 ↔ 街景：0.6 秒淡入淡出（DzSkyMode 的 fade）
//   k＝街景（抬頭看星空也是）看得到幾成。換過去的那一刻把舊的畫面拍下來，蓋在新的上面慢慢變透明；手機在轉，那一張也跟著移，看起來還是釘在原來的方向
//   抬頭看星空是一邊舉手機一邊換的，拍下來的馬上就過期 → 用相機現在看到的（live）
function fadeTo(to, live = false) {
    if (to === fd.to) return; fd.to = to; fadeFree(); if (!fd.last || st.mode === 'start' || to && st.mode === 'street' || Q.has('shot') || st.fixedTime >= 0) { fd.k = to; return; }
    const w = fd.w = canvas.width, h = fd.h = canvas.height, t = fd.tex = gl.createTexture(); fd.live = live; fd.F = up.F; fd.U = up.U; fd.tan = fd.last.tan;
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, live ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    fd.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fd.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (!live) { const s = U._DzSkyFade; U._DzSkyFade = fd.last.sky; present(fd.last.lens, fd.fb); U._DzSkyFade = s; }
}
function fadeFree() { if (fd.fb) { gl.deleteFramebuffer(fd.fb); gl.deleteTexture(fd.tex); } fd.fb = fd.tex = null; }
function fadeOver() {
    if (!fd.fb) return; const a = fd.to ? 1 - fd.k : fd.k, w = canvas.width, h = canvas.height; if (a <= 0 || fd.w !== w || fd.h !== h) { fadeFree(); fd.k = fd.to; return; }      // 換好了，或途中轉了手機
    if (fd.live && ar?.grab()) { gl.bindFramebuffer(gl.FRAMEBUFFER, fd.fb); gl.viewport(0, 0, w, h); ar.drawVideo(w, h); }
    let m = [1, 0, 0, 0, 1, 0, 0, 0, 1]; const t = fd.tan;
    if (!fd.live && t && fd.F && up.F) { const R0 = cross(fd.U, fd.F), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; m = [[cross(up.U, up.F), t[0]], [up.U, t[1]], [up.F, 1]].flatMap(([v, s]) => [dot(v, R0) * s / t[0], dot(v, fd.U) * s / t[1], dot(v, fd.F) * s]); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    G.use(gl, P.over, {}, T, { uTex: fd.tex, uM: m, uA: a, uL: fd.live ? 1 : 0 }); gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
}
// ---------------------------------------------------------------- 桌上模型的光點
const FOV = 40;
function camAt(d, elDeg, azDeg, up) {                                   // up＝畫面整個往上移多少（−1…1 的座標）
    const w = canvas.width, h = canvas.height, el = elDeg * D2R, az = azDeg * D2R;
    const pos = [BOARD[0] - d * Math.cos(el) * Math.sin(az), BOARD[1] + d * Math.sin(el), BOARD[2] - d * Math.cos(el) * Math.cos(az)];
    const F = norm(sub(BOARD, pos)), R = norm(cross(Math.abs(F[1]) > 0.999 ? [Math.sin(az), 0, Math.cos(az)] : [0, 1, 0], F)), Up = cross(F, R);
    const v = G.viewProjAt(pos, R, Up, F, FOV, w / h, 0.01, 20), m = v.m;
    for (let i = 1; i < 16; i += 4) m[i] += up * m[i + 2];
    return { uVP: m, uCamPos: pos, uCamR: R, uCamU: Up, uCamF: F, uP11: v.p11, uScreen: [w, h], tan: v.tan, up };
}
// 模型擺在哪：上面那排按鈕和下面那一排的正中間，上下一樣寬（不是整個畫面的正中間，那樣橫拿時下緣會被按鈕列蓋掉 23%）
//   只在畫面大小變了才重算（用一開始的 45°、放大 1 倍算），所以轉和放大時中心點不會動
const EDGE = [[BOX.x0, 0.008, BOX.z1], [BOX.x1, 0.008, BOX.z1], [BOX.x0, 0.004, BOX.z0], [BOX.x1, 0.004, BOX.z0]];   // 板子的後緣、前緣（公尺）
let seat = null;
function seatNow() {
    const w = canvas.width, h = canvas.height;
    if (seat && seat.w === w && seat.h === h) return seat;
    const u = uiUnit() / Math.max(canvas.clientHeight, 1), top = 158 * u, low = 1 - 306 * u, room = Math.max(low - top - 84 * u, 0.4);   // 佔畫面高的幾成：上面一排的下緣、下面一排的上緣、中間各留 42u
    let d = Math.max(0.36, 0.17 / (Math.tan(FOV * D2R / 2) * (w / h))) * (BOX.x1 - BOX.x0) / 0.24, a = 0, b = 1;   // 直拿時畫面窄：退後到整塊板子的寬度看得到
    for (let i = 0; i < 6; i++) {
        const m = camAt(d, 45, 0, 0).uVP, y = EDGE.map(p => 0.5 - 0.5 * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / (m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]));
        a = Math.min(...y); b = Math.max(...y); if (b - a <= room * 1.002) break;
        d *= (b - a) / room;                                             // 橫拿時畫面矮：再退後到高度放得下
    }
    return seat = { w, h, d, up: (a + b) - (top + low) };
}
function orbitCam() { const s = seatNow(); return camAt(s.d / orb.zoom, orb.el, orb.az, s.up); }
// 螢幕上的一點（CSS 像素）→ 光點座標裡的視線
function tableRay(px, py) {
    const r = canvas.getBoundingClientRect(), nx = (px - r.left) / r.width, ny = (py - r.top) / r.height;
    if (ar) return ar.ray(nx, ny, canvas.width, canvas.height);
    const c = st.tcam; if (!c) return null;
    return { o: c.uCamPos, d: norm(add(add(c.uCamF, mul(c.uCamR, (nx * 2 - 1) * c.tan[0])), mul(c.uCamU, (1 - ny * 2 - (c.up || 0)) * c.tan[1]))) };
}
// 視線打到板子上表面（y＝0.008）的哪裡 → 模型座標、真實公尺（x 東、z 北）；沒打到回傳 null（DzTouchPlay.Hit）。沒拼在一起的幾片：打到哪一片就用那一片自己的位置，都沒打到就用主要那組
function tableHit(px, py) {
    const ry = tableRay(px, py); if (!ry) return null; let best = null;
    for (const w of table.rays(ry.o, ry.d)) {
        if (Math.abs(w.d[1]) < 1e-6) continue; const t = (0.008 - w.o[1]) / w.d[1]; if (t <= 0) continue;
        const x = w.o[0] + w.d[0] * t, z = w.o[2] + w.d[2] * t, on = x >= 0 && x <= 0.5 && z >= -0.15 && z <= 0.35 && w.k[(z > 0.1 ? 0 : 2) + (x < 0.25 ? 0 : 1)] > 0.5;
        if (!best || on && (!best.on || t < best.t)) best = { on, t, p: [x * 2500, z * 2500] };
    }
    return best && best.p;
}
// 對著實體模型看：桌上有沒有這一片（模型座標，公尺；x 東、z 北）。沒開相機時四片都算有
const pieceOn = (x, z) => table.pieces[(z > 0.1 ? 0 : 2) + (x < 0.25 ? 0 : 1)] > 0.5;
// 視線打到新四塊的哪裡（真實公尺）：山有 4 公分高，不能只當成一片平板
function modelHit(o, d) {
    const m = table && table.occData; if (!m) return null; let r = null, near = 1e9;
    for (const w of table.rays(o, d)) { const h = meshHit(m, w); if (h && h.t < near) { near = h.t; r = h.p; } } return r;      // 沒拼在一起的幾片：各用自己的位置
}
function meshHit(m, { o, d, k: own }) {
    const P = m.pos, I = m.idx, part = own.some(k => k <= 0.5), pieceOn = (x, z) => own[(z > 0.1 ? 0 : 2) + (x < 0.25 ? 0 : 1)] > 0.5; let best = 1e9;
    for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        if (part && !pieceOn((P[a] + P[b] + P[c]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)) continue;
        const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx, det = ux * px + uy * py + uz * pz; if (Math.abs(det) < 1e-16) continue;
        const sx = o[0] - P[a], sy = o[1] - P[a + 1], sz = o[2] - P[a + 2], u = (sx * px + sy * py + sz * pz) / det; if (u < 0 || u > 1) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
        const k = (vx * qx + vy * qy + vz * qz) / det; if (k > 1e-6 && k < best) best = k;
    }
    return best < 1e9 ? { t: best, p: [(o[0] + d[0] * best) * 2500, (o[1] + d[1] * best - 0.008) * 2500, (o[2] + d[2] * best) * 2500] } : null;   // y＝比平地（8 mm）高多少
}
function frameTable(tNow, dt) {
    const dm = ui.demo, A = Plan.A, g = dm && dm.touch, at = (x, z) => [A.x0 + A.w * x, A.z0 + A.h * z];
    for (const p of [st.old, st.place]) if (p) real.drop(p);                     // 離開街景：實景照片還給顯示卡（還在載的，載好了也馬上還）
    TouchPlay.ghost(g ? { p: at(g.x, g.z), k: dm.k, rip: g.rip, r: at(g.rx, g.rz), c: at(g.tx, g.tz), a: 2.2 * g.twist * g.tw * dm.k, rad: 0.3 * Math.min(A.w, A.h) } : null);        // 0.73 DEMO：自己動的手指
    tablePrm.show = dm ? smooth(0, 1, dm.k) : 0; tablePrm.calm = smooth(0, 1, Plan.M) * (1 - tablePrm.show); tablePrm.cam = ar ? 1 : 0;      // DEMO 用自己的燈光；我的設計：飄出去的光絲收回原地
    Modes.update(dt); if (st.fixedTime >= 0) Modes.t = st.fixedTime * tablePrm.motSpeed;
    Paint.tick(dt, st.fixedTime >= 0); applyParams(); applyTableParams(); TouchPlay.update(dt, tNow);
    Real.tick(dt, real.modelReady()); const day = dayA(Real.k) * (1 - Plan.DFade), dots = 1 - (1 - dotA(Real.k)) * (1 - Plan.DFade); if (Real.on) real.prepareModel(table);
    U._DzBright = prm.bright * (1 - Plan.DFade); U._DzDotFade = dots;                // 0.55 規劃圖：光點淡掉，只看分區
    if (st.fixedTime < 0) ColorWave.Push(tNow, prm.temp, prm.hue, prm.sat);
    if (!orb.held && Math.abs(orb.va) + Math.abs(orb.ve) > 0.05) { const k = Math.exp(-dt * 3.6); orb.az = (orb.az + orb.va * dt + 360) % 360; orb.el = Math.min(Math.max(orb.el + orb.ve * dt, 8), 89.5); orb.va *= k; orb.ve *= k; }
    if (ar) ar.tick();
    const lit = ar ? ar.fade(table.ready ? dt : 0) : 1, c = st.tcam = ar ? ar.camera(target.w, target.h) : orbitCam();
    if (c && table.ready) { table.setPieces(ar ? ar.pieces : 15, dt, !ar || !st.arSeen, lit, ar ? ar.pm : null); table.sim(c, I4, tNow); } st.arSeen = !!(ar && c && table.ready);      // 桌上有哪幾片就畫哪幾片；光點先算好再開始畫
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, target.w, target.h);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    if (ar) ar.drawVideo(target.w, target.h); else { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (c && table.ready && day > 0 && real.modelReady()) real.drawModel(c, table, day * lit);
    if (c && table.ready) table.draw(c, I4, tNow, target.fb);
    present(); fadeOver();
    if (tNow > st.nextCount || tNow < st.nextCount - 1) { st.nextCount = tNow + 0.3; refreshUI(); }
    window.__dz = { frames: (window.__dz?.frames || 0) + 1, mode: 'table', real: Real.k, day, pose: !!(ar && ar.pose), ar: ar ? { ...ar.stats } : null, ready: table.ready, fade: fd.k, live: fd.live };
}

// ---------------------------------------------------------------- 走路：往點的方向走（DzSkyMode.WalkTo）
async function walkTo(px, py, hop = false) {                           // hop＝小人放在那裡：跳過去，不用走的
    if (!st.ready || !st.place) return;
    const r = canvas.getBoundingClientRect(), nx = (px - r.left) / r.width * 2 - 1, ny = 1 - (py - r.top) / r.height * 2;
    const d = norm(add(add(cam.F, mul(cam.R, nx * camU.uTan[0])), mul(cam.Up, ny * camU.uTan[1])));
    let dh = [d[0], 0, d[2]];
    if (dh[0] * dh[0] + dh[2] * dh[2] < 0.01) dh = [cam.F[0], 0, cam.F[2]];
    if (dh[0] * dh[0] + dh[2] * dh[2] < 0.01) dh = [cam.Up[0], 0, cam.Up[2]];
    await walkDir(d, dh, '換個方向點', hop);
}
// 0.72 白色箭頭點兩下（DzSkyMode.WalkForward）：往面對的方向走，先試 20 公尺。d 朝正上方＝不看打到什麼，只照方向找落腳點
async function walkForward() { if (st.ready && st.place) await walkDir([0, 1, 0], headVec(), '轉個方向再走'); }
async function walkDir(d, dh, hint, hop = false) {
    const from = st.place;
    // 往前 60 公尺快到視窗邊、隔壁那個視窗明顯比較裡面 → 換到隔壁
    const gs = gpos(from, from.stand), dl = Math.hypot(dh[0], dh[2]), ax = gs[0] + dh[0] / dl * 60, az = gs[2] + dh[2] / dl * 60; let to = win;
    if (WIN.length) { const b = winAt(ax, az); if (winEdge(b, ax, az) > winEdge(win, ax, az) + 30 && winEdge(b, gs[0], gs[2]) > 20) to = b; }
    await travel(async (lk, v) => {
        const loc = p => { const g = gpos(from, p); return [g[0] - v.ox, g[1], g[2] - v.oz]; }, w = await lk.walk(loc(from.eye), d, loc(from.stand), dh, v !== win, from.src.lift || 0); return w.ok ? w : null;
    }, { to,
        miss: '這個方向到模型邊緣了，' + hint, fail: '走不過去', dir: dh, hop, done: () => { if (!hop) ui.learnGo(); },          // 點兩下走過去了：往前走的白色箭頭這一趟不用再出現
        say: w => '往這個方向走（' + Math.round(Math.hypot(w.stand[0] - from.stand[0], w.stand[2] - from.stand[2])) + ' 公尺）…',
    });
}

// ---------------------------------------------------------------- 介面
const COMPASS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
function placeText() {
    const pl = st.place, p = st.sky ? '' : '街景・';
    if (!pl || pl.isDefault) return (p || '大直・') + '模型中央';
    if (pl.kind === 1) {
        const dx = pl.houseAt[0] - pl.stand[0], dz = pl.houseAt[2] - pl.stand[2];
        const az = (Math.atan2(dx, dz) / D2R + 360) % 360;
        return p + '房子旁（那棟在你' + COMPASS[Math.round(az / 45) % 8] + '邊 ' + Math.round(Math.hypot(dx, dz)) + ' 公尺）';
    }
    if (pl.kind === 2) return p + '山坡上（比平地高\u00a0' + Math.round(pl.stand[1]) + '\u00a0公尺' + (pl.src?.lift ? '，視線抬高\u00a0' + Math.round(pl.src.lift) + '\u00a0公尺看過樹頂' : '') + '）';
    if (pl.hill) return p + '山路上（比平地高 ' + Math.round(pl.stand[1]) + ' 公尺）';
    return p + '街道上';
}
// 上方中間的狀態膠囊（App 的 DiyMtApp.UpdateArHint）：對不到＝橘點「把手機對著模型…」，對到了＝綠點，4 秒後收起
//   網頁多兩種：辨識還在下載（橘點）、沒開相機（不顯示）
function refreshUI() {
    if (st.mode === 'table') {
        if (ar && Q.has('debug')) ui.setStatus(`辨識 ${ar.stats.fps.toFixed(1)} 次／秒　引擎 ${ar.stats.engMs.toFixed(0)} ms　AI ${ar.stats.netMs.toFixed(0)} ms　信心 ${ar.stats.conf.toFixed(2)}`, ar.stats.state ? 1 : 0);
        else if (ar) { const ok = ar.ready && table.ready; ui.setStatus(!ok ? '辨識準備中…' : ar.pose && ar.sure ? '已對準　用手指撥撥看光點' : '把手機對著模型，哪個角度都可以', ok && ar.pose && ar.sure ? 1 : 0); }
        else ui.setStatus(st.arPending ? '等相機打開…先用手轉著看' : '');
        return;
    }
    if (!frame.sim) return;
    const lt = frame.sim.local, hh = String(lt.getHours()).padStart(2, '0') + ':' + String(lt.getMinutes()).padStart(2, '0');
    const when = frame.sim.sim ? '今晚 21:00（模擬）' : '現在 ' + hh;
    const pl = st.place, rl = Real.on && !st.sky;
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    // 說明框（DzSkyMode.RefreshUI）：在哪裡、時間／三個數字並排（數字大、說明小）／設計和出處（名稱一欄、內容一欄；網頁多標星空的出處）
    const num = (v, unit, name) => '<div><b>' + v + (unit && '<small>' + unit + '</small>') + '</b>' + name + '</div>', row = (k, v) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>';
    const drawn = rl && !!pl && pl.realK === undefined;      // 原貌、這裡沒有照片：整個 1250 公尺都是畫的，兩種來源都用上了
    ui.setInfo('<div class="hd"><b class="h">' + esc(placeText()) + '</b><span class="d">' + (lt.getMonth() + 1) + '/' + lt.getDate() + ' ' + when + '</span></div>'
        + '<div class="n">' + num(frame.sqm.toFixed(1), '', '天空暗度') + num(Nelm(frame.eyeSqm).toFixed(1), '等', '最暗看得到的星') + (st.stars ? num(st.visible, '顆', '看得到的星') : '') + '</div><dl>'
        + (Plan.On && !ui.demo ? row('我的設計', '照明分區＋全臺北夜空額度，往上的光約四成') : '')
        + (pl && pl.panoInfo && !st.sky ? row('實景照片', pl.panoInfo.who + '／Panoramax，CC\u00a0BY\u2011SA\u00a04.0') + (rl ? row('', '車頂用電腦換成路面、暗的地方調亮') : '') : '')
        + (drawn ? row('牆面剪自', 'Irvin Chen、LisbethW1130／Panoramax，CC\u00a0BY\u2011SA\u00a04.0') : '')
        + ((win.name || drawn) && !st.sky ? row('地面顏色', 'Copernicus Sentinel\u20112 衛星影像（10\u00a0公尺一格）') + row('樹高', 'Meta／World Resources Institute，CC\u00a0BY\u00a04.0') + row('地形、房子', '內政部') : '') + ((!win.name || drawn) && !st.sky ? row('空拍影像', '內政部國土測繪中心（NLSC）') : '') + (WIN.length && !st.sky ? row(rl ? '道路、遠景' : '遠景', '內政部 20 公尺 DTM、©\u00a0OpenStreetMap 貢獻者（ODbL）') : '') + row('星空', 'NASA Scientific Visualization Studio') + '</dl>');
}
function exitStreet() { if (st.mode !== 'street' || st.sky) return; demoWant = ''; demoBack = null; up.low = true; ui.toastOff(); setMode('table'); if (Real.on) realWait(false); }
addEventListener('popstate', () => { if (history.state?.dz !== 'street') exitStreet(); });      // 按了返回鍵、或按「回到模型」
function bindUI() {
    // App 的調光介面（下方七顆鈕＋上方滑桿卡）：亮度、大小（光點大小／密度／線條）、特效、白平衡、彩度、色相、動態
    //   網址上的 ?bright= ?density= ?temp= ?sat= ?hue= 蓋過存下來的（對照截圖用）
    document.body.dataset.mode = 'start';
    ui = makeUI({
        onReal: on => { if (on) realWait(); else { realNo++; ui.toastOff(); } },
        store: !Q.has('shot') && !Q.has('nosave'),
        onExit: () => { if (history.state?.dz === 'street') history.back(); else exitStreet(); },
        onDemo: demoGo, onCam: toggleCam,
        mapPose, onPegDrop: pegDrop, zoneScreen, planStars, needPlan,
        onForward: walkForward,
        // 從刻度尺那一排開始滑：wait＝先不轉頭；go＝是在轉頭（補上剛剛滑過的那一段）；fold＝是在收介面；tap＝點的是下面那一帶（展開按鈕），不算點兩下走路的其中一下
        onGrab: (s, id) => { if (s === 'wait') grabId = id; else if (s === 'go') { if (drag) drag.wait = false; } else if (s === 'tap') lastTap = 0; else { drag = null; look.held = false; look.vx = look.vy = 0; } },
        map3D: () => fetchBytes('data/' + FILES[MODEL] + '_map3d.bytes'),
        mapLines: () => WIN.length ? fetchBytes('data/M50_maplines.bytes').then(b => { const [a, c, d, e] = new Uint32Array(b, 0, 4), f = 16 + a * 4, g = f + c * 4, h = g + d * 4; return { bp: new Float32Array(b, 16, a), bs: new Uint32Array(b, f, c), ep: new Float32Array(b, g, d), es: new Uint32Array(b, h, e) }; }) : st.streetReady ? link.mapLines() : Promise.resolve(null),   // 新四塊的線先算好（tools/m50_maplines.mjs）
    });
    const over = {}; for (const k of ['bright', 'density', 'temp', 'sat', 'hue']) if (Q.has(k)) over[k] = +Q.get(k);
    if (Q.has('tint')) { Paint.tint = +Q.get('tint'); Paint.mode = 1; }        // 對照截圖用
    ui.load(over);
    if (Q.has('shot')) document.body.classList.add('shot');

    tablePrm.model = MODEL;

    // 手指／滑鼠。街景：拖曳看四周、兩指放大、點兩下往那裡走。
    //   桌上模型：碰到模型的手指交給 TouchPlay（撥光點、波紋、兩指轉成漩渦）；沒開相機時，從模型外面開始拖＝轉視角，兩指捏合／滾輪＝拉近
    const dpr = () => canvas.width / Math.max(canvas.clientWidth, 1);
    let drag = null, lastTap = 0, lastTapXY = [0, 0], pinch = null; const pts = new Map(); let orbDrag = null, z0 = 1, u0 = [0, 0];
    const tp = (fn, e) => {
        const h = tableHit(e.clientX, e.clientY), g = h && tableHit(e.clientX + 6, e.clientY), mpp = g ? Math.hypot(g[0] - h[0], g[1] - h[1]) / 6 : 0;
        TouchPlay[fn](e.pointerId, h ? h[0] : null, h ? h[1] : null, e.clientX * dpr(), e.clientY * dpr(), mpp);
    };
    const onHill = (x, y) => { const r = tableRay(x, y); return !!r && !!modelHit(r.o, r.d); };      // 新四塊的山高 4 公分：點山頂時，平板那一面已經在模型外面了
    const onBoard = h => h && h[0] > BOX.x0 * 2500 - 40 && h[0] < BOX.x1 * 2500 + 40 && h[1] > BOX.z0 * 2500 - 40 && h[1] < BOX.z1 * 2500 + 40;
    TouchPlay.hitTest = (sx, sy) => tableHit(sx / dpr(), sy / dpr());
    TouchPlay.onToast = m => toast(m, 900);
    TouchPlay.onHaptic = k => { if (k === 'tick') swT.hit(); else if (k === 'touch') H.touch(); };      // 兩指縮放、轉漩渦：每一格一下；一根手指撥光點的在下面 pointermove
    TouchPlay.onPinch = (k, mid, begin) => {
        if (ar) {      // 開著相機：整個畫面一起放大，手指中間那一點跟著手指走（App 的 DzTouchPlay.TwoFingers）
            const x = mid[0] / canvas.width, y = 1 - mid[1] / canvas.height; if (begin) { z0 = ar.zoom; u0 = [(x - ar.pan[0]) / z0, (y - ar.pan[1]) / z0]; }
            const z = Math.min(Math.max(z0 * k, 1), 4); ar.setZoom(z, x - u0[0] * z, y - u0[1] * z); if (!begin) toast('放大 ' + ar.zoom.toFixed(1) + '×', 1000); return;
        }
        if (begin) z0 = orb.zoom; orb.zoom = Math.min(Math.max(z0 * k, 0.6), 5); if (!begin) toast('放大 ' + orb.zoom.toFixed(1) + '×', 1000);
    };
    // 模型上點一下、點兩下：照手指真的按下、放開的時間算（不是每一格畫面看一次）→ 畫面頓一下也不會漏掉
    let tapD = null, tapL = null;
    const tapDown = e => { tapD = pts.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, far: 0 } : null; };
    const tapUp = e => {
        const d = tapD; tapD = null; if (!d || d.id !== e.pointerId || e.type !== 'pointerup' || d.far > 12 || e.timeStamp - d.t > 350) return;
        if (tapL && e.timeStamp - tapL.t < 450 && Math.hypot(e.clientX - tapL.x, e.clientY - tapL.y) < 45) { tapL = null; H.double(); const ry = tableRay(e.clientX, e.clientY); if (ry) requestStreet(ry.o, ry.d); }
        else { tapL = { x: e.clientX, y: e.clientY, t: e.timeStamp }; H.tap(); }
    };
    canvas.addEventListener('pointerdown', e => {
        canvas.setPointerCapture(e.pointerId);
        if (st.mode === 'table') {
            const h = tableHit(e.clientX, e.clientY); orb.va = orb.ve = 0;
            if (!ar && !onBoard(h) && pts.size === 0 && !(WIN.length && onHill(e.clientX, e.clientY))) { orbDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }; orb.held = true; H.touch(); swO.begin(); return; }
            pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) swT.begin(); tapDown(e); tp('down', e); return;
        }
        if (st.mode !== 'street') return;
        H.touch(); if (pts.size === 0) swL.begin(); pts.set(e.pointerId, [e.clientX, e.clientY]); drag = { x: e.clientX, y: e.clientY, moved: 0, t: e.timeStamp, wait: grabId === e.pointerId, ax: 0, ay: 0 }; grabId = null; look.held = pts.size === 1; look.vx = look.vy = 0;
        if (pts.size === 2) { const a = [...pts.values()]; pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]), z: cam.zoom, step: 0 }; }
    });
    canvas.addEventListener('pointermove', e => {
        if (orbDrag && orbDrag.id === e.pointerId) {
            const k = 180 / Math.max(canvas.clientHeight, 1);
            const da = (e.clientX - orbDrag.x) * k, de = (e.clientY - orbDrag.y) * k, s = Math.max((e.timeStamp - orbDrag.t) / 1000, 0.004), q = 1 - Math.exp(-s / 0.05);
            orb.az = (orb.az + da + 360) % 360; orb.el = Math.min(Math.max(orb.el + de, 8), 89.5); orb.va += (da / s - orb.va) * q; orb.ve += (de / s - orb.ve) * q;
            const l = Math.hypot(e.clientX - orbDrag.x, e.clientY - orbDrag.y); if ((orbDrag.far = (orbDrag.far || 0) + l) > 8) swO.move(l / uiUnit());
            orbDrag.x = e.clientX; orbDrag.y = e.clientY; orbDrag.t = e.timeStamp; return;
        }
        if (!pts.has(e.pointerId)) return;
        const pr = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (st.mode === 'table') { if (tapD) tapD.far += Math.hypot(e.clientX - pr[0], e.clientY - pr[1]); if (pts.size === 1) { const l = Math.hypot(e.clientX - pr[0], e.clientY - pr[1]); if ((pr.far = (pr[2] || 0) + l) > 8) swT.move(l / uiUnit()); pts.get(e.pointerId)[2] = pr.far; } const q = e.getCoalescedEvents?.(); for (const c of q?.length ? q : [e]) tp('move', c); return; }      // 手指快的時候一格不只一個點：每一點都用，軌跡才圓
        if (pts.size === 2 && pinch) { const a = [...pts.values()]; cam.zoom = Math.min(Math.max(pinch.z * Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) / Math.max(pinch.d, 1), 1), 8); toast('放大 ' + cam.zoom.toFixed(1) + '×', 1000); const s = Math.floor(Math.log2(cam.zoom / pinch.z) * 4 + 1e-6); if (s !== pinch.step) { pinch.step = s; swL.hit(); } return; }
        if (!drag) return;
        let dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.wait) { drag.ax += dx; drag.ay += dy; drag.t = e.timeStamp; return; } if (drag.ax || drag.ay) { dx += drag.ax; dy += drag.ay; drag.ax = drag.ay = 0; }
        const dt = Math.min(Math.max((e.timeStamp - drag.t) / 1000, 0), 0.1); drag.t = e.timeStamp; if (drag.moved >= 8 && pts.size === 1) { lookDrag(dx, dy, dt); swL.move(Math.hypot(dx, dy) / uiUnit()); }
    });
    const up = e => {
        if (orbDrag && orbDrag.id === e.pointerId) { if (e.type !== 'pointerup' || e.timeStamp - orbDrag.t > 80) orb.va = orb.ve = 0; orbDrag = null; orb.held = false; return; }      // 甩一下：慢慢停
        if (!pts.has(e.pointerId)) return;
        pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
        if (st.mode === 'table') { tp('up', e); drag = null; tapUp(e); return; }
        if (drag && drag.moved < 8 && pts.size === 0 && !st.sky) {
            const t = e.timeStamp;
            if (t - lastTap < 450 && Math.hypot(e.clientX - lastTapXY[0], e.clientY - lastTapXY[1]) < 40) { lastTap = 0; H.double(); walkTo(e.clientX, e.clientY); }
            else { lastTap = t; lastTapXY = [e.clientX, e.clientY]; }
        }
        if (pts.size === 0) { look.held = false; if (!drag || drag.moved < 8 || e.type !== 'pointerup' || e.timeStamp - drag.t > 80) look.vx = look.vy = 0; drag = null; }      // 停住才放開：不滑；甩一下：慢慢停
        else { const [q] = pts.values(); drag = { x: q[0], y: q[1], moved: 99, t: e.timeStamp }; look.held = true; look.vx = look.vy = 0; }      // 兩指放開一指：從剩下那一指的位置接著轉，不會跳
    };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => {
        e.preventDefault(); const k = Math.exp(-e.deltaY * 0.0015);
        if (st.mode === 'table') orb.zoom = Math.min(Math.max(orb.zoom * k, 0.6), 5); else cam.zoom = Math.min(Math.max(cam.zoom * k, 1), 8);
    }, { passive: false });
}

// 跟著手機轉（0.74：街景一進去就是開的，沒有按鈕；手指照樣可以轉、兩指放大）：方向感測器（裝置 → 東北上）＋螢幕方向 → 相機朝向（DzSkyMode.DeviceToCamera）
//   電腦、沒有感測器、iPhone 按了不允許：收不到方向，就只用手指
const DECL = -4.7;   // 台北的磁偏角，大約值（Android 版是用系統的地磁模型算的）
const ori = { on: false, ask: '', F: null, Up: null };                           // F、Up＝手機指的方向；ask＝iPhone 的權限：''＝還沒問、'…'＝正在問、'ok'、'no'
function onOri(e) {
    if (e.beta === null) return;
    let alpha = e.alpha || 0; if (typeof e.webkitCompassHeading === 'number') alpha = 360 - e.webkitCompassHeading;
    const a = alpha * D2R, b = e.beta * D2R, g = e.gamma * D2R, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    const c0 = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg], c1 = [-sa * cb, ca * cb, sb], c2 = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
    const ang = (screen.orientation && screen.orientation.angle) || 0;
    const upE = ang === 90 ? c0 : ang === 270 ? mul(c0, -1) : ang === 180 ? mul(c1, -1) : c1, fE = mul(c2, -1);
    const dr = DECL * D2R, cd = Math.cos(dr), sd = Math.sin(dr), rot = v => [v[0] * cd + v[2] * sd, v[1], -v[0] * sd + v[2] * cd];   // 繞著 y 轉（Unity 的 Euler(0, decl, 0)）
    ori.F = rot([fE[0], fE[2], fE[1]]); ori.Up = rot([upE[0], upE[2], upE[1]]); window.__ori = true;
}
function oriStart() {
    if (ori.on || typeof DeviceOrientationEvent === 'undefined') return; if (ori.F) { ori.on = true; return; }      // 已經收得到了（Android）：不用問
    if (DeviceOrientationEvent.requestPermission && ori.ask !== 'ok') {          // iPhone：只能在手指點下去的當下問；不是的話會被擋掉，下一次點再問
        if (ori.ask) return; ori.ask = '…';
        DeviceOrientationEvent.requestPermission().then(r => { ori.ask = r === 'granted' ? 'ok' : 'no'; if (r === 'granted') oriStart(); }, () => { ori.ask = ''; }); return;
    }
    ori.on = true; oriListen();
}
function oriListen() {                                                            // 還沒允許的 iPhone 收不到，但不會出錯
    const abs = 'ondeviceorientationabsolute' in window, n = abs ? 'deviceorientationabsolute' : 'deviceorientation'; removeEventListener(n, onOri); addEventListener(n, onOri);
    if (abs) setTimeout(() => { if (!ori.F) addEventListener('deviceorientation', onOri); }, 1500);      // 沒有指南針的手機：左右還是跟著轉，只是不知道哪邊是真的北方
}
for (const n of ['touchend', 'click']) addEventListener(n, () => { keepAwake(); if (st.mode === 'street' || st.busy) oriStart(); else ar?.askLater(); }, true);
// ---- 還沒走進街景，把手機往天上舉：仰角超過 30°（停 0.35 秒）→ 看到站的地方真正看得到的星空，放到 18° 以下就回到模型（DzSkyMode）
//   對著模型看（相機開著）才有。站的地方＝剛剛去過的街景，還沒去過就是模型中央。剛從街景出來、手機還舉著：要先放低一次才會再進來
const up = { F: null, U: null, hold: 0, low: false, said: false, load: null };                // F、U＝手機指的方向，抖動濾掉（只看手機舉多高，不管手指把畫面滑到哪）
function raise(dt) {
    if (!ori.F) return; const k = 1 - Math.exp(-dt * 18); up.F = up.F ? norm(lerp3(up.F, ori.F, k)) : ori.F.slice(); up.U = cross(up.F, norm(cross(up.U ? norm(lerp3(up.U, ori.Up, k)) : ori.Up, up.F)));
    const e = elev(up.F); if (st.sky) { if (e < 18) setSky(false); return; } if (st.mode !== 'table') return;
    if (e < 18) up.low = false; up.hold = e > 30 && !up.low && PHONE && ar && !st.busy ? up.hold + dt : 0;
    if (up.hold <= 0.35) { if (up.said) { up.said = false; if (!st.busy) ui.toastOff(); } return; }
    if (st.place && st.streetReady) { setSky(true); return; }
    if (up.hold > 1 && !up.said) { up.said = true; toast('星空準備中…', 20000); }      // 剛打開網頁，街景資料還在下載（App 不用下載）
    if (st.streetReady) prepSky(); else if (ar.ready && table.ready) up.load ??= loadStreet().then(prepSky, () => new Promise(r => setTimeout(r, 3000))).finally(() => { up.load = null; });      // 第一次沒載成功（斷線）：手機還舉著，隔 3 秒再載一次
}
function setSky(on) {
    up.hold = 0; st.nextCount = 0; if (up.said) { up.said = false; ui.toastOff(); }
    if (on) { st.sky = true; st.fxIn = 99; st.aim = null; cam.zoom = 1; setMode('street'); } else { demoWant = ''; demoBack = null; setMode('table'); st.sky = false; }
}
// DEMO 從抬頭看星空開始：帶到最好看的街景（按鈕、「回到模型」都跟街景一樣），停的時候再換回來
function skyStreet(on) {
    st.sky = !on; if (on) { Real.k = 0; st.ready = true; } document.body.dataset.from = on ? 'table' : 'sky'; ui.turnStreet(on); st.nextCount = 0;
    if (on) { if (history.state?.dz !== 'street') history.pushState({ dz: 'street' }, ''); } else if (history.state?.dz === 'street') history.back();
}
// 街景每幀：鏡頭跟上手機
// 抬頭提示：剛進街景、手機還朝著下面（低於水平 25°）→ 請他舉起來；舉到差不多平了就收掉。用手指滑、開 DEMO、過 15 秒也收
let upAsk = 0, upOn = 0;
function lookUp(now) {
    if (!upAsk && !upOn) return; const e = cam.sensor ? elev(cam.sF) : null;
    if (upAsk) { if (now - upAsk > 4000 || ui.demo || look.held) upAsk = 0; else if (e !== null && st.ready && now - upAsk > 700) { upAsk = 0; if (e < -25) { upOn = now; ui.look(true); } } return; }
    if (e !== null && e > -8) { ui.look(false, true); upOn = 0; } else if (e === null || look.held || ui.demo || !ui.looking || now - upOn > 15000) { ui.look(false); upOn = 0; }
}
function oriTick(dt) {
    if (!ori.F) return;
    if (cam.sensor) { const k = 1 - Math.exp(-dt * 18); cam.sF = norm(lerp3(cam.sF, ori.F, k)); cam.sU = cross(cam.sF, norm(cross(norm(lerp3(cam.sU, ori.Up, k)), cam.sF))); return; }
    // 剛進街景：手機指哪裡就是看哪裡（跟 App 一樣）。手機還朝著桌面，就先看到地面，提示會請他抬起頭；站到山上的時候先看著山下的城市，手機抬起來再慢慢還回去（camBasis）
    const a = cam.az, p = cam.alt; lookReset(); cam.sF = ori.F.slice(); cam.sU = ori.Up.slice(); cam.sensor = true; look.pitch = st.aim?.look ? p - elev(cam.sF) : 0;
    const v = headVec(cam.sF, cam.sU), h = (Math.atan2(v[0], v[2]) / D2R + 360) % 360, to = st.aim?.look ? a : openAz(st.aim?.open, h); st.aim = null;      // to＝一開始要看哪邊：山上看著城市；平常就是手機指的方向，正對著牆才轉開
    look.yaw = wrap180(to - h); if (st.fxIn > 0.3 && !st.sky) { look.yaw = wrap180(a - h); look.ease = wrap180(a - to); }
}

window.__save = name => new Promise(r => canvas.toBlob(async b => { await fetch('/__save?name=' + name, { method: 'POST', body: b }); r(name); }, 'image/png'));
window.__go = async (x, z, az, alt) => {   // 測試用：直接站到模型座標 (x, z)
    const p = await goTo(x, z), np = await makePlace(await link.build(p));      // 先換好視窗才問 link
    tripStop(); freePlace(st.place); st.place = np; if (az !== undefined) cam.az = az; if (alt !== undefined) cam.alt = alt; return np.info;
};
window.__st = st; window.__orb = orb; window.__real = Real; window.__rs = () => real; window.__cam = cam; window.__prm = prm; window.__ui = () => ui; window.__link = () => link; window.__ar = () => ar; window.__table = () => table; window.__walk = walkForward; window.__stir = () => stir; window.__drop = pegDrop; window.__head = heading;
init().catch(e => { console.error(e); status(/WebGL2/.test(e.message) ? '這個瀏覽器不支援 WebGL2' : '啟動失敗，檢查網路後重新整理'); });
