// 辨識引擎（C++ 編成的 WebAssembly，vendor/dzm/dzm.mjs）的 JS 介面。網頁的背景執行緒和 Node 測試共用
//   座標慣例跟 diymt.h 一樣：相機＝OpenCV（x 右、y 下、z 往前）；姿態 X_cam＝R·X_model＋t（R 列優先）
export const DZM = { NO_POSE: 0, TRACKED: 1, EXTENDED: 2, LIMITED: 3 };
export const NET = 256, HM = 64;
// 認得的模型：T21＝原本 24×20 公分那塊；M50＝大直＋劍南 50×50 公分四塊（座標跟 T21 同一套，光點不用搬）
export const MODELS = { T21: { files: 'T21', net: 'kpnet', params: {} }, M50: { files: 'M50', net: 'kpnet50', params: { ai_agree: 10, ai_sure: 8, line_keep: 0.22, ref_orient: 0.9, ref_thr: 2.5, ref_wide: 16, near_n: 150, hm_fit: 1, free_auto: 0, max_tilt: 6, pnp_grav: 1, sure_co: 0.12 } } };

export class Engine {
    // M＝Emscripten 模組；track／region／height＝三個資料檔的 Uint8Array
    constructor(M, track, region, height) {
        this.M = M;
        const put = b => { const p = M._malloc(b.length); M.HEAPU8.set(b, p); return p; };
        const pt = put(track);                              // 引擎會一直用這塊（App 裡也是釘住不放）
        this.h = M._dzm_create_mem(pt, track.length);
        if (!this.h) throw new Error('引擎建立失敗：' + M.UTF8ToString(M._dzm_last_error()));
        if (region) { const p = put(region); if (!M._dzm_region_load_mem(this.h, p, region.length)) throw new Error('輪廓明暗表載入失敗'); M._free(p); }
        if (height) { const p = put(height); if (!M._dzm_height_load_mem(this.h, p, height.length)) throw new Error('高度表載入失敗'); M._free(p); }
        const NK = this.NK = M._dzm_num_keypoints(this.h);     // 關鍵點數量照模型檔（T21 有 9 個、M50 有 25 個）
        this.pGray = 0; this.nGray = 0;
        this.pT = M._malloc(64); this.pUp = M._malloc(12); this.pKps = M._malloc(NK * 3 * 4); this.pRes = M._malloc(72);
        this.pAff = M._malloc(24); this.pNet = M._malloc(NET * NET * 4); this.pHm = M._malloc(NK * HM * HM * 4);
        this.pR = M._malloc(36); this.pt3 = M._malloc(12); this.pName = M._malloc(64); this.pI = M._malloc(4);
    }
    _f32(p, a) { this.M.HEAPF32.set(a, p >> 2); return p; }
    _gray(g) {
        if (g.length > this.nGray) { if (this.pGray) this.M._free(this.pGray); this.nGray = g.length; this.pGray = this.M._malloc(g.length); }
        this.M.HEAPU8.set(g, this.pGray); return this.pGray;
    }
    setCamera(w, h, fx, fy, cx, cy) { this.M._dzm_set_camera(this.h, w, h, fx, fy, cx, cy); }
    setGuide(R9, t3) { this.M._dzm_set_guide(this.h, this._f32(this.pR, R9), this._f32(this.pt3, t3)); }
    setParam(name, v) { this.M.stringToUTF8(name, this.pName, 64); this.M._dzm_set_param(this.h, this.pName, v); }
    reset() { this.M._dzm_reset(this.h); }
    setGravity(up) { this.M._dzm_set_gravity(this.h, up ? this._f32(this.pUp, up) : 0); }
    // 把畫面依重力轉正、縮成 256×256 → AI 的輸入（回傳的陣列是引擎記憶體的複本）
    makeNetInput(gray, stride, up) {
        const M = this.M, pg = this._gray(gray);
        M._dzm_make_net_input(this.h, pg, stride, up ? this._f32(this.pUp, up) : 0, NET, this.pNet, this.pAff);
        return new Float32Array(M.HEAPF32.buffer, this.pNet, NET * NET).slice();
    }
    // AI 輸出的熱度圖（NK×64×64）→ NK 個關鍵點（u, v, 分數）；要接在同一張畫面的 makeNetInput 之後
    decodeHeatmaps(hm) {
        const M = this.M; M.HEAPF32.set(hm, this.pHm >> 2);
        M._dzm_decode_heatmaps(this.h, this.pHm, this.NK, HM, NET, this.pAff, this.pKps);
        return new Float32Array(M.HEAPF32.buffer, this.pKps, this.NK * 3).slice();
    }
    // 處理一張：T＝相機→世界 4×4（列優先；沒有就 null），vio＝0 沒有／1 完整定位／2 只有旋轉；kps＝AI 的關鍵點或 null
    process(gray, stride, T, vio, kps) {
        const M = this.M, pg = this._gray(gray);
        if (T) this._f32(this.pT, T);
        if (kps) this._f32(this.pKps, kps);
        M._dzm_process(this.h, pg, stride, T && vio ? this.pT : 0, T ? vio : 0, kps ? this.pKps : 0, kps ? this.NK : 0, this.pRes);
        const i = this.pRes >> 2, F = M.HEAPF32, I = M.HEAP32;
        return { state: I[i], conf: F[i + 1], R: Array.from(F.subarray(i + 2, i + 11)), t: Array.from(F.subarray(i + 11, i + 14)), ms: F[i + 14], npts: I[i + 15], source: I[i + 16], view: I[i + 17] };
    }
    debugKeys() { const n = this.M._dzm_debug_keys(this.h, this.pI); return { keys: n, inliers: this.M.HEAP32[this.pI >> 2] }; }
    // App 的設定（DiyMtApp.ApplyParams）＋ guide view（南側斜 45°）
    applyAppParams(useNet = true, more = {}) {
        this.setGuide([1, 0, 0, 0, -0.70710678, 0.70710678, 0, -0.70710678, -0.70710678], [-0.12, 0.08131728, 0.23970563]);
        const P = { use_guide: 0, use_net: useNet ? 1 : 0, reg_track: 1, reg_below: 0.30, kp_track: 1, kp_detect: 1, guide_slice: 1, hold_ai: 1, trust_n: 5, gyro_sec: 0.4, fast: 1, fast_low: 0.25, big_cores: 1, ...more };
        for (const k in P) this.setParam(k, P[k]);
    }
}
