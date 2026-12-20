// 主程式和街景背景執行緒（street.worker.js）之間的窗口：每個呼叫都回傳 Promise
export class StreetLink {
    constructor() {
        this.w = new Worker(new URL('./street.worker.js', import.meta.url), { type: 'module' });
        this.seq = 0; this.wait = new Map(); this.onStatus = () => { };
        this.w.onmessage = e => {
            const m = e.data;
            if (m.type === 'status') { this.onStatus(m.text); return; }
            const p = this.wait.get(m.id); if (!p) return; this.wait.delete(m.id);
            if (m.ok) p.res(m.r); else p.rej(new Error(m.error));
        };
        this.w.onerror = e => { for (const p of this.wait.values()) p.rej(new Error('街景執行緒出錯：' + (e.message || ''))); this.wait.clear(); };
    }
    call(op, args = {}) { return new Promise((res, rej) => { const id = ++this.seq; this.wait.set(id, { res, rej }); this.w.postMessage({ id, op, ...args }); }); }
    load(status) { if (status) this.onStatus = status; return this.call('load', { base: new URL('../data/', import.meta.url).href }); }
    world() { return this.call('world'); }
    go(x, z) { return this.call('go', { x, z }); }
    defaultPlace() { return this.call('defaultPlace'); }
    enter(o, d) { return this.call('enter', { o, d }); }
    walk(eye, d, stand, dh) { return this.call('walk', { eye, d, stand, dh }); }
    build(pl) { return this.call('build', { pl }); }
    enterAt(x, z) { return this.call('enterAt', { x, z }); }
    mapPixels() { return this.call('mapPixels'); }
}
