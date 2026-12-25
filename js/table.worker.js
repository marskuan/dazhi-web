// 背景執行緒：桌上模型的光點排成要畫的樣子（table.js 的 arrange），算完就關掉
import { arrange } from './table.js';
self.onmessage = e => {
    const { pts, mesh, four } = e.data, d = arrange(pts, mesh, four), { o, r } = d;
    self.postMessage(d, [...new Set([o.pos, o.idx, r.splat, r.lines, r.dotKey, r.segKey].map(a => a.buffer))]);
};
self.postMessage('open');
