// App 的介面搬到網頁：Unity 版 DzControlUI（0.42 極簡～0.64）、DzCompass（刻度尺、指北針）、DzDrawer（說明框抽屜）
//   0.62 收起成一條線（DzTutorial 的收起部分）；0.62–0.64 教學「?」在 tutorial.js
//   尺寸單位跟 App 一樣：畫面短邊＝1080（CSS 變數 --u＝短邊 ÷ 1080 個 CSS 像素），手機上看起來跟 App 一樣大
//     0.68：有上下限 —— 窄的手機（384、360）最小的字還是 11 px，電腦上也不會整個放大（內文到 19 px 為止）
//   顏色、位置、字級都照 App 原始碼的數字；只有三個地方是網頁才有的：
//     1. 提示（toast）：App 固定 420 寬、1 秒；網頁有比較長的下載提示，所以寬度跟著字、時間照呼叫的人給的
//     2. 街景說明框多一行「星空：NASA Scientific Visualization Studio」（網頁是公開的，要標出處）
//     3. 街景「跟著手機轉」的鈕（App 一直跟著手機轉；網頁在手機上要自己打開）
import { prm } from './sky.js';
import { tablePrm, applyTableParams, applyStyle, Modes, roundToInt } from './table.js';
import { makeTutorial, U } from './tutorial.js';
import { Plan } from './plan.js';
import { UMIN, UMAX } from './tutorial.js';

const PREF_VER = 5;
const f = Math.fround;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const clamp01 = x => clamp(x, 0, 1);
const inv = (a, b, v) => a === b ? 0 : clamp01((v - a) / (b - a));
const moveTo = (c, t, d) => Math.abs(t - c) <= d ? t : c + Math.sign(t - c) * d;
const pct = v => roundToInt(f(f(v) * 100)) + '%';
const mulf = v => f(v).toFixed(1) + '×';
const now = () => performance.now() / 1000;

// ---- 顏色（深色主題）：Gy(v)＝灰階 v，藍多一點點
const gy = (v, a = 1) => `rgba(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(Math.min(v + 0.008, 1) * 255)},${a})`;
export const ACC = 'rgb(255,179,107)';                  // (1, 0.70, 0.42)
const C = { panel: gy(0.110), hair: gy(0.200), tile: gy(0.180), fill: gy(0.960), inv: gy(0.080), text: gy(0.960), dim: gy(0.580), ringOff: gy(0.250), ringOn: gy(0.960) };
const RED = 'rgb(255,84,77)';                           // 指北（1, 0.33, 0.30）
const GREEN = 'rgb(115,242,140)', WARN = 'rgb(255,89,77)';

// 手機震動（DzHaptic）：網頁只有 Android 的 Chrome 有
export const H = { tap() { navigator.vibrate?.(10); }, tick() { navigator.vibrate?.(4); }, heavy() { navigator.vibrate?.(22); }, touch() { navigator.vibrate?.(6); }, double() { navigator.vibrate?.([8, 70, 8]); } };

