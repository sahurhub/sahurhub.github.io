// PROP PANIC - what is solid, and what a ray hits. Used by the browser and the server.
// Everything solid is an upright box that may be turned around the Y axis: walls and fixed furniture (from the map) and
// the solid parts of every movable object, real or player. Boxes are kept in a grid of 2 m squares for quick lookups.
import { PROPS } from './props.js';

const CELL = 2;
const key = (i, k) => (i + 512) * 1024 + (k + 512);

export class World {
  constructor(map) {
    this.map = map;
    this.grid = new Map();     // square -> array of boxes
    this.props = new Map();    // id -> { id, type, tint, x, y, z, yaw, boxes }
    this.stamp = 0;
    this.found = [];
    for (const b of map.solids) this.insert(aabb(b, false));
    for (const b of map.glass) this.insert(aabb(b, true));
    for (const z of map.zones) if (z.h) this.insert(aabb([z.min[0], z.h, z.min[1], z.max[0], z.h + 0.4, z.max[1]], false));   // ceilings
    this.zones = map.zones;
  }

  insert(c) {
    const ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz, ez = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz;
    c.cells = [];
    c.mark = 0;
    for (let i = Math.floor((c.cx - ex) / CELL); i <= Math.floor((c.cx + ex) / CELL); i++) {
      for (let k = Math.floor((c.cz - ez) / CELL); k <= Math.floor((c.cz + ez) / CELL); k++) {
        const q = key(i, k);
        let a = this.grid.get(q);
        if (!a) this.grid.set(q, a = []);
        a.push(c);
        c.cells.push(a);
      }
    }
  }

  remove(c) { for (const a of c.cells) { const i = a.indexOf(c); if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); } } }

  // ---- movable objects
  setProp(id, type, tint, x, y, z, yaw) {
    let p = this.props.get(id);
    if (p) { for (const c of p.boxes) this.remove(c); } else this.props.set(id, p = { id });
    p.type = type; p.tint = tint; p.x = x; p.y = y; p.z = z; p.yaw = yaw;
    p.boxes = propBoxes(type, x, y, z, yaw, p);
    for (const c of p.boxes) this.insert(c);
    return p;
  }

  removeProp(id) {
    const p = this.props.get(id);
    if (!p) return;
    for (const c of p.boxes) this.remove(c);
    this.props.delete(id);
  }

  clearProps() { for (const id of [...this.props.keys()]) this.removeProp(id); }

  // ---- lookups
  near(x, z, r) {
    const out = this.found; out.length = 0;
    const st = ++this.stamp;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let k = Math.floor((z - r) / CELL); k <= Math.floor((z + r) / CELL); k++) {
        const a = this.grid.get(key(i, k));
        if (a) for (const c of a) if (c.mark !== st) { c.mark = st; out.push(c); }
      }
    }
    return out;
  }

  zoneAt(x, z) {
    const Z = this.zones;
    for (let i = 0; i < Z.length; i++) if (x >= Z[i].min[0] && x <= Z[i].max[0] && z >= Z[i].min[1] && z <= Z[i].max[1]) return i;
    return 0;
  }

  // can something in room a be seen from room b?
  sees(a, b) { return ((this.map.sees[a] >> b) & 1) === 1; }

  // First solid thing along a ray, or null. skip = object id to ignore, or a function(box) -> true to ignore it.
  ray(ox, oy, oz, dx, dy, dz, max, skip = null, glass = true) {
    let best = max, hit = null;
    const st = ++this.stamp, fn = typeof skip === 'function' ? skip : null;
    // walk through the grid squares the ray crosses
    let i = Math.floor(ox / CELL), k = Math.floor(oz / CELL);
    const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? CELL / Math.abs(dx) : Infinity, tdz = Math.abs(dz) > 1e-9 ? CELL / Math.abs(dz) : Infinity;
    let tx = Math.abs(dx) > 1e-9 ? ((dx > 0 ? (i + 1) * CELL - ox : ox - i * CELL) / Math.abs(dx)) : Infinity;
    let tz = Math.abs(dz) > 1e-9 ? ((dz > 0 ? (k + 1) * CELL - oz : oz - k * CELL) / Math.abs(dz)) : Infinity;
    let t = 0;
    while (t <= best) {
      const a = this.grid.get(key(i, k));
      if (a) {
        for (const c of a) {
          if (c.mark === st) continue;
          c.mark = st;
          if (c.glass && !glass) continue;
          if (c.prop && (fn ? fn(c) : skip !== null && c.prop.id === skip)) continue;
          const h = rayBox(c, ox, oy, oz, dx, dy, dz, best);
          if (h) { best = h.t; hit = h; h.box = c; }
        }
      }
      if (tx < tz) { t = tx; tx += tdx; i += si; } else { t = tz; tz += tdz; k += sk; }
      if (t === Infinity) break;
    }
    // the floor
    if (dy < -1e-9) {
      const tf = -oy / dy;
      if (tf >= 0 && tf < best) hit = { t: tf, nx: 0, ny: 1, nz: 0, box: null, floor: true };
    }
    return hit;
  }

  clear(ax, ay, az, bx, by, bz, skip = null, glass = false) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) return true;
    const h = this.ray(ax, ay, az, dx / d, dy / d, dz / d, d - 0.02, skip, glass);
    return !h || h.floor === true;
  }
}

