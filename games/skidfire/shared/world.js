// SKIDFIRE - what is solid. Used by the browser and the server: no drawing code in here.
// A map is a list of blocks. A block can be a plain box or have a sloped top and bottom (ramps), and can be turned.
//   { x0, z0, x1, z1,  axis: 'x' | 'z',  b0, b1 (bottom at each end), t0, t1 (top at each end),  yaw (degrees), clip, mat }
// The player is an upright box that does not turn. Sweeping it through the blocks is done by growing each block's
// flat sides by the size of the player and following a single point.

const CELL = 4;
const EPS = 0.001;                                 // stay this far away from every surface
const key = (i, k) => (i + 256) * 512 + (k + 256);

export class World {
  constructor(map) {
    this.map = map;
    this.grid = new Map();
    this.blocks = [];
    this.stamp = 0;
    this.found = [];
    this.T = { f: 1, nx: 0, ny: 0, nz: 0, solid: false, block: null };
    for (const b of map.blocks) this.add(b);
  }

  add(def) {
    const b = makeBlock(def);
    b.mark = 0;
    b.i = this.blocks.length;
    this.blocks.push(b);
    for (let i = Math.floor(b.min[0] / CELL); i <= Math.floor(b.max[0] / CELL); i++) {
      for (let k = Math.floor(b.min[2] / CELL); k <= Math.floor(b.max[2] / CELL); k++) {
        const q = key(i, k);
        let a = this.grid.get(q);
        if (!a) this.grid.set(q, a = []);
        a.push(b);
      }
    }
    return b;
  }

  near(x0, y0, z0, x1, y1, z1) {
    const out = this.found, st = ++this.stamp;
    out.length = 0;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let k = Math.floor(z0 / CELL); k <= Math.floor(z1 / CELL); k++) {
        const a = this.grid.get(key(i, k));
        if (!a) continue;
        for (let n = 0; n < a.length; n++) {
          const b = a[n];
          if (b.mark === st) continue;
          b.mark = st;
          if (b.max[0] < x0 || b.min[0] > x1 || b.max[1] < y0 || b.min[1] > y1 || b.max[2] < z0 || b.min[2] > z1) continue;
          out.push(b);
        }
      }
    }
    return out;
  }

  // Move an upright box (half width r, height h, feet at a) from a to b. Answer: T.f = how far it got (0 to 1), T.n = the
  // surface that stopped it, T.solid = it was already inside something. The answer is overwritten by the next call.
  sweep(ax, ay, az, bx, by, bz, r, h) {
    const T = this.T;
    T.f = 1; T.nx = T.ny = T.nz = 0; T.solid = false; T.block = null;
    const m = 0.01;
    const list = this.near(Math.min(ax, bx) - r - m, Math.min(ay, by) - m, Math.min(az, bz) - r - m, Math.max(ax, bx) + r + m, Math.max(ay, by) + h + m, Math.max(az, bz) + r + m);
    for (let n = 0; n < list.length; n++) {
      const P = list[n].planes;
      let enter = -1, leave = 1, out = false, hit = -1, miss = false;
      for (let i = 0; i < P.length; i += 4) {
        const nx = P[i], ny = P[i + 1], nz = P[i + 2];
        const d = P[i + 3] + Math.abs(nx) * r + Math.abs(nz) * r - (ny < 0 ? ny * h : 0);
        const d1 = nx * ax + ny * ay + nz * az - d, d2 = nx * bx + ny * by + nz * bz - d;
        if (d1 > 0) { out = true; if (d2 >= EPS || d2 >= d1) { miss = true; break; } } else if (d2 <= 0) continue;
        if (d1 > d2) { const f = (d1 - EPS) / (d1 - d2); if (f > enter) { enter = f; hit = i; } } else { const f = (d1 + EPS) / (d1 - d2); if (f < leave) leave = f; }
      }
      if (miss) continue;
      if (!out) { T.solid = true; T.f = 0; T.block = list[n]; return T; }
      if (hit >= 0 && enter < leave && enter < T.f) { T.f = enter < 0 ? 0 : enter; T.nx = P[hit]; T.ny = P[hit + 1]; T.nz = P[hit + 2]; T.block = list[n]; }
    }
    return T;
  }

  fits(x, y, z, r, h) { return !this.sweep(x, y, z, x, y, z, r, h).solid; }

  // First surface along a straight line (bullets, sight). Direction must have length 1. Returns { t, nx, ny, nz, block } or null.
  ray(ox, oy, oz, dx, dy, dz, max) {
    let best = max, hit = null;
    const st = ++this.stamp;
    let i = Math.floor(ox / CELL), k = Math.floor(oz / CELL);
    const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1, ex = Math.abs(dx) > 1e-9, ez = Math.abs(dz) > 1e-9;
    const tdx = ex ? CELL / Math.abs(dx) : Infinity, tdz = ez ? CELL / Math.abs(dz) : Infinity;
    let tx = ex ? (dx > 0 ? (i + 1) * CELL - ox : ox - i * CELL) / Math.abs(dx) : Infinity;
    let tz = ez ? (dz > 0 ? (k + 1) * CELL - oz : oz - k * CELL) / Math.abs(dz) : Infinity;
    let t = 0;
    while (t <= best && t < Infinity) {
      const a = this.grid.get(key(i, k));
      if (a) {
        for (let n = 0; n < a.length; n++) {
          const b = a[n];
          if (b.mark === st) continue;
          b.mark = st;
          if (b.clip) continue;                                  // handrails and the like: for players only
          const P = b.planes;
          let enter = -Infinity, leave = best, at = -1, miss = false;
          for (let q = 0; q < b.real; q += 4) {
            const dd = P[q] * dx + P[q + 1] * dy + P[q + 2] * dz, d = P[q] * ox + P[q + 1] * oy + P[q + 2] * oz - P[q + 3];
            if (Math.abs(dd) < 1e-9) { if (d > 0) { miss = true; break; } continue; }
            const f = -d / dd;
            if (dd < 0) { if (f > enter) { enter = f; at = q; } } else if (f < leave) leave = f;
            if (enter > leave) { miss = true; break; }
          }
          if (miss || at < 0 || enter < 0 || enter >= best) continue;
          best = enter;
          hit = { t: enter, nx: P[at], ny: P[at + 1], nz: P[at + 2], block: b };
        }
      }
      if (tx < tz) { t = tx; tx += tdx; i += si; } else { t = tz; tz += tdz; k += sk; }
    }
    return hit;
  }
}

