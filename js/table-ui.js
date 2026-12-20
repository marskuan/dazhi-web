// 調光介面裡「桌上模型光點」專用的控制（Unity 版 DzControlUI 的 大小／特效／動態 三組）
//   DzControlUI 下方一排七顆鈕：亮度、大小、特效、白平衡、彩度、色相、動態。
//   亮度、白平衡、彩度、色相、還有「大小」組裡的密度，index.html 的面板已經有了，這裡不重複做；這裡做剩下的：
//     大小：光點大小、線條　　特效：柔焦、範圍、拖影、條紋、條紋長　　動態：模式（六種）、強度、速度
//   跟 App 一樣：點一顆鈕打開那一組的滑桿卡，再點一次收起；一次只開一組；鈕上顯示目前的數值
//   跟 App 不一樣：App 每條滑桿右邊各有一顆「預設」，這裡照 index.html 面板的做法，每組一顆「回到預設」
//   存檔：跟 App 的 PlayerPrefs 同樣的名稱（dz_size、dz_mode…、dz_ver＝5），存在 localStorage
import { tablePrm, applyTableParams, applyStyle, STYLES, Modes, roundToInt } from './table.js';

const PREF_VER = 5;   // 5＝藍紫絲霧風格（舊風格存的滑桿數值不沿用）
const f = Math.fround;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const pct = v => roundToInt(f(f(v) * 100)) + '%';                   // Mathf.RoundToInt(v * 100f) + "%"
const mul = v => f(v).toFixed(1) + '×';                             // v.ToString("0.0") + "×"

// key＝存檔用的名稱（跟 App 一樣）；prop＝tablePrm 的欄位；def＝DzControlUI.Define 寫的預設（啟動時會被「目前風格的數值」蓋掉）
const makeGroups = () => [
    { name: '大小', rows: [
        { key: 'size', name: '光點大小', min: 0.3, max: 4, def: 0.8, fmt: mul, prop: 'size' },
        { key: 'line', name: '線條', min: 0, max: 2, def: 0, fmt: pct, prop: 'line' } ] },
    { name: '特效', rows: [
        { key: 'glow', name: '柔焦', min: 0, max: 3, def: 2.2, fmt: pct, prop: 'glow' },
        { key: 'glowR', name: '範圍', min: 0.3, max: 3, def: 1.8, fmt: mul, prop: 'glowSize' },
        { key: 'streak', name: '拖影', min: 0, max: 3, def: 1.5, fmt: pct, prop: 'streak' },
        { key: 'drip', name: '條紋', min: 0, max: 2, def: 0.5, fmt: pct, prop: 'drip' },
        { key: 'dripL', name: '條紋長', min: 0.05, max: 0.8, def: 0.35, fmt: pct, prop: 'dripLen' } ] },
    { name: '動態', modes: true, rows: [
        { key: 'motAmp', name: '強度', min: 0, max: 2, def: 1, fmt: pct, prop: 'motAmp' },
        { key: 'motSpd', name: '速度', min: 0, max: 3, def: 1, fmt: mul, prop: 'motSpeed' } ] },
];

