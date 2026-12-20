// 把 tools/split_net16.py 拆開的 AI 模型組回來：kpnet.g（權重填 0 的模型）＋ kpnet.w16（半精度權重）→ 一般的 onnx 模型
//   手機只要下載約 5.5 MB（原本 10.7 MB）；權重從單精度變半精度，最大差 0.001
let H2F = null;
function halfTable() {
    const t = new Float32Array(65536);
    for (let h = 0; h < 65536; h++) {
        const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
        t[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
    }
    return t;
}
// g、w16：ArrayBuffer；回傳 Uint8Array（就是原本的 kpnet.onnx，只是權重是半精度換回來的）
export function joinNet16(g, w16) {
    H2F ??= halfTable();
    const out = new Uint8Array(g.slice(0)), dv = new DataView(out.buffer), hv = new DataView(w16);
    const n = hv.getUint32(0, true);
    let p = 4 + n * 8;
    for (let i = 0; i < n; i++) {
        const at = hv.getUint32(4 + i * 8, true), cnt = hv.getUint32(8 + i * 8, true);
        for (let k = 0; k < cnt; k++, p += 2) dv.setFloat32(at + k * 4, H2F[hv.getUint16(p, true)], true);
    }
    return out;
}