// ---------------------------------------------------------------- turning a description into flat sides

// The eight corners, in this order: bottom 0-3, top 4-7, each going round (x0 z0), (x1 z0), (x1 z1), (x0 z1).
export function corners(d) {
  const b0 = d.b0, b1 = d.b1 === undefined ? d.b0 : d.b1, t0 = d.t0, t1 = d.t1 === undefined ? d.t0 : d.t1;
  const e = d.axis === 'z' ? [0, 0, 1, 1] : [0, 1, 1, 0];
  const px = [d.x0, d.x1, d.x1, d.x0], pz = [d.z0, d.z0, d.z1, d.z1], out = [];
  const a = (d.yaw || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), mx = (d.x0 + d.x1) / 2, mz = (d.z0 + d.z1) / 2;
  for (let top = 0; top < 2; top++) {
    for (let i = 0; i < 4; i++) {
      const lx = px[i] - mx, lz = pz[i] - mz, lo = top ? t0 : b0, hi = top ? t1 : b1;
      out.push([mx + lx * c + lz * s, e[i] ? hi : lo, mz - lx * s + lz * c]);
    }
  }
  return out;
}

const FACES = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const clean = (v) => (Math.abs(v) < 1e-9 ? 0 : Math.abs(v - 1) < 1e-9 ? 1 : Math.abs(v + 1) < 1e-9 ? -1 : v);

function makeBlock(d) {
  const V = corners(d), planes = [], mid = [0, 0, 0];
  for (const v of V) for (let i = 0; i < 3; i++) mid[i] += v[i] / 8;
  const add = (n, p) => {
    const l = len(n);
    if (l < 1e-7) return;
    n = n.map((v) => clean(v / l));
    let w = dot(n, p);
    if (dot(n, mid) > w) { n = n.map((v) => -v || 0); w = -w; }
    for (const v of V) if (dot(n, v) > w + 1e-6) return;                        // not an outside surface
    for (let i = 0; i < planes.length; i += 4) if (planes[i] * n[0] + planes[i + 1] * n[1] + planes[i + 2] * n[2] > 0.999999) return;
    planes.push(n[0], n[1], n[2], w);
  };
  const edges = [];
  for (const f of FACES) {
    const q = f.map((i) => V[i]).filter((v, i, a) => len(sub(v, a[(i + 1) % a.length])) > 1e-6);
    if (q.length >= 3) add(cross(sub(q[1], q[0]), sub(q[2], q[0])), q[0]);
    for (let i = 0; i < q.length; i++) edges.push([q[i], sub(q[(i + 1) % q.length], q[i])]);
  }
  const real = planes.length;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of V) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
  // extra sides for the player's box sliding along corners and sloped edges
  const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let i = 0; i < 3; i++) { add(AX[i], max); add(AX[i].map((v) => -v || 0), min); }
  for (const [p, e] of edges) for (const a of AX) { const n = cross(e, a); add(n, p); }
  return { def: d, planes: Float64Array.from(planes), real, min, max, mat: d.mat || 'c', clip: !!d.clip };
}
