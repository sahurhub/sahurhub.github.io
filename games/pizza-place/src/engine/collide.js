// Simple collision world: axis-aligned boxes (walls, counters, houses) and circles (trees, poles),
// stored in a grid of 8 m cells so each check only looks at nearby things.
// Each box has a height range [y0, y1] so you can walk under door lintels and step onto low things.
const CELL = 8;

export class Collision {
  constructor() { this.cells = new Map(); this.list = []; this.stamp = 0; this.tmp = []; }

  _key(cx, cz) { return cx * 4096 + cz; }

  _insert(b) {
    this.list.push(b);
    for (let cx = Math.floor(b.x0 / CELL); cx <= Math.floor(b.x1 / CELL); cx++) {
      for (let cz = Math.floor(b.z0 / CELL); cz <= Math.floor(b.z1 / CELL); cz++) {
        const k = this._key(cx, cz);
        let arr = this.cells.get(k);
        if (!arr) this.cells.set(k, arr = []);
        arr.push(b);
      }
    }
    return b;
  }

  // flags: 1 = also blocks the camera
  add(x0, z0, x1, z1, y0 = 0, y1 = 10, flags = 0) {
    return this._insert({ x0, z0, x1, z1, y0, y1, flags, circle: false, seen: 0 });
  }

  addCircle(x, z, r, y1 = 10, flags = 0) {
    return this._insert({ x0: x - r, z0: z - r, x1: x + r, z1: z + r, y0: 0, y1, flags, circle: true, cx: x, cz: z, r, seen: 0 });
  }

  // All colliders near (x, z) within radius r.
  query(x, z, r) {
    const out = this.tmp; out.length = 0;
    const s = ++this.stamp;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const arr = this.cells.get(this._key(cx, cz));
        if (!arr) continue;
        for (const b of arr) if (b.seen !== s) { b.seen = s; out.push(b); }
      }
    }
    return out;
  }

  // Highest walkable surface under a circle whose feet are at y (things up to `step` higher count).
  groundAt(x, z, r, y, step = 0.45) {
    let g = 0;
    for (const b of this.query(x, z, r)) {
      if (b.y1 > y + step || b.y1 <= g) continue;
      if (this._overlap(b, x, z, r * 0.7)) g = b.y1;
    }
    return g;
  }

  _overlap(b, x, z, r) {
    if (b.circle) { const dx = x - b.cx, dz = z - b.cz, R = r + b.r; return dx * dx + dz * dz < R * R; }
    const nx = Math.max(b.x0, Math.min(x, b.x1)), nz = Math.max(b.z0, Math.min(z, b.z1));
    const dx = x - nx, dz = z - nz;
    return dx * dx + dz * dz < r * r;
  }

  // Push a circle (at height range [y0, y1]) out of anything it overlaps. Returns true if it hit.
  pushOut(p, r, y0, y1) {
    let hit = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.query(p.x, p.z, r + 0.5)) {
        if (b.y1 <= y0 || b.y0 >= y1) continue;
        if (b.circle) {
          const dx = p.x - b.cx, dz = p.z - b.cz, R = r + b.r, d2 = dx * dx + dz * dz;
          if (d2 < R * R && d2 > 1e-8) { const d = Math.sqrt(d2), k = (R - d) / d; p.x += dx * k; p.z += dz * k; hit = true; }
          continue;
        }
        const nx = Math.max(b.x0, Math.min(p.x, b.x1)), nz = Math.max(b.z0, Math.min(p.z, b.z1));
        let dx = p.x - nx, dz = p.z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; }
        else {
          // centre is inside the box: push out along the shortest side
          const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bb = b.z1 - p.z, m = Math.min(l, rr, t, bb);
          if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
        }
      }
    }
    return hit;
  }

  // Ray against camera-blocking boxes. Returns distance to the first hit or maxT.
  ray(ox, oy, oz, dx, dy, dz, maxT) {
    let best = maxT;
    const ex = ox + dx * maxT, ez = oz + dz * maxT;
    const mx = (ox + ex) / 2, mz = (oz + ez) / 2, rad = maxT / 2 + 1;
    for (const b of this.query(mx, mz, rad)) {
      if (!(b.flags & 1) || b.circle) continue;
      let t0 = 0, t1 = best;
      const axes = [[ox, dx, b.x0, b.x1], [oy, dy, b.y0, b.y1], [oz, dz, b.z0, b.z1]];
      let ok = true;
      for (const [o, d, lo, hi] of axes) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) { const tt = a; a = c; c = tt; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 < best && t0 > 0.05) best = t0;
    }
    return best;
  }
}
