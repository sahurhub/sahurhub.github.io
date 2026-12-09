// SKIDFIRE - where bots can go. Built from the solid blocks of a map (world.js), so a new map needs no extra work.
// Points 0.5 m apart on every floor (also roofs and the bottom of the canal), each knowing how much room is above it
// (stand, crouch, or only a slide), and links between them: walk, drop down, or jump. No browser code: the server uses it too.
import { MOVE as M } from './config.js';

const G = 0.5, R = M.radius, H = M.height;
export const WALK = 0, DROP = 1, JUMP = 2;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Nav {
  constructor(world, map) {
    this.world = world; this.map = map;
    this.x0 = map.min[0] + G / 2; this.z0 = map.min[2] + G / 2;
    this.nx = Math.round((map.max[0] - map.min[0]) / G); this.nz = Math.round((map.max[2] - map.min[2]) / G);
    const t = performance.now();
    this.points(); this.links(); this.reach();
    this.ms = Math.round(performance.now() - t);
  }

  // ---- every floor in every column, from the top down
  points() {
    const w = this.world, X = [], Y = [], Z = [], C = [], top = this.map.max[1] + 1, bottom = this.map.min[1] - 1;
    this.col = new Array(this.nx * this.nz);
    for (let i = 0; i < this.nx; i++) for (let k = 0; k < this.nz; k++) {
      const x = this.x0 + i * G, z = this.z0 + k * G, list = [];
      let y = top;
      for (let n = 0; n < 8 && y > bottom; n++) {
        const h = w.ray(x, y, z, 0, -1, 0, y - bottom);
        if (!h) break;
        const fy = y - h.t;
        if (h.ny >= M.steepest) {
          // where the feet really rest: on a slope the player's box stands on its uphill edge, a bit above the middle
          const T = w.sweep(x, fy + 0.5, z, x, fy - 0.2, z, R, 0.1), sy = T.solid ? fy : fy + 0.5 - 0.7 * T.f + 0.004;
          const c = w.fits(x, sy, z, R, H.stand) ? 2 : w.fits(x, sy, z, R, H.crouch) ? 1 : w.fits(x, sy, z, R, H.slide) ? 0 : -1;
          if (c >= 0) { list.push(X.length); X.push(x); Y.push(sy); Z.push(z); C.push(c); }
        }
        y = fy - 0.02;
      }
      this.col[i * this.nz + k] = list;
    }
    this.X = Float32Array.from(X); this.Y = Float32Array.from(Y); this.Z = Float32Array.from(Z); this.C = Uint8Array.from(C); this.n = X.length;
  }

  // ---- links to neighbours
  links() {
    const w = this.world, L = this.link = Array.from({ length: this.n }, () => []);
    const height = (c) => (c === 2 ? H.stand : c === 1 ? H.crouch : H.slide);
    const clear = (ax, ay, az, bx, by, bz, h) => { const T = w.sweep(ax, ay, az, bx, by, bz, R, h); return !T.solid && T.f >= 1; };
    let jumps = 0;
    for (let i = 0; i < this.nx; i++) for (let k = 0; k < this.nz; k++) for (const a of this.col[i * this.nz + k]) {
      const ax = this.X[a], ay = this.Y[a], az = this.Z[a];
      for (const [di, dk] of DIRS) {
        const ii = i + di, kk = k + dk;
        if (ii < 0 || kk < 0 || ii >= this.nx || kk >= this.nz) continue;
        let walked = false;
        for (const b of this.col[ii * this.nz + kk]) {
          const bx = this.X[b], by = this.Y[b], bz = this.Z[b], dy = by - ay, d = Math.hypot(bx - ax, bz - az), h = height(Math.min(this.C[a], this.C[b]));
          if (Math.abs(dy) <= 0.5) {
            const y = Math.max(ay, by) + 0.03;
            if (clear(ax, y, az, bx, y, bz, h) || (h > H.slide && clear(ax, y + M.step, az, bx, y + M.step, bz, h - M.step + 0.1) && clear(bx, y + M.step, bz, bx, y, bz, h))) {
              const cost = d * (this.C[a] === 2 && this.C[b] === 2 ? 1 : Math.min(this.C[a], this.C[b]) === 1 ? 1.6 : 2.5);
              L[a].push(b, WALK, cost); walked = true;
            }
          } else if (dy < -0.5 && clear(ax, ay + 0.03, az, bx, ay + 0.03, bz, height(this.C[a])) && clear(bx, ay + 0.03, bz, bx, by + 0.03, bz, height(this.C[a]))) {
            L[a].push(b, DROP, d + 0.6); walked = true;
          }
        }
        if (walked) continue;
        // no way straight on: try a jump, up onto something or over a low wall
        for (let s = 2; s <= 6; s++) {
          const ji = i + di * s, jk = k + dk * s;
          if (ji < 0 || jk < 0 || ji >= this.nx || jk >= this.nz) break;
          let found = false;
          for (const b of this.col[ji * this.nz + jk]) {
            const dy = this.Y[b] - ay;
            if (dy > 1.0 || dy < -1.5 || this.C[b] < 2 || this.C[a] < 2) continue;
            if (arc(w, ax, ay, az, this.X[b], this.Y[b], this.Z[b])) { L[a].push(b, JUMP, Math.hypot(this.X[b] - ax, this.Z[b] - az) + 2); found = true; jumps++; }
          }
          if (found) break;
        }
      }
    }
    this.jumps = jumps;
  }

  // ---- which points can be reached from the spawn points and back (the rest are roofs nobody can get up to)
  reach() {
    const n = this.n, fwd = new Uint8Array(n), back = new Uint8Array(n), rev = Array.from({ length: n }, () => []);
    for (let a = 0; a < n; a++) for (let j = 0; j < this.link[a].length; j += 3) rev[this.link[a][j]].push(a);
    const seeds = this.map.spawns.map((s) => this.near(s[0], s[1], s[2])).filter((v) => v >= 0);
    const flood = (seen, next) => { const q = [...seeds]; for (const s of seeds) seen[s] = 1; while (q.length) { const a = q.pop(); for (const b of next(a)) if (!seen[b]) { seen[b] = 1; q.push(b); } } };
    flood(fwd, (a) => { const o = []; for (let j = 0; j < this.link[a].length; j += 3) o.push(this.link[a][j]); return o; });
    flood(back, (a) => rev[a]);
    this.ok = new Uint8Array(n); this.good = [];
    for (let a = 0; a < n; a++) if (fwd[a] && back[a]) { this.ok[a] = 1; this.good.push(a); }
    this.spawnNodes = seeds;
  }

  // the nearest point to a place (feet), or -1
  near(x, y, z, onlyGood = false) {
    const ci = Math.round((x - this.x0) / G), ck = Math.round((z - this.z0) / G);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 4 && best < 0; r++) {
      for (let i = ci - r; i <= ci + r; i++) for (let k = ck - r; k <= ck + r; k++) {
        if (Math.max(Math.abs(i - ci), Math.abs(k - ck)) !== r || i < 0 || k < 0 || i >= this.nx || k >= this.nz) continue;
        for (const a of this.col[i * this.nz + k]) {
          if (onlyGood && !this.ok[a]) continue;
          const dy = this.Y[a] - y; if (dy > 0.7 || dy < -3) continue;
          const d = (this.X[a] - x) ** 2 + (this.Z[a] - z) ** 2 + dy * dy * 4;
          if (d < bd) { bd = d; best = a; }
        }
      }
    }
    return best;
  }

  // shortest way from point a to point b: a list of points, or null
  path(a, b) {
    const n = this.n;
    if (!this.g) { this.g = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint32Array(n); this.shut = new Uint32Array(n); this.stamp = 0; this.heap = []; }
    const g = this.g, from = this.from, seen = this.seen, shut = this.shut, st = ++this.stamp, X = this.X, Y = this.Y, Z = this.Z, heap = this.heap;
    const hx = X[b], hy = Y[b], hz = Z[b], est = (v) => Math.hypot(X[v] - hx, (Y[v] - hy) * 0.5, Z[v] - hz);
    heap.length = 0; g[a] = 0; from[a] = -1; seen[a] = st; push(heap, est(a), a);
    while (heap.length) {
      const v = pop(heap);
      if (shut[v] === st) continue;
      if (v === b) { const out = []; for (let u = b; u >= 0; u = from[u]) out.push(u); return out.reverse(); }
      shut[v] = st;
      const L = this.link[v];
      for (let j = 0; j < L.length; j += 3) {
        const u = L[j], c = g[v] + L[j + 2];
        if (shut[u] === st || (seen[u] === st && c >= g[u])) continue;
        seen[u] = st; g[u] = c; from[u] = v; push(heap, c + est(u), u);
      }
    }
    return null;
  }
  kind(a, b) { const L = this.link[a]; for (let j = 0; j < L.length; j += 3) if (L[j] === b) return L[j + 1]; return -1; }
}

