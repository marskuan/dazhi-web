// 著色器：Unity 版 DzStreet.shader（第 0、8、9 道）和 DzSky.shader（第 0、7 道）逐行搬成 GLSL ES 3.00
//   參數名稱跟 Unity 版一樣（_Dz…），由 sky.js 的 U 提供；相機相關的是 uCam…／uVP／uP11／uScreen
//   跟 Unity 版不同的地方只有三個：
//     1. 每顆粒子原本是 4 個頂點的方塊，這裡改成「一筆資料畫 4 個角」（instancing），角的位置由 gl_VertexID 算
//     2. HLSL 的 smoothstep 允許前後顛倒，GLSL 不行 → 一律用自己寫的 ss()
//     3. 天空原本畫一顆跟著相機的大球，這裡直接鋪滿畫面、每個像素自己算視線方向
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
float sat(float x) { return clamp(x, 0.0, 1.0); }
vec3 sat(vec3 x) { return clamp(x, 0.0, 1.0); }
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float log10f(float x) { return log(x) * 0.4342944819; }
`;

// ---------------------------------------------------------------- 街景共用
const ST = `
uniform float _DzDensity, _DzBright, _DzTemp, _DzHue, _DzSat, _DzSkyFade, _DzWalkFade, _DzDay;      // _DzDay＝原貌（0…1）：沒有亮的那些點先不見，底下白天的街道才乾淨
uniform vec4 _DzStColHome, _DzStColShop, _DzStColTower;
uniform vec4 _DzStreetAmb, _DzStreetK, _DzStreetK2, _DzStreetSolid, _DzStreetGS;
uniform float _DzLens;
uniform vec4 _DzStreetFog, _DzStreetWin;
uniform sampler2D _DzLm0, _DzLm1;
uniform vec4 _DzLmK, _DzLmBin, _DzLmLampCol, _DzLmWinCol;
uniform vec4 _DzCw[24];
uniform vec4 _DzCw2[24];
uniform vec4 _DzCw3[24];
uniform vec4 _DzPaint;
uniform vec4 _DzCwK;
uniform vec4 _DzLmLampCol0, _DzLmWinCol0;
uniform vec4 _DzFx, _DzFxV;
uniform sampler2D _DzPano, _DzPanoM;
uniform vec4 _DzPanoK;
uniform float _DzCopyA, _DzCopy;
uniform vec4 _DzPt, _DzBody, _DzP3, _DzP3b, _DzP3d, _DzP3c, _DzLook2, _DzLook;
uniform vec3 uCamPos, uCamR, uCamU, uObj;
uniform mat4 uVP;
uniform float uP11;
uniform vec2 uScreen;
vec3 gGp; vec3 gLamp; vec3 gWin; float gPulse; float gRip; float gEnv; vec4 gPa; vec4 gPb; float gPf;
// 0.54「我的設計」（DzPlan）：分區、每區的光色和上限；_DzPlanOrg＝世界座標 − 真實座標（appendStreet 送）
uniform float _DzPlan; uniform sampler2D _DzZoneTex; uniform vec4 _DzZoneSize; uniform vec4 _DzZoneCol[4]; uniform vec4 _DzZoneLamp; uniform vec4 _DzPlanOrg;
float gPlanM = 0.0, gPlanW = 1.0, gPlanL = 1.0; vec3 gPlanCol = vec3(1.0);
vec3 PlanCol(vec3 c)      // 0.54：光色換成這一區規劃的色溫（亮度不變）
{
    if (gPlanM <= 0.0) return c;
    float l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
    return mix(c, gPlanCol / max(dot(gPlanCol, vec3(0.2126, 0.7152, 0.0722)), 1e-4) * l, gPlanM);
}

