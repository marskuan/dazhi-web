// 教學「?」：App 0.62–0.64 的 DzTutorial（教學部分）＋ DzDoodle 搬到網頁
//   一頁一個功能，每頁一段循環的手繪線動畫（程式畫的，沒有影片檔）；左右滑或按 ‹ › 換頁；按 ×、點外面就關掉
//   數字（位置、大小、時間）照 App 原始碼；座標＝舞台中心為 0、y 朝上（跟 Unity 一樣），畫的時候才翻過來
//   版面（0.63）：圓角同心（外角 72 − 留白 48 ＝ 內角 24）；字級與間距照黃金比例：頁碼 22 → 內文 36 → 標題 58
//   換頁動態（0.64）：手指拖著內容走（插圖在框裡滑、文字只走 30% 而且淡得快）；放開後滑出去、下一頁從另一邊滑進來；
//     不夠遠就彈回原位；第一頁再往右拉有阻力；頁點跟著滑動的進度變亮
//   0.72 教學的字全部用手寫字：清松手寫體1（作者 游清松 Jason Yu Ching Sung，SIL Open Font License 1.1），裁成用到的字、改名 DzHand；改了文字、有新的字要重新裁一次（data/README.md）
import { icon } from './icons.js';
import { manLines, STAND, heldPose, gaitPose, movePose, jumpAt, lookPose, MAN_FPS } from './man.js';
const HAND = 'DzHand, "Source Han Sans TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif', HAND_URL = new URL('../data/DzHand3.woff', import.meta.url).href;
const clamp01 = x => Math.min(Math.max(x, 0), 1);
const lerp = (a, b, t) => a + (b - a) * t;
const Ph = (t, a, b) => clamp01((t - a) / (b - a));
const Ez = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
const V = (x, y) => [x, y];
const vl = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const va = (a, b) => [a[0] + b[0], a[1] + b[1]];
const vs = (a, b) => [a[0] - b[0], a[1] - b[1]];
const vm = (a, k) => [a[0] * k, a[1] * k];
const Mv = (t, a, b, p, q) => vl(p, q, Ez(Ph(t, a, b)));
const W = [0.961, 0.961, 0.969, 1], ACC = [1, 0.70, 0.42, 1], GREEN = [0.45, 0.95, 0.55, 1];
const Al = (c, a) => [c[0], c[1], c[2], a];
const cl = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
const css = c => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3]})`;
// System.Random 換成固定種子的小亂數（數值跟 App 不同，排法一樣是隨機撒）
const Rng = seed => { let s = seed * 9301 + 49297; return { next() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; } }; };

// ---------------------------------------------------------------- 鉛筆線（App 的 DzDoodle）：像一張一張重畫的素描動畫
//   每秒 12 張（FPS），所有東西（手指、方框、光點）都一格一格動；同一樣東西每兩格重畫一次，各自錯開，不會整片一起跳
//   重畫＝照著上一張描：線的歪法大半是固定的（KEEP），只有一小部分每張不同；歪是慢慢彎，不是每一點各跳各的
//   筆觸：起筆收筆變細、中間粗細跟著力道；隔著一點再描一次淡的；圓多繞一點、頭尾不接；大的面用斜線來回塗
//   開頭（INTRO 秒）一筆一筆畫出來；最後在整張紙上扣掉顆粒＝鉛筆在紙上的顆粒感（邊是硬的，不糊）
const FPS = 12, INTRO = 0.8, KEEP = 0.68;
let nextSeed = 1, frameNo = 0;
const hs = (s, i) => { const x = Math.sin(s * 0.0131 + i * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
const vn = (s, x) => { const i = Math.floor(x); return lerp(hs(s, i), hs(s, i + 1), Ez(x - i)); };          // 平滑的亂數
const redraw = n => n.seed + (Math.floor((frameNo + n.id) / 2) + 1) * 1013;                                 // 這樣東西現在是第幾張
const hand = (n, x) => KEEP * vn(n.seed, x) + (1 - KEEP) * 1.25 * vn(redraw(n), x);                          // 手的歪：大半照舊＋一點點新的
// 一筆：src 折線、k 第幾筆（換一組亂數）、w 粗細、amp 歪多少、rev 畫到幾成
function pencil(ctx, n, src, k, w, amp, rev) {
    if (rev <= 0) return;
    const at = [0]; for (let i = 1; i < src.length; i++) at.push(at[i - 1] + Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]));
    const L = at[at.length - 1]; if (L < 0.5) return;
    const m = Math.max(3, Math.ceil(L / 7)), end = Math.max(1, Math.round(m * Math.min(rev, 1))), o = k * 37.7;
    const A = 2.3 * amp * Math.min(1, L / 70), B = Math.min(5, L * 0.016) * amp * hand(n, o + 500.5);
    const p = []; let q = 0;
    for (let i = 0; i <= end; i++) {
        const d = L * i / m; while (q < src.length - 2 && at[q + 1] < d) q++;
        const a = src[q], b = src[q + 1], sl = Math.max(at[q + 1] - at[q], 1e-4), nx = -(b[1] - a[1]) / sl, ny = (b[0] - a[0]) / sl;
        const off = B * Math.sin(Math.PI * d / L) + A * hand(n, o + d / 80) + 0.28 * A * hand(n, o + 90 + d / 19);
        const c = vl(a, b, (d - at[q]) / sl);
        const pr = lerp(L < 60 ? 0.7 : 0.4, 1, Ez(d / Math.min(16, L * 0.2))) * lerp(L < 60 ? 0.62 : 0.22, 1, Ez((L - d) / Math.min(34, L * 0.3))) * (1 + 0.28 * hand(n, o + 200 + d / 38));
        p.push([c[0] + nx * off, c[1] + ny * off, w * 0.5 * pr]);
    }
    const l = [], r = [];
    for (let i = 0; i < p.length; i++) {
        const a = p[Math.max(i - 1, 0)], b = p[Math.min(i + 1, p.length - 1)], dx = b[0] - a[0], dy = b[1] - a[1], q1 = Math.max(Math.hypot(dx, dy), 1e-4), h = p[i][2];
        l.push([p[i][0] - dy / q1 * h, p[i][1] + dx / q1 * h]); r.push([p[i][0] + dy / q1 * h, p[i][1] - dx / q1 * h]);
    }
    ctx.beginPath(); ctx.moveTo(l[0][0], l[0][1]);
    for (const v of l) ctx.lineTo(v[0], v[1]);
    for (let i = r.length - 1; i >= 0; i--) ctx.lineTo(r[i][0], r[i][1]);
    ctx.closePath(); ctx.fill();
}
// 描第二次：淡一點、細一點、旁邊一點（短的、還有大約三分之一的線不描）
function twice(ctx, n, src, k, w, amp, rev, ca) {
    ctx.globalAlpha = ca; pencil(ctx, n, src, k, w, amp, rev);
    const a = src[0], b = src[src.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (rev < 0.99 || (src.length === 2 && L < 34) || hs(n.seed, k + 700) < -0.35) return;
    const sh = [1.6 * hand(n, k + 800), 1.6 * hand(n, k + 820)];
    ctx.globalAlpha = ca * 0.42; pencil(ctx, n, src.map(v => va(v, sh)), k + 11, w * 0.72, amp * 1.35, 1);
}
function circle(n, rx, ry, k, turn) {
    const a0 = hs(n.seed, k + 300) * Math.PI + 0.22 * hs(redraw(n), k + 301), cnt = Math.min(Math.max(Math.round(Math.max(rx, ry) / 2), 14), 60), ex = 1 + 0.05 * hand(n, k + 302), out = [];
    for (let i = 0; i <= cnt; i++) {
        const u = i / cnt, a = a0 + turn * u, rr = 1 + 0.055 * hand(n, k + 310 + u * 4) + 0.05 * (u - 0.5);
        out.push([Math.cos(a) * rx * rr * ex, Math.sin(a) * ry * rr / ex]);
    }
    return out;
}
// 斜線來回塗滿一個圓
function hatch(n, R, gap) {
    const out = [], c = Math.cos(0.9), s = Math.sin(0.9), m = Math.floor(R * 1.84 / gap);
    for (let i = 0; i <= m; i++) {
        const y = -R * 0.92 + i * gap, x = Math.sqrt(Math.max(R * R * 0.88 - y * y, 0)) * (1 + 0.1 * hand(n, 400 + i * 1.7)), e = i & 1 ? [[x, y], [-x, y + gap * 0.35]] : [[-x, y], [x, y + gap * 0.35]];
        for (const v of e) out.push([v[0] * c - v[1] * s, v[0] * s + v[1] * c]);
    }
    return out;
}
function ink(ctx, n, ca, rev) {
    ctx.fillStyle = css(Al(n.col, 1));
    const w = n.width * 1.12;
    if (n.kind === 'line') { if (n.pts && n.pts.length >= 2) twice(ctx, n, n.pts, 0, w, 1, rev, ca); }
    else if (n.kind === 'box') {
        const x0 = -n.w / 2, x1 = n.w / 2, y0 = -n.h / 2, y1 = n.h / 2, P = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        for (let i = 0; i < 4; i++) {         // 四邊四筆，兩端畫超出去一點
            const a = P[i], b = P[(i + 1) % 4], d0 = vs(b, a), len = Math.hypot(d0[0], d0[1]); if (len < 1) continue;
            const d = vm(d0, 1 / len), nr = [-d[1], d[0]], o = Math.min(8, len * 0.09), e = j => o * (0.35 + 0.65 * Math.abs(hand(n, 600 + i * 9 + j))), z = j => 1.7 * hand(n, 640 + i * 9 + j);
            twice(ctx, n, [va(vs(a, vm(d, e(0))), vm(nr, z(0))), va(va(b, vm(d, e(3))), vm(nr, z(3)))], i, w, 1, clamp01(rev * 4 - i), ca);
        }
    } else if (n.kind === 'ring') {
        const R = Math.max(Math.min(n.w, n.h) * 0.5 - n.width * 0.5, 1);
        ctx.globalAlpha = ca; pencil(ctx, n, circle(n, R, R, 0, Math.PI * 2 * 1.1), 0, w, 0.3, rev);
        if (rev > 0.99 && R > 12) { ctx.globalAlpha = ca * 0.4; pencil(ctx, n, circle(n, R, R, 50, Math.PI * 2 * 0.72), 5, w * 0.72, 0.5, 1); }
    } else if (n.kind === 'dot') {
        const R = n.w / 2; if (rev < 0.5) return;
        if (R <= 16) {                         // 小點、滑桿的圓鈕：鉛筆點一下，不圓
            ctx.globalAlpha = ca; ctx.beginPath();
            for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, rr = R * (1.02 + (R > 8 ? 0.1 : 0.24) * hand(n, i * 3.3)); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
            ctx.closePath(); ctx.fill();
        } else { ctx.globalAlpha = Math.min(1, ca * 1.9); pencil(ctx, n, hatch(n, R, 7.5), 3, 3.4, 0.35, rev); }
    } else if (n.kind === 'peg') {
        const X = n.w / 2, Y = n.h / 2, q = v => [v[0] * X, (v[1] + 1) * Y];
        ctx.globalAlpha = ca;
        pencil(ctx, n, circle(n, 0.24 * X, 0.24 * Y, 0, Math.PI * 2 * 1.12).map(v => va(v, [0, 1.72 * Y])), 0, 3.4, 0.15, rev);
        pencil(ctx, n, [[0, 0.46], [0, -0.34]].map(q), 1, 3.8, 0.6, rev);
        pencil(ctx, n, [[-0.62, 0.02], [0, 0.30], [0.62, 0.02]].map(q), 2, 3.8, 0.6, rev);
        pencil(ctx, n, [[-0.42, -0.94], [0, -0.22], [0.42, -0.94]].map(q), 3, 3.8, 0.6, rev);
    } else if (n.kind === 'man') {
        if (rev > 0.5) { ctx.globalAlpha = ca; manInk(ctx, n, manLines(n.pose || STAND), 6.5); }
    }
    ctx.globalAlpha = 1;
}
// ---------------------------------------------------------------- 小人（0.76 重做）：骨架和動作在 man.js，這裡只負責用鉛筆把線畫出來
//   線：關節是圓的、手腳連著身體沒有缺口，只有手尖、腳尖收細一點；歪一點點、慢慢彎
const v3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2] ?? 1, b[2] ?? 1, t)];      // 第三個數字＝線在這裡要多粗（靠近我們的手腳粗一點）
function limb(ctx, n, P, k, w, tip, amp) {
    const p = [P[0]];                                                        // 先把關節磨圓，再每 2.5 單位取一點
    for (let i = 1; i < P.length - 1; i++) { const a = v3(P[i], P[i - 1], 0.3), b = v3(P[i], P[i + 1], 0.3); for (let j = 0; j <= 4; j++) p.push(v3(v3(a, P[i], j / 4), v3(P[i], b, j / 4), j / 4)); }
    p.push(P[P.length - 1]);
    const at = [0]; for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const L = at[at.length - 1]; if (L < 0.5) return; const m = Math.max(4, Math.ceil(L / 2.5)), q = []; let g = 0;
    for (let i = 0; i <= m; i++) {
        const d = L * i / m; while (g < p.length - 2 && at[g + 1] < d) g++; const sl = Math.max(at[g + 1] - at[g], 1e-4), c = v3(p[g], p[g + 1], (d - at[g]) / sl), o = k * 37.7, e = Math.min(1, d / 10);
        const f = amp * e * (1.5 * hand(n, o + d / 34) + 0.35 * hand(n, o + 90 + d / 9)), nx = -(p[g + 1][1] - p[g][1]) / sl, ny = (p[g + 1][0] - p[g][0]) / sl;
        q.push([c[0] + nx * f, c[1] + ny * f, w * 0.5 * c[2] * (1 + 0.16 * hand(n, o + 200 + d / 22)) * lerp(1, tip, Ez((d - L * 0.55) / (L * 0.45)))]);
    }
    const l = [], r = []; for (let i = 0; i <= m; i++) { const a = q[Math.max(i - 1, 0)], b = q[Math.min(i + 1, m)], dx = b[0] - a[0], dy = b[1] - a[1], z = Math.max(Math.hypot(dx, dy), 1e-4), x = -dy / z * q[i][2], y = dx / z * q[i][2]; l.push([q[i][0] + x, q[i][1] + y]); r.push([q[i][0] - x, q[i][1] - y]); }
    ctx.beginPath(); l.forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](v[0], v[1])); for (let i = m; i >= 0; i--) ctx.lineTo(r[i][0], r[i][1]); ctx.closePath();
    for (const v of q) { ctx.moveTo(v[0] + v[2], v[1]); ctx.arc(v[0], v[1], v[2], 0, -7, true); }
    ctx.fill();
}
function manInk(ctx, n, P, w) {
    const c = Math.cos(-P.tilt * Math.PI / 180), s = Math.sin(-P.tilt * Math.PI / 180), H = [], a0 = 1.9 + 0.3 * hand(n, 301);
    for (let i = 0; i <= 44; i++) { const u = i / 44, a = a0 + Math.PI * 2 * 1.06 * u, rr = 1 + 0.045 * hand(n, 310 + u * 4) + 0.05 * (u - 0.5), x = Math.cos(a) * 10.4 * P.k * rr, y = Math.sin(a) * 14.6 * P.k * rr; H.push([P.head[0] + x * c - y * s, P.head[1] + x * s + y * c]); }
    limb(ctx, n, H, 0, w * 0.92, 0.8, 0); limb(ctx, n, [P.body[1], P.body[0]], 1, w, 1, 0.7);
    P.arms.forEach((q, i) => limb(ctx, n, q, 2 + i, w, 0.72, 0.8)); P.legs.forEach((q, i) => limb(ctx, n, q, 4 + i, w, 0.8, 0.8));
}
const manNode = { id: 3, seed: 3 * 7919 }, manNode2 = { id: 4, seed: 9 * 7919 };
// 畫面上的小人：P＝manLines() 算好的線、no＝第幾張（線跟著重描；站著的時候一直給同一個數字＝完全不動）。白線畫一次、再淡淡描第二次（沒有黑邊）
export function drawMan(ctx, P, no, white) {
    const keep = frameNo; frameNo = no; ctx.globalAlpha = 1; ctx.lineJoin = 'round';
    ctx.fillStyle = white; manInk(ctx, manNode, P, 5.8);
    ctx.globalAlpha = 0.45; ctx.translate(2, 1.4); manInk(ctx, manNode2, P, 1.6); ctx.translate(-2, -1.4); ctx.globalAlpha = 1; frameNo = keep;
}
// 抬頭看：小人把手機舉起來，前上方有星星。k＝舉多高、a＝星星多亮、no＝第幾張
const lookNode = { id: 5, seed: 17 * 7919 };
export function drawLook(ctx, k, a, no, white) {
    const P = manLines(lookPose(k)); drawMan(ctx, P, no, white); const keep = frameNo; frameNo = no; ctx.fillStyle = white;
    const h0 = P.arms[0], h1 = P.arms[1], m = [0, 1].map(i => (h0[h0.length - 1][i] + h1[h1.length - 1][i]) / 2), v = [m[0] - P.head[0], m[1] - P.head[1]], l = Math.hypot(v[0], v[1]), u = [v[0] / l, v[1] / l], c = [m[0] + u[0] * 3, m[1] + u[1] * 3], p = [-u[1] * 13, u[0] * 13], q = [5.6 * Math.abs(u[1]) + 3.4, -5.6 * u[0] * Math.sign(-u[1] || 1) * 0.6 + 2];      // 手機：螢幕正對著他的臉
    const B = [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1], [1, -0.4]].map(([i, j]) => [c[0] + p[0] * i + q[0] * j, c[1] + p[1] * i + q[1] * j]); ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); B.slice(0, 4).forEach((v, i) => ctx[i ? 'lineTo' : 'moveTo'](v[0], v[1])); ctx.closePath(); ctx.fill(); ctx.restore(); limb(ctx, lookNode, B, 6, 3.4, 1, 0.3);
    if (a > 0.01) [[47, 52, 7], [66, 24, 5], [22, 72, 5], [74, 62, 4]].forEach(([x, y, r], i) => { const t = 0.55 + 0.45 * Math.sin(no * 0.9 + i * 2.1), s = r * (0.75 + 0.25 * t); ctx.globalAlpha = a * t; for (let j = 0; j < 3; j++) { const g = j * Math.PI / 3 + 0.3 + i, x0 = Math.cos(g) * s, y0 = Math.sin(g) * s; limb(ctx, lookNode, [[x - x0, y - y0], [x, y], [x + x0, y + y0]], 8 + i * 3 + j, 3, 0.5, 0.3); } });
    ctx.globalAlpha = 1; frameNo = keep;
}
// 紙的顆粒：一張 256×256 的「要扣掉多少」
let grainTile = null;
function grain(ctx, w, h) {
    if (!grainTile) {
        const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), im = x.createImageData(N, N), r = Rng(77), g = Array.from({ length: 128 * 128 }, () => r.next());
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = 0.55 * g[(j >> 1) * 128 + (i >> 1)] + 0.45 * r.next(); im.data[(j * N + i) * 4 + 3] = v > 0.66 ? 205 : v > 0.5 ? 80 : 0; }
        x.putImageData(im, 0, 0); grainTile = c;
    }
    const k = Math.floor(frameNo / 2), ox = Math.floor((hs(5, k) + 1) * 128), oy = Math.floor((hs(9, k) + 1) * 128);
    ctx.setTransform(1, 0, 0, 1, -ox, -oy); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = ctx.createPattern(grainTile, 'repeat'); ctx.fillRect(0, 0, w + 256, h + 256); ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- 舞台上的小零件（像 Unity 的 RectTransform 樹）
class Node {
    constructor(parent, kind) {
        this.kind = kind; this.pos = [0, 0]; this.w = 0; this.h = 0; this.scale = 1; this.rot = 0; this.alpha = 1;
        this.col = W.slice(); this.width = 3; this.pts = null; this.on = true; this.kids = []; this.clip = false;
        this.text = ''; this.size = 24; this.left = false; this.id = nextSeed++; this.seed = this.id * 7919; this.ord = 0;
        if (parent) parent.kids.push(this);
    }
}
const SNode = p => new Node(p, 'group');
const Dd = (p, kind, w, c) => { const n = new Node(p, kind); n.width = w; n.col = c.slice(); return n; };
const SLine = (p, w, c) => Dd(p, 'line', w, c);
const SetSeg = (l, a, b) => { l.pts = [a, b]; };
const SBox = (p, pos, size, rad, c) => { const d = Dd(p, 'box', 3, c); d.pos = pos; d.w = size[0]; d.h = size[1]; return d; };
const SRing = (p, pos, d, c) => { const o = Dd(p, 'ring', 3, c); o.pos = pos; o.w = o.h = d; return o; };
const SDot = (p, pos, d, c) => { const n = new Node(p, 'dot'); n.pos = pos; n.w = n.h = d; n.col = c.slice(); return n; };
const SText = (p, s, size, c, pos, left = false) => { const n = new Node(p, 'text'); n.text = s; n.size = size; n.col = c.slice(); n.pos = pos; n.left = left; return n; };
const SetA = (g, a) => { g.col[3] = a; };
function SFinger(p) {
    const r = SNode(p); const fi = SDot(r, [0, 0], 64, W); const ri = Dd(r, 'ring', 3, W); ri.w = ri.h = 64;
    const o = { r, fill: fi, ring: ri }; SetFg(o, [0, 0], 0, false); return o;
}
function SetFg(f, pos, a, down) { f.r.pos = pos; f.r.scale = down ? 0.82 : 1; f.fill.col = Al(W, (down ? 0.35 : 0.1) * a); f.ring.col = Al(W, 0.95 * a); }
function SetRip(r, pos, u, max = 150) {
    const on = u > 0 && u < 1; r.on = on; if (!on) return;
    r.pos = pos; r.w = r.h = lerp(30, max, u); r.col = Al(W, 0.85 * (1 - u));
}
const BLD = [[-200, 60, 110], [-132, 50, 170], [-70, 62, 90], [-2, 56, 200], [62, 60, 130], [128, 48, 160], [194, 60, 100]];
// txt＝false 畫鉛筆的部分、true 畫字（字在顆粒之後畫，保持清楚）；g＝開頭畫到幾成（≥1＝畫完了）
function draw(ctx, n, a, txt, g) {
    if (!n.on) return;
    a *= n.alpha; if (a <= 0.002) return;
    ctx.save();
    ctx.translate(n.pos[0], n.pos[1]);
    if (n.rot) ctx.rotate(n.rot * Math.PI / 180);
    if (n.scale !== 1) ctx.scale(n.scale, n.scale);
    const ca = n.col[3] * a, rev = g >= 1 ? 1 : Ph(g, n.ord * 0.62, n.ord * 0.62 + 0.36);
    if (ca > 0.002 && n.kind !== 'group') {
        if (n.kind !== 'text') { if (!txt) ink(ctx, n, ca, rev); }
        else if (txt && n.text) {
            ctx.scale(1, -1); ctx.fillStyle = css(Al(n.col, ca * rev));
            ctx.font = `${n.size * 1.12}px ${HAND}`;
            ctx.textAlign = n.right ? 'right' : n.left ? 'left' : 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n.text, 0, 0);
        }
    }
    if (n.clip) { ctx.beginPath(); ctx.rect(-n.w / 2, -n.h / 2, n.w, n.h); ctx.clip(); }
    for (const k of n.kids) draw(ctx, k, a, txt, g);
    ctx.restore();
}
// 開頭畫出來的順序：一開始就看得到的東西，照建立的先後
function setOrder(p) {
    p.tick(0); const ls = [];
    const go = (n, a) => { a *= n.alpha; if (!n.on || a <= 0.002) return; if (n.kind !== 'group' && n.col[3] * a > 0.002) ls.push(n); n.kids.forEach(k => go(k, a)); };
    go(p.stage, 1); ls.forEach((n, i) => { n.ord = i / Math.max(ls.length - 1, 1); });
}

// ---------------------------------------------------------------- 十一頁
function buildPages() {
    const pages = [];
    const NewPage = (title, body, len) => { const p = { title, body, len, stage: SNode(null), tick: null }; pages.push(p); return p; };
    // 1 對準模型
    {
        const p = NewPage('對準模型', '按右上角的相機，把手機對著實體模型，\n' + (/[?&]m=21\b/.test(location.search) ? '' : '一片到四片都行，') + '哪個角度都可以。\n上方出現「已對準」之後，\n光點就會貼在模型上。', 4.6);
        const s = p.stage, gy = -150;
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-270, gy), V(270, gy));
        const rnd = Rng(3), dots = [];
        for (const b of BLD) {
            SBox(s, V(b[0], gy + b[2] * 0.5), V(b[1], b[2]), 6, Al(W, 0.75));
            for (let k = 0; k < 3; k++) dots.push(SDot(s, V(b[0] + (rnd.next() - 0.5) * b[1] * 0.55, gy + 18 + rnd.next() * (b[2] - 36)), 9, ACC));
        }
        const cn = []; for (let i = 0; i < 8; i++) cn.push(SLine(s, 4, W));
        const pill = SBox(s, V(0, 167), V(220, 50), 25, W);
        const pd = SDot(s, V(-42, 167), 12, GREEN), ptx = SText(s, '已對準', 24, W, V(14, 167));
        p.tick = t => {
            const a = Ez(Ph(t, 0.2, 1.4)), c = V(0, -50), hs = vl(V(290, 200), V(250, 140), a), ok = t > 1.5, L = 36;
            for (let i = 0; i < 4; i++) {
                const sx = (i & 1) === 0 ? -1 : 1, sy = (i & 2) === 0 ? -1 : 1, P = va(c, V(sx * hs[0], sy * hs[1]));
                SetSeg(cn[i * 2], P, vs(P, V(sx * L, 0))); SetSeg(cn[i * 2 + 1], P, vs(P, V(0, sy * L)));
                cn[i * 2].col = cn[i * 2 + 1].col = (ok ? GREEN : W).slice();
            }
            const k = Ph(t, 1.5, 1.8); SetA(pill, k); SetA(pd, k); SetA(ptx, k);
            for (let i = 0; i < dots.length; i++) SetA(dots[i], 0.95 * Ph(t, 1.7 + i * 0.03, 2.1 + i * 0.03));
        };
    }
    // 2 調光
    {
        const p = NewPage('調整光點', '平常只有一排：按一顆、點下面那一帶，\n或從下面往上滑就展開，點畫面就收回。\n「顏色」裡面有色相、彩度、白平衡；\n按「隨機」，每按一次換一組顏色。', 4.6);
        const s = p.stage, dy = -144;
        const dock = SBox(s, V(0, dy), V(470, 96), 30, Al(W, 0.5));
        const rings = []; for (let i = 0; i < 10; i++) rings.push(SRing(s, V(-177 + i % 5 * 88.5, dy + (i > 4 ? 84 : 0)), 62, Al(W, 0.55)));   // 後五顆＝展開才有的
        const card = SNode(s); card.pos = V(0, 81);
        SBox(card, V(0, 0), V(470, 130), 30, Al(W, 0.6));
        SText(card, '亮度', 24, W, V(-200, 28), true);
        const val = SText(card, '', 24, W, V(200, 28)); val.right = true;
        SetSeg(SLine(card, 4, Al(W, 0.3)), V(-200, -25), V(200, -25));
        const fill = SLine(card, 4, ACC), knob = SDot(card, V(0, 0), 30, W);
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const btn = V(-177, dy), kv = lerp(0.35, 0.8, Ez(Ph(t, 2.0, 3.2))), kx = lerp(-200, 200, kv);
            const knobS = va(V(kx, -25), card.pos);
            SetSeg(fill, V(-200, -25), V(kx, -25)); knob.pos = V(kx, -25);
            val.text = Math.round(kv * 200) + '%';
            card.alpha = Ez(Ph(t, 1.0, 1.3)); card.scale = lerp(0.94, 1, card.alpha);
            const w = Ez(Ph(t, 0.95, 1.25)); dock.h = 96 + 84 * w; dock.pos = V(0, dy + 42 * w);
            for (let i = 5; i < 10; i++) rings[i].col = Al(W, 0.55 * Ph(w, 0.4, 1));
            rings[0].col = t > 0.9 ? ACC.slice() : Al(W, 0.55);
            SetRip(rip, btn, Ph(t, 0.85, 1.5));
            let fp, dn = false;
            if (t < 0.85) fp = Mv(t, 0.2, 0.8, V(120, -260), btn);
            else if (t < 1.3) { fp = btn; dn = t < 1.0; }
            else if (t < 2.0) { fp = Mv(t, 1.3, 1.8, btn, knobS); dn = t > 1.85; }
            else { fp = knobS; dn = t < 3.3; }
            SetFg(f, fp, Ph(t, 0, 0.2) * (1 - Ph(t, 3.4, 3.7)), dn);
        };
    }
    // 3 我的設計／規劃圖
    {
        const p = NewPage('我的設計・規劃圖', '我的設計：換成照明分區後的大直，\n燈變暖、變少（夜空額度），星星變多；\n再按一次，回到原本的設定。\n規劃圖：在模型上畫出四個照明分區。', 5.0);
        const s = p.stage, gy = -140;
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-270, gy), V(150, gy));
        const win = [], rnd = Rng(7);
        for (const b of BLD) {
            const x = b[0] * 0.78 - 55, w = b[1] * 0.78, h = b[2] * 0.85;
            SBox(s, V(x, gy + h * 0.5), V(w, h), 6, Al(W, 0.75));
            for (let yy = gy + 18; yy < gy + h - 12; yy += 26) { win.push(SDot(s, V(x - w * 0.2, yy), 7, W)); win.push(SDot(s, V(x + w * 0.2, yy), 7, W)); }
        }
        const off = win.map(() => rnd.next() < 0.55);
        const stars = []; for (let i = 0; i < 18; i++) stars.push(SDot(s, V(-250 + rnd.next() * 400, 70 + rnd.next() * 130), 4 + rnd.next() * 4, W));
        const bp = V(224, -124), full = SDot(s, bp, 60, Al(ACC, 0)), ring = SRing(s, bp, 66, Al(W, 0.55)), lab = SText(s, '我的設計', 24, W, va(bp, V(0, -56)));
        const mode = SText(s, '', 24, W, V(-60, 180)), rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const k = t < 1.05 ? 0 : t < 3.55 ? Ez(Ph(t, 1.05, 1.8)) : 1 - Ez(Ph(t, 3.55, 4.2));
            for (let i = 0; i < win.length; i++) { const c = cl(W, ACC, k); c[3] = off[i] ? 0.9 * (1 - k) : 0.9; win[i].col = c; }
            for (let i = 0; i < stars.length; i++) SetA(stars[i], i < 4 ? 0.7 : 0.7 * Ez(Ph(k, i / 18 * 0.6, i / 18 * 0.6 + 0.4)));
            ring.col = cl(Al(W, 0.55), ACC, k); full.col = Al(ACC, 0.45 * k); lab.col = cl(W, ACC, k);
            mode.text = k > 0.5 ? '我的設計' : '現在的大直';
            SetRip(rip, bp, Math.max(Ph(t, 0.95, 1.6), Ph(t, 3.45, 4.1)));
            const dn = (t > 0.95 && t < 1.15) || (t > 3.45 && t < 3.65);
            const fp = t < 2 ? Mv(t, 0.3, 0.9, V(120, -260), bp) : bp;
            SetFg(f, fp, Ph(t, 0.1, 0.3) * (1 - Ph(t, 4.0, 4.3)) * (t > 1.4 && t < 3.1 ? 0.25 : 1), dn);
        };
    }
    // 4 看原貌：按一下，光點變成白天真實的樣子；拉桿往左推就慢慢變回光點
    {
        const p = NewPage('看原貌', '按「原貌」，光點變成白天真實的樣子：\n房子、道路和樹，都在真正的位置。\n有照片的街道，看到的就是實景照片。\n拉桿往左推，就慢慢變回光點。', 6.2);
        const s = p.stage, gy = -104, real = SNode(s), rnd = Rng(9), dts = [], X0 = -236, X1 = 92, by = -178;
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-272, gy), V(150, gy));
        for (const b of BLD) {
            const x = b[0] * 0.78 - 64, w = b[1] * 0.78, h = b[2] * 0.85;
            SBox(real, V(x, gy + h * 0.5), V(w, h), 6, Al(W, 0.85));
            for (let y = gy + 24; y < gy + h - 14; y += 27) for (const i of [-1, 1]) SBox(real, V(x + i * w * 0.22, y), V(w * 0.22, 12), 2, Al(W, 0.6));
            const per = 2 * h + w, n = Math.round(per / 17);
            for (let i = 0; i <= n; i++) { const u = per * i / n, q = u < h ? V(-w / 2, u) : u < h + w ? V(u - h - w / 2, h) : V(w / 2, per - u); dts.push(SDot(s, va(V(x, gy), va(q, V((rnd.next() - 0.5) * 5, (rnd.next() - 0.5) * 5))), 6 + rnd.next() * 4, ACC)); }
        }
        for (const [x, h] of [[-262, 30], [122, 34], [146, 26]]) { SetSeg(SLine(real, 3, Al(W, 0.8)), V(x, gy), V(x, gy + h)); SRing(real, V(x, gy + h + 15), 32, Al(W, 0.8)); }
        const sun = V(-226, 150); SRing(real, sun, 46, W); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.2, d = V(Math.cos(a), Math.sin(a)); SetSeg(SLine(real, 3, Al(W, 0.8)), va(sun, vm(d, 32)), va(sun, vm(d, 44))); }
        const bp = V(224, -124), full = SDot(s, bp, 60, Al(ACC, 0)), ring = SRing(s, bp, 66, Al(W, 0.55)), lab = SText(s, '原貌', 24, W, va(bp, V(0, -56)));
        const card = SNode(s); SetSeg(SLine(card, 4, Al(W, 0.3)), V(X0, by), V(X1, by)); const fill = SLine(card, 4, ACC), knob = SDot(card, V(X1, by), 30, W);
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const v = t < 2.7 ? 1 : 1 - Ez(Ph(t, 2.7, 4.7)), k = Ez(Ph(t, 1.05, 1.8)) * v, on = Ph(t, 1.05, 1.4) * Ph(v, 0, 0.06), kx = lerp(X0, X1, v);
            real.alpha = Ph(k, 0.12, 0.9); for (const d of dts) SetA(d, 0.95 * (1 - Ph(k, 0.25, 0.85)));
            ring.col = cl(Al(W, 0.55), ACC, on); full.col = Al(ACC, 0.45 * on); lab.col = cl(W, ACC, on);
            card.alpha = Ez(Ph(t, 1.2, 1.5)) * (1 - Ph(t, 5.3, 5.7)); SetSeg(fill, V(X0, by), V(Math.max(kx, X0 + 1), by)); knob.pos = V(kx, by);
            SetRip(rip, bp, Ph(t, 0.95, 1.6)); const kp = V(kx, by);
            const fp = t < 1.5 ? Mv(t, 0.3, 0.9, V(120, -260), bp) : Mv(t, 1.9, 2.5, bp, kp), dn = (t > 0.95 && t < 1.15) || (t > 2.55 && t < 4.85);
            SetFg(f, t > 2.5 ? kp : fp, Ph(t, 0.1, 0.3) * (1 - Ph(t, 4.9, 5.2)), dn);
        };
    }
    // 5 點兩下進街景
    {
        const p = NewPage('點兩下走進街景', '在模型上點兩下，就會站到那裡，\n走進那裡的街景。\n街道、房子旁邊、山坡都可以點。\n轉手機，或用手指滑，就看得到四周。', 4.6);
        const s = p.stage, m = SNode(s);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
            const c = V(-165 + i * 110, -100 + j * 100);
            SBox(m, c, V(88, 74), 8, Al(W, 0.7));
            if ((i + j) % 2 === 0) SBox(m, va(c, V(-14, 10)), V(34, 28), 5, Al(W, 0.45));
        }
        const st = SNode(s), vp = V(0, 40);
        SetSeg(SLine(st, 3, Al(W, 0.3)), V(-300, 40), V(300, 40));
        SetSeg(SLine(st, 4, Al(W, 0.8)), vp, V(-330, -240)); SetSeg(SLine(st, 4, Al(W, 0.8)), vp, V(330, -240));
        for (const sd of [-1, 1]) {
            let prevT = null;
            for (const d of [1.3, 2.0, 3.2, 5.0]) {
                const x = sd * 270 / d, top = V(x, 40 + 220 / d), bot = V(x, 40 - 240 / d);
                SetSeg(SLine(st, 3, Al(W, 0.75)), bot, top);
                if (prevT) SetSeg(SLine(st, 3, Al(W, 0.75)), prevT, top);
                prevT = top;
            }
        }
        const q = V(40, -10), r1 = SRing(s, V(0, 0), 40, W), r2 = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const z = Ez(Ph(t, 1.4, 2.4)), sc = 1 + 3 * z;
            m.scale = sc; m.pos = vm(q, -(sc - 1)); m.alpha = 1 - z;
            st.alpha = Ez(Ph(t, 1.9, 2.6)); st.scale = lerp(0.9, 1, st.alpha);
            SetRip(r1, q, Ph(t, 0.8, 1.4)); SetRip(r2, q, Ph(t, 1.05, 1.65));
            const dn = (t > 0.75 && t < 0.85) || (t > 1.0 && t < 1.1);
            SetFg(f, Mv(t, 0.2, 0.7, V(160, -230), q), Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.2, 1.4)), dn);
        };
    }
    // 6 街景裡移動：手指滑＝轉頭；白色箭頭（一條扁扁的線）點兩下＝往前走；走過就收起來，下次進街景再出現
    {
        const p = NewPage('在街景裡走', '往想去的方向點兩下，就會走過去；\n白色箭頭也能點兩下（每次進街景都有）。\n用手指滑就能轉頭，跟手機一起用也行。\n按左上方的「回到模型」離開。', 5.6);
        const s = p.stage, g = SNode(s), vp = V(0, 50);
        SetSeg(SLine(g, 3, Al(W, 0.25)), V(-460, 50), V(460, 50));
        SetSeg(SLine(g, 4, Al(W, 0.8)), vp, V(-330, -250)); SetSeg(SLine(g, 4, Al(W, 0.8)), vp, V(330, -250));
        const ls = []; for (let i = 0; i < 10; i++) ls.push(SLine(g, 3, W));
        SBox(s, V(-196, 172), V(152, 44), 22, W); SLine(s, 3, W).pts = [V(-248, 180), V(-256, 172), V(-248, 164)]; SText(s, '回到模型', 24, W, V(-187, 172));
        const ar = V(0, -168), tri = SLine(s, 6, W); tri.pts = [V(-50, -182), V(0, -154), V(50, -182)];
        const r1 = SRing(s, V(0, 0), 40, W), r2 = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const o = Ez(Ph(t, 3.5, 5.3)), lk = Ez(Ph(t, 0.5, 1.2)) - 1.0 * Ez(Ph(t, 1.35, 2.1));
            g.pos = V(-110 * lk, 0);
            for (let k = 0; k < 5; k++) {
                const d = 1 + (k + 1 - o) * 1.3, x = 300 / d, top = 50 + 230 / d, bot = 50 - 260 / d;
                const a = 0.8 * Ph(d, 1.0, 1.5) * (1 - Ph(d, 5.5, 7.5));
                SetSeg(ls[k], V(-x, bot), V(-x, top)); SetSeg(ls[k + 5], V(x, bot), V(x, top));
                SetA(ls[k], a); SetA(ls[k + 5], a);
            }
            SetA(tri, (0.6 + 0.4 * Math.cos(t / 1.2 * Math.PI * 2)) * (1 - Ph(t, 3.6, 4.0)));
            SetRip(r1, ar, Ph(t, 2.95, 3.55)); SetRip(r2, ar, Ph(t, 3.2, 3.8));
            let fp, fa, dn;
            if (t < 2.35) { fp = V(60 - 180 * lk, -20); fa = Ph(t, 0.1, 0.35) * (1 - Ph(t, 2.15, 2.35)); dn = t > 0.42 && t < 2.15; }
            else { fp = Mv(t, 2.4, 2.85, V(170, -60), V(0, -176)); fa = Ph(t, 2.4, 2.55) * (1 - Ph(t, 3.4, 3.6)); dn = (t > 2.9 && t < 3.0) || (t > 3.15 && t < 3.25); }
            SetFg(f, fp, fa, dn);
        };
    }
    // 7 抬頭看星空
    {
        const p = NewPage('抬頭看星空', '先走進街景，再抬頭看天空：\n把手機往天上舉，\n或用手指把畫面往下拖，\n就會看到站的地方真正看得到的星空。', 5.2);
        const s = p.stage, gy = -150, P0 = V(-150, -70);
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-280, gy), V(280, gy));
        const lights = [], rnd = Rng(11);
        for (let i = 0; i < 4; i++) {
            const x = 120 + i * 46, h = 40 + rnd.next() * 50;
            SBox(s, V(x, gy + h * 0.5), V(36, h), 5, Al(W, 0.7));
            lights.push(SDot(s, V(x, gy + h * 0.55), 8, ACC));
        }
        const stars = []; for (let i = 0; i < 20; i++) { const q = V(-60 + rnd.next() * 340, 20 + rnd.next() * 180); if (q[0] > 225 && q[1] > 145) q[1] -= 70; stars.push(SDot(s, q, 4 + rnd.next() * 4, W)); }   // 右上角留給叉
        const ray = SLine(s, 3, Al(W, 0.45)), phone = SBox(s, P0, V(24, 150), 9, W), ang = SText(s, '', 24, W, V(-272, 180), true);
        p.tick = t => {
            const e = 55 * Ez(Ph(t, 0.5, 2.0)) * (1 - Ez(Ph(t, 3.4, 4.6))), r = e * Math.PI / 180, dir = V(Math.cos(r), Math.sin(r));
            SetSeg(ray, va(P0, vm(dir, 20)), va(P0, vm(dir, 340)));
            phone.rot = e;
            const sk = Ph(e, 25, 35);
            for (let i = 0; i < stars.length; i++) SetA(stars[i], 0.9 * Ez(Ph(sk, i / 20 * 0.5, i / 20 * 0.5 + 0.5)));
            for (const l of lights) SetA(l, 1 - 0.7 * sk);
            ang.text = '仰角 ' + Math.round(e) + '°'; ang.col = (e > 30 ? ACC : W).slice();
        };
    }
    // 8 手勢
    {
        const p = NewPage('在模型上用手指玩', '兩指張開：放大畫面（沒開相機時）\n兩指轉：光點轉成漩渦，放開慢慢轉回來\n單指滑過：撥開光點，後面留下波紋\n點一下：炸開一圈波紋', 8.0);
        const s = p.stage, g = SNode(s), rnd = Rng(5), dts = [], bs = [];
        for (let i = 0; i < 40; i++) {
            const a = rnd.next() * Math.PI * 2, r = Math.sqrt(rnd.next()), b = V(Math.cos(a) * 210 * r, Math.sin(a) * 120 * r + 10);
            bs.push(b); dts.push(SDot(g, b, 9, Al(ACC, 0.85)));
        }
        const cap = SText(s, '', 24, W, V(0, -180));
        const rips = []; for (let i = 0; i < 6; i++) rips.push(SRing(s, V(0, 0), 40, W));
        const f1 = SFinger(s), f2 = SFinger(s);
        p.tick = t => {
            let sc = 1, rot = 0, c = '', a1 = V(0, 0), a2 = V(0, 0), fa1 = 0, fa2 = 0, d1 = false, sw = V(9999, 0);
            for (const r of rips) r.on = false;
            if (t < 2.4) {
                const k = Ez(Ph(t, 0.4, 1.8)); sc = 1 + 0.5 * k * (1 - Ez(Ph(t, 2.0, 2.4)));
                a1 = vl(V(-40, -25), V(-150, -90), k); a2 = vm(a1, -1);
                fa1 = fa2 = Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.9, 2.1)); d1 = true; c = '兩指張開：放大畫面';
            } else if (t < 4.8) {
                const k = Ez(Ph(t, 2.8, 4.2)); rot = 70 * k * (1 - Ez(Ph(t, 4.4, 4.8)));
                const an = (200 + 70 * k) * Math.PI / 180;
                a1 = V(Math.cos(an) * 110, Math.sin(an) * 110); a2 = vm(a1, -1);
                fa1 = fa2 = Ph(t, 2.5, 2.7) * (1 - Ph(t, 4.3, 4.5)); d1 = true; c = '兩指轉：光點轉成漩渦';
            } else if (t < 6.6) {
                const k = Ph(t, 5.0, 6.2); a1 = vl(V(-230, -30), V(230, 20), Ez(k)); sw = a1;
                fa1 = Ph(t, 4.8, 5.0) * (1 - Ph(t, 6.2, 6.4)); d1 = t > 5.0 && t < 6.2; c = '單指滑過：撥開光點';
                for (let i = 0; i < 6; i++) { const t0 = 5.1 + i * 0.2; SetRip(rips[i], vl(V(-230, -30), V(230, 20), Ez(Ph(t0, 5.0, 6.2))), Ph(t, t0, t0 + 0.7), 110); }
            } else {
                const q = V(60, 30); a1 = Mv(t, 6.6, 6.85, V(160, -120), q);
                fa1 = Ph(t, 6.6, 6.7) * (1 - Ph(t, 7.1, 7.3)); d1 = t > 6.9 && t < 7.0; c = '點一下：炸開一圈波紋';
                SetRip(rips[0], q, Ph(t, 6.95, 7.8), 380);
            }
            cap.text = c; g.scale = sc; g.rot = rot;
            for (let i = 0; i < dts.length; i++) {
                let b = bs[i]; const dv = vs(b, sw), dd = Math.hypot(dv[0], dv[1]);
                if (dd < 90 && dd > 0.01) b = va(b, vm(dv, (90 - dd) * 0.7 / dd));
                dts[i].pos = b;
            }
            SetFg(f1, a1, fa1, d1); SetFg(f2, a2, fa2, true);
        };
    }
    // 3D 圖：幾個立體的房子（第 11 頁）
    const houses = s => {
        const d3 = SNode(s);
        for (const [x, y, w, h] of [[-52, -16, 40, 62], [6, -34, 46, 34], [50, 2, 34, 78], [-6, 30, 38, 30]]) {
            const l = SLine(d3, 3, Al(W, 0.85)), e = V(w * 0.45, w * 0.26), A = V(x - w / 2, y), B = V(x, y - w * 0.22), D = V(B[0] + e[0] * 1.1, B[1] + e[1]), U = V(0, h);
            l.pts = [va(A, U), A, B, D, va(D, U), va(B, U), va(A, U), va(va(A, e), va(U, V(4, 2))), va(D, U)]; SetSeg(SLine(d3, 3, Al(W, 0.85)), B, va(B, U));
        }
        return d3;
    };
    // 放大的地圖沒有框：越靠外圈越散成點。edge＝離中心多遠（1＝碰到邊）；scatter＝外圈撒一圈小點
    const edge = (x, y, w, h) => (Math.abs(x / w * 2) ** 3 + Math.abs(y / h * 2) ** 3) ** (1 / 3), thin = r => 1 - clamp01((r - 0.6) / 0.36);
    const scatter = (g, c, w, h, seed) => { const r = Rng(seed), o = []; while (o.length < 64) { const x = (r.next() - 0.5) * w, y = (r.next() - 0.5) * h, q = edge(x, y, w, h); if (q > 0.7 && q < 1 && r.next() > (q - 0.7) * 2.2) o.push(SDot(g, va(c, V(x, y)), 3 + r.next() * 3, Al(W, 0.75))); } return o; };
    // 地球儀（第 9 頁）：房子站在一顆球上往外長。turn(左右轉幾度, 上下轉幾度)：轉到背面的看不到
    const globe = s => {
        const g = SNode(s), R = 150, rnd = Rng(17), hs = [];
        for (const [la, n] of [[-64, 5], [-42, 9], [-20, 12], [2, 13], [24, 12], [46, 9], [68, 5]]) for (let i = 0; i < n; i++) hs.push({ la: la + (rnd.next() - 0.5) * 6, lo: (i + (rnd.next() - 0.5) * 0.3) * 360 / n, w: 14 + rnd.next() * 7, d: 12 + rnd.next() * 5, h: 12 + rnd.next() * 26, a: SLine(g, 3, W), b: SLine(g, 3, W) });
        const me = SDot(g, V(0, 0), 14, W);
        const turn = (yaw, pit) => {
            const cp = Math.cos(pit * Math.PI / 180), sp = Math.sin(pit * Math.PI / 180);
            const at = (la, lo, x, y, h) => {                                          // 球上（緯度、經度）那棟房子的（左右 x、上下 y、離地 h）→ 畫面、朝我們幾成
                const A = la * Math.PI / 180, B = (lo + yaw) * Math.PI / 180, n = [Math.cos(A) * Math.sin(B), Math.sin(A), Math.cos(A) * Math.cos(B)], e = [Math.cos(B), 0, -Math.sin(B)], u = [-Math.sin(A) * Math.sin(B), Math.cos(A), -Math.sin(A) * Math.cos(B)];
                const q = [0, 1, 2].map(k => n[k] * (R + h) + e[k] * x + u[k] * y); return [q[0], q[1] * cp - q[2] * sp, n[1] * sp + n[2] * cp];
            };
            for (const o of hs) {
                const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [at(o.la, o.lo, x * o.w, y * o.d, 0), at(o.la, o.lo, x * o.w * 0.96, y * o.d * 0.96, o.h)]), al = 0.85 * Ph(c[0][0][2], 0.02, 0.3);
                o.a.pts = [...c.map(k => k[1]), c[0][1]]; o.b.pts = [c[0][0], c[0][1], c[1][1], c[1][0], c[2][0], c[2][1]]; SetA(o.a, al); SetA(o.b, al * 0.8);
            }
            const q = at(10, 0, 0, 0, 0); me.pos = V(q[0], q[1]); SetA(me, Ph(q[2], 0.02, 0.3));
        };
        return { g, turn };
    };
    // 9 地圖：模型畫面＝左下角平面圖、街景＝右上角立體圖；點一下變成可以轉的地球儀，小人在球頂上跟著跑
    {
        const p = NewPage('地圖', '按「地圖」，地圖就會出現；點一下，\n會變成一顆地球儀：單指轉、兩指縮放，\n小人會在上面跟著跑。\n再點一下，就縮回去。', 6.4);
        const s = p.stage, ball = globe(s), pg = SNode(s), man = Dd(pg, 'man', 6.5, W); man.pos = V(0, 60);
        const cS = V(-191, -145), sm = SNode(s); sm.pos = cS; SBox(sm, V(0, 0), V(170, 102), 26, Al(W, 0.9)); const view = SNode(sm); view.clip = true; view.w = 164; view.h = 96;
        const rnd = Rng(21); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) SBox(view, V((-120 + i * 60 + rnd.next() * 8) * 0.57, (-82 + j * 55 + rnd.next() * 6) * 0.57), V((36 + rnd.next() * 12) * 0.57, (30 + rnd.next() * 12) * 0.57), 4, Al(W, 0.8));
        const r1 = SRing(s, V(0, 0), 40, W), f1 = SFinger(s), f2 = SFinger(s), O = V(0, -58);
        p.tick = t => {
            const big = Ez(Ph(t, 0.8, 1.35)) * (1 - Ez(Ph(t, 5.0, 5.5)));
            sm.alpha = 1 - Ph(big, 0, 0.4);
            const e = Ez(Ph(t, 1.7, 3.0)), z = Ez(Ph(t, 3.4, 4.2)), yaw = 14 - 95 * e, pit = 24 - 22 * Math.sin(Math.PI * e) + 10 * e;
            ball.g.pos = vl(cS, O, big); ball.g.scale = lerp(0.3, 0.8 + 0.14 * z, big); ball.g.alpha = Ph(big, 0.15, 0.7); ball.turn(yaw, pit);
            const ra = Ph(t, 1.72, 1.9) * (1 - Ph(t, 2.8, 2.98)); pg.pos = V(0, O[1] + 150 * (0.8 + 0.14 * z) + 6); pg.scale = 0.86; man.col = Al(W, Ph(big, 0.5, 0.95)); man.pose = ra > 0 ? movePose(ra, (t - 1.72) * 1.5, 180 - 90 * Ez(ra), 0.8, 1) : null;      // 手指往左轉、球面往左跑，他往右跑
            let p1 = cS, p2 = V(0, 0), a1 = 0, a2 = 0, dn = false;
            if (t < 1.4) { p1 = Mv(t, 0.2, 0.6, V(-40, -60), cS); a1 = Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.0, 1.2)); dn = t > 0.65 && t < 0.78; }
            else if (t < 3.25) { p1 = va(O, V(110 - 215 * e, -20 + 46 * Math.sin(Math.PI * e))); a1 = Ph(t, 1.4, 1.6) * (1 - Ph(t, 3.05, 3.25)); dn = t > 1.62; }
            else if (t < 4.5) { p1 = va(O, vl(V(-40, -28), V(-120, -84), z)); p2 = va(O, vl(V(40, 28), V(120, 84), z)); a1 = a2 = Ph(t, 3.25, 3.4) * (1 - Ph(t, 4.25, 4.45)); dn = true; }
            else { p1 = V(40, -40); a1 = Ph(t, 4.55, 4.7) * (1 - Ph(t, 5.1, 5.3)); dn = t > 4.8 && t < 4.93; }
            SetFg(f1, p1, a1, dn); SetFg(f2, p2, a2, true);
            SetRip(r1, t < 2 ? cS : V(40, -40), t < 2 ? Ph(t, 0.7, 1.25) : Ph(t, 4.85, 5.4));
        };
    }
    // 10 小人：拎起來會亂晃、放到地圖上會跳下去、越來越小，縮到不見就到了；在街景裡往前走，他也面對我們往前走
    {
        const p = NewPage('拖小人', '打開地圖，螢幕上方會出現小人。\n把他拎起來，放到地圖或模型上，\n他就會跳下去，走進那裡的街景。\n在街景裡往前走，他會跟著走。', 8.2);
        const s = p.stage, mp = SNode(s), mc = V(0, -86), mh = 220;
        scatter(mp, mc, 440, mh + 30, 12);
        const rnd = Rng(4);
        for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) { const q = V(-150 + i * 75, -66 + j * 66); SBox(mp, va(mc, q), V(44 + rnd.next() * 12, 42), 4, Al(W, 0.75 * lerp(1, thin(edge(q[0], q[1], 440, mh + 30)), 0.7))); }
        const rd = SNode(s), vp = V(0, 60); SetSeg(SLine(rd, 3, Al(W, 0.25)), V(-300, 60), V(300, 60)); SetSeg(SLine(rd, 4, Al(W, 0.8)), vp, V(-300, -240)); SetSeg(SLine(rd, 4, Al(W, 0.8)), vp, V(300, -240));
        const ls = []; for (let i = 0; i < 8; i++) ls.push(SLine(rd, 3, W));
        const pg = SNode(s), man = Dd(pg, 'man', 6.5, W); man.pos = V(0, 60);                 // 腳在 pg 的位置
        const toastB = SBox(s, V(0, 176), V(230, 44), 22, W), toastT = SText(s, '走進街景…', 24, W, V(0, 176));      // 比他跳到最高的時候再高一點，不會疊到
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        const home = V(0, mc[1] + mh / 2 - 8), drop = va(mc, V(38, 8)), LIFT = 40, T1 = 4.3, T2 = 5.75;      // T1＝放開、T2＝落地＝已經在街景裡
        const swing = t => heldPose(Math.floor(t * MAN_FPS), 34 * Math.sin((t - 2.6) * 4.6) * Ph(t, 2.6, 2.9), 16 * Math.sin((t - 2.6) * 4.6 - 0.8), 0.9), back = swing(T1);
        p.tick = t => {
            const go = t >= T2, held = t >= 2.6 && t < T1, a = va(home, V(0, 40)), b = vs(drop, V(0, LIFT)), c = V(190, 20); let fp, fa, dn = false;
            if (t < 2.6) { fp = Mv(t, 2.0, 2.45, V(190, 60), a); fa = Ph(t, 1.95, 2.15); }
            else if (held) { const u = Ez(Ph(t, 2.7, T1 - 0.1)); fp = va(va(vm(a, (1 - u) * (1 - u)), vm(c, 2 * (1 - u) * u)), vm(b, u * u)); fa = 1; dn = true; }
            else { fp = b; fa = 1 - Ph(t, T1 + 0.1, T1 + 0.4); }
            SetFg(f, fp, fa, dn);
            if (held) { man.pose = swing(t); pg.pos = va(fp, V(0, LIFT * Ph(t, 2.6, 2.8))); pg.scale = 1.12; man.col = W.slice(); }
            else if (t >= T1 && !go) { const q = jumpAt(t - T1, T2 - T1, back); man.pose = q.pose; pg.pos = va(drop, V(0, q.h)); pg.scale = 1.12 * Math.max(q.s, 0.001); man.col = Al(W, Ph(q.s, 0.01, 0.06)); }
            else if (go) { man.pose = gaitPose((t - T2) * 1.15, 180, 0, 1); pg.pos = V(0, -150); pg.scale = 1.4; man.col = Al(W, Ph(t, T2 + 0.05, T2 + 0.25)); }
            else { man.pose = null; pg.pos = home; pg.scale = 1; man.col = W.slice(); }
            mp.alpha = 1 - Ph(t, T2 - 0.25, T2); rd.alpha = Ph(t, T2, T2 + 0.3);
            for (let k = 0; k < 4; k++) { const d = 1 + (((k - (t - T2) * 0.9) % 4) + 4) % 4 * 1.3, x = 290 / d, al = 0.8 * Ph(d, 1, 1.4) * (1 - Ph(d, 4.6, 6.2)); SetSeg(ls[k], V(-x, 60 - 250 / d), V(-x, 60 + 150 / d)); SetSeg(ls[k + 4], V(x, 60 - 250 / d), V(x, 60 + 150 / d)); SetA(ls[k], al); SetA(ls[k + 4], al); }
            SetRip(rip, drop, Ph(t, T2, T2 + 0.5));
            const tk = Ph(t, T1 + 0.3, T1 + 0.5) * (1 - Ph(t, T2 - 0.2, T2)); SetA(toastB, tk); SetA(toastT, tk);
        };
    }
    // 11 收起：四邊都一樣，往那一邊滑
    {
        const p = NewPage('收起成一條線', '四邊都能收：往那一邊滑，就滑出去，\n只剩一條線；同一邊的東西一起收。\n下面的按鈕列展開時，要滑兩次。\n點那條線（或往回滑），就拉出來。', 6.4);
        const s = p.stage, dk = SNode(s);
        SBox(dk, V(0, 0), V(330, 80), 30, Al(W, 0.5));
        for (let i = 0; i < 4; i++) SRing(dk, V(-117 + i * 78, 0), 52, Al(W, 0.55));
        const tp = SNode(s); SRing(tp, V(-250, 0), 42, Al(W, 0.7)); SText(tp, '?', 22, W, V(-250, 0)); SetSeg(SLine(tp, 3, Al(W, 0.8)), V(-150, 0), V(110, 0));
        for (let i = 0; i < 9; i++) SetSeg(SLine(tp, 3, Al(W, 0.8)), V(-140 + i * 30, 0), V(-140 + i * 30, i % 4 ? 10 : 18));
        const rt = houses(s);
        const bl = SLine(s, 6, W), tl = SLine(s, 6, W), rl = SLine(s, 6, W); SetSeg(bl, V(-60, -190), V(60, -190)); SetSeg(tl, V(-60, 190), V(60, 190)); SetSeg(rl, V(284, -48), V(284, 48));
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const k1 = Ez(Ph(t, 0.8, 1.2)) * (1 - Ez(Ph(t, 4.3, 4.7))), k2 = Ez(Ph(t, 2.0, 2.4)) * (1 - Ez(Ph(t, 5.0, 5.4))), k3 = Ez(Ph(t, 3.1, 3.5)) * (1 - Ez(Ph(t, 5.7, 6.1)));
            dk.pos = V(0, -152 - k1 * 110); dk.alpha = 1 - k1; SetA(bl, 0.9 * k1);
            tp.pos = V(0, 158 + k2 * 90); tp.alpha = 1 - k2; SetA(tl, 0.9 * k2);
            rt.pos = V(200 + k3 * 150, 0); rt.alpha = 1 - k3; SetA(rl, 0.9 * k3);
            let fp, fa, dn = false;
            if (t < 1.4) { fp = t < 0.65 ? Mv(t, 0.15, 0.55, V(150, -60), V(40, -152)) : Mv(t, 0.65, 1.1, V(40, -152), V(40, -230)); fa = Ph(t, 0.1, 0.25) * (1 - Ph(t, 1.15, 1.35)); dn = t > 0.6 && t < 1.1; }
            else if (t < 2.6) { fp = t < 1.85 ? Mv(t, 1.4, 1.75, V(120, 60), V(20, 150)) : Mv(t, 1.85, 2.3, V(20, 150), V(20, 216)); fa = Ph(t, 1.4, 1.55) * (1 - Ph(t, 2.35, 2.55)); dn = t > 1.8 && t < 2.3; }
            else if (t < 3.7) { fp = t < 3.0 ? Mv(t, 2.6, 2.9, V(80, -60), V(190, 0)) : Mv(t, 3.0, 3.4, V(190, 0), V(290, 0)); fa = Ph(t, 2.6, 2.75) * (1 - Ph(t, 3.45, 3.65)); dn = t > 2.95 && t < 3.4; }
            else if (t < 4.6) { fp = Mv(t, 3.75, 4.1, V(150, -90), V(0, -190)); fa = Ph(t, 3.75, 3.9) * (1 - Ph(t, 4.35, 4.5)); dn = t > 4.18 && t < 4.3; }
            else if (t < 5.3) { fp = Mv(t, 4.6, 4.85, V(100, 80), V(0, 190)); fa = Ph(t, 4.6, 4.7) * (1 - Ph(t, 5.1, 5.25)); dn = t > 4.9 && t < 5.02; }
            else { fp = Mv(t, 5.3, 5.55, V(170, 60), V(280, 0)); fa = Ph(t, 5.3, 5.4) * (1 - Ph(t, 5.85, 6.05)); dn = t > 5.6 && t < 5.72; }
            SetFg(f, fp, fa, dn);
            SetRip(rip, t < 4.8 ? V(0, -190) : t < 5.5 ? V(0, 190) : V(284, 0), t < 4.8 ? Ph(t, 4.22, 4.75) : t < 5.5 ? Ph(t, 4.94, 5.45) : Ph(t, 5.64, 6.2), 70);
        };
    }
    pages.forEach(setOrder);
    return pages;
}

// ---------------------------------------------------------------- 面板（DOM）＋ 換頁
// 尺寸單位（dock.js 的 --u 也用這兩個上下限）：短邊 ÷ 1080；最小的字（29u）不小於 11 px、電腦上也不會放太大
export const UMIN = +(11 / 29).toFixed(4), UMAX = 0.52;
export const U = () => Math.min(Math.max(Math.min(innerWidth, innerHeight) / 1080, UMIN), UMAX);

// 0.68 排版：標題和內文都靠左，跟插圖的左邊對齊；頁碼靠右、跟標題同一行（Adobe Fonts 的標題列就是這樣排）。字級見 dock.js
const STW = 600, STH = 440, PAD = 42, TUT_R = 74;
const TTL_H = 80, NUM_W = 140, BODY_H = 230, G2 = 20, G4 = 26, G5 = 34;   // G4、G5＝扣掉字上下本來就有的空，看得到的都是 42
const CSS = `
@font-face { font-family: DzHand; src: url("${HAND_URL}") format('woff'); font-display: swap; }
#dz-tbtn { left: calc(42 * var(--u) + env(safe-area-inset-left)); top: calc(42 * var(--u) + env(safe-area-inset-top)); width: calc(84 * var(--u)); height: calc(84 * var(--u)); display: grid; place-items: center; padding: 0; color: rgb(245,245,247); cursor: pointer; z-index: 39; }
#dz-tbtn .dz-ic { width: calc(42 * var(--u)); height: calc(42 * var(--u)); }
#dz-tut { font-family: ${HAND}; font-synthesis: none; inset: 0; z-index: 60; background: rgba(0,0,0,.6); display: none; }
@media (orientation: landscape) { body.dz-tuton > .dz:not(#dz-tut) { opacity: 0 !important; pointer-events: none !important; } }
#dz-tut .pn { position: absolute; left: 50%; top: 50%; border-radius: calc(${TUT_R} * var(--u)); touch-action: none; }
#dz-tut .st { position: absolute; background: rgb(28,28,30); border-radius: calc(32 * var(--u)); overflow: hidden; }
#dz-tut .st canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#dz-tut .tx { position: absolute; white-space: pre; }
#dz-tut .num { font-size: calc(34 * var(--u)); line-height: calc(${TTL_H + 30} * var(--u)); color: rgb(161,161,166); text-align: right; font-variant-numeric: tabular-nums; }
#dz-tut .ttl { font-size: calc(66 * var(--u)); font-weight: 400; line-height: calc(${TTL_H} * var(--u)); color: rgb(245,245,247); }
#dz-tut .bd { font-size: calc(40 * var(--u)); line-height: var(--lb); color: rgb(245,245,247); }
#dz-tut .nb { position: absolute; width: calc(116 * var(--u)); height: calc(116 * var(--u)); margin: calc(-58 * var(--u)) 0 0 calc(-58 * var(--u)); border: 0; padding: 0; background: none; cursor: pointer; }
#dz-tut .nb svg { width: 100%; height: 100%; display: block; overflow: visible; }
#dz-tut .dots { position: absolute; width: 0; height: 0; }
#dz-tut .dots i { position: absolute; width: calc(11 * var(--u)); height: calc(11 * var(--u)); margin: calc(-5.5 * var(--u)) 0 0 calc(-5.5 * var(--u)); border-radius: 50%; background: rgb(245,245,247); }
`;

export function makeTutorial({ el, H, makeSwipe, onOpen }) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const pages = buildPages();
    const btn = el('button', 'dz dz-panel dz-top dz-pad', null, icon(11)); btn.id = 'dz-tbtn'; btn.type = 'button'; btn.setAttribute('aria-label', '教學');
    const ov = el('div', 'dz'); ov.id = 'dz-tut';
    const pn = el('div', 'dz-panel pn', ov);
    const box = el('div', 'st', pn), cv = el('canvas', '', box), ctx = cv.getContext('2d');
    const sheet = document.createElement('canvas'), sx2 = sheet.getContext('2d'); let sheetKey = '';   // 畫紙
    const num = el('div', 'tx num', pn), ttl = el('div', 'tx ttl', pn), bd = el('div', 'tx bd', pn);
    const svgLine = (a, b) => `<line x1="${55 + a[0]}" y1="${55 - a[1]}" x2="${55 + b[0]}" y2="${55 - b[1]}" stroke="rgb(245,245,247)" stroke-width="3.8" stroke-linecap="round"/>`;
    const nb = (segs, fn) => { const b = el('button', 'nb', pn); b.type = 'button'; b.innerHTML = `<svg viewBox="0 0 110 110">${segs.map(s => svgLine(s[0], s[1])).join('')}</svg>`; b.addEventListener('click', e => { e.stopPropagation(); fn(); }); return b; };
    const prev = nb([[[8, 22], [-12, 0]], [[-12, 0], [8, -22]]], () => step(-1));
    const next = nb([[[-8, 22], [12, 0]], [[12, 0], [-8, -22]]], () => step(1));
    const cls = nb([[[-17, -17], [17, 17]], [[-17, 17], [17, -17]]], () => close());
    const dotRow = el('div', 'dots', pn), dots = pages.map((_, i) => { const d = el('i', '', dotRow); d.style.left = `calc(${(i - (pages.length - 1) * 0.5) * 26} * var(--u))`; return d; });

    let on = false, A = 0, T = 0, page = 0, sc = 1.5, w = 900;
    let off = 0, offV = 0, vel = 0, anim = 0, dir = 0, drag = false, dragEnd = -9, edgeBuzz = false, fid = null, sx = 0, sy = 0, lastX = 0, lastT = 0;
    const now = () => performance.now() / 1000;
    const P = (e, x, y, wd, hh) => {                   // 照 Unity 的 anchoredPosition（面板中心為 0、y 朝上、pivot 左上）
        e.style.left = `calc(${PW / 2 + x} * var(--u))`; e.style.top = `calc(${PH / 2 - y} * var(--u))`;
        e.style.width = `calc(${wd} * var(--u))`; e.style.height = `calc(${hh} * var(--u))`;
    };
    const at = (e, x, y) => { e.style.left = `calc(${PW / 2 + x} * var(--u))`; e.style.top = `calc(${PH / 2 - y} * var(--u))`; };
    let PW = 1840, PH = 804, txt = [], fit = 1;
    function layout() {
        const pt = innerHeight > innerWidth;
        if (!pt) {
            PW = 1840; PH = 804;
            sc = (PH - 2 * PAD) / STH; const sw = STW * sc, left = -PW / 2 + PAD;
            box.style.left = `calc(${PAD} * var(--u))`; box.style.top = `calc(${PAD} * var(--u))`;
            const X = left + sw + PAD, WD = PW / 2 - PAD - X, blk = TTL_H + G2 + BODY_H, top = 24 + blk / 2;
            txt = [[ttl, X, top, WD - NUM_W, TTL_H], [num, X + WD - NUM_W, top, NUM_W, TTL_H], [bd, X, top - TTL_H - G2, WD, BODY_H]];
            const ny = -PH / 2 + PAD + 25;
            at(dotRow, X + WD / 2, ny); at(prev, X + 15, ny); at(next, X + WD - 15, ny); at(cls, PW / 2 - PAD - 20, PH / 2 - PAD - 20);
        } else {
            PW = Math.min(996, innerWidth / U() - 2 * PAD); sc = (PW - 2 * PAD) / STW; const sh = STH * sc;
            PH = PAD + sh + G4 + TTL_H + G2 + BODY_H + G5 + 50 + PAD;
            box.style.left = `calc(${PAD} * var(--u))`; box.style.top = `calc(${PAD} * var(--u))`;
            let y = PH / 2 - PAD - sh - G4; const X = -PW / 2 + PAD, WD = PW - 2 * PAD;
            txt = [[ttl, X, y, WD - NUM_W, TTL_H], [num, X + WD - NUM_W, y, NUM_W, TTL_H]]; y -= TTL_H + G2;
            txt.push([bd, X, y, WD, BODY_H]); y -= BODY_H + G5;
            const ny = y - 25;
            at(dotRow, 0, ny); at(prev, -PW / 2 + PAD + 15, ny); at(next, PW / 2 - PAD - 15, ny); at(cls, PW / 2 - 2 * PAD - 18, PH / 2 - 2 * PAD - 18);   // 叉也離圖邊 M
        }
        pn.style.width = `calc(${PW} * var(--u))`; pn.style.height = `calc(${PH} * var(--u))`; pn.style.margin = `calc(${-PH / 2} * var(--u)) 0 0 calc(${-PW / 2} * var(--u))`;
        box.style.width = `calc(${STW * sc} * var(--u))`; box.style.height = `calc(${STH * sc} * var(--u))`;
        w = STW * sc;
        // 網頁的視窗比例不一定像手機（例如電腦上的瀏覽器）：放不下就整塊等比縮小，比例不變
        fit = Math.min(1, (innerWidth / U() - 2 * PAD) / PW, (innerHeight / U() - 2 * PAD) / PH);
        num.style.fontSize = fit < 1 ? `calc(${(34 / fit).toFixed(2)} * var(--u))` : '';       // 縮小的時候頁碼還是最小字級
        const dpr = Math.min(devicePixelRatio || 1, 3), px = Math.round(STW * sc * U() * fit * dpr), py = Math.round(STH * sc * U() * fit * dpr);
        if (cv.width !== px || cv.height !== py) { cv.width = px; cv.height = py; }
    }
    function show(i) {
        page = Math.min(Math.max(i, 0), pages.length - 1); T = 0;
        const p = pages[page];
        num.textContent = (page + 1) + ' / ' + pages.length; ttl.textContent = p.title; bd.textContent = p.body;
        prev.style.opacity = page === 0 ? 0.25 : 1;
        p.tick(0);
    }
    function open() {
        if (on) return;
        onOpen?.(); font();
        off = offV = 0; anim = 0; drag = false; fid = null;
        on = true; ov.style.display = 'block'; shut(true); layout(); show(0); H.tap();
    }
    function close() { if (!on) return; on = false; shut(false); H.double(); }
    // 教學開著的時候，後面的按鈕不能按、鍵盤也選不到
    function shut(v) { document.body.classList.toggle('dz-tuton', v); for (const e of document.body.children) if (e !== ov && e.classList.contains('dz')) e.inert = v; }
    const swp = makeSwipe(); let felt = false;                      // 一滑起來就重重一下；慢慢拖過去的，換頁再一下（甩過去的只有一下）
    function go(d, slide) {                                         // slide＝滑過去的（重一點）；按鈕＝一般的一下。每一下都要震
        if (anim === 1) { if (!slide) H.touch(); return; }
        const n = page + d;
        if (n >= pages.length) { close(); anim = 3; return; }       // 最後一頁往下一頁：看完了，關掉
        if (n < 0) { anim = 3; H.touch(); return; }                 // 第一頁再往前：彈回去
        dir = d; anim = 1; slide ? swp.hit() : H.tap();
    }
    function step(d) { if (drag || now() - dragEnd < 0.15) return; go(d); }   // 剛剛是拖曳放開，不算按鈕
    btn.addEventListener('click', open);
    const font = () => document.fonts?.load('40px DzHand', '教學').then(() => { sheetKey = ''; }).catch(() => { });      // 手寫字先下載好（90 KB），打開教學才不會先看到別的字體；載到了把插圖裡的字重畫一次
    setTimeout(font, 2500);
    let ovDown = false; ov.addEventListener('pointerdown', e => { ovDown = e.target === ov; });
    ov.addEventListener('click', e => { if (e.target === ov && ovDown) close(); });   // 點面板外面：關掉（從面板裡拖到外面才放開的不算）
    // 左右滑換頁：拖著走（Mathf.SmoothDamp 換成一樣的公式）
    function smoothDamp(cur, target, smooth, dt) {
        const omega = 2 / smooth, x = omega * dt, ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const change = cur - target, tmp = (offV + omega * change) * dt;
        offV = (offV - omega * tmp) * ex;
        let out = target + (change + tmp) * ex;
        if ((target - cur > 0) === (out > target)) { out = target; offV = 0; }
        return out;
    }
    pn.addEventListener('pointerdown', e => {
        if (fid !== null) return;
        if (!e.target.closest('button')) H.touch(); fid = e.pointerId; sx = e.clientX; sy = e.clientY; lastX = e.clientX; lastT = now(); vel = 0; drag = felt = edgeBuzz = false;
    });
    addEventListener('pointermove', e => {
        if (e.pointerId !== fid || !on) return;
        const u = U(); let dx = (e.clientX - sx) / u; const dy = (e.clientY - sy) / u;
        if (!drag && anim !== 1 && Math.abs(dx) > 14 && Math.abs(dx) > 1.2 * Math.abs(dy)) { drag = true; anim = 0; sx = e.clientX - off * u; dx = off; if (!felt) { felt = true; swp.hit(); } }
        else if (!felt && Math.hypot(dx, dy) > 90) { felt = true; swp.hit(); }      // 上下滑、拖不動的時候也要有感覺
        if (drag) {
            const edge = dx > 0 && page === 0;                    // 第一頁往右拉：有阻力
            off = edge ? w * 0.25 * (1 - 1 / (1 + dx / w * 1.2)) * 2 : dx;
            if (edge && !edgeBuzz && dx > 80) { edgeBuzz = true; H.touch(); }
            const t = now(), dt = t - lastT; if (dt > 0) vel = lerp(vel, (e.clientX - lastX) / u / dt, 0.5);
            lastT = t;
        }
        lastX = e.clientX;
    });
    const up = (e, cancel) => {
        if (e.pointerId !== fid) return;
        fid = null;
        if (!drag) return;
        drag = false; dragEnd = now();
        const d = off < 0 ? 1 : -1, fling = Math.abs(vel) > 700 && Math.sign(vel) === -d;   // 甩一下也算
        offV = vel;
        if (!cancel && (Math.abs(off) > w * 0.22 || fling)) go(d, true); else anim = 3;
    };
    addEventListener('pointerup', e => up(e, false)); addEventListener('pointercancel', e => up(e, true));

    function render() {
        const p = pages[page], f = clamp01(Math.abs(off) / w), k = cv.width / STW;
        // 這一張（每秒 12 張）：換張才重畫；左右滑的時候整張紙跟著手指走，所以滑動還是順的
        const no = Math.floor(T * FPS + 1e-6), key = page + ',' + no + ',' + cv.width;
        if (key !== sheetKey) {
            sheetKey = key; frameNo = no;
            const q = (no / FPS) % (p.len + INTRO), tt = Math.max(0, q - INTRO), fade = 1 - Ph(tt, p.len - 0.35, p.len), g = q / INTRO;
            p.tick(tt);
            if (sheet.width !== cv.width || sheet.height !== cv.height) { sheet.width = cv.width; sheet.height = cv.height; }
            const base = () => sx2.setTransform(k, 0, 0, -k, cv.width / 2, cv.height / 2);
            sx2.setTransform(1, 0, 0, 1, 0, 0); sx2.clearRect(0, 0, cv.width, cv.height);
            base(); draw(sx2, p.stage, fade, false, g);
            grain(sx2, cv.width, cv.height);
            base(); draw(sx2, p.stage, fade, true, g);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.globalAlpha = 1 - 0.85 * f; const z = 1 - 0.05 * f;
        ctx.setTransform(z, 0, 0, z, cv.width / 2 * (1 - z) + off / sc * k, cv.height / 2 * (1 - z));
        ctx.drawImage(sheet, 0, 0); ctx.globalAlpha = 1;
        // 文字走 30%、淡得比較快（還沒滑出面板就看不到）；頁點跟著滑動的進度變亮
        const ta = 1 - clamp01(f * 2.4);
        for (const [e, x, y, wd, hh] of txt) { P(e, x + off * 0.3, y, wd, hh); e.style.opacity = ta; }
        const nbI = page + (off < 0 ? 1 : -1);
        dots.forEach((d, i) => {
            const o = i === page ? 1 - f : (i === nbI ? f : 0);
            d.style.opacity = lerp(0.37, 1, o); d.style.transform = `scale(${lerp(1, 1.35, o)})`;
        });
    }
    // 每幀（dock.js 的 update 叫）。「?」每個畫面都在左上角同一個位置（0.69），不用算
    function tick(dt) {
        A = Math.abs((on ? 1 : 0) - A) <= dt * 6 ? (on ? 1 : 0) : A + Math.sign((on ? 1 : 0) - A) * dt * 6;
        ov.style.opacity = A; ov.style.pointerEvents = on ? 'auto' : 'none';
        pn.style.transform = `scale(${lerp(0.96, 1, A) * fit})`;
        if (!on && A <= 0) { if (ov.style.display !== 'none') ov.style.display = 'none'; return; }
        layout();
        T += dt;
        if (!drag) {
            if (anim === 1) {          // 滑出去
                const tgt = -dir * w;
                off = smoothDamp(off, tgt, 0.07, dt);
                if (Math.abs(off - tgt) < w * 0.1) { show(page + dir); off = dir * w * 0.5; offV = 0; anim = 2; }
            } else if (anim === 2 || anim === 3) {    // 滑進來／彈回原位
                off = smoothDamp(off, 0, anim === 2 ? 0.16 : 0.12, dt);
                if (Math.abs(off) < 0.5 && Math.abs(offV) < 20) { off = 0; anim = 0; }
            }
        }
        render();
    }
    return {
        open, close, tick, btn,
        get on() { return on; },
        // 預覽用：指定頁、時間、拖到哪
        pv(i, t, o = 0) { on = true; A = 1; ov.style.display = 'block'; document.body.classList.add('dz-tuton'); layout(); pn.style.transform = `scale(${fit})`; show(i); T = t + INTRO; off = o; sheetKey = ''; render(); },
    };
}
