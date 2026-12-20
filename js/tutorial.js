// 教學「?」：App 0.62–0.64 的 DzTutorial（教學部分）＋ DzDoodle 搬到網頁
//   一頁一個功能，每頁一段循環的手繪線動畫（程式畫的，沒有影片檔）；左右滑或按 ‹ › 換頁；按 ×、點外面就關掉
//   數字（位置、大小、時間）照 App 原始碼；座標＝舞台中心為 0、y 朝上（跟 Unity 一樣），畫的時候才翻過來
//   版面（0.63）：圓角同心（外角 72 − 留白 48 ＝ 內角 24）；字級與間距照黃金比例：頁碼 22 → 內文 36 → 標題 58
//   換頁動態（0.64）：手指拖著內容走（插圖在框裡滑、文字只走 30% 而且淡得快）；放開後滑出去、下一頁從另一邊滑進來；
//     不夠遠就彈回原位；第一頁再往右拉有阻力；頁點跟著滑動的進度變亮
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
const W = [1, 1, 1, 1], ACC = [1, 0.70, 0.42, 1], GREEN = [0.45, 0.95, 0.55, 1];
const Al = (c, a) => [c[0], c[1], c[2], a];
const cl = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
const css = c => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3]})`;
// System.Random 換成固定種子的小亂數（數值跟 App 不同，排法一樣是隨機撒）
const Rng = seed => { let s = seed * 9301 + 49297; return { next() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; } }; };

// ---------------------------------------------------------------- 手繪線（DzDoodle）
let nextSeed = 1, boil = 0;
function Hn(n, i) { const x = Math.sin((n.seed + boil * 1013) * 0.013 + i * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }
function stroke(path, n, src, h, wobK = 1) {
    const wob = 2.2, p = [];
    for (let i = 0; i + 1 < src.length; i++) {
        const a = src[i], b = src[i + 1], d = vs(b, a), len = Math.hypot(d[0], d[1]);
        const m = Math.max(1, Math.ceil(len / 16)), nr = len > 0.01 ? [-d[1] / len, d[0] / len] : [0, 0];
        for (let k = 0; k < m; k++) {
            const t = k / m, edge = (i === 0 && k === 0) ? 0.5 : 1;
            p.push(va(vl(a, b, t), vm(nr, wob * wobK * edge * Hn(n, h.i++))));
        }
    }
    const e = src[src.length - 1], j = wob * 0.3 * Hn(n, h.i++); p.push([e[0] + j, e[1] + j]);
    for (let i = 0; i < p.length; i++) {
        const w = n.width * (1 + 0.18 * Hn(n, h.i++)) * 0.5;
        path.moveTo(p[i][0] + w, p[i][1]); path.arc(p[i][0], p[i][1], w, 0, Math.PI * 2);
        if (i + 1 < p.length) {
            const d = vs(p[i + 1], p[i]), len = Math.hypot(d[0], d[1]); if (len < 0.01) continue;
            const q = [-d[1] / len * w, d[0] / len * w];
            path.moveTo(p[i][0] + q[0], p[i][1] + q[1]); path.lineTo(p[i][0] - q[0], p[i][1] - q[1]);
            path.lineTo(p[i + 1][0] - q[0], p[i + 1][1] - q[1]); path.lineTo(p[i + 1][0] + q[0], p[i + 1][1] + q[1]); path.closePath();
        }
    }
}
function side(path, n, a, b, h) {
    const d0 = vs(b, a), len = Math.hypot(d0[0], d0[1]); if (len < 0.01) return;
    const d = vm(d0, 1 / len), o = Math.min(7, len * 0.08), nr = [-d[1], d[0]], wob = 2.2;
    const s0 = va(vs(a, vm(d, o * (0.4 + 0.6 * Math.abs(Hn(n, h.i++))))), vm(nr, wob * Hn(n, h.i++)));
    const s1 = va(va(b, vm(d, o * (0.4 + 0.6 * Math.abs(Hn(n, h.i++))))), vm(nr, wob * Hn(n, h.i++)));
    stroke(path, n, [s0, s1], h);
}
function doodlePath(n) {
    const path = new Path2D(), h = { i: 0 };
    if (n.kind === 'line') { if (n.pts && n.pts.length >= 2) stroke(path, n, n.pts, h); return path; }
    const x0 = -n.w / 2, x1 = n.w / 2, y0 = -n.h / 2, y1 = n.h / 2;
    if (n.kind === 'box') {
        const p0 = [x0, y0], p1 = [x1, y0], p2 = [x1, y1], p3 = [x0, y1];
        side(path, n, p0, p1, h); side(path, n, p1, p2, h); side(path, n, p2, p3, h); side(path, n, p3, p0, h);
        return path;
    }
    // 圓圈：半徑抖一下、有一點點橢圓，多畫一小段讓頭尾疊在一起
    const rad = Math.max(Math.min(n.w, n.h) * 0.5 - n.width * 0.5, 1), cnt = Math.min(Math.max(Math.round(rad / 3), 10), 30);
    const a0 = Hn(n, h.i++) * Math.PI, sweep = Math.PI * 2 + 0.45, ex = 1 + 0.06 * Hn(n, h.i++), ring = [];
    for (let i = 0; i <= cnt; i++) {
        const a = a0 + sweep * i / cnt, rr = rad * (1 + 0.045 * Hn(n, h.i++)) + (i === cnt ? 2 : 0);
        ring.push([Math.cos(a) * rr * ex, Math.sin(a) * rr / ex]);
    }
    stroke(path, n, ring, h, 0.35);
    return path;
}

// ---------------------------------------------------------------- 舞台上的小零件（像 Unity 的 RectTransform 樹）
class Node {
    constructor(parent, kind) {
        this.kind = kind; this.pos = [0, 0]; this.w = 0; this.h = 0; this.scale = 1; this.rot = 0; this.alpha = 1;
        this.col = [1, 1, 1, 1]; this.width = 3; this.pts = null; this.on = true; this.kids = []; this.clip = false;
        this.text = ''; this.size = 24; this.left = false; this.seed = nextSeed++ * 7919;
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
function SetFg(f, pos, a, down) { f.r.pos = pos; f.r.scale = down ? 0.82 : 1; f.fill.col = [1, 1, 1, (down ? 0.35 : 0.1) * a]; f.ring.col = [1, 1, 1, 0.95 * a]; }
function SetRip(r, pos, u, max = 150) {
    const on = u > 0 && u < 1; r.on = on; if (!on) return;
    r.pos = pos; r.w = r.h = lerp(30, max, u); r.col = [1, 1, 1, 0.85 * (1 - u)];
}
const BLD = [[-200, 60, 110], [-132, 50, 170], [-70, 62, 90], [-2, 56, 200], [62, 60, 130], [128, 48, 160], [194, 60, 100]];
// 小人（DzControlUI.PegSprite）：一顆頭、身體、兩手、兩腳的線
function drawPeg(ctx) {
    ctx.save(); ctx.scale(45, 66); ctx.translate(0, 1);
    ctx.lineWidth = 0.15; ctx.lineCap = 'round'; ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, 0.72, 0.24, 0.24, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0.46); ctx.lineTo(0, -0.22);
    ctx.moveTo(-0.62, 0.02); ctx.lineTo(0, 0.30); ctx.lineTo(0.62, 0.02);
    ctx.moveTo(-0.42, -0.94); ctx.lineTo(0, -0.22); ctx.lineTo(0.42, -0.94);
    ctx.stroke(); ctx.restore();
}

function draw(ctx, n, a) {
    if (!n.on) return;
    a *= n.alpha; if (a <= 0.002) return;
    ctx.save();
    ctx.translate(n.pos[0], n.pos[1]);
    if (n.rot) ctx.rotate(n.rot * Math.PI / 180);
    if (n.scale !== 1) ctx.scale(n.scale, n.scale);
    const ca = n.col[3] * a;
    if (n.kind === 'line' || n.kind === 'box' || n.kind === 'ring') {
        if (ca > 0.002) { ctx.fillStyle = css(Al(n.col, ca)); ctx.fill(doodlePath(n)); }
    } else if (n.kind === 'dot') {
        if (ca > 0.002) { ctx.fillStyle = css(Al(n.col, ca)); ctx.beginPath(); ctx.arc(0, 0, n.w / 2, 0, Math.PI * 2); ctx.fill(); }
    } else if (n.kind === 'text') {
        if (ca > 0.002 && n.text) {
            ctx.scale(1, -1); ctx.fillStyle = css(Al(n.col, ca));
            ctx.font = `${n.size}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif`;
            ctx.textAlign = n.left ? 'left' : 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n.text, 0, 0);
        }
    } else if (n.kind === 'peg') {
        if (ca > 0.002) { ctx.globalAlpha = ca; ctx.scale(n.w / 90, n.h / 132); drawPeg(ctx); ctx.globalAlpha = 1; }
    }
    if (n.clip) { ctx.beginPath(); ctx.rect(-n.w / 2, -n.h / 2, n.w, n.h); ctx.clip(); }
    for (const k of n.kids) draw(ctx, k, a);
    ctx.restore();
}

// ---------------------------------------------------------------- 十頁
function buildPages() {
    const pages = [];
    const NewPage = (title, body, len) => { const p = { title, body, len, stage: SNode(null), tick: null }; pages.push(p); return p; };
    // 1 對準模型
    {
        const p = NewPage('對準模型', '把手機鏡頭對著T21實體模型，\n哪個角度都可以。\n上方出現「已對準」之後，\n光點就會貼在模型上。', 4.6);
        const s = p.stage, gy = -150;
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-270, gy), V(270, gy));
        const rnd = Rng(3), dots = [];
        for (const b of BLD) {
            SBox(s, V(b[0], gy + b[2] * 0.5), V(b[1], b[2]), 6, Al(W, 0.75));
            for (let k = 0; k < 3; k++) dots.push(SDot(s, V(b[0] + (rnd.next() - 0.5) * b[1] * 0.55, gy + 18 + rnd.next() * (b[2] - 36)), 9, ACC));
        }
        const cn = []; for (let i = 0; i < 8; i++) cn.push(SLine(s, 4, W));
        const pill = SBox(s, V(0, 180), V(220, 50), 25, W);
        const pd = SDot(s, V(-68, 180), 12, GREEN), ptx = SText(s, '已對準', 24, W, V(14, 180));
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
        const p = NewPage('調整光點', '點下方的按鈕打開滑桿：\n亮度、大小、特效、白平衡、\n彩度、色相、動態；拖動就即時改變。\n再點一次按鈕、或點空白處就收起。', 4.6);
        const s = p.stage, dy = -165;
        SBox(s, V(0, dy), V(470, 96), 30, Al(W, 0.5));
        const rings = []; for (let i = 0; i < 5; i++) rings.push(SRing(s, V(-184 + i * 92, dy), 62, Al(W, 0.55)));
        const card = SNode(s); card.pos = V(0, -20);
        SBox(card, V(0, 0), V(470, 130), 30, Al(W, 0.6));
        SText(card, '亮度', 24, W, V(-200, 28), true);
        const val = SText(card, '', 24, W, V(-40, 28), true);
        SetSeg(SLine(card, 4, Al(W, 0.3)), V(-200, -25), V(200, -25));
        const fill = SLine(card, 4, ACC), knob = SDot(card, V(0, 0), 30, W);
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const btn = V(-184, dy), kv = lerp(0.35, 0.8, Ez(Ph(t, 2.0, 3.2))), kx = lerp(-200, 200, kv);
            const knobS = va(V(kx, -25), card.pos);
            SetSeg(fill, V(-200, -25), V(kx, -25)); knob.pos = V(kx, -25);
            val.text = Math.round(kv * 200) + '%';
            card.alpha = Ez(Ph(t, 1.0, 1.3)); card.scale = lerp(0.94, 1, card.alpha);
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
        const p = NewPage('我的設計・規劃圖', '「我的設計」：換成照明分區後的大直，\n燈變暖、變少（夜空額度），星星變多；\n再按一次，回到原本的設定。\n「規劃圖」：在模型上畫出四個照明分區。', 5.0);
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
        const bp = V(230, -130), ring = SRing(s, bp, 66, Al(W, 0.55)), lab = SText(s, '我的設計', 20, W, va(bp, V(0, -56)));
        const mode = SText(s, '', 24, W, V(-60, 195)), rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const k = t < 1.05 ? 0 : t < 3.55 ? Ez(Ph(t, 1.05, 1.8)) : 1 - Ez(Ph(t, 3.55, 4.2));
            for (let i = 0; i < win.length; i++) { const c = cl(W, ACC, k); c[3] = off[i] ? 0.9 * (1 - k) : 0.9; win[i].col = c; }
            for (let i = 0; i < stars.length; i++) SetA(stars[i], i < 4 ? 0.7 : 0.7 * Ez(Ph(k, i / 18 * 0.6, i / 18 * 0.6 + 0.4)));
            ring.col = cl(Al(W, 0.55), ACC, k); lab.col = cl(W, ACC, k);
            mode.text = k > 0.5 ? '我的設計' : '現在的大直';
            SetRip(rip, bp, Math.max(Ph(t, 0.95, 1.6), Ph(t, 3.45, 4.1)));
            const dn = (t > 0.95 && t < 1.15) || (t > 3.45 && t < 3.65);
            const fp = t < 2 ? Mv(t, 0.3, 0.9, V(120, -260), bp) : bp;
            SetFg(f, fp, Ph(t, 0.1, 0.3) * (1 - Ph(t, 4.0, 4.3)) * (t > 1.4 && t < 3.1 ? 0.25 : 1), dn);
        };
    }
    // 4 點兩下進街景
    {
        const p = NewPage('點兩下走進街景', '在模型上點兩下，就會站到那裡，\n走進那裡的街景。\n街道、房子旁邊、山坡都可以點。\n手機往哪裡指，就看哪裡。', 4.6);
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
    // 5 街景裡移動
    {
        const p = NewPage('在街景裡走', '往想去的方向點兩下，\n就會一路走過去。\n也可以打開地圖，把小人拖過去。\n按左上角「← 回到模型」離開。', 4.2);
        const s = p.stage, vp = V(0, 50);
        SetSeg(SLine(s, 3, Al(W, 0.25)), V(-300, 50), V(300, 50));
        SetSeg(SLine(s, 4, Al(W, 0.8)), vp, V(-330, -250)); SetSeg(SLine(s, 4, Al(W, 0.8)), vp, V(330, -250));
        const ls = []; for (let i = 0; i < 10; i++) ls.push(SLine(s, 3, W));
        SText(s, '← 回到模型', 22, ACC, V(-282, 192), true);
        const q = V(0, -10), r1 = SRing(s, V(0, 0), 40, W), r2 = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const o = Ez(Ph(t, 1.2, 3.2));
            for (let k = 0; k < 5; k++) {
                const d = 1 + (k + 1 - o) * 1.3, x = 300 / d, top = 50 + 230 / d, bot = 50 - 260 / d;
                const a = 0.8 * Ph(d, 1.0, 1.5) * (1 - Ph(d, 5.5, 7.5));
                SetSeg(ls[k], V(-x, bot), V(-x, top)); SetSeg(ls[k + 5], V(x, bot), V(x, top));
                SetA(ls[k], a); SetA(ls[k + 5], a);
            }
            SetRip(r1, q, Ph(t, 0.75, 1.35)); SetRip(r2, q, Ph(t, 1.0, 1.6));
            const dn = (t > 0.7 && t < 0.8) || (t > 0.95 && t < 1.05);
            SetFg(f, Mv(t, 0.15, 0.65, V(140, -220), q), Ph(t, 0.05, 0.25) * (1 - Ph(t, 1.15, 1.35)), dn);
        };
    }
    // 6 抬頭看星空
    {
        const p = NewPage('抬頭看星空', '把手機往天上舉（仰角超過30°），\n就會看到站的地方真正看得到的星空；\n放下來，就回到模型。\n在街景裡也可以抬頭看。', 5.2);
        const s = p.stage, gy = -150, P0 = V(-150, -70);
        SetSeg(SLine(s, 3, Al(W, 0.5)), V(-280, gy), V(280, gy));
        const lights = [], rnd = Rng(11);
        for (let i = 0; i < 4; i++) {
            const x = 120 + i * 46, h = 40 + rnd.next() * 50;
            SBox(s, V(x, gy + h * 0.5), V(36, h), 5, Al(W, 0.7));
            lights.push(SDot(s, V(x, gy + h * 0.55), 8, ACC));
        }
        const stars = []; for (let i = 0; i < 20; i++) stars.push(SDot(s, V(-60 + rnd.next() * 340, 20 + rnd.next() * 180), 4 + rnd.next() * 4, W));
        const ray = SLine(s, 3, Al(W, 0.45)), phone = SBox(s, P0, V(24, 150), 9, W), ang = SText(s, '', 24, W, V(-282, 192), true);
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
    // 7 手勢
    {
        const p = NewPage('在模型上用手指玩', '兩指捏合：放大畫面\n兩指轉：光點轉成漩渦，放開慢慢轉回來\n一指滑過：撥開光點，後面留下波紋\n點一下：炸開一圈波紋', 8.0);
        const s = p.stage, g = SNode(s), rnd = Rng(5), dts = [], bs = [];
        for (let i = 0; i < 40; i++) {
            const a = rnd.next() * Math.PI * 2, r = Math.sqrt(rnd.next()), b = V(Math.cos(a) * 210 * r, Math.sin(a) * 120 * r + 10);
            bs.push(b); dts.push(SDot(g, b, 9, Al(ACC, 0.85)));
        }
        const cap = SText(s, '', 24, W, V(0, -192));
        const rips = []; for (let i = 0; i < 6; i++) rips.push(SRing(s, V(0, 0), 40, W));
        const f1 = SFinger(s), f2 = SFinger(s);
        p.tick = t => {
            let sc = 1, rot = 0, c = '', a1 = V(0, 0), a2 = V(0, 0), fa1 = 0, fa2 = 0, d1 = false, sw = V(9999, 0);
            for (const r of rips) r.on = false;
            if (t < 2.4) {
                const k = Ez(Ph(t, 0.4, 1.8)); sc = 1 + 0.5 * k * (1 - Ez(Ph(t, 2.0, 2.4)));
                a1 = vl(V(-40, -25), V(-150, -90), k); a2 = vm(a1, -1);
                fa1 = fa2 = Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.9, 2.1)); d1 = true; c = '兩指捏合：放大畫面';
            } else if (t < 4.8) {
                const k = Ez(Ph(t, 2.8, 4.2)); rot = 70 * k * (1 - Ez(Ph(t, 4.4, 4.8)));
                const an = (200 + 70 * k) * Math.PI / 180;
                a1 = V(Math.cos(an) * 110, Math.sin(an) * 110); a2 = vm(a1, -1);
                fa1 = fa2 = Ph(t, 2.5, 2.7) * (1 - Ph(t, 4.3, 4.5)); d1 = true; c = '兩指轉：光點轉成漩渦';
            } else if (t < 6.6) {
                const k = Ph(t, 5.0, 6.2); a1 = vl(V(-230, -30), V(230, 20), Ez(k)); sw = a1;
                fa1 = Ph(t, 4.8, 5.0) * (1 - Ph(t, 6.2, 6.4)); d1 = t > 5.0 && t < 6.2; c = '一指滑過：撥開光點';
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
    // 8 地圖
    {
        const p = NewPage('地圖', '按「地圖」打開小地圖：白點是你，\n兩條線夾著的是你看的方向。\n點兩下放大，兩指縮放、單指拖移；\n再點兩下縮回去。', 5.6);
        const s = p.stage, frame = SBox(s, V(0, 0), V(1, 1), 18, Al(W, 0.9)), view = SNode(s); view.clip = true;
        const rnd = Rng(21), rects = [], rp = [];
        for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
            rp.push([-120 + i * 60 + rnd.next() * 8, -82 + j * 55 + rnd.next() * 6, 36 + rnd.next() * 12, 30 + rnd.next() * 12]);
            rects.push(SBox(view, V(0, 0), V(1, 1), 4, Al(W, 0.8)));
        }
        const me = SDot(view, V(0, 0), 10, W), ra = SLine(view, 3, W), rb = SLine(view, 3, W);
        const r1 = SRing(s, V(0, 0), 40, W), r2 = SRing(s, V(0, 0), 40, W), f1 = SFinger(s), f2 = SFinger(s);
        p.tick = t => {
            const cS = V(0, -145), zS = V(190, 140), cB = V(0, 10), zB = V(520, 380);
            const big = Ez(Ph(t, 1.0, 1.45)) * (1 - Ez(Ph(t, 4.6, 5.0))), fc = vl(cS, cB, big), fz = vl(zS, zB, big);
            frame.pos = fc; frame.w = fz[0]; frame.h = fz[1];
            view.pos = fc; view.w = fz[0] - 12; view.h = fz[1] - 12;
            const zoom = 1 + Ez(Ph(t, 1.9, 2.8)) * (1 - Ez(Ph(t, 4.6, 5.0)));
            const mc = vl(V(0, 0), V(60, -30), Ez(Ph(t, 3.0, 3.9)) * (1 - Ez(Ph(t, 4.6, 5.0))));
            const k = fz[0] / 300 * zoom;
            for (let i = 0; i < rects.length; i++) { const v = rp[i]; rects[i].pos = vm(vs(V(v[0], v[1]), mc), k); rects[i].w = v[2] * k; rects[i].h = v[3] * k; }
            const mp = vm(vs(V(-30, -20), mc), k); me.pos = mp;
            SetSeg(ra, mp, va(mp, vm(V(Math.sin(-0.5), Math.cos(-0.5)), 22))); SetSeg(rb, mp, va(mp, vm(V(Math.sin(0.5), Math.cos(0.5)), 22)));
            let p1 = cS, p2 = V(0, 0), a1 = 0, a2 = 0, dn = false;
            if (t < 1.5) { p1 = Mv(t, 0.2, 0.55, V(170, -230), cS); a1 = Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.2, 1.4)); dn = (t > 0.6 && t < 0.7) || (t > 0.85 && t < 0.95); }
            else if (t < 3.0) { const e = Ez(Ph(t, 1.9, 2.8)); p1 = va(cB, vl(V(-30, -20), V(-130, -90), e)); p2 = vs(vm(cB, 2), p1); a1 = a2 = Ph(t, 1.6, 1.8) * (1 - Ph(t, 2.8, 3.0)); dn = true; }
            else if (t < 4.1) { p1 = va(cB, vl(V(60, -20), V(-60, 40), Ez(Ph(t, 3.0, 3.9)))); a1 = Ph(t, 3.0, 3.1) * (1 - Ph(t, 3.9, 4.05)); dn = true; }
            else { p1 = va(cB, V(40, -40)); a1 = Ph(t, 4.05, 4.15) * (1 - Ph(t, 4.6, 4.8)); dn = (t > 4.2 && t < 4.3) || (t > 4.45 && t < 4.55); }
            SetFg(f1, p1, a1, dn); SetFg(f2, p2, a2, true);
            SetRip(r1, t < 2 ? cS : va(cB, V(40, -40)), t < 2 ? Ph(t, 0.65, 1.2) : Ph(t, 4.25, 4.8));
            SetRip(r2, t < 2 ? cS : va(cB, V(40, -40)), t < 2 ? Ph(t, 0.9, 1.45) : Ph(t, 4.5, 5.05));
        };
    }
    // 9 小人
    {
        const p = NewPage('拖小人', '打開地圖之後，螢幕上方會出現小人。\n把小人拖到地圖或模型上放開，\n就會走進那裡的街景；\n已經在街景裡，就是走過去。', 4.6);
        const s = p.stage, mc = V(0, -140);
        SBox(s, mc, V(220, 150), 18, Al(W, 0.9));
        const rnd = Rng(4);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) SBox(s, va(mc, V(-75 + i * 50, -28 + j * 56)), V(34 + rnd.next() * 8, 36), 4, Al(W, 0.7));
        const pg = SNode(s), pimg = new Node(pg, 'peg'); pimg.w = 42; pimg.h = 62;
        const toastB = SBox(s, V(0, 40), V(230, 56), 28, W), toastT = SText(s, '走進街景…', 24, W, V(0, 40));
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        const home = V(0, 135), drop = va(mc, V(30, 10)), LIFT = 40;
        p.tick = t => {
            let fp, fa, dn = false;
            if (t < 0.9) { fp = Mv(t, 0.3, 0.8, V(170, 20), va(home, V(0, 25))); fa = Ph(t, 0.2, 0.4); }
            else if (t < 2.5) {
                const u = Ez(Ph(t, 1.0, 2.4)), a = va(home, V(0, 25 - LIFT)), b = vs(drop, V(0, LIFT)), c = V(190, 40);
                fp = va(va(vm(a, (1 - u) * (1 - u)), vm(c, 2 * (1 - u) * u)), vm(b, u * u)); fa = 1; dn = true;
                if (t < 1.0) fp = va(home, V(0, 25));
            } else { fp = vs(drop, V(0, LIFT)); fa = 1 - Ph(t, 2.6, 2.9); }
            SetFg(f, fp, fa, dn);
            const held = t > 0.9 && t < 2.5;
            pg.pos = held ? va(fp, V(0, LIFT)) : t >= 2.5 && t < 3.6 ? drop : home;
            pg.scale = held ? 1.15 : 1;
            pimg.col = Al(W, t < 2.5 ? 1 : t < 3.6 ? 1 - Ph(t, 2.5, 2.8) : Ph(t, 3.6, 4.0));
            SetRip(rip, drop, Ph(t, 2.5, 3.2));
            const tk = Ph(t, 2.6, 2.8) * (1 - Ph(t, 3.5, 3.8)); SetA(toastB, tk); SetA(toastT, tk);
        };
    }
    // 10 收起
    {
        const p = NewPage('收起成一條線', '在下方按鈕列上往下滑、\n或在上方的狀態上往上滑，\n就會收起來，只剩一條線。\n點那條線（或往回滑），就拉出來。', 5.2);
        const s = p.stage, dk = SNode(s);
        SBox(dk, V(0, 0), V(470, 90), 30, Al(W, 0.5));
        for (let i = 0; i < 5; i++) SRing(dk, V(-184 + i * 92, 0), 58, Al(W, 0.55));
        const tp = SNode(s);
        SBox(tp, V(0, 0), V(230, 50), 25, W); SDot(tp, V(-70, 0), 12, GREEN); SText(tp, '已對準', 24, W, V(14, 0));
        const bl = SLine(s, 6, W); SetSeg(bl, V(-60, -200), V(60, -200));
        const tl = SLine(s, 6, W); SetSeg(tl, V(-60, 200), V(60, 200));
        const rip = SRing(s, V(0, 0), 40, W), f = SFinger(s);
        p.tick = t => {
            const k1 = Ez(Ph(t, 0.9, 1.3)) * (1 - Ez(Ph(t, 3.3, 3.7))), k2 = Ez(Ph(t, 2.1, 2.5)) * (1 - Ez(Ph(t, 4.25, 4.65)));
            dk.pos = V(0, -160 - k1 * 110); dk.alpha = 1 - k1; SetA(bl, 0.85 * k1);
            tp.pos = V(0, 168 + k2 * 90); tp.alpha = 1 - k2; SetA(tl, 0.85 * k2);
            let fp, fa, dn = false;
            if (t < 1.5) { fp = t < 0.7 ? Mv(t, 0.2, 0.6, V(170, -60), V(40, -150)) : Mv(t, 0.7, 1.2, V(40, -150), V(40, -235)); fa = Ph(t, 0.1, 0.3) * (1 - Ph(t, 1.25, 1.45)); dn = t > 0.65 && t < 1.2; }
            else if (t < 2.8) { fp = t < 2.0 ? Mv(t, 1.5, 1.9, V(150, 60), V(0, 160)) : Mv(t, 2.0, 2.5, V(0, 160), V(0, 215)); fa = Ph(t, 1.5, 1.65) * (1 - Ph(t, 2.55, 2.75)); dn = t > 1.95 && t < 2.5; }
            else if (t < 3.7) { fp = Mv(t, 2.8, 3.15, V(150, -100), V(0, -200)); fa = Ph(t, 2.8, 2.95) * (1 - Ph(t, 3.45, 3.65)); dn = t > 3.2 && t < 3.32; }
            else { fp = Mv(t, 3.7, 4.1, V(150, 80), V(0, 200)); fa = Ph(t, 3.7, 3.85) * (1 - Ph(t, 4.4, 4.6)); dn = t > 4.15 && t < 4.27; }
            SetFg(f, fp, fa, dn);
            SetRip(rip, t < 4 ? V(0, -200) : V(0, 200), t < 4 ? Ph(t, 3.25, 3.8) : Ph(t, 4.2, 4.75));
        };
    }
    return pages;
}

// ---------------------------------------------------------------- 面板（DOM）＋ 換頁
const STW = 600, STH = 440, PAD = 48, TUT_R = 72;
const NUM_H = 30, TTL_H = 72, BODY_H = 230, G1 = 14, G2 = 22, G4 = 58;
const CSS = `
#dz-tbtn { width: calc(76 * var(--u)); height: calc(76 * var(--u)); border-radius: 50%; border: 0; padding: 0; color: rgb(245,245,247); font: inherit; font-size: calc(40 * var(--u)); font-weight: 700; line-height: 1; cursor: pointer; z-index: 39; }
#dz-tut { inset: 0; z-index: 60; background: rgba(0,0,0,.6); display: none; }
#dz-tut .pn { position: absolute; left: 50%; top: 50%; border-radius: calc(${TUT_R} * var(--u)); touch-action: none; }
#dz-tut .st { position: absolute; background: rgba(0,0,0,.32); border-radius: calc(24 * var(--u)); overflow: hidden; }
#dz-tut .st canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#dz-tut .tx { position: absolute; white-space: pre; }
#dz-tut .num { font-size: calc(22 * var(--u)); line-height: calc(${NUM_H} * var(--u)); color: rgba(148,148,150,.95); }
#dz-tut .ttl { font-size: calc(58 * var(--u)); line-height: calc(${TTL_H} * var(--u)); color: rgb(245,245,247); }
#dz-tut .bd { font-size: calc(36 * var(--u)); line-height: calc(57.5 * var(--u)); color: rgba(245,245,247,.78); }
#dz-tut .nb { position: absolute; width: calc(110 * var(--u)); height: calc(110 * var(--u)); margin: calc(-55 * var(--u)) 0 0 calc(-55 * var(--u)); border: 0; padding: 0; background: none; cursor: pointer; }
#dz-tut .nb svg { width: 100%; height: 100%; display: block; overflow: visible; }
#dz-tut .dots { position: absolute; width: 0; height: 0; }
#dz-tut .dots i { position: absolute; width: calc(11 * var(--u)); height: calc(11 * var(--u)); margin: calc(-5.5 * var(--u)) 0 0 calc(-5.5 * var(--u)); border-radius: 50%; background: rgb(245,245,247); }
`;

export function makeTutorial({ el, H, onOpen }) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const pages = buildPages();
    const btn = el('button', 'dz dz-float'); btn.id = 'dz-tbtn'; btn.type = 'button'; btn.textContent = '?';
    const ov = el('div', 'dz'); ov.id = 'dz-tut';
    const pn = el('div', 'dz-panel pn', ov);
    const box = el('div', 'st', pn), cv = el('canvas', '', box), ctx = cv.getContext('2d');
    const num = el('div', 'tx num', pn), ttl = el('div', 'tx ttl', pn), bd = el('div', 'tx bd', pn);
    const svgLine = (a, b) => `<line x1="${55 + a[0]}" y1="${55 - a[1]}" x2="${55 + b[0]}" y2="${55 - b[1]}" stroke="rgb(245,245,247)" stroke-width="5" stroke-linecap="round"/>`;
    const nb = (segs, fn) => { const b = el('button', 'nb', pn); b.type = 'button'; b.innerHTML = `<svg viewBox="0 0 110 110">${segs.map(s => svgLine(s[0], s[1])).join('')}</svg>`; b.addEventListener('click', e => { e.stopPropagation(); fn(); }); return b; };
    const prev = nb([[[8, 22], [-12, 0]], [[-12, 0], [8, -22]]], () => step(-1));
    const next = nb([[[-8, 22], [12, 0]], [[12, 0], [-8, -22]]], () => step(1));
    const cls = nb([[[-17, -17], [17, 17]], [[-17, 17], [17, -17]]], () => close());
    const dotRow = el('div', 'dots', pn), dots = pages.map((_, i) => { const d = el('i', '', dotRow); d.style.left = `calc(${(i - (pages.length - 1) * 0.5) * 26} * var(--u))`; return d; });

    let on = false, A = 0, T = 0, page = 0, sc = 1.5, w = 900;
    let off = 0, offV = 0, vel = 0, anim = 0, dir = 0, drag = false, dragEnd = -9, edgeBuzz = false, fid = null, sx = 0, sy = 0, lastX = 0, lastT = 0;
    const now = () => performance.now() / 1000;
    const U = () => Math.min(innerWidth, innerHeight) / 1080;
    const P = (e, x, y, wd, hh, center) => {           // 照 Unity 的 anchoredPosition（面板中心為 0、y 朝上、pivot 上緣）
        e.style.left = `calc(${PW / 2 + x - (center ? wd / 2 : 0)} * var(--u))`; e.style.top = `calc(${PH / 2 - y} * var(--u))`;
        e.style.width = `calc(${wd} * var(--u))`; e.style.height = `calc(${hh} * var(--u))`; e.style.textAlign = center ? 'center' : 'left';
    };
    const at = (e, x, y) => { e.style.left = `calc(${PW / 2 + x} * var(--u))`; e.style.top = `calc(${PH / 2 - y} * var(--u))`; };
    let PW = 1840, PH = 804, txt = [], fit = 1;
    function layout() {
        const pt = innerHeight > innerWidth;
        if (!pt) {
            PW = 1840; PH = 804;
            sc = (PH - 2 * PAD) / STH; const sw = STW * sc, left = -PW / 2 + PAD;
            box.style.left = `calc(${PAD} * var(--u))`; box.style.top = `calc(${PAD} * var(--u))`;
            const X = left + sw + 72, WD = PW / 2 - PAD - X, blk = NUM_H + G1 + TTL_H + G2 + BODY_H, top = 40 + blk / 2;
            txt = [[num, X, top, WD, NUM_H, false], [ttl, X, top - NUM_H - G1, WD, TTL_H, false], [bd, X, top - NUM_H - G1 - TTL_H - G2, WD, BODY_H, false]];
            const ny = -PH / 2 + PAD + 40;
            at(dotRow, X + WD / 2, ny); at(prev, X + 30, ny); at(next, X + WD - 30, ny); at(cls, PW / 2 - PAD - 30, PH / 2 - PAD - 30);
        } else {
            PW = 1000; sc = (PW - 2 * PAD) / STW; const sh = STH * sc;
            PH = PAD + sh + G4 + NUM_H + G1 + TTL_H + G2 + BODY_H + G4 + 60 + PAD;
            box.style.left = `calc(${PAD} * var(--u))`; box.style.top = `calc(${PAD} * var(--u))`;
            let y = PH / 2 - PAD - sh - G4;
            txt = [[num, 0, y, 880, NUM_H, true]]; y -= NUM_H + G1;
            txt.push([ttl, 0, y, 880, TTL_H, true]); y -= TTL_H + G2;
            txt.push([bd, 0, y, 880, BODY_H, true]); y -= BODY_H + G4;
            const ny = y - 30;
            at(dotRow, 0, ny); at(prev, -PW / 2 + PAD + 50, ny); at(next, PW / 2 - PAD - 50, ny); at(cls, PW / 2 - PAD - 50, PH / 2 - PAD - 50);
        }
        pn.style.width = `calc(${PW} * var(--u))`; pn.style.height = `calc(${PH} * var(--u))`; pn.style.margin = `calc(${-PH / 2} * var(--u)) 0 0 calc(${-PW / 2} * var(--u))`;
        box.style.width = `calc(${STW * sc} * var(--u))`; box.style.height = `calc(${STH * sc} * var(--u))`;
        w = STW * sc;
        // 網頁的視窗比例不一定像手機（例如電腦上的瀏覽器）：放不下就整塊等比縮小，比例不變
        fit = Math.min(1, (innerWidth / U() - 48) / PW, (innerHeight / U() - 48) / PH);
        const dpr = Math.min(devicePixelRatio || 1, 2), px = Math.round(STW * sc * U() * fit * dpr), py = Math.round(STH * sc * U() * fit * dpr);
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
        onOpen?.();
        off = offV = 0; anim = 0; drag = false; fid = null;
        on = true; ov.style.display = 'block'; layout(); show(0); H.tap();
    }
    function close() { if (!on) return; on = false; H.double(); }
    function go(d) {
        if (anim === 1) return;
        const n = page + d;
        if (n >= pages.length) { close(); anim = 3; return; }       // 最後一頁往下一頁：看完了，關掉
        if (n < 0) { anim = 3; return; }                            // 第一頁再往前：彈回去
        dir = d; anim = 1; H.tick();
    }
    function step(d) { if (drag || now() - dragEnd < 0.15) return; go(d); }   // 剛剛是拖曳放開，不算按鈕
    btn.addEventListener('click', open);
    ov.addEventListener('click', e => { if (e.target === ov) close(); });   // 點面板外面：關掉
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
        fid = e.pointerId; sx = e.clientX; sy = e.clientY; lastX = e.clientX; lastT = now(); vel = 0; drag = false; edgeBuzz = false;
    });
    addEventListener('pointermove', e => {
        if (e.pointerId !== fid || !on) return;
        const u = U(); let dx = (e.clientX - sx) / u; const dy = (e.clientY - sy) / u;
        if (!drag && anim !== 1 && Math.abs(dx) > 14 && Math.abs(dx) > 1.2 * Math.abs(dy)) { drag = true; anim = 0; sx = e.clientX - off * u; dx = off; }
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
        if (!cancel && (Math.abs(off) > w * 0.22 || fling)) go(d); else anim = 3;
    };
    addEventListener('pointerup', e => up(e, false)); addEventListener('pointercancel', e => up(e, true));

    function render() {
        const p = pages[page], f = clamp01(Math.abs(off) / w);
        const tt = T % p.len; p.tick(tt);
        const fade = Math.min(Ph(tt, 0, 0.3), 1 - Ph(tt, p.len - 0.35, p.len)) * (1 - 0.85 * f);
        const k = cv.width / STW;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.setTransform(k, 0, 0, -k, cv.width / 2, cv.height / 2);
        ctx.translate(off / sc, 0); ctx.scale(1 - 0.05 * f, 1 - 0.05 * f);
        draw(ctx, p.stage, fade);
        // 文字走 30%、淡得比較快（還沒滑出面板就看不到）；頁點跟著滑動的進度變亮
        const ta = 1 - clamp01(f * 2.4);
        for (const [e, x, y, wd, hh, c] of txt) { P(e, x + off * 0.3, y, wd, hh, c); e.style.opacity = ta; }
        const nbI = page + (off < 0 ? 1 : -1);
        dots.forEach((d, i) => {
            const o = i === page ? 1 - f : (i === nbI ? f : 0);
            d.style.opacity = lerp(0.28, 1, o); d.style.transform = `scale(${lerp(1, 1.35, o)})`;
        });
    }
    // 每幀（dock.js 的 update 叫）
    function tick(dt, skyHide) {
        const pt = innerHeight > innerWidth;
        btn.style.left = `calc(${pt ? 24 : 36} * var(--u) + env(safe-area-inset-left))`;
        btn.style.top = `calc(${skyHide ? (pt ? 160 : 36) : 36} * var(--u) + env(safe-area-inset-top))`;
        A = Math.abs((on ? 1 : 0) - A) <= dt * 6 ? (on ? 1 : 0) : A + Math.sign((on ? 1 : 0) - A) * dt * 6;
        ov.style.opacity = A; ov.style.pointerEvents = on ? 'auto' : 'none';
        pn.style.transform = `scale(${lerp(0.96, 1, A) * fit})`;
        if (!on && A <= 0) { if (ov.style.display !== 'none') ov.style.display = 'none'; return; }
        boil = Math.floor(performance.now() / 1000 * 7) % 3;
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
        open, close, tick,
        get on() { return on; },
        // 預覽用：指定頁、時間、拖到哪
        pv(i, t, o = 0) { on = true; A = 1; ov.style.display = 'block'; layout(); pn.style.transform = `scale(${fit})`; show(i); T = t; off = o; render(); },
    };
}
