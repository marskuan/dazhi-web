// 小人的骨架（App 的 DzDoodle.cs 同一套數字）：立體的火柴人，有前後左右 → 往哪裡走，就從哪個方向看他
//   單位＝小人的格子 84×124（中心 0、y 朝上，站著時腳在 -58.3）。角度都是度
//   yaw：他面對哪裡。0＝背對我們（往畫面裡走）、90＝往右、180＝面對我們。鏡頭比他高一點、往下看 CAM 度，近的比較大
//   手腳：sw＝往前擺（負＝往後）、ab＝往外張（0＝垂下、90＝水平、180＝舉高）；肘／膝：bd＝彎幾度（手往前彎、腳往後折）、ob＝前臂／小腿再往外張多少
export const MAN_FPS = 12;
const D = Math.PI / 180, SPINE = 42.1, SHO = 32.2, NECK = 16.1, ARM = 15.6, LEG = 24.2, FOOT = 8.5, HIP = -13.6, FAR = 330, CAM = 16;
const lerp = (a, b, t) => a + (b - a) * t, clamp01 = x => Math.min(Math.max(x, 0), 1), ez = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
// 一個姿勢 → 線（畫面上的點）。P＝{ yaw, x, y（離地）, ln 往前傾, rl 往右倒, nod 頭往前點, tl 頭往右歪, L 左手, R 右手, l 左腳, r 右腳 }，手腳＝[sw, ab, bd, ob]；cam＝往下看幾度
export function manLines(P, cam = CAM) {
    const ya = P.yaw * D, sy = Math.sin(ya), cy = Math.cos(ya), sp = Math.sin(cam * D), cp = Math.cos(cam * D);
    const see = (r, u, f) => {                                               // 他的（右、上、前）→ 畫面
        const x = r * cy + f * sy, z = r * sy - f * cy, d = z * cp + u * sp, k = FAR / (FAR - d);      // z＝朝我們
        return [(x + (P.x || 0)) * k, (u * cp - z * sp) * k + (P.y || 0), k];
    };
    const dir = (sw, ab, sd) => [Math.sin(ab * D) * sd, -Math.cos(ab * D) * Math.cos(sw * D), Math.cos(ab * D) * Math.sin(sw * D)];
    const add = (o, v, l) => [o[0] + v[0] * l, o[1] + v[1] * l, o[2] + v[2] * l], up = (ln, rl) => [Math.sin(rl * D), Math.cos(rl * D) * Math.cos(ln * D), Math.cos(rl * D) * Math.sin(ln * D)];
    const hip = [P.hx || 0, HIP + (P.hy || 0), 0], bk = up(P.ln || 0, P.rl || 0), sh = add(hip, bk, SHO), nk = add(hip, bk, SPINE), hd = add(nk, up((P.ln || 0) + (P.nod || 0), (P.rl || 0) + (P.tl || 0)), NECK);
    const limb = (o, q, sd, l, knee) => { const a = add(o, dir(q[0], q[1], sd), l), b = add(a, dir(q[0] + (knee ? -q[2] : q[2]), q[1] + (q[3] || 0), sd), knee || q[4] === undefined ? l : l * q[4]); return [a, b]; };      // 手的第五個數＝前臂露出多少（從背後看，擺到前面的會被身體擋住）
    const toe = (a, q, sd) => add(a, dir(q[0] - q[2] + (q[4] === undefined ? 90 : q[4]), (q[1] + (q[3] || 0)) * 0.6, sd), FOOT * (P.ft || 0));      // 腳掌：跟小腿差幾度（90＝平的、小＝腳尖往下垂）
    const L = limb(sh, P.L, -1, ARM), R = limb(sh, P.R, 1, ARM), l = limb(hip, P.l, -1, LEG, true), r = limb(hip, P.r, 1, LEG, true), S = v => see(v[0], v[1], v[2]);
    const n0 = S(nk), sw = (P.sw || 0) * D, cs = Math.cos(sw), sn = Math.sin(sw), T = v => { const q = S(v), x = q[0] - n0[0], y = q[1] - n0[1]; return [n0[0] + x * cs - y * sn, n0[1] + x * sn + y * cs, q[2]]; };      // sw＝整個人繞著後頸晃（正＝腳往右甩）
    const h = T(hd); return { head: h, k: h[2], tilt: (P.rl || 0) + (P.tl || 0) - (P.sw || 0), neck: n0, body: [n0, T(hip)], arms: [[sh, L[0], L[1]].map(T), [sh, R[0], R[1]].map(T)], legs: [[hip, l[0], l[1], toe(l[1], P.l, -1)].map(T), [hip, r[0], r[1], toe(r[1], P.r, 1)].map(T)], back: Math.cos(ya) };
}
const mixP = (a, b, t) => { const o = {}; for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => lerp(v, b[k][i], t)) : lerp(a[k], b[k], t); return o; };

