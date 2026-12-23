// 下載檔案。手機網路常見兩種狀況：
//   1. 連線中途斷掉：瀏覽器丟「Failed to fetch」→ 自動重試
//   2. 連線沒斷、資料卻不再進來：瀏覽器不會報錯，會一直等下去 → 一段時間沒收到新資料就中斷重抓
//   都不行才丟錯誤，訊息寫出是哪個檔
const WAIT = [700, 1800, 4000];
const HEAD_MS = 15000;     // 送出後這麼久還沒回應 → 重抓
const STALL_MS = 10000;    // 下載中這麼久沒有新資料 → 重抓
const name = url => String(url).split('?')[0].split('/').slice(-2).join('/');

// 每個下載完的檔記一筆（檔名、位元組、開始和結束的時間；時間用絕對毫秒，主程式和背景執行緒才能放在一起比）
export const NETLOG = [];
// 這個執行緒到目前為止收到的位元組（畫面上顯示「已下載幾 MB」用）
export const NETBYTES = { n: 0 };
const now = () => performance.timeOrigin + performance.now();

class NetError extends Error { constructor(msg, final) { super(msg); this.final = final; } }

async function once(url) {
    const ac = new AbortController();
    let why = '超過 ' + HEAD_MS / 1000 + ' 秒沒有回應', timer = setTimeout(() => ac.abort(), HEAD_MS);
    const kick = () => { clearTimeout(timer); timer = setTimeout(() => { why = '超過 ' + STALL_MS / 1000 + ' 秒沒有收到資料'; ac.abort(); }, STALL_MS); };
    try {
        let r;
        try { r = await fetch(url, { signal: ac.signal }); }
        catch (e) { throw new NetError('下載 ' + name(url) + ' 時網路中斷（' + (ac.signal.aborted ? why : e && e.message || e) + '）', false); }
        if (!r.ok) throw new NetError('讀不到 ' + name(url) + '（HTTP ' + r.status + '）', r.status < 500);
        const type = r.headers.get('content-type') || '';
        kick();
        if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); NETBYTES.n += b.byteLength; return { buf: b, type }; }
        const rd = r.body.getReader(), parts = []; let n = 0;
        try {
            for (; ;) {
                const { done, value } = await rd.read();
                if (done) break;
                parts.push(value); n += value.byteLength; NETBYTES.n += value.byteLength; kick();
            }
        } catch (e) { throw new NetError('下載 ' + name(url) + ' 時網路中斷（' + (ac.signal.aborted ? why : e && e.message || e) + '）', false); }
        const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.byteLength; }
        return { buf, type };
    } finally { clearTimeout(timer); }
}
async function get(url) {
    const t0 = now();
    let last = null;
    for (let i = 0; i <= WAIT.length; i++) {
        try {
            const r = await once(url);
            NETLOG.push({ f: name(url), b: r.buf.byteLength, s: t0, e: now() });
            return r;
        } catch (e) {
            last = e instanceof NetError ? e : new NetError('下載 ' + name(url) + ' 失敗（' + (e && e.message || e) + '）', false);
            if (last.final) break;                          // 404 之類：重試也沒用
        }
        if (i < WAIT.length) await new Promise(r => setTimeout(r, WAIT[i]));
    }
    throw last;
}
// 每個模型的資料檔開頭。內容有改就換名字（手機會把 data/ 存起來，同名的不會再下載）：M50b＝12-23 正在列印的那四片（山 10 公尺以上每 5 公尺一階）
export const FILES = { T21: 'T21', M50: 'M50b' };
export async function fetchBytes(url) { const r = await get(url); return r.buf.buffer; }
export async function fetchBlob(url) { const r = await get(url); return new Blob([r.buf], { type: r.type }); }
export async function fetchText(url) { const r = await get(url); return new TextDecoder().decode(r.buf); }