vec3 LmParts(vec2 uv, float skyK, vec3 lampC, vec3 winC, out vec3 part, out vec3 usr)
{
    vec3 a = textureLod(_DzLm0, uv, 0.0).rgb; a *= a;
    vec3 b = textureLod(_DzLm1, uv, 0.0).rgb; b *= b;
    float win = dot(vec4(a.g, a.b, b.r, b.g), _DzLmBin);
    float sl = a.r * _DzLmK.x * gPlanL, sw = win * _DzLmK.y * gPlanW;
    vec3 l0 = PlanCol(_DzLmLampCol0.rgb), w0 = PlanCol(_DzLmWinCol0.rgb);
    vec3 cl = sl * l0, cw = sw * w0, cs = b.b * _DzLmK.z * skyK * _DzStreetAmb.rgb;
    part = vec3(dot(cl, vec3(0.333)), dot(cw, vec3(0.333)), dot(cs, vec3(0.333)));
    usr = sl * mix(lampC, l0, gPlanM) + sw * mix(winC, w0, gPlanM) + cs;
    return cl + cw + cs;
}
vec3 LmLight(vec2 uv, float skyK)
{
    vec3 a = textureLod(_DzLm0, uv, 0.0).rgb; a *= a;
    vec3 b = textureLod(_DzLm1, uv, 0.0).rgb; b *= b;
    float win = dot(vec4(a.g, a.b, b.r, b.g), _DzLmBin);
    return a.r * _DzLmK.x * gLamp + win * _DzLmK.y * gWin + b.b * _DzLmK.z * skyK * _DzStreetAmb.rgb;
}
const vec3 KEYDIR = vec3(-0.3207, 0.3407, -0.8818);
// 0.76 換顏色：一種光（0 住家、1 店面、2 高樓）換成指定的顏色，亮度照原本的。P＝三種光各自的顏色（彩度 0…100 × 1000 ＋ 色相 0…360）、w＝換到幾成 × 100（整數）＋整片同一個色相幾成（小數）
vec3 PaintCol(float e) { float s = floor(e / 1000.0), h = (e - s * 1000.0) / 60.0; vec3 k = mix(vec3(1.0, 1.0, 1.0), clamp(abs(mod(h + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0), s * 0.01); return k * k; }
float PaintI(vec3 c) { c = max(c, 0.0); return 0.35 * max(c.r, max(c.g, c.b)) + 0.4 * dot(c, vec3(0.2126, 0.7152, 0.0722)) + (c.r + c.g + c.b) / 12.0; }
vec3 PaintP(vec3 c, float kind, vec4 P)
{
    float am = floor(P.w) * 0.01; if (am <= 0.0) return c;
    vec3 q = PaintCol(kind > 1.5 ? P.z : (kind > 0.5 ? P.y : P.x));
    return mix(c, q * (PaintI(c) / max(PaintI(q), 0.05)), am);
}
vec3 GradeP(vec3 c, vec3 p)
{
    float tw = clamp(p.x, -1.0, 1.0);
    vec3 wb = tw >= 0.0 ? mix(vec3(1.0), vec3(1.22, 1.0, 0.62), tw) : mix(vec3(1.0), vec3(0.68, 0.88, 1.32), -tw);
    c *= wb;
    float a = radians(p.y), ca = cos(a), sa = sin(a);
    vec3 k = vec3(0.57735);
    c = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return max(mix(vec3(l), c, max(p.z, 0.0)), 0.0);
}
vec3 Paint(vec3 c, float kind) { return gPa.w + gPb.w > 0.0 ? mix(PaintP(c, kind, gPa), PaintP(c, kind, gPb), gPf) : c; }      // 要在 CwSet 之後
vec3 Mono(vec3 alb) { float m = mix(floor(gPa.w) * fract(gPa.w), floor(gPb.w) * fract(gPb.w), gPf) * 0.0101; return m > 0.0 ? mix(alb, vec3(dot(alb, vec3(0.2126, 0.7152, 0.0722))), min(m, 1.0)) : alb; }      // 整片同一個顏色：牆面、照片自己的顏色退掉，只留明暗
vec3 Grade(vec3 c, float kind) { return GradeP(Paint(c, kind), gGp); }
void CwSet(float dist)
{
    gGp = vec3(_DzTemp, _DzHue, _DzSat); gLamp = _DzLmLampCol.rgb; gWin = _DzLmWinCol.rgb; gPulse = 0.0; gRip = 0.0; gEnv = 0.0; gPa = gPb = _DzPaint; gPf = 0.0;
    if (_DzCwK.x > 0.5)
    {
        float f = clamp(_DzCwK.w * (1.0 - exp(-dist / 45.0)) * _DzCwK.y, 0.0, 22.99), i0 = floor(f);
        vec4 h = mix(_DzCw[int(i0)], _DzCw[int(i0) + 1], f - i0);
        gGp = h.xyz; gPulse = h.w; gPa = _DzCw3[int(i0)]; gPb = _DzCw3[int(i0) + 1]; gPf = f - i0;
        vec4 h2 = mix(_DzCw2[int(i0)], _DzCw2[int(i0) + 1], f - i0);
        gRip = h2.x; gEnv = h2.y;
        gLamp = Grade(_DzLmLampCol0.rgb, 1.0); gWin = Grade(_DzLmWinCol0.rgb, 0.0);
    }
}
vec3 KindCol(float k) { return k > 1.5 ? _DzStColTower.rgb : (k > 0.5 ? _DzStColShop.rgb : _DzStColHome.rgb); }
void PlanAt(vec3 w)         // 0.54：這一點在哪一區 → 光色、窗的上限、街燈的上限（要在 CwSet 之後）
{
    gPlanM = 0.0; gPlanW = 1.0; gPlanL = 1.0; gPlanCol = vec3(1.0);
    if (_DzPlan <= 0.001) return;
    vec2 r = (w - _DzPlanOrg.xyz).xz;
    vec4 z = textureLod(_DzZoneTex, r * _DzZoneSize.zw, 0.0); z /= max(dot(z, vec4(1.0)), 1e-4);
    gPlanCol = z.x * _DzZoneCol[0].rgb + z.y * _DzZoneCol[1].rgb + z.z * _DzZoneCol[2].rgb + z.w * _DzZoneCol[3].rgb;
    gPlanM = _DzPlan;
    gPlanW = mix(1.0, dot(z, vec4(_DzZoneCol[0].a, _DzZoneCol[1].a, _DzZoneCol[2].a, _DzZoneCol[3].a)), _DzPlan);
    gPlanL = mix(1.0, dot(z, _DzZoneLamp), _DzPlan);
    gLamp = PlanCol(gLamp) * gPlanL; gWin = PlanCol(gWin) * gPlanW;
}
vec3 PlanEm(vec3 c) { return PlanCol(c) * gPlanW; }      // 亮窗、招牌本身
vec3 PlanLamp(vec3 c) { return PlanCol(c) * gPlanL; }    // 燈芯、光暈
float H1(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
`;
// 每顆粒子一筆：位置、顏色＋種類、兩條軸、額外資料（對應 Unity 的 POSITION、COLOR、TEXCOORD0…2）
const ST_ATTR = `
layout(location = 0) in vec3 aV;
layout(location = 1) in vec4 aC;
layout(location = 2) in vec3 aA;
layout(location = 3) in vec3 aB;
layout(location = 4) in vec4 aE;
vec2 Corner() { return vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float((gl_VertexID >> 1) & 1) * 2.0 - 1.0); }
`;

// ---------------------------------------------------------------- 第 9 道：立體粒子
// 0.71：先算「看不看得到」，看不到的就停；看得到的才算顏色。粒子用「點」畫（一顆只算一次，不用四個角各算一次）；加 #define QUAD＝原本的方塊畫法（對照用）
export const P9_VS = HEAD + ST + ST_ATTR + `
layout(location = 5) in vec2 aH;      // 飄多遠、容不容易飄（street.js 的 Arrange 決定）
float gCopy, gCopyA;       // 這是 13 份裡的第幾份、這一份淡入多少
uniform vec4 uPl[4];       // 畫面四個邊（通過鏡頭的平面）：朝內的法線、法線三個分量絕對值的和
uniform vec2 uGuard;       // 畫點的時候視窗往外多留一圈，中心在畫面外一點點的粒子才不會整顆不見
#ifdef QUAD
out vec3 vQ;
#else
out vec4 vP;               // 圓心（像素）、1／半邊、半徑
#endif
out mediump vec4 vC;       // 調好色的顏色（正常亮度）、立體明暗的強度（很小的粒子沒有）
out mediump vec3 vA, vB;   // 亮面和暗面跟它差多少（一次、二次項）：像素那邊照明暗內插，不用每個像素重新調色
out mediump vec4 vL;       // 光從哪邊來（畫面的右、上、朝鏡頭）、整個圓是球的幾倍大（邊緣多半個像素）
const float WAY = 2.2;     // 走路時讓出多寬的路（半徑，公尺）
vec3 OctDir(float code)
{
    float iv = floor(code / 32.0 + 0.01), iu = code - iv * 32.0;
    vec2 p = (vec2(iu, iv) + 0.5) / 16.0 - 1.0;
    float y = 1.0 - abs(p.x) - abs(p.y);
    if (y < 0.0) p = (1.0 - abs(p.yx)) * vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
    return normalize(vec3(p.x, y, p.y));
}
vec3 Turb(vec3 p, float t)
{
    vec3 a = vec3(sin(p.y * 0.97 + p.z * 0.74 + t * 0.23), sin(p.z * 0.93 + p.x * 0.82 + t * 0.19 + 1.7), sin(p.x * 1.02 + p.y * 0.66 + t * 0.27 + 3.9));
    vec3 q = p + a * 0.9;
    vec3 b = vec3(sin(q.y * 2.6 + q.z * 1.8 - t * 0.31 + 0.6), sin(q.z * 2.9 + q.x * 2.3 + t * 0.37 + 2.2), sin(q.x * 2.2 + q.y * 3.1 - t * 0.29 + 4.4));
    return a + b * 0.55;
}
vec3 Look(vec3 c)
{
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float s = (mx - mn) / max(mx, 1e-4);
    vec3 d = mix(vec3(l), c, mix(0.15, 1.25, ss(0.45, 0.80, s)));
    d *= mix(vec3(0.78, 0.98, 1.10), vec3(1.03, 1.00, 0.97), ss(0.0, 0.6, l));
    d = sat(d);
    d = mix(d, d * d * (3.0 - 2.0 * d), 0.5);
    return mix(c, d, sat(_DzLook.x));
}
// 光量 → 螢幕上的顏色。win＝亮窗（自己發光）；tn＝使用者調的白平衡和色相（rgb）、彩度（a）
vec3 Tone(vec3 c, float win, vec4 tn)
{
    if (win > 0.5)
    {
        float mx = max(c.r, max(c.g, c.b));
        return mix(c / max(mx, 1e-5), vec3(1.0), 0.3 * sat((mx - 1.5) / 6.0)) * (1.0 - exp(-mx));
    }
    vec3 lk = Look(1.0 - exp(-c)) * tn.rgb;
    return mix(vec3(dot(lk, vec3(0.2126, 0.7152, 0.0722))), lk, tn.a);
}
vec4 Edges(vec3 v) { return vec4(dot(v, uPl[0].xyz), dot(v, uPl[1].xyz), dot(v, uPl[2].xyz), dot(v, uPl[3].xyz)); }
void main()
{
#ifdef QUAD
    gCopy = _DzCopy; gCopyA = _DzCopyA;
#else
    gCopy = float(gl_InstanceID); gCopyA = clamp(_DzP3b.x - gCopy, 0.0, 1.0);
#endif
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec4(0.0); vA = vec3(0.0); vB = vec3(0.0); vL = vec4(0.0); vec4 tn = vec4(1.0);      // 不畫的放在畫面外
#ifdef QUAD
    vQ = vec3(0.0);
#else
    vP = vec4(0.0); gl_PointSize = 1.0;
#endif
    float type = floor(aC.a * 255.0 + 0.5);
    float isWin = step(6.5, type) * step(type, 7.5);
    float isLp = step(8.5, type) * step(type, 9.5);                          // 0.72 路燈的光暈：aE＝種類、亮度、離燈多遠（1＝光暈的邊）
    if (!(type < 3.5 || isWin + isLp > 0.5)) return;
    float isGS = step(2.5, type) * step(type, 3.5);
    float isGnd = step(1.5, type) * step(type, 2.5), bed = isGnd * step(gCopy, 6.5);       // 0.86 腳邊的地面：前面幾份鋪著，其餘的會飄
    float nFar = isWin > 0.5 ? -aE.z : (isGS + isLp > 0.5 ? -aE.w : 0.0), isFar = step(0.5, nFar);      // 0.78 遠景（far.js）：畫 nFar 份、不太飄；沒亮的窗不畫
    if (isFar > 0.5 && (gCopy > nFar - 0.5 || (isWin > 0.5 && (aE.w > _DzStreetWin.w || _DzBright < 1e-3)))) return;
    vec3 ov = aV;
    vec3 hp = ov + gCopy * vec3(17.31, 5.73, 11.17);
    if (gCopy > 0.5)
    {
        vec2 j = vec2(fract(sin(dot(hp, vec3(27.619, 57.583, 13.771))) * 35114.2371), fract(sin(dot(hp, vec3(71.137, 23.917, 49.311))) * 18732.9173));
        ov += (aA * (j.x * 2.0 - 1.0) + aB * (j.y * 2.0 - 1.0)) * 1.7;
    }
    if (isGnd > 0.5)
    {   // 腳邊：13 份平均分散在它那一格裡
        vec2 j = fract(vec2(fract(sin(dot(aV, vec3(27.619, 57.583, 13.771))) * 35114.2371), fract(sin(dot(aV, vec3(71.137, 23.917, 49.311))) * 18732.9173)) + gCopy * vec2(0.7548777, 0.5698403));
        ov = aV + (aA * (j.x * 2.0 - 1.0) + aB * (j.y * 2.0 - 1.0)) * 1.7;
    }
    vec3 wc = ov + uObj;
    float d0 = max(length(wc - uCamPos), 0.05);
    CwSet(d0);
    float ek = floor(max(aE.w, 0.0) * 0.5 + 1e-3), ew = aE.w - 2.0 * ek, edge = isFar > 0.5 ? 1.0 : ek / 15.0;
    float pxk1 = uScreen.y * 0.5 * abs(uP11);
    float t = _DzFx.y, tb = _DzLook.w, farK = ss(45.0, 200.0, d0), wsp = length(_DzFxV.xyz), dk = 0.6 + d0 * 0.015;
    // ---- 看不到的先停（0.74）：大部分的粒子不在畫面裡、現在也沒有在飄，先用最便宜的算式判斷，不用算亂數 ----
    float ckb = 0.5 + d0 * 0.03, sm = 0.0516 + 0.0312 * d0 + ckb * (0.546 * gPulse + 0.224 * abs(gRip) + 0.483 * gEnv) + WAY * wsp;      // 平常的晃動、波紋推開、走路時讓開最多多遠
    float rad = (_DzP3b.w + 0.5) * 1.2 / pxk1;                               // 一顆最大有多大（離鏡頭 1 公尺時）
    vec4 e0 = Edges(wc - uCamPos);
    float gap = min(min(e0.x, e0.y), min(e0.z, e0.w)) + sm + rad * (d0 + sm);          // 小於 0＝不飄的話看不到，差這麼多公尺
    float gWm = sat((1.0 - _DzWalkFade) * 1.6), LX = (mix(2.5, 11.0, aH.x) * ss(0.0, 0.45, _DzFx.x) + gWm * gWm * mix(3.0, 9.0, aH.x)) * dk;      // 進場、走路時最多再飛多遠（下面的 LE、LW）
    float lz = _DzP3b.z + 0.4 * farK + 0.25 * wsp + 0.30 * gEnv - _DzLook2.y * edge - aH.y, wk = mix(0.55, 1.1, sat(tb)), LM = mix(1.5, 7.5, aH.x) * dk * (isFar > 0.5 ? 0.2 : 1.0), fm = 2.84 * (1.0 + rad);      // fm＝飄 1 公尺最多移多遠（下面的 S：每一步最多轉 2 倍，再加離開表面的 0.02）
    if (gap < 0.0 && gap + (LM * sat((lz + wk * _DzP3c.w) * 8.0) + LX) * fm < 0.0) return;       // 浪最高的時候也飄不進來
    float wave = sin(ov.x * 0.160 + ov.z * 0.070 + t * 0.31) + sin(ov.z * 0.210 - ov.y * 0.170 - t * 0.23 + 1.3) + sin(ov.x * 0.060 - ov.z * 0.090 + ov.y * 0.110 + t * 0.17 + 4.1)
               + 0.45 * (sin(ov.x * 0.83 + ov.y * 0.61 + t * 0.37) + sin(ov.z * 0.74 - ov.x * 0.52 - t * 0.29 + 2.0));
    float wv = ss(0.5, 1.9, wave) * _DzP3c.w;
    float loose = sat((lz + wk * wv) * 8.0) * (1.0 - bed);
    if (gap < 0.0 && gap + (LM * loose + LX) * fm < 0.0) return;                                 // 現在的浪飄不進來
    float h1 = fract(sin(dot(hp, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float h2 = fract(sin(dot(hp, vec3(39.346, 11.135, 83.155))) * 24634.6345);
    float h3 = fract((h1 + h2) * 57.31 + h1 * h2 * 91.7);
    float h4 = fract(h3 * 31.7 + h2 * 17.3 + h1 * 5.9);
    float h5 = fract(h4 * 23.3 + h1 * 41.9 + h2 * 3.7);
    h3 = aH.x;                                                               // 飄多遠、多大顆、往哪飄都看它：同一處的 13 份共用（分組要先知道最多飄多遠）
    vec3 nrm = cross(aA, aB);
    float nl = length(nrm);
    nrm = nl > 1e-9 ? nrm / nl : normalize(-ov);
    if (dot(nrm, ov) > 0.0) nrm = -nrm;
    // ---- 密度 ----
    float r0 = _DzP3.x * (0.7 + 0.6 * h3);
    float dLod = _DzP3.x * pxk1 / _DzP3.z;
    float rhoT = _DzP3.y * min(1.0, dLod * dLod / (d0 * d0));
    float low = step(wc.y, uCamPos.y);                                       // 比眼睛低：後面沒有天空，縫隙是黑的
    rhoT *= mix(_DzP3d.y, 1.0, ss(1.5, 12.0, d0)) * mix(1.0, mix(2.5, 1.0, ss(4.0, 14.0, d0)), low);
    float q0 = 1.0, ln0 = max(length(aV), 0.35);
    if (wsp > 1e-3 && isGS + isLp < 0.5)
    {   // 0.86 走路：還沒走到的那個地方，它腳邊很密的那一圈遠遠看過去會疊十幾倍 → 照「站在這麼遠看」的密度留，留下的放大（跟站著看同一面牆一樣密、一樣大）
        float r1 = ln0 / max(length(aV + uObj - uCamPos), 0.05); q0 = mix(1.0, min(r1 * r1, 1.0), wsp); if (q0 < 0.9999 && gCopy >= q0 * _DzP3b.x - fract(h3 * 57.31)) return;
    }
    float spE = clamp(ln0 / sqrt(q0) * _DzP3.w, 0.012, 12.0);
    float kr = mix(rhoT * spE * spE / _DzP3b.x, 1.0, max(isGS, isLp));
    kr = max(kr, isGnd);
    if (h5 >= min(kr, 1.0) * _DzPt.y * max(_DzPt.w, 1.0) * (gCopy > 0.5 ? gCopyA : 1.0)) return;      // 再亮也不會留的，先不用算
    float xW = 1.0 - _DzWalkFade; xW = mix(xW, sat((xW - 0.3) / 0.7), low);      // 走路：眼睛以下的（地面、牆腳）晚一點散、早一點聚，下面才一直是滿的
    float gW = sat(xW * 1.6 - 0.6 * h1);
    if (gW > 0.995) return;
    float grow = mix(sqrt(clamp(kr, 1.0, _DzP3b.y)), 0.3 * spE / _DzP3.x, isGnd), growF = sqrt(clamp(kr, 1.0, max(_DzP3d.x, 1.0)));
    // ---- 位置（消融）----
    float dl = 0.38 * h1 + 0.17 * sat(d0 / 120.0) + 0.35 * low * step(0.5, nrm.y);      // 地面先聚起來，才不會有一段時間腳下是黑的
    float Dt = ss(dl, dl + 0.45, _DzFx.x);
    vec3 rnd = vec3(h1, h3, fract(h3 * 13.7 + h1 * 7.1)) * 2.0 - 1.0;
    float ph = fract(t / mix(6.0, 14.0, h2) + h1);
    float life = ss(0.0, 0.08, ph) * (1.0 - ss(0.40, 1.0, ph));
    float LA = ph * sqrt(ph) * LM * loose;
    float LE = mix(2.5, 11.0, h3) * Dt * dk;
    float LW = gW * gW * mix(3.0, 9.0, h3) * dk;
    float Lt = LA + LE + LW;
    // ---- 流向：繞著人轉的一道風，加上一團一團的漩渦。永遠在「離人一樣遠」的球面上走，不會往臉上來 ----
    vec3 rel = wc - uCamPos, u0 = rel / d0, P = ov;
    float wk0 = max(max(wsp, sat((1.0 - _DzWalkFade) * 4.0)), sat(_DzFx.x * 8.0)), sc = mix(0.9, 0.45, wk0), vc = mix(2.0, 1.4, wk0), S = sc * (1.0 - exp(-Lt * 1.4 / (d0 * sc)));      // sc、vc＝最多轉多少（走路、進場轉少一點：背後的不用一路算到前面來，畫面裡的也不會一下子全飛走）
    if (gap < 0.0 && gap + (vc + 0.02) * d0 * S * (1.0 + rad) < 0.0) return;         // 真的飄多遠算出來了：還是看不到
    vec3 wd = wsp > 1e-4 ? _DzFxV.xyz / wsp : vec3(0.0);                      // 走路的方向
    if (S > 5e-4)
    {
        vec3 ax = mix(vec3(rnd.x * 0.18, 1.0, rnd.z * 0.18), wd, wsp), u = u0, of = vec3(0.37, 0.61, 0.23) * gCopy * 0.06; float hs = S / 3.0;
        for (int i = 0; i < 3; i++) { vec3 v = cross(ax + Turb(u * 5.0 + of, t) * 0.9, u) + (vec3(0.0, 1.0, 0.0) - u * u.y) * 0.12; u = normalize(u + v * (hs * min(1.0, vc * inversesqrt(dot(v, v) + 1e-6)))); }
        vec3 D = u * d0 - rel;
        P += D + nrm * max(0.02 * d0 * S - dot(D, nrm), 0.0);
    }
    if (wsp > 1e-3 && low * step(0.5, nrm.y) < 0.5)
    {   // 走路：光點從路的四周讓開，不會撞到臉。牆上的只沿著表面讓（推進裡面會被擋住）；地面在腳下，不用讓。_DzFxV.w＝讓到前面幾公尺（算好之前牆不開洞）
        vec3 r1 = rel + P - ov; float al = dot(r1, wd); vec3 q = r1 - wd * al; float pl = max(length(q), 1e-3);
        q *= WAY * wsp * exp(-pl / WAY) * (1.0 - ss(4.0, 14.0, al)) * (1.0 - ss(_DzFxV.w - 1.0, _DzFxV.w + 0.01, al)) / pl; P += q - nrm * min(dot(q, nrm), 0.0);
    }
    vec3 sp = ov * 0.05 + gCopy * (0.37 * (1.0 - bed));
    vec3 flow = vec3(sin(sp.y * 1.7 + sp.z * 1.3 + t * 0.35), sin(sp.z * 1.9 + sp.x * 1.1 + t * 0.29 + 1.7), sin(sp.x * 1.5 + sp.y * 2.3 + t * 0.41 + 3.9));
    vec3 shim = vec3(sin(hp.y * 0.83 + t * 0.9 + h1 * 6.2832), sin(hp.z * 0.71 + t * 0.7 + h2 * 6.2832), sin(hp.x * 0.77 + t * 0.8 + h3 * 6.2832));
    vec3 off = (flow * (0.016 + 0.012 * d0) + shim * ((0.010 + 0.006 * d0) * mix(1.0, 0.15, bed))) * (isFar > 0.5 ? 0.12 : 1.0);
    float dn = dot(off, nrm); off += nrm * ((mix(abs(dn), 0.0, bed) - dn) * max(low, step(0.5, nrm.y)));      // 抖進地面底下的會被地面擋住（一半的粒子就這樣不見）：翻回表面上
    vec3 pc = wc + nrm * r0 + (P - ov) + off;
    if (gPulse + gEnv + abs(gRip) > 0.001)
    {
        vec3 ow = wc - uCamPos; ow.y = 0.0;
        float ck = 0.5 + d0 * 0.03;
        pc += (nrm * 0.5 + ow / max(length(ow), 1e-3) * 0.5 + vec3(0.0, 0.3, 0.0)) * (gPulse * (0.12 + 0.30 * h1) * ck);
        pc += (nrm * 0.6 + vec3(0.0, 0.8, 0.0)) * (gRip * 0.16 * ck);
        pc += Turb(ov * 0.45 + vec3(0.37, 0.61, 0.23) * gCopy, t * 7.0) * (gEnv * (0.05 + 0.13 * h3) * ck);
    }
    float fadeK = mix(1.0, life, loose) * (1.0 - gW * gW) * (1.0 - 0.45 * Dt);
    // ---- 大小 ----
    vec3 V = pc - uCamPos;
    float dist = max(length(V), 0.05);
    vec3 toCam = -V / dist;
    float rp = min(max(r0 * grow * pxk1 / dist, _DzP3.z * growF) * (1.0 + 0.45 * gRip + 0.25 * gPulse), _DzP3b.w) * ss(0.3, 0.8, dist) * fadeK;
    if (rp < 0.05) return;
    if (any(lessThan(Edges(V) + rad * dist, vec4(0.0)))) return;             // 真的位置也在畫面外：顏色不用算
    // ---- 顏色 ----
    vec3 alb = aC.rgb;
    if (gCopy > 0.5 && _DzPanoK.z > 0.5 && type < 2.5)
    {
        vec2 uvP = vec2((atan(ov.x, ov.z) - _DzPanoK.x) / 6.2831853 + 0.5, 0.5 + asin(clamp(ov.y / max(length(ov), 1e-4), -1.0, 1.0)) / 3.1415927);
        if (textureLod(_DzPanoM, uvP, 0.0).r < 0.04) alb = min(textureLod(_DzPano, uvP, 0.0).rgb * _DzPanoK.y, 1.0);
    }
    PlanAt(wc); alb = Mono(alb);
    float bright = max(_DzBright, 0.0);
    float lampB = bright * max(_DzDensity, 0.0) / 0.8;
    if (isLp > 0.5 && aE.z * aE.z > lampB * gPlanL) return;                  // 越亮，光暈越大
    float winOn = isLp + isWin * step(aE.w, _DzStreetWin.w) * step(1e-3, bright);
    vec3 c; vec3 Ld = nrm;
    if (isGS > 0.5)
    {
        vec3 L = aE.x * Grade(_DzStColHome.rgb, 0.0) + aE.y * Grade(_DzStColShop.rgb, 1.0) + aE.z * Grade(_DzStColTower.rgb, 2.0);
        L *= bright * max(_DzDensity, 0.0) / 0.8 * _DzStreetK.x;
        c = Mono(aC.rgb) * (L * _DzStreetGS.x + _DzStreetAmb.rgb * _DzStreetGS.y);
    }
    else if (isLp > 0.5) c = PlanLamp(Grade(KindCol(aE.x), aE.x)) * (aE.y * lampB * _DzStreetK.y * mix(0.4, 1.0, 1.0 / (1.0 + 16.0 * aE.z * aE.z)));
    else if (isWin > 0.5)
    {
        float kf = aE.x > 1.5 ? 1.5 : (aE.x > 0.5 ? 2.5 : 1.0);
        vec3 em = PlanEm(Grade(KindCol(aE.x), aE.x)) * Mono(aC.rgb) * (aE.y * kf * _DzStreetWin.x);
        c = mix(vec3(0.030, 0.036, 0.048) * (_DzStreetAmb.rgb * (0.6 + aE.z)), em, winOn);
    }
    else
    {
        vec3 part, LrU;
        vec3 gpR = vec3(gGp.x, gGp.y, max(gGp.z, 1.0));
        vec3 lampR = _DzLmLampCol0.rgb, winR = _DzLmWinCol0.rgb;
        float pw = gPa.w + gPb.w;
        if (abs(gpR.x) + abs(gpR.y) * 0.01 + (gpR.z - 1.0) + pw > 1e-3) { lampR = GradeP(Paint(lampR, 1.0), gpR); winR = GradeP(Paint(winR, 0.0), gpR); }
        vec3 Lrgb = LmParts(aE.xy, 0.7 + 0.6 * ew, lampR, winR, part, LrU);
        tn = vec4(clamp((LrU + 1e-4) / (Lrgb + 1e-4), 0.0, pw > 0.0 ? 8.0 : 3.0), sat(gGp.z));
        c = alb * Lrgb * ((1.0 + _DzLook2.x * edge) * mix(1.0, 0.6, sat(_DzLook.y)));
        if (_DzP3d.z > 0.0) c += alb * _DzStreetAmb.rgb * (_DzP3d.z * _DzP3d.w * (0.4 + 0.6 * ew));      // 0.78 山上：天空的光照在樹頂，腳下的山才看得出形狀
        vec3 Ll = OctDir(aE.z);
        Ld = Ll * part.x + nrm * part.y + normalize(nrm + vec3(0.0, 0.8, 0.0)) * part.z + nrm * 1e-5;
        if (_DzLook.y > 0.001)
        {
            vec3 toC = normalize(uCamPos - wc);
            vec3 nj = normalize(nrm + (vec3(h1, h4, h5) * 2.0 - 1.0) * 0.32);
            float sl = pow(sat(dot(normalize(Ll + toC), nj)), _DzLook.z);
            float sw = pow(sat(dot(normalize(nrm + toC), nj)), _DzLook.z);
            float sk = pow(sat(dot(normalize(normalize(nrm + vec3(0.0, 1.2, 0.0)) + toC), nj)), _DzLook.z * 0.5);
            float pt = part.x + part.y + part.z + 1e-6;
            float sp1 = (part.x * sl + part.y * sw * 0.7 + part.z * sk * 0.6) / pt;
            float la = dot(alb, vec3(0.2126, 0.7152, 0.0722));
            c += Lrgb * (mix(alb, vec3(la), 0.5) + 0.04) * (sp1 * _DzLook.y);
        }
    }
    c *= _DzBody.z * (0.7 + 0.6 * h2) * mix(1.0, min(1.224 - 0.048 * _DzP3b.x, 0.95), bed);      // 鋪著的那幾份暗一點（13 份的時候 0.6）；份數少的時候鋪著的佔比高，就少暗一點 → 腳邊那一圈跟外面一樣亮
    vec3 tm = 1.0 - exp(-c);
    float mx0 = max(tm.r, max(tm.g, tm.b));
    c *= 1.0 + 2.6 * gPulse + 1.0 * max(gRip, 0.0);   // 0.53：1.2／0.5 → 2.6／1.0
    float keep = min(kr, 1.0) * _DzPt.y * mix(_DzPt.w, 1.0, ss(0.004, 0.12, mx0)) * (gCopy > 0.5 ? gCopyA : 1.0);
    if (_DzP3d.z > 0.0) rp *= 1.0 - _DzP3d.z * ss(0.15, 0.8, LA / dk) * (1.0 - ss(0.02, 0.10, mx0)) * (1.0 - isFar);      // 0.78 山上：沒被燈照到的樹葉飄起來就淡掉，不然天空前面都是黑點
    float rpOut = h5 >= keep ? 0.0 : rp;                                     // 太暗而不留的交給像素那邊丟掉：位置就不必等顏色算完（手機上位置和顏色是分開算的）
    float rw = (rp + 0.5) * dist / pxk1;
#ifdef QUAD
    vec2 q = Corner();
    vec3 w = pc + (uCamR * q.x + uCamU * q.y) * rw + toCam * (0.03 + dist * 0.004 + rw);
#else
    vec3 w = pc + toCam * (0.03 + dist * 0.004 + rw);
#endif
    Ld = normalize(Ld);
    gl_Position = uVP * vec4(w, 1.0);
#ifdef QUAD
    vQ = vec3(q, rpOut);
#else
    float hp1 = rw * pxk1 / gl_Position.w;                                   // 方塊的半邊（像素）
    vP = vec4((gl_Position.xy / gl_Position.w * 0.5 + 0.5) * uScreen, 1.0 / hp1, rpOut);
    gl_PointSize = 2.0 * hp1; gl_Position.xy *= uGuard;
#endif
    // 調色在這裡做完：正常、暗面、亮面各調一次（明暗＝P3_AMB＋P3_DIF × 受光，中間剛好是 1）
    float fg = _DzLens > 0.5 ? 1.0 - exp(-dist * _DzStreetFog.a) : 0.0, sh = sat((rp - 1.3) / 2.2), ws = _DzP3c.x * (1.0 - 0.85 * winOn);
    isWin += isLp;                                                           // 自己發光的，照亮窗的方式調色
    vec3 t1 = Tone(c, isWin, tn);
    vC = vec4(mix(t1, _DzStreetFog.rgb, fg), sh);
    if (sh > 0.0)
    {
        vec3 t0 = Tone(c * (1.0 + ws * (_DzP3c.y - 1.0)), isWin, tn), t2 = Tone(c * (1.0 + ws * (_DzP3c.y + _DzP3c.z - 1.0)), isWin, tn);
        vA = (t2 - t0) * 0.5 * (1.0 - fg); vB = ((t2 + t0) * 0.5 - t1) * (1.0 - fg);
    }
    vL = vec4(dot(Ld, uCamR), dot(Ld, uCamU), dot(Ld, toCam), (rp + 0.5) / max(rp, 1e-3));
}`;
export const P9_FS = HEAD + ST + `
#ifdef QUAD
in vec3 vQ;
#else
in vec4 vP;
#endif
in mediump vec4 vC; in mediump vec3 vA, vB; in mediump vec4 vL;
out vec4 oC;
void main()
{
#ifdef QUAD
    mediump vec2 q = vQ.xy; mediump float rp = vQ.z;
#else
    mediump vec2 q = (gl_FragCoord.xy - vP.xy) * vP.z; mediump float rp = vP.w;
#endif
    mediump float d = dot(q, q), il = inversesqrt(max(d, 1e-4)), l = d * il, kk = min(rp * 2.0, 1.0);
    mediump float cov = sat((rp + 0.5) * (1.0 - l)) * kk * kk;               // 實心圓、邊緣一個像素（很小的粒子照比例變淡）
    if (cov < 0.06) discard;
    mediump vec3 c = vC.rgb;
    if (vC.a > 0.0)
    {
        mediump float r = l * vL.w, u = vC.a * (2.0 * sat(dot(vec3(q * min(vL.w, il), sqrt(sat(1.0 - r * r))), vL.xyz)) - 1.0);
        c += u * (vA + u * vB);
    }
    oC = vec4(c, _DzSkyFade * cov * mix(1.0, sat(max(c.r, max(c.g, c.b)) * 3.0), _DzDay));
}`;

// ---------------------------------------------------------------- 第 8 道：房子＋地面的實體（0.72：只寫深度，不算顏色；一粒一粒的洞跟以前一樣）
//   0.86 走進來時一粒一粒地出現、走路時在人走的那條路上開洞（光點讓開多少就開多大）；以前每個像素還多算一個 20 公分一格的雜點和遠近，看不到的東西，不算了
export const P8_VS = HEAD + ST + `
layout(location = 0) in vec3 aV;
out vec4 vQ;                                                                 // 離走的那條線（往哪邊、多遠）、沿著那條線前面幾公尺
void main() { vec3 w = aV + uObj, r = w - uCamPos, a = _DzFxV.xyz / max(length(_DzFxV.xyz), 1e-4); float al = dot(r, a); vQ = vec4(r - a * al, al); gl_Position = uVP * vec4(w, 1.0); }`;
export const SOLID_VS = `#version 300 es
precision highp float; layout(location = 0) in vec3 aV; uniform vec3 uObj; uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aV + uObj, 1.0); }`;
export const SOLID_FS = `#version 300 es
precision mediump float; out vec4 oC; void main() { oC = vec4(0.0); }`;
export const P8_FS = HEAD + ST + `
in vec4 vQ;
out vec4 oC;
void main()
{
    if (_DzFx.x > 0.0 && 1.0 - ss(0.0, 0.7, _DzFx.x) * 1.02 - fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) < 0.0) discard;
    float wsp = length(_DzFxV.xyz); if (wsp > 1e-3) { float r = 2.2 * wsp * (1.0 - ss(4.0, 14.0, vQ.w)) * (1.0 - ss(_DzFxV.w - 1.0, _DzFxV.w + 0.01, vQ.w)); if (dot(vQ.xyz, vQ.xyz) < r * r && vQ.y > -1.0) discard; }
    oC = vec4(0.0);
}`;

// ---------------------------------------------------------------- 鋪滿畫面的三角形
export const FS_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// ---------------------------------------------------------------- 天空（DzSky.shader 第 0 道，相機式畫法、NASA 銀河原圖＋曝光）
// 天空。0.74 平滑的部分（城市光、天光的漸層）先用 1/8 大小算在一張小圖上（SKY_LOW_FS），原尺寸只算星星、地平線和調色；畫面一樣，手機省一半以上
//   不能畫半精度小圖的裝置用 SKY_FS：全部照原尺寸算
const SKY_COM = `uniform mat3 _DzSkyM;
uniform float _DzSkySqm, _DzSkyK, _DzSkyCity, _DzSkyFade;
uniform vec4 _DzSkyDome, _DzSkyCityTint;
uniform sampler2D _DzSkyMW;
uniform float _DzExp, _DzBlack, _DzSkyStarsK;
uniform sampler2D _DzSkyLocal; uniform float _DzSkyLocalK;
uniform vec4 _DzGlare;
uniform vec3 uCamR, uCamU, uCamF; uniform vec2 uTan;
float Dome(vec3 w)
{
    float az = atan(w.x, w.z), da = az - _DzSkyDome.x;
    da = atan(sin(da), cos(da));
    return _DzSkyDome.y * 1.3 * exp(-da * da / 0.5) * pow(1.0 - sat(w.y), 5.0);
}
float SqmAt(vec3 w) { return _DzSkySqm - (0.4 + 1.4 * _DzSkyCity) * pow(1.0 - sat(w.y), 3.0) - Dome(w); }
vec3 Tone(vec3 x) { return x * (1.0 + x / 16.0) / (1.0 + x); }
vec3 SkyClear(vec3 w)
{
    float hz = 1.0 - sat(w.y), h3 = hz * hz * hz;
    float L = pow(10.0, -0.4 * (SqmAt(w) - 22.0));
    float Ln = pow(10.0, -0.4 * (21.2 - 0.48 * h3 - 22.0));
    float art = sat(1.0 - Ln / max(L, 1e-3));
    vec3 dark = mix(vec3(0.70, 1.00, 1.75), vec3(0.86, 1.02, 1.36), h3);
    vec3 city = mix(vec3(1.16, 0.98, 0.84), vec3(1.36, 0.94, 0.60), hz * hz) * _DzSkyCityTint.rgb;
    vec3 loc = vec3(0.0);
    if (_DzSkyLocalK > 0.0)
    {
        vec2 uvG = vec2(atan(w.x, w.z) / 6.2831853, pow(asin(sat(w.y)) / 1.5707963, 0.66667));
        loc = textureLod(_DzSkyLocal, uvG, 0.0).rgb * _DzSkyLocalK * mix(vec3(1.16, 0.98, 0.84), vec3(1.36, 0.94, 0.60), hz * hz);
    }
    return mix(dark, city, art) * max(L - _DzBlack, 0.25) + loc + _DzGlare.rgb * mix(1.0, 0.4, sat(w.y));
}
`;
// 0.78 遠方的天際線：_DzSkyEdge＝每個方向（仰角的 sin）r 天空從哪裡開始，比它低的地方是暗的山，不是天空；g 近的坡和樹有多高，它前面沒有遠處的霧光
//      _DzSkyPh＝(照片的方位, 0, 0, 1)：站在山路的照片站位時，照片裡是天空的地方才畫天空（_DzSkyPhM＝street.js 的 PanoSky）
const SKY_EDGE = `uniform sampler2D _DzSkyEdge, _DzSkyPhM; uniform float _DzSkyEdgeK; uniform vec4 _DzSkyPh;
float PhSky(vec3 d)      // 1＝天空。樹的邊緣散成一顆一顆的暗點：點照方向排（約 0.24 度一格），轉頭的時候跟著景走
{
    const float C = 0.0042; float el = asin(clamp(d.y, -1.0, 1.0)), az = fract((atan(d.x, d.z) - _DzSkyPh.x) / 6.2831853 + 0.5), j = floor(el / C), n = max(floor(6.2831853 * cos((j + 0.5) * C) / C), 1.0), a = az * n + fract(j * 0.618034), k = floor(a);
    uint s = uint(int(j) + 4096) * 73856093u ^ uint(int(k)) * 19349663u; s = (s ^ (s >> 16)) * 2246822507u; s = (s ^ (s >> 13)) * 3266489909u; s ^= s >> 16;
    vec4 h = vec4(s & 255u, (s >> 8) & 255u, (s >> 16) & 255u, s >> 24) / 255.0;
    float V = textureLod(_DzSkyPhM, vec2((k + 0.5 - fract(j * 0.618034)) / n, 0.5 + (j + 0.5) * C / 3.1415927), 0.0).r, B = textureLod(_DzSkyPhM, vec2(az, 0.5 + el / 3.1415927), 0.0).r, r = 0.20 + 0.24 * h.z;
    vec2 p = vec2(a - k, el / C - j) - 0.5 - (h.xy - 0.5) * (0.96 - 2.0 * r);
    return ss(0.02, 0.36, B) * (1.0 - step(V, 0.06 + 0.58 * h.w) * (1.0 - ss(r - 0.12, r + 0.12, length(p))));
}
`;
const SKY_END = `
    float sa = d.y, nE = -9.0, vis;
    if (_DzSkyPh.w > 0.5) { vis = PhSky(d); nE = 9.0; }
    else
    {
        if (sa < _DzSkyEdgeK) { vec2 E = textureLod(_DzSkyEdge, vec2(atan(d.z, d.x) / 6.2831853, 0.5), 0.0).rg; sa -= E.r; nE = E.g; }
        vis = ss(-0.004, 0.006, sa);
    }
    vec3 rad = vec3(0.0);
    if (vis > 0.0)
    {
        float x3 = sat(sa * 3.0);
        rad = S + textureLod(_DzSkyMW, vec2(fract(atan(e.y, e.x) / 6.2831853), asin(clamp(e.z, -1.0, 1.0)) / 3.1415927 + 0.5), 0.0).rgb * (_DzSkyStarsK * x3 * sqrt(x3));   // NASA 的圖照原樣加進來；全關燈時畫面＝NASA 原圖
        rad *= vis;
    }
    float gL = 1.0 - vis;
    if (gL > 0.0) rad += gL * (S * (0.32 * exp(min(d.y, 0.0) * 22.0) * ss(nE - 0.012, nE + 0.012, d.y)) + vec3(0.20, 0.20, 0.24));       // 地平線以下：S 就是地平線的亮度（SkyClear 只看高度大於 0 的部分）
    vec3 col = Tone(rad * _DzExp);
    float dz = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col = max(col + dz * 0.0025 * (0.3 + 4.0 * sqrt(col)), 0.0);
    oC = vec4(col, _DzSkyFade);
}`;
const SKY_DIR = `
in vec2 vUV; out vec4 oC;
vec3 Dir() { vec2 ndc = vUV * 2.0 - 1.0; return normalize(uCamF + uCamR * (ndc.x * uTan.x) + uCamU * (ndc.y * uTan.y)); }
`;
export const SKY_LOW_FS = HEAD + SKY_COM + SKY_DIR + `void main() { oC = vec4(SkyClear(Dir()), 1.0); }`;
export const SKY_FS = HEAD + SKY_COM + SKY_EDGE + SKY_DIR + `void main() { vec3 d = Dir(), e = transpose(_DzSkyM) * d, S = SkyClear(d);` + SKY_END;
export const SKY_FAST_VS = `#version 300 es
precision highp float;
uniform vec3 uCamR, uCamU, uCamF; uniform vec2 uTan; uniform mat3 _DzSkyM;
out vec2 vUV; out vec3 vD, vE;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)), n = p * 2.0 - 1.0; vUV = p; vD = uCamF + uCamR * (n.x * uTan.x) + uCamU * (n.y * uTan.y); vE = transpose(_DzSkyM) * vD; gl_Position = vec4(n, 0.0, 1.0); }`;
export const SKY_FAST_FS = HEAD + SKY_EDGE + `
in vec2 vUV; in vec3 vD, vE; out vec4 oC;
uniform float _DzSkyFade, _DzExp, _DzSkyStarsK; uniform sampler2D _DzSkyMW, uSkyLow;
vec3 Tone(vec3 x) { return x * (1.0 + x / 16.0) / (1.0 + x); }
void main() { float il = inversesqrt(dot(vD, vD)); vec3 d = vD * il, e = vE * il, S = textureLod(uSkyLow, vUV, 0.0).rgb;` + SKY_END;
// 送上螢幕。LENS＝街景、天空：鏡頭的薄霧、暗角、顆粒一起做（0.74 以前是另外鋪一層；顆粒用一張 256×256 的亂數圖，每 1/24 秒換位置）
const PRESENT = `
in vec2 vUV; out vec4 oC;
uniform sampler2D uTex;
#ifdef LENS
uniform sampler2D uNoise;
uniform vec4 _DzVeil, _DzLensK; uniform float _DzSkyFade; uniform vec2 uGrain;
#endif
void main()
{
    vec3 c = max(texture(uTex, vUV).rgb, 0.0);
#ifdef LENS
    vec2 q = (vUV - 0.5) * 2.0;
    float r2 = dot(q, q) * 0.5, vig = 1.0 - _DzLensK.x * r2 * (0.6 + 0.4 * r2);
    vec3 n = texelFetch(uNoise, (ivec2(gl_FragCoord.xy) + ivec2(uGrain)) & 255, 0).rgb;
    float m = (n.x + n.y + n.z) / 3.0;
    vec3 nc = mix(vec3(m), n, 0.35), ad = _DzVeil.rgb * vig + _DzLensK.y * nc * nc;
    float a = (1.0 - _DzVeil.a) * vig * (1.0 - _DzLensK.z * (1.0 - m) * 2.0);
    c = ad * _DzSkyFade + c * mix(1.0, sat(a), _DzSkyFade);
#endif
    vec3 lo = c * 12.92, hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
    oC = vec4(mix(lo, hi, step(vec3(0.0031308), c)), 1.0);
}`;
// 換畫面的淡入淡出：uTex＝上一個畫面，蓋在新的上面、越來越透明（uA）。uM＝現在螢幕上的一點 → 在那張的哪裡（手機轉多少就移多少），那張外面的接著鏡射一小段、很快淡掉（不會拉出一條一條的線）；uL＝1 是相機畫面，要換成顯示用的顏色
export const OVER_FS = HEAD + `
in vec2 vUV; out vec4 oC; uniform sampler2D uTex; uniform mat3 uM; uniform float uA, uL;
void main()
{
    vec3 q = uM * vec3(vUV * 2.0 - 1.0, 1.0); vec2 p = q.xy / max(q.z, 1e-3), o = max(abs(p) - 1.0, 0.0); vec3 c = textureLod(uTex, p * 0.5 + 0.5, 0.0).rgb;
    if (uL > 0.5) c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
    oC = vec4(c, q.z > 0.0 ? uA * (1.0 - smoothstep(0.0, 0.3, max(o.x, o.y))) : 0.0);
}`;
export const PRESENT_FS = HEAD + PRESENT, LENS_FS = HEAD + '#define LENS\n' + PRESENT;