// 站著：不動
export const STAND = { ft: 0, sw: 0, yaw: 180, x: 0, y: 0, hx: 0, hy: 0, ln: 0, rl: 0, nod: 0, tl: 0, L: [0, 56, 0, 0], R: [0, 56, 0, 0], l: [0, 21, 0, 0, 90], r: [0, 21, 0, 0, 90] };

// 跑步：一圈 8 張（每秒 12 張 → 0.67 秒兩步）：著地、往下沉、蹬、騰空 × 左右。另一邊的手腳差半圈。從側面看用 RUN，從背後／正面看用 BACK，中間的角度兩套混在一起
//   RUN 每張：身體高低、大腿、膝蓋彎幾度、上臂
const RUN = [[-1.5, 30, 14, -58], [-4, 14, 44, -36], [0, -16, 14, -4], [4, -34, 34, 32], [-1.5, -18, 92, 50], [-4, 18, 112, 32], [0, 56, 96, -6], [4, 60, 48, -46]];
//   BACK 每張：身體高低、腿（往前擺、往外張、膝蓋彎、小腿再往外張）、手（往前擺、往外張、手肘彎、前臂再往外張）
//   踩地的腳直直在身體正下方；另一隻腳的腳跟先往上踢到屁股旁邊，再把膝蓋提到前面；兩隻手肘都彎著，前面那隻手舉起來、後面那隻手肘往外
const BACK = [
    [0, 28, 0, 10, 0, -67, 49, 89, -44], [-5, 10, 0, 30, 0, -55, 49, 89, -44], [2, -14, 3, 6, 0, -8, 43, 97, -37], [7, -23, 15, 77, -7, 29, 41, 107, -29],
    [0, -4, 26, 146, -13, 45, 41, 115, -25], [-5, 20, 28, 159, -16, 35, 41, 113, -25], [2, 60, 29, 114, -36, 0, 43, 101, -31], [7, 61, 18, 79, -25, -45, 47, 93, -39],
];
export function runPose(no, yaw) {
    const i = ((no % 8) + 8) % 8, j = (i + 4) % 8, s = Math.cos((i - 1) / 8 * 2 * Math.PI), b = Math.cos(yaw * D) ** 2;      // b＝1 正背面／正面、0 正側面
    const arm = i => { const q = RUN[i], z = BACK[i]; return [lerp(q[3], z[5], b), lerp(28, z[6], b), lerp(88, z[7], b), lerp(-34, z[8], b), 1]; };
    const leg = i => { const q = RUN[i], z = BACK[i], k = lerp(q[2], z[3], b); return [lerp(q[1], z[1], b), lerp(6, z[2], b), k, lerp(-2, z[4], b), 80 - 0.6 * k]; };
    return { ft: 1, sw: 0, yaw, x: 0, y: 0, hx: (2 - 0.5 * b) * s, hy: lerp(RUN[i][0], BACK[i][0], b), ln: lerp(15, 10, b), rl: -(4 + 2 * b) * s, nod: -4, tl: 3 * s, L: arm(j), R: arm(i), l: leg(j), r: leg(i) };
}

// 動多少就跑多大步：amp 0…1（0＝只是站在那個方向、手放下；1＝整個跑開）。走得慢、原地等的時候步子小
const EASY = { ...STAND, ft: 1, ln: 4, L: [0, 20, 14, 0, 1], R: [0, 20, 14, 0, 1], l: [0, 7, 0, 0, 80], r: [0, 7, 0, 0, 80] };
export const goPose = (no, yaw, amp = 1) => { if (amp >= 1) return runPose(no, yaw); const b = Math.cos(yaw * D) ** 2; return mixP({ ...EASY, yaw }, runPose(no, yaw), amp + amp * (1 - amp) * b); };      // 從背後看，腳跟沒踢高就像在走路 → 小步的時候也抬高一點

