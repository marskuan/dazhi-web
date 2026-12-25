// App 的介面搬到網頁：Unity 版 DzControlUI（0.42 極簡～0.64）、DzCompass（刻度尺、指北針）、DzDrawer（說明框抽屜）
//   0.62 收起成一條線（DzTutorial 的收起部分）；0.62–0.64 教學「?」在 tutorial.js
//   尺寸單位跟 App 一樣：畫面短邊＝1080（CSS 變數 --u＝短邊 ÷ 1080 個 CSS 像素），手機上看起來跟 App 一樣大
//     0.68：有上下限 —— 窄的手機（384、360）最小的字還是 11 px，電腦上也不會整個放大（內文到 19 px 為止）
//   0.69 重排：下面平常只有一排，按任何一顆才展開其餘的；「?」永遠在左上角；一種底色、一個重點色、整套線條圖示（icons.js）
//   顏色、位置、字級都照 App 原始碼的數字；只有兩個地方是網頁才有的：
//     1. 提示（toast）：App 固定 420 寬、1 秒；網頁有比較長的下載提示，所以寬度跟著字、時間照呼叫的人給的
//     2. 街景說明框多一行「星空：NASA Scientific Visualization Studio」（網頁是公開的，要標出處）
import { Real } from './real.js';
import { prm, Paint, PaintC, PaintCol } from './sky.js';
import { tablePrm, applyTableParams, applyStyle, Modes, roundToInt } from './table.js';
import { makeTutorial, U, drawMan } from './tutorial.js';
import { MAN_FPS, manLines, STAND, heldPose, newWalk, stepWalk, walkPose, newJump, stepJump, jumpPose, JUMP_UP, JUMP_END } from './man.js';
import { makeMap3D, view3D, toGround, toScreen, BALL_R } from './map3d.js';
import { Plan } from './plan.js';
import { UMIN, UMAX } from './tutorial.js';
import { icon } from './icons.js';
import { show } from './demo.js';

const LOOK_VER = 2, OLD_DEF = { glow: 0.37, glowR: 2.4, line: 0.29 };      // 2＝12-25 換成截圖的確切數字：之前存的如果還是上一版的預設（沒動過），就跟著換；自己調過的不動
const PREF_VER = 7;
const f = Math.fround;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const clamp01 = x => clamp(x, 0, 1);
const inv = (a, b, v) => a === b ? 0 : clamp01((v - a) / (b - a));
const moveTo = (c, t, d) => Math.abs(t - c) <= d ? t : c + Math.sign(t - c) * d;
const pct = v => roundToInt(f(f(v) * 100)) + '%';
const mulf = v => f(v).toFixed(1) + '×';
const now = () => performance.now() / 1000;

// ---- 顏色：一種底（純黑、不透明）、兩種字（主要、次要）、一個重點色；沒有純白（深底上會暈開）
//   重點色只給「打開的」和「正在調的」；返回、問號、標題都是白的。灰底＝選到的那一格。紅色只給「北」和出錯、綠點只給「已對準」
//   對黑底的對比：主要字 19.3、次要字 8.2、重點色 11.9、灰底 3.5、沒亮的圓環和軌道 3.0（圖形至少要 3，字至少要 4.5）
//   教學插圖的底是深灰 rgb(28,28,30)（tutorial.js）：跟外框的黑分開，才看得出那是一張圖
export const ACC = 'rgb(255,179,107)';                  // (1, 0.70, 0.42)
const C = { s: 'rgb(0,0,0)', line: 'rgb(58,58,60)', tile: 'rgb(99,99,102)', t: 'rgb(245,245,247)', d: 'rgb(161,161,166)', off: 'rgb(89,89,91)' };
const RED = 'rgb(255,84,77)', GREEN = 'rgb(115,242,140)';   // 指北（1, 0.33, 0.30）

// 手機震動（DzHaptic）：網頁只有 Android 的 Chrome 有
//   0.80 全部加長：手機的馬達轉起來要十幾毫秒，原本 4–22 毫秒的，A22 上幾乎沒感覺。輕的不會蓋掉還在震的重的（同一下碰到兩件事的時候）
//   touch 碰到、tick 滑桿一格、tap 按鈕、swipe 在畫面上滑（短、重）、double 關掉／收起、heavy 打開／到了
let hzT = 0, hzP = 0, hzN = 0; const buzz = (ms, w) => { hzN++; const t = now(); if (t < hzT && w < hzP) return; hzT = t + (ms.length ? ms.reduce((a, b) => a + b, 0) : ms) / 1000; hzP = w; navigator.vibrate?.(ms); };
export const H = { touch() { buzz(12, 0); }, tick() { buzz(16, 1); }, tap() { buzz(30, 2); }, swipe() { buzz(42, 3); }, double() { buzz([30, 60, 30], 4); }, heavy() { buzz(60, 5); } };
// 保底：按了任何一顆按鈕、碰了介面上任何一塊，自己沒有震的，這裡補一下 → 每一下都有感覺，以後新加的按鈕也不會漏
for (const [n, q, f] of [['click', 'button, [role=button], #dz-dial, #load', () => H.tap()], ['pointerdown', '.dz:not(button):not(#dz-dial)', () => H.touch()]]) addEventListener(n, e => { const t = e.target.closest?.(q); if (!t || (n === 'pointerdown' && e.target.closest('button, [role=button], #dz-dial')) || (t.id === 'load' && !t.onclick)) return; const k = hzN; setTimeout(() => { if (hzN === k) f(); }, 0); }, true);
// 在介面上滑（手指下面是「預設」、卡片的空白、任何一塊）：滑了一段還沒有任何一下，補重重的一下。滑桿自己一格一格震；說明框放開時自己會震
{   let id = -1, x = 0, y = 0, k = 0; const off = e => { if (e.pointerId === id) id = -1; };
    addEventListener('pointerdown', e => { if (!e.isPrimary) return; id = e.target.closest?.('.dz') && !e.target.closest('#dz-hit') ? e.pointerId : -1; x = e.clientX; y = e.clientY; setTimeout(() => { k = hzN; }, 0); }, true);
    addEventListener('pointermove', e => { if (e.pointerId !== id || Math.hypot(e.clientX - x, e.clientY - y) < Math.min(innerWidth, innerHeight) / 12) return; id = -1; setTimeout(() => { if (hzN === k) H.swipe(); }, 0); }, true);
    addEventListener('pointerup', off, true); addEventListener('pointercancel', off, true); }
// 在畫面上滑：真的滑起來的那一刻一下，之後每滑一段一下（step＝幾個 u），兩下至少隔 0.17 秒，才是一下一下、不是一直嗡
export function makeSwipe(step = 170) { let d = -1, at = -9; const hit = () => { const t = now(); if (t - at < 0.17) return false; at = t; H.swipe(); return true; }; return { begin() { d = -1; }, move(dist) { if (d < 0) { hit(); d = 0; } d += dist; if (d > step && hit()) d = 0; }, hit }; }

// ---- 滑桿的預覽色（DzControlUI.Grade／Disp／TrackColor）
const LAMP = [1, 0.70, 0.42];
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
    const v = p.min + (p.max - p.min) * t, tp = prm.temp, hu = prm.hue, sa = prm.sat, HOME = PaintC(LAMP, 0, Paint.aim());      // 換過顏色：從換好的顏色開始算
    switch (p.track) {
        case 1: { const a = [0.35, 0.35, 0.357], b = disp(grade(HOME, tp, hu, sa)), s = Math.sqrt(t); return css(a.map((x, i) => x + (b[i] - x) * s)); }
        case 2: return css(disp(grade(HOME, v, hu, sa)));
        case 3: return css(disp(grade(HOME, tp, hu, v)));
        case 4: return css(disp(grade(PaintCol(100000 + Math.min(v, 359.99)), tp, 0, sa)));      // 色相：推到那裡，整體就是那個顏色
    }
    return ACC;
}

// ---- 版面的數字（u＝短邊 ÷ 1080；412 寬的手機上 1u＝0.38 px，21u＝8 px）
//   字級五種：T1 29＝11 px 數值、小字　T2 32＝12 px 按鈕和滑桿的名稱　T3 36＝14 px 內文、按鈕　T4 42＝16 px 小標　T5 58＝22 px 大標、大數字
//   間距：框外面全部是 M＝42（16 px）—— 離畫面邊、框和框之間、框裡看得到的東西離框邊都一樣；框裡面一組一組的字之間是它的一半 G＝21（8 px）
//   行高＝字級＋16（每一行看得到的空都一樣大，約 6.5 px），取整數像素，不然瀏覽器會把行距排成 17／16／17
//   上面一排（?、回到模型、標題、刻度尺、指北針）都是 HT＝84（32 px）高，圓角 42；好按的範圍往外多 16 → 116（44 px）。其他外框的圓角 R＝58
//   下面：圓環 88，左右每一個空（框邊到圓環、圓環到圓環）都一樣大 → 5 顆剛好是畫面寬減兩邊的 M；圓環裡的圖示 55；所有圖示都用 55，線才會一樣粗
//   對齊：一兩行的短字置中；三行以上、名稱＋說明靠左；數值靠右。滑桿照 Adobe Fonts 的「文字大小」：名稱左上、數值右上、軌道在下面整條
const M = 42, G = 21, HT = 84, TCH = 116, DK = HT / 116, R = 58;
const GOH = 40;                                                              // 往前走的「︿」多高（寬 140）
const MW = 235, MH = 141, MR = 44;                                           // 小的平面圖：照 Google 地圖左下角那張縮圖的比例（畫面寬的 21.8%、5：3、大圓角）
const CELL = 181, RING = 88, ICO = 55, PADY = 42, CH = 180 + PADY;            // 一排＝圓環 88＋名稱＋數值，看得到的高度 180；CH＝兩排之間的距離
const H_TAB = 116, H_MODE = 92, H_BARE = 118, H_ROW = 144, VPAD = 12, KNOB = 17;   // 滑桿卡：名稱的上緣、圓鈕的下緣、左右都離框 M
const R1 = ['亮度', '原貌', '我的設計', '規劃圖', '顏色', '地圖'], R2 = ['大小', '特效', '顏色', '隨機', '動態', '說明'];   // 第一排（平常看得到的）、展開才有的

// 行高（l1～l5、教學內文 lb）、按鈕裡名稱和數值的位置（nt、vt）
const LH = f => Object.entries({ l1: 45, l2: 48, l3: 52, l4: 58, l5: 74, lb: 57.5, nt: RING + 8, vt: RING + 56 }).map(([k, v]) => `--${k}: ${f(v)};`).join(' ');