function aabb(b, glass) {
  return { cx: (b[0] + b[3]) / 2, cz: (b[2] + b[5]) / 2, hx: (b[3] - b[0]) / 2, hz: (b[5] - b[2]) / 2, y0: b[1], y1: b[4], c: 1, s: 0, prop: null, glass };
}

// The solid parts of an object standing at x, y, z and turned by yaw.
export function propBoxes(type, x, y, z, yaw, owner) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return PROPS[type].boxes.map((b) => {
    const lx = (b[0] + b[3]) / 2, lz = (b[2] + b[5]) / 2;
    return { cx: x + lx * c + lz * s, cz: z - lx * s + lz * c, hx: (b[3] - b[0]) / 2, hz: (b[5] - b[2]) / 2, y0: y + b[1], y1: y + b[4], c, s, prop: owner, glass: false };
  });
}

// Ray against one turned box. Returns { t, nx, ny, nz } or null.
export function rayBox(c, ox, oy, oz, dx, dy, dz, max) {
  const rx = ox - c.cx, rz = oz - c.cz;
  const lx = rx * c.c - rz * c.s, lz = rx * c.s + rz * c.c, ldx = dx * c.c - dz * c.s, ldz = dx * c.s + dz * c.c;
  let t0 = -Infinity, t1 = max, ax = 0, sg = 1;
  // x
  if (Math.abs(ldx) < 1e-9) { if (lx < -c.hx || lx > c.hx) return null; } else {
    let a = (-c.hx - lx) / ldx, b = (c.hx - lx) / ldx, g = -1;
    if (a > b) { const q = a; a = b; b = q; g = 1; }
    if (a > t0) { t0 = a; ax = 0; sg = g; }
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  if (Math.abs(ldz) < 1e-9) { if (lz < -c.hz || lz > c.hz) return null; } else {
    let a = (-c.hz - lz) / ldz, b = (c.hz - lz) / ldz, g = -1;
    if (a > b) { const q = a; a = b; b = q; g = 1; }
    if (a > t0) { t0 = a; ax = 2; sg = g; }
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  if (Math.abs(dy) < 1e-9) { if (oy < c.y0 || oy > c.y1) return null; } else {
    let a = (c.y0 - oy) / dy, b = (c.y1 - oy) / dy, g = -1;
    if (a > b) { const q = a; a = b; b = q; g = 1; }
    if (a > t0) { t0 = a; ax = 1; sg = g; }
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  if (t0 < 0) return null;              // started inside: let it out
  if (ax === 1) return { t: t0, nx: 0, ny: sg, nz: 0 };
  const nlx = ax === 0 ? sg : 0, nlz = ax === 2 ? sg : 0;
  return { t: t0, nx: nlx * c.c + nlz * c.s, ny: 0, nz: -nlx * c.s + nlz * c.c };
}
