// SKIDFIRE - does a bullet hit somebody, and where? Shared by the browser and the server.
// A body is { x, y, z, h } (feet, and how tall it is right now). It has a round head, a chest, a belly and legs, and they
// all get lower with h: crouching and sliding really make you smaller.
import { direction } from './weapons.js';

const PARTS = [
  // name, bottom, top (both measured down from the top of the head, or up from the feet), radius
  { part: 'head', from: (h) => h - 0.19, to: (h) => h - 0.115, r: 0.115 },
  { part: 'body', from: (h) => h * 0.54, to: (h) => h - 0.47, r: 0.22 },
  { part: 'legs', from: () => 0.14, to: (h) => h * 0.46, r: 0.17 },
];
export const shapes = (h) => PARTS.map((p) => ({ part: p.part, y0: p.from(h), y1: Math.max(p.from(h), p.to(h)), r: p.r }));

// Ray against an upright rounded tube. Returns the distance or Infinity.
function tube(ox, oy, oz, dx, dy, dz, x, y0, y1, z, r) {
  const px = ox - x, pz = oz - z, a = dx * dx + dz * dz;
  let best = Infinity;
  if (a > 1e-9) {
    const b = px * dx + pz * dz, c = px * px + pz * pz - r * r, q = b * b - a * c;
    if (q < 0) return Infinity;
    const t = (-b - Math.sqrt(q)) / a, y = oy + dy * t;
    if (t >= 0 && y >= y0 && y <= y1) best = t;
  }
  for (const y of [y0, y1]) {
    const py = oy - y, b = px * dx + py * dy + pz * dz, c = px * px + py * py + pz * pz - r * r, q = b * b - c;
    if (q < 0) continue;
    const t = -b - Math.sqrt(q);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

// The first body along the ray within max. Returns { t, part, body } or null.
export function hitBodies(bodies, o, d, max) {
  let best = max, hit = null;
  for (const b of bodies) {
    const rx = b.x - o[0], rz = b.z - o[2], along = rx * d[0] + rz * d[2] + (b.y + b.h / 2 - o[1]) * d[1];
    if (along < -1.5 || along > best + 1.5) continue;
    for (const p of PARTS) {
      const y0 = b.y + p.from(b.h), y1 = Math.max(y0, b.y + p.to(b.h));
      const t = tube(o[0], o[1], o[2], d[0], d[1], d[2], b.x, y0, y1, b.z, p.r);
      if (t < best) { best = t; hit = { t, part: p.part, body: b }; }
    }
  }
  return hit;
}

// A knife swing: straight ahead first, then a little to the sides, so you do not have to aim it like a bullet.
// It does not go through walls. back = the knife came from behind (within 60 degrees of straight behind).
// bodies also need a yaw here. Returns { t, part, body, back, dir }, or null.
const FAN = [[0, 0], [0.1, 0], [-0.1, 0], [0, -0.1], [0, 0.1], [0.22, 0], [-0.22, 0], [0.2, -0.16], [-0.2, -0.16], [0.36, 0], [-0.36, 0]], BEHIND = 0.6;
export function hitKnife(world, bodies, o, yaw, pitch, reach) {
  const c = direction(yaw, pitch), front = bodies.filter((b) => (b.x - o[0]) * c[0] + (b.z - o[2]) * c[2] > -0.05);
  for (const [r, u] of FAN) {
    const d = direction(yaw, pitch, r, u), w = world.ray(o[0], o[1], o[2], d[0], d[1], d[2], reach), far = w ? w.t : reach;
    // the line starts a bit behind the eyes, so somebody standing right against you is hit too
    const h = hitBodies(front, [o[0] - d[0] * BEHIND, o[1] - d[1] * BEHIND, o[2] - d[2] * BEHIND], d, far + BEHIND);
    if (!h) continue;
    const b = h.body; let x = b.x - o[0], z = b.z - o[2], l = Math.hypot(x, z);
    if (l < 0.05) { x = c[0]; z = c[2]; l = Math.hypot(x, z) || 1; }
    return { t: Math.max(0, h.t - BEHIND), part: h.part, body: b, back: (-Math.sin(b.yaw) * x - Math.cos(b.yaw) * z) / l > 0.5, dir: d };
  }
  return null;
}