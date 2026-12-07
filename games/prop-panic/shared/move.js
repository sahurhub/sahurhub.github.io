// PROP PANIC - walking, jumping and standing on things. The server and the browser run exactly this, in steps of 1/60 s.
// A player is an upright cylinder: their own round body, or one that fits the object they turned into.
import { MOVE, K } from './rules.js';

const round4 = (v) => Math.round(v * 1e4) / 1e4;
export const cleanAngle = (a) => { a = Number(a) || 0; a = a % (Math.PI * 2); return round4(a); };

export function newState(x = 0, y = 0, z = 0) { return { x, y, z, vx: 0, vy: 0, vz: 0, g: 1 }; }
export function copyState(a, b) { a.x = b.x; a.y = b.y; a.z = b.z; a.vx = b.vx; a.vy = b.vy; a.vz = b.vz; a.g = b.g; return a; }

// How far the circle (x, z, r) is inside a turned box, and which way out. Writes into P, returns the depth (<= 0 = apart).
const P = { x: 0, z: 0 };
function push(c, x, z, r) {
  const dx = x - c.cx, dz = z - c.cz;
  const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
  const qx = lx < -c.hx ? -c.hx : lx > c.hx ? c.hx : lx, qz = lz < -c.hz ? -c.hz : lz > c.hz ? c.hz : lz;
  let ex = lx - qx, ez = lz - qz, d;
  const d2 = ex * ex + ez * ez;
  if (d2 > 1e-12) {
    if (d2 >= r * r) return 0;
    const l = Math.sqrt(d2); d = r - l; ex /= l; ez /= l;
  } else {                                    // the middle is inside the box: leave by the nearest side
    const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
    if (px < pz) { ex = lx < 0 ? -1 : 1; ez = 0; d = px + r; } else { ex = 0; ez = lz < 0 ? -1 : 1; d = pz + r; }
  }
  P.x = ex * c.c + ez * c.s; P.z = -ex * c.s + ez * c.c;
  return d;
}

// body: { r, h, speed }. self: id of the object this player has turned into (never bumps into itself).
export function step(world, s, bits, yaw, body, speedMul = 1, self = null) {
  const dt = MOVE.dt, M = MOVE;
  // ---- wanted speed from the keys
  let f = (bits & K.F ? 1 : 0) - (bits & K.B ? 1 : 0), r = (bits & K.R ? 1 : 0) - (bits & K.L ? 1 : 0);
  if (f && r) { f *= Math.SQRT1_2; r *= Math.SQRT1_2; }
  const sn = Math.sin(yaw), cs = Math.cos(yaw), sp = body.speed * speedMul;
  const wx = (-sn * f + cs * r) * sp, wz = (-cs * f - sn * r) * sp;
  const max = (s.g ? M.accel : M.airAccel) * dt;
  let ax = wx - s.vx, az = wz - s.vz;
  const al = Math.sqrt(ax * ax + az * az);
  if (al > max) { ax *= max / al; az *= max / al; }
  s.vx += ax; s.vz += az;

  // ---- sideways, then out of anything solid
  const ox = s.x, oz = s.z;
  let x = ox + s.vx * dt, z = oz + s.vz * dt;
  const reach = body.r + 0.3;
  const list = world.near(x, z, reach);
  const stepUp = s.g ? M.step : 0.14;
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.y1 <= s.y + stepUp || c.y0 >= s.y + body.h - 0.02) continue;
      if (c.prop && c.prop.id === self) continue;
      const d = push(c, x, z, body.r);
      if (d <= 1e-6) continue;
      const px = P.x, pz = P.z;
      // an object that came to us (it was already deep inside): let the player walk out of it
      if (c.prop && push(c, ox, oz, body.r) > 0.13) continue;
      x += px * d; z += pz * d;
      const vn = s.vx * px + s.vz * pz;
      if (vn < 0) { s.vx -= vn * px; s.vz -= vn * pz; }
      moved = true;
    }
    if (!moved) break;
  }
  s.x = x; s.z = z;

  // ---- up and down
  let floor = 0, roof = Infinity;
  const fr = body.r * 0.72;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c.prop && c.prop.id === self) continue;
    if (push(c, x, z, fr) <= 1e-6) continue;
    if (c.y1 <= s.y + stepUp + 1e-4) { if (c.y1 > floor) floor = c.y1; } else if (c.y0 >= s.y + body.h - 0.03 && c.y0 < roof) roof = c.y0;
  }
  if (floor + body.h > roof) floor = Math.min(floor, s.y);      // no headroom up there
  if (s.g) {
    if (bits & K.JUMP) { s.vy = M.jump; s.g = 0; s.y += s.vy * dt; } else if (floor >= s.y - M.step) { s.y = floor; s.vy = 0; } else { s.g = 0; s.vy = 0; }
  } else {
    s.vy -= M.gravity * dt;
    if (s.vy < -30) s.vy = -30;
    let y = s.y + s.vy * dt;
    if (s.vy > 0 && y + body.h > roof) { y = roof - body.h; s.vy = 0; }
    if (s.vy <= 0 && y <= floor) { y = floor; s.vy = 0; s.g = 1; }
    s.y = y;
  }
  return s;
}

// Is there room for this body here? Objects may overlap a little, walls may not.
export function fits(world, x, y, z, body, self = null) {
  for (const c of world.near(x, z, body.r + 0.1)) {
    if (c.y1 <= y + 0.05 || c.y0 >= y + body.h - 0.02) continue;
    if (c.prop && c.prop.id === self) continue;
    if (push(c, x, z, body.r) > (c.prop ? 0.1 : 0.005)) return false;
  }
  return true;
}

// The nearest free spot for a body around a point (within 0.9 m), or null.
export function findRoom(world, x, y, z, body, self = null) {
  if (fits(world, x, y, z, body, self)) return { x, z };
  for (let r = 0.12; r <= 0.9; r += 0.13) {
    for (let a = 0; a < 12; a++) {
      const nx = x + Math.cos(a * Math.PI / 6) * r, nz = z + Math.sin(a * Math.PI / 6) * r;
      if (fits(world, nx, y, nz, body, self) && world.clear(x, y + 0.1, z, nx, y + 0.1, nz, (c) => true, true)) return { x: nx, z: nz };
    }
  }
  return null;
}