// ---- 滑桿的預覽色（DzControlUI.Grade／Disp／TrackColor）
const HOME = [1, 0.70, 0.42];
function grade(c, temp, hue, sat) {
    const tw = clamp(temp, -1, 1);
    const wb = tw >= 0 ? [1 + (1.22 - 1) * tw, 1, 1 + (0.62 - 1) * tw] : [1 + (0.68 - 1) * -tw, 1 + (0.88 - 1) * -tw, 1 + (1.32 - 1) * -tw];
    c = [c[0] * wb[0], c[1] * wb[1], c[2] * wb[2]];
    const a = hue * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), k = 0.57735;
    const cr = [k * c[2] - k * c[1], k * c[0] - k * c[2], k * c[1] - k * c[0]], d = k * (c[0] + c[1] + c[2]);
    c = [0, 1, 2].map(i => c[i] * ca + cr[i] * sa + k * d * (1 - ca));
    const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, s = Math.max(sat, 0);
    return c.map(v => Math.max(l + (v - l) * s, 0));
}
const toS = v => { v = clamp01(v); return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
const disp = lin => { const m = Math.max(lin[0], lin[1], lin[2], 1e-4); return lin.map(v => toS(v / m)); };
const css = c => `rgb(${c.map(v => Math.round(clamp01(v) * 255)).join(',')})`;
function trackColor(p, t) {
    const v = p.min + (p.max - p.min) * t, tp = prm.temp, hu = prm.hue, sa = prm.sat;
    switch (p.track) {
        case 1: { const a = [0.08, 0.07, 0.06], b = disp(grade(HOME, tp, hu, sa)), s = Math.sqrt(t); return css(a.map((x, i) => x + (b[i] - x) * s)); }
        case 2: return css(disp(grade(HOME, v, hu, sa)));
        case 3: return css(disp(grade(HOME, tp, hu, v)));
        case 4: return css(disp(grade(HOME, tp, v, sa)));
    }
    return ACC;
}

// ---- 圖示（DzControlUI.MakeSprites，用 SVG 畫一樣的形狀；座標 −1～1，y 朝下）
function iconSVG(i) {
    const W = C.text;
    let b = '';
    if (i === 0) {
        b = `<circle r=".33" fill="none" stroke="${W}" stroke-width=".12"/>`;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, c = Math.cos(a), s = Math.sin(a); b += `<line x1="${c * .62}" y1="${s * .62}" x2="${c * .9}" y2="${s * .9}" stroke="${W}" stroke-width=".12" stroke-linecap="round"/>`; }
    } else if (i === 1) {
        b = `<circle r=".82" fill="none" stroke="${W}" stroke-width=".12"/><path d="M0 -.82 A.82 .82 0 0 1 0 .82 Z" fill="${W}"/>`;
    } else if (i === 2) {
        // 水滴：圓（中心 y＝+0.25、半徑 0.62）＋往上的尖（頂點 y＝−0.95）；左半淡、右半實
        const d = 'M0 -.95 L.62 .25 A.62 .62 0 0 1 -.62 .25 Z';
        b = `<clipPath id="dzL"><rect x="-1" y="-1" width="1" height="2"/></clipPath><clipPath id="dzR"><rect x="0" y="-1" width="1" height="2"/></clipPath>
             <path d="${d}" fill="${W}" fill-opacity=".38" clip-path="url(#dzL)"/><path d="${d}" fill="${W}" clip-path="url(#dzR)"/>`;
    } else if (i === 3) {
        const n = 60;
        for (let k = 0; k < n; k++) {
            const a0 = k / n * 2 * Math.PI, a1 = (k + 1.15) / n * 2 * Math.PI, r = .76;
            const h = (k + 0.5) / n, rgb = hsv(h, 0.62, 1);
            b += `<path d="M${Math.cos(a0) * r} ${-Math.sin(a0) * r} A${r} ${r} 0 0 0 ${Math.cos(a1) * r} ${-Math.sin(a1) * r}" fill="none" stroke="${css(rgb)}" stroke-width=".2"/>`;
        }
    } else if (i === 4) {
        b = `<circle r=".16" fill="${W}"/><circle r=".5" fill="none" stroke="${W}" stroke-width=".1"/><circle r=".86" fill="none" stroke="${W}" stroke-width=".1" stroke-opacity=".5"/>`;
    } else if (i === 5) {
        b = `<circle cx=".22" cy="-.22" r=".58" fill="none" stroke="${W}" stroke-width=".12"/><circle cx="-.62" cy=".62" r=".2" fill="${W}"/>`;
    } else if (i === 6) {
        const pts = [], e = 2 / 0.62;
        for (let k = 0; k < 160; k++) { const t = k / 160 * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); pts.push((Math.sign(c) * Math.pow(Math.abs(c), e) * .95).toFixed(4) + ',' + (Math.sign(s) * Math.pow(Math.abs(s), e) * .95).toFixed(4)); }
        b = `<polygon points="${pts.join(' ')}" fill="${W}"/>`;
    } else if (i === 7) {
        // 我的設計：圓角方框（地圖）＋從右上角畫出去的兩道弧（分區界線）
        b = `<clipPath id="dzB"><rect x="-.85" y="-.85" width="1.7" height="1.7"/></clipPath>
             <rect x="-.85" y="-.85" width="1.7" height="1.7" rx=".3" fill="none" stroke="${W}" stroke-width=".12"/>
             <g clip-path="url(#dzB)" fill="none" stroke="${W}" stroke-width=".12"><circle cx=".85" cy="-.85" r=".75"/><circle cx=".85" cy="-.85" r="1.25" stroke-opacity=".55"/></g>`;
    } else if (i === 8) {
        // 規劃圖：上下兩層菱形（分層的平面圖）
        b = `<path d="M-.85 -.22 L0 -.64 L.85 -.22 L0 .2 Z" fill="none" stroke="${W}" stroke-width=".1" stroke-linejoin="round"/>
             <path d="M-.6 .14 L-.85 .26 L0 .68 L.85 .26 L.6 .14" fill="none" stroke="${W}" stroke-opacity=".7" stroke-width=".1" stroke-linejoin="round" stroke-linecap="round"/>`;
    } else if (i === 9) {
        // 地圖：摺成三折的地圖，只畫外框和摺線
        b = `<path d="M-.85 -.62 L-.28 -.82 L.28 -.62 L.85 -.82 L.85 .62 L.28 .82 L-.28 .62 L-.85 .82 Z M-.28 -.82 L-.28 .62 M.28 -.62 L.28 .82" fill="none" stroke="${W}" stroke-width=".12" stroke-linejoin="round"/>`;
    }
    return `<svg viewBox="-1 -1 2 2" class="dz-ic">${b}</svg>`;
}
function hsv(h, s, v) {
    const i = Math.floor(h * 6), fr = h * 6 - i, p = v * (1 - s), q = v * (1 - fr * s), t = v * (1 - (1 - fr) * s);
    return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

// ---- 版面的數字（DzControlUI）
//   0.68 排版：字級只有五種（u＝短邊 ÷ 1080；412 寬的手機上 1u＝0.38 px）
//     T1 29＝11 px 數值、小字　T2 32＝12 px 按鈕和滑桿的名稱　T3 36＝14 px 內文、按鈕　T4 42＝16 px 小標　T5 58＝22 px 大標（T3：T5＝黃金比例）
//     依據：Apple HIG 最小 11 pt、好點的範圍 44 pt；Adobe Fonts 手機版 11／12／14／16／18／28、左右留 16 px、行高 1.5
//   對齊：一兩行的短字（按鈕、狀態、提示）置中；三行以上、名稱＋說明靠左；數值靠右
//   滑桿照 Adobe Fonts 的「文字大小」：名稱在左上、數值在右上、軌道在下面整條
//   外框：離畫面邊 M＝42（16 px）；面板圓角 44，裡面的小塊＝外圓角減掉間距（同心）
const CH = 172, RING = 72, RING_R = 0.955 * 38, RING_W = 0.07 * 38, M = 42, GAP = 14;
const H_TAB = 116, H_MODE = 104, H_BARE = 112, H_ROW = 146, VPAD = 12;

const CSS = `
:root { --u: clamp(${UMIN}px, calc(min(100vw, 100vh) / 1080), ${UMAX}px); --t1: calc(29 * var(--u)); --t2: calc(32 * var(--u)); --t3: calc(36 * var(--u)); --t4: calc(42 * var(--u)); --t5: calc(58 * var(--u)); --dh: 184; }
.dz, .dz * { box-sizing: border-box; }
.dz { position: fixed; font-family: "Source Han Sans TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif; color: ${C.text}; -webkit-user-select: none; user-select: none; text-spacing-trim: trim-start; }
.dz-panel { background: ${gy(0.110, 0.975)}; border: 1px solid ${C.hair}; box-shadow: 0 calc(16 * var(--u)) calc(46 * var(--u)) rgba(0,0,0,.30); }
.dz-float { background: ${gy(0.110, 0.92)}; }
#dz-dismiss { inset: -400px; z-index: 40; display: none; }
#dz-dismiss.on { display: block; }
#dz-dock { left: 50%; bottom: calc(${M} * var(--u) + env(safe-area-inset-bottom)); height: calc(var(--dh) * var(--u)); border-radius: calc(44 * var(--u)); z-index: 42; transform: translateX(-50%); touch-action: none; }
.dz-btn { position: absolute; height: calc(${CH} * var(--u)); padding: 0; border: 0; background: none; cursor: pointer; color: inherit; font: inherit; }
.dz-cap { position: absolute; left: 50%; top: calc(16 * var(--u)); width: calc(${RING} * var(--u)); height: calc(${RING} * var(--u)); margin-left: calc(${-RING / 2} * var(--u)); }
.dz-cap svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.dz-cap .dz-ic { inset: calc(20 * var(--u)); width: calc(32 * var(--u)); height: calc(32 * var(--u)); }
.dz-btn b { position: absolute; left: 0; right: 0; top: calc(92 * var(--u)); height: calc(38 * var(--u)); line-height: calc(38 * var(--u)); font-size: var(--t2); font-weight: 400; text-align: center; white-space: nowrap; }
.dz-btn i { position: absolute; left: 0; right: 0; top: calc(132 * var(--u)); height: calc(32 * var(--u)); line-height: calc(32 * var(--u)); font-size: var(--t1); font-style: normal; color: ${C.dim}; text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-card { left: 50%; bottom: calc((${M} + var(--dh) + ${GAP}) * var(--u) + env(safe-area-inset-bottom)); border-radius: calc(44 * var(--u)); z-index: 43; display: none; transform-origin: 50% 100%; }
.dz-row { position: absolute; left: 0; right: 0; }
.dz-name { position: absolute; left: calc(${M} * var(--u)); top: calc(10 * var(--u)); line-height: calc(48 * var(--u)); font-size: var(--t2); white-space: nowrap; }
.dz-val { position: absolute; right: calc(${M} * var(--u)); top: calc(10 * var(--u)); line-height: calc(48 * var(--u)); text-align: right; font-size: var(--t2); white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-def { position: absolute; right: calc(${M + 130} * var(--u)); top: 0; width: calc(116 * var(--u)); height: calc(76 * var(--u)); line-height: calc(68 * var(--u)); border: 0; z-index: 1; background: none; color: ${C.dim}; font: inherit; font-size: var(--t1); text-align: center; cursor: pointer; padding: 0; }
.dz-row.bare .dz-def { right: calc(${M - 24} * var(--u)); height: 100%; text-align: right; padding-right: calc(24 * var(--u)); }
.dz-sl { position: absolute; bottom: 0; touch-action: none; cursor: pointer; }
.dz-tr { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); background: ${C.ringOff}; }
.dz-fi { position: absolute; left: 0; top: 0; bottom: 0; background: ${C.ringOn}; }
.dz-tk { position: absolute; top: calc(50% + 14 * var(--u)); width: calc(4 * var(--u)); height: calc(4 * var(--u)); margin: calc(-2 * var(--u)) 0 0 calc(-2 * var(--u)); border-radius: 50%; background: ${C.dim}; }
.dz-th { position: absolute; top: 50%; width: calc(34 * var(--u)); height: calc(34 * var(--u)); margin: calc(-17 * var(--u)) 0 0 calc(-17 * var(--u)); border-radius: 50%; background: ${C.fill}; border: calc(3.3 * var(--u)) solid ${C.panel}; }
.dz-tabs, .dz-modes { position: absolute; display: flex; left: calc(12 * var(--u)); right: calc(12 * var(--u)); gap: calc(6 * var(--u)); }
.dz-tabs { top: 0; bottom: 0; }
.dz-modes { top: 0; bottom: calc(6 * var(--u)); }
.dz-tab, .dz-mode { flex: 1; margin: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; position: relative; padding: 0; border-radius: calc(32 * var(--u)); }
.dz-tab.on { background: ${C.tile}; }
.dz-tab b { position: absolute; left: 0; right: 0; top: calc(18 * var(--u)); line-height: calc(42 * var(--u)); font-size: var(--t2); font-weight: 400; color: ${C.dim}; white-space: nowrap; }
.dz-tab.on b { color: ${C.text}; }
.dz-tab.on i { color: ${gy(0.70)}; }
.dz-tab i { position: absolute; left: 0; right: 0; top: calc(60 * var(--u)); line-height: calc(38 * var(--u)); font-size: var(--t1); font-style: normal; color: ${C.dim}; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-mode { font-size: var(--t2); color: ${C.text}; }
.dz-mode.on { background: ${C.fill}; color: ${C.inv}; }
#dz-chip { left: 50%; top: calc(${M} * var(--u) + env(safe-area-inset-top)); height: calc(84 * var(--u)); transform: translateX(-50%); border-radius: calc(42 * var(--u)); padding: 0 calc(36 * var(--u)) 0 calc(32 * var(--u)); display: none; align-items: center; gap: calc(16 * var(--u)); z-index: 41; touch-action: none; }
/* 0.62 收起：只留一條線（白線＋一圈淡淡的深色邊，亮的背景上也看得到）；好點的範圍比線大很多 */
.dz-fold { left: 50%; width: calc(320 * var(--u)); height: calc(116 * var(--u)); margin-left: calc(-160 * var(--u)); z-index: 42; touch-action: none; opacity: 0; pointer-events: none; }
.dz-fold::before, .dz-fold::after { content: ''; position: absolute; left: 50%; top: 50%; border-radius: 99px; transform: translate(-50%, -50%); }
.dz-fold::before { width: calc(144 * var(--u)); height: calc(10 * var(--u)); background: rgba(0,0,0,.45); }
.dz-fold::after { width: calc(140 * var(--u)); height: calc(6 * var(--u)); background: rgba(255,255,255,.85); }
#dz-dline { bottom: calc(-36 * var(--u) + env(safe-area-inset-bottom)); }
#dz-tline2 { top: calc(-36 * var(--u) + env(safe-area-inset-top)); }
#dz-chip.on { display: flex; }
#dz-chip i { width: calc(14 * var(--u)); height: calc(14 * var(--u)); border-radius: 50%; flex: none; }
#dz-chip span { font-size: var(--t2); white-space: nowrap; color: rgb(245,245,247); }
/* 提示：只在標點後面換行（不會把「點兩下」拆成兩行），兩行差不多長 */
#dz-toast { left: 50%; top: 50%; width: max-content; min-width: calc(420 * var(--u)); max-width: min(92vw, calc(760 * var(--u))); min-height: calc(100 * var(--u)); transform: translate(-50%, calc(-50% - 60 * var(--u))); border-radius: calc(44 * var(--u)); padding: calc(24 * var(--u)) calc(${M} * var(--u));
  display: flex; align-items: center; justify-content: center; text-align: center; font-size: var(--t3); line-height: 1.5; word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; color: rgb(245,245,247); opacity: 0; pointer-events: none; z-index: 45; }
/* 街景（DzSkyMode 的介面：說明框抽屜、回到模型、刻度尺、指北針） */
.dz-sky { opacity: 0; pointer-events: none; transition: opacity .6s; }
body[data-mode=street] .dz-sky { opacity: 1; pointer-events: auto; }
#dz-info { transition: none; left: 0; top: 0; width: max-content; border-radius: calc(44 * var(--u)); background: #000; padding: calc(28 * var(--u)) calc(36 * var(--u)); z-index: 36; pointer-events: none !important; color: #fff; text-align: left; line-height: 1.5; font-size: var(--t2); word-break: keep-all; overflow-wrap: anywhere; }
#dz-info b { display: block; font-weight: 700; font-size: var(--t3); }
#dz-info small { display: block; font-size: var(--t1); color: rgba(255,255,255,.72); }
#dz-info small:first-of-type { margin-top: calc(12 * var(--u)); }
#dz-hit { left: 0; top: 0; z-index: 37; touch-action: none; }
#dz-line { position: absolute; left: calc(12 * var(--u)); width: calc(6 * var(--u)); height: calc(96 * var(--u)); margin-top: calc(-48 * var(--u)); border-radius: calc(3 * var(--u)); background: #fff; }
#dz-exit, #dz-gyro { height: calc(116 * var(--u)); padding: 0 calc(${M} * var(--u)); border-radius: calc(58 * var(--u)); border: 0; font: inherit; font-size: var(--t3); font-weight: 700; white-space: nowrap; cursor: pointer; z-index: 38; }
#dz-exit { color: ${ACC}; display: none; }
body[data-mode=street][data-from=table] #dz-exit { display: block; }
#dz-gyro { color: rgb(245,245,247); }
#dz-gyro.on { color: ${ACC}; }
@media (hover: hover) and (pointer: fine) { #dz-gyro { display: none; } }
#dz-tape { left: 50%; top: calc(22 * var(--u) + env(safe-area-inset-top)); height: calc(116 * var(--u)); transform: translateX(-50%); pointer-events: none !important; z-index: 35; }
#dz-tape > * { position: absolute; bottom: calc(40 * var(--u)); left: 50%; }
#dz-tline { height: calc(1.5 * var(--u)); margin-bottom: calc(-0.75 * var(--u)); }
#dz-tpin { width: calc(1.5 * var(--u)); height: calc(26 * var(--u)); margin-left: calc(-0.75 * var(--u)); background: rgba(255,255,255,.9); }
#dz-tring { bottom: calc(50 * var(--u)) !important; width: calc(68 * var(--u)); height: calc(68 * var(--u)); margin-left: calc(-34 * var(--u)); display: flex; align-items: center; justify-content: center; }
#dz-tring span { font-size: var(--t2); color: rgb(247,247,250); position: relative; font-variant-numeric: tabular-nums; }
#dz-tring span::after { content: '°'; position: absolute; left: 100%; top: 0; }
#dz-dial { width: calc(120 * var(--u)); height: calc(120 * var(--u)); pointer-events: none !important; z-index: 35; }
#dz-dial svg { width: 100%; height: 100%; display: block; overflow: visible; }
/* 0.55 上方那顆（現在看的是哪一個）：標題一行、說明一行，兩行都短 → 置中 */
#dz-mode { left: 50%; top: calc(${M} * var(--u) + env(safe-area-inset-top)); border-radius: calc(44 * var(--u)); padding: calc(18 * var(--u)) calc(36 * var(--u)) calc(20 * var(--u)); text-align: center; z-index: 41; opacity: 0; pointer-events: none; touch-action: none; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 288 * var(--u)); text-wrap: balance; }
#dz-mode i { display: inline-block; vertical-align: middle; width: calc(16 * var(--u)); height: calc(16 * var(--u)); margin: calc(-4 * var(--u)) calc(16 * var(--u)) 0 calc(-32 * var(--u)); border-radius: 50%; }
#dz-mode b { font-weight: 700; font-size: var(--t4); line-height: calc(56 * var(--u)); color: rgb(245,245,247); }
#dz-mode em, #dz-info em { display: inline-block; font-style: normal; }
#dz-mode em { padding: 0 .5em; }
@media (orientation: portrait) { #dz-mode em { display: block; padding: 0; } }
#dz-info em { padding-right: 1em; }
#dz-mode span { display: block; font-size: var(--t1); line-height: calc(42 * var(--u)); color: rgb(161,161,168); }
/* 規劃圖的分區標籤：標題＋兩行規則 → 三行，靠左 */
#dz-zl { inset: 0; z-index: 30; pointer-events: none; opacity: 0; }
#dz-zl .z { position: absolute; left: 0; top: 0; width: 0; height: 0; }
#dz-zl .ln { position: absolute; left: calc(-1 * var(--u)); width: calc(2 * var(--u)); bottom: 0; background: #fff; }
#dz-zl .dt { position: absolute; left: calc(-5 * var(--u)); top: calc(-5 * var(--u)); width: calc(10 * var(--u)); height: calc(10 * var(--u)); border-radius: 50%; background: #fff; }
#dz-zl .pl { position: absolute; left: 0; bottom: 0; transform: translateX(-50%); background: #fff; border-radius: calc(24 * var(--u)); padding: calc(14 * var(--u)) calc(24 * var(--u)) calc(16 * var(--u)); text-align: left; white-space: nowrap; }
#dz-zl .pl b { display: block; font-weight: 700; font-size: var(--t2); line-height: calc(44 * var(--u)); color: rgb(10,10,13); }
#dz-zl .pl span { display: block; font-size: var(--t1); line-height: calc(38 * var(--u)); color: rgb(92,92,102); }
/* 0.59／0.60 小地圖＋0.61 小人 */
#dz-map { left: 50%; z-index: 41; opacity: 0; pointer-events: none; touch-action: none; }
#dz-map .fr { position: absolute; inset: 0; border: calc(2 * var(--u)) solid rgba(255,255,255,.9); border-radius: calc(24 * var(--u)); }
#dz-map .vw { position: absolute; inset: calc(8 * var(--u)); border-radius: calc(16 * var(--u)); overflow: hidden; }
#dz-map canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#dz-peg { left: 0; top: 0; width: calc(84 * var(--u)); height: calc(124 * var(--u)); z-index: 44; opacity: 0; pointer-events: none; touch-action: none; transform-origin: 50% 100%; }
#dz-peg .hit { position: absolute; left: 50%; top: 50%; width: calc(150 * var(--u)); height: calc(180 * var(--u)); margin: calc(-90 * var(--u)) 0 0 calc(-75 * var(--u)); cursor: grab; }
#dz-peg svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
body.shot .dz { display: none !important; }
`;

export function makeUI({ store: useStore = true, onExit, onGyro, onClose, mapPose, mapPixels, onPegDrop, zoneScreen, planStars, needPlan } = {}) {
    const doc = document;
    const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
    const el = (tag, cls, parent, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; (parent || doc.body).appendChild(e); return e; };
    const store = {
        get(k) { if (!useStore) return null; try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { if (!useStore) return; try { localStorage.setItem(k, String(v)); } catch (e) { } },
    };
    const num = (k, d) => { const s = store.get(k), v = s === null ? NaN : parseFloat(s); return Number.isFinite(v) ? v : d; };

    // ---- 數值（DzControlUI.Define）
    const P = (key, name, min, max, def, track, fmt, obj, prop) => ({ key, name, min, max, def, track, fmt, get: () => obj[prop], set: v => { obj[prop] = v; } });
    const fTemp = v => Math.abs(v) < 0.005 ? '中性' : (v > 0 ? '暖 ' : '冷 ') + roundToInt(Math.abs(v) * 100);
    const fHue = v => (v > 0.5 ? '+' : '') + roundToInt(v) + '°';
    const groups = [
        { name: '亮度', icon: 0, ps: [P('bright', '亮度', 0, 4, 1, 1, pct, prm, 'bright')] },
        { name: '大小', icon: 5, ps: [P('size', '光點大小', 0.3, 4, 0.8, 0, mulf, tablePrm, 'size'), P('dens', '密度', 0.1, 1, 0.8, 0, pct, prm, 'density'), P('line', '線條', 0, 2, 0, 0, pct, tablePrm, 'line')] },
        { name: '特效', icon: 6, ps: [P('glow', '柔焦', 0, 3, 2.2, 0, pct, tablePrm, 'glow'), P('glowR', '範圍', 0.3, 3, 1.8, 0, mulf, tablePrm, 'glowSize'), P('streak', '拖影', 0, 3, 1.5, 0, pct, tablePrm, 'streak'), P('drip', '條紋', 0, 2, 0.5, 0, pct, tablePrm, 'drip'), P('dripL', '條紋長', 0.05, 0.8, 0.35, 0, pct, tablePrm, 'dripLen')] },
        { name: '白平衡', icon: 1, ps: [P('temp', '白平衡', -1, 1, 0, 2, fTemp, prm, 'temp')] },
        { name: '彩度', icon: 2, ps: [P('sat', '彩度', 0, 2, 1, 3, pct, prm, 'sat')] },
        { name: '色相', icon: 3, ps: [P('hue', '色相', -180, 180, 0, 4, fHue, prm, 'hue')] },
        { name: '動態', icon: 4, modes: true, ps: [P('motAmp', '強度', 0, 2, 1, 0, pct, tablePrm, 'motAmp'), P('motSpd', '速度', 0, 3, 1, 0, mulf, tablePrm, 'motSpeed')] },
        // 一鍵開關（沒有面板）：0.55 我的設計、0.59 地圖、0.55 規劃圖
        { name: '我的設計', icon: 7, plan: true, ps: [] },
        { name: '地圖', icon: 9, map: true, ps: [] },
        { name: '規劃圖', icon: 8, diag: true, ps: [] },
    ];
    for (const g of groups) { g.sel = 0; g.bounce = 0; g.alpha = 0; g.tog = !!(g.plan || g.map || g.diag); }
    const all = groups.flatMap(g => g.ps);
    const tabbed = g => !g.modes && g.ps.length >= 3;
    const hideInSky = g => g.name === '特效' || g.name === '動態' || g.diag;
    const MAG = 'rgb(255,147,41)';                                       // 規劃圖的重點色＝2200K（#FF9329）

    // 我的設計開著時，存的是「按之前」的設定：直接關掉網頁，下次打開也會回到按之前的樣子
    function save() {
        all.forEach((p, i) => store.set('dz_' + p.key, snap ? snap[i] : p.get()));
        store.set('dz_mode', snap && snapMode >= 0 ? snapMode : tablePrm.motionMode);
    }
    // DzControlUI.Load：先套風格，風格的數值＝各滑桿的「預設」，再蓋上存下來的
    function load(over = {}) {
        const fresh = num('dz_ver', 0) !== PREF_VER;
        applyStyle(tablePrm.style);
        for (const p of all) p.def = clamp(p.get(), p.min, p.max);
        const defMode = tablePrm.motionMode;
        for (const p of all) p.set(fresh ? p.def : num('dz_' + p.key, p.def));
        tablePrm.motionMode = fresh ? defMode : clamp(Math.round(num('dz_mode', defMode)), 0, 5);
        Modes.snap();
        if (fresh) { store.set('dz_ver', PREF_VER); save(); }
        for (const [k, v] of Object.entries(over)) prm[k] = v;              // 網址上指定的（?bright= 之類，對照截圖用）
        applyTableParams(); refresh(); buildTracks();
    }

    // ---- 建介面
    const dismiss = el('div', 'dz', null); dismiss.id = 'dz-dismiss';
    const dock = el('div', 'dz dz-panel'); dock.id = 'dz-dock';
    const chip = el('div', 'dz dz-float', null, '<i></i><span></span>'); chip.id = 'dz-chip';
    const toastEl = el('div', 'dz dz-float'); toastEl.id = 'dz-toast';
    let open = null, lastTouch = now(), chipHideAt = -1, skyHide = false, toastUntil = 0, dockA = 1, chipA = 1, skyA = 0, toastA = 0;

    for (const g of groups) {
        const b = el('button', 'dz-btn', dock); b.type = 'button';
        const cap = el('div', 'dz-cap', b);
        cap.innerHTML = `<svg viewBox="2 2 ${RING} ${RING}"><circle cx="38" cy="38" r="${RING_R}" fill="none" stroke="${C.ringOff}" stroke-width="${RING_W}"/>
            <circle class="lit" cx="38" cy="38" r="${RING_R}" fill="none" stroke="${C.ringOn}" stroke-width="${RING_W}" stroke-linecap="round" pathLength="1000" transform="rotate(-90 38 38)"/></svg>${iconSVG(g.icon)}`;
        g.lit = cap.querySelector('.lit'); g.cap = cap;
        g.label = el('b', '', b); g.label.textContent = g.name;
        g.val = el('i', '', b);
        g.btn = b;
        b.addEventListener('click', () => toggle(g));
        if (g.tog) continue;                                                  // 一鍵開關，沒有面板
        // 上方的滑桿卡
        const card = el('div', 'dz dz-panel dz-card'); g.card = card;
        let y = VPAD;
        const row = h => { const r = el('div', 'dz-row', card); r.style.top = `calc(${y} * var(--u))`; r.style.height = `calc(${h} * var(--u))`; y += h; return r; };
        if (g.modes) {
            const box = el('div', 'dz-modes', row(H_MODE)); g.chips = [];
            Modes.names.forEach((nm, m) => {
                const c = el('button', 'dz-mode', box); c.type = 'button'; c.textContent = nm; g.chips.push(c);
                c.addEventListener('click', () => { H.tap(); Modes.set(m); applyTableParams(); lastTouch = now(); refresh(); save(); });
            });
        }
        if (tabbed(g)) {
            const box = el('div', 'dz-tabs', row(H_TAB)), y0 = y;
            g.ps.forEach((p, i) => {
                const t = el('button', 'dz-tab', box); t.type = 'button';
                el('b', '', t).textContent = p.name; p.tabVal = el('i', '', t); p.tab = t;
                t.addEventListener('click', () => { H.tap(); g.sel = i; lastTouch = now(); refresh(); });
                y = y0; p.col = row(H_BARE); p.col.classList.add('bare'); slider(p, p.col, true);
            });
        } else g.ps.forEach(p => slider(p, row(H_ROW), false));
        card.style.height = `calc(${y + (tabbed(g) ? 0 : VPAD - 4)} * var(--u))`;
    }

    // 一條：上面是名稱（左）、預設、數值（右），下面整條軌道（bare＝標籤式面板裡的那一條，名稱和數值在標籤上，只有軌道和預設）
    function slider(p, row, bare) {
        if (!bare) { const n = el('div', 'dz-name', row); n.textContent = p.name; }
        const s = el('div', 'dz-sl', row);
        s.style.left = `calc(${M + 8} * var(--u))`; s.style.right = `calc(${bare ? 160 : M + 8} * var(--u))`; s.style.height = bare ? '100%' : `calc(${H_ROW - 60} * var(--u))`;
        const tr = el('div', 'dz-tr', s); tr.style.height = `calc(${p.track ? 6 : 3} * var(--u))`;
        if (p.track) p.grad = tr; else p.fill = el('div', 'dz-fi', tr);
        p.tick = el('div', 'dz-tk', s);
        p.thumb = el('div', 'dz-th', s);
        if (!bare) p.out = el('div', 'dz-val', row);
        const rb = el('button', 'dz-def', row); rb.type = 'button'; rb.textContent = '預設';
        rb.addEventListener('click', () => { H.tap(); if (locked(p)) return; setVal(p, p.def); save(); });
        p.hstep = hstep(p, p.get());
        const at = e => { const r = s.getBoundingClientRect(); return p.min + (p.max - p.min) * clamp01((e.clientX - r.left) / Math.max(r.width, 1)); };
        let drag = false;
        s.addEventListener('pointerdown', e => { if (locked(p)) { H.touch(); return; } drag = true; s.setPointerCapture(e.pointerId); H.touch(); setVal(p, at(e)); });
        s.addEventListener('pointermove', e => { if (drag) setVal(p, at(e)); });
        const end = () => { if (drag) { drag = false; save(); } };
        s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
    }
    function hstep(p, v) { return Math.floor(inv(p.min, p.max, v) * 20 + 1e-4); }
    function setVal(p, v) {
        const hs = hstep(p, v); if (hs !== p.hstep) { p.hstep = hs; H.tick(); }   // 每過一格喀一下
        p.set(v); applyTableParams(); lastTouch = now(); refresh();
        if (p.track) buildTracks();
    }
    // 顏色類滑桿的軌道＝推到那裡會變成的顏色（白平衡、彩度、色相互相影響，所以任何一條動了都重畫）
    function buildTracks() {
        for (const p of all) if (p.grad) {
            const st = []; for (let i = 0; i <= 16; i++) st.push(trackColor(p, i / 16) + ' ' + (i / 16 * 100).toFixed(1) + '%');
            p.grad.style.background = `linear-gradient(90deg, ${st.join(',')})`;
        }
    }

    function toggle(g) {
        if (eatClick) { eatClick = false; return; }                          // 剛剛是往下滑收起，放開不算按到按鈕
        lastTouch = now(); g.bounce = 1;
        if (g.map) { if (open) close(); mapOn = !mapOn; if (mapOn) H.heavy(); else H.double(); refresh(); return; }   // 0.59 小地圖：一鍵開關
        if (g.plan || g.diag) {   // 一鍵開關：開＝重的一下、關＝輕的兩下（各自的震動在 setDesign／setDiagram）
            if (open) close();
            if (g.plan) { if (Plan.Diagram) showDesign(); else setDesign(!Plan.On); }   // 規劃圖開著時按「我的設計」：一律切到我的設計（不是把它關掉）
            else setDiagram(!Plan.Diagram);
            return;
        }
        H.tap();
        if (open === g) { close(); return; }
        open = g; g.card.style.display = 'block'; dismiss.classList.add('on');
        refresh();
    }
    function close() {
        if (open) { save(); onClose?.(); }
        open = null; dismiss.classList.remove('on'); refresh();
    }
    dismiss.addEventListener('pointerdown', e => { e.preventDefault(); close(); });

    function refresh() {
        for (const g of groups) {
            const on = g === open;
            if (g.tog) {   // 開著：整圈＋字變重點色（我的設計＝暖橘、規劃圖＝2200K 琥珀）
                const st = g.map ? mapOn : g.plan ? Plan.On && !Plan.Diagram : Plan.Diagram, hc = g.diag ? MAG : ACC;   // 規劃圖開著時看不到我的設計 → 不亮
                g.lit.setAttribute('stroke', st ? hc : C.ringOn); g.lit.setAttribute('stroke-dasharray', st ? '1000 0' : '0 1000');
                g.label.style.color = st ? hc : C.text; g.val.textContent = st ? '開' : '關';
                continue;
            }
            const fr = clamp01(g.modes ? (tablePrm.motionMode + 1) / Modes.names.length : inv(g.ps[0].min, g.ps[0].max, g.ps[0].get()));
            const col = on ? ACC : C.ringOn;
            g.lit.setAttribute('stroke', col);
            g.lit.setAttribute('stroke-dasharray', fr <= 0.004 ? '0 1000' : `${(fr * 1000).toFixed(1)} 1000`);
            g.lit.setAttribute('stroke-linecap', fr > 0.004 && fr < 0.996 ? 'round' : 'butt');
            g.label.style.color = on ? ACC : C.text;
            g.val.textContent = g.modes ? Modes.names[tablePrm.motionMode] : g.ps[0].fmt(g.ps[0].get());
            const tab = tabbed(g);
            g.ps.forEach((p, k) => {
                const t = inv(p.min, p.max, p.get());
                if (p.out) p.out.textContent = p.fmt(p.get());
                if (tab) { const cur = k === g.sel; p.tabVal.textContent = p.fmt(p.get()); p.tab.classList.toggle('on', cur); p.col.style.display = cur ? '' : 'none'; }
                p.thumb.style.left = (t * 100) + '%';
                if (p.fill) p.fill.style.width = (t * 100) + '%';
                p.tick.style.left = (inv(p.min, p.max, p.def) * 100) + '%';
            });
            if (g.chips) g.chips.forEach((c, m) => c.classList.toggle('on', m === tablePrm.motionMode));
        }
    }

    // 下方按鈕列的排法（DzControlUI.Relayout／LayoutDock）：畫面正下方中間；直拿超過 7 顆就排兩列（一列塞 10 顆，字只能 9 px、一格只有 38 px 寬）
    let lastSize = '', dockSky = null, DH = CH + 12;
    const shown = g => !(dockSky && hideInSky(g));
    function layout() {
        const pt = innerHeight > innerWidth, vis = groups.filter(shown), cnt = vis.length, avail = innerWidth / U() - 2 * M;
        const rows = cnt > 7 && avail / cnt < 140 ? 2 : 1, cols = Math.ceil(cnt / rows);
        const bw = Math.min(172, (avail - 20) / cols), w = rows > 1 || pt ? avail : cols * bw + 20, cell = (w - 20) / cols;
        DH = rows * CH + 12; document.documentElement.style.setProperty('--dh', DH);
        for (const g of groups) {
            const show = shown(g), k = vis.indexOf(g);
            g.btn.style.display = show ? '' : 'none';
            if (!show) { if (open === g) close(); continue; }
            g.btn.style.left = `calc(${10 + cell * (k % cols)} * var(--u))`; g.btn.style.width = `calc(${cell} * var(--u))`;
            g.btn.style.top = `calc(${5 + CH * Math.floor(k / cols)} * var(--u))`;
        }
        dock.style.width = `calc(${w} * var(--u))`;
        for (const g of groups) if (g.card) g.card.style.width = `calc(${Math.min(w, 1240)} * var(--u))`;
        lastSize = innerWidth + 'x' + innerHeight;
    }

    // 狀態膠囊：0＝找模型中（橘點）1＝已對準（綠點，4 秒後收起）2＝警告（紅點）
    function setStatus(s, state = 0) {
        if (!s) { chip.classList.remove('on'); chip.dataset.s = ''; return; }
        if (chip.dataset.s === s + state && chip.classList.contains('on')) return;
        chip.dataset.s = s + state;
        chip.querySelector('span').textContent = s;
        chip.querySelector('i').style.background = state === 1 ? GREEN : state === 2 ? WARN : ACC;
        chip.classList.add('on');
        chipHideAt = state === 1 ? now() + 4 : -1;
    }
    function toast(s, ms = 1000) {
        toastEl.textContent = s; toastEl.style.width = '';
        const r = document.createRange(); r.selectNodeContents(toastEl); toastEl.style.width = `calc(${Math.ceil(r.getBoundingClientRect().width) + 2}px + ${2 * M} * var(--u))`;   // 換行後框跟著字縮，兩邊留的空一樣
        toastUntil = now() + ms / 1000; }

    // ---------------------------------------------------------------- 街景：說明框抽屜、回到模型、刻度尺、指北針
    const info = el('div', 'dz'); info.id = 'dz-info';   // 透明度每幀算（街景才看得到 × 抽屜打開多少）
    const hit = el('div', 'dz dz-sky'); hit.id = 'dz-hit';
    const line = el('div', '', hit); line.id = 'dz-line';
    const exit = el('button', 'dz dz-sky dz-float'); exit.id = 'dz-exit'; exit.type = 'button'; exit.textContent = '← 回到模型';
    exit.addEventListener('click', () => { H.heavy(); onExit?.(); });
    const gyro = el('button', 'dz dz-sky dz-float'); gyro.id = 'dz-gyro'; gyro.type = 'button'; gyro.textContent = '跟著手機轉';
    gyro.addEventListener('click', () => { H.tap(); onGyro?.(); });
    // 刻度尺（DzCompass.Tape）
    const tape = el('div', 'dz dz-sky'); tape.id = 'dz-tape';
    const tline = el('div', '', tape); tline.id = 'dz-tline';
    const PPD = 9, NT = Math.ceil((700 / PPD + 5) * 2 / 5) + 2, ticks = [];
    for (let i = 0; i < NT; i++) ticks.push(el('div', '', tape));
    const tpin = el('div', '', tape); tpin.id = 'dz-tpin';
    const tring = el('div', '', tape, '<span>0</span>'); tring.id = 'dz-tring';
    const tnum = tring.firstChild;
    // 指北針（DzCompass.Dial）：每 10° 一根刻度、每 90° 長一點，北是紅色長刻度＋裡面一個小紅三角；上面固定一個小三角＝畫面朝向
    const dial = el('div', 'dz dz-sky'); dial.id = 'dz-dial';
    {
        let s = '';
        for (let k = 0; k < 36; k++) {
            const north = k === 0, major = k % 9 === 0, rin = north ? 43 : major ? 46 : 50, w = north ? 3 : major ? 2.6 : 1.9;
            const a = k * 10 * Math.PI / 180, sx = Math.sin(a), cy = -Math.cos(a);
            s += `<line x1="${60 + sx * rin}" y1="${60 + cy * rin}" x2="${60 + sx * 56}" y2="${60 + cy * 56}" stroke="${north ? RED : '#fff'}" stroke-opacity="${north || major ? 1 : 0.72}" stroke-width="${w}"/>`;
        }
        s += `<polygon points="60,20 54,30 66,30" fill="${RED}"/><circle cx="60" cy="60" r="1.6" fill="#fff" fill-opacity=".55"/>`;
        dial.innerHTML = `<svg viewBox="0 0 120 120"><g class="rot">${s}</g><polygon points="53,-12 67,-12 60,-3" fill="#fff" fill-opacity=".9"/></svg>`;
    }
    const dialRot = dial.querySelector('.rot');
    const T = { half: 700, shown: 0, vel: 0, intro: 1, pulse: 0, has: false, lastOct: -1, lastDeg: -999 };
    const dA = (a, b) => { let d = ((b - a) % 360 + 540) % 360 - 180; return d; };         // Mathf.DeltaAngle
    function smoothDampAngle(cur, target, dt, smooth = 0.14) {          // Mathf.SmoothDampAngle
        target = cur + dA(cur, target);
        const omega = 2 / smooth, x = omega * dt, ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const change = cur - target, orig = target, tmp = (T.vel + omega * change) * dt;
        T.vel = (T.vel - omega * tmp) * ex;
        let out = target + (change + tmp) * ex;
        if ((orig - cur > 0) === (out > orig)) { out = orig; T.vel = (out - orig) / dt; }
        return out;
    }
    const ease = t => { t = clamp01(t); return 1 - (1 - t) ** 3; };
    const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
    const fade = (x, vis) => { const u = Math.abs(x) / Math.max(vis, 1); return u >= 1 ? 0 : 1 - sstep(0.55, 1, u); };
    function tapeTick(target, dt) {
        if (!T.has) { T.shown = target; T.vel = 0; T.has = true; }
        T.shown = smoothDampAngle(T.shown, target, Math.max(dt, 1e-4));
        T.intro = moveTo(T.intro, 1, dt / 0.8);
        T.pulse = moveTo(T.pulse, 0, dt * 3.2);
        const vis = T.half * ease(T.intro);
        tline.style.width = `calc(${vis * 2} * var(--u))`; tline.style.marginLeft = `calc(${-vis} * var(--u))`;
        tline.style.background = 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,.3) 32.5%, rgba(255,255,255,.3) 67.5%, rgba(255,255,255,0) 100%)';
        const span = T.half / PPD + 5, first = Math.floor((T.shown - span) / 5) * 5;
        for (let i = 0; i < ticks.length; i++) {
            const deg = first + i * 5, x = dA(T.shown, deg) * PPD, d = Math.round(((deg % 360) + 360) % 360) % 360;
            const major = d % 15 === 0, north = d === 0, a = fade(x, vis), t = ticks[i].style;
            const w = north ? 2 : 1.5, h = north ? 18 : major ? 13 : 7;
            t.width = `calc(${w} * var(--u))`; t.height = `calc(${h} * var(--u))`; t.marginLeft = `calc(${x - w / 2} * var(--u))`;
            t.background = north ? `rgba(255,84,77,${a})` : `rgba(255,255,255,${a * (major ? 0.6 : 0.32)})`;
        }
        const deg0 = Math.round(((T.shown % 360) + 360) % 360) % 360;
        if (deg0 !== T.lastDeg) { T.lastDeg = deg0; tnum.textContent = deg0; }
        const oct = Math.round((((T.shown % 360) + 360) % 360) / 45) % 8;
        if (oct !== T.lastOct) { if (T.lastOct >= 0) T.pulse = 1; T.lastOct = oct; }
        tring.style.transform = `scale(${1 + 0.07 * Math.sin(T.pulse * Math.PI)})`;
        tring.style.visibility = T.intro > 0.15 ? 'visible' : 'hidden';
        dialRot.setAttribute('transform', `rotate(${-T.shown} 60 60)`);
    }
    // 說明框抽屜（DzDrawer）：平常收起來，只在左邊留一條白線；點一下或撥一下就彈出來；打開時往左撥收回去
    const D = { open: 0, target: 0, vel: 0, dragging: false, moved: false, start: 0, dx: 0, x0: 0, baseX: 36, baseY: 24 };
    function drawerLayout() {
        const u = U(), w = info.offsetWidth / u, h = info.offsetHeight / u, sa = safeTop();
        const closedX = -w - 12, x = closedX + (D.baseX - closedX) * D.open;
        info.style.transform = `translate(calc(${x} * var(--u) + env(safe-area-inset-left)), calc(${D.baseY} * var(--u) + ${sa}px))`;
        info.style.opacity = skyA * clamp01(D.open * 1.5);
        const o = clamp01(D.open);
        line.style.opacity = 0.9 * (1 - clamp01(o * 2.5));
        line.style.top = `calc(${20 + h * 0.5} * var(--u))`;
        hit.style.transform = `translate(env(safe-area-inset-left), calc(${D.baseY - 20} * var(--u) + ${sa}px))`;
        hit.style.width = `calc(${D.target > 0.5 ? D.baseX + w + 24 : 120} * var(--u))`;
        hit.style.height = `calc(${h + 40} * var(--u))`;
    }
    let saTop = 0; const safeTop = () => saTop;
    hit.addEventListener('pointerdown', e => { hit.setPointerCapture(e.pointerId); H.touch(); D.dragging = true; D.moved = false; D.start = D.open; D.dx = 0; D.x0 = e.clientX; D.vel = 0; });
    hit.addEventListener('pointermove', e => {
        if (!D.dragging) return;
        D.dx = (e.clientX - D.x0) / U();
        if (Math.abs(D.dx) > 8) D.moved = true;
        if (!D.moved) return;
        const w = Math.max(info.offsetWidth / U() + D.baseX + 12, 1);
        D.open = clamp(D.start + D.dx / w, -0.02, 1.04);
        if (D.start < 0.5 && D.dx < 0) D.open = 0;
    });
    const dEnd = () => {
        if (!D.dragging) return; D.dragging = false;
        if (!D.moved) { D.open = D.start; if (D.target < 0.5) { D.target = 1; H.heavy(); } return; }   // 點白線也可以打開
        const was = D.start > 0.5;
        const nw = !was ? (Math.abs(D.dx) > 30 || D.open > 0.35) : !(D.dx < -40 || D.open < 0.6);
        if (nw !== was) H.heavy(); else H.tick();
        D.target = nw ? 1 : 0;
    };
    hit.addEventListener('pointerup', dEnd); hit.addEventListener('pointercancel', dEnd);

    let streetFromTable = false;
    function skyLayout() {
        const pt = innerHeight > innerWidth;
        const top = pt ? 148 : M, lx = M + 84 + 20;                         // 0.63 最左邊讓給教學的「?」
        exit.style.left = `calc(${lx} * var(--u) + env(safe-area-inset-left))`; exit.style.top = `calc(${top} * var(--u) + env(safe-area-inset-top))`;
        D.baseX = lx; const gy = pt && getComputedStyle(gyro).display !== 'none'; D.baseY = streetFromTable || gy ? top + 116 + 20 : top;
        info.style.maxWidth = `calc(${Math.min(innerWidth / U() - lx - M, 1000)} * var(--u))`;
        T.half = pt ? 470 : 700; tape.style.width = `calc(${T.half * 2} * var(--u))`;
        dial.style.right = `calc(${M} * var(--u) + env(safe-area-inset-right))`; dial.style.top = `calc(${pt ? 136 : 36} * var(--u) + env(safe-area-inset-top))`;
        // 「跟著手機轉」：直拿放在「回到模型」右邊（放指北針下面會蓋到說明框）；橫拿在指北針下面
        gyro.style.right = pt ? 'auto' : dial.style.right; gyro.style.left = pt ? `calc(${streetFromTable ? lx + (exit.offsetWidth / U() || 290) + 20 : lx} * var(--u) + env(safe-area-inset-left))` : 'auto';
        gyro.style.top = `calc(${pt ? top : 36 + 120 + 28} * var(--u) + env(safe-area-inset-top))`;
    }

    // ---------------------------------------------------------------- 0.62 收起（只留一條線）
    //   在下方按鈕列上往下滑 → 收起來只剩底部一條線；上方狀態膠囊往上滑 → 只剩上方一條線；點那條線、或往回滑，就拉出來
    //   震動：收＝輕的兩下、拉出來＝重的一下
    const dline = el('div', 'dz dz-fold'); dline.id = 'dz-dline';
    const tline2 = el('div', 'dz dz-fold'); tline2.id = 'dz-tline2';
    let dockHid = false, topHid = false, eatClick = false, dockHT = 0, topHT = 0;
    const sm = x => x * x * (3 - 2 * x);
    function setDockHidden(h) { if (dockHid === h) return; dockHid = h; if (h) { if (open) close(); H.double(); } else H.heavy(); }
    function setTopHidden(h) { if (topHid === h) return; topHid = h; if (h) H.double(); else H.heavy(); }
    const SW = { id: null, zone: 0, x: 0, y: 0, done: false };
    const swStart = zone => e => {
        if (SW.id !== null || tut.on) return;
        eatClick = false; Object.assign(SW, { id: e.pointerId, zone, x: e.clientX, y: e.clientY, done: false });
    };
    dock.addEventListener('pointerdown', swStart(1)); dline.addEventListener('pointerdown', swStart(3));
    chip.addEventListener('pointerdown', swStart(2)); tline2.addEventListener('pointerdown', swStart(4));
    addEventListener('pointermove', e => {
        if (e.pointerId !== SW.id || SW.done) return;
        const u = U(), dx = (e.clientX - SW.x) / u, dy = -(e.clientY - SW.y) / u;   // y 朝上（跟 App 一樣）
        if (Math.abs(dy) <= Math.abs(dx)) return;
        if (SW.zone === 1 && dy < -70) { setDockHidden(true); SW.done = true; eatClick = true; }
        else if (SW.zone === 3 && dy > 40) { setDockHidden(false); SW.done = true; }
        else if (SW.zone === 2 && dy > 50) { setTopHidden(true); SW.done = true; }
        else if (SW.zone === 4 && dy < -40) { setTopHidden(false); SW.done = true; }
    });
    const swEnd = (e, cancel) => {
        if (e.pointerId !== SW.id) return;
        const u = U(), d = Math.hypot(e.clientX - SW.x, e.clientY - SW.y) / u;
        if (!SW.done && !cancel && d < 25) { if (SW.zone === 3) setDockHidden(false); else if (SW.zone === 4) setTopHidden(false); }   // 點一下那條線：拉出來
        if (!SW.done) setTimeout(() => { eatClick = false; }, 0);
        SW.id = null;
    };
    addEventListener('pointerup', e => swEnd(e, false)); addEventListener('pointercancel', e => swEnd(e, true));
    function tickFold(dt) {
        const sp = dt / 0.28;
        dockHT = moveTo(dockHT, dockHid ? 1 : 0, sp); topHT = moveTo(topHT, topHid ? 1 : 0, sp);
        const kd = sm(dockHT), kt = sm(topHT);
        dock.style.transform = `translate(-50%, calc(${kd * (DH + 60)} * var(--u)))`;
        dock.style.opacity = dockA * (1 - kd); dock.style.pointerEvents = kd < 0.5 ? '' : 'none';
        dline.style.opacity = kd; dline.style.pointerEvents = kd > 0.5 ? 'auto' : 'none';
        chip.style.opacity = chipA * (1 - kt); chip.style.pointerEvents = chip.style.opacity > 0.5 ? 'auto' : 'none';
        chip.style.transform = `translate(-50%, calc(${(modeA > 0.01 ? modeEl.offsetHeight / U() + 14 : 0) - kt * 300} * var(--u)))`;   // 上方那顆在的時候，狀態膠囊往下讓
        modeEl.style.opacity = modeA * (1 - kt); modeEl.style.pointerEvents = +modeEl.style.opacity > 0.5 ? 'auto' : 'none';
        modeEl.style.transform = `translate(-50%, calc(${-kt * 300} * var(--u)))`;
        const tl = skyHide ? 0 : kt; tline2.style.opacity = tl; tline2.style.pointerEvents = tl > 0.5 ? 'auto' : 'none';
    }

    // ---------------------------------------------------------------- 0.55 我的設計／規劃圖
    //   我的設計：一鍵開關。打開時記下所有數值，再按一次整組還原（回到按之前的樣子）；畫面只換光，不蓋色塊
    //   規劃圖：另外一顆。模型上每一區塗上規劃的光色（2200K 琥珀、3000K 暖白）、每一區釘一個標籤；光點淡掉
    let snap = null, snapMode = -1, modeOffAt = -1, modeNext = 0, modeA = 0, modeStars = '';
    // 分區資料還沒載到（網路斷過）：說明一下、重新下載，好了再打開；不要顯示「開」卻沒有變化
    let planWait = false;
    function withPlan(open) {
        if (Plan.Ready || !needPlan) return true;
        if (planWait) return false;
        planWait = true; toast('分區資料下載中…', 20000);
        needPlan().then(() => { toast('分區資料好了', 1000); open(); }, () => toast('分區資料讀不到，檢查網路後再按一次', 4000)).finally(() => { planWait = false; });
        return false;
    }
    // 我的設計＝固定的一組光（Plan.SET）：亮度、密度、白平衡、彩度、色相跟著切換慢慢換過去，再按一次換回按之前的
    //   開著（和切換途中）這五條鎖住，免得設計又被滑桿帶走；大小、特效、動態只是呈現方式，照樣可以調
    const isLight = p => p.key in Plan.SET;
    function locked(p) {
        if (!snap || !isLight(p)) return false;
        lastTouch = now(); toast('先關掉我的設計再調', 2500); return true;
    }
    function tickDesign() {
        if (!snap) return;
        const done = !Plan.On && Plan.Mix <= 0, k = done ? 0 : Plan.Mix * Plan.Mix * (3 - 2 * Plan.Mix);
        let moved = false;
        all.forEach((p, i) => { if (!isLight(p)) return; const v = snap[i] + (Plan.SET[p.key] - snap[i]) * k; if (v !== p.get()) { p.set(v); p.hstep = hstep(p, v); moved = true; } });
        if (done) { snap = null; snapMode = -1; save(); }
        if (moved || done) { applyTableParams(); refresh(); buildTracks(); }
    }
    // 上方那顆的星星數：「現在」用按之前的設定，「我的設計」用固定的那組
    const lightNow = () => Object.fromEntries(all.map((p, i) => [p.key, snap ? snap[i] : p.get()]).filter(([k]) => k in Plan.SET));
    function setDesign(on) {
        if (on === Plan.On || (on && !withPlan(() => setDesign(true)))) return;
        if (on) {
            if (!snap) { snap = all.map(p => p.get()); snapMode = tablePrm.motionMode; }   // 還在換回去的途中又按開：沿用原本記下的那組
            Plan.On = true; Plan.Diagram = false; H.heavy();
        } else {
            Plan.On = false;
            if (snap) { all.forEach((p, i) => { if (!isLight(p)) p.set(snap[i]); }); if (snapMode >= 0) Modes.set(snapMode); applyTableParams(); save(); }   // 五條光的滑桿由 tickDesign 換回去
            H.double();
        }
        modeOffAt = on ? -1 : now() + 2.5; modeNext = 0; refresh();
    }
    function showDesign() {   // 從規劃圖切到我的設計：收起規劃圖；我的設計還沒開就打開（會先記下現在的設定）
        if (!Plan.On) { setDesign(true); return; }
        Plan.Diagram = false; H.heavy(); modeOffAt = -1; modeNext = 0; refresh();
    }
    function setDiagram(on) {
        if (on === Plan.Diagram || (on && !withPlan(() => setDiagram(true)))) return;
        Plan.Diagram = on; if (on) H.heavy(); else H.double();
        modeOffAt = (on || Plan.On) ? -1 : now() + 2.5; modeNext = 0; refresh();
    }
    // 上方那顆：現在看的是哪一個。我的設計＝暖橘點、規劃圖＝2200K 琥珀點；關掉時顯示「現在的大直」2.5 秒
    const modeEl = el('div', 'dz dz-float', null, '<i></i><b></b><span></span>'); modeEl.id = 'dz-mode';
    modeEl.addEventListener('pointerdown', swStart(2));                       // 0.62 在上面往上滑＝收起（跟狀態膠囊一樣）
    const modeDot = modeEl.querySelector('i'), modeText = modeEl.querySelector('b'), modeSub = modeEl.querySelector('span');
    const modeVisible = () => Plan.On || Plan.Diagram || (modeOffAt > 0 && now() < modeOffAt);
    function refreshMode() {
        if (Plan.Diagram) { modeDot.style.background = MAG; modeText.textContent = '規劃圖'; modeSub.textContent = '大直 2040 照明分區'; }
        else if (Plan.On) {
            const r = planStars?.(lightNow()); if (r) modeStars = '看得到的星 ' + r[0] + ' → ' + r[1] + ' 顆';
            modeDot.style.background = ACC; modeText.textContent = '我的設計'; modeSub.innerHTML = `<em>照明分區＋全臺北夜空額度</em>${modeStars ? `<em>${modeStars}</em>` : ''}`;
        } else { modeDot.style.background = '#fff'; modeText.textContent = '現在的大直'; modeSub.textContent = '已回到按之前的設定'; }
    }
    // 規劃圖的分區標籤：一個白點＋往上的白線＋白色膠囊（標題＋規則）；膠囊碰到畫面左右邊就往內推（點和線留在原地）
    const ZL_TITLE = ['E1 保護區', '山腳緩衝帶', 'E2 住宅・文教', 'E3 北安路'];
    const ZL_SUB = [['雞南山・2200K', '只留感應步道燈'], ['離山 50 m・琥珀光', '每盞 ≤ 35%・燈背向山'], ['3000K・每盞 ≤ 35%', '22:00 關招牌'], ['3000K・每盞 ≤ 70%', '23:00 關看板']];
    const ZL_LEN = [150, 96, 64, 128];
    const zlEl = el('div', 'dz'); zlEl.id = 'dz-zl';
    const zls = ZL_TITLE.map((t, z) => {
        const r = el('div', 'z', zlEl);
        const ln = el('div', 'ln', r); ln.style.height = `calc(${ZL_LEN[z]} * var(--u))`;
        el('div', 'dt', r);
        const pl = el('div', 'pl', r, `<b>${t}</b><span>${ZL_SUB[z][0]}</span><span>${ZL_SUB[z][1]}</span>`);
        return { r, pl, ln, len: ZL_LEN[z], dx: 0 };
    });
    function tickPlan(dt) {
        if (skyHide && Plan.Diagram) { Plan.Diagram = false; refresh(); }           // 規劃圖只在模型上看
        const mv = modeVisible() && !skyHide;
        if (mv && now() > modeNext) { modeNext = now() + 1; refreshMode(); }
        modeA = moveTo(modeA, mv ? 1 : 0, dt * 4);
        const a = skyHide ? 0 : Plan.DFade; zlEl.style.opacity = a;
        if (a <= 0.01) return;
        // 標籤不互相蓋住：從畫面最下面的分區開始放；碰到已經放好的，就把線拉長往上讓、或往旁邊挪（線還是接在標籤底下），挑動得最少的
        const sp = zoneScreen?.() || [], u = U(), placed = [], g = 12 * u, lo = 16 * u, hi = innerWidth - 16 * u, top = 16 * u;
        // 上方那顆、狀態膠囊、「?」也算「已經放好的」：標籤會讓開
        for (const e of [modeEl, chip, document.getElementById('dz-tbtn')]) { if (!e || +getComputedStyle(e).opacity < 0.3) continue; const r = e.getBoundingClientRect(); if (r.width) placed.push([r.left, r.top, r.right, r.bottom]); }
        const order = zls.map((L, z) => z).filter(z => { zls[z].r.style.display = sp[z] ? '' : 'none'; return sp[z]; }).sort((a, b) => sp[b][1] - sp[a][1]);
        for (const z of order) {
            const L = zls[z], p = sp[z], w = L.pl.offsetWidth, h = L.pl.offsetHeight, side = w / 2 - 28 * u; let best = null;
            for (const s of [0, -0.5, 0.5, -1, 1]) {
                const x0 = clamp(p[0] - w / 2 + s * side, lo, Math.max(lo, hi - w));
                for (const y1 of [p[1] - ZL_LEN[z] * u, ...placed.map(q => q[1] - g - 0.01), ...placed.map(q => q[3] + g + h + 0.01)]) {
                    if (y1 > p[1] - 40 * u) continue;
                    let hit = 0; for (const q of placed) hit += Math.max(0, Math.min(x0 + w, q[2] + g) - Math.max(x0, q[0] - g)) * Math.max(0, Math.min(y1, q[3] + g) - Math.max(y1 - h, q[1] - g));
                    const cost = hit * 50 / u + Math.max(0, top - (y1 - h)) * 40 + Math.abs(p[1] - ZL_LEN[z] * u - y1) + 0.6 * Math.abs(x0 + w / 2 - p[0]);
                    if (!best || cost < best[0] - 0.01) best = [cost, x0, y1];
                }
            }
            const [, x0, y1] = best; placed.push([x0, y1 - h, x0 + w, y1]);
            const len = (p[1] - y1) / u, dx = x0 - p[0], k = a < 0.05 ? 1 : Math.min(1, dt * 10);
            L.len += (len - L.len) * k; L.dx += (dx - L.dx) * k;
            L.r.style.transform = `translate(${p[0]}px, ${p[1]}px)`; L.r.style.zIndex = Math.max(0, Math.round(10000 - p[1]));
            L.ln.style.height = L.pl.style.bottom = `calc(${L.len} * var(--u))`;
            L.pl.style.transform = `translateX(${L.dx}px)`;
        }
    }

    // ---------------------------------------------------------------- 0.59／0.60 小地圖（「地圖」按鈕：模型畫面、街景都有）＋ 0.61 線條小人
    //   參考 Google 地圖：北朝上；只用點和線 —— 房子外框、雞南山邊界、模型邊界是線；你＝一個點＋兩條線夾出看的方向；框也只是一圈線
    //   點兩下：放大成大地圖（兩指縮放、單指拖移；網頁多一個：滑鼠滾輪縮放），再點兩下縮回小地圖
    //   小人（打開地圖時出現在螢幕上方正中間）：拖出來放到地圖上或模型上 → 跟在模型上點兩下一樣（進街景；已經在街景就走過去）
    const NX = 600, NY = 500, SPAN_STREET = 180, SPAN_AR = 700, SPAN_MIN = 40, SPAN_MAX = 900, PEG_LIFT = 110;
    const mapEl = el('div', 'dz'); mapEl.id = 'dz-map';
    el('div', 'fr', mapEl); const mapVw = el('div', 'vw', mapEl), mapCv = el('canvas', '', mapVw), mctx = mapCv.getContext('2d');
    const peg = el('div', 'dz'); peg.id = 'dz-peg';
    peg.innerHTML = `<div class="hit"></div><svg viewBox="-1 -1 2 2" preserveAspectRatio="none"><g transform="scale(1,-1)" fill="none" stroke="#fff" stroke-width=".15" stroke-linecap="round">
        <ellipse cx="0" cy=".72" rx=".24" ry=".24"/><path d="M0 .46 L0 -.22 M-.62 .02 L0 .3 L.62 .02 M-.42 -.94 L0 -.22 L.42 -.94"/></g></svg>`;
    const pegHit = peg.querySelector('.hit');
    let mapOn = false, mapBig = false, bigT = 0, mapA = 0, mapC = [300, 250], mapSpan = SPAN_STREET, mapImg = null, mapJob = null, mapKey = '';
    let pegId = null, pegXY = [0, 0], pegOver = false, pegHome = 1, pegPos = null, pegScale = 1;
    function ensureMap() {
        if (mapImg || mapJob || !mapPixels) return;
        mapJob = mapPixels().then(r => {
            if (!r) { mapJob = null; return; }
            const c = document.createElement('canvas'); c.width = r.w; c.height = r.h;
            const cx = c.getContext('2d'), id = cx.createImageData(r.w, r.h);
            for (let j = 0; j < r.h; j++) {                                  // 第 0 列＝南邊 → 畫在最下面（北朝上）
                const src = (r.h - 1 - j) * r.w, dst = j * r.w * 4;
                for (let i = 0; i < r.w; i++) { const o = dst + i * 4; id.data[o] = id.data[o + 1] = id.data[o + 2] = 255; id.data[o + 3] = r.a[src + i]; }
            }
            cx.putImageData(id, 0, 0); mapImg = c;
        }).catch(e => { console.warn('小地圖圖層失敗', e); mapJob = null; });
    }
    function layoutMap() {
        const pt = innerHeight > innerWidth, k = sm(bigT);
        const sw = pt ? 340 : 290, sh = pt ? 270 : 230, big = clamp(innerHeight / U() / 1080, 1, 1.5), bw = pt ? 960 : 1060 * big, bh = pt ? 960 : 640 * big;
        let w = sw + (bw - sw) * k, h = sh + (bh - sh) * k;
        const fitK = Math.min(1, (innerWidth / U() - 2 * M) / w); w *= fitK; h *= fitK;
        mapEl.style.width = `calc(${w} * var(--u))`; mapEl.style.height = `calc(${h} * var(--u))`; mapEl.style.marginLeft = `calc(${-w / 2} * var(--u))`;
        mapEl.style.bottom = `calc(${(M + DH + GAP) + (60 - (M + DH + GAP)) * sm(dockHT)} * var(--u) + env(safe-area-inset-bottom))`;   // 貼在按鈕列正上方；按鈕列收起來就往下
        return [(w - 16) * U(), (h - 16) * U()];                               // 裡面看得到地圖的那塊（CSS 像素）
    }
    const vwRect = () => mapVw.getBoundingClientRect();
    const inMap = (x, y) => { const r = vwRect(); return mapA > 0.5 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
    const toReal = (x, y) => { const r = vwRect(), k = mapSpan / Math.max(r.width, 1); return [mapC[0] + (x - r.left - r.width / 2) * k, mapC[1] - (y - r.top - r.height / 2) * k]; };
    const clampMap = () => { mapC = [clamp(mapC[0], -50, NX + 50), clamp(mapC[1], -50, NY + 50)]; };
    // 手勢：點兩下放大／縮回；大地圖：一指拖移、兩指縮放
    const MP = new Map(); let tapT = -9, tapXY = [0, 0], down = null, pinch = null, hap = 0;
    mapEl.addEventListener('pointerdown', e => {
        if (mapA < 0.5 || tut.on) return;
        mapEl.setPointerCapture(e.pointerId); MP.set(e.pointerId, [e.clientX, e.clientY]);
        if (MP.size === 1) down = { t: now(), x: e.clientX, y: e.clientY, moved: 0 };
        else if (MP.size === 2 && mapBig) { const a = [...MP.values()]; pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]), span: mapSpan, mid: [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2], c: mapC.slice() }; hap = 0; H.touch(); }
    });
    mapEl.addEventListener('pointermove', e => {
        if (!MP.has(e.pointerId)) return;
        const prev = MP.get(e.pointerId); MP.set(e.pointerId, [e.clientX, e.clientY]);
        if (pinch && MP.size === 2) {
            const a = [...MP.values()], d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]), r = vwRect(), w = Math.max(r.width, 1);
            const span = clamp(pinch.span * pinch.d / Math.max(d, 1), SPAN_MIN, SPAN_MAX), mid = [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2];
            const lx = p => [p[0] - r.left - r.width / 2, -(p[1] - r.top - r.height / 2)];
            const m0 = lx(pinch.mid), m1 = lx(mid);
            mapC = [pinch.c[0] + m0[0] * pinch.span / w - m1[0] * span / w, pinch.c[1] + m0[1] * pinch.span / w - m1[1] * span / w];
            hap += Math.abs(Math.log(span / mapSpan)); if (hap > 0.12) { hap = 0; H.tick(); }   // 縮放：每一格喀一下
            mapSpan = span; clampMap(); return;
        }
        if (!down) return;
        const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; down.moved += Math.hypot(dx, dy) / U();
        if (mapBig && MP.size === 1) {
            const k = mapSpan / Math.max(vwRect().width, 1); mapC = [mapC[0] - dx * k, mapC[1] + dy * k]; clampMap();
            hap += Math.hypot(dx, dy) / U(); if (hap > 140) { hap = 0; H.tick(); }   // 拖移：每一段喀一下
        }
    });
    const mapUp = e => {
        if (!MP.has(e.pointerId)) return;
        MP.delete(e.pointerId); if (MP.size < 2) pinch = null;
        if (MP.size > 0 || !down) return;
        const t = now();
        if (e.type === 'pointerup' && down.moved < 25 && t - down.t < 0.35) {
            if (t - tapT < 0.45 && Math.hypot(e.clientX - tapXY[0], e.clientY - tapXY[1]) / U() < 90) { tapT = -9; mapBig = !mapBig; if (mapBig) H.heavy(); else H.double(); }
            else { tapT = t; tapXY = [e.clientX, e.clientY]; H.tap(); }
        }
        down = null;
    };
    mapEl.addEventListener('pointerup', mapUp); mapEl.addEventListener('pointercancel', mapUp);
    mapEl.addEventListener('wheel', e => {                                     // 網頁：滑鼠滾輪縮放（大地圖）
        e.preventDefault(); if (!mapBig) return;
        const span = clamp(mapSpan * Math.exp(e.deltaY * 0.0015), SPAN_MIN, SPAN_MAX), r = vwRect(), w = Math.max(r.width, 1);
        const m = [e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)];
        mapC = [mapC[0] + m[0] * (mapSpan - span) / w, mapC[1] + m[1] * (mapSpan - span) / w]; mapSpan = span; clampMap();
    }, { passive: false });
    // 小人：抓起來、拖著走（腳在手指上方一點）、放下
    pegHit.addEventListener('pointerdown', e => {
        if (mapA < 0.5 || tut.on || pegId !== null) return;
        pegHit.setPointerCapture(e.pointerId); pegId = e.pointerId; pegXY = [e.clientX, e.clientY]; pegOver = true; H.touch();
    });
    pegHit.addEventListener('pointermove', e => {
        if (e.pointerId !== pegId) return;
        pegXY = [e.clientX, e.clientY];
        const over = inMap(e.clientX, e.clientY - PEG_LIFT * U());
        if (over !== pegOver) { pegOver = over; H.tick(); }                    // 拖進／拖出地圖：喀一下
    });
    const pegUp = (e, ok) => {
        if (e.pointerId !== pegId) return;
        pegId = null; pegHome = 0;
        if (!ok) return;
        const fx = e.clientX, fy = e.clientY - PEG_LIFT * U();
        if (inMap(fx, fy)) { const r = toReal(fx, fy); onPegDrop?.({ map: true, x: r[0], z: r[1] }); }
        else onPegDrop?.({ map: false, px: fx, py: fy });
    };
    pegHit.addEventListener('pointerup', e => pegUp(e, true)); pegHit.addEventListener('pointercancel', e => pegUp(e, false));
    function tickMap(dt) {
        const tableMode = !skyHide, pose = mapPose?.() || null;
        const show = mapOn && !open && document.body.dataset.mode !== 'start';
        if (!show && mapBig) mapBig = false;
        if (show) ensureMap();
        mapA = moveTo(mapA, show ? 1 : 0, dt * 5);
        mapEl.style.opacity = mapA; mapEl.style.pointerEvents = mapA > 0.5 ? 'auto' : 'none';
        mapEl.style.transform = `scale(${0.96 + 0.04 * mapA})`;
        bigT = moveTo(bigT, mapBig ? 1 : 0, dt / 0.28);
        const [cw, ch] = layoutMap();
        if (!mapBig) { mapSpan = tableMode ? SPAN_AR : SPAN_STREET; if (tableMode) mapC = [NX / 2, NY / 2]; else if (pose) mapC = [pose.x, pose.z]; }   // 小地圖：街景跟著你、模型畫面看整塊模型
        // 小人：平常在螢幕上方正中間；拖著時跟著手指
        const u = U(), slot = [innerWidth / 2, (330 * u) + saTop];
        if (pegId !== null) { pegPos = [pegXY[0], pegXY[1] - PEG_LIFT * u]; pegScale = 1.15; peg.style.opacity = 1; }
        else {
            pegHome = moveTo(pegHome, 1, dt / 0.25);
            if (!pegPos) pegPos = slot.slice();
            const k = sm(pegHome); pegPos = [pegPos[0] + (slot[0] - pegPos[0]) * k, pegPos[1] + (slot[1] - pegPos[1]) * k];
            pegScale += (1 - pegScale) * 0.3; peg.style.opacity = mapA;
        }
        peg.style.transform = `translate(${pegPos[0] - 42 * u}px, ${pegPos[1] - 124 * u}px) scale(${pegScale})`;
        peg.style.pointerEvents = +peg.style.opacity > 0.5 ? 'auto' : 'none';
        if (mapA <= 0) return;
        const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(cw * dpr), Hh = Math.round(ch * dpr);
        const key = [W, Hh, mapC[0], mapC[1], mapSpan, u, mapImg ? 1 : 0, pose ? pose.x + ',' + pose.z + ',' + pose.head : ''].join('|');
        if (key === mapKey) return;                                            // 位置、方向、大小都沒變就不用重畫
        mapKey = key;
        if (mapCv.width !== W || mapCv.height !== Hh) { mapCv.width = W; mapCv.height = Hh; }
        mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.clearRect(0, 0, W, Hh);
        const wm = mapSpan, hm = Hh * mapSpan / Math.max(W, 1), px = W / wm;
        if (mapImg) {
            mctx.imageSmoothingEnabled = true;
            const sx = (mapC[0] - wm / 2) * 2, sy = (NY - (mapC[1] + hm / 2)) * 2;
            // 來源框超出圖的部分先裁掉（瀏覽器各家處理不一樣），目的地照比例跟著裁
            const x0 = Math.max(sx, 0), y0 = Math.max(sy, 0), x1 = Math.min(sx + wm * 2, mapImg.width), y1 = Math.min(sy + hm * 2, mapImg.height);
            if (x1 > x0 && y1 > y0) mctx.drawImage(mapImg, x0, y0, x1 - x0, y1 - y0, (x0 - sx) / 2 * px, (y0 - sy) / 2 * px, (x1 - x0) / 2 * px, (y1 - y0) / 2 * px);
        }
        if (pose) {   // 你在這裡：一個點＋兩條線夾出看的方向
            const x = W / 2 + (pose.x - mapC[0]) * px, y = Hh / 2 - (pose.z - mapC[1]) * px, s = u * dpr;
            mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(x, y, 6 * s, 0, Math.PI * 2); mctx.fill();
            mctx.strokeStyle = '#fff'; mctx.lineWidth = 2 * s; mctx.beginPath();
            for (const da of [-28, 28]) { const a = (pose.head + da) * Math.PI / 180; mctx.moveTo(x, y); mctx.lineTo(x + Math.sin(a) * 40 * s, y - Math.cos(a) * 40 * s); }
            mctx.stroke();
        }
    }

    // ---------------------------------------------------------------- 0.62–0.64 教學「?」
    const tut = makeTutorial({ el, H, onOpen: () => close() });

    // ---------------------------------------------------------------- 每幀
    let lastT = now();
    function update() {
        requestAnimationFrame(update);
        const t = now(), dt = Math.min(t - lastT, 0.1); lastT = t;
        tickDesign();
        toastA = moveTo(toastA, t < toastUntil ? 1 : 0, dt * (t < toastUntil ? 10 : 3)); toastEl.style.opacity = toastA;
        if (open && t - lastTouch > 12) close();                              // 放著不動就自己收起
        if (chipHideAt > 0 && t > chipHideAt) { chip.classList.remove('on'); chipHideAt = -1; }
        if (dockSky !== skyHide) { dockSky = skyHide; layout(); }
        if (innerWidth + 'x' + innerHeight !== lastSize) { layout(); skyLayout(); }   // 轉向、或視窗大小變了（分割畫面、摺疊機、電腦拉視窗）都重排
        dockA = moveTo(dockA, open || t - lastTouch < 5 ? 1 : 0.6, dt * 2.5);   // 沒在操作時按鈕列變淡
        chipA = moveTo(chipA, skyHide ? 0 : 1, dt * 4);
        tickPlan(dt); tickFold(dt); tut.tick(dt, skyHide);
        skyA = moveTo(skyA, skyHide ? 1 : 0, dt / 0.6);
        tickMap(dt);
        for (const g of groups) {
            const on = g === open;
            if (g.bounce > 0) g.bounce = Math.max(0, g.bounce - dt * 5);
            g.cap.style.transform = `scale(${1 - 0.08 * Math.sin(g.bounce * Math.PI)})`;
            if (!g.card) continue;
            g.alpha = moveTo(g.alpha, on ? 1 : 0, dt * 7);
            g.card.style.opacity = g.alpha;
            g.card.style.transform = `translateX(-50%) scale(${0.94 + 0.06 * g.alpha})`;
            g.card.style.pointerEvents = on ? 'auto' : 'none';
            if (!on && g.alpha <= 0 && g.card.style.display !== 'none') g.card.style.display = 'none';
        }
        if (!D.dragging) {   // 彈簧：會稍微衝過頭再回來
            const d = Math.min(dt, 0.05);
            D.vel += (D.target - D.open) * 260 * d; D.vel *= Math.exp(-19 * d); D.open += D.vel * d;
            if (Math.abs(D.target - D.open) < 0.0005 && Math.abs(D.vel) < 0.01) { D.open = D.target; D.vel = 0; }
        }
        drawerLayout();
    }
    addEventListener('pointerdown', () => { lastTouch = now(); }, true);
    addEventListener('pagehide', () => save());
    {   // env(safe-area-inset-top) 的像素值（抽屜位置用 JS 算，要知道這個數）
        const probe = el('div', 'dz'); probe.style.cssText = 'top:0;left:0;height:env(safe-area-inset-top);width:0;visibility:hidden;pointer-events:none';
        saTop = probe.offsetHeight; addEventListener('resize', () => { saTop = probe.offsetHeight; });
    }
    layout(); skyLayout(); refresh(); buildTracks();
    requestAnimationFrame(update);

    return {
        load, save, close, toast, setStatus, refresh, tut,
        get dockFold() { return sm(dockHT); },
        get open() { return !!open; },
        set skyHide(v) { skyHide = !!v; },
        // 街景：說明框的內容（HTML）、刻度尺／指北針每幀、進場（刻度尺從中間往兩邊展開）
        setInfo(html) { if (info.innerHTML !== html) info.innerHTML = html; },
        enterStreet(fromTable) { streetFromTable = !!fromTable; T.intro = 0; T.has = false; D.open = D.target = D.vel = 0; skyLayout(); },   // 說明框一開始收著
        tick(heading, dt) { tapeTick(heading, dt); },
        set gyroOn(v) { gyro.classList.toggle('on', !!v); },
    };
}
