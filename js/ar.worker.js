// 辨識的背景執行緒：C++ 引擎（WebAssembly）＋ AI 關鍵點模型（onnxruntime-web）
//   流程照手機 App（DiyMtApp）：還沒認到模型時，先讓 AI 在這張畫面找關鍵點，再連同關鍵點交給引擎；
//   已經追蹤到就只跑引擎（快）。App 裡 AI 和引擎是同時跑的，這裡只有一條執行緒，所以是先後做
import createDzm from '../vendor/dzm/dzm.mjs';
import { Engine, DZM, NET, MODELS } from './dzm-engine.js';
import * as ort from '../vendor/ort/ort.wasm.min.mjs';

let eng = null, sess = null, camKey = '', lastState = DZM.NO_POSE, netDoneT = -1e9, useNet = true, t0 = -1;
import { fetchBytes as getBytes, NETLOG } from './net.js';
import { joinNet16 } from './net16.js';
const fetchBytes = async u => new Uint8Array(await getBytes(u));

async function init(base, model) {
    const md = MODELS[model] || MODELS.T21;
    const say = s => postMessage({ type: 'status', text: s });
    say('載入辨識引擎…');
    const M = await createDzm();
    // AI 模型（半精度權重，約 5.5 MB）跟辨識資料一起開始下載
    fetch(new URL('../vendor/ort/ort-wasm-simd-threaded.wasm', import.meta.url)).then(r => r.arrayBuffer()).catch(() => { });   // AI 的執行程式（3.8 MB）也先開始下載
    const netP = Promise.all([getBytes(base + md.net + '.g'), getBytes(base + md.net + '.w16')]).then(([g, w]) => joinNet16(g, w));
    netP.catch(() => { });
    const [track, region, height] = await Promise.all(['track', 'region', 'height'].map(f => fetchBytes(base + md.files + '_' + f + '.bytes')));
    eng = new Engine(M, track, region, height);
    eng.applyAppParams(true, md.params);
    say('載入 AI 模型…');
    try {
        ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
        ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
        sess = await ort.InferenceSession.create(await netP, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    } catch (e) { sess = null; useNet = false; eng.setParam('use_net', 0); eng.setParam('use_guide', 1); postMessage({ type: 'status', text: 'AI 模型載不起來，改用對準輪廓的方式：' + e.message }); }
    postMessage({ type: 'ready', net: !!sess, threads: ort.env.wasm.numThreads, dl: NETLOG.splice(0) });
}

async function frame(m) {
    const key = [m.w, m.h, m.fx.toFixed(2), m.fy.toFixed(2), m.cx.toFixed(1), m.cy.toFixed(1)].join(',');
    if (key !== camKey) { camKey = key; eng.setCamera(m.w, m.h, m.fx, m.fy, m.cx, m.cy); eng.reset(); lastState = DZM.NO_POSE; }
    if (t0 < 0) t0 = m.ts;
    eng.setParam('now', m.ts - t0);
    const gray = new Uint8Array(m.gray);
    let kps = null, netMs = 0;
    if (sess && useNet && lastState !== DZM.TRACKED && m.ts - netDoneT > 0.1) {
        const tA = performance.now();
        const input = eng.makeNetInput(gray, m.w, m.up);
        const out = await sess.run({ input: new ort.Tensor('float32', input, [1, 1, NET, NET]) });
        kps = eng.decodeHeatmaps(out.heatmaps.data);
        netMs = performance.now() - tA; netDoneT = m.ts;
    }
    eng.setGravity(m.vio === 0 ? m.up : null);
    const tB = performance.now();
    const r = eng.process(gray, m.w, m.T, m.vio, kps);
    lastState = r.state;
    postMessage({ type: 'result', id: m.id, ...r, netMs, engMs: performance.now() - tB, kps: kps ? Array.from(kps) : null, gray: m.gray }, [m.gray]);
}

onmessage = async e => {
    const m = e.data;
    try {
        if (m.type === 'init') await init(m.base, m.model);
        else if (m.type === 'frame') await frame(m);
        else if (m.type === 'reset') { eng?.reset(); lastState = DZM.NO_POSE; }
        else if (m.type === 'param') eng?.setParam(m.name, m.value);
    } catch (err) { postMessage({ type: 'error', text: String(err && err.message || err), id: m.id }); }
};