const CSS = `
:root { --u: clamp(${UMIN}px, calc(min(100vw, 100vh) / 1080), ${UMAX}px); --t1: calc(29 * var(--u)); --t2: calc(32 * var(--u)); --t3: calc(36 * var(--u)); --t4: calc(42 * var(--u)); --t5: calc(58 * var(--u)); --dh: ${PADY + CH};
  ${LH(v => `calc(${v} * var(--u))`)} }
@supports (width: round(1.5px, 1px)) { :root { ${LH(v => `round(calc(${v} * var(--u)), 1px)`)} } }
.dz, .dz * { box-sizing: border-box; }
.dz { position: fixed; font-family: "Source Han Sans TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif; color: ${C.t}; -webkit-user-select: none; user-select: none; touch-action: none; text-spacing-trim: trim-start; text-autospace: normal; }
/* 所有的框都是同一種：純黑、一圈細線、沒有陰影 */
.dz-panel { background: ${C.s}; border: 0; box-shadow: inset 0 0 0 1px ${C.line}; border-radius: calc(${R} * var(--u)); }
#dz-dock { left: 50%; bottom: calc(${M} * var(--u) + env(safe-area-inset-bottom)); height: calc(var(--dh) * var(--u)); z-index: 42; transform: translateX(-50%); touch-action: none; overflow: hidden; }
.dz-btn { position: absolute; height: calc(${CH} * var(--u)); padding: 0; border: 0; background: none; cursor: pointer; color: inherit; font: inherit; }
.dz-cap { position: absolute; left: 50%; top: 0; width: calc(${RING} * var(--u)); height: calc(${RING} * var(--u)); margin-left: calc(${-RING / 2} * var(--u)); }
.dz-cap .rg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.dz-cap .bg { fill: none; stroke: ${C.off}; stroke-width: 3; }
.dz-cap .lit { fill: none; stroke: ${C.t}; stroke-width: 4; stroke-linecap: round; }
.dz-ic { display: block; width: calc(${ICO} * var(--u)); height: calc(${ICO} * var(--u)); flex: none; }
.dz-cap .dz-ic { position: absolute; left: 50%; top: 50%; margin: calc(${-ICO / 2} * var(--u)) 0 0 calc(${-ICO / 2} * var(--u)); }
/* 正在調的：整圈亮起來。開著的開關：整個圓填滿、圖示變黑。兩種都不只靠顏色分（一個是亮的外框、一個是實心） */
.dz-btn.on b, .dz-btn.on .dz-ic { color: ${ACC}; }
.dz-btn.on .bg { stroke: ${ACC}; stroke-width: 4; }
.dz-btn.on .lit { visibility: hidden; }
.dz-btn.on.tg .bg { fill: ${ACC}; }
.dz-btn.on.tg .dz-ic { color: ${C.s}; }
.dz-btn b { position: absolute; left: 0; right: 0; top: var(--nt); line-height: var(--l2); font-size: var(--t2); font-weight: 400; text-align: center; white-space: nowrap; }
.dz-btn i { position: absolute; left: 0; right: 0; top: var(--vt); line-height: var(--l1); font-size: var(--t1); font-style: normal; color: ${C.d}; text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-card { left: 50%; bottom: calc((${2 * M} + var(--dh)) * var(--u) + env(safe-area-inset-bottom)); z-index: 43; display: none; transform-origin: 50% 100%; }
.dz-row { position: absolute; left: 0; right: 0; }
.dz-name { position: absolute; left: calc(${M} * var(--u)); top: 0; line-height: var(--l2); font-size: var(--t2); white-space: nowrap; }
.dz-val { position: absolute; right: calc(${M} * var(--u)); top: 0; line-height: var(--l2); text-align: right; font-size: var(--t2); white-space: nowrap; font-variant-numeric: tabular-nums; }
.dz-def { position: absolute; right: calc(${M + 109} * var(--u)); top: calc(-14 * var(--u)); width: calc(116 * var(--u)); height: calc(76 * var(--u)); border: 0; z-index: 1; background: none; color: ${C.d}; font: inherit; font-size: var(--t2); text-align: center; cursor: pointer; padding: 0; }
.dz-row.bare .dz-def { right: calc(${M - 24} * var(--u)); top: 0; height: 100%; text-align: right; padding-right: calc(24 * var(--u)); }
.dz-sl { position: absolute; touch-action: none; cursor: pointer; }
.dz-sl::before { content: ''; position: absolute; inset: 0 calc(${-KNOB} * var(--u)); }
.dz-tr { position: absolute; left: calc(${-KNOB} * var(--u)); right: calc(${-KNOB} * var(--u)); top: 50%; transform: translateY(-50%); background: ${C.off}; }
.dz-fi { position: absolute; left: 0; top: 0; bottom: 0; background: ${C.t}; }
.dz-tk { position: absolute; top: calc(50% + 14 * var(--u)); width: calc(4 * var(--u)); height: calc(4 * var(--u)); margin: calc(-2 * var(--u)) 0 0 calc(-2 * var(--u)); border-radius: 50%; background: ${C.d}; }
.dz-th { position: absolute; top: 50%; width: calc(40 * var(--u)); height: calc(40 * var(--u)); margin: calc(-20 * var(--u)) 0 0 calc(-20 * var(--u)); border-radius: 50%; background: ${C.t}; border: calc(3 * var(--u)) solid ${C.s}; background-clip: padding-box; }
/* 分頁（大小、特效）和六種動態：選到的都是同一種灰底 */
.dz-tabs, .dz-modes { position: absolute; display: flex; left: calc(12 * var(--u)); right: calc(12 * var(--u)); gap: calc(6 * var(--u)); }
.dz-tabs, .dz-modes { top: 1px; bottom: -1px; }                       /* 卡片的框線佔 1 px：灰底離上面才會跟左右一樣寬 */
.dz-tab, .dz-mode { flex: 1; margin: 0; border: 0; background: none; color: ${C.d}; font: inherit; font-size: var(--t2); cursor: pointer; position: relative; padding: 0; border-radius: calc(${R - 12} * var(--u)); }
.dz-tab.on, .dz-mode.on { background: ${C.tile}; color: ${C.t}; }
.dz-tab b { position: absolute; left: 0; right: 0; top: calc(12 * var(--u)); line-height: var(--l2); font-weight: 400; white-space: nowrap; }
.dz-tab i { position: absolute; left: 0; right: 0; top: calc(60 * var(--u)); line-height: var(--l1); font-size: var(--t1); font-style: normal; white-space: nowrap; font-variant-numeric: tabular-nums; }
/* 上面一排：狀態、標題都跟「?」一樣高、一樣的上緣，放正中間（位置由 fitTop 算：太寬會碰到「?」時往右讓） */
#dz-chip, #dz-mode { left: 50%; top: calc(${M} * var(--u) + env(safe-area-inset-top)); height: calc(${HT} * var(--u)); padding: 0 calc(${M} * var(--u)); z-index: 41; touch-action: none; white-space: nowrap; }
#dz-chip { transform: translateX(-50%); display: none; align-items: center; gap: calc(${G} * var(--u)); }
#dz-chip.on { display: flex; }
#dz-chip i { width: calc(14 * var(--u)); height: calc(14 * var(--u)); border-radius: 50%; flex: none; }
#dz-chip span { font-size: var(--t2); }
/* 0.72 直接畫在畫面上的白線（收起的線、刻度尺、指北針、地圖、小人、往前走的箭頭）都是純白，不要黑色外框 */
.dz-pad::after { content: ''; position: absolute; inset: calc(-16 * var(--u)); }
/* 0.62 收起：只留一條線；好點的範圍比線大很多 */
.dz-fold { left: 50%; width: calc(320 * var(--u)); height: calc(116 * var(--u)); margin-left: calc(-160 * var(--u)); z-index: 42; touch-action: none; opacity: 0; pointer-events: none; }
.dz-fold::after { content: ''; position: absolute; left: 50%; top: 50%; border-radius: 99px; transform: translate(-50%, -50%); width: calc(140 * var(--u)); height: calc(6 * var(--u)); background: ${C.t}; }
#dz-dline { bottom: calc(-36 * var(--u) + env(safe-area-inset-bottom)); }
#dz-tline2 { top: calc(-36 * var(--u) + env(safe-area-inset-top)); }
/* 0.72 四邊都能收：上面那一組（?、回到模型、刻度尺、指北針）一起往上滑走；左右的地圖收起來留一條直的線，跟說明框那條一樣 */
.dz-top { translate: 0 calc(var(--tf, 0) * (-400 * var(--u) - env(safe-area-inset-top))); touch-action: none; }
#dz-rline, #dz-lline { top: 0; width: calc(120 * var(--u)); height: calc(200 * var(--u)); z-index: 37; touch-action: none; opacity: 0; pointer-events: none; }
#dz-rline { right: env(safe-area-inset-right); }
#dz-lline { left: env(safe-area-inset-left); }
#dz-rline i, #dz-lline i { position: absolute; right: calc(12 * var(--u)); top: 50%; width: calc(6 * var(--u)); height: calc(96 * var(--u)); margin-top: calc(-48 * var(--u)); border-radius: calc(3 * var(--u)); background: ${C.t}; }
#dz-lline i { right: auto; left: calc(12 * var(--u)); }
/* 0.72 往前走：按鈕列正上方一條扁扁的「︿」，跟收起的線一樣粗（6）、一樣寬（140），慢慢一亮一暗；學會點兩下往前走之後就不再出現 */
#dz-go { left: 50%; bottom: calc((${2 * M} + var(--dh)) * var(--u) + env(safe-area-inset-bottom)); width: calc(160 * var(--u)); height: calc(${TCH} * var(--u)); margin-left: calc(-80 * var(--u)); padding: 0; border: 0; background: none; cursor: pointer; z-index: 40; opacity: 0; pointer-events: none; touch-action: none; }
#dz-go svg { position: absolute; left: 50%; bottom: 0; width: calc(140 * var(--u)); height: calc(${GOH} * var(--u)); margin-left: calc(-70 * var(--u)); overflow: visible; animation: dz-blink 1.2s ease-in-out infinite; }
@keyframes dz-blink { 0%, 100% { opacity: 1; } 50% { opacity: .15; } }
/* 提示：只在標點後面換行（不會把「點兩下」拆成兩行），兩行差不多長 */
#dz-toast { left: 50%; top: 50%; width: max-content; min-width: calc(420 * var(--u)); max-width: min(92vw, calc(760 * var(--u))); min-height: calc(${TCH} * var(--u)); transform: translate(-50%, -50%); padding: calc(32 * var(--u)) calc(${M} * var(--u));
  display: flex; align-items: center; justify-content: center; text-align: center; font-size: var(--t3); line-height: var(--l3); word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; opacity: 0; pointer-events: none; z-index: 45; }
/* 街景：上面第一排＝?、刻度尺、指北針；第二排＝回到模型；再下面是說明框（抽屜） */
.dz-sky { opacity: 0; pointer-events: none; transition: opacity .6s; }
body[data-mode=street] .dz-sky, body.dz-demo[data-mode=table] #dz-dial { opacity: 1; pointer-events: auto; }      /* DEMO 開著回到模型：指南針留著，才按得到它來停 */
#dz-info { transition: none; left: 0; top: 0; padding: calc(${M - 9} * var(--u)) calc(${M} * var(--u)); z-index: 36; pointer-events: none !important; text-align: left; font-size: var(--t2); line-height: var(--l2); color: ${C.d}; }
#dz-info .h { display: block; font-weight: 700; font-size: var(--t4); line-height: var(--l4); color: ${C.t}; word-break: keep-all; overflow-wrap: anywhere; }
/* 三個數字一樣寬、大小分明：數字 22 px、說明 11 px */
#dz-info .n { display: flex; margin: calc(8 * var(--u)) 0 calc(${G} * var(--u)); text-autospace: no-autospace; }
#dz-info .n div { flex: 1; font-size: var(--t1); line-height: var(--l1); }
#dz-info .n b { display: block; font-size: var(--t5); font-weight: 700; line-height: var(--l5); color: ${C.t}; font-variant-numeric: tabular-nums; }
#dz-info .n b small { font-size: var(--t2); line-height: 1; font-weight: 400; margin-left: .3em; }
/* 出處：名稱一欄、內容一欄，兩欄各自對齊，不用冒號 */
#dz-info dl { display: grid; grid-template-columns: max-content 1fr; column-gap: calc(${G} * var(--u)); margin: 0; padding-top: calc(${G} * var(--u)); border-top: 1px solid ${C.line}; font-size: var(--t1); line-height: var(--l1); }
#dz-info dt, #dz-info dd { margin: 0; }
#dz-info dd { color: ${C.t}; word-break: keep-all; overflow-wrap: anywhere; }
#dz-info .d { display: block; }
/* 橫拿：地名和時間同一行；下面數字在左、出處在右，中間一條直線（兩邊各留 42）→ 矮很多，不會壓到按鈕列 */
#dz-info.side { display: grid; grid-template-columns: max-content 1fr; width: max-content; max-width: min(calc(100vw - ${2 * M} * var(--u) - env(safe-area-inset-left) - env(safe-area-inset-right)), clamp(1470 * var(--u), 71vw, 1710 * var(--u))); }
#dz-info.side .hd { grid-column: 1 / 3; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 calc(${G} * var(--u)); white-space: nowrap; }
#dz-info.side .n { margin: calc(${G} * var(--u)) 0 0; align-self: center; gap: calc(${M} * var(--u)); }
#dz-info.side .n div { flex: none; }
#dz-info.side dl { margin: calc(${G} * var(--u)) 0 0 calc(${M} * var(--u)); padding: 0 0 0 calc(${M} * var(--u)); border: 0; border-left: 1px solid ${C.line}; align-content: center; }
#dz-hit { left: 0; top: 0; z-index: 37; touch-action: none; }
#dz-line { position: absolute; left: calc(12 * var(--u)); width: calc(6 * var(--u)); height: calc(96 * var(--u)); margin-top: calc(-48 * var(--u)); border-radius: calc(3 * var(--u)); background: ${C.t}; }
#dz-cam { right: calc(${M} * var(--u) + env(safe-area-inset-right)); top: calc(${M} * var(--u) + env(safe-area-inset-top)); width: calc(${HT} * var(--u)); height: calc(${HT} * var(--u)); display: none; place-items: center; padding: 0; color: ${C.t}; cursor: pointer; z-index: 39; }
#dz-cam .dz-ic { width: calc(${HT / 2} * var(--u)); height: calc(${HT / 2} * var(--u)); }
body[data-mode=table]:not(.dz-demo) #dz-cam { display: grid; }
#dz-exit { height: calc(${HT} * var(--u)); padding: 0 calc(${M} * var(--u)); font: inherit; font-size: var(--t3); color: ${C.t}; white-space: nowrap; cursor: pointer; z-index: 38; align-items: center; }
#dz-exit { display: none; padding-left: calc(${M - 16} * var(--u)); gap: calc(2 * var(--u)); }   /* 箭頭看得到的左緣離框 42、右緣離字 21 */
body[data-mode=street][data-from=table] #dz-exit { display: flex; }
#dz-tape { left: 50%; top: calc(${M} * var(--u) + env(safe-area-inset-top)); height: calc(${HT} * var(--u)); transform: translateX(-50%); pointer-events: none !important; z-index: 35; }
#dz-tape > * { position: absolute; bottom: calc(14 * var(--u)); left: 50%; }
#dz-tline { height: calc(1.5 * var(--u)); margin-bottom: calc(-0.75 * var(--u)); background: var(--skl, ${C.d}); -webkit-mask-image: linear-gradient(90deg, transparent, #000 32.5%, #000 67.5%, transparent); mask-image: linear-gradient(90deg, transparent, #000 32.5%, #000 67.5%, transparent); }
#dz-tpin { width: calc(1.5 * var(--u)); height: calc(20 * var(--u)); margin-left: calc(-0.75 * var(--u)); background: ${C.t}; }
#dz-tring { bottom: calc(24 * var(--u)) !important; width: calc(68 * var(--u)); height: calc(68 * var(--u)); margin-left: calc(-34 * var(--u)); display: flex; align-items: center; justify-content: center; }
#dz-tring span { font-size: var(--t2); position: relative; font-variant-numeric: tabular-nums; }
#dz-tring span::after { content: '°'; position: absolute; left: 100%; top: 0; }
#dz-dial { width: calc(${HT} * var(--u)); height: calc(${HT} * var(--u)); right: calc(${M - 6 * DK} * var(--u) + env(safe-area-inset-right)); top: calc(${M} * var(--u) + env(safe-area-inset-top)); z-index: 40; cursor: pointer; }
#dz-dial svg { width: 100%; height: 100%; display: block; overflow: visible; }
/* 0.55 上方那顆（現在看的是哪一個）：標題和說明放同一行、底線對齊，跟「?」一樣高 */
#dz-mode { opacity: 0; pointer-events: none; transform: translateX(-50%); width: max-content; font-size: var(--t4); line-height: calc(${HT} * var(--u)); }
#dz-mode b { font-weight: 700; }
#dz-mode span { margin-left: calc(${G} * var(--u)); font-size: var(--t2); line-height: 1; color: ${C.d}; font-variant-numeric: tabular-nums; }
/* 規劃圖的分區標籤：標題＋兩行規則 → 三行，靠左；跟其他的框一樣黑底白字 */
#dz-zl { inset: 0; z-index: 30; pointer-events: none; opacity: 0; }
#dz-zl .z { position: absolute; left: 0; top: 0; width: 0; height: 0; }
/* 0.70 指示線和圓點：純白、不要黑色的外框；畫在同一張 SVG 裡，線才會正對圓點的中心（分開擺會各自對齊像素、差 1 格） */
#dz-zl svg { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; }
#dz-zl .ln { stroke: #fff; stroke-width: 1px; }
#dz-zl .dt { fill: #fff; r: calc(6 * var(--u)); }
#dz-zl .pl { position: absolute; left: 0; top: 0; border-radius: calc(${R} * var(--u)); padding: calc(var(--pp, ${M - 12}) * var(--u)) calc(${M - 2} * var(--u)) calc((var(--pp, ${M - 12}) + 2) * var(--u)); text-align: left; white-space: nowrap; }
#dz-zl .pl b { display: block; font-weight: 700; font-size: var(--t2); line-height: var(--l2); }
#dz-zl .pl span { display: block; font-size: var(--t1); line-height: var(--l1); color: ${C.d}; }
/* 地圖：模型畫面＝左下角平面圖（橫的小縮圖，一圈細框）、街景＝右上角 3D 位置圖（沒有框；0.77 起街景裡沒有平面圖）；點一下變成地球儀，放大以後才能拖。＋0.61 小人 */
#dz-map, #dz-m3 { left: 0; top: 0; z-index: 41; opacity: 0; pointer-events: none; touch-action: none; cursor: pointer; }
#dz-m3 { z-index: 40; }
#dz-dim { inset: 0; background: #000; z-index: 29; opacity: 0; pointer-events: none; }      /* 地球儀開著時，後面的畫面暗一點：白線和小人沒有黑邊，在很亮的光點前面會看不到 */
#dz-map .fr { position: absolute; inset: 0; border: calc(2 * var(--u)) solid ${C.t}; border-radius: calc(${MR} * var(--u)); pointer-events: none; }
#dz-map .vw { position: absolute; inset: 0; border-radius: calc(${MR} * var(--u)); overflow: hidden; }
#dz-map canvas, #dz-m3 canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#dz-peg { left: 0; top: 0; width: calc(84 * var(--u)); height: calc(124 * var(--u)); z-index: 44; opacity: 0; pointer-events: none; touch-action: none; transform-origin: 50% 100%; }
#dz-peg .hit { position: absolute; left: 50%; top: 50%; width: calc(150 * var(--u)); height: calc(180 * var(--u)); margin: calc(-90 * var(--u)) 0 0 calc(-75 * var(--u)); cursor: grab; }
#dz-peg canvas { position: absolute; left: calc(-83 * var(--u)); top: calc(-63 * var(--u)); width: calc(250 * var(--u)); height: calc(250 * var(--u)); pointer-events: none; }
body.shot .dz { display: none !important; }
`;
const hits = (p, q, b) => { let t0 = 0, t1 = 1; for (const a of [0, 1]) { const d = q[a] - p[a], l = b[a] + 1, h = b[a + 2] - 1; if (Math.abs(d) < 1e-6) { if (p[a] < l || p[a] > h) return false; } else { const x = (l - p[a]) / d, y = (h - p[a]) / d; t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y)); } } return t0 < t1; };   // 線段有沒有穿過框

// 規劃圖四個說明框的擺法：直拿＝模型上面一排、下面一排；橫拿＝模型左邊一直排、右邊一直排。
//   框跟框、框跟模型都空 M；同一排對齊；線從點直直接到框（框推開太多才斜），不會穿過別的框、也不會互相交叉。
//   sp＝四個點的位置（看不到的是 null）、wh＝框的寬高、mb＝模型在畫面上的範圍、safe＝可以放的範圍，都是 [左, 上, 右, 下]
//   hole＝直拿時站在上面中間的小人 [左, 右, 下]（已經含空 M）：跟他同高的那一排分站兩邊
//   stack（沒開相機、模型不會晃的時候）：點被框蓋住、線穿過別的框都要避開；直拿上下各一排放不下時，四個都排在模型的同一邊，疊兩排
export function placeLabels(sp, wh, mb, safe, u, pt, prev, stack = false, hole = null, gap = M) {
    const g = M * u, gi = gap * u, E = 12 * u, r = R * u, i = pt ? 0 : 1, j = 1 - i;               // i＝一排裡面的方向，j＝離開模型的方向
    const vis = [0, 1, 2, 3].filter(z => sp[z]), lo = safe[i], hi = safe[i + 2]; let win = null;
    const line = (ids, side, e) => {                                       // 一排：先各自對準自己的點，太近就推開到剛好 M
        const s = ids.map(z => wh[z][i]), a = ids.map((z, k) => clamp(sp[z][i] - s[k] / 2, lo, Math.max(lo, hi - s[k])));
        if (ids.length === 2 && a[1] - a[0] - s[0] < gi) {
            const t = clamp((a[0] + a[1] - s[0] - gi) / 2, lo, Math.max(lo, hi - s[0] - gi - s[1])); a[0] = t; a[1] = t + s[0] + gi;
        }
        return ids.map((z, k) => { const b = [0, 0, 0, 0]; b[i] = a[k]; b[i + 2] = a[k] + s[k]; b[j] = side ? e : e - wh[z][j]; b[j + 2] = side ? e + wh[z][j] : e; return [z, b]; });
    };
    const tip = (z, b) => {                                                // 線接在框的哪裡：盡量直直接過去；接到圓角那一段時往裡多伸一點（框疊在線上面，看起來剛好碰到框邊）
        const p = sp[z], q = [0, 0]; q[i] = clamp(p[i], b[i] + E, b[i + 2] - E);
        const o = Math.min(q[i] - b[i], b[i + 2] - q[i]), k = o < r ? r - Math.sqrt(r * r - (r - o) * (r - o)) : 0;
        q[j] = p[j] > b[j + 2] ? b[j + 2] - k : p[j] < b[j] ? b[j] + k : p[j]; return q;
    };
    const aside = r => {                                                   // 跟小人同高的那一排：分站他兩邊；站不下就扣分
        let c = 0; if (hole && r.length && r[0][1][1] < hole[2]) r.forEach(([z, b], n) => {
            const w = b[2] - b[0], left = r.length > 1 ? n === 0 : sp[z][0] < (hole[0] + hole[1]) / 2;
            b[0] = left ? Math.max(lo, Math.min(b[0], hole[0] - w)) : Math.min(hi - w, Math.max(b[0], hole[1])); b[2] = b[0] + w;
            if (left ? b[2] > hole[0] + 1 : b[0] < hole[1] - 1) c += 3000 * u;
        });
        return c;
    };
    const cut = (p, a, q, b) => { const c = (o, v, w) => (v[0] - o[0]) * (w[1] - o[1]) - (v[1] - o[1]) * (w[0] - o[0]); return c(p, a, q) * c(p, a, b) < 0 && c(q, b, p) * c(q, b, a) < 0; };
    for (let m = 0; m < 1 << vis.length; m++) {
        const A = vis.filter((z, k) => !(m >> k & 1)), B = vis.filter((z, k) => m >> k & 1); if (A.length > 2 || B.length > 2) continue;
        for (let f = 0; f < 4; f++) {
            if ((f & 1 && A.length < 2) || (f & 2 && B.length < 2)) continue;
          for (let far = 0; far < (stack && pt && A.length === 2 && B.length === 2 ? 3 : 1); far++) {   // far：0＝上下各一排、1＝四個都在模型上面、2＝都在下面
            const key = B.reduce((s, z) => s | 1 << z, 0) * 4 + f + far * 64, box = [], end = []; let c = key === prev ? -60 * u : 0;
            const hA = Math.max(0, ...A.map(z => wh[z][j])), hB = Math.max(0, ...B.map(z => wh[z][j]));
            const e0 = Math.max(safe[j] + hA, Math.min(mb[j] - g, safe[j + 2] - (hB ? hB + g : 0))), e1 = Math.max(A.length ? e0 + g : safe[j], Math.min(mb[j + 2] + g, safe[j + 2] - hB));   // 模型太近、跑出畫面時停在範圍邊上
            const oa = f & 1 ? [A[1], A[0]] : A, ob = f & 2 ? [B[1], B[0]] : B; let ra, rb;
            if (!far) {
                ra = line(oa, 0, e0); rb = line(ob, 1, e1);
                if (i && ra.length === 2 && rb.length === 2) for (const k of [0, 1]) { const p = ra[k][1], q = rb[k][1], t = (p[1] + q[1]) / 2; p[3] += t - p[1]; p[1] = t; q[3] += t - q[1]; q[1] = t; }   // 橫拿：左右兩欄同一列取平均，才會一樣高
            }
            else {   // A＝外面那一排（先排）；B＝靠近模型那一排，往左右讓開，中間留給外面那兩條線
                const near = far === 1 ? clamp(mb[j] - g, safe[j] + hA + g + hB, safe[j + 2]) : clamp(mb[j + 2] + g, safe[j], safe[j + 2] - hA - g - hB), y0 = far === 1 ? near - hB : near, y1 = y0 + hB;
                ra = line(oa, far === 1 ? 0 : 1, far === 1 ? near - hB - g : near + hB + g); c += aside(ra);
                const xs = ra.flatMap(([z, b]) => { const p = sp[z], q = tip(z, b); return [y0, y1].map(y => p[i] + (q[i] - p[i]) * clamp((y - p[j]) / (q[j] - p[j] || 1), 0, 1)); }), x0 = Math.min(...xs) - g / 2, x1 = Math.max(...xs) + g / 2;   // 外面那兩條線經過這一排時，最左和最右到哪
                rb = line(ob, far === 1 ? 0 : 1, near); const [L, R] = rb.map(q => q[1]), wl = L[i + 2] - L[i], wr = R[i + 2] - R[i];
                L[i] = Math.max(lo, Math.min(L[i], x0 - wl)); L[i + 2] = L[i] + wl; R[i + 2] = Math.min(hi, Math.max(R[i + 2], x1 + wr)); R[i] = R[i + 2] - wr;
            }
            if (!far) c += aside(ra); c += aside(rb);
            for (const [z, b] of [...ra, ...rb]) {
                const p = sp[z], q = end[z] = tip(z, b); box[z] = b;
                c += Math.abs(q[i] - p[i]) * 4 + Math.abs(q[j] - p[j]) * 0.5;
            }
            for (const a of vis) for (const b of vis) if (a !== b) {
                if (a < b && cut(sp[a], end[a], sp[b], end[b])) c += 900 * u;
                const d = sp[b]; if (Math.abs(d[i] - sp[a][i]) < 16 * u && (d[j] - sp[a][j]) * (d[j] - end[a][j]) < 0) c += 200 * u;   // 線壓過別人的點
            }
            if (stack) for (const z of vis) if (box[z][j] < safe[j] - 2 || box[z][j + 2] > safe[j + 2] + 2) c += 3000 * u;   // 超出範圍的會被藏起來，跟蓋到點一樣不要
            if (stack) for (const a of vis) for (const b of vis) {
                const q = box[b], P = sp[a], o = box[a], e = 16 * u;
                if (P[0] > q[0] - e && P[0] < q[2] + e && P[1] > q[1] - e && P[1] < q[3] + e) c += 3000 * u; else if (a !== b && hits(P, end[a], q)) c += 1500 * u;
                if (a < b && Math.min(q[2], o[2]) > Math.max(q[0], o[0]) + 1 && Math.min(q[3], o[3]) > Math.max(q[1], o[1]) + 1) c += 6000 * u;
            }
            if (!win || c < win.c - 0.01) win = { c, key, box, end };
          }
        }
    }
    // 太小的手機怎麼排都會壓到：線穿過別人的字、或點被別人的框蓋住的那一個不顯示，留下的都看得清楚
    if (win && stack) { win.bad = []; for (const a of vis) { const P = sp[a], e = 8 * u; win.bad[a] = vis.some(b => { const q = win.box[b]; return b !== a && !win.bad[b] && ((P[0] > q[0] - e && P[0] < q[2] + e && P[1] > q[1] - e && P[1] < q[3] + e) || hits(P, win.end[a], q)); }); } }
    return win;
}