// 被拎著：從後頸提起來（那一點不動），整個人掛著晃：肩膀被提高、上臂撐開、前臂甩來甩去，兩腳離地輪流亂蹬、腳尖往下垂
//   no＝第幾張、sw＝身體被甩到哪（度，正＝腳往右）、lag＝腿再多甩幾度、fr＝慌張的程度 0…1
export function heldPose(no, sw = 0, lag = 0, fr = 1) {
    const t = no / MAN_FPS * 2 * Math.PI, a = 0.45 + 0.55 * fr, S = (hz, ph) => Math.sin(t * hz + ph), k = S(1.9, 0);
    const arm = ph => [0, 104 + 16 * a * S(2.3, ph), 0, -22 + 96 * a * S(2.3, ph - 1.3)], leg = (u, d) => [44 + 46 * a * u, 16 + 8 * u + d, 74 + 40 * a * u, -8 - 30 * a * u, 30];
    return { ft: 1, yaw: 180 - 20 + 12 * S(0.55, 0), x: 0, y: 0, hx: 0, hy: 0, sw: sw + 12 * S(0.8, 0), ln: 2, rl: 5 * S(1.9, 0.6), nod: 20, tl: 20 + 12 * S(1.15, 2), L: arm(0), R: arm(2.5), l: leg(k, lag), r: leg(-k, -lag) };
}

// 跳下去：秒、離地（格子的單位）、整個人的大小、姿勢。蹲好 → 蹬直 → 空中縮起來 → 往下掉、手舉高 → 腳先到、整個壓扁 → 站好
const J = (hy, ln, nod, L, R, l, r) => ({ ft: 1, sw: 0, yaw: 112, x: 0, y: 0, hx: 0, rl: 0, tl: 0, hy, ln, nod, L, R, l, r });
export const JUMP = [
    [0.00, STAND],
    [0.10, J(-15, 36, -20, [-58, 14, 12, 0], [-70, 14, 12, 0], [60, 6, 104, 0, 90], [54, 6, 98, 0, 90])],
    [0.26, J(-25, 50, -30, [-104, 12, 6, 0], [-118, 12, 6, 0], [74, 6, 132, 0, 90], [70, 6, 126, 0, 90])],
    [0.34, J(4, 4, -12, [120, 20, 10, 0], [176, 20, 10, 0], [-10, 4, 4, 0, 30], [-2, 4, 10, 0, 40])],
    [0.46, J(4, -10, -14, [138, 22, 8, 0], [214, 22, 8, 0], [-30, 6, 24, 0, 24], [2, 6, 34, 0, 30])],
    [0.60, J(0, 18, 4, [104, 30, 26, 0], [206, 30, 30, 0], [92, 8, 112, 0, 50], [70, 8, 118, 0, 50])],
    [0.72, J(0, 8, 14, [140, 26, 22, 0], [232, 26, 20, 0], [66, 8, 78, 0, 60], [24, 8, 74, 0, 40])],
    [0.86, J(2, -4, 18, [150, 22, 8, 0], [222, 22, 10, 0], [30, 8, 34, 0, 60], [-2, 8, 22, 0, 50])],
    [0.94, J(0, 6, 8, [130, 22, 10, 0], [200, 22, 10, 0], [26, 6, 32, 0, 80], [12, 6, 26, 0, 80])],
    [1.02, J(-31, 58, -18, [70, 40, 8, 0], [40, 40, 10, 0], [84, 10, 146, 0, 90], [78, 10, 140, 0, 90])],
    [1.16, J(-20, 40, -8, [30, 40, 20, 0], [10, 40, 20, 0], [68, 9, 118, 0, 90], [62, 9, 112, 0, 90])],
    [1.34, STAND],
];
export const JUMP_LEN = 1.34, JUMP_HIT = 0.98;
export function jumpAt(t, from = STAND) {                                       // from＝放開的那一刻是什麼姿勢
    let i = 0; while (i < JUMP.length - 2 && JUMP[i + 1][0] <= t) i++;
    const a = JUMP[i], b = JUMP[i + 1], k = clamp01((t - a[0]) / (b[0] - a[0])), e = ez(k);
    // 離地：上去越來越慢、下來越來越快（拋物線）；大小跟著往下掉一起變小
    const T0 = 0.33, T1 = 0.95, TP = 0.60, H = 78, h = t <= T0 || t >= T1 ? 0 : t < TP ? H * (1 - ((TP - t) / (TP - T0)) ** 2) : H * (1 - ((t - TP) / (T1 - TP)) ** 2);
    const s = t < TP ? 1 + 0.1 * ez((t - T0) / (TP - T0)) : lerp(1.1, 0.42, clamp01((t - TP) / (T1 - TP)) ** 1.6);
    return { pose: mixP(i ? a[1] : from, b[1], e), h, s, dust: clamp01((t - JUMP_HIT) / 0.34) };
}

