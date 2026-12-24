// 辨識的背景執行緒：C++ 引擎（WebAssembly）。找關鍵點的 AI 在另一條（ar.net.js），用專線問它
//   一張畫面怎麼走（什麼時候看 AI、什麼時候在背景核對）寫在 dzm-engine.js 的 Flow，Node 測試跑的是同一份
import createDzm from '../vendor/dzm11/dzm.mjs';
import { Engine, Flow, MODELS } from './dzm-engine.js';
import { fetchBytes as getBytes, NETLOG } from './net.js';

let eng = null, flow = null, port = null, camKey = '', t0 = -1, nid = 0;
const ask = new Map();
const fetchBytes = async u => new Uint8Array(await getBytes(u));
const ai = input => new Promise((res, rej) => { const id = ++nid; ask.set(id, { res, rej }); port.postMessage({ id, input: input.buffer }, [input.buffer]); });
const down = why => { for (const a of ask.values()) a.rej(new Error(why)); ask.clear(); };

async function init(base, model, pt) {
    const md = MODELS[model] || MODELS.T21, say = s => postMessage({ type: 'status', text: s });
    say('載入辨識引擎…'); port = pt;
    const netReady = new Promise(res => {
        port.onmessage = e => { const m = e.data; if ('ready' in m) return res(m); const a = ask.get(m.id); if (!a) return; ask.delete(m.id); if (m.error) a.rej(new Error(m.error)); else a.res({ hm: new Float32Array(m.hm), ms: m.ms }); };
    });
    const [M, track, region, height] = await Promise.all([createDzm(), ...[md.track, md.region, md.height].map(f => f && fetchBytes(base + f + '.bytes'))]);
    eng = new Engine(M, track, region, height); eng.applyParams(md, true);
    say('載入 AI 模型…');
    const nr = await netReady;
    if (!nr.ready) { eng.setParam('use_net', 0); eng.setParam('use_guide', 1); say('AI 模型載不起來，改用對準輪廓的方式：' + nr.text); }
    flow = new Flow(eng, md, nr.ready ? ai : null);
    postMessage({ type: 'ready', net: nr.ready, threads: nr.threads, dl: [...NETLOG.splice(0), ...(nr.dl || [])] });
}

async function frame(m) {
    const key = [m.w, m.h, m.fx.toFixed(2), m.fy.toFixed(2), m.cx.toFixed(1), m.cy.toFixed(1)].join(',');
    if (key !== camKey) { camKey = key; eng.setCamera(m.w, m.h, m.fx, m.fy, m.cx, m.cy); if (m.f0) eng.setParam('sh_focal0', m.f0); flow.reset(); }
    if (t0 < 0) t0 = m.ts;
    const gray = new Uint8Array(m.gray), r = await flow.frame({ gray, w: m.w, T: m.T, vio: m.vio, up: m.up, now: m.ts - t0 });
    postMessage({ type: 'result', id: m.id, ...r, gray: m.gray }, [m.gray]);
}

onmessage = async e => {
    const m = e.data;
    try {
        if (m.type === 'init') await init(m.base, m.model, m.port);
        else if (m.type === 'frame') await frame(m);
        else if (m.type === 'reset') flow?.reset();
        else if (m.type === 'param') eng?.setParam(m.name, m.value);
        else if (m.type === 'netdown') down(m.text);
    } catch (err) { postMessage({ type: 'error', text: String(err && err.message || err), id: m.id }); }
};