// Can a player running at full speed jump from a to b? Follows the jump through the air in small pieces.
function arc(w, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dz = bz - az, D = Math.hypot(dx, dz), v = M.run * 0.92, T = D / v, N = Math.max(4, Math.ceil(D / 0.35));
  let px = ax, py = ay + 0.03, pz = az;
  for (let s = 1; s <= N; s++) {
    const t = T * s / N, qy = ay + 0.03 + M.jump * t - M.gravity / 2 * t * t;
    if (qy < by + 0.08) return false;
    const qx = ax + dx * s / N, qz = az + dz * s / N, S = w.sweep(px, py, pz, qx, qy, qz, R, H.stand);
    if (S.solid || S.f < 1) return false;
    px = qx; py = qy; pz = qz;
  }
  const S = w.sweep(px, py, pz, bx, by + 0.03, bz, R, H.stand);
  return !S.solid && S.f >= 1;
}

// a small heap of [cost, point]
function push(h, f, v) { h.push(f, v); let i = h.length / 2 - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p * 2] <= f) break; h[i * 2] = h[p * 2]; h[i * 2 + 1] = h[p * 2 + 1]; i = p; } h[i * 2] = f; h[i * 2 + 1] = v; }
function pop(h) {
  const v = h[1], lf = h[h.length - 2], lv = h[h.length - 1]; h.length -= 2;
  const n = h.length / 2; if (!n) return v;
  let i = 0;
  for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && h[(c + 1) * 2] < h[c * 2]) c++; if (h[c * 2] >= lf) break; h[i * 2] = h[c * 2]; h[i * 2 + 1] = h[c * 2 + 1]; i = c; }
  h[i * 2] = lf; h[i * 2 + 1] = lv; return v;
}
