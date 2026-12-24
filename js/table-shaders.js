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
const PIECES = `
uniform vec4 _DzPieces;      // 對著實體模型看：四片（A1 西北、A2 東北、B1 西南、B2 東南）各亮幾成，桌上沒有那一片就不畫
float PieceK(vec2 p) { vec4 q = _DzPieces; return p.y > 0.1 ? (p.x < 0.25 ? q.x : q.y) : (p.x < 0.25 ? q.z : q.w); }
`;

// ---------------------------------------------------------------- DzSplatCore.cginc（頂點程式；DZ_GLOW＝柔焦層、DZ_LINE＝線條）
//   物件空間單位＝實體公尺；x 東、y 上、z 北。真實 1 m＝_DzMeter（1/2500）實體 m
//   aUV1＝(段 0–3, phase)　aUV2＝流向 (E, N)　aUV3＝(種類 0/1/2, 亮度)　aUV4＝(往上飄 vz, 到最近亮樓的距離 m)
//   線條另外有 aUV0＝(長度淡出, 密度用的亂數)；光點的 UV0（方片角 0/1）由 gl_VertexID 算
const CORE = PIECES + `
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
uniform float _DzHue, _DzSat, _DzTemp, _DzLookS;      // LookS＝模型的預設樣子彩度是幾成 − 1；街景有自己的一份，不吃這個
// 動態：六種模式的權重。_DzModeA＝(呼吸, 游動, 漩渦, 上升)　_DzModeB＝(波紋, 閃爍, –, –)
uniform vec4 _DzModeA, _DzModeB;
uniform float _DzMotAmp, _DzMotT, _DzSwimScale, _DzBreathPeriod;      // MotT＝動態走到第幾秒（速度滑桿累計出來的）
// 手指互動（TouchPlay 每格送進來；座標都是真實公尺，x 東、y 上、z 北）
uniform vec4 _DzTouch, _DzTouchV, _DzTwist;
uniform vec4 _DzRips[8];
uniform float _DzRipOn, _DzRipS;     // RipS＝手指的波紋放大幾倍（新四塊比較大）
// 0.74 手指攪動的水流（flow.js 每格算好的小圖）：這裡的光點往東、往北被帶離原位幾公尺、多亮
uniform sampler2D _DzFlowTex; uniform vec4 _DzFlowBox, _DzFlowK, _DzFlowCam;      // Box＝(西南角 x、z, 1÷邊長 ×2)；K＝(有沒有在動, 往上飄幾公尺, 亂流多大, 亂流幾公尺)；Cam＝(鏡頭在哪, 手指碰的平面多高)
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
uniform vec4 _DzCw3[24];
uniform vec4 _DzPaint;
uniform vec4 _DzCwK;

uniform mat4 uVP, uObjToWorld;
uniform vec3 uCamPos, uCamR, uCamU;
uniform float uTime;

#ifdef DZ_LINE2
// 畫面上的線條（0.74）：一條線段一筆，兩個端點的資料都在（0…5＝這一端、6…11＝另一端）
layout(location = 0) in vec3 pV; layout(location = 1) in vec2 p0; layout(location = 2) in vec2 p1; layout(location = 3) in vec2 p2; layout(location = 4) in vec2 p3; layout(location = 5) in vec2 p4;
layout(location = 6) in vec3 qV; layout(location = 7) in vec2 q0; layout(location = 8) in vec2 q1; layout(location = 9) in vec2 q2; layout(location = 10) in vec2 q3; layout(location = 11) in vec2 q4;
vec3 aV; vec2 aUV0, aUV1, aUV2, aUV3, aUV4;
uniform vec2 uScreen; uniform float _DzLineW;      // 線的半寬（像素）
#else
layout(location = 0) in vec3 aV;
#ifdef DZ_LINE
layout(location = 1) in vec2 aUV0;
#endif
layout(location = 2) in vec2 aUV1;
layout(location = 3) in vec2 aUV2;
layout(location = 4) in vec2 aUV3;
layout(location = 5) in vec2 aUV4;
#endif
#ifdef DZ_SIM
out vec4 tP; flat out uvec2 tC;      // 只算、不畫：存起來給後面兩道用（DOT_VS、LINEQ_VS）
#else
out vec2 vC;
out vec3 vCol;
#endif

vec3 SwimField(vec3 q, float t)
{
    vec3 d;
    d.x = sin(q.z * 1.7 + t * 1.1 + sin(q.y * 2.3 + t * 0.7)) + 0.5 * sin(q.y * 3.1 - t * 1.3 + q.x * 0.9);
    d.y = 0.6 * sin(q.x * 1.9 - t * 0.9 + sin(q.z * 2.1 - t * 0.6)) + 0.3 * sin(q.z * 2.7 + t * 1.7);
    d.z = sin(q.x * 2.2 + t * 1.3 + sin(q.y * 1.5 + t * 0.8)) + 0.5 * sin(q.x * 2.9 + t * 1.1 - q.z * 0.7);
    return d;
}

// 0.76 換顏色：一種光（0 住家、1 店面、2 高樓）換成指定的顏色，亮度照原本的。P＝三種光各自的顏色（彩度 0…100 × 1000 ＋ 色相 0…360）、w＝換到幾成 × 100（整數）＋整片同一個色相幾成（小數）
vec3 PaintCol(float e) { float s = floor(e / 1000.0), h = (e - s * 1000.0) / 60.0; vec3 k = mix(vec3(1.0, 1.0, 1.0), clamp(abs(mod(h + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0), s * 0.01); return k * k; }
float PaintI(vec3 c) { c = max(c, 0.0); return 0.35 * max(c.r, max(c.g, c.b)) + 0.4 * dot(c, vec3(0.2126, 0.7152, 0.0722)) + (c.r + c.g + c.b) / 12.0; }
vec3 PaintP(vec3 c, float kind, vec4 P)
{
    float am = floor(P.w) * 0.01; if (am <= 0.0) return c;
    vec3 q = PaintCol(kind > 1.5 ? P.z : (kind > 0.5 ? P.y : P.x));
    return mix(c, q * (PaintI(c) / max(PaintI(q), 0.05)), am);
}
vec3 GradeP(vec3 c, vec3 p)   // p＝（白平衡、色相、彩度）
{
    float tw = clamp(p.x, -1.0, 1.0);
    vec3 wb = tw >= 0.0 ? mix(vec3(1.0, 1.0, 1.0), vec3(1.22, 1.0, 0.62), tw) : mix(vec3(1.0, 1.0, 1.0), vec3(0.68, 0.88, 1.32), -tw);
    c *= wb;
    float a = radians(p.y), ca = cos(a), sa = sin(a);
    vec3 k = vec3(0.57735, 0.57735, 0.57735);
    c = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), s = max(p.z, 0.0), L = 1.0 + _DzLookS;
    s = s <= 1.0 ? s * L : L + (s - 1.0) * (2.0 - L);      // 模型的預設樣子比較淡：滑桿的 100% ＝ L（table.js 的 LOOK.sat）、200% 還是最濃
    c = max(mix(vec3(l, l, l), c, s), 0.0);
    return c;
}

#ifdef DZ_LINE2
void Core()
#else
void main()
#endif
{
    float tt = (_DzTimeOverride >= 0.0) ? _DzTimeOverride : uTime;
#ifdef DZ_LINE
    vec2 uv0 = aUV0, c = vec2(0.0);                       // 線條：端點不展開成方片
    float vis = step(uv0.y, _DzDensity);                  // 密度滑桿：這個端點自己的亂數（載入時抽好）
#else
#ifdef DZ_SIM
    vec2 c = vec2(0.0);
#else
    vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
#endif
    const float vis = 1.0;                                // 光點照自己的亂數排好了，密度滑桿只送前面那幾成進來：送進來的都要畫
#endif
    float ph = aUV1.y;
    float rs = fract(sin(ph * 12.9898 + 1.7) * 43758.5453);
    float pk = PieceK(aV.xz);
#ifndef DZ_LINE
    if ((_DzCityLight - aUV1.x * 0.25) <= 0.0 || pk <= 0.0)            // 這一段的燈關了、桌上沒有這一片 → 丟到畫面外，後面都不用算
    {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#ifdef DZ_SIM
        tP = vec4(2.0, 2.0, 0.0, 1.0); tC = uvec2(0u);
#else
        vC = vec2(0.0, 0.0); vCol = vec3(0.0, 0.0, 0.0);
#endif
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
    float ts = _DzMotT;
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
    if (_DzSilk > 0.0005 && fract(ph * 91.7 + 0.31) < 0.5)              // _DzSilk＝飄出去幾成（0＝收回原地）
    {
        float life = fract(ph * 13.37 + rs + _DzMotT * 0.03);   // 每顆點 0→1：慢慢飄出去，淡掉，再從原地出現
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
        disp += (q + off * (0.10 + 0.45 * silkA) - pr) * _DzSilk;                                    // 絲：近的地方細、越遠越散
        silkB = mix(1.0, ss(0.0, 0.06, life) * pow(sat(1.0 - silkA), 1.3) * 1.6, _DzSilk); silkA *= _DzSilk;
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
    if (_DzFlowK.x > 0.5)
    {
        // 看起來在手指底下的都要跟著動：飄在半空的光絲，換算成從鏡頭看過去它蓋住的那塊地
        vec3 fp = pr + disp, fd = fp - _DzFlowCam.xyz;
        vec2 fg = fp.xz + fd.xz * clamp((fp.y - _DzFlowCam.w) / max(-fd.y, 0.15 * length(fd)), -1.0, 1.0);
        vec4 F = textureLod(_DzFlowTex, (fg - _DzFlowBox.xy) * _DzFlowBox.zw, 0.0);
        if (F.z > 0.002 || abs(F.x) + abs(F.y) > 0.05)
        {
            float me = 0.8 + 0.4 * rs;                    // 每顆跟上的程度差一點 → 散成流沙，不是整張布被拉動；差太多絲會糊掉
            touchD += vec3(F.x * me, F.z * _DzFlowK.y * (0.35 + rs), F.y * me);
            vec3 sf = SwimField(pr / _DzFlowK.z, tt * 1.1); touchD += vec3(sf.x, abs(sf.y), sf.z) * (F.z * _DzFlowK.w);
            bm *= 1.0 - 0.36 * F.z;       // 光點被推到一起會疊亮，收回來：要看的是流動，不是閃一下
        }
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
                float fg = step(5.0, RP.w), S = mix(1.0, _DzRipS, fg);       // 手指的（強度多加 10 當記號）：跟著模型大小、浮出來不是突然跳出來；DEMO 的照原本
                float rz = (rd - age * 140.0 * S) / (18.0 * S);  // 不能用 pow：底數會是負的
                float ring = exp(-rz * rz) * exp(-age * 1.1) * (RP.w - 10.0 * fg) * mix(1.0, 0.6 * min(age / 0.14, 1.0), fg);
                touchD += vec3(rq.x / max(rd, 1.0) * 6.0, 10.0, rq.y / max(rd, 1.0) * 6.0) * (ring * S);
                ringSum += ring;
            }
        }
    }
    disp += touchD;
    msz *= 1.0 + 0.6 * tf + 0.5 * ringSum;
    bm *= 1.0 + 1.2 * tf + 1.8 * ringSum;
    // ---- 色彩波紋：這顆光點現在該用哪一刻的顏色（離模型中央越遠越晚）；正在變色的那一圈亮一下、往外往上推一點 ----
    vec3 gp = vec3(_DzTemp, _DzHue, _DzSat); vec4 pa = _DzPaint, pb = _DzPaint; float pf = 0.0;
    if (_DzCwK.x > 0.5)
    {
        vec2 cq = pr.xz - (_DzZoneOrg.xy + _DzZoneSize.xy * 0.5);
        float cd = length(cq);
        float cf = clamp(cd * _DzCwK.z * _DzCwK.y, 0.0, 22.99), ci = floor(cf);
        vec4 ch = mix(_DzCw[int(ci)], _DzCw[int(ci) + 1], cf - ci);
        gp = ch.xyz; pa = _DzCw3[int(ci)]; pb = _DzCw3[int(ci) + 1]; pf = cf - ci;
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
#ifndef DZ_SIM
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
#endif
    gl_Position = uVP * vec4(pw, 1.0);

    float fade = sin(3.14159 * s);
    float k = sat((_DzCityLight - aUV1.x * 0.25) * 4.0);
    vec3 lc = _DzColHome.rgb;
    lc = (aUV3.x > 0.5) ? _DzColShop.rgb : lc;
    lc = (aUV3.x > 1.5) ? _DzColTower.rgb : lc;
    float sk = sat(silkA * 1.6);
    if (pa.w + pb.w > 0.0) lc = mix(mix(PaintP(lc, aUV3.x, pa), PaintP(_DzSilkCol.rgb, 0.0, pa), sk), mix(PaintP(lc, aUV3.x, pb), PaintP(_DzSilkCol.rgb, 0.0, pb), sk), pf);
    else lc = mix(lc, _DzSilkCol.rgb, sk);               // 飄遠的：從亮心的白紫變成深藍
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
    vec3 col = lc * planK * silkB * fade * k * aUV3.y * _DzBR * max(_DzBright, 0.0) * (0.6 + 1.3 * crest) / (0.6 + 0.4 * m0) * max(bm, 0.0) * vis * pk;
#ifdef DZ_SIM
#ifdef DZ_LINE
    col *= uv0.x * 2.5;                                   // 越長的線越淡
#endif
    tP = vec4(gl_Position.xy, dist, gl_Position.w);
    tC = uvec2(packHalf2x16(col.rg), packHalf2x16(vec2(col.b, hs0 / max(dist, 1e-6) * 1024.0)));
#else
    vCol = col * areaK;
    vC = c;
#endif
}
#ifdef DZ_LINE2
void main()
{
    bool e = (gl_VertexID & 2) != 0;
    if (e) { aV = pV; aUV0 = p0; aUV1 = p1; aUV2 = p2; aUV3 = p3; aUV4 = p4; } else { aV = qV; aUV0 = q0; aUV1 = q1; aUV2 = q2; aUV3 = q3; aUV4 = q4; }
    Core(); vec4 Q = gl_Position;                                                    // 另一端
    if (e) { aV = qV; aUV0 = q0; aUV1 = q1; aUV2 = q2; aUV3 = q3; aUV4 = q4; } else { aV = pV; aUV0 = p0; aUV1 = p1; aUV2 = p2; aUV3 = p3; aUV4 = p4; }
    Core(); vec4 P = gl_Position;                                                    // 這一端（顏色也是這一端的）
    if (min(P.w, Q.w) < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }    // 有一端在鏡頭後面：不畫
    vec2 d = (Q.xy / Q.w - P.xy / P.w) * uScreen * (e ? -0.5 : 0.5); d /= max(length(d), 1e-4);
    float s = (float(gl_VertexID & 1) * 2.0 - 1.0) * (_DzLineW + 1.0);
    gl_Position = vec4(P.xy + vec2(-d.y, d.x) * s * 2.0 / uScreen * P.w, P.zw); vC = vec2(s, 0.0);
}
#endif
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

// DzLines.shader：線條層（柔焦層用 gl.LINES；畫面上看到的用 LINE2：細長方形、邊緣修平）
export const LINES_VS = HEAD + '#define DZ_LINE 1\n' + CORE;
export const LINES_FS = HEAD + FRAG_IN + `
void main()
{
    o = vec4(vCol, 1.0);
}`;

export const LINE2_VS = HEAD + '#define DZ_LINE 1\n#define DZ_LINE2 1\n' + CORE;
export const LINE2_FS = HEAD + FRAG_IN + `
uniform float _DzLineW;
void main()
{
    o = vec4(vCol * clamp(_DzLineW + 0.5 - abs(vC.x), 0.0, 1.0), 1.0);
}`;

// ---------------------------------------------------------------- 0.74 一格只算一次
//   每顆光點的位置、大小、顏色要算一大串（六種動態、絲霧、手指、波紋、規劃的光色…）。以前畫面、柔焦兩道，每顆各算四個角＝同一顆算 8 次；修平的線也是 8 次
//   現在每顆光點、每條線的兩端先各算一次存起來（transform feedback），兩道都直接拿去畫；光點一顆就是一個「點」，不用四個角。畫出來的樣子一樣
//   存的 24 位元組：tP＝(畫面位置 x、y，離鏡頭幾公尺，深度 w)、tC＝四個半精度 (顏色 r、g、b，半徑÷距離×1024)；深度 z 用 w 換算（uZw）
export const SIM_VS = HEAD + '#define DZ_SIM 1\n' + CORE;
export const SIML_VS = HEAD + '#define DZ_SIM 1\n#define DZ_LINE 1\n' + CORE;
export const SIM_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0); }`;
const LITE = `
uniform vec2 uZw;
`;
export const DOT_VS = HEAD + LITE + `
layout(location = 0) in vec4 tP; layout(location = 1) in vec4 tC;
uniform float _DzMinK, uPtK;         // 最小點徑（每公尺距離幾公尺）、1 公尺外的 1 公尺在這張圖上有多少像素
out vec3 vCol;
void main()
{
    float r0 = tC.w / 1024.0, r = max(r0, _DzMinK);
    gl_Position = vec4(tP.xy, uZw.x * tP.w + uZw.y, tP.w);
    gl_PointSize = 2.0 * r * tP.z / tP.w * uPtK;
    vCol = tC.rgb * (r0 * r0 / (r * r));                  // 被放大的點：總亮度不變
}`;
export const DOT_FS = HEAD + `
in vec3 vCol;
out vec4 o;
void main()
{
    vec2 c = gl_PointCoord * 2.0 - 1.0;                   // 實心圓點，跟 SPLAT_FS 一樣
    o = vec4(vCol * sat((1.0 - dot(c, c)) * 3.0), 1.0);
}`;
export const DOTG_FS = HEAD + `
in vec3 vCol;
out vec4 o;
void main()
{
    vec2 c = gl_PointCoord * 2.0 - 1.0;                   // 柔焦層，跟 GLOW_FS 一樣
    o = vec4(vCol * exp(-dot(c, c) * 3.0), 1.0);
}`;
// 柔焦層的線（gl.LINES）、畫面上的線（細長方形、邊緣修平）
export const LINEG_VS = HEAD + LITE + `
layout(location = 0) in vec4 tP; layout(location = 1) in vec4 tC;
uniform float _DzLine, _DzLineK;
out vec2 vC; out vec3 vCol;
void main()
{
    gl_Position = vec4(tP.xy, uZw.x * tP.w + uZw.y, tP.w);
    vC = vec2(0.0); vCol = tC.rgb * (max(_DzLine, 0.0) * _DzLineK);
}`;
export const LINEQ_VS = HEAD + LITE + `
layout(location = 0) in vec4 aP; layout(location = 1) in vec4 aC; layout(location = 2) in vec4 bP; layout(location = 3) in vec4 bC;
uniform vec2 uScreen; uniform float _DzLine, _DzLineK, _DzLineW;      // LineW＝線的半寬（像素）
out vec2 vC; out vec3 vCol;
void main()
{
    bool e = (gl_VertexID & 2) != 0;
    vec4 P = e ? bP : aP, Q = e ? aP : bP;                                           // 這一端、另一端
    vC = vec2(0.0); vCol = vec3(0.0);
    if (min(P.w, Q.w) < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }    // 有一端在鏡頭後面：不畫
    vec2 d = (Q.xy / Q.w - P.xy / P.w) * uScreen * (e ? -0.5 : 0.5); d /= max(length(d), 1e-4);
    float s = (float(gl_VertexID & 1) * 2.0 - 1.0) * (_DzLineW + 0.55);              // LINE2_FS 在半寬＋0.5 以外是 0，不用多畫
    gl_Position = vec4(P.xy + vec2(-d.y, d.x) * s * 2.0 / uScreen * P.w, uZw.x * P.w + uZw.y, P.w);
    vC = vec2(s, 0.0); vCol = (e ? bC.rgb : aC.rgb) * (max(_DzLine, 0.0) * _DzLineK);
}`;