// 沿用 style.css：.pill（膠囊鈕）、#panel label 的格線（名稱 58px｜滑桿｜數值 56px）、--acc、--line
//   掛在 #panel 外面時 #panel label 那幾條吃不到，所以 .tui 底下再寫一次同樣的格線
const CSS = `
.tui { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line, rgba(255, 255, 255, 0.14)); }
.tui label { display: grid; grid-template-columns: 58px 1fr 56px; align-items: center; gap: 8px; font-size: 14px; padding: 5px 0; }
.tui output { text-align: right; font-variant-numeric: tabular-nums; opacity: 0.85; }
.tui input[type=range] { width: 100%; accent-color: var(--acc, #ffc27a); height: 28px; }
.tui-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.tui-tab { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 8px 4px; background: rgba(255, 255, 255, 0.10); border: 1px solid transparent; }
.tui-tab b { font-size: 14px; font-weight: 600; }
.tui-tab i { font-size: 12px; font-style: normal; font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, 0.62); }
.tui-tab.on { background: rgba(255, 194, 122, 0.28); border-color: var(--acc, #ffc27a); }
.tui-tab.on b { color: var(--acc, #ffc27a); }
.tui-card { padding-top: 8px; }
.tui-card[hidden] { display: none; }
.tui-pick { display: grid; grid-template-columns: 58px 1fr; align-items: center; gap: 8px; font-size: 14px; padding: 5px 0; }
.tui-chips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.tui-chip { padding: 8px 0; font-size: 14px; font-weight: 700; background: rgba(255, 255, 255, 0.13); border: 1px solid transparent; }
.tui-chip.on { background: var(--acc, #ffc27a); color: #1f140d; }
.tui-reset { margin-top: 6px; width: 100%; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line, rgba(255, 255, 255, 0.14)); }
`;
let seq = 0;

