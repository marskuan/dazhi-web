// 小人的骨架和動作（App 的 DzMan.cs 是同一套數字，改一邊要改兩邊）：立體的火柴人，有前後左右 → 他面向哪裡，就從哪個方向看他
//   單位＝小人的格子 84×124（中心 0、y 朝上，站著時腳在 -58.8）。角度都是度
//   yaw：他面對哪裡。0＝背對我們、90＝往右、180＝面對我們。鏡頭比他高一點、往下看 CAM 度，近的比較大、線比較粗
//   手腳：sw＝往前擺（負＝往後）、ab＝往外張（0＝垂下、90＝水平、180＝舉高）；肘／膝：bd＝彎幾度（手往前彎、腳往後折）、ob＝前臂／小腿再往外張多少
export const MAN_FPS = 12;
const D = Math.PI / 180, TAU = Math.PI * 2, SPINE = 42.1, SHO = 32.2, NECK = 16.1, ARM = 15.6, LEG = 24.2, FOOT = 8.5, HIP = -13.6, FAR = 330, CAM = 16, SOLE = -58.8;
const lerp = (a, b, t) => a + (b - a) * t, clamp01 = x => Math.min(Math.max(x, 0), 1), ez = x => { x = clamp01(x); return x * x * (3 - 2 * x); }, wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
// 一個姿勢 → 線（畫面上的點，第三個數字＝線要多粗）
//   P＝{ yaw, x, y（離地）, ln 往前傾, rl 往右倒, nod 頭往前點, tl 頭往右歪, w 肩和髖有多寬, hp 髖往右高, sh 肩往右高, gnd 1＝比較低的那隻腳踩著地, L 左手, R 右手, l 左腳, r 右腳 }，手腳＝[sw, ab, bd, ob]；cam＝往下看幾度
export function manLines(P, cam = CAM) {
    const ya = P.yaw * D, sy = Math.sin(ya), cy = Math.cos(ya), sp = Math.sin(cam * D), cp = Math.cos(cam * D);
    const see = (r, u, f) => {                                               // 他的（右、上、前）→ 畫面
        const x = r * cy + f * sy, z = r * sy - f * cy, d = z * cp + u * sp, k = FAR / (FAR - d);      // z＝朝我們
        return [(x + (P.x || 0)) * k, (u * cp - z * sp) * k + (P.y || 0), 1 + 0.01 * Math.min(Math.max(z, -28), 28), k];
    };
    const dir = (sw, ab, sd) => [Math.sin(ab * D) * sd, -Math.cos(ab * D) * Math.cos(sw * D), Math.cos(ab * D) * Math.sin(sw * D)];
    const add = (o, v, l) => [o[0] + v[0] * l, o[1] + v[1] * l, o[2] + v[2] * l], up = (ln, rl) => [Math.sin(rl * D), Math.cos(rl * D) * Math.cos(ln * D), Math.cos(rl * D) * Math.sin(ln * D)];
    const side = (o, tl, sd) => add(o, [Math.cos(tl * D) * sd, Math.sin(tl * D) * sd, 0], P.w || 0);      // 肩膀、髖部的那一端
    const hip = [P.hx || 0, HIP + (P.hy || 0), 0], bk = up(P.ln || 0, P.rl || 0), sh = add(hip, bk, SHO), nk = add(hip, bk, SPINE), hd = add(nk, up((P.ln || 0) + (P.nod || 0), (P.rl || 0) + (P.tl || 0)), NECK);
    const limb = (o, q, sd, l, knee) => { const a = add(o, dir(q[0], q[1], sd), l), b = add(a, dir(q[0] + (knee ? -q[2] : q[2]), q[1] + (q[3] || 0), sd), l); return [a, b]; };
    const toe = (a, q, sd) => add(a, dir(q[0] - q[2] + (q[4] === undefined ? 90 : q[4]), (q[1] + (q[3] || 0)) * 0.6, sd), FOOT * (P.ft || 0));      // 腳掌：跟小腿差幾度（90＝平的、小＝腳尖往下垂）
    const sL = side(sh, P.sh || 0, -1), sR = side(sh, P.sh || 0, 1), hL = side(hip, P.hp || 0, -1), hR = side(hip, P.hp || 0, 1);
    const L = limb(sL, P.L, -1, ARM), R = limb(sR, P.R, 1, ARM), l = limb(hL, P.l, -1, LEG, true), r = limb(hR, P.r, 1, LEG, true), tl = toe(l[1], P.l, -1), tr = toe(r[1], P.r, 1);
    let g = 0; if (P.gnd) { const lo = [l[1][1], tl[1], r[1][1], tr[1]], m = Math.min(...lo); let a = 0, b = 0; for (const v of lo) { const w = Math.exp((m - v) / 1.2); a += w * v; b += w; } g = P.gnd * (SOLE - a / b); }      // 踩著地：身體的高低由站著的那隻腳決定
    const S = v => see(v[0], v[1] + g, v[2]), n0 = S(nk), sw = (P.sw || 0) * D, cs = Math.cos(sw), sn = Math.sin(sw), T = v => { const q = S(v), x = q[0] - n0[0], y = q[1] - n0[1]; return [n0[0] + x * cs - y * sn, n0[1] + x * sn + y * cs, q[2], q[3]]; };      // sw＝整個人繞著後頸晃（正＝腳往右甩）
    const h = T(hd), W = P.w ? 1 : 0; return { head: h, k: h[3], tilt: (P.rl || 0) + (P.tl || 0) - (P.sw || 0), neck: n0, body: [n0, T(hip)], arms: [[sh, sL, L[0], L[1]], [sh, sR, R[0], R[1]]].map(a => a.filter((_, i) => i !== 1 || W).map(T)), legs: [[hip, hL, l[0], l[1], tl], [hip, hR, r[0], r[1], tr]].map(a => a.filter((_, i) => i !== 1 || W).map(T)), back: Math.cos(ya) };
}
const mixP = (a, b, t) => { const o = {}; for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => lerp(v, b[k][i], t)) : lerp(a[k], b[k], t); return o; };

