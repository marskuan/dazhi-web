// 手指攪動光點（0.74）：模型上鋪一張 96×96 的格子，記著每個地方的水流多快、那裡的光點被帶離原位多少、多亮
//   手指滑過＝推動水流。水壓不扁，被推開的會從兩邊繞回來，自己轉出漩渦；光點順著水流走，手指離開後再滑一段，慢慢流回原位
//   在電腦端算（只算有在動的那一塊），算好放進一張小圖給著色器讀；沒有人碰的時候完全不算
//   單位：真實公尺、秒；x 東、z 北。不碰 WebGL，Node 也能直接測
export const FLOW_N = 96;
const TV = 0.5, TB = 1.15, TE = 0.55;             // 水流多久停下來、光點多久回原位、多久暗回去（秒，剩 37%）
const { min, max, exp, sqrt, abs, floor, ceil } = Math;
export class Flow {
    constructor(N = FLOW_N) {
        const F = () => new Float32Array(N * N);
        Object.assign(this, { N, u: F(), v: F(), u2: F(), v2: F(), p: F(), q: F(), dx: F(), dz: F(), e: F(), data: new Float32Array(N * N * 4) });
        this.x0 = this.z0 = 0; this.side = 1; this.h = 1 / N; this.on = this.dirty = false; this.b = [N, N, -1, -1];
    }
    // 鋪在模型上：四周多留一點，光點被推到外面也有水流
    area(A) {
        const s = max(A.w, A.h) * 1.16, x0 = A.x0 + A.w / 2 - s / 2, z0 = A.z0 + A.h / 2 - s / 2;
        if (this.side === s && this.x0 === x0 && this.z0 === z0) return;
        this.side = s; this.h = s / this.N; this.x0 = x0; this.z0 = z0; this.clear();
    }
    clear() { for (const k of ['u', 'v', 'u2', 'v2', 'p', 'q', 'dx', 'dz', 'e', 'data']) this[k].fill(0); this.on = false; this.dirty = true; this.b = [this.N, this.N, -1, -1]; }
    // 手指從 a 滑到 b（這一小段花 dt 秒），速度 v：s＝手指多粗（公尺）、k＝用力幾成
    brush(ax, az, bx, bz, vx, vz, s, k, dt) {
        const { N, h, u, v, dx, dz, e, b } = this, x0 = this.x0 + h / 2, z0 = this.z0 + h / 2; s = max(s, h * 1.7);
        const sp = sqrt(vx * vx + vz * vz), vm = 7.5 * s * (1 - exp(-sp / (6 * s))) / max(sp, 1e-6), tu = vx * vm, tv = vz * vm;      // 手指再快，水流也有上限
        const R = 3 * s, i0 = max(1, floor((min(ax, bx) - R - x0) / h)), i1 = min(N - 2, ceil((max(ax, bx) + R - x0) / h)), j0 = max(1, floor((min(az, bz) - R - z0) / h)), j1 = min(N - 2, ceil((max(az, bz) + R - z0) / h));
        if (i0 > i1 || j0 > j1) return;
        const lx = bx - ax, lz = bz - az, l2 = max(lx * lx + lz * lz, 1e-9), kv = k * (1 - exp(-dt / 0.022)), kd = k * (1 - exp(-dt / 0.07)), kq = 1 / (2 * s * s), hold = s;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const c = j * N + i, x = x0 + i * h, z = z0 + j * h, t = min(max(((x - ax) * lx + (z - az) * lz) / l2, 0), 1);
            const ox = x - ax - lx * t, oz = z - az - lz * t, d2 = (ox * ox + oz * oz) * kq; if (d2 > 4.4) continue;
            const w = exp(-d2); u[c] += (tu - u[c]) * w * kv; v[c] += (tv - v[c]) * w * kv;
            // 手指底下的光點往外讓開（按著不動也看得到）
            const gx = x + dx[c] - bx, gz = z + dz[c] - bz, g2 = gx * gx + gz * gz, g = sqrt(g2) + 1e-3, out = max(hold * exp(-g2 * kq) - max((dx[c] * gx + dz[c] * gz) / g, 0), 0) * kd / g;
            dx[c] += gx * out; dz[c] += gz * out;
            const f = (0.55 * k - e[c]) * w * kd; if (f > 0) e[c] += f;
        }
        this.on = true; this.b = [min(b[0], i0), min(b[1], j0), max(b[2], i1), max(b[3], j1)];
    }
    step(dt) {
        if (!this.on) return;
        for (let n = max(ceil(dt / 0.034 - 0.01), 1), k = 0; k < n && this.on; k++) this._one(dt / n);      // 畫面慢的時候分兩步，流得才一樣
        this.dirty = true;
    }
    _one(dt) {
        const { N, h, u, v, u2, v2, p, q, dx, dz, e, b, data } = this, i0 = max(1, b[0] - 6), j0 = max(1, b[1] - 6), i1 = min(N - 2, b[2] + 6), j1 = min(N - 2, b[3] + 6);
        // 水壓：流進來的要等於流出去的
        for (let j = j0; j <= j1; j++) for (let c = j * N + i0, z = j * N + i1; c <= z; c++) { q[c] = -0.5 * (u[c + 1] - u[c - 1] + v[c + N] - v[c - N]); p[c] *= 0.8; }
        for (let it = 0; it < 8; it++) for (let j = j0; j <= j1; j++) for (let c = j * N + i0, z = j * N + i1; c <= z; c++) p[c] += 0.375 * (p[c - 1] + p[c + 1] + p[c - N] + p[c + N] + q[c]) - 1.5 * p[c];
        for (let j = j0; j <= j1; j++) for (let c = j * N + i0, z = j * N + i1; c <= z; c++) { u[c] -= 0.5 * (p[c + 1] - p[c - 1]); v[c] -= 0.5 * (p[c + N] - p[c - N]); }
        // 水流帶著自己走，慢慢停下來
        const a = dt / h, ih = 1 / h, fv = exp(-dt / TV), fs = exp(-dt / TB), fe = exp(-dt / TE), m = N - 1.001;
        for (let j = j0; j <= j1; j++) for (let i = i0, c = j * N + i0; i <= i1; i++, c++) {
            let x = i - u[c] * a, y = j - v[c] * a; x = x < 0 ? 0 : x > m ? m : x; y = y < 0 ? 0 : y > m ? m : y;
            const xi = x | 0, yi = y | 0, s = x - xi, t = y - yi, o = yi * N + xi, w0 = (1 - s) * (1 - t) * fv, w1 = s * (1 - t) * fv, w2 = (1 - s) * t * fv, w3 = s * t * fv;
            u2[c] = u[o] * w0 + u[o + 1] * w1 + u[o + N] * w2 + u[o + N + 1] * w3; v2[c] = v[o] * w0 + v[o + 1] * w1 + v[o + N] * w2 + v[o + N + 1] * w3;
        }
        this.u = u2; this.v = v2; this.u2 = u; this.v2 = v;
        // 光點順著水流走（用它現在所在位置的水流），同時慢慢回原位；流得越快越亮
        const ve = 1 / (h * 9), far = 1 / (h * h * 30), g14 = min(dt * 14, 1), eps = h * 0.025, veps = h * 0.05; let n0 = N, n1 = N, n2 = -1, n3 = -1;
        for (let j = j0; j <= j1; j++) for (let i = i0, c = j * N + i0; i <= i1; i++, c++) {
            let x = i + dx[c] * ih, y = j + dz[c] * ih; x = x < 0 ? 0 : x > m ? m : x; y = y < 0 ? 0 : y > m ? m : y;
            const xi = x | 0, yi = y | 0, s = x - xi, t = y - yi, o = yi * N + xi, w0 = (1 - s) * (1 - t), w1 = s * (1 - t), w2 = (1 - s) * t, w3 = s * t;
            const su = u2[o] * w0 + u2[o + 1] * w1 + u2[o + N] * w2 + u2[o + N + 1] * w3, sv = v2[o] * w0 + v2[o + 1] * w1 + v2[o + N] * w2 + v2[o + N + 1] * w3;
            const f = fs / (1 + (dx[c] * dx[c] + dz[c] * dz[c]) * far * dt * 2.2);      // 帶得越遠拉得越緊：推再久也不會跑掉
            const X = dx[c] = dx[c] * f + su * dt, Z = dz[c] = dz[c] * f + sv * dt, sp = sqrt(su * su + sv * sv) * ve, g = sp / (1 + sp); let E = e[c] * fe; if (g > E) E += (g - E) * g14; e[c] = E;
            const d = c * 4; data[d] = X; data[d + 1] = Z; data[d + 2] = E;
            if (abs(X) + abs(Z) > eps || E > 0.006 || abs(u2[c]) + abs(v2[c]) > veps) { if (i < n0) n0 = i; if (j < n1) n1 = j; if (i > n2) n2 = i; if (j > n3) n3 = j; }
        }
        this.b = [n0, n1, n2, n3]; if (n2 < 0) this.clear();
    }
}