// 0.78 往前走、等載入（使用者 12-23）：人站著不動，粒子從他前面吹到後面，看起來像他站著往前移
//   粒子在他的立體空間裡飛，用同一個鏡頭看：前面的小、靠近遠處那一點，到他後面變大、散開；經過他身邊往兩旁讓開，過了才慢慢合起來
//   WIND 顆同時在飛（四成貼著地），將近一半後面帶三顆越來越小的點；全部是圓的、邊是硬的，沒有光暈
//   ph＝吹了多遠（1＝一顆從最前面飛到最後面）、yaw＝他往哪裡走（跟 pose.yaw 一樣）、a＝0…1（開始和停下來：每一顆一起變大、變小）、s＝人縮到多小（點不跟著縮那麼多）
//   out 一顆三個數字：x、y、半徑（單位跟小人一樣）；回傳寫了幾顆。App 的 DzMan.Wind 是同一套數字
export const WIND = 230, WIND_MAX = WIND * 4;
const W_SET = 7, W_GND = 0.42, W_F0 = 140, W_F1 = 120, W_GAP = 0.021, W_TAIL = [1, 0.76, 0.56, 0.38];
const rnd = (s, i) => { const x = Math.sin(s * 0.0131 + i * 12.9898) * 43758.5453; return x - Math.floor(x); };
let wTab = null;
export function windDots(ph, yaw, a, s, out) {
    if (!wTab) {      // 每一顆飛完一趟就換一組位置，七組輪流，看不出重複
        wTab = { v: [], o: [], r: [], u: [], p: [], z: [] };
        for (let i = 0; i < WIND; i++) { wTab.v.push(0.78 + 0.44 * rnd(11, i)); wTab.o.push(rnd(23, i)); }
        for (let j = 0; j < WIND * W_SET; j++) { const q = rnd(41, j) * 2 - 1; wTab.r.push(Math.sign(q) * Math.abs(q) ** 1.12 * 88); wTab.u.push(j % WIND < WIND * W_GND ? -58.5 + 2.5 * rnd(53, j) : lerp(-50, 72, rnd(53, j))); wTab.p.push(rnd(61, j) * 2 * Math.PI); wTab.z.push(lerp(0.8, 2.1, rnd(71, j) ** 2.2)); }
    }
    const T = wTab, sy = Math.sin(yaw * D), cy = Math.cos(yaw * D), sp = Math.sin(CAM * D), cp = Math.cos(CAM * D), big = a / Math.max(s, 0.1) ** 0.35; let n = 0;
    for (let i = 0; i < WIND; i++) {
        const x0 = ph * T.v[i] + T.o[i], c = Math.floor(x0), q = x0 - c, j = i + WIND * (((c % W_SET) + W_SET) % W_SET), g = i < WIND * W_GND, r0 = T.r[j], u0 = T.u[j], sz = T.z[j] * big * ez(q / 0.16) * ez((1 - q) / 0.22);
        if (sz < 0.02) continue;
        for (let k = 0, m = i % 100 < 45 ? 4 : 1; k < m; k++) {
            const x = q - k * W_GAP; if (x <= 0) break;
            const f = lerp(W_F0, -W_F1, x), w = g ? 21 : u0 > 24 ? 17 : 29, near = Math.exp(-f * f / (f > 0 ? 4500 : 14000));
            const r = (r0 < 0 ? -1 : 1) * lerp(Math.abs(r0), Math.sqrt(r0 * r0 + w * w), near) + 2.6 * Math.sin(x * 5.5 + T.p[j]), u = u0 + (g ? 0 : 2.4 * Math.cos(x * 4.6 + T.p[j] * 1.7));
            const X = r * cy + f * sy, Z = r * sy - f * cy, K = FAR / (FAR - Z * cp - u * sp), o = n++ * 3; out[o] = X * K; out[o + 1] = (u * cp - Z * sp) * K; out[o + 2] = sz * K * W_TAIL[k];
        }
    }
    return n;
}