// 站著：不動
export const STAND = { ft: 0, sw: 0, yaw: 180, x: 0, y: 0, hx: 0, hy: 0, ln: 0, rl: 0, nod: 0, tl: 0, w: 0, hp: 0, sh: 0, gnd: 1, L: [0, 56, 0, 0], R: [0, 56, 0, 0], l: [0, 21, 0, 0, 90], r: [0, 21, 0, 0, 90] };

// 走路、跑步：真人動作捕捉的平均（CMU Graphics Lab Motion Capture Database，mocap.cs.cmu.edu：走 07_01、07_03、35_01，跑 09_01、16_35），每個角度化成一條週期曲線
//   一圈＝兩步；0＝左腳跟著地、0.5＝右腳跟著地，右邊的手腳跟左邊差半圈。每條＝[平均, cos1, sin1, cos2, sin2, …]
//   th 大腿往前擺、bd 膝蓋彎、ft 腳掌往上翹、ua 上臂往前擺、eb 手肘彎
const WALK = { th: [10.9, 24.7, 1.7, -3.4, -5.0, -0.2, 2.8, -0.5, -0.3], bd: [31.4, 8.0, -17.2, -17.5, -3.1, -1.4, 6.7, -1.9, -0.2], ft: [-11.4, 17.1, 25.3, 19.1, -9.4, -1.1, -5.1, 2.8, 1.8], ua: [-3.4, -14.1, -1.9, 0.1, -0.2], eb: [26.7, -7.2, -5.5, 1.8, -0.9] };
const RUN = { th: [8.0, 28.6, -13.3, -7.8, 1.5, -1.7, -0.6, 0.4, -0.2], bd: [49.3, -3.1, -34.4, -21.9, 11.2, -3.0, -2.2, -0.5, 0.1], ft: [-41.9, 44.6, 29.4, 3.7, -6.3, -1.3, -4.2, 2.7, 0.6], ua: [-28.3, -14.4, 7.6, -2.7, 0], eb: [100.8, -4.4, 9.3, 1.7, -4.5] };
const wave = (c, p) => { let v = c[0]; for (let i = 1, k = 1; i < c.length; i += 2, k++) v += c[i] * Math.cos(TAU * k * p) + c[i + 1] * Math.sin(TAU * k * p); return v; };
// 小跑步，從側面看：0.79 往左往右的那個樣子（使用者 12-24：「我喜歡之前往左往右的時候 人會小跑步」）。一圈 8 個姿勢，中間連成一條順的曲線；另一邊的手腳差半圈
//   每張：身體高低、大腿往前擺、膝蓋彎、上臂往前擺。順序＝右腳著地、往下沉、蹬、騰空、收腳、提膝…
const JOG = [[-1.5, 30, 14, -58], [-4, 14, 44, -36], [0, -16, 14, -4], [4, -34, 34, 32], [-1.5, -18, 92, 50], [-4, 18, 112, 32], [0, 56, 96, -6], [4, 60, 48, -46]];
const jog = (k, p) => { p = (p % 1 + 1) % 1 * 8; const i = Math.floor(p), t = p - i, a = JOG[(i + 7) % 8][k], b = JOG[i % 8][k], c = JOG[(i + 1) % 8][k], d = JOG[(i + 2) % 8][k]; return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); };
const EASY = { ft: 1, sw: 0, x: 0, y: 0, hx: 0, hy: 0, ln: 4, rl: 0, nod: 0, tl: 0, w: 0, hp: 0, sh: 0, gnd: 0, L: [0, 20, 14, 0], R: [0, 20, 14, 0], l: [0, 7, 0, 0, 80], r: [0, 7, 0, 0, 80] };      // 步子收到最小：手腳放下
function jogPose(ph, yaw, big) {                                                // big＝步子多大（0.6 小步 … 1 全開）
    const p = ph + 0.5, s = Math.cos(TAU * (p - 0.125)), arm = q => [jog(3, q), 28, 88, -34], leg = q => { const k = Math.max(0, jog(2, q)); return [jog(1, q), 6, k, -2, 80 - 0.6 * k]; };
    return mixP({ ...EASY, yaw }, { ...EASY, yaw, hx: 2 * s, hy: jog(0, p), ln: 15, rl: -4 * s, nod: -4, tl: 3 * s, L: arm(p + 0.5), R: arm(p), l: leg(p + 0.5), r: leg(p) }, big);
}
// ph＝走到第幾圈、run＝0 走路…1 小跑步、big＝步子多大
export function gaitPose(ph, yaw, run = 0, big = 1) {
    if (run <= 0) return stride(ph, yaw, 0, big);
    const b = Math.cos(yaw * D) ** 2, J = b > 0.999 ? stride(ph, yaw, 1, big) : mixP(jogPose(ph, yaw, big), stride(ph, yaw, 1, big), b);      // 側面＝小跑步、正面和背面＝動作捕捉的跑
    return run >= 1 ? J : mixP(stride(ph, yaw, 0, big), J, run);
}
//   人這麼小，照真人的幅度從正面看不出在走 → 照動畫的畫法放大（b：1＝正面或背面、0＝側面）：抬起來的腳膝蓋往外、小腿往內，往前擺的手橫到身體前面，身體靠到站著的那隻腳上，髖和肩一高一低
function stride(ph, yaw, run, big) {
    const b = Math.cos(yaw * D) ** 2, q = (k, p) => lerp(wave(WALK[k], p), wave(RUN[k], p), run), kt = lerp(1.1, 1.2, b) * big, kb = lerp(1.2, 1.55, b) * lerp(0.6, 1, big), m = 3 + 26 * run;
    const leg = p => { const th = q('th', p) * kt, bd = Math.max(0, (q('bd', p) - 12) * kb), u = clamp01(bd / 80) * b; return [th, 3 + 4 * b + 18 * u, bd, -34 * u, 90 + q('ft', p) - (th - bd)]; };
    const arm = p => { const s = (q('ua', p) + m) * lerp(1.5, 2, b) * big - m, f = ez((s + 12) / 34) * b; return [s, 15 + 14 * b - 4 * f, q('eb', p) * 1.2 + 8 + 10 * f, -8 - 34 * f]; };
    const t = Math.cos(TAU * (ph - 0.07)), hop = run * 4.5 * Math.max(0, Math.sin(2 * TAU * (ph - 0.3)));      // hop＝跑的時候兩腳都離地的那一下
    return { ft: 1, sw: 0, yaw, x: 0, y: hop, hx: (1.4 * Math.cos(TAU * ph) - 0.6 * Math.sin(TAU * ph)) * lerp(1, 2.6, b) * big, hy: 0, ln: lerp(4, 14, run), rl: 2.1 * b * t, nod: -2, tl: -2.8 * b * t, w: 2.8 * b, hp: 9 * b * t, sh: -6 * b * t, gnd: 1, L: arm(ph), R: arm(ph + 0.5), l: leg(ph), r: leg(ph + 0.5) };
}
// 他現在怎麼動：w＝動起來幾成（0＝站好、完全不動）、yaw＝面向哪、ph＝走到第幾圈
//   go＝{ yaw, rate 一秒幾圈, run, big }、null＝停。轉身是慢慢轉過去（不會一格就翻面）；停下來就轉回來面對我們、站好
export const newWalk = () => ({ w: 0, yaw: 180, vy: 0, ph: 0, rate: 1, run: 0, big: 0.85 });
export function stepWalk(m, dt, go) {
    if (!go && m.w <= 0) return false;
    if (go && m.w <= 0) { m.ph = 0.62; m.yaw = 180; m.vy = 0; m.rate = go.rate; m.run = go.run; m.big = go.big; }      // 從抬左腳開始
    const e = Math.min(dt, 0.1) / 4, k = 1 - Math.exp(-dt / 0.15); for (let i = 0; i < 4; i++) { { const a = wrap((go ? go.yaw : 180) - 180), c = wrap(m.yaw - 180); m.vy += ((Math.abs(a) < 95 && Math.abs(c) < 95 ? a - c : wrap(a - c)) * 130 - m.vy * 21) * e; m.yaw += m.vy * e; } }
    m.yaw = (m.yaw % 360 + 360) % 360; if (go) { m.rate += (go.rate - m.rate) * k; m.run = go.run > m.run ? Math.min(go.run, m.run + dt / 0.22) : Math.max(go.run, m.run - dt / 0.22); m.big += (go.big - m.big) * k; }
    m.w = go ? Math.min(1, m.w + dt / 0.24) : Math.max(0, m.w - dt / 0.36); m.ph = (m.ph + dt * m.rate) % 1; if (m.w <= 0) { m.yaw = 180; m.vy = 0; }
    return m.w > 0;
}
export const movePose = (w, ph, yaw, run, big) => w <= 0 ? STAND : mixP({ ...STAND, yaw: yaw + wrap(180 - yaw) }, gaitPose(ph, yaw, run > 0 && run < 1 ? ez(run) : run, big), ez(w));      // w＝0 站著 … 1 走開了
export const walkPose = m => movePose(m.w, m.ph, m.yaw, m.run, m.big);

