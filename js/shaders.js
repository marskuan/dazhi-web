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
uniform float _DzDensity, _DzBright, _DzTemp, _DzHue, _DzSat, _DzSkyFade, _DzWalkFade;
uniform vec4 _DzStColHome, _DzStColShop, _DzStColTower;
uniform vec4 _DzStreetAmb, _DzStreetK, _DzStreetK2, _DzStreetSolid, _DzStreetGS;
uniform float _DzLens;
uniform vec4 _DzStreetFog, _DzStreetLens, _DzStreetWin;
uniform sampler2D _DzLm0, _DzLm1;
uniform vec4 _DzLmK, _DzLmBin, _DzLmLampCol, _DzLmWinCol;
uniform vec4 _DzCw[24];
uniform vec4 _DzCw2[24];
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
vec3 gGp; vec3 gLamp; vec3 gWin; float gPulse; float gRip; float gEnv;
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
vec3 Grade(vec3 c) { return GradeP(c, gGp); }
void CwSet(float dist)
{
    gGp = vec3(_DzTemp, _DzHue, _DzSat); gLamp = _DzLmLampCol.rgb; gWin = _DzLmWinCol.rgb; gPulse = 0.0; gRip = 0.0; gEnv = 0.0;
    if (_DzCwK.x > 0.5)
    {
        float f = clamp(_DzCwK.w * (1.0 - exp(-dist / 45.0)) * _DzCwK.y, 0.0, 22.99), i0 = floor(f);
        vec4 h = mix(_DzCw[int(i0)], _DzCw[int(i0) + 1], f - i0);
        gGp = h.xyz; gPulse = h.w;
        vec4 h2 = mix(_DzCw2[int(i0)], _DzCw2[int(i0) + 1], f - i0);
        gRip = h2.x; gEnv = h2.y;
        gLamp = GradeP(_DzLmLampCol0.rgb, gGp); gWin = GradeP(_DzLmWinCol0.rgb, gGp);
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
float Spike(vec2 q, vec2 d)
{
    float al = abs(dot(q, d)), pe = abs(dot(q, vec2(-d.y, d.x)));
    return exp(-pe * pe * 900.0 / (1.0 + al * 6.0)) * exp(-al * 2.2);
}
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
    if (!(type < 3.5 || isWin > 0.5)) return;
    float isGS = step(2.5, type) * (1.0 - isWin);
    vec3 ov = aV;
    vec3 hp = ov + gCopy * vec3(17.31, 5.73, 11.17);
    if (gCopy > 0.5)
    {
        float j1 = fract(sin(dot(hp, vec3(27.619, 57.583, 13.771))) * 35114.2371), j2 = fract(sin(dot(hp, vec3(71.137, 23.917, 49.311))) * 18732.9173);
        ov += (aA * (j1 * 2.0 - 1.0) + aB * (j2 * 2.0 - 1.0)) * 1.7;
    }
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
    vec3 wc = ov + uObj;
    float d0 = max(length(wc - uCamPos), 0.05);
    CwSet(d0);
    float ek = floor(aE.w * 0.5 + 1e-3), ew = aE.w - 2.0 * ek, edge = ek / 15.0;
    // ---- 密度 ----
    float sc = uScreen.y / 1080.0;
    float pxk1 = uScreen.y * 0.5 * abs(uP11);
    float r0 = _DzP3.x * (0.7 + 0.6 * h3);
    float dLod = _DzP3.x * pxk1 / _DzP3.z;
    float rhoT = _DzP3.y * min(1.0, dLod * dLod / (d0 * d0));
    rhoT *= mix(_DzP3d.y, 1.0, ss(1.5, 12.0, d0));
    float spE = clamp(max(length(aV), 0.35) * _DzP3.w, 0.04, 12.0);
    float kr = mix(rhoT * spE * spE / _DzP3b.x, 1.0, isGS);
    if (h5 >= min(kr, 1.0) * _DzPt.y * max(_DzPt.w, 1.0) * (gCopy > 0.5 ? gCopyA : 1.0)) return;      // 再亮也不會留的，先不用算
    float gW = sat((1.0 - _DzWalkFade) * 1.6 - 0.6 * h1);
    if (gW > 0.995) return;
    float grow = sqrt(clamp(kr, 1.0, _DzP3b.y)), growF = sqrt(clamp(kr, 1.0, max(_DzP3d.x, 1.0)));
    // ---- 位置（消融）----
    float t = _DzFx.y;
    float tb = _DzLook.w;
    float farK = ss(45.0, 200.0, d0);
    float wsp = length(_DzFxV.xyz);
    float wave = sin(ov.x * 0.160 + ov.z * 0.070 + t * 0.31) + sin(ov.z * 0.210 - ov.y * 0.170 - t * 0.23 + 1.3) + sin(ov.x * 0.060 - ov.z * 0.090 + ov.y * 0.110 + t * 0.17 + 4.1)
               + 0.45 * (sin(ov.x * 0.83 + ov.y * 0.61 + t * 0.37) + sin(ov.z * 0.74 - ov.x * 0.52 - t * 0.29 + 2.0));
    float wv = ss(0.5, 1.9, wave) * _DzP3c.w;
    float loose = sat((_DzP3b.z + mix(0.55, 1.1, sat(tb)) * wv + 0.4 * farK + 0.25 * wsp + 0.30 * gEnv - _DzLook2.y * edge - aH.y) * 8.0);
    float dl = 0.38 * h1 + 0.17 * sat(d0 / 120.0);
    float Dt = ss(dl, dl + 0.45, _DzFx.x);
    vec3 rnd = vec3(h1, h3, fract(h3 * 13.7 + h1 * 7.1)) * 2.0 - 1.0;
    float ph = fract(t / mix(6.0, 14.0, h2) + h1);
    float life = ss(0.0, 0.08, ph) * (1.0 - ss(0.40, 1.0, ph));
    vec3 wind = vec3(cos(t * 0.045 + 0.8), 0.0, sin(t * 0.045 + 0.8));
    float dk = 0.6 + d0 * 0.015;
    float LA = ph * sqrt(ph) * mix(1.5, 7.5, aH.x) * dk * loose;
    float LE = mix(2.5, 11.0, h3) * Dt * dk;
    float LW = gW * gW * mix(3.0, 9.0, h3) * dk;
    float Lt = LA + LE + LW;
    vec3 drift = nrm * 0.30 + vec3(0.0, 0.38, 0.0) + wind * 0.35 + rnd * 0.22;
    // ---- 看不到的到這裡就停 ----
    //   每一張畫面只看得到不到一成的粒子。這裡用「這一顆最遠可能飄到哪」跟畫面四個邊比，怎麼飄都進不來才跳過 → 畫面跟全部算完一模一樣
    //   亂流每個方向最多 1.55 × 0.85 × tb、長度最多 2.2817 × tb；走三步，第一步可能被牆面擋回來改方向
    float far = length(drift) + 2.2817 * tb;
    float ckb = 0.5 + d0 * 0.03, sm = 0.0516 + 0.0312 * d0 + ckb * (0.546 * gPulse + 0.224 * abs(gRip) + 0.483 * gEnv);
    float rad = (_DzP3b.w + 0.5) * 1.2 / pxk1;                               // 一顆最大有多大（離鏡頭 1 公尺時）
    vec4 l1 = vec4(uPl[0].w, uPl[1].w, uPl[2].w, uPl[3].w);
    vec4 reach = Lt * ((Edges(drift) + 1.3175 * tb * l1) * (2.0 / 3.0) + far / 3.0) + sm + rad * (d0 + Lt * far + sm);
    if (any(lessThan(Edges(wc - uCamPos) + reach, vec4(0.0)))) return;
    vec3 P = ov;
    if (Lt > 0.003)
    {
        float st = Lt / 3.0; vec3 cp = vec3(0.37, 0.61, 0.23) * gCopy;
        vec3 v1 = Turb(P + cp, t) * (0.85 * tb) + drift;
        v1 -= nrm * (2.0 * min(dot(v1, nrm), 0.0));
        P += v1 * st;
        P += (Turb(P + cp, t) * (0.85 * tb) + drift) * st;
        P += (Turb(P + cp, t) * (0.85 * tb) + drift) * st;
    }
    vec3 sp = ov * 0.05 + gCopy * 0.37;
    vec3 flow = vec3(sin(sp.y * 1.7 + sp.z * 1.3 + t * 0.35), sin(sp.z * 1.9 + sp.x * 1.1 + t * 0.29 + 1.7), sin(sp.x * 1.5 + sp.y * 2.3 + t * 0.41 + 3.9));
    vec3 shim = vec3(sin(hp.y * 0.83 + t * 0.9 + h1 * 6.2832), sin(hp.z * 0.71 + t * 0.7 + h2 * 6.2832), sin(hp.x * 0.77 + t * 0.8 + h3 * 6.2832));
    vec3 pc = wc + nrm * r0 + (P - ov) + flow * (0.016 + 0.012 * d0) + shim * (0.010 + 0.006 * d0);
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
    PlanAt(wc);
    float bright = max(_DzBright, 0.0);
    float winOn = isWin * step(aE.w, _DzStreetWin.w) * step(1e-3, bright);
    vec3 c; vec3 Ld = nrm;
    if (isGS > 0.5)
    {
        vec3 L = aE.x * Grade(_DzStColHome.rgb) + aE.y * Grade(_DzStColShop.rgb) + aE.z * Grade(_DzStColTower.rgb);
        L *= bright * max(_DzDensity, 0.0) / 0.8 * _DzStreetK.x;
        c = aC.rgb * (L * _DzStreetGS.x + _DzStreetAmb.rgb * _DzStreetGS.y);
    }
    else if (isWin > 0.5)
    {
        float kf = aE.x > 1.5 ? 1.5 : (aE.x > 0.5 ? 2.5 : 1.0);
        vec3 em = PlanEm(Grade(KindCol(aE.x))) * aC.rgb * (aE.y * kf * _DzStreetWin.x);
        c = mix(vec3(0.030, 0.036, 0.048) * (_DzStreetAmb.rgb * (0.6 + aE.z)), em, winOn);
    }
    else
    {
        vec3 part, LrU;
        vec3 gpR = vec3(gGp.x, gGp.y, max(gGp.z, 1.0));
        vec3 lampR = _DzLmLampCol0.rgb, winR = _DzLmWinCol0.rgb;
        if (abs(gpR.x) + abs(gpR.y) * 0.01 + (gpR.z - 1.0) > 1e-3) { lampR = GradeP(lampR, gpR); winR = GradeP(winR, gpR); }
        vec3 Lrgb = LmParts(aE.xy, 0.7 + 0.6 * ew, lampR, winR, part, LrU);
        tn = vec4(clamp((LrU + 1e-4) / (Lrgb + 1e-4), 0.0, 3.0), sat(gGp.z));
        c = alb * Lrgb * ((1.0 + _DzLook2.x * edge) * mix(1.0, 0.6, sat(_DzLook.y)));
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
    c *= _DzBody.z * (0.7 + 0.6 * h2);
    vec3 tm = 1.0 - exp(-c);
    float mx0 = max(tm.r, max(tm.g, tm.b));
    c *= 1.0 + 2.6 * gPulse + 1.0 * max(gRip, 0.0);   // 0.53：1.2／0.5 → 2.6／1.0
    float keep = min(kr, 1.0) * _DzPt.y * mix(_DzPt.w, 1.0, ss(0.004, 0.12, mx0)) * (gCopy > 0.5 ? gCopyA : 1.0);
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
    oC = vec4(c, _DzSkyFade * cov);
}`;

// ---------------------------------------------------------------- 第 0 道：燈芯、光暈（粒子畫完之後單獨畫；只加亮）
export const P0_VS = HEAD + ST + ST_ATTR + `
out vec2 vQ; out vec4 vCol; out vec4 vX;
void main()
{
    gl_Position = vec4(0.0, 0.0, 0.0, 1.0); vQ = vec2(0.0); vCol = vec4(0.0); vX = vec4(0.0);
    float type = floor(aC.a * 255.0 + 0.5);
    if (!(type > 3.5 && type < 5.5)) return;                 // 這裡只畫燈芯（4）和光暈（5）；往上竄的光（6）相機式畫法不畫、亮窗的柔光（8）實心粒子不畫
    vec2 q = Corner();
    vec3 wc = aV + uObj;
    vec3 V = wc - uCamPos;
    float dist = max(length(V), 0.05);
    CwSet(dist); PlanAt(wc);
    // 0.71 色彩波紋：波經過時街燈跟旁邊的粒子一起晃一下、鼓起來、亮一下（原本只有顏色跟著變）
    if (gPulse + abs(gRip) > 0.001)
    {
        vec3 ow = V; ow.y = 0.0; float ck = 0.5 + dist * 0.03;
        wc += (ow / max(length(ow), 1e-3) * 0.5 + vec3(0.0, 0.3, 0.0)) * (gPulse * 0.27 * ck) + vec3(0.0, 0.8, 0.0) * (gRip * 0.16 * ck);
        V = wc - uCamPos; dist = max(length(V), 0.05);
    }
    vec3 toCam = -V / dist;
    float pxk = uScreen.y * 0.5 * abs(uP11) / dist;
    float bright = max(_DzBright, 0.0);
    float rk = fract(sin(aE.w * 78.233 + 3.1) * 24634.6345);
    vec4 x = vec4(type, 0.0, 0.0, 0.0);
    float halo = step(4.5, type);
    float sig = aA.x * (1.0 + 0.45 * gRip + 0.25 * gPulse);
    float spx = sig * pxk;
    float s2 = max(spx, mix(0.9, 2.2, halo)) / max(spx, 1e-4);
    float vis = _DzLens > 0.5 ? step(1e-3, _DzDensity) : step(rk, _DzDensity);
    float app = sat(bright * aE.y * 324.0 / (dist * dist));
    float gpx = _DzStreetLens.z * (uScreen.y / 1080.0) * sqrt(app);
    float s3 = (_DzLens > 0.5 && halo > 0.5) ? max(spx * s2, gpx) / max(spx, 1e-4) : s2;
    vec3 w = wc + (uCamR * q.x + uCamU * q.y) * (sig * s3 * 2.0 * vis) + toCam * 0.4;
    vec3 lc0 = PlanLamp(Grade(KindCol(aE.x))) * aE.y * bright * (_DzLens > 0.5 ? max(_DzDensity, 0.0) / 0.8 : 1.0) * (1.0 + 2.6 * gPulse + 1.0 * max(gRip, 0.0));
    float fxK = 1.0 - ss(0.0, 0.5, _DzFx.x) * mix(0.6, 1.0, halo);
    vec3 lc = lc0 * mix(_DzStreetK.y, _DzStreetK.z, halo) / (s2 * s2) * fxK;
    x.y = halo * sat((spx * s2 - 7.0) / 10.0);
    x.z = s3 / s2;
    x.w = (_DzLens > 0.5 && halo > 0.5) ? app * vis * fxK : 0.0;
    gl_Position = uVP * vec4(w, 1.0);
    vQ = q * 2.0; vCol = vec4(lc, 0.0); vX = x;
}`;
export const P0_FS = HEAD + ST + `
in vec2 vQ; in vec4 vCol; in vec4 vX;
out vec4 oC;
void main()
{
    vec2 q0 = vQ * vX.z;
    float r = length(q0) * 0.5;
    float g = sat((exp(-0.5 * dot(q0, q0)) - 0.1353) / 0.8647);
    float bk = ss(1.0, 0.86, r) * (0.55 + 0.45 * ss(0.5, 0.95, r));
    g = mix(g, bk * 0.45, vX.y);
    vec3 c = vCol.rgb * g;
    if (vX.w > 0.0)
    {
        float d2 = dot(vQ, vQ), rr = sqrt(d2) * 0.5;
        float win = ss(1.0, 0.55, rr);
        float au = 0.06 / (0.06 + d2 * d2 * 0.25 + d2 * 0.5);
        float sp = Spike(vQ, vec2(0.9659, 0.2588)) + Spike(vQ, vec2(0.2588, 0.9659)) + Spike(vQ, vec2(-0.7071, 0.7071));
        vec3 kc = vCol.rgb / max(dot(vCol.rgb, vec3(0.333)), 1e-5);
        c += kc * vX.w * (_DzStreetLens.x * au + _DzStreetLens.y * sp * ss(0.25, 0.8, vX.w)) * win;
    }
    oC = vec4(c * _DzSkyFade, 0.0);
}`;

// ---------------------------------------------------------------- 第 8 道：房子＋地面的實體（寫深度；消融時一粒一粒蝕掉）
export const P8_VS = HEAD + ST + `
layout(location = 0) in vec3 aV;
layout(location = 1) in vec4 aC;
layout(location = 2) in vec2 aUV;
out vec3 vWp; out vec4 vCol; out vec2 vUV; out vec3 vOp;
void main()
{
    vWp = aV + uObj;
    gl_Position = uVP * vec4(vWp, 1.0);
    vCol = aC; vUV = aUV; vOp = aV;
}`;
export const P8_FS = HEAD + ST + `
in vec3 vWp; in vec4 vCol; in vec2 vUV; in vec3 vOp;
out vec4 oC;
void main()
{
    float ign = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    vec3 cell = floor(vOp * 5.0);
    float cn = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    vec3 V = vWp - uCamPos;
    CwSet(length(V)); PlanAt(vWp);
    float hole = sat(_DzFx.z) * (0.10 + 0.55 * ss(45.0, 200.0, length(V)));
    if (1.0 - max(ss(0.0, 0.7, _DzFx.x), hole) * 1.02 - (ign * 0.70 + cn * 0.29) < 0.0) discard;
    vec3 n = normalize(cross(dFdx(vWp), dFdy(vWp)));
    if (dot(n, V) > 0.0) n = -n;
    float shade = 0.15 + 0.65 * max(dot(n, KEYDIR), 0.0) + 0.30 * max(n.y, 0.0);
    float roof = mix(1.0, 0.68, step(0.7, n.y) * vCol.a);
    vec3 c = vCol.rgb * roof * LmLight(vUV, 0.7 + 0.6 * shade) * _DzStreetWin.y;
    c = 1.0 - exp(-c);
    c = mix(c, _DzStreetFog.rgb, 1.0 - exp(-length(V) * _DzStreetFog.a));
    oC = vec4(c * _DzBody.x, _DzSkyFade * _DzBody.y);
}`;

// ---------------------------------------------------------------- 鋪滿畫面的三角形
export const FS_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// ---------------------------------------------------------------- 天空（DzSky.shader 第 0 道，相機式畫法、NASA 銀河原圖＋曝光）
export const SKY_FS = HEAD + `
in vec2 vUV; out vec4 oC;
uniform mat3 _DzSkyM;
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
void main()
{
    vec2 ndc = vUV * 2.0 - 1.0;
    vec3 d = normalize(uCamF + uCamR * (ndc.x * uTan.x) + uCamU * (ndc.y * uTan.y));
    float sa = d.y;
    vec3 rad = vec3(0.0);
    if (sa >= -0.004)
    {
        rad = SkyClear(d);
        vec3 eqL = transpose(_DzSkyM) * d;
        vec2 uvL = vec2(fract(atan(eqL.y, eqL.x) / 6.2831853), asin(clamp(eqL.z, -1.0, 1.0)) / 3.1415927 + 0.5);
        vec4 mwL = textureLod(_DzSkyMW, uvL, 0.0);
        float extL = pow(sat(sa * 3.0), 1.5);
        rad += mwL.rgb * (_DzSkyStarsK * extL);                       // NASA 的圖照原樣加進來；全關燈時畫面＝NASA 原圖
        rad *= ss(-0.004, 0.006, sa);
    }
    float gL = 1.0 - ss(-0.004, 0.006, sa);
    rad += gL * (SkyClear(vec3(d.x, 0.0, d.z)) * 0.32 * exp(min(sa, 0.0) * 22.0) + vec3(0.20, 0.20, 0.24));
    vec3 col = Tone(rad * _DzExp);
    float dz = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col = max(col + dz * 0.0025 * (0.3 + 4.0 * sqrt(col)), 0.0);
    oC = vec4(col, _DzSkyFade);
}`;

// ---------------------------------------------------------------- 鏡頭（DzSky.shader 第 7 道）：畫面＝原本 × a ＋ rgb
export const LENS_FS = HEAD + `
in vec2 vUV; out vec4 oC;
uniform vec4 _DzVeil, _DzLensK; uniform float _DzSkyFade; uniform vec2 uScreen;
float Hs(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main()
{
    vec2 q = (vUV - 0.5) * 2.0;
    float r2 = dot(q, q) * 0.5;
    float vig = 1.0 - _DzLensK.x * r2 * (0.6 + 0.4 * r2);
    vec2 sp = floor(vUV * uScreen);
    float t = floor(_DzLensK.w * 24.0);
    vec3 n = vec3(Hs(sp + t * 17.13), Hs(sp * 1.37 + t * 7.7 + 31.7), Hs(sp * 0.73 + t * 3.1 + 91.3));
    float m = (n.x + n.y + n.z) / 3.0;
    vec3 nc = mix(vec3(m), n, 0.35);
    vec3 add = _DzVeil.rgb * vig + _DzLensK.y * nc * nc;
    float a = (1.0 - _DzVeil.a) * vig * (1.0 - _DzLensK.z * (1.0 - m) * 2.0);
    oC = vec4(add * _DzSkyFade, mix(1.0, sat(a), _DzSkyFade));
}`;

// ---------------------------------------------------------------- 送上螢幕：線性亮度 → sRGB（Unity 的線性色彩空間是寫進畫面時自動轉，這裡自己轉）
export const PRESENT_FS = HEAD + `
in vec2 vUV; out vec4 oC;
uniform sampler2D uTex;
void main()
{
    vec3 c = max(texture(uTex, vUV).rgb, 0.0);
    vec3 lo = c * 12.92, hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
    oC = vec4(mix(lo, hi, step(vec3(0.0031308), c)), 1.0);
}`;