// 在 container 裡建出控制。onChange(欄位名, 新的值)：每次使用者改了什麼就呼叫（tablePrm 已經改好、也已經 applyTableParams()）
//   opts.save＝false：不讀也不寫 localStorage（截圖對照時用，數值才不會被上次存的蓋掉）
//   opts.styleSwitch＝true：多一排「風格」切換（原本／藍紫絲霧）。App 的調光介面沒有這個（風格是啟動時套用一次），所以預設不顯示
//   回傳 { el, refresh(), reset(), save(), close() }
export function mountTableUI(container, onChange, opts = {}) {
    const doc = container.ownerDocument;
    if (!doc.getElementById('tui-style')) { const st = doc.createElement('style'); st.id = 'tui-style'; st.textContent = CSS; doc.head.appendChild(st); }
    const useStore = opts.save !== false;
    const store = {
        get(k) { if (!useStore) return null; try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { if (!useStore) return; try { localStorage.setItem(k, String(v)); } catch (e) { /* 無痕模式等存不了就算了 */ } },
    };
    const num = (k, d) => { const s = store.get(k), v = s === null ? NaN : parseFloat(s); return Number.isFinite(v) ? v : d; };
    const groups = makeGroups(), rows = groups.flatMap(g => g.rows);
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    let open = null;

    // ---- DzControlUI.Save／Load
    function save() {
        for (const p of rows) store.set('dz_' + p.key, tablePrm[p.prop]);
        store.set('dz_mode', tablePrm.motionMode);
    }
    // 先套視覺風格：風格給的數值就是各滑桿的「預設」（回到預設會回到這裡），再蓋上使用者自己調過存下來的
    function load() {
        const fresh = num('dz_ver', 0) !== PREF_VER;
        applyStyle(tablePrm.style);
        for (const p of rows) p.def = clamp(tablePrm[p.prop], p.min, p.max);
        const defMode = tablePrm.motionMode;
        for (const p of rows) tablePrm[p.prop] = fresh ? p.def : num('dz_' + p.key, p.def);
        tablePrm.motionMode = fresh ? defMode : clamp(Math.round(num('dz_mode', defMode)), 0, 5);
        Modes.snap();
        if (fresh) { store.set('dz_ver', PREF_VER); save(); }
        applyTableParams();
        return defMode;
    }
    load();

    // ---- 建介面
    const root = el('div', 'tui');
    const chips = [], styleChips = [];
    if (opts.styleSwitch) {
        const row = el('div', 'tui-pick'); row.appendChild(el('span', '', '風格'));
        const box = el('div', 'tui-chips'); box.style.gridTemplateColumns = 'repeat(2, 1fr)'; row.appendChild(box);
        STYLES.forEach((s, i) => {
            const b = el('button', 'pill tui-chip', s.name); b.type = 'button'; box.appendChild(b); styleChips.push(b);
            b.addEventListener('click', () => {
                applyStyle(i);                                               // 風格的數值＝新的預設，滑桿全部回到那裡
                for (const p of rows) { p.def = clamp(tablePrm[p.prop], p.min, p.max); tablePrm[p.prop] = p.def; if (p.tick) p.tick.value = p.def; }
                applyTableParams(); refresh(); save(); onChange?.('style', i);
            });
        });
        root.appendChild(row);
    }
    const tabs = el('div', 'tui-tabs'); root.appendChild(tabs);
    for (const g of groups) {
        const tab = el('button', 'pill tui-tab'); tab.type = 'button';
        tab.appendChild(el('b', '', g.name)); g.val = tab.appendChild(el('i', '', ''));
        tabs.appendChild(tab); g.tab = tab;
        tab.addEventListener('click', () => { open = open === g ? null : g; refresh(); });
    }
    for (const g of groups) {
        const card = el('div', 'tui-card'); card.hidden = true; g.card = card; root.appendChild(card);
        if (g.modes) {   // 動態模式：一排膠囊鈕，切換時慢慢過渡（Modes.update 每幀做交叉淡化）
            const row = el('div', 'tui-pick'); row.appendChild(el('span', '', '模式'));
            const box = el('div', 'tui-chips'); row.appendChild(box);
            Modes.names.forEach((nm, m) => {
                const b = el('button', 'pill tui-chip', nm); b.type = 'button'; box.appendChild(b); chips.push(b);
                b.addEventListener('click', () => { Modes.set(m); applyTableParams(); refresh(); save(); onChange?.('motionMode', m); });
            });
            card.appendChild(row);
        }
        for (const p of g.rows) {
            const lab = el('label'); lab.appendChild(el('span', '', p.name));
            const s = el('input'); s.type = 'range'; s.min = p.min; s.max = p.max; s.step = 0.01;
            // 預設值的小刻度
            const dl = el('datalist'); dl.id = 'tui-dl-' + (seq++); p.tick = dl.appendChild(el('option')); p.tick.value = p.def; s.setAttribute('list', dl.id);
            p.slider = s; p.out = el('output');
            lab.appendChild(s); lab.appendChild(p.out); lab.appendChild(dl); card.appendChild(lab);
            s.addEventListener('input', () => { tablePrm[p.prop] = +s.value; applyTableParams(); refresh(p); onChange?.(p.prop, tablePrm[p.prop]); });
            s.addEventListener('change', save);
        }
        const rb = el('button', 'pill tui-reset', '回到預設'); rb.type = 'button'; card.appendChild(rb);
        rb.addEventListener('click', () => resetGroup(g));
    }
    container.appendChild(root);

    function resetGroup(g) {
        for (const p of g.rows) { tablePrm[p.prop] = p.def; onChange?.(p.prop, p.def); }
        applyTableParams(); refresh(); save();
    }
    // 把畫面上的數字、滑桿位置對回 tablePrm（skip＝正在拖的那一條，不要去動它的滑桿）
    function refresh(skip) {
        for (const g of groups) {
            const on = g === open;
            g.tab.classList.toggle('on', on); g.card.hidden = !on;
            g.val.textContent = g.modes ? Modes.names[tablePrm.motionMode] : g.rows[0].fmt(tablePrm[g.rows[0].prop]);
            for (const p of g.rows) {
                p.out.textContent = p.fmt(tablePrm[p.prop]);
                if (p !== skip && Math.abs(+p.slider.value - tablePrm[p.prop]) > 0.005) p.slider.value = tablePrm[p.prop];
            }
        }
        chips.forEach((b, m) => b.classList.toggle('on', m === tablePrm.motionMode));
        styleChips.forEach((b, i) => b.classList.toggle('on', i === tablePrm.style));
    }
    for (const p of rows) p.slider.value = tablePrm[p.prop];
    refresh();
    const onHide = () => save();                                             // OnApplicationPause：離開頁面時存一次
    doc.defaultView?.addEventListener('pagehide', onHide);

    return {
        el: root, refresh: () => refresh(), save,
        reset() { for (const g of groups) resetGroup(g); },
        close() { if (open) save(); open = null; refresh(); },
    };
}