// DzDepthOnly.shader：實體模型的遮擋網格，只寫深度（畫的時候 colorMask 全關）
export const DEPTH_VS = HEAD + `
uniform mat4 uVP, uObjToWorld;
layout(location = 0) in vec3 aV;
void main() { gl_Position = uVP * (uObjToWorld * vec4(aV, 1.0)); }`;
export const DEPTH_FS = HEAD + `
out vec4 o;
void main() { o = vec4(0.0, 0.0, 0.0, 0.0); }`;
// 桌上只擺了幾片：沒擺的那幾片不能擋住後面（只有這時候才用，平常用上面那個比較快的）
export const DEPTHP_VS = HEAD + `
uniform mat4 uVP, uObjToWorld;
layout(location = 0) in vec3 aV; out vec2 vP;
void main() { gl_Position = uVP * (uObjToWorld * vec4(aV, 1.0)); vP = aV.xz; }`;
export const DEPTHP_FS = HEAD + PIECES + `
in vec2 vP; out vec4 o;
void main() { if (PieceK(vP) < 0.5) discard; o = vec4(0.0); }`;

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

// 第 2 道 fragComp：兩層模糊加起來疊回畫面（Blend One One）
export const COMP_FS = HEAD + BLIT_IN + `
uniform sampler2D _DzGlow2;
uniform float _DzGlow;           // 柔焦強度
uniform vec4 _DzGlowMix;         // x＝近的一層（窄）、y＝遠的一層（寬）
void main()
{
    vec3 c = (texture(_MainTex, vUV).rgb * _DzGlowMix.x + texture(_DzGlow2, vUV).rgb * _DzGlowMix.y) * max(_DzGlow, 0.0);
    o = vec4(c, 1.0);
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
out vec2 vR; out vec3 vOp; out vec3 vVd; out float vZb; out vec2 vPc;
void main()
{
    gl_Position = uVP * (uObjToWorld * vec4(aV, 1.0));
    float m = max(_DzMeter, 1e-6);
    vR = aV.xz / m; vOp = aV / m; vPc = aV.xz;
    vec3 camO = (inverse(uObjToWorld) * vec4(uCamPos, 1.0)).xyz;
    vVd = camO - aV;
    vZb = aZ;
    if (_DzDiagram <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const ZONE_FS = HEAD + PIECES + `
uniform float _DzDiagram; uniform sampler2D _DzZoneFine; uniform vec4 _DzZoneSize; uniform vec4 _DzZoneOrg; uniform vec4 _DzZoneCol[4]; uniform vec4 _DzZoneBW, _DzZoneBL;
in vec2 vR; in vec3 vOp; in vec3 vVd; in float vZb; in vec2 vPc;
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
    o = vec4(c, a * PieceK(vPc));
}`;
