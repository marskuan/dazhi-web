// 找關鍵點的 AI（onnxruntime-web）自己一條背景執行緒：追蹤的時候引擎一直跑，AI 在旁邊慢慢看，不會卡住畫面
//   跟 ar.worker.js 用一條專線（MessagePort）講話：收 { id, input }（256×256 的灰階）、回 { id, hm }（每個關鍵點一張 64×64 的熱度圖）
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { NET, MODELS } from './dzm-engine.js';
import { fetchBytes, NETLOG } from './net.js';
import { joinNet16 } from './net16.js';

let sess = null, port = null, line = Promise.resolve();
onmessage = async e => {
    const m = e.data; if (m.type !== 'init') return;
    port = m.port;
    try {
        const md = MODELS[m.model] || MODELS.T21, wasm = new URL('../vendor/ort/', import.meta.url).href;
        fetch(wasm + 'ort-wasm-simd-threaded.wasm').then(r => r.arrayBuffer()).catch(() => { });      // AI 的執行程式（3.8 MB）跟模型一起開始下載
        const [g, w] = await Promise.all([fetchBytes(m.base + md.net + '.g'), fetchBytes(m.base + md.net + '.w16')]);
        ort.env.wasm.wasmPaths = wasm; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
        sess = await ort.InferenceSession.create(joinNet16(g, w), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
        port.onmessage = q => { line = line.then(() => run(q.data)); };                            // 一次算一張，後到的排隊
        port.postMessage({ ready: true, threads: ort.env.wasm.numThreads, dl: NETLOG.splice(0) });
    } catch (err) { port.postMessage({ ready: false, text: String(err && err.message || err) }); }
};
async function run({ id, input }) {
    const t = performance.now();
    try { const o = await sess.run({ input: new ort.Tensor('float32', new Float32Array(input), [1, 1, NET, NET]) }), hm = o.heatmaps.data.slice(); port.postMessage({ id, hm: hm.buffer, ms: performance.now() - t }, [hm.buffer]); }
    catch (err) { port.postMessage({ id, error: String(err && err.message || err) }); }
}