export function makeUI({ store: useStore = true, onExit, onClose, mapPose, mapLines, map3D, onPegDrop, onForward, onGrab, zoneScreen, planStars, needPlan, onDemo, onCam, onReal } = {}) {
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
    // 色相（0.76）：推到哪裡，整體就固定是那個顏色；「預設」＝原本的顏色。隨機配色的時候寫「隨機」
    const HUES = ['紅', '橘', '黃', '黃綠', '綠', '青綠', '青', '藍', '靛', '紫', '洋紅', '桃紅'], fHue = v => Paint.mode === 0 ? '原本' : Paint.mode === 2 ? '隨機' : HUES[Math.round(v / 30) % 12];
    const groups = [
        { name: '亮度', icon: 0, ps: [P('bright', '亮度', 0, 4, 1, 1, pct, prm, 'bright')] },
        { name: '大小', icon: 5, ps: [P('size', '光點大小', 0.3, 4, 0.8, 0, mulf, tablePrm, 'size'), P('dens', '密度', 0.1, 1, 0.8, 0, pct, prm, 'density'), P('line', '線條', 0, 2, 0, 0, pct, tablePrm, 'line')] },
        { name: '特效', icon: 6, ps: [P('glow', '柔焦', 0, 3, 2.2, 0, pct, tablePrm, 'glow'), P('glowR', '範圍', 0.3, 3, 1.8, 0, mulf, tablePrm, 'glowSize'), P('streak', '拖影', 0, 3, 1.5, 0, pct, tablePrm, 'streak')] },
        // 0.80 原貌：光點 ↔ 白天真正的樣子（real.js）。按一下打開、再按一下回到光點；滑桿調要多真。不存、也不跟著我的設計和 DEMO 走
        { name: '原貌', icon: 16, real: true, ps: [{ key: 'real', name: '原貌', min: 0, max: 1, def: 1, track: 0, fmt: v => v > 0.004 ? pct(v) : '關', own: true, get: () => Real.want, set: v => Real.set(v) }] },
        { name: '顏色', icon: 3, ps: [{ key: 'tint', name: '色相', min: 0, max: 360, def: 210, track: 4, fmt: fHue, own: true, get: () => Paint.tint, set: v => { Paint.tint = v; Paint.mode = 1; }, reset: () => { Paint.mode = 0; } }, P('sat', '彩度', 0, 2, 1, 3, pct, prm, 'sat'), P('temp', '白平衡', -1, 1, 0, 2, fTemp, prm, 'temp')] },      // 0.80 白平衡搬進來（位置讓給原貌，兩排才會一樣多）
        { name: '隨機', icon: 15, rand: true, ps: [] },                     // 0.76 按一次換一組顏色
        { name: '動態', icon: 4, modes: true, ps: [P('motAmp', '強度', 0, 2, 1, 0, pct, tablePrm, 'motAmp'), P('motSpd', '速度', 0, 3, 1, 0, mulf, tablePrm, 'motSpeed')] },
        // 一鍵開關（沒有面板）：0.55 我的設計、0.59 地圖、0.55 規劃圖
        { name: '我的設計', icon: 7, plan: true, ps: [] },
        { name: '地圖', icon: 9, map: true, ps: [] },
        { name: '規劃圖', icon: 8, diag: true, ps: [] },
        // 0.70 說明（只有街景有）：左邊那條白線拉出來的說明框。街景本來 7 顆，兩排分不平，加上它剛好 4＋4
        { name: '說明', icon: 13, info: true, ps: [] },
    ];
    for (const g of groups) { g.sel = 0; g.bounce = 0; g.alpha = 0; g.tog = !!(g.plan || g.map || g.diag || g.info || g.rand); }
    const REAL = groups.find(g => g.real);
    const allP = groups.flatMap(g => g.ps), all = allP.filter(p => !p.own);      // own＝自己記、自己存的（色相）
    const tabbed = g => !g.modes && g.ps.length >= 2;
    const hideInSky = g => g.name === '特效' || g.name === '動態' || g.diag;

    // 我的設計、DEMO 開著時，存的是「按之前」的設定：直接關掉網頁，下次打開也會回到按之前的樣子
    function save() {
        all.forEach((p, i) => store.set('dz_' + p.key, demo ? demo.keep[i] : snap ? snap[i] : p.get()));
        store.set('dz_paint', [Paint.mode, Paint.tint.toFixed(1), ...Paint.pal.flat().map(v => v.toFixed(1))].join());      // 換的顏色：DEMO、我的設計開著時也是使用者自己的
        store.set('dz_mode', demo ? demo.keepMode : snap && snapMode >= 0 ? snapMode : tablePrm.motionMode);
    }
    // DzControlUI.Load：先套風格，風格的數值＝各滑桿的「預設」，再蓋上存下來的
    function load(over = {}) {
        const fresh = num('dz_ver', 0) !== PREF_VER;
        applyStyle(tablePrm.style);
        for (const p of all) p.def = clamp(p.get(), p.min, p.max);
        const defMode = tablePrm.motionMode;
        const moved = !fresh && num('dz_look', 0) < LOOK_VER;
        for (const p of all) { let v = fresh ? p.def : num('dz_' + p.key, p.def); if (moved && p.key in OLD_DEF && Math.abs(v - OLD_DEF[p.key]) < 0.0015) v = p.def; p.set(v); }
        tablePrm.motionMode = fresh ? defMode : clamp(Math.round(num('dz_mode', defMode)), 0, 5);
        Modes.snap();
        const pt = fresh ? [] : (store.get('dz_paint') || '').split(',').map(Number);
        if (pt.length === 8 && pt.every(Number.isFinite)) { Paint.mode = clamp(Math.round(pt[0]), 0, 2); Paint.tint = clamp(pt[1], 0, 360); Paint.pal = [0, 1, 2].map(i => [((pt[2 + i * 2] % 360) + 360) % 360, clamp(pt[3 + i * 2], 0, 100)]); }
        if (fresh || moved) { store.set('dz_ver', PREF_VER); store.set('dz_look', LOOK_VER); save(); }
        for (const [k, v] of Object.entries(over)) prm[k] = v;              // 網址上指定的（?bright= 之類，對照截圖用）
        applyTableParams(); refresh(); buildTracks();
    }

    // ---- 建介面
    const dock = el('div', 'dz dz-panel'); dock.id = 'dz-dock';
    const chip = el('div', 'dz dz-panel', null, '<i></i><span></span>'); chip.id = 'dz-chip';
    const toastEl = el('div', 'dz dz-panel'); toastEl.id = 'dz-toast';
    let letGo = null, held = 0;                                               // 正在拖的滑桿（呼叫＝放開）、現在按著幾根手指
    let open = null, wide = false, wideT = 0, L = null, lastTouch = now(), chipHideAt = -1, skyHide = false, upOnly = false, toastUntil = 0, chipA = 1, skyA = 0, toastA = 0;

    for (const g of groups) {
        const b = el('button', 'dz-btn' + (g.tog || g.real ? ' tg' : ''), dock); b.type = 'button';
        const cap = el('div', 'dz-cap', b), c = RING / 2;
        cap.innerHTML = `<svg viewBox="0 0 ${RING} ${RING}" class="rg"><circle class="bg" cx="${c}" cy="${c}" r="${c - 2.5}"/>${g.tog || g.real ? '' : `<circle class="lit" cx="${c}" cy="${c}" r="${c - 2.5}" pathLength="1000"/>`}</svg>${icon(g.icon)}`;
        g.lit = cap.querySelector('.lit'); g.cap = cap;
        g.label = el('b', '', b); g.label.textContent = g.name;
        g.val = el('i', '', b);
        g.btn = b;
        b.addEventListener('click', () => toggle(g));
        if (g.tog) continue;                                                  // 一鍵開關，沒有面板
        // 上方的滑桿卡
        const card = el('div', 'dz dz-panel dz-card'); g.card = card;
        let y = VPAD;
        const row = h => { const r = el('div', 'dz-row', card); r.style.top = `calc(${y} * var(--u) - 1px)`; r.style.height = `calc(${h} * var(--u))`; y += h; return r; };
        if (g.modes) {
            const box = el('div', 'dz-modes', row(H_MODE)); g.chips = [];
            Modes.names.forEach((nm, m) => {
                const c = el('button', 'dz-mode', box); c.type = 'button'; c.textContent = nm; g.chips.push(c);
                c.addEventListener('click', () => { H.tap(); if (locked()) return; Modes.set(m); applyTableParams(); lastTouch = now(); refresh(); save(); });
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
        } else { y = g.modes ? y + M - 8 : M - 8; g.ps.forEach(p => { p.row = row(H_ROW); slider(p, p.row, false); }); }
        g.cardH = y + (tabbed(g) ? 0 : 8); card.style.height = `calc(${g.cardH} * var(--u))`;
    }

    // 一條：上面是名稱（左）、預設、數值（右），下面整條軌道（bare＝標籤式面板裡的那一條，名稱和數值在標籤上，只有軌道和預設）
    function slider(p, row, bare) {
        if (!bare) { const n = el('div', 'dz-name', row); n.textContent = p.name; }
        const s = el('div', 'dz-sl', row);
        s.style.left = `calc(${M + KNOB} * var(--u))`; s.style.right = `calc(${bare ? 148 + KNOB : M + KNOB} * var(--u))`;   // 圓鈕走的範圍；軌道兩端各多一個半徑 → 推到底時圓鈕剛好貼齊軌道的頭、也貼齊名稱的左邊
        s.style.top = bare ? 0 : `calc(48 * var(--u))`; s.style.height = `calc(${bare ? H_BARE : 90} * var(--u))`;
        const tr = el('div', 'dz-tr', s); tr.style.height = `calc(${p.track ? 6 : 3} * var(--u))`;
        if (p.track) p.grad = tr; else p.fill = el('div', 'dz-fi', tr);
        p.tick = el('div', 'dz-tk', s);
        p.thumb = el('div', 'dz-th', s);
        if (!bare) p.out = el('div', 'dz-val', row);
        const rb = el('button', 'dz-def', row); rb.type = 'button'; rb.textContent = '預設';
        rb.addEventListener('click', () => { H.tap(); if (locked(p)) return; if (p.reset) { p.reset(); lastTouch = now(); refresh(); buildTracks(); } else setVal(p, p.def); save(); });
        p.hstep = hstep(p, p.get());
        let drag = false, rc = null;
        const at = e => p.min + (p.max - p.min) * clamp01((e.clientX - rc.left) / Math.max(rc.width, 1));
        s.addEventListener('pointerdown', e => { if (locked(p)) { H.touch(); return; } drag = true; letGo = end; rc = s.getBoundingClientRect(); s.setPointerCapture(e.pointerId); H.touch(); setVal(p, at(e)); });
        s.addEventListener('pointermove', e => { if (drag) setVal(p, at(e)); });
        const end = () => { if (drag) { drag = false; letGo = null; save(); } };
        s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
        // 鍵盤：左右鍵每次動 1/50
        p.sl = s; s.tabIndex = 0; for (const [k, v] of [['role', 'slider'], ['aria-label', p.name], ['aria-valuemin', p.min], ['aria-valuemax', p.max]]) s.setAttribute(k, v);
        s.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); if (locked(p)) return; setVal(p, clamp(p.get() + d * (p.max - p.min) / 50, p.min, p.max)); save(); });
    }
    function hstep(p, v) { return Math.floor(inv(p.min, p.max, v) * 20 + 1e-4); }
    function setVal(p, v) {
        const hs = hstep(p, v); if (hs !== p.hstep) { p.hstep = hs; H.tick(); }   // 每過一格喀一下
        p.set(v); applyTableParams(); lastTouch = now(); refresh();
        if (p.track) buildTracks();
    }
    // 顏色類滑桿的軌道＝推到那裡會變成的顏色（白平衡、彩度、色相互相影響，所以任何一條動了都重畫）
    function buildTracks() {
        for (const p of allP) if (p.grad) {
            const st = []; for (let i = 0; i <= 16; i++) st.push(`${trackColor(p, i / 16)} calc(${KNOB} * var(--u) + ${(i / 16).toFixed(4)} * (100% - ${2 * KNOB} * var(--u)))`);
            p.grad.style.background = `linear-gradient(90deg, ${st.join(',')})`;
        }
    }

    function toggle(g) {
        if (eatClick) { eatClick = false; return; }                          // 剛剛是往下滑收起，放開不算按到按鈕
        lastTouch = now(); g.bounce = 1;
        if ((g.plan || g.diag) && demoLock()) { H.tap(); return; }
        if (g.real) {   // 原貌：按一下＝打開（滑桿一起出來）、再按一下＝回到光點。畫面才是重點，所以不展開第二排
            if (demo) { demoLock(); H.tap(); return; }
            if (open && open !== g) { save(); onClose?.(); } wide = false;
            if ((Plan.Diagram && Real.on) || Real.toggle()) { H.heavy(); open = g; g.card.style.display = 'block'; onReal?.(true);      // 規劃圖蓋著的時候按：收掉規劃圖看原貌，不是把原貌關掉
                if (Plan.Diagram) { Plan.Diagram = false; modeOffAt = -1; modeNext = 0; } } else { H.double(); open = null; onReal?.(false); }
            if (open && D.target > 0.5 && !roomy()) D.target = 0; refresh(); return;
        }
        if (Real.want > 0.6 && !g.map && !g.info && !g.diag) { Real.want = 0; onReal?.(false); }      // 原貌開到看不見光點的時候來調燈光：先回到光點，不然調了看不出來
        if (g.rand) {   // 隨機：換一組顏色，按鈕留著，可以一直按
            if (open) { save(); onClose?.(); open = null; } wide = true; if (locked()) { H.tap(); refresh(); return; }
            Paint.random(); H.double(); refresh(); buildTracks(); save(); return;
        }
        if (open && open !== g) { save(); onClose?.(); }
        if (open === g) { H.tap(); close(); return; }                        // 再按一次正在調的：收起來，回到一排
        // 0.69 按任何一顆都會展開其餘的按鈕（一鍵開關也一樣），第一排的位置不動；開關再按一次＝關掉，也收回一排
        const back = g.map && mapOn && !!open;                               // 地圖開著、被滑桿卡擋住的時候按地圖：回去看地圖，不是把它關掉
        wide = back || !(wide && isOn(g));
        if (g.tog) {   // 一鍵開關：開＝重的一下、關＝輕的兩下（我的設計、規劃圖的震動在 setDesign／setDiagram）
            open = null;
            if (g.info) { if (isOn(g)) { D.target = 0; H.double(); } else { D.target = 1; H.heavy(); if (!roomy()) wide = false; makeRoom(); } }   // 放不下：先收回一排，再不行才收地圖
            else if (g.map) { const was = mapOn && !leftHid && !rightHid; mapOn = back || !was; leftHid = rightHid = false; if (mapOn) H.heavy(); else H.double(); }             // 0.59 地圖；被滑到旁邊收著的時候按＝都拉出來
            else if (g.plan) { if (Plan.Diagram) showDesign(); else setDesign(!Plan.On); }   // 規劃圖開著時按「我的設計」：一律切到我的設計（不是把它關掉）
            else setDiagram(!Plan.Diagram);
        } else { H.tap(); open = g; g.card.style.display = 'block'; }
        if (!g.info && D.target > 0.5 && !roomy()) D.target = 0;             // 說明框和滑桿（或地圖）放不下的時候，留後來打開的那一個
        refresh();
    }
    const isOn = g => !!g.tog && !g.rand && (g.info ? D.target > 0.5 : g.map ? mapOn : g.plan ? Plan.On && !Plan.Diagram : Plan.Diagram);   // 規劃圖開著時看不到我的設計 → 不亮
    // 說明框拉開時，下面放不放得下現在開著的滑桿卡／地圖（都沒有就只看按鈕列）：中間要空 M；直拿開地圖時，小人站在它們中間，也要算
    function roomy() {
        const u = U(), pt = innerHeight > innerWidth, on = mapOn && !upOnly && !mapHid(), big = on && mapBig > 0, low = open ? open.card.offsetHeight / u : big ? bigH() : on && pt && flat() ? MH : -M;
        return D.baseY + info.offsetHeight / u + M + (on && !open ? (big ? MAN_H : pt ? 124 + M : 0) : 0) <= (innerHeight - saTop - saB) / u - 2 * M - (wide ? L.h1 : L.h0) - low + 1;
    }
    // 收起來：滑桿卡關掉、按鈕列回到一排
    function close() {
        letGo?.();
        if (open) { save(); onClose?.(); }
        open = null; wide = false; refresh();
    }

    function refresh() {
        for (const g of groups) {
            const on = g.tog ? isOn(g) : g.real ? Real.on : g === open;
            g.btn.classList.toggle('on', on); g.btn.setAttribute(g.tog || g.real ? 'aria-pressed' : 'aria-expanded', on);
            if (g.rand) { g.val.textContent = '換一組'; continue; }
            if (g.tog) { g.val.textContent = on ? '開' : '關'; continue; }
            // 圓環：從最上面開始亮，亮多長＝離預設改了多少，往上調往右、往下調往左；沒動過＝沒有弧，一整排都一樣（iPhone 照片的調整鈕也是這樣）
            const moved = p => p.reset ? Paint.mode !== 0 : Math.abs(p.get() - p.def) > 0.004, p0 = g.real ? g.ps[0] : g.ps[0].reset ? g.ps.find(moved) || g.ps[1] : g.ps[0], v0 = p0.get(), c = RING / 2, fr = g.modes ? 0 : p0.reset ? 1 : v0 >= p0.def ? inv(p0.def, p0.max, v0) : -inv(p0.def, p0.min, v0);
            if (g.lit) {
                g.lit.style.display = Math.abs(fr) < 0.004 ? 'none' : '';
                g.lit.setAttribute('stroke-dasharray', `${(Math.min(Math.abs(fr), 1) * 1000).toFixed(1)} 1000`);
                g.lit.setAttribute('transform', `${fr < 0 ? `translate(${RING} 0) scale(-1 1) ` : ''}rotate(-90 ${c} ${c})`);
            }
            g.val.textContent = g.modes ? Modes.names[tablePrm.motionMode] : p0 !== g.ps[0] && Math.abs(v0 - p0.def) < 0.005 ? '原本' : p0.fmt(p0.get());
            const tab = tabbed(g);
            g.ps.forEach((p, k) => {
                const t = inv(p.min, p.max, p.get());
                if (p.out) p.out.textContent = p.fmt(p.get());
                p.sl.setAttribute('aria-valuenow', p.get()); p.sl.setAttribute('aria-valuetext', p.fmt(p.get()));
                if (tab) { const cur = k === g.sel; p.tabVal.textContent = p.fmt(p.get()); p.tab.classList.toggle('on', cur); p.col.style.display = cur ? '' : 'none'; }
                p.thumb.style.left = (t * 100) + '%';
                if (p.fill) p.fill.style.width = `calc(${KNOB} * var(--u) + ${t} * (100% - ${2 * KNOB} * var(--u)))`;
                p.tick.style.left = (inv(p.min, p.max, p.def) * 100) + '%'; if (p.reset) { p.tick.style.display = 'none'; p.thumb.style.opacity = Paint.mode === 1 ? 1 : 0.4; }      // 色相沒有「中間」；還沒固定成一個顏色時圓鈕淡一點
            });
            if (g.chips) g.chips.forEach((c, m) => c.classList.toggle('on', m === tablePrm.motionMode));
        }
    }

    // 下方按鈕列的排法（DzControlUI.Relayout／LayoutDock）：畫面正下方中間，平常只有一排
    //   直拿：展開時其餘的長在上面一排，兩排一樣多、一格對一格：模型 5＋5、街景 4＋4；框一樣寬，格子照顆數平分
    //   橫拿：模型第一排 6 顆（多放得下彩度）、街景 4 顆，展開時往左右兩邊各長 2 顆，還是一排、第一排的位置也不變
    //   抬頭看星空（還沒走進街景，upOnly）：只有亮度、我的設計、顏色、大小、隨機，五顆一排，不用展開
    let lastSize = '', dockSky = false, dockUp = false, DH = PADY + CH;
    function layout() {
        const avail = innerWidth / U() - 2 * M, vis = groups.filter(g => dockSky ? !hideInSky(g) && !(dockUp && (g.map || g.real || g.info)) : !g.info), by = n => vis.find(g => g.name === n);
        const each = (k, w = avail) => (w - RING * k) / (k + 1) + RING;        // k 顆放一排，左右每個空都一樣大時，一顆佔多寬
        const stack = each(vis.length) < 150;                                 // 一排放不下全部 → 展開時疊成兩排
        const main = R1.map(by).filter(g => g && !((dockSky ? !dockUp : stack) && g.name === '顏色')), rest = R2.map(by).filter(g => g && !main.includes(g));
        if (vis.length <= 6) main.push(...rest.splice(0));
        const n = main.length, r = rest.length, cell = stack ? each(n, Math.min(avail, 6 * CELL - RING)) : Math.min(CELL, each(n + r)), half = r >> 1;
        const put = (g, x, row) => { g.btn.style.left = `calc(50% + ${x - cell / 2} * var(--u))`; g.btn.style.width = `calc(${cell} * var(--u))`; g.btn.style.bottom = Math.round(CH * row * U()) - 1 + 'px'; };   // 整數像素：上下兩排的字距才會一樣
        main.forEach((g, k) => put(g, (k - (n - 1) / 2) * cell, 0));
        rest.forEach((g, k) => stack ? put(g, (Math.round((k + 0.5) / r * n - 0.5) - (n - 1) / 2) * cell, 1)      // 對齊第一排的格子，左右對稱
            : put(g, (k < half ? k - half - (n - 1) / 2 : k - half + 1 + (n - 1) / 2) * cell, 0));
        const row = stack ? [...rest, ...main] : [...rest.slice(0, half), ...main, ...rest.slice(half)];   // 鍵盤一顆一顆選的順序＝看到的順序
        if (row.some((g, k) => k && !(row[k - 1].btn.compareDocumentPosition(g.btn) & 4))) row.forEach(g => dock.append(g.btn));
        for (const g of groups) { g.btn.style.display = vis.includes(g) ? '' : 'none'; if (main.includes(g)) g.btn.style.opacity = g.btn.style.visibility = g.btn.style.pointerEvents = ''; }
        if (open && !vis.includes(open)) close();
        const wide1 = k => k * cell + cell - RING, w0 = wide1(n), h0 = PADY + CH;
        L = { rest, w0, h0, w1: stack ? w0 : wide1(n + r), h1: stack ? h0 + CH : h0 };
        for (const g of groups) if (g.card) {
            g.card.style.width = `calc(${w0} * var(--u))`;
            if (g.modes) {   // 動態有兩條滑桿：直拿上下放、橫拿左右放，卡片矮一點、少蓋到模型
                const [a, b] = g.ps, half = '50%'; a.row.style.right = b.row.style.left = stack ? 0 : half;
                b.row.style.top = stack ? `calc(${g.cardH - 8 - H_ROW} * var(--u) - 1px)` : a.row.style.top; g.card.style.height = `calc(${stack ? g.cardH : g.cardH - H_ROW} * var(--u))`;
            }
        }
        applyWide(); fitTop(chip); fitTop(modeEl); lastSize = innerWidth + 'x' + innerHeight;
    }
    // 展開到哪裡（wideT 0＝一排、1＝全部）：框長大，其餘的按鈕淡入
    function applyWide() {
        const e = wideT * wideT * (3 - 2 * wideT), a = clamp01((wideT - 0.3) / 0.7);
        DH = L.h0 + (L.h1 - L.h0) * e; document.documentElement.style.setProperty('--dh', DH.toFixed(2));
        dock.style.width = `calc(${(L.w0 + (L.w1 - L.w0) * e).toFixed(2)} * var(--u))`;
        for (const g of L.rest) { const c = g.btn.style; c.opacity = a; c.visibility = wideT > 0 ? '' : 'hidden'; c.pointerEvents = wideT > 0.6 ? '' : 'none'; }
    }

    // 上面置中的框（狀態、標題）：放正中間；窄的手機上太寬、會碰到左上角的「?」時，往右讓到剛好離它 M
    function fitTop(e) { const w = e.offsetWidth / U(); e.style.left = `calc(${Math.max(innerWidth / U() / 2, 2 * M + HT + w / 2)} * var(--u))`; }
    // 狀態膠囊：0＝找模型中（白點）1＝已對準（綠點，4 秒後收起）2＝出錯（紅點）
    function setStatus(s, state = 0) {
        if (!s) { chip.classList.remove('on'); chip.dataset.s = ''; return; }
        if (chip.dataset.s === s + state && (state === 1 || chip.classList.contains('on'))) return;   // 「已對準」4 秒後收起來，同樣的狀態就不用再跳出來
        chip.dataset.s = s + state;
        chip.querySelector('span').textContent = s;
        chip.querySelector('i').style.background = state === 1 ? GREEN : state === 2 ? RED : C.t;
        chip.classList.add('on'); fitTop(chip);
        chipHideAt = state === 1 ? now() + 4 : -1;
    }
    function toast(s, ms = 1000) {
        toastEl.textContent = s; toastEl.style.width = '';
        const r = document.createRange(); r.selectNodeContents(toastEl); toastEl.style.width = `calc(${Math.ceil(r.getBoundingClientRect().width) + 1}px + ${2 * M} * var(--u))`;   // 換行後框跟著字縮，兩邊留的空一樣
        toastUntil = now() + ms / 1000; }
    // 抬頭提示（0.80）：進街景的時候手機還拿在下面 → 一行字（0.81 使用者：「只留文字就好，把抬頭看星星的圖去掉」）；真的舉起來了（或用手指滑、過 15 秒）就收掉。app.js 看手機的角度叫他出來
    const LOOK_TXT = '抬起頭，把手機舉高，看街景和星星', LK = { on: false };
    let dayUI = false;
    function lookHint(on, done) { if (on === LK.on) return; LK.on = on; if (on) { H.double(); toast(LOOK_TXT, 1e9); } else { if (toastEl.textContent === LOOK_TXT) toastUntil = 0; if (done) H.tap(); } }
    let toastY = 0;                                                          // 提示：畫面中間偏上；下面有滑桿卡、地圖時往上讓，中間空 M
    function tickToast(t, dt) {
        toastA = moveTo(toastA, t < toastUntil ? 1 : 0, dt * (t < toastUntil ? 10 : 3)); toastEl.style.opacity = toastA; if (toastA <= 0) { toastY = 0; return; } if (toastY && t >= toastUntil) return;      // 淡出的時候留在原地
        const u = U(), h = toastEl.offsetHeight / 2, mid = innerHeight / 2 - 60 * u;
        const low = innerHeight - saB - (open ? 2 * M + DH + open.card.offsetHeight / u : mapBig ? 2 * M + DH + bigH() + MAN_H : skyHide && !upOnly ? 3 * M + DH + GOH : M + DH) * u;
        const top = saTop + (M + (topHid ? 0 : skyHide ? (innerHeight > innerWidth ? 2 : 1) : Math.max(1, topRows())) * (HT + M)) * u, y = Math.min(mid, low - M * u - h);
        let to = y - h < top ? mid : y;                                      // 上面也沒位子（橫拿開大地圖）就留在中間
        if (MAN.jump && Math.abs(pegX - innerWidth / 2) < toastEl.offsetWidth / 2 + 80 * u && to + h > pegSlot - 300 * u && to - h < pegSlot + G * u) {
            // 小人正在跳，會蓋到他：讓到他頭上，頭上沒位子就讓到腳下（他跳到最高有 250，手舉起來 300）
            const up = Math.max(top + h, pegSlot - 300 * u - h), dn = pegSlot + M * u + h;
            if (up + h <= pegSlot - 255 * u) to = up; else if (dn + h <= innerHeight - saB - (2 * M + (dockHid || dockTuck ? 0 : DH)) * u) to = dn;
        }
        toastY = toastY ? toastY + (to - toastY) * Math.min(1, dt * 10) : to; toastEl.style.top = toastY + 'px';
    }

    // ---------------------------------------------------------------- 街景：說明框抽屜、回到模型、刻度尺、指北針
    const info = el('div', 'dz dz-panel'); info.id = 'dz-info';   // 透明度每幀算（街景才看得到 × 抽屜打開多少）
    const hit = el('div', 'dz dz-sky'); hit.id = 'dz-hit';
    const line = el('div', '', hit); line.id = 'dz-line';
    const exit = el('button', 'dz dz-sky dz-panel dz-top dz-pad', null, icon(10) + '<span>回到模型</span>'); exit.id = 'dz-exit'; exit.type = 'button';
    exit.addEventListener('click', () => { H.heavy(); onExit?.(); });
    // 刻度尺（DzCompass.Tape）
    const tape = el('div', 'dz dz-sky dz-top'); tape.id = 'dz-tape';
    const tline = el('div', '', tape); tline.id = 'dz-tline';
    const PPD = 9, NT = Math.ceil((700 / PPD + 5) * 2 / 5) + 2, ticks = [];
    for (let i = 0; i < NT; i++) ticks.push(el('div', 'tk', tape));
    const tpin = el('div', '', tape); tpin.id = 'dz-tpin';
    const tring = el('div', '', tape, '<span>0</span>'); tring.id = 'dz-tring';
    const tnum = tring.firstChild;
    // 指北針（DzCompass.Dial）：每 10° 一根刻度、每 90° 長一點，北是紅色長刻度＋裡面一個小紅三角；上面固定一個小三角＝畫面朝向
    //   0.69 三角也算進格子裡，上緣、右緣跟「?」一樣離邊 42
    const dial = el('div', 'dz dz-sky dz-top dz-pad'); dial.id = 'dz-dial';
    {
        let s = '';
        for (let k = 0; k < 36; k++) {
            const north = k === 0, major = k % 9 === 0, rin = north ? 40 : major ? 43 : 46, w = (north ? 3 : major ? 2.6 : 1.9) / DK;
            const a = k * 10 * Math.PI / 180, sx = Math.sin(a), cy = -Math.cos(a);
            s += `<line x1="${sx * rin}" y1="${cy * rin}" x2="${sx * 52}" y2="${cy * 52}" style="stroke:${north ? RED : major ? C.t : `var(--skl,${C.d})`}" stroke-width="${w}"/>`;
        }
        s += `<polygon points="0,-37 -5.5,-28 5.5,-28" fill="${RED}"/><circle r="1.6" fill="${C.t}"/>`;
        dial.innerHTML = `<svg viewBox="-58 -64 116 116"><g class="rot">${s}</g><polygon points="-7,-64 7,-64 0,-55" fill="${C.t}"/></svg>`;
    }
    const dialRot = dial.querySelector('.rot');
    // 0.73 藏在指南針裡的 DEMO：連按五下開始，再按五下停。停下來超過 1 秒就重新數
    let tapN = 0, tapT = -9;
    dial.addEventListener('pointerdown', e => swStart(2)(e));
    dial.addEventListener('click', () => {
        if (eatClick) { eatClick = false; return; }
        const t = now(); tapN = t - tapT < 1 ? tapN + 1 : 1; tapT = t; H.tap(); if (tapN === 5) { tapN = 0; if (demo && !demo.out) stopDemo(); else startDemo(); }
    });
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
        const span = T.half / PPD + 5, first = Math.floor((T.shown - span) / 5) * 5;
        for (let i = 0; i < ticks.length; i++) {
            const deg = first + i * 5, x = dA(T.shown, deg) * PPD, d = Math.round(((deg % 360) + 360) % 360) % 360;
            const major = d % 15 === 0, north = d === 0, a = fade(x, vis), t = ticks[i].style;
            const w = north ? 2 : 1.5, h = north ? 18 : major ? 13 : 7;
            t.width = `calc(${w} * var(--u))`; t.height = `calc(${h} * var(--u))`; t.marginLeft = `calc(${x - w / 2} * var(--u))`;
            t.background = north ? RED : major ? C.t : `var(--skl, ${C.d})`; t.opacity = a;          // 兩端淡掉
        }
        const deg0 = Math.round(((T.shown % 360) + 360) % 360) % 360;
        if (deg0 !== T.lastDeg) { T.lastDeg = deg0; tnum.textContent = deg0; }
        const oct = Math.round((((T.shown % 360) + 360) % 360) / 45) % 8;
        if (oct !== T.lastOct) { if (T.lastOct >= 0) T.pulse = 1; T.lastOct = oct; }
        tring.style.transform = `scale(${1 + 0.07 * Math.sin(T.pulse * Math.PI)})`;
        tring.style.visibility = T.intro > 0.15 ? 'visible' : 'hidden';
        dialRot.setAttribute('transform', `rotate(${-T.shown})`);
    }
    // 說明框抽屜（DzDrawer）：平常收起來，只在左邊留一條白線；點一下或撥一下就彈出來；打開時往左撥收回去
    const D = { open: 0, target: 0, vel: 0, dragging: false, moved: false, start: 0, dx: 0, dy: 0, x0: 0, y0: 0, baseX: M, baseY: M };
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
    let saTop = 0, saR = 0, saB = 0, saL = 0; const safeTop = () => saTop;
    hit.addEventListener('pointerdown', e => { hit.setPointerCapture(e.pointerId); H.touch(); D.dragging = true; D.moved = false; D.start = D.open; D.dx = D.dy = 0; D.x0 = e.clientX; D.y0 = e.clientY; D.t0 = now(); D.vel = 0; });
    hit.addEventListener('pointermove', e => {
        if (!D.dragging) return;
        D.dx = (e.clientX - D.x0) / U(); D.dy = (e.clientY - D.y0) / U();
        if (Math.abs(D.dx) > 8) D.moved = true;
        if (!D.moved) return;
        if (D.start < 0.5 && mapOn && leftHid && flat()) return;                       // 收著的是圖：往右拉＝把圖拉出來（放開的時候）
        const w = Math.max(info.offsetWidth / U() + D.baseX + 12, 1);
        D.open = clamp(D.start + D.dx / w, -0.02, 1.04);
        if (D.start < 0.5 && D.dx < 0) D.open = 0;
    });
    const dEnd = () => {
        if (!D.dragging) return; D.dragging = false;
        if (D.start < 0.5 && mapOn && leftHid && flat()) { if (!D.moved || D.dx > 30) setLeftHidden(false); return; }      // 左邊的圖收著：點線、往右拉＝先把圖拉回來；再點一次才是說明框
        if (!D.moved || (D.start < 0.5 && Math.abs(D.dx) <= 30 && now() - D.t0 < 0.4)) { D.open = D.start; if (D.target < 0.5) { D.target = 1; H.heavy(); makeRoom(); } else if (Math.abs(D.dy) > 90) H.swipe(); return; }   // 點白線也可以打開（手指按下去多少會滑一點，一樣算點）；打開著上下滑：一樣重重的一下
        const was = D.start > 0.5;
        const nw = !was ? (Math.abs(D.dx) > 30 || D.open > 0.35) : !(D.dx < -40 || D.open < 0.6);
        if (was && !nw && onLeft()) { setLeftHidden(true); return; }             // 往左撥收起：左邊的圖一起收
        if (nw !== was) H.heavy(); else H.swipe();
        D.target = nw ? 1 : 0; if (nw) makeRoom();
    };
    const makeRoom = () => { if (mapOn && mapBig && !roomy()) mapBig = 0; if (mapOn && !upOnly && !roomy()) { mapOn = false; refresh(); } };   // 放不下就先把大地圖縮回去，再不行才收地圖
    hit.addEventListener('pointerup', dEnd); hit.addEventListener('pointercancel', dEnd);

    let streetFromTable = false;
    //   直拿：第一排 ?─刻度尺─指北針，第二排＝回到模型（右邊留給 3D 位置圖），再下面是說明框（跟按鈕列一樣寬）
    //   橫拿：都放得進第一排：?、回到模型─刻度尺─指北針
    function skyLayout() {
        const W = innerWidth / U(), pt = innerHeight > innerWidth, next = M + HT + M, eW = streetFromTable ? (exit.offsetWidth / U() || 270) + M : 0;
        exit.style.left = `calc(${pt ? M : next} * var(--u) + env(safe-area-inset-left))`; exit.style.top = `calc(${pt ? next : M} * var(--u) + env(safe-area-inset-top))`;
        D.baseY = pt && eW ? next + HT + M : next;
        info.classList.toggle('side', !pt); info.style.width = pt ? `calc(${Math.min(W - 2 * M, 996)} * var(--u))` : '';
        T.half = clamp(W / 2 - Math.max(saL, saR) / U() - 2 * M - HT - (pt ? 0 : eW), 200, 700); tape.style.width = `calc(${T.half * 2} * var(--u))`;   // 左右都離旁邊的東西 42
        if (D.target > 0.5 && (open || mapOn && !upOnly) && !roomy()) D.target = 0;      // 轉成橫的之後放不下
    }

    // ---------------------------------------------------------------- 收起：畫面四邊，同一邊的東西一起滑走，只留一條線（0.62 上下、0.72 四邊）
    //   下面＝按鈕列、滑桿、往前走的箭頭；上面＝?、回到模型、刻度尺、指北針、標題、狀態；左邊＝說明框（平常就是一條線）、模型畫面的平面圖；右邊＝街景的 3D 位置圖
    //   地圖收起來的時候小人也不出來
    //   往那一邊滑＝收起來；點那條線、或往回滑＝拉出來。震動：收＝輕的兩下、拉出來＝重的一下
    const dline = el('div', 'dz dz-fold'); dline.id = 'dz-dline';
    const tline2 = el('div', 'dz dz-fold'); tline2.id = 'dz-tline2';
    const rline = el('div', 'dz', null, '<i></i>'); rline.id = 'dz-rline';
    const lline = el('div', 'dz', null, '<i></i>'); lline.id = 'dz-lline';      // 模型畫面用的（街景左邊本來就有說明框的那條線）
    for (const [e, s, f] of [[dline, '拉出下面的按鈕', () => setDockHidden(false)], [tline2, '拉出上面那一排', () => setTopHidden(false)], [rline, '拉出右邊的地圖', () => setRightHidden(false)], [lline, '拉出左邊的地圖', () => setLeftHidden(false)]]) {   // 鍵盤也按得到
        e.tabIndex = 0; e.setAttribute('role', 'button'); e.setAttribute('aria-label', s); e.addEventListener('keydown', k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); f(); } });
    }
    let dockHid = false, dockTuck = false, topHid = false, rightHid = false, leftHid = false, leftBox = false, eatClick = false, dockHT = 0, topHT = 0, rightHT = 0, leftHT = 0, modeFree = 1, chipFree = 1, tfWas = -1;
    const sm = x => x * x * (3 - 2 * x);
    function setDockHidden(h) { if (!h && dockTuck) { if (mapOn && mapBig) mapBig = 0; else D.target = 0; H.heavy(); return; } if (dockHid === h) return; dockHid = h; if (h) { if (open) close(); H.double(); } else H.heavy(); }
    function setTopHidden(h) { if (topHid === h) return; topHid = h; if (h) H.double(); else H.heavy(); }
    const mapHid = () => flat() ? leftHid : rightHid;                           // 現在這張地圖在的那一邊收起來了沒有：平面圖在左、3D 圖在右
    function setRightHidden(h) { if (rightHid === h) return; rightHid = h; if (h) { if (!flat()) mapBig = 0; H.double(); } else { H.heavy(); if (D.target > 0.5 && !roomy()) D.target = 0; } }
    // 左邊：說明框和平面圖一起收；拉出來的時候，收之前有的都回來
    function setLeftHidden(h) {
        if (leftHid === h) return; leftHid = h;
        if (h) { leftBox = D.target > 0.5; D.target = 0; if (flat()) mapBig = 0; H.double(); }
        else { if (leftBox) { D.target = 1; if (!roomy()) D.target = 0; } leftBox = false; H.heavy(); }
    }
    const onLeft = () => mapOn && !leftHid && flat() && mapA > 0.5;      // 左邊現在有沒有圖
    const SW = { id: null, zone: 0, x: 0, y: 0, done: false };
    const swStart = (zone, go) => e => {                                      // go＝按在往前走的箭頭上
        if (SW.id !== null || tut.on) return;
        eatClick = false; Object.assign(SW, { id: e.pointerId, zone, go: !!go, x: e.clientX, y: e.clientY, t: now(), was: wide || !!open, done: false });
    };
    // 0.76 下面那一整條（按鈕列旁邊、箭頭那一帶，跟畫面一樣寬）：往上滑、點一下＝展開按鈕；收成一條線的時候＝先拉出來
    //   街景裡這一條也能轉頭：往上滑才算展開，往別的方向滑照樣轉（跟刻度尺那一排同一種做法）；模型畫面只有按鈕列四周那一圈
    //   0.78 往前走的箭頭還在的時候，在這一帶往上滑＝告訴他點兩下可以往前（按鈕列不動，箭頭才不會跑掉）；點一下、或從按鈕上往上滑，照樣是展開
    const footTop = () => innerHeight - saB - (sm(dockHT) > 0.5 ? (skyHide ? M + TCH + 80 : 80) : M + DH + M + (skyHide ? TCH : 0)) * U();
    const unlock = up => { lastTouch = now(); if (dockHid || dockTuck) setDockHidden(false); else if (!wide) { wide = true; if (up) H.swipe(); else H.tap(); } };
    dock.addEventListener('pointerdown', swStart(1)); dline.addEventListener('pointerdown', swStart(3));
    chip.addEventListener('pointerdown', swStart(2)); tline2.addEventListener('pointerdown', swStart(4)); rline.addEventListener('pointerdown', swStart(5)); lline.addEventListener('pointerdown', swStart(7));
    exit.addEventListener('pointerdown', swStart(2));
    addEventListener('pointerdown', e => {                                    // 刻度尺只有線，手指會直接碰到畫面：從那一排往上滑也算收起來
        if (!skyHide || topHid || e.target.closest?.('.dz')) return; const q = tape.getBoundingClientRect(); if (SW.id === null && e.clientX > q.left && e.clientX < q.right && e.clientY < q.bottom + M * U()) { swStart(6)(e); onGrab?.('wait', e.pointerId); }
    }, true);
    addEventListener('pointerdown', e => {
        if (tut.on || SW.id !== null || !e.isPrimary || doc.body.dataset.mode === 'start' || (mapOn && mapBig) || e.clientY < footTop() || e.target.closest?.('.dz')) return;
        swStart(8)(e); if (skyHide) onGrab?.('wait', e.pointerId); else { e.stopPropagation(); H.touch(); }
    }, true);
    addEventListener('pointermove', e => {
        if (e.pointerId !== SW.id || SW.done) return;
        const u = U(), dx = (e.clientX - SW.x) / u, dy = -(e.clientY - SW.y) / u;   // y 朝上（跟 App 一樣）
        if (SW.zone === 5) { if (dx < -40 && Math.abs(dx) > Math.abs(dy)) { setRightHidden(false); SW.done = true; } return; }
        if (SW.zone === 7) { if (dx > 40 && Math.abs(dx) > Math.abs(dy)) { setLeftHidden(false); SW.done = true; } return; }
        if (SW.zone === 6 && Math.hypot(dx, dy) > 50 && !(dy > 50 && dy > Math.abs(dx))) { onGrab?.('go'); SW.done = true; return; }       // 不是往上滑＝在轉頭
        if (SW.zone === 8 && Math.hypot(dx, dy) > 50) { const up = dy > 50 && dy > Math.abs(dx); if (up && goSeen()) { onGrab?.('fold'); goHint(true); } else { if (SW.was) close(); if (up && !SW.was) { if (skyHide) onGrab?.('fold'); unlock(true); } else if (skyHide) onGrab?.('go'); } SW.done = true; return; }
        if (Math.abs(dy) <= Math.abs(dx)) return;
        if (SW.zone === 1 && dy < -70) { if (wide || open) { H.swipe(); close(); } else setDockHidden(true); SW.done = true; eatClick = true; }   // 展開著：先收成一排；已經一排：收成一條線
        else if (SW.zone === 1 && dy > 50 && goSeen() && (SW.go || SW.was)) { goHint(true); SW.done = true; eatClick = true; }                   // 從箭頭往上滑（或按鈕已經全部展開了）：點兩下可以往前
        else if (SW.zone === 1 && dy > 50 && !wide) { H.swipe(); lastTouch = now(); wide = true; SW.done = true; eatClick = true; }                // 往上滑：展開
        else if (SW.zone === 3 && dy > 40) { setDockHidden(false); SW.done = true; }
        else if ((SW.zone === 2 || SW.zone === 6) && dy > 50) { if (SW.zone === 6) onGrab?.('fold'); setTopHidden(true); SW.done = true; eatClick = true; }
        else if (SW.zone === 4 && dy < -40) { setTopHidden(false); SW.done = true; }
    });
    const swEnd = (e, cancel) => {
        if (e.pointerId !== SW.id) return;
        const u = U(), d = Math.hypot(e.clientX - SW.x, e.clientY - SW.y) / u;
        if (!SW.done && !cancel && d < 25) { if (SW.zone === 3) setDockHidden(false); else if (SW.zone === 8 || (SW.zone === 1 && e.target === dock)) { if (SW.zone === 8) onGrab?.('tap'); if (SW.was) { if (SW.zone === 8) close(); } else if (now() - SW.t < 0.4) unlock(false); } else if (SW.zone === 4) setTopHidden(false); else if (SW.zone === 5) setRightHidden(false); else if (SW.zone === 7) setLeftHidden(false); }   // 點一下那條線：拉出來
        setTimeout(() => { eatClick = false; }, 0);                           // 按鈕自己的 click 會先到（被吃掉），之後就恢復
        SW.id = null;
    };
    addEventListener('pointerup', e => swEnd(e, false)); addEventListener('pointercancel', e => swEnd(e, true));
    // 滑走的那一下，手指下面的按鈕不算按到
    const eats = b => b.addEventListener('click', e => { if (eatClick) { eatClick = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    eats(exit);
    function tickFold(dt) {
        const sp = dt / 0.28;
        dockTuck = !open && !dockHid && (skyHide && (!mapOn || upOnly) && D.target > 0.5 && !roomy() || mapOn && mapBig > 0 && innerWidth > innerHeight && mapRoom(0) < 560);   // 後半：橫拿比較矮，地圖放大時按鈕列先收成一條線，地圖才夠大
        dockHT = moveTo(dockHT, dockHid || dockTuck ? 1 : 0, sp); topHT = moveTo(topHT, topHid ? 1 : 0, sp); rightHT = moveTo(rightHT, rightHid ? 1 : 0, sp); leftHT = moveTo(leftHT, leftHid ? 1 : 0, sp);
        const kd = sm(dockHT), kt = sm(topHT);
        // 畫面很矮（手機橫拿、有網址列）時，高的滑桿卡會碰到上面那一排：標題、狀態先淡掉，卡片收起來就回來
        const ct = open ? (innerHeight - saTop - saB - open.card.offsetHeight) / U() - 2 * M - DH : 1e9, free = (v, low) => moveTo(v, ct < low + G ? 0 : 1, sp * 1.5);
        modeFree = free(modeFree, M + HT); chipFree = free(chipFree, M + HT + modeA * (HT + M));
        dock.style.transform = `translate(-50%, calc(${kd * (DH + 60)} * var(--u)))`;
        dock.style.opacity = 1 - kd; dock.style.pointerEvents = kd < 0.5 ? '' : 'none'; dock.style.visibility = kd < 1 ? '' : 'hidden';   // 看不到的就不要讓鍵盤選到
        dline.style.opacity = kd; dline.style.pointerEvents = kd > 0.5 ? 'auto' : 'none'; dline.style.visibility = kd > 0 ? '' : 'hidden';
        chip.style.opacity = chipA * chipFree * (1 - kt); chip.style.pointerEvents = chip.style.opacity > 0.5 ? 'auto' : 'none';
        chip.style.transform = `translate(-50%, calc(${modeA * (HT + M) - kt * 300} * var(--u)))`;   // 上方那顆在的時候，狀態膠囊往下讓一排
        modeEl.style.opacity = modeA * modeFree * (1 - kt); modeEl.style.pointerEvents = +modeEl.style.opacity > 0.5 ? 'auto' : 'none';
        modeEl.style.transform = `translate(-50%, calc(${-kt * 300} * var(--u)))`;
        if (kt !== tfWas) { tfWas = kt; doc.documentElement.style.setProperty('--tf', kt.toFixed(4)); for (const e of [tut.btn, exit, dial, camB]) e.style.visibility = kt < 1 ? '' : 'hidden'; }
        tline2.style.opacity = kt; tline2.style.pointerEvents = kt > 0.5 ? 'auto' : 'none'; tline2.style.visibility = kt > 0 ? '' : 'hidden';
        // 左右的線：地圖在那一邊、收著的時候才有；兩條一樣高（街景左邊的線是說明框的，本來就在）
        const ly = `translateY(calc(${D.baseY + info.offsetHeight / U() / 2 - 100} * var(--u) + ${saTop}px))`;
        for (const [e, a] of [[rline, mapOn && !upOnly && !flat() ? sm(rightHT) : 0], [lline, mapOn && !skyHide ? sm(leftHT) : 0]]) { e.style.opacity = a; e.style.pointerEvents = a > 0.5 ? 'auto' : 'none'; e.style.visibility = a > 0 ? '' : 'hidden'; e.style.transform = ly; }
        // 往前走的箭頭：街景裡才有；滑桿、大地圖開著、正在走、說明框長到碰到它的時候先不出來，跟按鈕列一起收。學會了就不再出現
        const meet = D.target > 0.5 && D.baseY + info.offsetHeight / U() + G > (innerHeight - saTop - saB) / U() - 2 * M - DH - GOH;
        goA = moveTo(goA, skyHide && canGo && !goKnow && !open && !(mapOn && mapBig) && !meet ? 1 : 0, dt * 5); const ga = goA * (1 - kd);
        goBtn.style.opacity = ga; goBtn.style.pointerEvents = ga > 0.5 ? 'auto' : 'none'; goBtn.style.visibility = ga > 0 ? '' : 'hidden'; goBtn.style.transform = `translateY(calc(${kd * (DH + 60)} * var(--u)))`;
    }
    // 0.72 往前走的箭頭：點一下＝說明怎麼用，點兩下＝往面對的方向走。0.80 每次從模型進街景都會出現，點兩下走過去之後，這一趟就不再出現；打開教學也會再出現
    let goKnow = false; const setGoKnow = v => { goKnow = v; };
    const goBtn = el('button', 'dz', null, `<svg viewBox="-70 ${-GOH} 140 ${GOH}"><path d="M-67 -3L0 ${3 - GOH}L67 -3" fill="none" stroke="${C.t}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`); goBtn.id = 'dz-go'; goBtn.type = 'button'; goBtn.setAttribute('aria-label', '往前移動：點兩下');
    let goA = 0, goT = -9, canGo = false;
    const goSeen = () => goA * (1 - sm(dockHT)) > 0.5, goHint = up => { goT = -9; if (up) H.swipe(); else H.tap(); toast('雙擊兩下往前移動', 1800); };
    goBtn.addEventListener('pointerdown', swStart(1, true)); eats(goBtn);
    goBtn.addEventListener('click', () => { const t = now(); if (t - goT < 0.45) { goT = -9; toastUntil = 0; H.double(); onForward?.(); } else { goHint(); goT = t; } });

    // ---------------------------------------------------------------- 0.55 我的設計／規劃圖
    //   我的設計：一鍵開關。打開時記下所有數值，再按一次整組還原（回到按之前的樣子）；畫面只換光，不蓋色塊
    //   規劃圖：另外一顆。模型上每一區塗上規劃的光色（2200K 琥珀、3000K 暖白）、每一區釘一個標籤；光點淡掉
    let snap = null, snapMode = -1, modeOffAt = -1, modeNext = 0, modeA = 0, modeStars = '';
    // 分區資料還沒載到（網路斷過）：說明一下、重新下載，好了再打開；不要顯示「開」卻沒有變化
    let planWait = false;
    function withPlan(open) {
        if (Plan.Ready || !needPlan) return true;
        H.tap(); if (planWait) return false;                                  // 還在下載：這一下也要有感覺
        planWait = true; toast('分區資料下載中…', 20000);
        needPlan().then(() => { toast('分區資料好了', 1000); open(); }, () => toast('分區資料讀不到，檢查網路後再按一次', 4000)).finally(() => { planWait = false; });
        return false;
    }
    // 我的設計＝自己固定的一整組（Plan.SET、Plan.MODE）：每一條滑桿跟著切換慢慢換過去，再按一次換回按之前的
    //   開著（和切換途中）所有面板都鎖住：之前調的（線條、特效、大小…）不會混進設計，設計也不會被滑桿帶走
    const designLock = () => { if (!snap) return false; lastTouch = now(); toast('先關掉「我的設計」再調', 2500); return true; };
    const locked = p => demoLock() || (p?.key !== 'real' && designLock());       // 原貌跟燈光設定無關，我的設計開著也可以調；其他（色相也是）都鎖
    const paintK = () => (demo ? 1 - sm(demo.k) : 1) * (1 - Plan.Mix * Plan.Mix * (3 - 2 * Plan.Mix));      // 換的顏色留幾成：DEMO、我的設計有自己的光色
    function tickDesign() {
        Paint.k = paintK(); if (!snap || demo) return;
        const done = !Plan.On && Plan.Mix <= 0, k = done ? 0 : Plan.Mix * Plan.Mix * (3 - 2 * Plan.Mix);
        let moved = false;
        all.forEach((p, i) => { const v = snap[i] + (Plan.SET[p.key] - snap[i]) * k; if (v !== p.get()) { p.set(v); p.hstep = hstep(p, v); moved = true; } });
        if (done) { snap = null; snapMode = -1; save(); }
        if (moved || done) { applyTableParams(); refresh(); buildTracks(); }
    }
    // 上方那顆的星星數：「現在」用按之前的設定，「我的設計」用固定的那組
    const lightNow = () => Object.fromEntries(all.map((p, i) => [p.key, snap ? snap[i] : p.get()]).filter(([k]) => k in Plan.SET));

    // ---------------------------------------------------------------- 0.73 DEMO：所有效果自己一直輪流（節目表在 demo.js），停的時候整組恢復成按之前的樣子
    //   開著時滑桿、動態、我的設計、規劃圖都交給 DEMO（碰了會提示怎麼停）；看四周、走路、撥光點、地圖照常
    //   開始、停止各用 0.6 秒接過去；k＝接到幾成、out＝正在恢復
    let demo = null;
    const demoLock = () => { if (!demo) return false; lastTouch = now(); toast('DEMO 播放中，連按指南針五下就會停', 2500); return true; };
    function startDemo() {
        H.heavy(); toast('DEMO 開始', 1200); if (skyHide) onDemo?.(true); if (demo) { demo.out = false; return; }      // 在街景：走到最好看的那個地方（app.js 的 demoGo）
        const real = Real.want; Real.want = 0; if (open?.real) open = null; lookHint(false);                         // 原貌開著的話先回到光點，停了再打開
        letGo?.(); if (!Plan.Ready) needPlan?.().catch(() => { });
        if (snap && !Plan.On) { all.forEach((p, i) => p.set(snap[i])); snap = null; snapMode = -1; }      // 我的設計正在關掉的途中：先換完
        const v = all.map(p => p.get());
        demo = { t0: now(), v, keep: snap || v, mode: tablePrm.motionMode, keepMode: snap && snapMode >= 0 ? snapMode : tablePrm.motionMode, hue: prm.hue, real, plan: Plan.On, k: 0, out: false, next: 0, s: null };
        doc.body.classList.add('dz-demo');
    }
    function stopDemo() { H.double(); toast('恢復原狀', 1200); demo.out = true; onDemo?.(false); }
    function tickDemo(t, dt) {
        if (!demo) return; const m = demo, s = m.s = show(t - m.t0, skyHide); m.k = moveTo(m.k, m.out ? 0 : 1, dt / 0.6); const k = sm(m.k);
        all.forEach((p, i) => { if (p.key in s) { const v = m.v[i] + (s[p.key] - m.v[i]) * k; p.set(v); p.hstep = hstep(p, v); } });
        prm.hue = m.hue + (s.hue - m.hue) * k;
        tablePrm.motionMode = m.out ? m.mode : s.mode; Plan.On = m.out ? m.plan : s.plan && Plan.Ready;
        const done = m.out && m.k <= 0 && Math.abs(Plan.Mix - (m.plan ? 1 : 0)) < 1e-3;                    // 我的設計也切回去了才算停好
        if (done) { demo = null; Real.want = m.real; doc.body.classList.remove('dz-demo'); save(); }
        applyTableParams(); if (done || t > m.next) { m.next = t + 0.2; refresh(); if (open || done) buildTracks(); }      // 按鈕上的數字每秒更新 5 次就夠
    }
    function setDesign(on) {
        if (on === Plan.On || (on && !withPlan(() => setDesign(true)))) return;
        if (on) {
            if (!snap) { snap = all.map(p => p.get()); snapMode = tablePrm.motionMode; }   // 還在換回去的途中又按開：沿用原本記下的那組
            Plan.On = true; Plan.Diagram = false; Modes.set(Plan.MODE); H.heavy();
        } else {
            Plan.On = false;
            if (snap && snapMode >= 0) { Modes.set(snapMode); save(); }              // 滑桿由 tickDesign 慢慢換回去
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
    // 上方那顆：現在看的是哪一個（標題＋一行說明）；關掉時顯示「現在的大直」2.5 秒
    const modeEl = el('div', 'dz dz-panel', null, '<b></b><span></span>'); modeEl.id = 'dz-mode';
    modeEl.addEventListener('pointerdown', swStart(2));                       // 0.62 在上面往上滑＝收起（跟狀態膠囊一樣）
    const modeText = modeEl.querySelector('b'), modeSub = modeEl.querySelector('span');
    const modeVisible = () => (Plan.On && !demo) || Plan.Diagram || (modeOffAt > 0 && now() < modeOffAt);
    function refreshMode() {
        if (Plan.Diagram) { modeText.textContent = '規劃圖'; modeSub.textContent = '大直 2040 照明分區'; }
        else if (Plan.On) {
            const r = planStars?.(lightNow()); if (r) modeStars = '看得到的星 ' + r[0] + ' → ' + r[1] + ' 顆';
            modeText.textContent = '我的設計'; modeSub.textContent = modeStars || '照明分區＋夜空額度';
        } else { modeText.textContent = '現在的大直'; modeSub.textContent = '已回到按之前的設定'; }
        fitTop(modeEl);
    }
    // 規劃圖的分區標籤：一個白點＋一條白線＋黑底的框（標題＋規則）；怎麼擺看 placeLabels
    const ZL_TITLE = ['E1 保護區', '山腳緩衝帶', 'E2 住宅・文教', 'E3 北安路'];
    const ZL_SUB = [['雞南山・2200K', '只留感應步道燈'], ['離山 50 公尺・琥珀光', '每盞 ≤ 35%・燈背向山'], ['3000K・每盞 ≤ 35%', '22:00 關招牌'], ['3000K・每盞 ≤ 70%', '23:00 關看板']];
    const zlEl = el('div', 'dz'); zlEl.id = 'dz-zl';
    const zls = ZL_TITLE.map((t, z) => {
        const r = el('div', 'z', zlEl, '<svg><path class="ln"/><circle class="dt" r="2.3"/></svg>'), ln = r.querySelector('.ln');
        const pl = el('div', 'dz-panel pl', r, `<b>${t}</b><span>${ZL_SUB[z][0]}</span><span>${ZL_SUB[z][1]}</span>`);
        return { r, pl, ln, d: null };
    });
    let zlKey = -1, zlPad = M - 12;
    function tickPlan(dt) {
        if (skyHide && Plan.Diagram) { Plan.Diagram = false; refresh(); }           // 規劃圖只在模型上看
        const mv = modeVisible() && !skyHide;
        if (mv && now() > modeNext) { modeNext = now() + 1; refreshMode(); }
        modeA = moveTo(modeA, mv ? 1 : 0, dt * 4);
        const a = skyHide ? 0 : Plan.DFade; zlEl.style.opacity = a;
        if (a <= 0.01) return;
        // 可以放的範圍：左右、上緣跟「?」那一排對齊，下緣在按鈕列（和打開的滑桿、小地圖）上面，都空 M
        let sp = zoneScreen?.() || []; if (sp.some(p => p && !Number.isFinite(p[0] + p[1])) || sp.box?.some(v => !Number.isFinite(v))) sp = [];
        zls.forEach((L, z) => { L.r.style.display = sp[z] ? '' : 'none'; });      // 先顯示才量得到寬高
        const u = U(), pt = innerHeight > innerWidth, W = innerWidth, m = M * u, mapV = mapA > 0.5 && !leftHid, low = open ? open.card : mapV ? mapEl : null, mid0 = !!open || mapBig > 0;      // mid0＝下面那個東西在正中間（滑桿、大地圖）；小地圖在角落
        const up = !topHid, tops = [up && modeA > 0.5 && modeEl, up && chip.classList.contains('on') && chip].filter(Boolean), mb = (sp.box || [W / 2, innerHeight / 2, W / 2, innerHeight / 2]).slice();
        const safe = [saL + m, saTop + (topHid ? 60 * u : m + (pt ? Math.max(1, tops.length) : 1) * (HT + M) * u), W - saR - m, innerHeight - saB - (2 * M + DH + (60 - 2 * M - DH) * sm(dockHT)) * u];
        if (!pt && safe[3] - safe[1] < 2 * zls[2].pl.offsetHeight + m) { safe[1] = saTop + m; safe[0] += (HT + M) * u; }        // 橫拿又太矮：從「?」那一排開始排，左邊讓開「?」
        const room = (safe[3] - saTop - m) / u, tiny = !pt && room < 2 * 199 + M, pp = tiny ? clamp(((room - G) / 2 - 140) / 2, 10, M - 12) : M - 12;   // 橫拿又很矮（手機瀏覽器有網址列）：同一欄兩個框只空 G，框裡的上下留白照剩下的高度縮，四個才都看得到
        if (pp !== zlPad) { zlPad = pp; zlEl.style.setProperty('--pp', pp.toFixed(1)); }
        if (tiny) safe[3] = safe[1] + 2 * zls[2].pl.offsetHeight + G * u;
        const hole = pt && mapV && !mapBig ? [W / 2 - (42 + M) * u, W / 2 + (42 + M) * u, safe[1] + (124 + M) * u] : null;           // 直拿：小人站在上面中間，框可以站他兩邊
        if (low && !mid0) { const q = low.getBoundingClientRect(); if (q.top < safe[3] && q.bottom > safe[1]) { if (q.top + q.bottom > safe[1] + safe[3]) safe[3] = Math.min(safe[3], q.top - m); else safe[1] = Math.max(safe[1], q.bottom + m); } }      // 小地圖（左下角，或被拖到別的地方）：框排在它上面或下面
        else if (pt && low) safe[3] -= low.offsetHeight + m + (open ? 0 : MAN_H * u);                                          // 直拿：滑桿或大地圖（上面站著小人）在下面
        if (!pt) for (const e of [mid0 && low, ...tops, mapV && !mapBig && peg]) if (e) { const h = e.offsetWidth / 2; mb[0] = Math.min(mb[0], W / 2 - h); mb[2] = Math.max(mb[2], W / 2 + h); }   // 橫拿：框排在標題、狀態、滑桿和小人的兩邊
        const at = placeLabels(zls.map((L, z) => sp[z] || null), zls.map(L => [L.pl.offsetWidth, L.pl.offsetHeight]), mb, safe, u, pt, zlKey, !chip.dataset.s, hole, tiny ? G : M), dp = devicePixelRatio || 1, px = v => Math.round(v * dp) / dp, mid = v => (Math.floor(v * dp) + 0.5) / dp;   // mid＝對在一格像素的正中間：四條線才會一樣粗
        const turn = !!at && at.key !== zlKey; zlKey = at ? at.key : -1; const k = a < 0.05 ? 1 : Math.min(1, dt * 10);
        // 點被自己的框、滑桿卡、小地圖或按鈕列蓋住，或框超出範圍：這一個先淡掉，位子夠了再出來（邊界留一點，才不會一直閃）
        //   框碰到別的東西（「?」、標題、狀態、滑桿、地圖、小人、按鈕列）也一樣。換排法（上下、左右對調）時不滑過去，先淡掉、換好位子再出來，才不會互相穿過
        const rect = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, busy = zls.some(L => L.hop && L.o > 0);
        const cov = [low, dockHT < 0.5 ? dock : null].filter(Boolean).map(rect), obs = [...cov, ...[up && tut.btn, up && !demo && camB, ...tops, mapV && !open && peg].filter(Boolean).map(rect)];
        const man = mapV && !open ? rect(peg) : null; if (man) { man[0] += 11 * u; man[2] -= 11 * u; man[1] -= 12 * u; }   // 小人：只算畫出來的寬度（框比他寬），頭上多留一點
        zls.forEach((L, z) => {
            const p = sp[z]; if (!p) { L.d = null; L.o = 0; L.hop = false; return; }
            const e0 = L.hid ? 14 * u : 4 * u, inR = q => p[0] > q[0] - e0 && p[0] < q[2] + e0 && p[1] > q[1] - e0 && p[1] < q[3] + e0;
            const b = at.box[z], t = [b[0], b[1], ...at.end[z]];
            if (!L.d || k === 1 || (L.hop && L.o <= 0)) { L.d = t; L.hop = false; } else if (turn && Math.hypot(t[0] - L.d[0], t[1] - L.d[1]) > 24 * u) L.hop = true;
            if (!L.hop) L.d = L.d.map((v, n) => v + (t[n] - v) * k);
            const d = [L.d[0] - p[0], L.d[1] - p[1], L.d[2] - p[0], L.d[3] - p[1]], w = b[2] - b[0], h = b[3] - b[1];
            L.hid = L.hop || (mapOn && mapBig && !open) || (busy && !(L.o > 0)) || !!at.bad?.[z] || inR(b) || cov.some(inR) || b[1] < safe[1] - 3 || b[3] > safe[3] + 3 || obs.some(q => L.d[0] < q[2] + 2 && L.d[0] + w > q[0] - 2 && L.d[1] < q[3] + 2 && L.d[1] + h > q[1] - 2) || !!man && hits([L.d[2], L.d[3]], p, L.hid ? [man[0] - 4 * u, man[1] - 4 * u, man[2] + 4 * u, man[3] + 4 * u] : man);   // 最後：引線會劃過小人也先淡掉（劃過標題、地圖不管：手拿著看時會太常不見）。看地球儀時全部先收起來：點都在球後面
            L.o = moveTo(L.o ?? 0, L.hid ? 0 : 1, k === 1 ? 1 : dt * (L.hop ? 10 : 6)); L.r.style.opacity = L.o;
            const x = mid(p[0]), y = mid(p[1]); L.r.style.transform = `translate(${x}px, ${y}px)`; L.pl.style.transform = `translate(${px(p[0] + d[0]) - x}px, ${px(p[1] + d[1]) - y}px)`;
            const q = `M0 0L${d[2].toFixed(2)} ${d[3].toFixed(2)}`; if (q !== L.q) L.ln.setAttribute('d', L.q = q);
        });
    }

    // ---------------------------------------------------------------- 地圖（「地圖」按鈕）＋小人
    //   模型畫面：左下角平面圖（0.59；0.72 照 Google 地圖那張縮圖的比例和擺法：橫的、大圓角、離左邊和按鈕列都是 M）。北朝上，只用點和線 —— 房子外框、雞南山邊界是線；你＝一個點＋兩條線夾出看的方向；一圈細框
    //   街景：右上角 3D 位置圖（0.72；0.77 起街景裡只有這一張）。沒有框，你面對的方向朝上，四周的房子照真的高度立起來（map3d.js）
    //   0.76 點任何一張＝3D 圖飛到中間、地面捲成一顆地球儀（沒有框）：一指拖＝轉地球儀（甩一下會再轉一段）、兩指縮放、兩指轉＝轉方向、兩指一起上下滑＝換角度；再點一下、或點外面＝縮回去
    //   小的時候位置固定，不能拖走；往旁邊滑＝收成一條線（圖不會跟著手指跑）
    //   小人（0.80 重做，man.js）：打開地圖時站在螢幕上方正中間；地圖放大時站在地球儀頂上。他做的事只看畫面真的在發生什麼，不照固定的秒數：
    //     走路、等載入＝面對我們往前走，到了才停；轉頭看＝往那邊走；轉地球儀＝在球頂上跑，腳跟著球面走（球轉多快跑多快，球停了才停）；都沒有＝站著不動；
    //     拖著的時候像被拎著後頸，晃來晃去、手腳亂揮；放開 → 跳下去，越掉越小，縮到不見的那一刻就是到了（街景還沒好就掉慢一點）
    const { x0: X0, z0: Z0, w: NX, h: NY } = Plan.A, SPAN_STREET = 180, PEG_LIFT = 110;                                       // 地圖範圍＝模型範圍
    const MAN_K = 1.15, MAN_H = Math.round(124 * MAN_K), MAN_CV = 250, M3W = 360, M3H = 330, M3R = 85, M3P = 50;               // 放大時小人站在地球儀上，要留多高；小人的畫布多大；3D 圖的寬高、看得到幾公尺、往下看幾度
    const BALL0 = 120 + 0.16 * Math.min(NX, NY), BALL_MIN = 90, BALL_MAX = BALL0 * 1.35, BALL_P = 65;                             // 地球儀的半徑（公尺，越小＝拉得越近）、往下看幾度
    const dim = el('div', 'dz'); dim.id = 'dz-dim'; let dimA = 0;
    const mapEl = el('div', 'dz'); mapEl.id = 'dz-map';
    el('div', 'fr', mapEl); const mapVw = el('div', 'vw', mapEl), mapCv = el('canvas', '', mapVw), mctx = mapCv.getContext('2d'), meCv = el('canvas', '', mapVw), ectx = meCv.getContext('2d');   // 兩張：地圖的線、你在哪裡（轉頭時只重畫最後這張）
    const m3El = el('div', 'dz'); m3El.id = 'dz-m3'; const m3Cv = el('canvas', '', m3El);
    const peg = el('div', 'dz', null, '<div class="hit"></div><canvas class="mn"></canvas>'); peg.id = 'dz-peg';
    const pegHit = peg.querySelector('.hit'), manCv = peg.querySelector('.mn'), manCx = manCv.getContext('2d');
    let mapOn = false, mapBig = 0, big3 = 0, mapA = 0, m3A = 0, pegA = 0, mapC = [X0 + NX / 2, Z0 + NY / 2], mapSpan = SPAN_STREET, mapImg = null, mapJob = null, mapKey = '', posKey = '', bigAt = -9, mapWas = false;   // mapBig：1＝地球儀開著
    let pegId = null, pegXY = [0, 0], pegD0 = [0, 0], pegOver = false, pegMove = false, pegPos = null, pegScale = 1, pegX = 0, pegSlot = M + 124;
    function ensureMap() {
        if (mapImg || mapJob || !mapLines) return;
        mapJob = mapLines().then(r => {
            if (!r) { mapJob = null; return; }
            const path = (p, s) => { const q = new Path2D(); for (let k = 0; p && k < s.length; k++) for (let i = s[k], e = k + 1 < s.length ? s[k + 1] : p.length / 2, i0 = i; i < e; i++) q[i === i0 ? 'moveTo' : 'lineTo'](p[i * 2], -p[i * 2 + 1]); return q; };
            mapImg = [[path(r.ep, r.es), C.d], [path(r.bp, r.bs), C.t]];         // 雞南山的邊界：次要的灰；房子外框：白
        }).catch(e => { console.warn('小地圖圖層失敗', e); mapJob = null; });
    }
    // 3D 圖：第一次要用的時候才下載；這支手機不能多開一個 3D 畫面的話就不出來，平面圖照常
    let m3 = null, m3Wait = false, m3Job = null, m3Bad = !map3D, m3Yaw = 0, m3Pitch = BALL_P, ballR = BALL0, ballC = [X0 + NX / 2, Z0 + NY / 2], spin = [0, 0], m3V = null, m3Key = '', m3At = { x: X0 + NX / 2, y: 0, z: Z0 + NY / 2, head: 0 }, m3E = 0, m3Asp = 1, m3From = null;
    function ensure3D() {
        if (m3 || m3Job || m3Bad) return;
        m3Job = map3D().then(b => { const m = makeMap3D(m3Cv); if (!m) { m3Bad = true; return; } m.load(b); m3 = m; }).catch(e => { console.warn('3D 位置圖失敗', e); m3Bad = e.final !== false; }).finally(() => { m3Job = null; });      // 網路斷掉（final＝false）：恢復後會再抓；檔案壞掉才放棄
    }
    const rows = () => topHid ? 0 : skyHide ? (innerHeight > innerWidth ? 2 : 1) : (modeA > 0.5) + chip.classList.contains('on');   // 上面中間有幾排（街景：刻度尺、回到模型；模型：標題、狀態）
    const topRows = () => topHid ? 0 : (modeA > 0.5) + chip.classList.contains('on');
    function mapRoom(t) {                                                    // 地球儀有多高可以用（t＝1：按鈕列收成線時多出來的也算）；上面要留小人站的地方
        const b = 2 * M + DH + (t ? (60 - 2 * M - DH) * sm(dockHT) : 0);
        return (innerHeight - saTop - saB) / U() - b - (M + rows() * (HT + M) + MAN_H);
    }
    // 地球儀的畫布：正方形，球佔八成（四周留給往外長的房子，沒有框）；直拿＝跟畫面一樣寬
    const ballS = () => clamp(mapRoom(1) / 0.9, 300, innerHeight > innerWidth ? Math.min(1080, innerWidth / U()) : 760 * clamp(innerHeight / U() / 1080, 1, 1.5)), bigH = () => 0.9 * ballS();      // bigH＝從按鈕列上緣（空 M）到球頂多高
    // ---- 0.73 介面固定：圖的位置只看畫面方向和按鈕列，手指拖不動；會壓到別的東西的時候先淡掉，那個東西關了就回來
    const item = e => ({ e, x: 0, y: 0, w: 0, h: 0, ok: false }), IF = item(mapEl), IS = item(m3El), flat = () => !skyHide || m3Bad;      // flat＝現在是左下角的平面圖（模型畫面；街景裡這支手機開不出立體圖時也用它）
    const rectOf = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
    // 小的時候：點一下＝放大；往自己那一邊滑＝那一邊收起來
    function press(it, can, tap) {
        let d = null;
        it.e.addEventListener('pointerdown', e => { if (tut.on || d || !can()) return; it.e.setPointerCapture(e.pointerId); H.touch(); d = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), far: 0, done: false }; });
        it.e.addEventListener('pointermove', e => {
            if (!d || d.done || e.pointerId !== d.id) return; const u = U(), out = (e.clientX - d.x) / u * (it === IF ? -1 : 1), dy = Math.abs(e.clientY - d.y) / u; d.far = Math.max(d.far, Math.hypot(out, dy));
            if (out > 50 && out > dy) { d.done = true; (it === IF ? setLeftHidden : setRightHidden)(true); }
        });
        const end = e => { if (!d || e.pointerId !== d.id) return; const q = d; d = null; if (!q.done && q.far < 14 && e.type === 'pointerup' && now() - q.t < 0.4) tap(); };
        it.e.addEventListener('pointerup', end); it.e.addEventListener('pointercancel', end);
    }
    function setBig(b) {
        if (b === mapBig || MAN.jump) return;                                  // 小人還在往下掉：地球儀等他落地再收
        if (b && !m3) { ensure3D(); if (m3Bad) { toast('這支手機開不出立體地圖', 2000); return; } toast('立體地圖載入中…', 20000); m3Wait = true; }
        mapBig = b; spin = [0, 0]; if (!b) { H.double(); return; }
        bigAt = now(); m3From = flat() ? IF : IS; m3Yaw = 0; m3Pitch = BALL_P; ballR = BALL0; ballC = [m3At.x, m3At.z]; clampBall(); if (D.target > 0.5 && !roomy()) D.target = 0; H.heavy();
    }
    press(IF, () => mapA > 0.5 && !mapBig, () => setBig(1)); press(IS, () => m3A > 0.5 && !mapBig, () => setBig(1));
    // 每幀：現在這張圖在哪裡、有沒有被別的東西佔住
    function layoutItems(dt, street, pegR) {
        if (!mapOn) return;
        const u = U(), pt = innerHeight > innerWidth, L0 = saL + M * u, R = innerWidth - saR - M * u, T0 = saTop + (2 * M + HT) * u, low = innerHeight - saB - M * u, g = M * u - 1, obs = [], add = e => { if (e.offsetWidth) obs.push(rectOf(e)); };
        if (!topHid) { add(tut.btn); add(camB); if (street) { if (streetFromTable) add(exit); add(tape); add(dial); } else { if (modeA > 0.5) add(modeEl); if (chip.classList.contains('on')) add(chip); if (demo) add(dial); } }
        let dk = null; if (dockHT < 0.5) { const w = (wide ? L.w1 : L.w0) * u, y = innerHeight - saB - (M + (wide ? L.h1 : L.h0)) * u; obs.push(dk = [innerWidth / 2 - w / 2, y, innerWidth / 2 + w / 2, innerHeight]); }
        if (street && D.target > 0.5) { const x = saL + D.baseX * u, y = saTop + D.baseY * u; obs.push([x, y, x + info.offsetWidth, y + info.offsetHeight]); }
        if (pegR) obs.push(pegR);
        const put = (it, w, h, x, y) => { Object.assign(it, { w, h, x, y }); return !obs.some(o => x < o[2] + g && x + w > o[0] - g && y < o[3] + g && y + h > o[1] - g); };
        const fw = MW * u, fh = MH * u, side = !dk || L0 + fw + M * u <= dk[0] + 1, fy = (side ? low : dk[1] - M * u) - fh;          // 平面圖＝左下角：旁邊放得下就貼到底，不然在按鈕列上面（按鈕展開時跟著往上，像剛才一樣排在它上面）
        const y0 = mapA > 0 && IF.w === fw ? IF.y + (fy - IF.y) * Math.min(1, dt * 14) : fy; IF.ok = put(IF, fw, fh, L0, fy) && flat(); IF.y = y0;
        const s3 = pt ? Math.min(1, (R - innerWidth / 2 - (42 + M) * u) / (M3W * u)) : 0.9, w3 = M3W * s3 * u;      // 直拿又窄的手機（寬 360）：跟中間的小人差幾個像素，縮一點點才放得下，不能整張不見
         IS.ok = put(IS, w3, M3H * s3 * u, R - w3, T0) && !flat();                          // 3D 圖＝右上角：第二排的高度（上面收起來也不動）
    }
    const inR = (x, y, r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom, vwRect = () => mapVw.getBoundingClientRect(), m3Rect = () => m3El.getBoundingClientRect();
    const inMap = (x, y) => mapA > 0.5 && inR(x, y, vwRect()), in3D = (x, y) => m3A > 0.5 && !!m3V && inR(x, y, m3Rect());
    const toReal = (x, y) => { const r = vwRect(), k = mapSpan / Math.max(r.width, 1); return [mapC[0] + (x - r.left - r.width / 2) * k, mapC[1] - (y - r.top - r.height / 2) * k]; };
    const toReal3 = (x, y) => { const r = m3Rect(); return m3V && toGround(m3V, (x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); };      // 沒點到球：null
    // 3D 圖的鏡頭：小的時候從你後上方往下看；放大的途中（m3E 0→1）地面慢慢捲成球、鏡頭退到看得到整顆球
    const look3 = () => { const e = m3E, p = m3At; return view3D([p.x, p.y, p.z], p.head + m3Yaw * e, M3P + (m3Pitch - M3P) * e, M3R, m3Asp, e > 0 ? { c: ballC, R: ballR, e } : null, m3 && m3.ready ? m3.ground : null); };
    // 轉地球儀。正中間不會轉到模型外面太遠：看得到的那一面一直是滿的
    function clampBall() { const m = 0.45 * ballR, f = (v, a, n) => n > 2 * m ? clamp(v, a + m, a + n - m) : a + n / 2; ballC = [f(ballC[0], X0, NX), f(ballC[1], Z0, NY)]; }
    function roll(dx, dy) {                                                      // 手指走幾個畫面像素：球面跟著走一樣遠
        const k = ballR / Math.max(BALL_R * m3El.clientWidth / 2, 1), a = (m3At.head + m3Yaw) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), was = ballC;
        ballC = [ballC[0] + (s * dy - c * dx) * k, ballC[1] + (c * dy + s * dx) * k]; clampBall(); m3V = look3(); return Math.hypot(ballC[0] - was[0], ballC[1] - was[1]) > 1e-3;
    }
    function stick3(g, x, y) {                                                   // 讓地面上的 g 轉到畫面的 (x, y) 下面：兩指縮放、轉的時候圖都黏著手指
        for (let i = 0; i < 3; i++) { m3V = look3(); const q = g && toReal3(x, y); if (!q) break; const dx = g[0] - q[0], dz = g[1] - q[1], k = Math.min(1, ballR / Math.max(Math.hypot(dx, dz), 1e-6)); ballC = [ballC[0] + dx * k, ballC[1] + dz * k]; clampBall(); }
        m3V = look3();
    }
    const onBall = (x, y) => { const r = m3Rect(); return Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) < BALL_R * r.width / 2 * 0.8; };
    // 地球儀的手勢。點一下縮回去（剛放大的 0.45 秒內不算，習慣點兩下的人才不會一放大就縮回去）；電腦：滾輪縮放、按右鍵或 Shift 拖＝轉
    const MP = new Map(), turnBy = (dx, dy) => { const k = 180 / Math.max(m3El.clientWidth, 1); m3Yaw = (m3Yaw - dx * k) % 360; m3Pitch = clamp(m3Pitch + dy * k * 0.6, 35, 88); m3V = look3(); }; let down = null, pinch = null, hap = 0; const swB = makeSwipe();
    const two = () => { const [a, b] = [...MP.values()]; return { d: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1), a: Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
    const hold = () => { const q = two(); return { ...q, R: ballR, yaw: m3Yaw, pitch: m3Pitch, g: toReal3(...q.mid), act: 0 }; };
    m3El.addEventListener('contextmenu', ev => ev.preventDefault()); mapEl.addEventListener('contextmenu', ev => ev.preventDefault());
    m3El.addEventListener('pointerdown', ev => {
        if (!mapBig || tut.on) return;
        m3El.setPointerCapture(ev.pointerId); MP.set(ev.pointerId, [ev.clientX, ev.clientY]); spin = [0, 0];
        if (MP.size === 1) { swB.begin(); down = { t: now(), moved: 0, turn: ev.pointerType === 'mouse' && (ev.button === 2 || ev.shiftKey), at: ev.timeStamp, v: [0, 0] }; H.touch(); }
        else if (MP.size === 2) { pinch = hold(); hap = 0; H.touch(); }
    });
    m3El.addEventListener('pointermove', ev => {
        if (!MP.has(ev.pointerId)) return;
        const prev = MP.get(ev.pointerId); MP.set(ev.pointerId, [ev.clientX, ev.clientY]); if (!mapBig) return;
        if (pinch && MP.size === 2) {
            const q = two(), tick = v => { hap += Math.abs(v); if (hap > 0.12 && swB.hit()) hap = 0; }; if (down) down.moved = 99;      // 縮放、轉：每一格喀一下
            const tw = ((q.a - pinch.a) % 360 + 540) % 360 - 180, my = (q.mid[1] - pinch.mid[1]) / U();
            if (!pinch.act) {      // 先看哪個動作先明顯：兩指一起上下＝角度；捏、轉＝縮放和方向。從分出來的那一刻開始算，不會跳一下
                const act = Math.abs(Math.log(q.d / pinch.d)) > 0.08 || Math.abs(tw) > 6 ? 1 : Math.abs(my) > 36 ? 2 : 0; if (act) pinch = { ...hold(), act }; return;
            }
            if (pinch.act === 2) { const p = clamp(pinch.pitch + my * 0.12, 35, 88); tick((p - m3Pitch) / 60); m3Pitch = p; m3V = look3(); return; }
            const R = clamp(pinch.R * pinch.d / q.d, BALL_MIN, BALL_MAX), y = pinch.yaw - tw; tick(Math.abs(Math.log(R / ballR)) + Math.abs(y - m3Yaw) / 120); ballR = R; m3Yaw = y; clampBall(); stick3(pinch.g, ...q.mid); return;
        }
        if (!down || MP.size !== 1) return;
        const dx = ev.clientX - prev[0], dy = ev.clientY - prev[1], s = Math.max((ev.timeStamp - down.at) / 1000, 0.004), q = 1 - Math.exp(-s / 0.05); down.at = ev.timeStamp; down.v = [down.v[0] + (dx / s - down.v[0]) * q, down.v[1] + (dy / s - down.v[1]) * q];
        down.moved += Math.hypot(dx, dy) / U(); if (down.moved < 14) return;
        if (down.turn) turnBy(dx, dy); else if (onBall(...prev) && onBall(ev.clientX, ev.clientY)) stick3(toReal3(...prev), ev.clientX, ev.clientY); else roll(dx, dy);
        swB.move(Math.hypot(dx, dy) / U());
    });
    const mUp = ev => {
        if (!MP.has(ev.pointerId)) return;
        MP.delete(ev.pointerId); if (MP.size < 2) pinch = null;
        if (MP.size > 0 || !down) return;
        const t = now(); if (ev.type === 'pointerup' && down.moved < 14 && t - down.t < 0.4 && t - bigAt > 0.45) setBig(0);
        else if (ev.type === 'pointerup' && down.moved < 99 * 99 && !down.turn && ev.timeStamp - down.at < 80 && down.moved >= 14) spin = down.v;      // 甩一下：再轉一段慢慢停
        down = null;
    };
    m3El.addEventListener('pointerup', mUp); m3El.addEventListener('pointercancel', mUp);
    m3El.addEventListener('wheel', ev => { ev.preventDefault(); if (!mapBig) return; const g = toReal3(ev.clientX, ev.clientY); ballR = clamp(ballR * Math.exp(ev.deltaY * 0.0015), BALL_MIN, BALL_MAX); clampBall(); stick3(g, ev.clientX, ev.clientY); }, { passive: false });
    // 點地球儀外面的畫面：縮回去
    let outT = 0, outXY = null; addEventListener('pointerdown', e => { outXY = mapOn && mapBig && !tut.on && e.isPrimary && !e.target.closest?.('.dz') ? [e.clientX, e.clientY] : null; outT = now(); }, true);
    addEventListener('pointerup', e => { if (outXY && mapBig && now() - outT < 0.4 && now() - bigAt > 0.45 && Math.hypot(e.clientX - outXY[0], e.clientY - outXY[1]) < 25 * U()) setBig(0); outXY = null; }, true);
    // 小人：抓起來、拖著走（腳在手指上方一點）、放下。只碰一下不動他
    pegHit.addEventListener('pointerdown', e => {
        if (pegA < 0.5 || tut.on || pegId !== null || MAN.jump) return;
        pegHit.setPointerCapture(e.pointerId); pegId = e.pointerId; pegXY = pegD0 = [e.clientX, e.clientY]; pegOver = true; pegMove = false; H.touch();
    });
    pegHit.addEventListener('pointermove', e => {
        if (e.pointerId !== pegId) return;
        pegXY = [e.clientX, e.clientY]; if (!pegMove) { if (Math.hypot(e.clientX - pegD0[0], e.clientY - pegD0[1]) <= 20 * U()) return; pegMove = true; H.heavy(); Object.assign(MAN, { th: 0, om: 0, lg: 0, lo: 0, vx: 0 }); MAN.wk.w = 0; }
        const fy = e.clientY - PEG_LIFT * U(), over = inMap(e.clientX, fy) || (in3D(e.clientX, fy) && !!toReal3(e.clientX, fy));
        if (over !== pegOver) { pegOver = over; H.tick(); }                    // 拖進／拖出地圖：喀一下
    });
    const pegUp = (e, ok) => {
        if (e.pointerId !== pegId) return;
        pegId = null; if (!pegMove) return;                                    // 只點一下小人：哪裡都不去
        const fx = e.clientX, fy = e.clientY - PEG_LIFT * U(), on3 = in3D(fx, fy), g = on3 ? toReal3(fx, fy) : inMap(fx, fy) ? toReal(fx, fy) : null;
        const went = ok && (g ? onPegDrop?.({ map: true, x: g[0], z: g[1] }) : on3 && mapBig ? (toast('放在地球儀上再放開', 1500), false) : onPegDrop?.({ map: false, px: fx, py: fy }));
        if (went) MAN.jump = Object.assign(newJump(MAN.pose, went), { x: fx, y: fy, g: mapBig ? g : null, ok: true }); else H.double();      // 放對地方：跳下去（went＝估計幾秒後會到）；不對：回到原來站的地方
    };
    pegHit.addEventListener('pointerup', e => pegUp(e, true)); pegHit.addEventListener('pointercancel', e => pegUp(e, false));
    for (const c of [mapCv, meCv, manCv]) c.addEventListener('contextrestored', () => { mapKey = posKey = MAN.key = ''; });      // 手機把畫布收回再還回來：全部重畫
    // 小人現在在做什麼。th＝身體被甩到哪（度，正＝腳往右）、lg＝腿；都是會晃的彈簧：手指往右拉，腳先落在左邊，停下來再晃幾下
    const MAN = { t: 0, th: 0, om: 0, lg: 0, lo: 0, vx: 0, pose: STAND, jump: null, wk: newWalk(), was: '', key: '', vf: 0, vr: 0, foot: null, on: false, hd: null, vh: 0, turn: false, jog: false, hold: 0 };
    const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
    // 他現在該怎麼走 → { yaw 面向哪裡, rate 一秒幾圈（兩步）, run 0 走／1 小跑步, big 步子多大 }，沒有在動＝null
    //   往前走、等載入：面對我們往前走；能站的地方偏左偏右，身體最多只轉 12°（再多腳就像側面走了）。轉頭看：慢慢轉＝往那邊慢走，轉越快身體越側；轉快＝整個側過去小跑步（使用者 12-24：「依照速度變成現在慢走 跟小跑步的兩種樣子」）
    //   球：他站在球頂（看得到的最上緣），腳下那一點在地圖上走多快、往哪走，他就怎麼跑 → 球面往右轉，他就往左跑，腳才不會打滑；球轉到底停住、甩完慢下來，他也一起
    function gait(dt, pose) {
        const k = t => 1 - Math.exp(-dt / t), hd = pose ? pose.head : null;
        let dh = hd !== null && MAN.hd !== null ? wrap(hd - MAN.hd) : 0; MAN.hd = hd; if (Math.abs(dh) > 60 || pose?.still) dh = 0;      // 一格就轉超過 60°＝換地方、換方向，不是在轉頭
        if (dt > 0) MAN.vh += (dh / dt - MAN.vh) * k(0.1);
        if (mapBig && m3E >= 1) {
            const a = (m3At.head + m3Yaw) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), r = m3Pitch * Math.PI / 180 * ballR, g = [ballC[0] + s * r, ballC[1] + c * r], q = MAN.foot || g; MAN.foot = g;
            if (dt > 0) { const x = (g[0] - q[0]) / dt / ballR, z = (g[1] - q[1]) / dt / ballR; MAN.vf += (x * s + z * c - MAN.vf) * k(0.07); MAN.vr += (x * c - z * s - MAN.vr) * k(0.07); }
        } else { MAN.foot = null; MAN.vf = MAN.vr = 0; }
        const w = Math.hypot(MAN.vf, MAN.vr); MAN.on = w > (MAN.on ? 0.05 : 0.10); MAN.turn = !mapBig && Math.abs(MAN.vh) > (MAN.turn ? 5 : 10);
        // 走還是跑，只有兩種：過了線（轉頭一秒 45°、球面一秒 0.6 個半徑）就跑，掉到線的 0.65 倍以下超過 0.25 秒才走回來 → 在線的附近、左右來回甩都不會一直換
        const q = MAN.on ? w / 0.6 : MAN.turn ? Math.abs(MAN.vh) / 45 : 0; if (q > (MAN.jog ? 0.65 : 1)) { MAN.jog = true; MAN.hold = 0.25; } else if ((MAN.hold -= dt) <= 0) MAN.jog = false; const run = MAN.jog ? 1 : 0;
        if (typeof pose?.run === 'number') return { yaw: 180 - 12 * Math.tanh(pose.run / 20), rate: pose.gait[0], run: 0, big: pose.gait[1] };
        if (MAN.on) return { yaw: Math.atan2(MAN.vr, MAN.vf) * 180 / Math.PI, rate: clamp(0.85 + 0.75 * w, 0.9, 2.2), run, big: run ? clamp(0.55 + 0.35 * w, 0.7, 1) : 0.7 + 0.3 * Math.min(w, 1) };
        if (MAN.turn && run) return { yaw: MAN.vh > 0 ? 90 : 270, rate: clamp(Math.abs(MAN.vh) / 80, 1.25, 2.2), run, big: clamp(0.45 + Math.abs(MAN.vh) / 300, 0.65, 0.9) };
        if (MAN.turn) return { yaw: 180 - 62 * Math.tanh(MAN.vh / 70), rate: Math.min(0.9 + Math.abs(MAN.vh) / 120, 1.6), run: 0, big: 0.7 };
        return null;
    }
    // 落地。ok＝到了：地球儀跟著收掉（已經淡掉了），新的街景在這一刻出來；不是（沒去成）：他回到原來站的地方
    function landed(J) { MAN.jump = null; pegA = 0; if (J.ok) { H.heavy(); mapBig = big3 = m3A = mapA = 0; } else H.double(); J.done?.(); }
    // 最後 0.5 秒（正在縮到不見）過了幾成；0＝還沒
    const falling = () => { const J = MAN.jump; return J && J.ok && J.end && J.t > JUMP_UP ? clamp01(J.e) : 0; };
    function tickMan(dt, u, go, tx, ty, on, sk, homeK) {                        // go＝gait()；tx、ty＝不拖的時候站哪裡（腳）
        const J = MAN.jump, held = pegId !== null && pegMove; let P, no = 0, mode, s = 1, h = 0, a = pegA;
        if (held) {
            mode = 'held'; const k = Math.min(1, dt * 30), gx = pegXY[0], gy = pegXY[1] - PEG_LIFT * u, x0 = pegX; pegX += (gx - pegX) * k; pegSlot += (gy - pegSlot) * k; pegScale += (MAN_K - pegScale) * Math.min(1, dt * 12); a = 1;
            const v = dt > 0 ? (pegX - x0) / u / dt : 0; MAN.vx += (v - MAN.vx) * Math.min(1, dt * 14); const aim = -clamp(MAN.vx * 0.034, -68, 68);
            for (let i = 0, d = Math.min(dt, 0.05) / 4; i < 4; i++) { MAN.om += ((aim - MAN.th) * 75 - MAN.om * 4.2) * d; MAN.th += MAN.om * d; MAN.lo += ((MAN.th - MAN.lg) * 60 - MAN.lo * 6) * d; MAN.lg += MAN.lo * d; }
            MAN.t += dt; no = Math.floor(MAN.t * 8); P = heldPose(MAN.t * MAN_FPS, clamp(MAN.th, -80, 80), clamp(MAN.lg - MAN.th, -38, 38), clamp(0.6 + Math.abs(MAN.vx) / 2500, 0, 1));
        } else if (J) {
            mode = 'jump'; if (stepJump(J, dt)) { landed(J); a = 0; }
            const q = jumpPose(J); P = q.pose; s = Math.max(q.s, 0.001); h = q.h * MAN_K; no = Math.floor(J.t * 8);
            if (!J.up && J.t > 0.24) { J.up = true; H.tap(); }                  // 蹬出去輕輕一下；落地重的一下在 landed
            if (J.end && J.t > JUMP_UP && !J.fell) { J.fell = true; J.fall?.(); }      // 開始縮到不見：原本的街景這時候散開
            // 腳下是地球儀上的那一點（球被轉動，他也跟著）；轉到背面就先看不到他
            const r = J.g && mapBig && m3V && m3Rect(), g = r && toScreen(m3V, [J.g[0], m3 ? m3.ground(...J.g) : 0, J.g[1]]), x = g ? r.left + (g[0] + 1) / 2 * r.width : J.x, y = g ? r.top + (1 - g[1]) / 2 * r.height : J.y, b = g && toReal3(x, y);
            if (MAN.jump) { a = g && !(b && Math.hypot(b[0] - J.g[0], b[1] - J.g[1]) < 0.12 * ballR) ? 0 : 1; pegX = x; pegSlot = y; pegScale = MAN_K; } else { pegX = tx; pegSlot = ty; pegScale = on ? MAN_K : 1; }
        } else {
            const far = Math.hypot(tx - pegX, ty - pegSlot) / u; pegX += (tx - pegX) * sk; pegSlot += (ty - pegSlot) * homeK; pegScale += ((on ? MAN_K : 1) - pegScale) * Math.min(1, dt * 12);
            if (far > 60 && MAN.was === 'held') { mode = 'held'; MAN.t += dt; no = Math.floor(MAN.t * 8); P = heldPose(MAN.t * MAN_FPS, MAN.th *= Math.exp(-dt * 8), 0, 0.6); }      // 沒放到地圖上：手腳還在亂揮，飄回去才站好
            else if (stepWalk(MAN.wk, dt, go)) { mode = go && go.run > 0.3 ? 'run' : 'walk'; no = Math.floor(now() * 8); P = walkPose(MAN.wk); } else { mode = 'stand'; P = STAND; }
        }
        MAN.pose = P; MAN.was = mode; peg.style.opacity = a; peg.style.pointerEvents = a > 0.5 && !J ? 'auto' : 'none';
        peg.style.transform = `translate(${pegX - 42 * u}px, ${pegSlot - (124 + h) * u}px) scale(${pegScale * s})`; pegPos = [pegX, pegSlot];
        if (a <= 0) return;
        const dpr = Math.min(devicePixelRatio || 1, 3), mk = u * dpr * MAN_K, W = Math.round(MAN_CV * mk), key = P === STAND ? 'stand,' + W : [mode, no, W, JSON.stringify(P)].join();      // 站著：畫一次就不再動
        if (key === MAN.key) return;
        MAN.key = key; if (manCv.width !== W) manCv.width = manCv.height = W; manCx.setTransform(1, 0, 0, 1, 0, 0); manCx.clearRect(0, 0, W, W); manCx.setTransform(mk, 0, 0, -mk, W / 2, W / 2); drawMan(manCx, manLines(P), no, C.t);
    }
    function tickMap(dt) {
        const tableMode = !skyHide, pose = mapPose?.() || null, u = U(), pt = innerHeight > innerWidth, vis = mapOn && !upOnly && doc.body.dataset.mode !== 'start', kL = sm(leftHT), kR = sm(rightHT);
        if (mapBig && !MAN.jump && (!vis || open || mapWas !== tableMode)) mapBig = 0; mapWas = tableMode;      // 進出街景：地球儀先縮回去
        if (vis) { ensureMap(); ensure3D(); if (mapBig && m3 && m3Wait) { m3Wait = false; toastUntil = 0; } }
        // 小人站哪裡：平常在螢幕上方正中間（上面那些框的下面）；地球儀開著時站在它頂上；拖著時跟著手指
        const box = !tableMode && D.target > 0.5, end = box && pt ? D.baseY + info.offsetHeight / u : rows() * (HT + M), slotX = box && !pt ? Math.max(0, 2 * M + info.offsetWidth / u + 42 - innerWidth / u / 2) : 0;
        const sx = innerWidth / 2 + slotX * u, sy = (end + (topHid && !box ? 60 : M) + 124) * u + saTop;
        if (tableMode && demo && pose) dialRot.setAttribute('transform', `rotate(${-pose.head})`);
        layoutItems(dt, !tableMode, vis && !open ? [sx - 42 * u, sy - 124 * u, sx + 42 * u, sy] : null);
        const e2 = sm(big3 = moveTo(big3, mapBig && m3 ? 1 : 0, dt / 0.42)), F = big3 > 0 && m3From || IS;
        mapA = moveTo(mapA, vis && !open && !mapBig && IF.ok ? 1 : 0, dt * 5); m3A = moveTo(m3A, vis && !open && m3 && (mapBig || (IS.ok && F === IS)) ? 1 : 0, dt * 5); pegA = moveTo(pegA, vis && !open && !mapHid() && !LK.on ? 1 : 0, dt * 5);
        const bot = innerHeight - saB - ((2 * M + DH) + (60 - (2 * M + DH)) * sm(dockHT)) * u, S = ballS() * u;                       // 地球儀：球的下緣在按鈕列正上方，按鈕列收起來就往下
        const jf = 1 - sm(clamp01((falling() - 0.3) / 0.7)), da = 0.55 * e2 * m3A * jf; if (da !== dimA) dim.style.opacity = dimA = da;      // jf＝小人正在縮到不見：地球儀跟著淡掉
        const out = it => it === IF ? -kL * (it.x + it.w + 40 * u) : kR * (innerWidth - it.x + 40 * u);      // 整張滑到畫面外
        // 平面圖
        const w = MW, h = MH, st1 = mapEl.style;
        st1.width = w * u + 'px'; st1.height = h * u + 'px'; st1.transform = `translate(${IF.x + out(IF)}px, ${IF.y}px) scale(${0.96 + 0.04 * mapA})`;
        st1.opacity = mapA * (1 - kL); st1.pointerEvents = mapA > 0.5 && kL < 0.5 ? 'auto' : 'none';
        // 3D 圖：從小的那一張長到中間，變成地球儀
        const mix = (a, b) => a + (b - a) * e2, w3 = mix(F.w, S), h3 = mix(F.h, S), x3 = mix(F.x + (mapBig ? 0 : out(F)), innerWidth / 2 - S / 2), y3 = mix(F.y, bot - 0.9 * S), st3 = m3El.style, a3 = m3A * jf * (1 - (mapBig ? 0 : F === IF ? kL : kR));
        st3.width = w3 + 'px'; st3.height = h3 + 'px'; st3.transform = `translate(${x3}px, ${y3}px)`; st3.opacity = a3; st3.pointerEvents = a3 > 0.5 ? 'auto' : 'none'; st3.zIndex = big3 > 0 ? 41 : '';
        if (tableMode) mapC = [X0 + NX / 2, Z0 + NY / 2]; else if (pose) mapC = [pose.x, pose.z];                                      // 平面圖：模型畫面看整塊模型、街景（開不出立體圖的手機）跟著你
        mapSpan = tableMode ? Math.min(NX, NY * w / h) : SPAN_STREET;
        m3At = !tableMode && pose && pose.y !== undefined ? pose : { x: X0 + NX / 2, y: 0, z: Z0 + NY / 2, head: 0 }; m3E = e2;
        if (mapBig && (spin[0] || spin[1])) { if (!roll(spin[0] * dt, spin[1] * dt) || Math.hypot(...spin) < 12) spin = [0, 0]; else { const f = Math.exp(-dt * 2.4); spin = [spin[0] * f, spin[1] * f]; } }
        if (m3) { m3Asp = w3 / h3; m3V = look3(); }
        // 小人：球轉好了才算他的腳步，同一格就對得上
        const onE = mapBig > 0 && big3 > 0, sk = pegA > 0.05 ? Math.min(1, dt * 12) : 1;
        tickMan(dt, u, gait(dt, pose), onE ? innerWidth / 2 : sx, onE ? y3 + (0.1 * S + 3 * u) : sy, onE, sk, onE && e2 >= 1 && MAN.was !== 'held' ? 1 : sk);
        // 3D 圖的畫面：有變才重畫
        if (m3 && a3 > 0 && w3 > 0) {
            const dpr = Math.min(devicePixelRatio || 1, 3), s = u * dpr, W3 = Math.max(2, Math.round(w3 * dpr)), H3 = Math.max(2, Math.round(h3 * dpr)), me = tableMode ? pose && pose.x > X0 && pose.x < X0 + NX && pose.z > Z0 && pose.z < Z0 + NY ? [pose.x, m3.ground(pose.x, pose.z), pose.z] : null : [m3At.x, m3At.y, m3At.z], hd = pose ? pose.head : 0;
            const key = [m3.gen, W3, H3, me, hd.toFixed(2), m3Yaw * e2, m3Pitch * e2, ballR * e2, ballC[0] * e2, ballC[1] * e2, e2].join();
            if (key !== m3Key) { m3Key = key; if (m3Cv.width !== W3 || m3Cv.height !== H3) { m3Cv.width = W3; m3Cv.height = H3; } m3.draw(m3V, s, me, hd, COL3); }
        }
        if (mapA <= 0 || kL >= 1) return;
        const dpr = Math.min(devicePixelRatio || 1, 3), W = Math.round(w * u * dpr), Hh = Math.round(h * u * dpr), px = W / mapSpan, s = u * dpr;
        const key = [W, Hh, mapC[0], mapC[1], mapSpan, u, mapImg ? 1 : 0].join('|'), meKey = key + (pose ? pose.x + ',' + pose.z + ',' + pose.head : '');
        const page = (cv, cx) => { if (cv.width !== W || cv.height !== Hh) { cv.width = W; cv.height = Hh; } cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, Hh); };
        if (key !== mapKey) {                                                  // 位置、大小都沒變就不用重畫
            mapKey = key; page(mapCv, mctx);
            if (mapImg) {   // 公尺 → 畫面；粗細照畫面算：線 1.5
                mctx.setTransform(px, 0, 0, px, W / 2 - mapC[0] * px, Hh / 2 + mapC[1] * px); mctx.lineJoin = 'round';
                mctx.lineWidth = 1.5 * s / px; for (const [q, c] of mapImg) { mctx.strokeStyle = c; mctx.stroke(q); }
            } else {        // 街景資料還在下載：線還畫不出來
                mctx.font = `${29 * s}px ${getComputedStyle(mapEl).fontFamily}`; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.lineJoin = 'round';
                mctx.strokeStyle = C.s; mctx.lineWidth = 6 * s; mctx.strokeText('載入中…', W / 2, Hh / 2); mctx.fillStyle = C.t; mctx.fillText('載入中…', W / 2, Hh / 2);
            }
        }
        if (meKey !== posKey) {
            posKey = meKey; page(meCv, ectx);
            if (pose) {   // 你在這裡：一個點＋兩條線夾出看的方向
                const x = W / 2 + (pose.x - mapC[0]) * px, y = Hh / 2 - (pose.z - mapC[1]) * px, l = 30 * s;
                ectx.strokeStyle = ectx.fillStyle = C.t; ectx.lineWidth = 2 * s; ectx.beginPath();
                for (const da of [-28, 28]) { const a = (pose.head + da) * Math.PI / 180; ectx.moveTo(x, y); ectx.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); }
                ectx.stroke(); ectx.beginPath(); ectx.arc(x, y, 5 * s, 0, Math.PI * 2); ectx.fill();
            }
        }
    }
    const COL3 = { t: [245 / 255, 245 / 255, 247 / 255, 1], d: [161 / 255, 161 / 255, 166 / 255, 1] };

    // ---------------------------------------------------------------- 0.62–0.64 教學「?」
    const tut = makeTutorial({ el, H, makeSwipe, onOpen: () => { close(); setGoKnow(false); } });
    // 右上角的相機（對著實體模型看）：跟「?」一樣大、一樣高，左右對稱
    const camB = el('button', 'dz dz-panel dz-top dz-pad', null, icon(14)); camB.id = 'dz-cam'; camB.type = 'button'; camB.setAttribute('aria-label', '開相機對準模型'); camB.setAttribute('aria-pressed', 'false');
    camB.addEventListener('click', () => { lastTouch = now(); onCam?.(); }); camB.addEventListener('pointerdown', swStart(2)); eats(camB);
    tut.btn.addEventListener('pointerdown', swStart(2)); eats(tut.btn);       // 0.72 「?」也是上面那一組：往上滑一起收

    // ---------------------------------------------------------------- 每幀
    let lastT = now(), cssU = 0, infoOn = false;
    const syncU = () => { const u = U(); if (u !== cssU) doc.documentElement.style.setProperty('--u', (cssU = u) + 'px'); };   // CSS 和程式用同一個單位（手機有網址列時，100vh 比看得到的高度大）
    function update() {
        requestAnimationFrame(update); syncU();
        const t = now(), dt = Math.min(t - lastT, 0.1); lastT = t;
        tickDemo(t, dt); tickDesign();
        tickToast(t, dt); if (LK.on && toastEl.textContent !== LOOK_TXT) LK.on = false;      // 換成別的提示了
        if ((Real.k > 0.5 && !upOnly) !== dayUI) { dayUI = !dayUI; doc.body.style.setProperty('--skl', dayUI ? C.t : C.d); }      // 原貌：天空是亮的，刻度尺和指北針的灰線換成白的才看得到
        if (held) lastTouch = t;                                               // 手指還按著：不算放著不動
        if (t - lastTouch > 12 && (open || wide)) close();                    // 放著不動 12 秒才自己收回一排
        if (chipHideAt > 0 && t > chipHideAt) { chip.classList.remove('on'); chipHideAt = -1; }
        if ((D.target > 0.5) !== infoOn) { infoOn = !infoOn; refresh(); }       // 說明框也會被白線拉開、往左撥收起、放不下自己收：「說明」那顆跟著亮、滅
        if (dockSky !== skyHide || dockUp !== upOnly) { dockSky = skyHide; dockUp = upOnly; close(); wideT = 0; layout(); skyLayout(); }
        if (wideT !== (wide ? 1 : 0)) { wideT = moveTo(wideT, wide ? 1 : 0, dt / 0.28); applyWide(); }
        if (innerWidth + 'x' + innerHeight !== lastSize) { layout(); skyLayout(); }   // 轉向、或視窗大小變了（分割畫面、摺疊機、電腦拉視窗）都重排
        chipA = moveTo(chipA, skyHide ? 0 : 1, dt * 4);
        tickPlan(dt); tickFold(dt); tut.tick(dt);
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
    addEventListener('pointerdown', e => {
        lastTouch = now(); held = e.isPrimary ? 1 : held + 1;
        if (e.isPrimary && (wide || open) && ![dock, mapEl, m3El, peg, goBtn, open?.card].some(x => x?.contains(e.target)) && !(SW.id === e.pointerId && SW.zone === 8 && goSeen())) close();   // 碰畫面就收回一排；這一下照樣給畫面用（以前第一下會被吃掉，模型拖不動）。第二根手指不算：拖滑桿時手掌碰到畫面不會收
    }, true);
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { held = Math.max(0, held - 1); lastTouch = now(); }, true);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons) held = 0; }, true);   // 滑鼠在視窗外面放開的話收不到 pointerup
    addEventListener('resize', () => letGo?.());                              // 拖到一半轉手機：放開，不然數值會跳掉
    {   // 剛快速滑過（撥光點、滑桿、轉頭）就按按鈕：手機瀏覽器會把那一下拿去停住「甩動」，按鈕收不到 click
        //   → 手指真的按在同一顆上又放開，過 60 毫秒還沒有 click 的，自己補上；之後才到的那個不算
        const pend = new Map(), done = new Map(); let q = null;
        addEventListener('pointerdown', e => { const b = e.pointerType === 'touch' && e.target.closest?.('button, #dz-dial'); if (b) q = { b, id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }; }, true);
        addEventListener('pointermove', e => { if (q && q.id === e.pointerId && Math.hypot(e.clientX - q.x, e.clientY - q.y) > 12) q = null; }, true);
        addEventListener('pointercancel', e => { if (q && q.id === e.pointerId) q = null; }, true);
        addEventListener('pointerup', e => {
            if (!q || q.id !== e.pointerId) return;
            const { b, t } = q; q = null; if (e.timeStamp - t > 450) return;      // 按住不放的不算點
            clearTimeout(pend.get(b)); pend.set(b, setTimeout(() => { pend.delete(b); done.set(b, now()); b.click(); }, 60));
        }, true);
        addEventListener('click', e => {
            const b = e.isTrusted && e.target.closest?.('button, #dz-dial'); if (!b) return;
            if (pend.has(b)) { clearTimeout(pend.get(b)); pend.delete(b); }
            else if (now() - (done.get(b) ?? -9) < 0.4) { e.stopImmediatePropagation(); e.preventDefault(); }
            done.delete(b);
        }, true);
    }
    addEventListener('keydown', e => { lastTouch = now(); if (e.key !== 'Escape') return; if (tut.on) tut.close(); else if (open || wide) close(); });
    addEventListener('pagehide', () => save());
    {   // env(safe-area-inset-*) 的像素值（抽屜、小人、規劃圖的說明框用 JS 算位置，要知道這些數）
        const probe = el('div', 'dz'), cs = getComputedStyle(probe); probe.style.cssText = 'top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
        const read = () => { [saTop, saR, saB, saL] = ['Top', 'Right', 'Bottom', 'Left'].map(k => parseFloat(cs['padding' + k]) || 0); }; read(); addEventListener('resize', read);
    }
    syncU(); layout(); skyLayout(); refresh(); buildTracks();
    requestAnimationFrame(update);

    return {
        setCam(on) { camB.classList.toggle('on', on); camB.setAttribute('aria-pressed', on); },
        load, save, close, toast, toastOff() { toastUntil = 0; }, realOff() { Real.set(0); if (open?.real) close(); else refresh(); }, setStatus, refresh, tut,
        get man() { return { mode: MAN.was, ...MAN.wk, vh: MAN.vh, spin: Math.hypot(...spin), jump: MAN.jump && { t: MAN.jump.t, p: MAN.jump.p, end: MAN.jump.end } }; },      // 小人現在在做什麼（檢查用）
        // 小人正在往下掉：街景好了（ok）或去不成（false）都跟他說一聲 → 0.5 秒內縮到不見，落地才往下走。fall＝開始縮的那一刻要做的事
        land(ok, fall) { const J = MAN.jump; if (!J) { fall?.(); return Promise.resolve(false); } J.end = true; J.ok = ok; J.fall = fall; return new Promise(r => { J.done = () => r(true); setTimeout(() => { if (MAN.jump === J) landed(J); }, (JUMP_UP + JUMP_END) * 1000 + 600); }); },      // 分頁沒顯示的時候畫面不會動：過一下就當作落地
        look: lookHint, get looking() { return LK.on; },                         // 抬頭提示：出來／收掉（done＝真的舉起來了）
        learnGo() { setGoKnow(true); },                                          // 點兩下往前走成功了：這一趟不再出現
        get dockFold() { return sm(dockHT); },
        get mapTop() { return [Math.max(pegA, m3A), (IS.y + IS.h) / innerHeight]; },      // 小人／小地圖現在看得到幾成、到畫面多高的地方（原貌的亮天空要跟著壓暗一點，白線才看得清楚）
        get open() { return !!open; }, get wide() { return wide; },
        get demo() { return demo && demo.s ? { fly: demo.s.fly * sm(demo.k), touch: demo.s.touch, k: demo.k } : null; },        // 0.73 DEMO 開著：街景要散開多少、模型上那根自己動的手指
        set skyHide(v) { skyHide = !!v; if (!v) upOnly = false; }, set canGo(v) { canGo = !!v; },
        // 街景：說明框的內容（HTML）、刻度尺／指北針每幀、進場（刻度尺從中間往兩邊展開）
        setInfo(html) { if (info.innerHTML !== html) info.innerHTML = html; },
        // fromTable＝從模型進來的（有「回到模型」）、sky＝還沒走進街景，只是抬頭看星空
        enterStreet(fromTable, sky = false) { streetFromTable = !!fromTable; upOnly = !!sky; setGoKnow(false); T.intro = 0; T.has = false; D.open = D.target = D.vel = 0; skyLayout(); },   // 說明框一開始收著
        turnStreet(on) { streetFromTable = on; upOnly = !on; skyLayout(); },      // DEMO：抬頭看星空 ↔ 街景，畫面沒有換，只換按鈕
        tick(heading, dt) { tapeTick(heading, dt); },
    };
}
