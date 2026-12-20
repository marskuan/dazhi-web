// 下載檔案：手機網路不穩時，瀏覽器會直接丟「Failed to fetch」（連線中途斷掉），這裡自動重試幾次；
//   還是不行就在錯誤訊息寫出是哪個檔，才知道卡在哪裡
const WAIT = [700, 1800, 4000];
const name = url => String(url).split('?')[0].split('/').slice(-2).join('/');
// 每個下載完的檔記一筆（檔名、位元組、開始和結束的時間；時間用絕對毫秒，主程式和背景執行緒才能放在一起比）
export const NETLOG = [];
const now = () => performance.timeOrigin + performance.now();
async function logged(url, read) {
    const t0 = now(), v = await read();
    NETLOG.push({ f: name(url), b: v.byteLength ?? v.size ?? v.length, s: t0, e: now() });
    return v;
}

export async function fetchOk(url, opt) {
    let last = null;
    for (let i = 0; i <= WAIT.length; i++) {
        try {
            const r = await fetch(url, opt);
            if (r.ok) return r;
            last = new Error('讀不到 ' + name(url) + '（HTTP ' + r.status + '）');
            if (r.status < 500) throw last;                 // 404 之類：重試也沒用
        } catch (e) {
            if (e === last) throw e;
            last = new Error('下載 ' + name(url) + ' 時網路中斷（' + (e && e.message || e) + '）');
        }
        if (i < WAIT.length) await new Promise(r => setTimeout(r, WAIT[i]));
    }
    throw last;
}
// 連內容一起讀完才算成功（大檔讀到一半斷掉也會重試）
export async function fetchBytes(url) {
    let last = null;
    for (let i = 0; i < 3; i++) {
        try { return await logged(url, async () => (await fetchOk(url)).arrayBuffer()); }
        catch (e) { last = e; if (/HTTP 4/.test(e.message)) break; }
    }
    throw last;
}
export async function fetchBlob(url) {
    let last = null;
    for (let i = 0; i < 3; i++) {
        try { return await logged(url, async () => (await fetchOk(url)).blob()); }
        catch (e) { last = e; if (/HTTP 4/.test(e.message)) break; }
    }
    throw last;
}
export async function fetchText(url) {
    let last = null;
    for (let i = 0; i < 3; i++) {
        try { return await logged(url, async () => (await fetchOk(url)).text()); }
        catch (e) { last = e; if (/HTTP 4/.test(e.message)) break; }
    }
    throw last;
}
