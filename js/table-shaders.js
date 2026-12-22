// 桌上模型光點的著色器：Unity 版 DzSplatCore.cginc＋DzSplat／DzSplatGlow／DzLines／DzDepthOnly／DzGlowBlur 逐行搬成 GLSL ES 3.00
//   參數名稱跟 Unity 版一樣（_Dz…），由 sky.js 的 U 提供；相機和這次繪製專用的是 uVP／uCam…／uObjToWorld／uTime
//   跟 Unity 版不同的地方：
//     1. 每顆光點原本是 4 個頂點的方片（UV0＝角 0/1），這裡改成「一筆資料畫 4 個角」（instancing），角由 gl_VertexID 算
//     2. 方片朝向鏡頭：原本在相機座標加 pv.xy += c*hs，這裡在世界座標加 uCamR*c.x*hs＋uCamU*c.y*hs 再乘 uVP（同一件事）
//     3. _Time.y → uTime；unity_ObjectToWorld → uObjToWorld；_WorldSpaceCameraPos → uCamPos
//     4. HLSL 的 smoothstep → ss()（跟 shaders.js 一樣）；sincos 拆成 sin、cos；atan2 → atan(y, x)
//   數字一個都沒改
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
float sat(float x) { return clamp(x, 0.0, 1.0); }
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
`;

// ---------------------------------------------------------------- DzSplatCore.cginc（頂點程式；DZ_GLOW＝柔焦層、DZ_LINE＝線條）
//   物件空間單位＝實體公尺；x 東、y 上、z 北。真實 1 m＝_DzMeter（1/2500）實體 m
//   aUV1＝(段 0–3, phase)　aUV2＝流向 (E, N)　aUV3＝(種類 0/1/2, 亮度)　aUV4＝(往上飄 vz, 到最近亮樓的距離 m)
//   線條另外有 aUV0＝(長度淡出, 0)；光點的 UV0（方片角 0/1）由 gl_VertexID 算
const CORE = `
uniform float _DzDensity, _DzSize, _DzSizeVar, _DzBright, _DzWaveStr, _DzWavePeriod, _DzFlow;
uniform float _DzCityLight, _DzTimeOverride, _DzPxK, _DzBR, _DzWL, _DzMeter;
uniform vec4 _DzColHome, _DzColShop, _DzColTower;
// 0.54「我的設計」（DzPlan）：照分區換成規劃的光色、每盞光設上限；_DzPlan＝0 現在、1 我的設計
uniform float _DzPlan, _DzPlanTyp; uniform sampler2D _DzZoneTex; uniform vec4 _DzZoneSize; uniform vec4 _DzZoneOrg; uniform vec4 _DzZoneCol[4];   // Org＝模型西南角（公尺）、規劃圖鋪多遠
vec4 PlanZone(vec2 real)
{
    vec4 z = textureLod(_DzZoneTex, (real - _DzZoneOrg.xy) * _DzZoneSize.zw, 0.0);
    return z / max(dot(z, vec4(1.0)), 1e-4);
}
// 色彩（調光面板）：色相（度）、彩度（倍）、白平衡（−1 冷～＋1 暖）
uniform float _DzHue, _DzSat, _DzTemp;
// 動態：六種模式的權重。_DzModeA＝(呼吸, 游動, 漩渦, 上升)　_DzModeB＝(波紋, 閃爍, –, –)
uniform vec4 _DzModeA, _DzModeB;
uniform float _DzMotAmp, _DzMotSpeed, _DzSwimScale, _DzBreathPeriod;
// 手指互動（TouchPlay 每格送進來；座標都是真實公尺，x 東、y 上、z 北）
uniform vec4 _DzTouch, _DzTouchV, _DzTwist;
uniform vec4 _DzRips[8];
uniform float _DzRipOn;
// 最小點徑（每公尺距離幾公尺；Table.draw 依相機算好送進來）
uniform float _DzCrispPxK, _DzGlowPxK;
// 線條層：亮度滑桿；_DzLineK＝材質屬性（畫面上＝1；柔焦層 0.12）
uniform float _DzLine;
uniform float _DzLineK;
// 絲霧（藍紫風格）
uniform float _DzSilk, _DzSilkLen;
uniform vec4 _DzSilkCol;
// 色彩波紋（ColorWave）
uniform vec4 _DzCw[24];
uniform vec4 _DzCw2[24];
uniform vec4 _DzCwK;

