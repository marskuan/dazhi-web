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
    // 載入失敗要重來時：關掉這條執行緒，還在等的都算失敗
    stop() { this.off = true; this.w.terminate(); for (const p of this.wait.values()) p.rej(new Error('已停止')); this.wait.clear(); }
    call(op, args = {}) { return new Promise((res, rej) => { if (this.off) { rej(new Error('已停止')); return; } const id = ++this.seq; this.wait.set(id, { res, rej }); this.w.postMessage({ id, op, ...args }); }); }
    load(status, win) { if (status) this.onStatus = status; return this.call('load', { base: new URL('../data/', import.meta.url).href, win }); }   // win＝新四塊的哪一個視窗
    world() { return this.call('world'); }
    go(x, z, raw = false) { return this.call('go', { x, z, raw }); }       // raw＝就站那一點（不挪到山上視野好的地方）
    defaultPlace() { return this.call('defaultPlace'); }
    enter(o, d) { return this.call('enter', { o, d }); }
    enterHit(h) { return this.call('enterHit', { h }); }
    walk(eye, d, stand, dh, fix, lift) { return this.call('walk', { eye, d, stand, dh, fix, lift }); }
    clear(a, d, s) { return this.call('clear', { a, d, s }); }           // 往 d 直直走（每公尺升高 s），幾公尺後碰到房子或坡坎
    build(pl) { return this.call('build', { pl }); }
    enterAt(x, z) { return this.call('enterAt', { x, z }); }
    sky(src) { return this.call('sky', { src }); }                       // 天空光照的資料 → 回傳模型正中央那一份；之後 build 都會附上那個位置的（skyT）
    skySrc(src) { return this.call('skySrc', { src }); }                 // 換視窗：只給資料，不重算中央那一份
    farDay(eye, w) { return this.call('farDay', { eye, w }); }                 // 0.80 原貌：遠處白天的樣子
    skyAt(stand) { return this.call('skyAt', { stand }); }
    mapLines() { return this.call('mapLines'); }
}