// 被拎著：從後頸提起來（那一點不動），整個人掛著晃：肩膀被提高、上臂撐開、前臂甩來甩去，兩腳離地輪流亂蹬、腳尖往下垂
//   no＝第幾張（一秒 MAN_FPS 張，可以有小數）、sw＝身體被甩到哪（度，正＝腳往右）、lag＝腿再多甩幾度、fr＝慌張的程度 0…1
export function heldPose(no, sw = 0, lag = 0, fr = 1) {
    const t = no / MAN_FPS * TAU, a = 0.45 + 0.55 * fr, S = (hz, ph) => Math.sin(t * hz + ph), k = S(1.9, 0);
    const arm = ph => [0, 104 + 16 * a * S(2.3, ph), 0, -22 + 96 * a * S(2.3, ph - 1.3)], leg = (u, d) => [44 + 46 * a * u, 16 + 8 * u + d, 74 + 40 * a * u, -8 - 30 * a * u, 30];
    return { ...STAND, gnd: 0, ft: 1, yaw: 180 - 20 + 12 * S(0.55, 0), sw: sw + 12 * S(0.8, 0), ln: 2, rl: 5 * S(1.9, 0.6), nod: 20, tl: 20 + 12 * S(1.15, 2), L: arm(0), R: arm(2.5), l: leg(k, lag), r: leg(-k, -lag) };
}

