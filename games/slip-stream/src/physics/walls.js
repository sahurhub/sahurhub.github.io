// SLIP STREAM - the barriers round the track: keeps a car inside them. After each physics step the front and rear
// corners of the car are checked against the walls of the track plan (track/park.js: wallL, wallR and the thin pit
// wall). A corner that has gone into a wall is pushed back out, and a bounce and a scrape are worked out the way a
// real hit works (the car's weight and its turning inertia), so a glancing touch only scrubs some speed and a
// head-on hit stops the car. Plain JavaScript, so the server can run it too.
import { WHEEL_Y_F, WHEEL_W_F } from '../car/regs.js';

const BOUNCE = 0.2;     // how much of the speed into the wall comes back out
const SCRAPE = 0.45;    // friction along the wall
const HALF_W = WHEEL_Y_F + WHEEL_W_F / 2;   // half the car's width over the wheels (m)

export class Walls {
  constructor(line, plan) { this.line = line; this.plan = plan; }

  // st: per-car state { hint, pitSide } (kept by the caller). Returns the speed into the wall (m/s), 0 = no hit.
  collide(p, st) {
    const line = this.line, plan = this.plan, S = p.setup, pw = plan.pitWall;
    const cs = Math.cos(p.psi), sn = Math.sin(p.psi);
    // which side of the pit wall the car is on (only changed when it is clear of the wall)
    const nc = line.nearest(p.X, p.Y, st.hint ?? -1);
    st.hint = nc.i;
    if (Math.abs(-nc.off - (pw.off + pw.depth / 2)) > HALF_W + 1.2) st.pitSide = -nc.off > pw.off + pw.depth / 2;
    let hitV = 0;
    for (const lx of [S.a + 0.95, -S.b - 0.55]) {          // front and rear corners
      const px = p.X + cs * lx, py = p.Y + sn * lx;
      const n = line.nearest(px, py, st.hint);
      const i = line.idx(n.s);
      let wl = plan.wallL[i], wr = plan.wallR[i];
      if (n.s > pw.s0 && n.s < pw.s1) {
        if (st.pitSide) wl = -(pw.off + pw.depth); else wr = Math.min(wr, pw.off);
      }
      let pen = 0, dir = 0;
      if (n.off > wl - HALF_W) { pen = n.off - (wl - HALF_W); dir = -1; }
      else if (n.off < -(wr - HALF_W)) { pen = -(wr - HALF_W) - n.off; dir = 1; }
      if (pen <= 0 || pen > 6) continue;                    // (more than 6 m in: on the far side of something, leave it)
      // push direction: towards the track, at right angles to the line
      const dx = -Math.sin(n.h) * dir, dy = Math.cos(n.h) * dir;
      p.X += dx * pen; p.Y += dy * pen;
      // the corner's speed (world), including the turning of the car
      const rx = cs * lx, ry = sn * lx;
      let vx = p.u * cs - p.v * sn, vy = p.u * sn + p.v * cs;
      const vpx = vx - p.r * ry, vpy = vy + p.r * rx;
      const vn = vpx * dx + vpy * dy;
      if (vn >= 0) continue;                                 // already moving away
      const m = S.m, I = S.Iz;
      const rn = rx * dy - ry * dx;
      const Jn = -(1 + BOUNCE) * vn / (1 / m + rn * rn / I);
      const tx = -dy, ty = dx;
      const vt = vpx * tx + vpy * ty, rt = rx * ty - ry * tx;
      let Jt = -vt / (1 / m + rt * rt / I);
      Jt = Math.max(-SCRAPE * Jn, Math.min(SCRAPE * Jn, Jt));
      const Jx = Jn * dx + Jt * tx, Jy = Jn * dy + Jt * ty;
      vx += Jx / m; vy += Jy / m;
      p.r += (rx * Jy - ry * Jx) / I;
      p.u = vx * cs + vy * sn;
      p.v = -vx * sn + vy * cs;
      p.V = Math.hypot(p.u, p.v);
      hitV = Math.max(hitV, -vn);
    }
    return hitV;
  }
}
