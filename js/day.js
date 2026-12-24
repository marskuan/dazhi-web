// 0.80「原貌」的白天 3D（App 的 DzReal.cs、DzDay.shader 是同一套）：桌上的模型、沒有實景照片的街道都用這一份
//   真的：1,611 棟房子的輪廓和高度、地形、樹的位置和高度、馬路和標線的位置（內政部、OpenStreetMap、衛星樹高）；大直街那一塊的地面和屋頂是真的空拍圖
//   推測的：每棟房子貼哪一種牆（牆面是從這一帶的實景照片裁下來的）、一樓的店面、屋頂上的小屋
//   檔案 data/day/：c＝從正上方看的顏色、s／m＝陽光要多高才照得到・角落多暗・哪裡是馬路（街景用真的高度、桌上模型用印出來的高度）、wall＝16 種牆、leaf＝樹、city＝房子和地形、tree＝五萬多棵樹
import { fetchBytes } from './net.js';

const DIR = 'data/day/', F_ = { c: 'c1.webp', s: 's1.webp', m: 'm1.webp', wall: 'wall1.webp', leaf: 'leaf1.webp', city: 'city1.bin', tree: 'tree1.bin' };
const AZ = 146 * Math.PI / 180, EL = 43 * Math.PI / 180, SUN = [Math.sin(AZ) * Math.cos(EL), Math.sin(EL), Math.cos(AZ) * Math.cos(EL)];      // 太陽：東南偏南、43 度高（影子是照這個方向烘的）
// 16 種牆：一張有多寬（公尺）、多高、幾層樓、橫的有幾個開間（房子的牆長會剛好是整數個開間）、一個開間放幾間店面、平均的顏色
const WALL = [[9.2, 9.4, 3, 3, 1, .191, .159, .133], [8.95, 9.7, 3, 1, 2, .287, .279, .258], [9, 9.2, 3, 1, 2, .283, .262, .227], [8.2, 10.8, 4, 1, 2, .246, .235, .216], [6.7, 8.75, 3, 1, 2, .168, .109, .08], [8.3, 11, 3, 1, 2, .216, .165, .133], [3.05, 11.6, 4, 1, 1, .258, .242, .209], [5.7, 8.9, 3, 1, 1, .216, .223, .205],
    [12.4, 9.25, 3, 2, 2, .205, .171, .153], [9.75, 9.35, 3, 2, 1, .105, .125, .125], [6.15, 6.4, 2, 1, 2, .474, .468, .462], [6.35, 6.15, 2, 1, 2, .133, .178, .195], [4.1, 10.4, 4, 1, 1, .156, .171, .136], [8.75, 9.3, 3, 1, 2, .202, .13, .082]];