// 跳下去：蹲 → 蹬直 → 跳到最高（JUMP_UP 秒）→ 往下掉、越掉越小，落地的那一刻剛好縮到不見（沒有落地站著的樣子）
//   掉多久跟著街景走：T＝估計要準備幾秒，還沒好就一直往下掉、離我們越來越遠（大小＝1/距離：比估的多等一倍還有三分之一大，看得到他還在掉）；好了（end）＝JUMP_END 秒內縮到不見。這樣縮完、落地、到了是同一刻
const J = (yaw, hy, ln, nod, L, R, l, r, gnd = 0) => ({ ...STAND, gnd, ft: 1, yaw, hy, ln, nod, L, R, l, r });
const LEAP = [
    [0.00, STAND],
    [0.17, J(128, -24, 48, -28, [-98, 14, 8, 0], [-112, 14, 8, 0], [74, 6, 130, 0, 90], [69, 6, 124, 0, 90], 1)],
    [0.25, J(128, 3, 4, -12, [120, 22, 10, 0], [172, 22, 10, 0], [-10, 5, 4, 0, 30], [-2, 5, 10, 0, 40], 1)],
    [0.36, J(134, 4, -8, -14, [140, 26, 10, 0], [206, 26, 10, 0], [-26, 7, 26, 0, 24], [6, 7, 38, 0, 30])],
    [0.52, J(144, 0, 12, 2, [128, 32, 24, 0], [210, 32, 26, 0], [78, 10, 104, 0, 46], [52, 10, 108, 0, 46])],
];
export const JUMP_UP = 0.52, JUMP_END = 0.5, JUMP_H = 78;
export const newJump = (from, sec) => ({ t: 0, p: 0, T: Math.min(Math.max(sec - JUMP_UP - 0.1, 0.6), 3), from, end: false, s0: 1, e: 0, up: false });
export function stepJump(j, dt) {                                               // → 落地了嗎
    const t0 = j.t; j.t += dt; if (j.t <= JUMP_UP) return false; dt = Math.min(dt, j.t - Math.max(t0, JUMP_UP));
    if (j.end) { if (!j.e) j.s0 = (1 - j.p * j.p) ** 1.5; j.e += dt / JUMP_END; j.p = Math.sqrt(1 - (j.s0 * (1 - clamp01(0.45 * j.e + 0.55 * j.e * j.e))) ** (2 / 3)); return j.e >= 1; }      // s0＝這時候還有多大：從這裡一路縮到 0
    const q = j.t - JUMP_UP; j.p = Math.sqrt(1 - (1 + q * q / (q + 0.25) / (0.92 * j.T)) ** (-2 / 3)); return false;
}
export function jumpPose(j) {                                                   // → { pose, h 離地, s 多大 }
    if (j.t <= JUMP_UP) {
        let i = 0; while (i < LEAP.length - 2 && LEAP[i + 1][0] <= j.t) i++; const a = LEAP[i], b = LEAP[i + 1], T0 = 0.24, u = clamp01((j.t - T0) / (JUMP_UP - T0)), x = i ? a[1] : j.from;
        return { pose: mixP(i ? x : { ...x, yaw: b[1].yaw + wrap(x.yaw - b[1].yaw) }, b[1], ez((j.t - a[0]) / (b[0] - a[0]))), h: JUMP_H * (1 - (1 - u) ** 2), s: 1 + 0.12 * ez(u) };
    }
    // 往下掉：手舉高亂揮、兩腳慢慢踢，人慢慢轉；大小跟高低照「離我們越來越遠」變
    const t = j.t - JUMP_UP, k = ez(t / 0.3), S = (hz, ph) => Math.sin(t * TAU * hz + ph), s = 1.12 * Math.max(0, 1 - j.p * j.p) ** 1.5;
    const arm = ph => [160 + 30 * S(1.5, ph), 34 + 10 * S(1.5, ph + 1.2), 22 + 14 * S(1.5, ph + 2), 0], leg = ph => [24 + 34 * S(1.3, ph), 10, 52 + 30 * S(1.3, ph + 1), 0, 46];
    return { pose: mixP(LEAP[LEAP.length - 1][1], J(150 + 22 * Math.sin(t * 1.7), 0, 4 + 5 * S(0.7, 0), 10, arm(0), arm(2.6), leg(1.2), leg(4.3)), k), h: JUMP_H * s / 1.12, s };
}
// 教學的插圖用：第 t 秒、land 秒落地
export const jumpAt = (t, land, from) => { const u = clamp01((t - JUMP_UP) / (land - JUMP_UP)); return jumpPose({ t, p: lerp(u, u * u, 0.3), from }); };