uniform mat4 uVP, uObjToWorld;
uniform vec3 uCamPos, uCamR, uCamU;
uniform float uTime;

layout(location = 0) in vec3 aV;
#ifdef DZ_LINE
layout(location = 1) in vec2 aUV0;
#endif
layout(location = 2) in vec2 aUV1;
layout(location = 3) in vec2 aUV2;
layout(location = 4) in vec2 aUV3;
layout(location = 5) in vec2 aUV4;
out vec2 vC;
out vec3 vCol;

vec3 SwimField(vec3 q, float t)
{
    vec3 d;
    d.x = sin(q.z * 1.7 + t * 1.1 + sin(q.y * 2.3 + t * 0.7)) + 0.5 * sin(q.y * 3.1 - t * 1.3 + q.x * 0.9);
    d.y = 0.6 * sin(q.x * 1.9 - t * 0.9 + sin(q.z * 2.1 - t * 0.6)) + 0.3 * sin(q.z * 2.7 + t * 1.7);
    d.z = sin(q.x * 2.2 + t * 1.3 + sin(q.y * 1.5 + t * 0.8)) + 0.5 * sin(q.x * 2.9 + t * 1.1 - q.z * 0.7);
    return d;
}

vec3 GradeP(vec3 c, vec3 p)   // p＝（白平衡、色相、彩度）
{
    float tw = clamp(p.x, -1.0, 1.0);
    vec3 wb = tw >= 0.0 ? mix(vec3(1.0, 1.0, 1.0), vec3(1.22, 1.0, 0.62), tw) : mix(vec3(1.0, 1.0, 1.0), vec3(0.68, 0.88, 1.32), -tw);
    c *= wb;
    float a = radians(p.y), ca = cos(a), sa = sin(a);
    vec3 k = vec3(0.57735, 0.57735, 0.57735);
    c = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l, l, l), c, max(p.z, 0.0)), 0.0);
    return c;
}