const g = (x, n = 4) => { const s = x.toFixed(n); return s.includes('.') ? s : s + '.0'; };

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
`;
const VS_POS = `
uniform mat4 uVP; uniform vec3 uOrg; uniform vec4 uSO; uniform float uModel;      // uOrg＝鏡頭在哪（街景）或 0（模型）；uSO＝縮小幾倍、再移多少；uModel＝0 街景的高度、1 印出來的高度
invariant gl_Position;
vec4 Clip(vec3 w) { return uVP * vec4((w - uOrg) * uSO.x + uSO.yzw, 1.0); }
// 街景的平地：列印模型的街區比馬路高 0.6 公釐，放大成真的大小是一面 1.5 公尺的灰牆，房子底下還有 6 公尺深的洞 → 整片壓平成跟腳下一樣高，馬路和人行道只差 12 公分（路緣）；3 公尺以上（山坡）不動。桌上的模型不壓（z＝0）
//   0.83 插房子的座（比房子大一圈、7.5～10 公尺深，中間沒有底）填到跟街區一樣高：不然房子腳邊是一圈灰坑
uniform vec3 uFlat;
float Flat(float h) { return uFlat.z < 0.5 || h > 3.0 || h < -9.0 ? h : h > 0.15 ? mix(uFlat.y, 3.0, (h - 0.15) / 2.85) : uFlat.x + (h > -1.6 ? 0.08 * h : h > -3.0 ? 0.02 * h - 0.096 : 0.0); }
float ShY(float h) { return uFlat.z < 0.5 ? h : h < -3.0 ? 0.0 : max(h, -1.5); }      // 影子照原來的高度算
float Pit(float h) { return uFlat.z > 0.5 && h < -3.0 && h > -9.0 ? -0.2 : 0.0; }      // 插房子的座（-7.5 公尺）→ 地磚；-10 是整塊底板的底面，留在原來的深度
`;
// 光、霧、天空、色調：每一種東西都一樣
const LIGHT = `
const vec3 SUN = vec3(${SUN.map(v => g(v)).join(', ')});
uniform sampler2D uDayC, uDayD; uniform vec3 uEye; uniform vec4 uDay; uniform vec4 uPiece;      // uDay：x＝蓋上去幾成、y＝霧、z＝亮度、w＝1 桌上模型
float N1(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(12.9898, 78.233)), dot(i + vec2(1.0, 0.0), vec2(12.9898, 78.233)), dot(i + vec2(0.0, 1.0), vec2(12.9898, 78.233)), dot(i + 1.0, vec2(12.9898, 78.233)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
vec2 Muv(vec2 p) { return vec2(p.x, p.y + 375.0) / 1250.0; }
vec3 Horizon(vec3 d) { float s = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(SUN.x, 0.0, SUN.z))), 0.0); return mix(vec3(0.50, 0.64, 0.80), vec3(0.66, 0.72, 0.78), s * s * 0.7); }
vec3 SkyC(vec3 d)
{
    float y = max(d.y, 0.0); vec3 c = mix(Horizon(d), vec3(0.085, 0.235, 0.62), 1.0 - exp(-y * 3.2)); float s = max(dot(d, SUN), 0.0);
    return c + vec3(1.0, 0.86, 0.66) * (pow(s, 6.0) * 0.10 + pow(s, 60.0) * 0.25);
}
// 照亮：n＝面朝哪、y＝多高、S＝陽光要多高以上才照得到、ao＝看得到多少天空
vec3 Lit(vec3 alb, vec3 n, float sh, float ao)
{
    float nl = max(dot(n, SUN), 0.0) * sh; vec3 sky = mix(vec3(0.34, 0.33, 0.31) * 0.75, vec3(0.44, 0.52, 0.66), n.y * 0.5 + 0.5);
    return alb * (vec3(1.86, 1.72, 1.50) * nl + sky * mix(0.30, 1.0, ao) + vec3(0.10, 0.09, 0.08) * (1.0 - abs(n.y)) * ao);
}
vec4 Fin(vec3 c, vec3 w)
{
    vec3 v = w - uEye; float d = length(v); c *= uDay.z; c = c * (1.0 + c * 0.16) / (1.0 + c * 0.60);
    if (uDay.y > 0.0) c = mix(c, Horizon(v / max(d, 1e-3)) * 0.98, 1.0 - exp(-max(d - 25.0, 0.0) * uDay.y));
    return vec4(c, uDay.x);
}
float Piece(vec2 p) { return uDay.w < 0.5 ? 1.0 : p.y > 250.0 ? (p.x < 625.0 ? uPiece.x : uPiece.y) : (p.x < 625.0 ? uPiece.z : uPiece.w); }      // 對著實體模型看：桌上沒有的那幾片不畫
float Sh(float S, float y) { return smoothstep(-0.9, 0.9, y - (S * 178.5 - 5.0) + 0.6); }
`;
// ---- 房子：牆、屋頂、女兒牆、屋頂上的小屋
const CITY_VS = HEAD + VS_POS + `
layout(location = 0) in vec2 aXZ; layout(location = 1) in vec2 aY; layout(location = 2) in float aU; layout(location = 3) in vec2 aH; layout(location = 4) in vec2 aT; layout(location = 5) in vec2 aN; layout(location = 6) in vec2 aG;
out vec3 vW; out vec3 vA; out float vY; flat out ivec4 vT; flat out vec2 vN;
uniform vec3 uEye;
void main()
{
    vW = vec3(aXZ.x * 0.02, mix(aY.x, aY.y, uModel) * 0.02, aXZ.y * 0.02 - 375.0); vA = vec3(aU / 2048.0, aH.x * 0.02, (aH.x + aH.y) * 0.02); vT = ivec4(aT + 0.5, aG + 0.5); vN = aN; float h = 0.0, hk = 0.0;
    if (aT.x < 13.5)
    {
        if (uFlat.z > 0.5) { float b = vW.y - vA.y, top = b + vA.z, f = Flat(b); if (vA.y < 0.0) vW.y = Flat(vW.y) - 1.0; vA.y = vW.y - f; vA.z = max(top - f, 0.5); h = ShY(b); hk = (top - h) / vA.z; }      // 一樓從壓平的地面開始長，屋頂的高度不變
        // 背對我們的牆看不到，只留女兒牆的內側（往裡縮 15 公分）：不然會跟隔壁棟貼在一起的牆搶同一個位置，變成一片網點
        vec2 n = normalize(aN); float par = vA.z > 6.0 ? 0.9 : 0.25, dn = vA.z - vA.y;
        if (dot(n, uEye.xz - vW.xz) < 0.0) { if (dn > par) { vW.y += dn - par; vA.y += dn - par; } vW.xz -= n * 0.15; }
    }
    vY = hk > 0.0 ? h + vA.y * hk : vW.y; gl_Position = Clip(vW);
}`;
const GATE = `
// 0.83 往前走的直線穿過房子：擋在前面的牆散成圓點、開一個洞讓人走過去；不然鏡頭貼著牆，整個畫面會黑一下。uGo＝從哪裡出發、走多遠；uGoD＝往哪走、洞的半徑（公尺，0＝不用開）
uniform vec4 uGo, uGoD;
bool Gate()
{
    if (uGoD.w <= 0.0) return false; vec3 D = uGoD.xyz, q = vW - uGo.xyz; float s = dot(q, D); q += D * (max(s - uGo.w, 0.0) * 2.0 - clamp(s, 0.0, uGo.w));
    float R = uGoD.w * mix(0.3, 1.0, smoothstep(15.0, 44.0, abs(dot(vN, D.xz))));      // 跟走的方向平行的牆：貼著路線（不到 1 公尺）的那一段才開（vN 是 −127～127）；目的地再過去的牆不用開（過去的距離算三倍）
    float r = max(R * (1.0 - smoothstep(6.0, 16.0, distance(vW, uEye))), 1e-3), k = (length(q) - r * 0.6) / (r * 0.55); vec2 p = vec2(dot(vW.xz, vec2(D.z, -D.x)), vW.y) * 7.0;
    return k * 0.9 < length(fract(p) - 0.5) * (0.75 + 0.5 * fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453));
}
`;
const CITY_FS = HEAD + LIGHT + `
in vec3 vW; in vec3 vA; in float vY; flat in ivec4 vT; flat in vec2 vN; out vec4 oC; uniform sampler2DArray uWall;
` + GATE + `
const vec4 WA[14] = vec4[14](${WALL.map(w => `vec4(${[w[0], w[1], w[2], w[3]].map(v => g(v, 2)).join(',')})`).join(', ')});
const vec4 WB[14] = vec4[14](${WALL.map(w => `vec4(${[w[5], w[6], w[7], w[4]].map(v => g(v, 3)).join(',')})`).join(', ')});
void main()
{
    float pk = Piece(vW.xz); if (pk < 0.02 || Gate()) discard;
    int t = vT.x; vec2 dx = dFdx(vA.xy), dy = dFdy(vA.xy), gx = dFdx(vW.xz) / 1250.0, gy = dFdy(vW.xz) / 1250.0; vec3 n = vec3(0.0, 1.0, 0.0), alb; float ao, S; vec2 at = vW.xz;
    if (t == 255) alb = textureGrad(uDayC, Muv(vW.xz), gx, gy).rgb;                      // 屋頂
    else
    {
        if (dot(vN, vN) > 0.1) n = normalize(vec3(vN.x, 0.0, vN.y)); bool back = dot(n, uEye - vW) < 0.0; if (back) n = -n; at += n.xz * 1.1;
        if (t == 254) { int c = vT.y; alb = c == 0 ? vec3(0.55, 0.53, 0.48) : c == 1 ? vec3(0.39, 0.38, 0.35) : c == 2 ? vec3(0.17, 0.26, 0.18) : c == 3 ? vec3(0.30, 0.12, 0.09) : c == 4 ? vec3(0.16, 0.23, 0.31) : vec3(0.61, 0.60, 0.57); }
        else
        {
            float tone = float(vT.y) / 255.0, up = vA.y, H = vA.z, gf = vT.w == 0 ? 0.0 : H >= 9.0 ? 4.0 : H > 5.0 ? 3.4 : H, par = H > 6.0 ? 0.9 : 0.25; vec4 a = WA[t], b = WB[t]; vec2 k; float lay = float(t), v, of = 0.0; vec3 own = WB[vT.z].rgb, tint = mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.06), fract(tone * 7.3)) * (0.82 + 0.40 * tone);
            if (back || up > H - par) alb = own * tint * (back ? 0.9 : 1.08);                                                  // 女兒牆
            else if (up < -0.03 && vT.w > 0)
            {   // 0.83 山腳邊，房子的底比地面高：底下露出來的是水泥牆（以前把一樓那張照片最下面一列往下拉，變成一條一條的直紋）
                vec2 q = vec2(vA.x * a.x, up), e = abs(fract(q / vec2(2.4, 1.2)) - 0.5);
                alb = vec3(0.40, 0.385, 0.35) * (0.84 + 0.20 * N1(q * 0.9) + 0.12 * N1(q * 7.0)) * (1.0 - 0.28 * smoothstep(0.485, 0.497, max(e.x, e.y)) * (1.0 - smoothstep(10.0, 40.0, distance(vW, uEye)))) * mix(0.75, 1.0, clamp(-up * 1.5, 0.0, 1.0));
            }
            else
            {
                if (up < gf && vT.w > 0)
                {   // 一樓：臨街的是店面（八間輪著用，一張兩間）、巷子裡是鐵門和牆
                    bool shop = vT.w == 2; k = vec2(shop ? a.w * b.w * 0.5 : a.x / 9.0, 1.0 / gf); of = floor(tone * 4.0) * 0.5; float m = fract(sin(floor(vA.x * k.x + of) * 12.9898 + tone * 78.233) * 43758.5453);
                    lay = shop ? m < 0.25 ? 14.0 : m < 0.5 ? 16.0 : m < 0.75 ? 17.0 : 18.0 : tone < 0.5 ? 15.0 : 19.0; v = clamp(max(up, 0.02) * k.y, 0.004, 0.996);
                }
                else { float Hu = max(H - gf - par, 1.0), fl = max(1.0, floor(Hu / (a.y / a.z) + 0.5)); k = vec2(1.0, fl / a.z / Hu); v = (up - gf) * k.y; }
                alb = textureGrad(uWall, vec3(vA.x * k.x + of, v, lay), vec2(dx.x * k.x, dx.y * k.y), vec2(dy.x * k.x, dy.y * k.y)).rgb;
                if (t == 5 && vT.z != 5) alb *= own / b.rgb;                                                                   // 側牆：跟這棟正面一樣的顏色
                alb *= mix(vec3(1.0), tint, up < gf ? 0.4 : 1.0);
                float nr = 1.0 - smoothstep(4.0, 22.0, distance(vW, uEye)); if (nr > 0.0 && uDay.w < 0.5) { vec2 q = vec2(vA.x * a.x, up); alb *= 1.0 + nr * ((N1(q * 46.0) - 0.5) * 0.22 + (N1(q * 11.0) - 0.5) * 0.12); }      // 很近的牆：加一點顆粒，照片放大才不會糊成一片
            }
        }
    }
    vec3 D = textureLod(uDayD, Muv(at), 0.0).rgb; S = D.r; ao = D.g;
    if (n.y < 0.5) { float h = vA.y; ao = t == 254 ? 0.9 : mix(ao * 0.8, 1.0, smoothstep(0.0, 26.0, h)) * (h < 4.0 ? 0.80 + 0.05 * max(h, 0.0) : 1.0); }
    vec3 c = Lit(alb, n, Sh(S, vY), ao);
    if (t == 11 && vA.y > 4.0) { vec3 v = normalize(vW - uEye), r = reflect(v, n); float f = 0.10 + 0.55 * pow(1.0 - max(dot(-v, n), 0.0), 4.0); c = mix(c, r.y > 0.0 ? SkyC(r) : vec3(0.12, 0.13, 0.13), f); }      // 玻璃大樓：映出天空
    oC = Fin(c, vW); oC.a *= pk;
}`;
// ---- 地面：整區的地形（5 公尺一格）；街景腳下那一塊用街景自己的地面（跟站的高度一模一樣）
const TER_VS = HEAD + VS_POS + `
layout(location = 0) in vec2 aY; layout(location = 1) in vec4 aN; uniform vec4 uHole;      // uHole＝街景視窗蓋到的範圍：整區的地形在那裡往下藏
out vec3 vW; out vec3 vN; out float vY;
void main()
{
    vW = vec3(float(gl_VertexID % 251) * 5.0, mix(aY.x, aY.y, uModel) * 0.02, float(gl_VertexID / 251) * 5.0 - 375.0); vec2 n = uModel > 0.5 ? aN.zw : aN.xy; vN = vec3(n.x, sqrt(max(1.0 - dot(n, n), 0.01)), n.y);
    float h = vW.y, low = 40.0; vY = ShY(h); if (uFlat.z > 0.5) { if (h < 0.15) { vN = vec3(0.0, h < -3.0 ? -0.2 : 1.0, 0.0); low = 0.25; } vW.y = Flat(h); }      // vN.y＝-0.2：插房子的座，鋪地磚
    if (vW.x > uHole.x && vW.x < uHole.z && vW.z > uHole.y && vW.z < uHole.w) { vW.y -= low; if (low < 1.0) vN = vec3(0.0, -0.2, 0.0); }      // 平地只低 25 公分：房子裡面沒有底的地方，看到的就是它
    gl_Position = Clip(vW);
}`;
const GND_VS = HEAD + VS_POS + `
layout(location = 0) in vec3 aP; uniform vec4 uWin; out vec3 vW; out vec3 vN; out float vY;      // uWin：xz＝這個視窗的原點、w＝前面幾個頂點是房子（不畫）
void main() { vW = aP + vec3(uWin.x, 0.0, uWin.z); vY = ShY(vW.y); vN = vec3(0.0, Pit(vW.y), 0.0); vW.y = Flat(vW.y); gl_Position = gl_VertexID < int(uWin.w) ? vec4(2.0, 2.0, 2.0, 1.0) : Clip(vW); }`;
const GND_FS = HEAD + LIGHT + `
in vec3 vW; in vec3 vN; in float vY; out vec4 oC;
void main()
{
    float pk = Piece(vW.xz); if (pk < 0.02) discard;
    vec3 n = vN; if (dot(n, n) < 0.1) { n = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(n, uEye - vW) < 0.0) n = -n; } else n = normalize(n);
    vec3 alb = texture(uDayC, Muv(vW.xz)).rgb, D = textureLod(uDayD, Muv(vW.xz), 0.0).rgb; if (vN.y < -0.1) { alb = vec3(0.37, 0.355, 0.325); D.b = 0.0; }      // 房子腳邊、底下：空拍圖在這裡是屋頂 → 地磚
    vec3 pho = alb; float d = distance(vW, uEye), nd = uDay.w > 0.5 ? 0.0 : 1.0 - smoothstep(14.0, 60.0, d), grn = smoothstep(0.0, 0.06, alb.g - max(alb.r, alb.b));
    if (nd > 0.0)
    {   // 腳邊：標線和路緣變銳利、柏油有顆粒、人行道有磚縫
        float r = smoothstep(0.12, 0.35, D.b), L = dot(alb, vec3(0.3, 0.6, 0.1)), inn = smoothstep(0.80, 0.97, D.b), fw = clamp(fwidth(L) * 1.2, 0.05, 0.4), e = (L - 0.15) / mix(0.32, 0.42, inn), q = smoothstep(0.42 - fw, 0.42 + fw, e);
        vec3 asp = vec3(0.128, 0.128, 0.137) * (0.90 + 0.22 * N1(vW.xz * 0.7)), pnt = alb.r - alb.b > 0.10 ? vec3(0.62, 0.40, 0.07) : vec3(0.66, 0.66, 0.63), oth = mix(vec3(0.40, 0.385, 0.35), pnt * (0.78 + 0.34 * N1(vW.xz * 6.0)), inn);
        alb = mix(alb, mix(asp, oth, q), r * nd * (1.0 - grn));
        float g1 = N1(vW.xz * 38.0), g2 = N1(vW.xz * 9.0), nn = 1.0 - smoothstep(3.0, 16.0, d); alb *= 1.0 + nd * (g2 - 0.5) * 0.16 + nn * (g1 - 0.5) * 0.36;
        vec2 b = abs(fract(vW.xz / 0.6) - 0.5); float sw = (1.0 - r * (1.0 - q)) * (1.0 - inn) * (1.0 - grn) * smoothstep(0.22, 0.32, L) * (1.0 - smoothstep(6.0, 22.0, d)); alb *= 1.0 - 0.22 * sw * smoothstep(0.46, 0.49, max(b.x, b.y));
        alb = mix(alb, alb * (0.55 + 0.9 * N1(vW.xz * vec2(22.0, 17.0))), grn * nn);
    }
    if (n.y < 0.55)
    {
        vec3 wl = vec3(0.27, 0.26, 0.235) * (0.8 + 0.4 * N1(vec2(vW.x + vW.z, vW.y) * 1.7));
        if (uDay.w < 0.5)
        {   // 0.83 直的面：一塊一塊的石頭砌的擋土牆；空拍圖在這裡是綠的（山坡）→ 長滿草和藤
            vec2 q = vec2(abs(n.x) > abs(n.z) ? vW.z : vW.x, vW.y), b = q / vec2(0.62, 0.40); b.x += 0.5 * floor(b.y) + 0.23 * fract(sin(floor(b.y) * 12.9898 + 3.0) * 43758.5453); vec2 c = min(fract(b), 1.0 - fract(b)) * vec2(0.62, 0.40);
            wl = vec3(0.32, 0.305, 0.27) * (0.78 + 0.36 * fract(sin(dot(floor(b), vec2(12.9898, 78.233))) * 43758.5453)) * (0.86 + 0.28 * N1(q * 11.0)) * mix(mix(0.55, 1.0, smoothstep(0.004, 0.030, min(c.x, c.y))), 0.94, smoothstep(10.0, 40.0, d));
            wl = mix(wl, pho * (0.50 + 0.80 * N1(q * vec2(7.0, 5.0))) * (0.62 + 0.72 * N1(q * 24.0)), clamp(grn * 1.7 - 0.2 + 0.7 * (N1(q * 1.3) - 0.5), 0.0, 1.0));
        }
        alb = mix(wl, alb, smoothstep(0.35, 0.55, n.y));
    }
    oC = Fin(Lit(alb, n, Sh(D.r, vY), D.g), vW); oC.a *= pk;
}`;
// ---- 模型的側面：四片各一圈（0.8 公分的底板），淺灰、像模型底座
const SIDE_VS = HEAD + VS_POS + `
layout(location = 0) in vec4 aP; layout(location = 1) in vec3 aN; out vec3 vW; flat out vec3 vN; flat out float vK; void main() { vW = aP.xyz; vN = aN; vK = aP.w; gl_Position = Clip(vW); }`;
const SIDE_FS = HEAD + LIGHT + `
in vec3 vW; flat in vec3 vN; flat in float vK; out vec4 oC;
void main() { float pk = vK < 0.5 ? uPiece.x : vK < 1.5 ? uPiece.y : vK < 2.5 ? uPiece.z : uPiece.w; if (pk < 0.02) discard; oC = Fin(Lit(vec3(0.36, 0.355, 0.345), vN, 1.0, 0.75), vW); oC.a *= pk; }`;
// ---- 樹：一棵一片，永遠轉向鏡頭；從上面看換成只有樹冠的圖
const TREE_VS = HEAD + VS_POS + `
layout(location = 0) in vec2 aXZ; layout(location = 1) in vec2 aY; layout(location = 2) in vec4 aS; uniform vec3 uEye; uniform sampler2D uDayD; uniform vec4 uHill, uHill2;      // 站在山上：旁邊的樹壓低，看得到遠方。x＝在山上、yz＝市區在哪個方向（0＝不知道）；uHill2＝走路時的目的地，w＝換過去幾成
// k＝這棵樹最多長多高才不會擋到遠方。比腳下低很多的、很近的一律壓低；面向市區的那一邊（左右 28 度內，到 45 度慢慢放開）不管高低都壓低；其他邊（往坡上看）照原來的高度
float Low(vec4 H, float h, float D, float k, vec2 to)
{
    if (H.x < 0.5) return D < 2.2 ? 0.0 : h;
    float t = max(max(step(2.0, k), step(D, 7.0)), smoothstep(0.70, 0.88, dot(to, H.yz))), v = mix(h, min(h, max(mix(k, h, smoothstep(26.0, 60.0, D)), 0.0)), t); return v < 0.6 ? 0.0 : v;
}
out vec3 vW; out vec2 vUV; out float vNear; flat out vec4 vC; flat out vec3 vR; flat out vec3 vUp; flat out vec4 vK; flat out vec2 vS;
void main()
{
    vec3 b = vec3(aXZ.x * 0.02, mix(aY.x, aY.y, uModel) * 0.01, aXZ.y * 0.02 - 375.0); float h = aS.x * 0.1, r = aS.y * 0.025, rnd = aS.z / 255.0; vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); float dY = ShY(b.y) - Flat(b.y); if (uFlat.z > 0.5) b.y = Flat(b.y); else dY = 0.0;
    if (uModel < 0.5)
    {
        float D = distance(b.xz, uEye.xz), h0 = h, k = uEye.y - 1.4 - D * 0.14 - b.y; vec2 to = (b.xz - uEye.xz) / max(D, 0.01);
        h = Low(uHill, h0, D, k, to); if (uHill2.w > 0.0) h = mix(h, Low(uHill2, h0, D, k, to), uHill2.w);
        r = min(r * (clamp(h / h0, 0.0, 1.0) * 0.8 + 0.2), h * 0.62);
    }
    vec3 c = b + vec3(0.0, h * 0.62, 0.0), d = normalize(c - uEye); vec3 R = normalize(vec3(d.z, 0.0, -d.x) + vec3(1e-5, 0.0, 0.0)), U = cross(d, R); bool top = -d.y > 0.60; float flip = fract(rnd * 37.0) > 0.5 ? 1.0 : -1.0; int cell = int(rnd * 255.0);
    if (top) { vW = c + (R * (q.x - 0.5) + U * (q.y - 0.5)) * r * 2.25; vUV = vec2((float(cell % 6) + 0.5 + (q.x - 0.5) * flip * 0.99) / 6.0, 0.25 * (0.005 + q.y * 0.99)); vUp = U; vC = vec4(float(cell % 6) / 6.0, 0.0, 1.0 / 6.0, 0.25); }
    else { vec3 V = normalize(mix(vec3(0.0, 1.0, 0.0), U, 0.35)); float hh = h * 1.04; bool tall = h > r * 2.7; vW = b + R * (q.x - 0.5) * max(r * 2.3, tall ? 0.0 : h * 0.8) + V * (q.y * hh - 0.05); vUV = vec2((float(cell & 3) + 0.5 + (q.x - 0.5) * flip * 0.99) * 0.25, (tall ? 0.25 : 0.625) + 0.375 * (0.004 + q.y * 0.992)); vUp = V; vC = vec4(float(cell & 3) * 0.25, tall ? 0.25 : 0.625, 0.25, 0.375); }
    vNear = uModel > 0.5 ? 0.0 : 1.0 - smoothstep(9.0, 34.0, distance(c, uEye)); vR = R * flip; vec3 D = textureLod(uDayD, vec2(b.x, b.z + 375.0) / 1250.0, 0.0).rgb; vK = vec4(rnd, top ? 1.0 : 0.0, b.y, h); vS = vec2(D.r - dY / 178.5, D.g); gl_Position = Clip(vW);
    if (uModel < 0.5) { vec4 q = Clip(c); if (q.w > 0.5) gl_Position.z = q.z / q.w * gl_Position.w; }      // 整棵樹用同一個遠近：兩棵樹的平面不會互相切出一條直線
}`;
// 很近的樹：葉子再疊一層小四倍的葉子（同一張圖的樹冠中間，左右上下對著鋪），放大時才不會像高麗菜
const LEAF = `
vec4 Leaf(vec2 uv)
{
    vec4 q = texture(uLeaf, uv); vec2 gx = dFdx(uv) * 4.0, gy = dFdy(uv) * 4.0;
    if (vNear > 0.0)
    {
        vec2 l = (uv - vC.xy) / vC.zw, t = fract(l * 4.5 + 0.20 * sin(l.yx * vec2(8.0, 9.0) + vec2(1.3, 0.7))) * 2.0 - 1.0, m = abs(t), fl = sign(t) * smoothstep(0.0, 0.35, m) * (1.0 - smoothstep(0.65, 1.0, m));      // 接縫彎彎的、光影在接縫慢慢過去 → 看不出一條直線
         vec4 d = textureGrad(uLeaf, vC.xy + vC.zw * (vec2(0.28, 0.44) + vec2(0.44, 0.40) * m), gx, gy); float k = vNear * (vC.w < 0.3 ? 1.0 : smoothstep(0.27, 0.36, l.y));
        q.rg = clamp((q.rg - 0.5) * mix(1.0, 0.72, k) + (d.rg - 0.5) * fl * 0.75 * k + 0.5, 0.0, 1.0); q.b *= mix(1.0, 0.40 + 0.90 * d.b, k); q.a -= k * (1.0 - d.a) * 0.72 + min(1.0, vNear * 2.0) * (1.0 - smoothstep(0.0, 0.16, min(l.x, 1.0 - l.x))) * (0.72 + 1.1 * d.b);      // 樹冠碰到圖的邊邊：葉子疏一點，不要切成一條直線
       
    }
    return q;
}`;
const TREE_CUT = `float a = Leaf(vUV).a; if (a < 0.40) discard;`;
const TREE_FS = HEAD + LIGHT + `
in vec3 vW; in vec2 vUV; in float vNear; flat in vec4 vC; flat in vec3 vR; flat in vec3 vUp; flat in vec4 vK; flat in vec2 vS; out vec4 oC; uniform sampler2D uLeaf;
` + LEAF + `
void main()
{
    float pk = Piece(vW.xz); vec4 q = Leaf(vUV); if (q.a < 0.40 || pk < 0.02) discard;
    vec2 e = q.rg * 2.0 - 1.0; vec3 v = normalize(vW - uEye), n = normalize(vR * e.x + vUp * e.y - v * sqrt(max(1.0 - dot(e, e), 0.02))); float s = q.b * 1.2, hy = clamp((vW.y - vK.z) / max(vK.w, 1.0), 0.0, 1.0), r = vK.x, r2 = fract(r * 91.7);
    vec3 leaf = mix(vec3(0.060, 0.098, 0.026), vec3(0.098, 0.124, 0.034), r) * (0.78 + 0.5 * r2); float wood = vK.y > 0.5 ? 0.0 : 1.0 - smoothstep(0.24, 0.31, hy); leaf = mix(leaf, vec3(0.115, 0.090, 0.066), wood);
    float sh = smoothstep(-2.2, 1.2, vW.y - (vS.x * 178.5 - 5.0) + 0.5), nl = clamp((dot(n, SUN) + 0.22) / 1.22, 0.0, 1.0), tr = pow(clamp(dot(v, SUN) * 0.5 + 0.5, 0.0, 1.0), 3.0) * (1.0 - wood); float amb = mix(0.30 + 0.70 * vS.y, 1.0, smoothstep(0.35, 0.95, hy));
    vec3 c = leaf * (vec3(3.9, 3.6, 3.0) * nl * pow(s, 1.5) * sh + vec3(1.5, 1.9, 0.5) * tr * s * sh + vec3(0.62, 0.78, 0.86) * (0.6 + 0.4 * n.y) * s * amb);
    oC = Fin(c, vW); oC.a *= pk;
}`;
const TREED_FS = HEAD + `in vec3 vW; in vec2 vUV; in float vNear; flat in vec4 vC; out vec4 oC; uniform sampler2D uLeaf;
` + LEAF + `
void main() { ${TREE_CUT} oC = vec4(0.0); }`;
const DEPTH_FS = HEAD + `out vec4 oC; void main() { oC = vec4(0.0); }`;
// 只寫深度、可是有些地方要空著的：桌上少幾片（切片）、往前走開的洞。不要拿上色的那一支來寫深度，被擋住的地方也會整個算一遍，手機會慢一倍
const CUTD_FS = HEAD + LIGHT + `in vec3 vW; out vec4 oC; void main() { if (Piece(vW.xz) < 0.02) discard; oC = vec4(0.0); }`;
const HOLED_FS = HEAD + `in vec3 vW; flat in vec2 vN; out vec4 oC; uniform vec3 uEye;` + GATE + `void main() { if (Gate()) discard; oC = vec4(0.0); }`;
const CUTTREED_FS = HEAD + LIGHT + `in vec3 vW; in vec2 vUV; in float vNear; flat in vec4 vC; out vec4 oC; uniform sampler2D uLeaf;
` + LEAF + `void main() { if (Piece(vW.xz) < 0.02) discard; ${TREE_CUT} oC = vec4(0.0); }`;
// ---- 天空：漸層、薄雲；遠方（模型範圍以外的山和城市）是一張環景圖
const SKY_VS = HEAD + `uniform vec3 uCamR, uCamU, uCamF; uniform vec2 uTan; out vec3 vD; void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)), n = p * 2.0 - 1.0; vD = uCamF + uCamR * (n.x * uTan.x) + uCamU * (n.y * uTan.y); gl_Position = vec4(n, 1.0, 1.0); }`;
const SKY_FS = HEAD + LIGHT + `
in vec3 vD; out vec4 oC; uniform sampler2D uFar, uFar2; uniform vec4 uFarK, uFarK2;      // uFarK：x＝蓋幾成（0＝沒有遠景）、y＝圖最下面的仰角（弧度）、z＝1／上下的範圍；走路時兩張換手
vec4 Far(sampler2D t, vec4 k, vec3 d) { float v = (asin(d.y) - k.y) * k.z; vec4 f = texture(t, vec2(atan(d.x, d.z) / 6.2831853 + 0.5, clamp(v, 0.002, 0.998))); if (v > 1.0) f.a = 0.0; f.a *= k.x; return f; }
float Fbm(vec2 p) { float a = 0.0, w = 0.5; for (int i = 0; i < 5; i++) { a += N1(p) * w; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; w *= 0.5; } return a; }
void main()
{
    vec3 d = normalize(vD), c = SkyC(d);
    if (d.y > 0.0) { vec2 p = d.xz / (d.y + 0.14); float a = Fbm(p * 0.85 + 11.0), b = Fbm(p * 2.3 - 5.0), k = smoothstep(0.50, 0.86, a * 0.78 + b * 0.30) * smoothstep(0.02, 0.22, d.y); vec3 w = mix(vec3(0.62, 0.70, 0.82), vec3(0.98, 0.97, 0.95), smoothstep(0.35, 0.75, b)); c = mix(c, w, k * 0.72); }
    if (d.y < 0.0) c *= mix(1.0, 0.9, smoothstep(0.0, 0.15, -d.y));
    if (uFarK.x > 0.0) { vec4 f = Far(uFar, uFarK, d); c = mix(c, f.rgb, f.a); }
    if (uFarK2.x > 0.0) { vec4 f = Far(uFar2, uFarK2, d); c = mix(c, f.rgb, f.a); }
    oC = vec4(c, uDay.x);
}`;

export class DayScene {
    constructor(gl, G, U, T) { this.gl = gl; this.G = G; this.U = U; this.T = T; this.P = {}; this.ok = { model: false, street: false }; this.wait = {}; this.X = {}; this.empty = gl.createVertexArray(); this.B = {}; }
    prog(n, vs, fs) { return this.P[n] ??= this.G.program(this.gl, vs, fs, n); }

    // ---------------------------------------------------------------- 載資料（按了「原貌」才載，約 6 MB）
    load(kind) {
        return this.wait[kind] ??= (async () => {
            try {
                const one = (k, f) => (this.got ??= {})[k] ??= f().catch(e => { this.got[k] = undefined; throw e; });      // 模型和街景共用的檔：正在載的就等同一份，不要載兩次、不要做兩張圖
                const tex = (k, o) => one(k, () => this.G.loadImage(DIR + F_[k]).then(i => { this.X[k] = this.tex(i, o); i.close?.(); }));
                await Promise.all([tex('c', { srgb: true, mip: true }), tex(kind === 'model' ? 'm' : 's', {}), one('wall', () => this.G.loadImage(DIR + F_.wall).then(i => this.walls(i))), one('leaf', () => this.G.loadImage(DIR + F_.leaf).then(i => this.leaves(i))),
                    one('city', () => inflate(DIR + F_.city).then(b => this.city(b))), one('tree', () => inflate(DIR + F_.tree).then(b => this.trees(b)))]);
                return this.ok[kind] = true;
            } catch (e) { console.warn('原貌的白天場景載不下來', e); setTimeout(() => { this.wait[kind] = undefined; }, 3000); return false; }      // 3 秒後可以再試
        })();
    }
    tex(img, { srgb = false, mip = false } = {}) {
        const gl = this.gl, t = this.G.texFromImage(gl, img, { srgb });
        if (mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); this.aniso(gl.TEXTURE_2D, 4); }
        return t;
    }
    aniso(target, k) { const gl = this.gl, e = this.ext ??= gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(k, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); }
    // 4×5 格的圖 → 20 層（每一層可以自己重複貼，縮小時不會沾到隔壁的牆）
    walls(img) {
        const gl = this.gl, n = 512, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = n * 4; c.height = n * 5; x.drawImage(img, 0, 0); img.close?.();
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.SRGB8_ALPHA8, n, n, 20); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        for (let k = 0; k < 20; k++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, x.getImageData((k & 3) * n, (4 - (k >> 2)) * n, n, n));      // 圖載進來時上下是反的（第 0 列＝最下面）
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY); for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, a, v);
        this.aniso(gl.TEXTURE_2D_ARRAY, 4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); this.X.wall = t;
    }
    // 樹：上半張＝朝哪邊和明暗、下半張＝有沒有葉子 → 合成一張
    leaves(img) {
        const gl = this.gl, W = img.width, H = img.height / 2, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = W; c.height = H * 2; x.drawImage(img, 0, 0); img.close?.();
        const a = x.getImageData(0, 0, W, H).data, b = x.getImageData(0, H, W, H).data, o = new Uint8Array(b); for (let i = 3; i < o.length; i += 4) o[i] = a[i - 3];      // 上下反過來載的：前半＝葉子的形狀
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.generateMipmap(gl.TEXTURE_2D);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAX_LOD, 5]]) gl.texParameteri(gl.TEXTURE_2D, k, v); this.X.leaf = t;
    }
    city(u8) {
        const gl = this.gl, d = new DataView(u8.buffer, u8.byteOffset), [, nv, nq, ni, n] = [4, 8, 12, 16, 20].map(k => d.getInt32(k, true)); let o = 24;
        const cell = new Int32Array(u8.slice(o, o += 1600).buffer), vb = u8.subarray(o, o += nv * 20), ri = new Uint32Array(u8.slice(o, o += ni * 4).buffer), ty = new Int16Array(u8.slice(o, o += n * n * 4).buffer);
        // 一格一格（125 公尺）排好：這一格的牆、再來是屋頂 → 看不到的格子不送
        const idx = new Uint32Array(nq * 6 + ni), at = [0]; let p = 0;
        for (let c = 0; c < 100; c++) { for (let q = cell[c * 4]; q < cell[c * 4 + 1]; q++) { const v = q * 4; idx[p] = v; idx[p + 1] = v + 1; idx[p + 2] = v + 2; idx[p + 3] = v; idx[p + 4] = v + 2; idx[p + 5] = v + 3; p += 6; } for (let q = cell[c * 4 + 2]; q < cell[c * 4 + 3]; q++) idx[p++] = ri[q * 3], idx[p++] = ri[q * 3 + 1], idx[p++] = ri[q * 3 + 2]; at.push(p); }
        const vao = gl.createVertexArray(), b = gl.createBuffer(), ib = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, vb, gl.STATIC_DRAW);
        [[2, gl.UNSIGNED_SHORT, 0], [2, gl.SHORT, 4], [1, gl.UNSIGNED_SHORT, 8], [2, gl.SHORT, 10], [2, gl.UNSIGNED_BYTE, 14], [2, gl.BYTE, 16], [2, gl.UNSIGNED_BYTE, 18]].forEach(([k, t, off], l) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, t, false, 20, off); });
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
        // 每一格的房子真正佔到哪裡（x0、z0、x1、z1，公尺）：大房子會超出自己那一格，最多 93 公尺。只看格子的話，轉頭的時候畫面邊緣的房子會突然不見
        const box = new Float32Array(400); for (let c = 0; c < 100; c++) { let x0 = 9e9, z0 = 9e9, x1 = -9e9, z1 = -9e9; for (let i = at[c]; i < at[c + 1]; i++) { const o = idx[i] * 20, x = (vb[o] | vb[o + 1] << 8) * 0.02, z = (vb[o + 2] | vb[o + 3] << 8) * 0.02 - 375; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } box.set([x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5], c * 4); }
        const xz = new Uint16Array(nv * 2); for (let i = 0; i < nv; i++) { const o = i * 20; xz[i * 2] = vb[o] | vb[o + 1] << 8; xz[i * 2 + 1] = vb[o + 2] | vb[o + 3] << 8; }      // 平面上的位置（2 公分）
        this.B.city = { vao, at, box, idx, xz };
        // 地形：高度（街景、模型）＋坡面朝哪；25×25 格一塊
        const nr = new Int8Array(n * n * 4), hs = (i, j, k) => ty[(Math.min(Math.max(j, 0), n - 1) * n + Math.min(Math.max(i, 0), n - 1)) * 2 + k] * 0.02;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const a = (hs(i - 1, j, k) - hs(i + 1, j, k)) / 10, c = (hs(i, j - 1, k) - hs(i, j + 1, k)) / 10, l = Math.hypot(a, c, 1), q = (j * n + i) * 4 + k * 2; nr[q] = Math.round(a / l * 127); nr[q + 1] = Math.round(c / l * 127); }
        const ti = new Uint32Array((n - 1) * (n - 1) * 6), ta = [0]; p = 0;
        for (let cj = 0; cj < 10; cj++) for (let ci = 0; ci < 10; ci++) { for (let j = cj * 25; j < cj * 25 + 25; j++) for (let i = ci * 25; i < ci * 25 + 25; i++) { const v = j * n + i; ti[p++] = v; ti[p++] = v + 1; ti[p++] = v + n + 1; ti[p++] = v; ti[p++] = v + n + 1; ti[p++] = v + n; } ta.push(p); }
        const tv = gl.createVertexArray(), b1 = gl.createBuffer(), b2 = gl.createBuffer(), b3 = gl.createBuffer(); gl.bindVertexArray(tv);
        gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, ty, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.SHORT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, nr, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b3); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ti, gl.STATIC_DRAW); gl.bindVertexArray(null); this.B.ter = { vao: tv, at: ta };
        // 模型四片的側面：地面到桌面（−20 公尺＝0.8 公分）
        const sd = [], h = (i, j) => ty[(j * n + i) * 2 + 1] * 0.02, quad = (x0, z0, y0, x1, z1, y1, k, nx, nz) => { for (const [x, y, z] of [[x0, -20, z0], [x1, -20, z1], [x1, y1, z1], [x0, -20, z0], [x1, y1, z1], [x0, y0, z0]]) sd.push(x, y, z, k, nx, 0, nz); };
        [[0, 125], [125, 125], [0, 0], [125, 0]].forEach(([i0, j0], k) => { for (let s = 0; s < 125; s++) for (const [fx, a] of [[0, 0], [0, 125], [1, 0], [1, 125]]) { const i = fx ? i0 + a : i0 + s, j = fx ? j0 + s : j0 + a, i2 = fx ? i : i + 1, j2 = fx ? j + 1 : j; quad(i * 5, j * 5 - 375, h(i, j), i2 * 5, j2 * 5 - 375, h(i2, j2), k, fx ? (a ? 1 : -1) : 0, fx ? 0 : a ? 1 : -1); } });
        const sv = gl.createVertexArray(), sb = gl.createBuffer(); gl.bindVertexArray(sv); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sd), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16); gl.bindVertexArray(null); this.B.side = { vao: sv, n: sd.length / 7 };
    }
    // 樹：x、z、街景的地面、模型的地面、樹高、樹冠、亂數。25 公尺一格（先 x 再 z）排好的
    trees(u8) {
        const gl = this.gl, n = new DataView(u8.buffer, u8.byteOffset).getInt32(0, true); let o = 4; const s = (k, C) => { const a = new C(u8.slice(o, o += n * k).buffer); return a; };
        const x = s(2, Uint16Array), z = s(2, Uint16Array), a = s(2, Int16Array), b = s(2, Int16Array), h = s(1, Uint8Array), r = s(1, Uint8Array), v = s(1, Uint8Array), out = new Uint8Array(n * 12), w = new Uint16Array(out.buffer), at = new Int32Array(2501), key = i => Math.min((x[i] / 1250) | 0, 49) * 50 + Math.min((z[i] / 1250) | 0, 49);
        for (let i = 0; i < n; i++) at[key(i) + 1]++; for (let i = 0; i < 2500; i++) at[i + 1] += at[i]; const q = at.slice();
        for (let i = 0; i < n; i++) { const p = q[key(i)]++; w[p * 6] = x[i]; w[p * 6 + 1] = z[i]; w[p * 6 + 2] = a[i]; w[p * 6 + 3] = b[i]; out[p * 12 + 8] = h[i]; out[p * 12 + 9] = r[i]; out[p * 12 + 10] = v[i]; }
        const box = new Float32Array(10000); for (let c = 0; c < 2500; c++) box.set([9e9, 9e9, -9e9, -9e9], c * 4);      // 樹冠最多伸出自己那一格多遠（TREE_VS：那一片有多寬、往後仰多少）
        for (let i = 0; i < n; i++) { const H = h[i] * 0.1, e = Math.max(r[i] * 0.025 * 1.6, H * 0.4) + H * 0.3, X = x[i] * 0.02, Z = z[i] * 0.02 - 375, c = key(i) * 4; if (X - e < box[c]) box[c] = X - e; if (Z - e < box[c + 1]) box[c + 1] = Z - e; if (X + e > box[c + 2]) box[c + 2] = X + e; if (Z + e > box[c + 3]) box[c + 3] = Z + e; }
        const vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW); for (const l of [0, 1, 2]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); } gl.bindVertexArray(null); this.B.tree = { vao, vb, at, n, box };
    }

    // ---------------------------------------------------------------- 哪幾格看得到（鏡頭的四個面；格子＝高 −30～175 公尺的盒子）→ [從, 到, 從, 到, …]
    planes(vp, org, so) { const P = []; for (const [r, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const a = [0, 1, 2, 3].map(c => vp[c * 4 + 3] + s * vp[c * 4 + r]); P.push([a[0] * so[0], a[1] * so[0], a[2] * so[0], a[3] + a[0] * (so[1] - org[0] * so[0]) + a[1] * (so[2] - org[1] * so[0]) + a[2] * (so[3] - org[2] * so[0])]); } return P; }
    seen(P, x0, z0, x1, z1) { for (const p of P) if (p[0] * (p[0] > 0 ? x1 : x0) + p[1] * (p[1] > 0 ? 175 : -30) + p[2] * (p[2] > 0 ? z1 : z0) + p[3] < 0) return false; return true; }
    //   o＝{ at, box（每一格真正的範圍；沒有＝照格子）}；cut＝往前走會開洞的那幾小段 [從, 到, …]：切掉不畫，另外用會開洞的畫法
    ranges(P, o, n, sz, cut) { const L = [], B = o.box, add = (a, b) => { if (L.length && L[L.length - 1] === a) L[L.length - 1] = b; else L.push(a, b); }; for (let k = 0; k < n * n; k++) { let a = o.at[k]; const b = o.at[k + 1]; if (b <= a) continue; const j = Math.floor(k / n), i = k % n, q = k * 4; if (!(B ? this.seen(P, B[q], B[q + 1], B[q + 2], B[q + 3]) : this.seen(P, i * sz - 1, j * sz - 376, (i + 1) * sz + 1, (j + 1) * sz - 374))) continue;
        if (cut) for (let c = 0; c < cut.length && cut[c] < b; c += 2) if (cut[c + 1] > a) { if (cut[c] > a) add(a, cut[c]); a = Math.min(cut[c + 1], b); }
        if (b > a) add(a, b); } return L; }
    // 往前走的路線（go＝從哪裡、走多遠；d＝往哪）旁邊 5 公尺內的牆在索引裡是哪幾小段（最多 10 段）。洞的半徑 3.7 公尺；會開洞的畫法，手機沒辦法先略過被擋住的地方，所以只給這幾十個三角形用（一出發算一次）
    holes(go, d) {
        const key = go.join() + d.slice(0, 3).join(); if (this.hk === key) return this.hr; this.hk = key; const { at, box, idx, xz } = this.B.city, R = 5, H = [], X0 = go[0], Z0 = go[2], X1 = X0 + d[0] * go[3], Z1 = Z0 + d[2] * go[3], x = i => xz[idx[i] * 2] * 0.02, z = i => xz[idx[i] * 2 + 1] * 0.02 - 375;
        const crs = (ox, oz, ax, az, bx, bz) => (ax - ox) * (bz - oz) - (az - oz) * (bx - ox), dist = (px, pz, ax, az, bx, bz) => { const u = bx - ax, w = bz - az, t = Math.min(Math.max(((px - ax) * u + (pz - az) * w) / Math.max(u * u + w * w, 1e-6), 0), 1); return (ax + u * t - px) ** 2 + (az + w * t - pz) ** 2; };
        const near = (ax, az, bx, bz) => Math.min(dist(ax, az, X0, Z0, X1, Z1), dist(bx, bz, X0, Z0, X1, Z1), dist(X0, Z0, ax, az, bx, bz), dist(X1, Z1, ax, az, bx, bz)) < R * R || (crs(ax, az, bx, bz, X0, Z0) * crs(ax, az, bx, bz, X1, Z1) < 0 && crs(X0, Z0, X1, Z1, ax, az) * crs(X0, Z0, X1, Z1, bx, bz) < 0);
        for (let k = 0; k < 100; k++) { const q = k * 4; if (Math.max(X0, X1) < box[q] - R || Math.min(X0, X1) > box[q + 2] + R || Math.max(Z0, Z1) < box[q + 1] - R || Math.min(Z0, Z1) > box[q + 3] + R) continue;
            for (let i = at[k]; i < at[k + 1]; i += 3) { const ax = x(i), az = z(i), bx = x(i + 1), bz = z(i + 1), cx = x(i + 2), cz = z(i + 2); if (!near(ax, az, bx, bz) && !near(bx, bz, cx, cz) && !near(cx, cz, ax, az)) continue; if (H.length && H[H.length - 1] === i) H[H.length - 1] = i + 3; else H.push(i, i + 3); } }
        while (H.length > 20) { let k = 1; for (let i = 3; i < H.length - 1; i += 2) if (H[i + 1] - H[i] < H[k + 1] - H[k]) k = i; H.splice(k, 2); } return this.hr = H; }      // 超過 10 段：把隔最近的兩段併起來

    // ---------------------------------------------------------------- 畫：先只寫深度，再上顏色（每個像素只蓋一次 → 半透明也不會疊兩層）
    //   V＝一個或好幾個 { uVP, uOrg, uSO, uModel, uEye, uDay, uPiece, uHill }（桌上沒拼在一起的幾片各有各的位置，一組一個）
    //   gnd＝街景腳下的地面 { vao, nb, org, size, tri(), sk＝山坡一階一階的側面 [從第幾個頂點, 幾個] }；sky＝{ uCamR… }
    draw(V, gnd, sky) {
        const gl = this.gl, G = this.G, X = this.X, B = this.B, big = V[0].uModel > 0.5;
        const com = { uDayC: X.c, uDayD: big ? X.m : X.s, uLeaf: X.leaf, uHole: gnd ? [gnd.org[0] + 6, gnd.org[1] + 6, gnd.org[0] + gnd.size[0] - 6, gnd.org[1] + gnd.size[1] - 6] : [9e9, 9e9, -9e9, -9e9], uWin: gnd ? [gnd.org[0], 0, gnd.org[1], gnd.nb] : [0, 0, 0, 0], uWall: 0 };
        const L = V.map(v => { const P = this.planes(v.uVP, v.uOrg, v.uSO), H = v.uGoD[3] > 0 ? this.holes(v.uGo, v.uGoD) : null; return { c: this.ranges(P, B.city, 10, 125, H), h: H || [], t: this.ranges(P, B.ter, 10, 125), r: this.ranges(P, B.tree, 50, 25) }; });      // h＝往前走會開洞的那幾小段牆
        const use = (n, vs, fs, v, ex) => { const p = this.prog(n, vs, fs); G.use(gl, p, this.U, this.T, { ...com, ...v, ...ex }); const w = p.uni.find(u => u.name === 'uWall'); if (w) { gl.activeTexture(gl.TEXTURE0 + 15); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.wall); gl.uniform1i(w.loc, 15); gl.activeTexture(gl.TEXTURE0); } };
        const el = (o, L) => { gl.bindVertexArray(o.vao); for (let i = 0; i < L.length; i += 2) gl.drawElements(gl.TRIANGLES, L[i + 1] - L[i], gl.UNSIGNED_INT, L[i] * 4); };
        const tr = L => { gl.bindVertexArray(B.tree.vao); gl.bindBuffer(gl.ARRAY_BUFFER, B.tree.vb); for (let i = 0; i < L.length; i += 2) { const o = L[i] * 12; gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 12, o); gl.vertexAttribPointer(1, 2, gl.SHORT, false, 12, o + 4); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 12, o + 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L[i + 1] - L[i]); } };
        const side = () => { gl.bindVertexArray(B.side.vao); gl.drawArrays(gl.TRIANGLES, 0, B.side.n); }, foot = () => { gl.bindVertexArray(gnd.vao); gnd.tri(); if (gnd.sk) gl.drawArrays(gl.TRIANGLES, gnd.sk[0], gnd.sk[1]); };
        gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 6);      // 往後推一點點：兩次算出來的深度差了最後一位時，上顏色才不會漏掉（黑點）
        V.forEach((v, i) => {
            const cut = big && v.uPiece.some(k => k < 0.02);                 // 桌上只有幾片：深度也要照片子切掉。名字要不一樣：prog() 照名字記，同名會拿到不切的那一支，看不見的那幾片就擋住別片的地面
            const D = cut ? '白天深度（切片）：' : '白天深度：'; use(D + '房子', CITY_VS, cut ? CUTD_FS : DEPTH_FS, v); el(B.city, L[i].c); if (L[i].h.length) { use('白天深度（開洞）：房子', CITY_VS, HOLED_FS, v); el(B.city, L[i].h); } if (gnd) { use('白天深度：腳下', GND_VS, DEPTH_FS, v); foot(); } use(D + '地形', TER_VS, cut ? CUTD_FS : DEPTH_FS, v); el(B.ter, L[i].t); use(D + '樹', TREE_VS, cut ? CUTTREED_FS : TREED_FS, v); tr(L[i].r); if (big) { use('白天：側面', SIDE_VS, SIDE_FS, v); side(); }
        });
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        V.forEach((v, i) => {
            use('白天：房子', CITY_VS, CITY_FS, L[i].h.length ? { ...v, uGoD: [0, 0, 0, 0] } : v); el(B.city, L[i].c); if (L[i].h.length) { use('白天：房子', CITY_VS, CITY_FS, v); el(B.city, L[i].h); } if (gnd) { use('白天：腳下', GND_VS, GND_FS, v); foot(); } use('白天：地形', TER_VS, GND_FS, v); el(B.ter, L[i].t); use('白天：樹', TREE_VS, TREE_FS, v); tr(L[i].r); if (big) { use('白天：側面', SIDE_VS, SIDE_FS, v); side(); }
        });
        if (sky) { use('白天：天空', SKY_VS, SKY_FS, V[0], sky); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); }
        gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST);
    }
    // 桌上的模型。c＝相機（公尺；模型 1／2500）；a＝蓋上去幾成；pieces＝四片各亮幾成；pm＝沒拼在一起的那幾片自己的位置（4×4 直排；null＝跟主要的一樣）
    drawModel(c, pieces, a, pm) {
        const s = 2500, G = []; for (let q = 0; q < 4; q++) { const m = pm?.[q] || null; let g = G.find(g => g.m === m || (g.m && m && g.m.every((v, i) => v === m[i]))); if (!g) G.push(g = { m, k: [0, 0, 0, 0] }); g.k[q] = pieces[q]; }
        const V = G.filter(g => g.k.some(k => k >= 0.02)).map(({ m, k }) => {
            let vp = c.uVP, e = c.uCamPos;
            if (m) { vp = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let l = 0; l < 4; l++) vp[i * 4 + j] += c.uVP[l * 4 + j] * m[i * 4 + l]; const d = [e[0] - m[12], e[1] - m[13], e[2] - m[14]]; e = [0, 1, 2].map(i => d[0] * m[i * 4] + d[1] * m[i * 4 + 1] + d[2] * m[i * 4 + 2]); }
            return { uVP: vp, uOrg: [0, 0, 0], uSO: [1 / s, 0, 0.008, 0], uModel: 1, uEye: [e[0] * s, (e[1] - 0.008) * s, e[2] * s], uDay: [a, 0, 1.12, 1], uPiece: k, uHill: [0, 0, 0, 0], uHill2: [0, 0, 0, 0], uFlat: [0, 0, 0], uGo: [0, 0, 0, 0], uGoD: [0, 0, 0, 0] };
        });
        if (V.length) this.draw(V, null, null);
    }
    // 街景：眼睛在 e（整區座標，公尺）。far、far2＝遠景環景圖（走路時第二張慢慢蓋上來，w＝幾成）；A、B＝出發地、目的地
    drawStreet(cam, e, a, gnd, far, far2, w, A, B) {
        const H = (p, w) => { const l = p?.hill && p.src?.look, a = l ? l[0] * Math.PI / 180 : 0; return [p?.hill ? 1 : 0, l ? Math.sin(a) : 0, l ? Math.cos(a) : 0, w]; };
        const K = (f, k) => f ? [k, f.e0, f.k, 0] : [0, 0, 1, 0];
        const g = Math.min(e[1] - 1.6, 0.15), g0 = g - (g > -1.6 ? 0.08 * g : g > -3 ? 0.02 * g - 0.096 : 0);      // 眼睛離地 1.6 公尺 → 腳下的高度；壓平以後腳下那一點剛好還在原來的高度
        let go = [0, 0, 0, 0], goD = go; if (B?.src?.thru) { const p = [A.eye[0] + A.org[0], A.eye[1], A.eye[2] + A.org[1]], d = [B.eye[0] + B.org[0] - p[0], B.eye[1] - p[1], B.eye[2] + B.org[1] - p[2]], L = Math.hypot(...d); if (L > 0.1) { const t = ((e[0] - p[0]) * d[0] + (e[1] - p[1]) * d[1] + (e[2] - p[2]) * d[2]) / L, S = x => { x = Math.min(Math.max(x, 0), 1) ** 0.25; return x * x * (3 - 2 * x); }; go = [...p, L]; goD = [d[0] / L, d[1] / L, d[2] / L, 3.2 * S(t / 1.4) * S((L - t) / 1.5)]; } }      // 站的地方離牆至少 2 公尺：走第一公尺多的時候慢慢開、最後一公尺半慢慢合，不會撞到。四次方根＝走路是慢慢起步的（距離 ∝ 時間的四次方），這樣開合才會照時間均勻
        this.draw([{ uVP: cam.uVP, uOrg: e, uSO: [1, 0, 0, 0], uGo: go, uGoD: goD, uModel: 0, uEye: e, uDay: [a, 1 / 2700, 1.22, 0], uPiece: [1, 1, 1, 1], uHill: H(A, 0), uHill2: H(B, B ? w : 0), uFlat: [g0, g0 + 0.012, 1] }], gnd, { ...cam, uFar: far?.t, uFarK: K(far, 1), uFar2: far2?.t, uFarK2: K(far2, w) });
    }
}
async function inflate(url) {
    if (typeof DecompressionStream === 'undefined') throw new Error('這個瀏覽器不會解壓縮');
    return new Uint8Array(await new Response(new Blob([await fetchBytes(url)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
