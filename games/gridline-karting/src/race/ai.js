// Gridline Karting - AI drivers. They drive the same kart physics as the player (steering angle,
// throttle, brake), following the racing line with pure-pursuit steering and the speed profile, moving
// off the line to pass or to avoid a kart in front, using the pit lane for tyres when the rain comes,
// and asking for a reset if they are stuck. Fair: no rubber-banding unless the setting is on.
import { clamp } from '../core/util.js';

export const AI_SKILL = {
  easy: { pace: 0.86, noise: 0.45, look: 1.15, brake: 1.15 },
  medium: { pace: 0.93, noise: 0.2, look: 1.0, brake: 1.05 },
  hard: { pace: 0.985, noise: 0.06, look: 1.0, brake: 1.0 },
};

export class AIDriver {
  constructor(kart, line, geom, level, rnd) {
    this.k = kart;
    this.line = line;
    this.geom = geom;
    const base = AI_SKILL[level] || AI_SKILL.medium;
    const vary = (rnd() - 0.5) * 0.03;
    this.skill = { ...base, pace: base.pace + vary };
    this.offset = 0; this.want = 0;
    this.wobbleT = rnd() * 100; this.wobbleF = 0.6 + rnd() * 0.5;
    this.stuckT = 0;
    this.mode = 'track';
    this.pitHint = -1;
    this.pitPlan = false;
    this.rubber = 1;
    this.out = { throttle: 0, brake: 0, steerAngle: 0, handbrake: false };
  }

  /** ctx: { karts, gripFactor, phase, pitLimit, box: {x,z} | null } */
  drive(dt, ctx) {
    const k = this.k, kp = k.phys, geom = this.geom, line = this.line, P = geom.main, n = P.n;
    const out = this.out;
    out.handbrake = false;
    const i = Math.max(0, k.hint.main);
    const v = kp.speed;
    const u = kp.u;
    this.wobbleT += dt;
    // ---- pit lane
    if (this.pitPlan && geom.pit && this.mode === 'track') {
      const entryS = geom.pitS[0];
      let ds = entryS - P.S[i]; if (ds < 0) ds += geom.length;
      if (ds < 40 && ds > 8) { this.mode = 'pit'; this.pitHint = 0; }
    }
    if (this.mode === 'pit') return this.drivePit(dt, ctx);
    // ---- where to aim: the racing line plus our own offset
    const look = (3.2 + v * 0.3) * this.skill.look;
    const j = (i + Math.round(look)) % n;
    let want = this.want;
    // traffic: pass or follow
    let follow = Infinity;
    const mine = k.timer ? k.timer.progress : 0;
    for (const o of ctx.karts) {
      if (o === k || o.ghostMode || o.finished && o.stopped) continue;
      if (!o.timer || o.timer.progress === null) continue;
      let ahead = o.timer.progress - mine;
      if (ahead < -geom.length / 2) ahead += geom.length;
      if (ahead > geom.length / 2) ahead -= geom.length;
      const theirD = o.q && o.q.d !== undefined ? o.q.d : 0;
      const myD = line.e[i] + this.offset;
      if (ahead > 0 && ahead < 16) {
        const theirU = o.phys ? o.phys.u : (o.netState ? o.netState.speed || 0 : 0);
        const closing = u - theirU;
        if (Math.abs(theirD - myD) < 1.8 && (closing > -0.5 || ahead < 4)) {
          const roomL = line.hi[i] - theirD, roomR = theirD - line.lo[i];
          if (Math.max(roomL, roomR) > 2.1) want = roomL > roomR ? (theirD + 1.9 - line.e[i]) : (theirD - 1.9 - line.e[i]);
          else follow = Math.min(follow, theirU + Math.max(0, ahead - 3) * 0.7);
        }
      } else if (Math.abs(ahead) <= 2.5 && Math.abs(theirD - myD) < 1.6) {
        want = this.offset + (myD >= theirD ? 0.8 : -0.8);
      }
    }
    if (want === this.want) this.want *= Math.exp(-dt * 0.5);
    else this.want = want;
    const wob = Math.sin(this.wobbleT * this.wobbleF) * this.skill.noise;
    const tgt = clamp(this.want + wob, line.lo[j] - line.e[j], line.hi[j] - line.e[j]);
    this.offset += clamp(tgt - this.offset, -1.4 * dt, 1.4 * dt);
    const off = clamp(line.e[j] + this.offset, line.lo[j], line.hi[j]);
    const tx = P.X[j] + P.TZ[j] * off, tz = P.Z[j] - P.TX[j] * off;
    this.steerTo(tx, tz);
    // ---- speed
    const ahead = (i + Math.round(v * 0.35 + 2)) % n;
    let vt = Math.min(line.v[ahead], line.v[(ahead + 6) % n] * 1.05) * this.skill.pace * this.rubber * Math.sqrt(ctx.gripFactor || 1);
    vt = Math.min(vt, follow);
    if (ctx.phase !== 'race' && ctx.phase !== 'run') vt = 0;
    this.speedTo(vt, ctx);
    // stuck?
    if (v < 0.8 && (ctx.phase === 'race' || ctx.phase === 'run')) this.stuckT += dt; else this.stuckT = 0;
    out.reset = this.stuckT > 2.6;
    if (out.reset) this.stuckT = 0;
    return out;
  }

  steerTo(tx, tz) {
    const kp = this.k.phys;
    const dx = tx - kp.x, dz = tz - kp.z;
    const c = Math.cos(kp.yaw), s = Math.sin(kp.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const ld = Math.max(1.5, Math.hypot(lx, lz));
    const alpha = Math.atan2(lx, Math.max(0.1, lz));
    let st = Math.atan((2 * kp.def.wheelbase * Math.sin(alpha)) / ld);
    st += kp.slip * 0.35;                     // a little counter-steer when the back slides
    this.out.steerAngle = clamp(st, -kp.def.maxSteer, kp.def.maxSteer);
  }

  speedTo(vt, ctx) {
    const u = this.k.phys.u, out = this.out;
    const err = vt - u;
    if (err > -0.3) { out.throttle = clamp(0.35 + err * 0.6, 0, 1); out.brake = 0; }
    else { out.throttle = 0; out.brake = clamp(-err * 0.32 * this.skill.brake, 0, 1); }
    if (vt <= 0.01 && Math.abs(u) < 0.5) { out.throttle = 0; out.brake = 1; }
  }

  drivePit(dt, ctx) {
    const k = this.k, kp = k.phys, geom = this.geom, pit = geom.pit, out = this.out;
    const r = pit.nearest(kp.x, kp.z, null, this.pitHint, undefined, 20);
    this.pitHint = r.i;
    const look = 3 + kp.speed * 0.3;
    const at = pit.at(r.s + look, 0);
    let tx = at.x, tz = at.z;
    let vt = ctx.pitLimit;
    if (ctx.box && !k.serviced) {
      const bd = Math.hypot(ctx.box.x - kp.x, ctx.box.z - kp.z);
      if (bd < 25) { tx = ctx.box.x + Math.sin(kp.yaw) * 1.5; tz = ctx.box.z + Math.cos(kp.yaw) * 1.5; vt = Math.min(vt, Math.sqrt(2 * 2.5 * Math.max(0, bd - 0.6))); }
      if (bd < 1.4) vt = 0;
    }
    if (k.servicing) vt = 0;
    this.steerTo(tx, tz);
    this.speedTo(vt, ctx);
    if (r.s > pit.length - 4) { this.mode = 'track'; this.pitPlan = false; k.serviced = false; }
    out.reset = false;
    return out;
  }
}