void main()
{
    float tt = (_DzTimeOverride >= 0.0) ? _DzTimeOverride : uTime;
#ifdef DZ_LINE
    vec2 uv0 = aUV0;
    vec2 c = vec2(0.0, 0.0);                              // 線條：端點不展開成方片
#else
    vec2 uv0 = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
    vec2 c = uv0 * 2.0 - 1.0;
#endif
    float ph = aUV1.y;
    float rs = fract(sin(ph * 12.9898 + 1.7) * 43758.5453);
    float rk = fract(sin(ph * 78.233 + 3.1) * 24634.6345);
    float vis = step(rk, _DzDensity);
    // 這顆點不畫（密度滑桿篩掉、或這一段的燈關了）→ 丟到畫面外，後面都不用算
#ifndef DZ_LINE
    if (vis < 0.5 || (_DzCityLight - aUV1.x * 0.25) <= 0.0)
    {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec2(0.0, 0.0); vCol = vec3(0.0, 0.0, 0.0);
        return;
    }
#endif
    float m0 = mix(0.83, 0.45 + 1.9 * rs * rs * rs * rs, sat(_DzSizeVar));
    float msz = max(_DzSize, 0.0) * m0;
    float per = 6.0 + 6.0 * fract(ph * 7.13);
    float s = fract(tt * _DzFlow / per + ph);
    float dl = aUV4.y;
    float wv = fract(tt / max(_DzWavePeriod, 0.2) - dl / _DzWL);
    float crest = pow(sat(0.5 + 0.5 * cos(6.28318 * wv)), 6.0) * exp(-dl / 90.0) * max(_DzWaveStr, 0.0);

    float K = _DzMeter;
    vec3 pr = aV / K;
    float A = max(_DzMotAmp, 0.0), A1 = sat(A);
    float ts = tt * max(_DzMotSpeed, 0.0);
    float sc = max(_DzSwimScale, 1.0);
    vec4 wa = _DzModeA, wb = _DzModeB;

    // 六種動態只算有在用的（權重 0 的那幾種算了也是乘 0）
    float br = 0.0, rip = 0.0, tw = 0.0, u = 0.0, riseB = 0.0;
    vec3 sw = vec3(0.0), orb = vec3(0.0), vort = vec3(0.0), rise = vec3(0.0);
    if (wa.x > 0.0005) br = 0.5 + 0.5 * sin(6.28318 * (ts / max(_DzBreathPeriod, 0.5) - length(pr.xz - (_DzZoneOrg.xy + _DzZoneSize.xy * 0.5)) / 1200.0) + ph * 0.6);
    if (wa.x + wa.y > 0.0005) sw = SwimField(pr / sc, ts * 0.18);
    if (wa.y + wb.y > 0.0005)
    {
        float w1 = ts * (0.4 + 0.5 * fract(ph * 3.7)) + ph * 40.0;
        orb = vec3(sin(w1), 0.5 * sin(w1 * 0.73), -cos(w1 * 1.31));
    }
    if (wa.z > 0.0005)
    {
        float ax = pr.x / sc * 1.3 + ts * 0.35, az = pr.z / sc * 1.3 - ts * 0.25;
        float ra = ts * 0.9 + ph * 6.28318;
        vort = vec3(sin(ax) * cos(az), 0.0, -cos(ax) * sin(az)) + 0.45 * vec3(cos(ra), 0.0, sin(ra));
    }
    if (wa.w > 0.0005)
    {
        u = fract(ts * 0.12 + ph * 7.31);
        rise = vec3(sin(u * 9.0 + ph * 30.0) * 2.0, u * 70.0, cos(u * 7.0 + ph * 20.0) * 2.0);
        riseB = ss(0.0, 0.08, u) * pow(sat(1.0 - u), 1.4) * 1.8;
    }
    if (wb.x > 0.0005) rip = pow(sat(0.5 + 0.5 * cos(6.28318 * fract(ts / 3.0 - dl / 22.0))), 4.0);
    if (wb.y > 0.0005) tw = pow(sat(0.5 + 0.5 * sin(ts * (2.0 + 5.0 * rs) + ph * 50.0)), 10.0);

    vec3 disp = wa.x * (sw * 2.0 + vec3(0.0, br * 2.0, 0.0))
              + wa.y * (sw * 6.0 + orb * 2.0)
              + wa.z * (vort * 9.0)
              + wa.w * rise
              + wb.x * vec3(0.0, rip * 5.0, 0.0)
              + wb.y * orb * 0.6;
    disp *= A;
    // ---- 絲霧：同一個地方出發、走得遠近不同的點，會排在同一條流線上 → 看起來是一條絲 ----
    float silkA = 0.0, silkB = 1.0;
    if (_DzSilk > 0.0005 && fract(ph * 91.7 + 0.31) < 0.5 * sat(_DzSilk))
    {
        float life = fract(ph * 13.37 + rs + tt * 0.03 * max(_DzMotSpeed, 0.0));   // 每顆點 0→1：慢慢飄出去，淡掉，再從原地出現
        silkA = life * life;
        float L = _DzSilkLen * silkA;
        // 出發點收成一格一格（每格約 55 公尺一個）：同一格的點走同一條流線，才會連成一條細絲而不是散成一片霧
        float cell = 55.0;
        vec3 src = vec3((floor(pr.x / cell) + 0.5) * cell, pr.y, (floor(pr.z / cell) + 0.5) * cell);
        vec3 off = pr - src;
        vec3 q = src;
        for (int si = 0; si < 3; si++)
        {
            vec3 f = SwimField(q / 150.0, tt * 0.04); f.y = abs(f.y) * 0.8 + 0.35;      // 只往上，不鑽到桌面下
            q += f * L / 3.0;
        }
        disp += q + off * (0.10 + 0.45 * silkA) - pr;                                    // 絲：近的地方細、越遠越散
        silkB = ss(0.0, 0.06, life) * pow(sat(1.0 - silkA), 1.3) * 1.6;
    }
    float bm = 1.0 + wa.x * (0.35 + 1.3 * br - 1.0) * A1
                   + wa.w * (riseB - 1.0) * A1
                   + wb.x * (0.5 + 1.6 * rip - 1.0) * A1
                   + wb.y * (0.12 + 3.0 * tw - 1.0) * A1;
    float sm = 1.0 + wa.x * (0.6 + 0.8 * br - 1.0) * A1
                   + wa.w * (-0.5 * u) * A1
                   + wb.y * (0.6 + 0.9 * tw - 1.0) * A1;
    msz *= max(sm, 0.05);

    // ---- 手指玩光點 ----
    float tf = 0.0, ringSum = 0.0;
    vec3 touchD = vec3(0.0);
    if (_DzTouch.w > 0.0005)
    {
        vec2 dq = pr.xz - _DzTouch.xz;
        float dd = length(dq);
        tf = exp(-dd * dd / (2.0 * 35.0 * 35.0)) * sat(_DzTouch.w);
        vec2 aw = dq / max(dd, 0.001);
        touchD = (vec3(aw.x, 0.7, aw.y) * 14.0 + _DzTouchV.xyz * 0.12) * tf;
    }
    if (abs(_DzTwist.z) > 0.00005)
    {
        vec2 tq = pr.xz - _DzTwist.xy;
        float trad = max(_DzTwist.w, 1.0);
        float tan_ = _DzTwist.z * exp(-dot(tq, tq) / (2.0 * trad * trad));
        float tca = cos(tan_), tsa = sin(tan_);
        touchD += vec3(tq.x * tca - tq.y * tsa - tq.x, abs(tan_) * 3.0, tq.x * tsa + tq.y * tca - tq.y);
    }
    if (_DzRipOn > 0.5)
    {
        for (int ri = 0; ri < 8; ri++)
        {
            vec4 RP = _DzRips[ri];
            float age = tt - RP.z;
            if (RP.w > 0.0 && age > 0.0 && age < 4.0)
            {
                vec2 rq = pr.xz - RP.xy;
                float rd = length(rq);
                float rz = (rd - age * 140.0) / 18.0;            // 不能用 pow：底數會是負的
                float ring = exp(-rz * rz) * exp(-age * 1.1) * RP.w;
                touchD += vec3(rq.x / max(rd, 1.0) * 6.0, 10.0, rq.y / max(rd, 1.0) * 6.0) * ring;
                ringSum += ring;
            }
        }
    }
    disp += touchD;
    msz *= 1.0 + 0.6 * tf + 0.5 * ringSum;
    bm *= 1.0 + 1.2 * tf + 1.8 * ringSum;
    // ---- 色彩波紋：這顆光點現在該用哪一刻的顏色（離模型中央越遠越晚）；正在變色的那一圈亮一下、往外往上推一點 ----
    vec3 gp = vec3(_DzTemp, _DzHue, _DzSat);
    if (_DzCwK.x > 0.5)
    {
        vec2 cq = pr.xz - (_DzZoneOrg.xy + _DzZoneSize.xy * 0.5);
        float cd = length(cq);
        float cf = clamp(cd * _DzCwK.z * _DzCwK.y, 0.0, 22.99), ci = floor(cf);
        vec4 ch = mix(_DzCw[int(ci)], _DzCw[int(ci) + 1], cf - ci);
        gp = ch.xyz;
        disp += vec3(cq.x / max(cd, 1.0) * 5.0, 7.0, cq.y / max(cd, 1.0) * 5.0) * ch.w;
        // 波經過時光點往上鼓起來一次再回去，同時被亂流攪一下（只往上，不鑽到桌面下），波一過就回到原位
        vec4 ch2 = mix(_DzCw2[int(ci)], _DzCw2[int(ci) + 1], cf - ci);
        vec3 sf = SwimField(pr / 45.0, tt * 0.9); sf.y = abs(sf.y);
        disp += vec3(0.0, ch2.x * 8.0, 0.0) + sf * (ch2.y * 9.0);
        msz *= max(1.0 + 0.35 * ch.w + 0.25 * ch2.x, 0.3);
        bm *= 1.0 + 1.4 * ch.w + 0.7 * max(ch2.x, 0.0);
    }

    vec3 flow = vec3(aUV2.x, aUV4.x, aUV2.y) * (s - 0.5) * 10.0;
    vec3 pc = aV + (flow + disp + vec3(0.0, crest * 2.2, 0.0)) * K;

    vec3 pw = (uObjToWorld * vec4(pc, 1.0)).xyz;
    float scl = length(uObjToWorld[0].xyz);
    float dist = length(uCamPos - pw);
    float hs0 = max(msz * 0.5 * K * scl, dist * _DzPxK * msz);
#ifdef DZ_GLOW
    float hmin = dist * _DzGlowPxK;
#else
    float hmin = dist * _DzCrispPxK;
#endif
    float hs = max(hs0, hmin);
    float areaK = (hs0 * hs0) / max(hs * hs, 1e-12);      // 被放大的點：總亮度不變
#ifdef DZ_LINE
    areaK = uv0.x * max(_DzLine, 0.0) * 2.5 * _DzLineK;   // 線條：亮度＝滑桿 × 長度淡出（uv0.x）
#endif
    // 原本：pv = V·pw; pv.xy += c * hs * vis; pos = P·pv
    pw += (uCamR * c.x + uCamU * c.y) * (hs * vis);
    gl_Position = uVP * vec4(pw, 1.0);

    float fade = sin(3.14159 * s);
    float k = sat((_DzCityLight - aUV1.x * 0.25) * 4.0);
    vec3 lc = _DzColHome.rgb;
    lc = (aUV3.x > 0.5) ? _DzColShop.rgb : lc;
    lc = (aUV3.x > 1.5) ? _DzColTower.rgb : lc;
    lc = mix(lc, _DzSilkCol.rgb, sat(silkA * 1.6));      // 飄遠的：從亮心的白紫變成深藍
    lc = GradeP(lc, gp);
    float planK = 1.0;
    if (_DzPlan > 0.001)
    {   // 0.54 我的設計：光色換成這一區規劃的色溫（亮度照原本的光）；這一盞的亮度（光本身 × 亮度滑桿）超過這一區的上限就壓到上限
        vec4 zw = PlanZone(pr.xz);
        vec3 zc = zw.x * _DzZoneCol[0].rgb + zw.y * _DzZoneCol[1].rgb + zw.z * _DzZoneCol[2].rgb + zw.w * _DzZoneCol[3].rgb;
        float cap = dot(zw, vec4(_DzZoneCol[0].a, _DzZoneCol[1].a, _DzZoneCol[2].a, _DzZoneCol[3].a));
        float lum0 = max(dot(lc, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
        lc = mix(lc, zc / max(dot(zc, vec3(0.2126, 0.7152, 0.0722)), 1e-4) * lum0, _DzPlan);
        float lvl = aUV3.y / max(_DzPlanTyp, 0.1) * max(_DzBright, 0.0);     // 1＝現在一般的一盞
        planK = mix(1.0, min(1.0, cap / max(lvl, 1e-4)), _DzPlan);
    }
    vCol = lc * planK * silkB * fade * k * aUV3.y * _DzBR * max(_DzBright, 0.0) * (0.6 + 1.3 * crest) / (0.6 + 0.4 * m0) * max(bm, 0.0) * vis * areaK;
    vC = c;
}
`;
const FRAG_IN = `
in vec2 vC;
in vec3 vCol;
out vec4 o;
`;

// DzSplat.shader：畫面上看到的「細小實心點」（Blend One One、ZWrite Off、ZTest LEqual、Cull Off）
export const SPLAT_VS = HEAD + CORE;
export const SPLAT_FS = HEAD + FRAG_IN + `
void main()
{
    // 實心圓點：中間平的、邊緣只留一點點反鋸齒，不要亮心＋光暈
    float a = sat((1.0 - dot(vC, vC)) * 3.0);
    o = vec4(vCol * a, 1.0);
}`;

// DzSplatGlow.shader：柔焦層（畫到 1/4 大小的小圖）
export const GLOW_VS = HEAD + '#define DZ_GLOW 1\n' + CORE;
export const GLOW_FS = HEAD + FRAG_IN + `
void main()
{
    float g = exp(-dot(vC, vC) * 3.0);
    o = vec4(vCol * g, 1.0);
}`;

// DzLines.shader：線條層（gl.LINES，1 像素細線）
export const LINES_VS = HEAD + '#define DZ_LINE 1\n' + CORE;
export const LINES_FS = HEAD + FRAG_IN + `
void main()
{
    o = vec4(vCol, 1.0);
}`;

// DzDepthOnly.shader：實體模型的遮擋網格，只寫深度（畫的時候 colorMask 全關）
export const DEPTH_VS = HEAD + `
uniform mat4 uVP, uObjToWorld;
layout(location = 0) in vec3 aV;
void main() { gl_Position = uVP * (uObjToWorld * vec4(aV, 1.0)); }`;
export const DEPTH_FS = HEAD + `
out vec4 o;
void main() { o = vec4(0.0, 0.0, 0.0, 0.0); }`;

// ---------------------------------------------------------------- DzGlowBlur.shader（整張畫面的處理；原本的第 0…3 道）
export const BLIT_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const BLIT_IN = `
in vec2 vUV;
out vec4 o;
uniform sampler2D _MainTex;
`;
const TEXEL = `uniform vec4 _MainTex_TexelSize;   // (1/寬, 1/高, 寬, 高)：來源那張圖
`;

// 第 0 道 fragBlur：沿 _DzBlurDir 方向的 9 點高斯（線性取樣省成 5 次）；_DzBlurDir 的單位＝貼圖像素
export const BLUR_FS = HEAD + BLIT_IN + TEXEL + `
uniform vec4 _DzBlurDir;
void main()
{
    vec2 d = _MainTex_TexelSize.xy * _DzBlurDir.xy;
    vec4 c = texture(_MainTex, vUV) * 0.2270270270;
    c += (texture(_MainTex, vUV + d * 1.3846153846) + texture(_MainTex, vUV - d * 1.3846153846)) * 0.3162162162;
    c += (texture(_MainTex, vUV + d * 3.2307692308) + texture(_MainTex, vUV - d * 3.2307692308)) * 0.0702702703;
    o = c;
}`;

// 第 1 道 fragDown：縮小一半
export const DOWN_FS = HEAD + BLIT_IN + TEXEL + `
void main()
{
    vec2 d = _MainTex_TexelSize.xy * 0.5;
    o = (texture(_MainTex, vUV + vec2(d.x, d.y)) + texture(_MainTex, vUV + vec2(-d.x, d.y))
       + texture(_MainTex, vUV + vec2(d.x, -d.y)) + texture(_MainTex, vUV + vec2(-d.x, -d.y))) * 0.25;
}`;

// 第 2 道 fragComp：兩層模糊＋垂直條紋加起來疊回畫面（Blend One One）
export const COMP_FS = HEAD + BLIT_IN + `
uniform sampler2D _DzGlow2;
uniform float _DzGlow;           // 柔焦強度
uniform vec4 _DzGlowMix;         // x＝近的一層（窄）、y＝遠的一層（寬）
uniform sampler2D _DzDripTex;    // 垂直條紋（點取樣，一格一格硬邊）
uniform float _DzDripAmt;        // 條紋強度
void main()
{
    vec3 c = (texture(_MainTex, vUV).rgb * _DzGlowMix.x + texture(_DzGlow2, vUV).rgb * _DzGlowMix.y) * max(_DzGlow, 0.0);
    c += texture(_DzDripTex, vUV).rgb * max(_DzDripAmt, 0.0);
    o = vec4(c, 1.0);
}`;

// 第 3 道 fragDrip：直條（像 pixel sorting）。直條是立在模型上的光柱，不是畫在螢幕上的直線：
//   每個像素先換成一條視線，視線用「繞模型上方轉幾度（方位）」和「仰角」表示。
//   同一根立柱上的每一點方位都一樣 → 用方位分欄；往上拉＝拿同方位、仰角低一點的光。
//   從正上方看，立柱朝鏡頭來，長度自然縮到 0；斜看、轉手機，直條都跟著模型的上方走。
export const DRIP_FS = HEAD + BLIT_IN + `
uniform float _DzDripThr;        // 只有比這亮的光才拉成條紋
uniform vec4 _DzDripP;           // x＝往上拉多長（畫面高的比例）、y＝欄寬（貼圖像素）、z＝時間、w＝1 長度每欄隨機＋淡出／0 均勻
uniform vec4 _DzDripU0, _DzDripU1, _DzDripU2;   // 相機座標 → 模型直立座標（Y＝模型上方）的三列
uniform vec4 _DzDripK;                          // (1/m00, 1/m11, m02, m12)：像素 ↔ 視線
uniform vec4 _DzDripA;                          // x＝一欄的方位角（弧度）　y＝畫面高對應的角度（弧度）
float Hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
void main()
{
    vec2 ndc = vUV * 2.0 - 1.0;
    vec3 rv = normalize(vec3((ndc.x + _DzDripK.z) * _DzDripK.x, (ndc.y + _DzDripK.w) * _DzDripK.y, -1.0));
    vec3 d = vec3(dot(_DzDripU0.xyz, rv), dot(_DzDripU1.xyz, rv), dot(_DzDripU2.xyz, rv));
    float el = asin(clamp(d.y, -1.0, 1.0));
    float col = floor(atan(d.x, d.z) / _DzDripA.x);
    float sa = sin((col + 0.5) * _DzDripA.x), ca = cos((col + 0.5) * _DzDripA.x);   // 每欄取中間 → 一條一條直條
    float h = Hash1(col + 3.1);
    float jump = floor(_DzDripP.z * (0.6 + 1.8 * h));               // 每欄自己的節奏跳一下（故障感）
    float h2 = Hash1(col * 1.37 + jump * 7.7);
    float len = _DzDripP.x * mix(1.0, 0.08 + 0.92 * h2 * h2, _DzDripP.w);
    float on = mix(1.0, step(0.35, Hash1(col * 0.71 + jump * 3.3)), _DzDripP.w);   // 約 1/3 的欄不拉
    // 立柱看起來多長跟視角有關：斜 45° 看跟以前一樣長，越接近正上方越短
    float lenA = len * _DzDripA.y * min(cos(el) * 1.41421, 1.41421);
    float sd = sin(lenA / 19.0), cd = cos(lenA / 19.0);
    float se = sin(el), ce = cos(el), e = el;
    vec3 m = vec3(0.0);
    for (int k = 0; k < 20; k++)
    {
        float t = float(k) / 19.0;
        vec3 dk = vec3(ce * sa, se, ce * ca);
        vec3 r = _DzDripU0.xyz * dk.x + _DzDripU1.xyz * dk.y + _DzDripU2.xyz * dk.z;      // 轉回相機座標
        float iz = 1.0 / max(-r.z, 1e-4);
        vec2 uv = vec2(r.x * iz / _DzDripK.x - _DzDripK.z, r.y * iz / _DzDripK.y - _DzDripK.w) * 0.5 + 0.5;
        float ok = step(r.z, -1e-3) * step(-1.553, e) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec3 c = textureLod(_MainTex, uv, 0.0).rgb * ok;   // 拿下面的光 → 光往上拉
        float lc = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= mix(1.0, sat((lc - _DzDripThr) / max(_DzDripThr, 1e-3)), _DzDripP.w);
        float w = mix(1.0, pow(1.0 - t, 1.3), _DzDripP.w);
        m = max(m, c * w);
        float ce2 = ce * cd + se * sd; se = se * cd - ce * sd; ce = ce2; e -= lenA / 19.0;   // 仰角降一格
    }
    if (_DzDripP.w > 0.5)
    {
        float l = dot(m, vec3(0.2126, 0.7152, 0.0722));
        m = mix(m, vec3(l, l, l), 0.7) * (0.45 + 0.9 * h);        // 掉色：條紋偏灰白，每欄亮度不同
    }
    o = vec4(m * on, 1.0);
}`;

// ---------------------------------------------------------------- 0.56「規劃圖」（DzZone.shader）：畫在實體模型網格上
//   房子整棟一個分區（aZ＝0–3）、地面（aZ＝4）用 1 m 分區圖點取樣；顏色＝規劃的光色；明度：房子最亮、街道中間、山區最暗
//   不畫線條、不加花紋、不做柔邊；打開時從模型中央往外鋪開（邊緣是硬的）
export const ZONE_VS = HEAD + `
uniform mat4 uVP, uObjToWorld;
uniform vec3 uCamPos;
uniform float _DzDiagram, _DzMeter;
layout(location = 0) in vec3 aV;
layout(location = 1) in float aZ;
out vec2 vR; out vec3 vOp; out vec3 vVd; out float vZb;
void main()
{
    gl_Position = uVP * (uObjToWorld * vec4(aV, 1.0));
    float m = max(_DzMeter, 1e-6);
    vR = aV.xz / m; vOp = aV / m;
    vec3 camO = (inverse(uObjToWorld) * vec4(uCamPos, 1.0)).xyz;
    vVd = camO - aV;
    vZb = aZ;
    if (_DzDiagram <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const ZONE_FS = HEAD + `
uniform float _DzDiagram; uniform sampler2D _DzZoneFine; uniform vec4 _DzZoneSize; uniform vec4 _DzZoneOrg; uniform vec4 _DzZoneCol[4]; uniform vec4 _DzZoneBW, _DzZoneBL;
in vec2 vR; in vec3 vOp; in vec3 vVd; in float vZb;
out vec4 o;
void main()
{
    // 面的明暗（物件空間的面法線，翻成朝向鏡頭那一面）：屋頂亮、牆暗一點
    vec3 n = normalize(cross(dFdy(vOp), dFdx(vOp)));
    if (dot(n, vVd) < 0.0) n = -n;
    float ndl = clamp(dot(n, normalize(vec3(-0.35, 1.0, 0.45))), 0.0, 1.0);
    float lit = 0.66 + 0.34 * ndl;
    bool bldg = vZb < 3.5;
    float v = bldg ? floor(vZb + 0.5) : floor(texture(_DzZoneFine, (vR - _DzZoneOrg.xy) * _DzZoneSize.zw).r * 255.0 / 30.0 + 0.5);
    bool hill = !bldg && v > 3.5;
    float zf = hill ? v - 4.0 : v;
    vec4 w = vec4(zf < 0.5 ? 1.0 : 0.0, abs(zf - 1.0) < 0.5 ? 1.0 : 0.0, abs(zf - 2.0) < 0.5 ? 1.0 : 0.0, zf > 2.5 ? 1.0 : 0.0);
    float b = dot(w, bldg ? _DzZoneBW : _DzZoneBL);
    vec3 col = w.x * _DzZoneCol[0].rgb + w.y * _DzZoneCol[1].rgb + w.z * _DzZoneCol[2].rgb + w.w * _DzZoneCol[3].rgb;
    // 房子：淺（規劃色淡一點、接近白模），窗和招牌的上限越高越亮（E3 70% 一眼看得出比 E2 35% 亮）；街道：中；山：暗（數值是線性色彩）
    float val = bldg ? 0.30 + 0.75 * b : (hill ? 0.035 + 0.05 * b : 0.16 + 0.16 * b);
    float sat = bldg ? 0.55 : 0.85;
    vec3 tint = pow(mix(vec3(1.0), pow(col, vec3(1.0 / 2.2)), sat), vec3(2.2));   // 在螢幕色彩上混白：2200K 保持琥珀、不偏粉紅
    vec3 c = tint * val * lit;
    // 打開時從模型中央往外鋪開：硬邊
    float d = length(vR - _DzZoneOrg.xy - _DzZoneSize.xy * 0.5);
    float a = d < _DzDiagram * _DzZoneOrg.z ? 0.97 : 0.0;
    o = vec4(c, a);
}`;
