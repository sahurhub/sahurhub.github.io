// SKIDFIRE - running, jumping and sliding. One call = one step of 1/64 s. No drawing, no browser, no clock: the server
// runs exactly this file in step 4, so the speed limit and the slide cooldown are decided there and not in the browser.
// All numbers are in config.js.
import { MOVE as M, K, EV } from './config.js';

const S = M.slide, CAP = M.run * S.cap;

export function newPlayer(x = 0, y = 0, z = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0,
    g: 0, gx: 0, gy: 1, gz: 0,        // on the ground? and which way the ground leans
    h: M.height.stand, eye: M.eye.stand,
    slide: 0,                         // slide time left (0 = not sliding)
    cd: 0,                            // cooldown left
    boost: 0,                         // extra speed earned by sliding: 0.1 = 10% of running speed
    keep: 0, rate: 0,                 // time left before the extra speed starts to fade, and how fast it fades
    hop: 0, free: 0,                  // the first time in the air after a slide does not use up that time
    want: 0,                          // C was pressed and has not become a slide yet
    jb: 0,                            // Space was pressed a moment ago
    was: 0,                           // keys in the step before
    slides: 0,                        // how many slides in a row (for the display)
    hit: 0,                           // how hard the last landing was (for sounds and the camera)
  };
}
export function copyPlayer(a, b) { for (const k in b) a[k] = b[k]; return a; }
export const speedOf = (s) => Math.sqrt(s.vx * s.vx + s.vz * s.vz);

// How much speed the next slide adds: the full amount, then less and less near the cap.
export function slideGain(boost) {
  const left = S.cap - 1 - boost;
  return Math.max(0, Math.min(left, S.gain * Math.min(1, left / (S.cap - S.softFrom))));
}

function endSlide(s) {
  s.slide = 0; s.cd = S.cooldown; s.keep = S.keep; s.rate = 0;
  if (!s.g) { s.free = s.hop; s.hop = 0; }
}

export function step(world, s, bits, yaw) {
  const dt = M.tick;
  let ev = 0;

  // ---- keys
  let f = (bits & K.F ? 1 : 0) - (bits & K.B ? 1 : 0), r = (bits & K.R ? 1 : 0) - (bits & K.L ? 1 : 0);
  const keys = f !== 0 || r !== 0;
  if (f && r) { f *= Math.SQRT1_2; r *= Math.SQRT1_2; }
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  const wx = -sn * f + cs * r, wz = -cs * f - sn * r;            // the direction the keys ask for
  const c = (bits & K.C) !== 0;
  if (!c) s.want = 0; else if (!(s.was & K.C)) s.want = 1;       // only a fresh press can start a slide
  if ((bits & K.JUMP) && !(s.was & K.JUMP)) s.jb = M.jumpBuffer; else if (s.jb > 0) s.jb -= dt;
  s.was = bits;
  if (s.cd > 0) s.cd -= dt;
  let sp = speedOf(s);

  // ---- sliding: going on, ending, starting
  if (s.slide > 0) {
    let k = 1;
    if (s.g && sp > 0.1) {
      const drop = (s.gx * s.vx + s.gz * s.vz) / (s.gy * sp);    // metres down for every metre forward
      k = Math.max(S.slowest, Math.min(S.fastest, 1 - S.downhill * drop));
    }
    s.slide -= dt * k;
    if (s.slide <= 0 || !c || sp < M.run * 0.5) { endSlide(s); ev |= EV.SLIDE_END; }
  }
  if (!s.slide && s.want && s.g && s.cd <= 0) {
    s.want = 0;
    if (sp >= M.run * S.minSpeed) {
      s.boost += slideGain(s.boost);
      s.slides = s.keep > 0 || s.rate > 0 ? s.slides + 1 : 1;
      s.slide = S.time; s.keep = 0; s.rate = 0; s.hop = 1; s.free = 0;
      const dx = keys ? wx : s.vx / sp, dz = keys ? wz : s.vz / sp;
      sp = M.run * (1 + s.boost);
      s.vx = dx * sp; s.vz = dz * sp;
      ev |= EV.SLIDE;
    }
  }

  // ---- extra speed: kept for a moment after a slide, then it fades
  if (!s.slide && s.boost > 0) {
    if (!(s.free && !s.g)) {
      if (s.keep > 0) s.keep -= dt;
      else { if (!s.rate) s.rate = s.boost / S.fade; s.boost -= s.rate * dt; }
      if (s.g && sp < M.run * 0.85) s.boost -= 3 * dt;           // stopping throws it away
    }
    if (s.boost <= 1e-9) { s.boost = 0; s.keep = 0; s.rate = 0; s.slides = 0; }
  }

  // ---- how tall: shrink at once, stand up only where there is room
  const soon = s.want && s.cd > 0 && !s.slide;                   // pressing C again during the cooldown is "about to slide", not crouching
  const wantH = s.slide > 0 ? M.height.slide : c ? M.height.crouch : M.height.stand;
  if (wantH < s.h) s.h = wantH;
  else if (wantH > s.h) {
    if (world.fits(s.x, s.y, s.z, M.radius, wantH)) s.h = wantH;
    else if (s.h < M.height.crouch && world.fits(s.x, s.y, s.z, M.radius, M.height.crouch)) s.h = M.height.crouch;
  }
  const wantEye = s.h >= M.height.stand ? M.eye.stand : s.h >= M.height.crouch ? M.eye.crouch : M.eye.slide, de = M.eyeSpeed * dt;
  s.eye += Math.max(-de, Math.min(de, wantEye - s.eye));
  const ducked = !soon && (c || s.h < M.height.stand);

  // ---- jump (also cancels a slide)
  if (s.jb > 0 && s.g && (s.h >= M.height.crouch || s.slide > 0 || world.fits(s.x, s.y, s.z, M.radius, s.h + 0.3))) {
    s.g = 0; s.vy = M.jump; s.jb = 0;
    if (s.slide > 0) { endSlide(s); ev |= EV.SLIDE_END; } else { s.free = s.hop; s.hop = 0; }
    ev |= EV.JUMP;
  }

  // ---- speed
  const top = M.run * (1 + s.boost);
  if (s.slide > 0 && s.g) {
    if (keys) {                                                  // steer: turn the direction, keep the speed
      const a = Math.atan2(s.vx, s.vz), b = Math.atan2(wx, wz);
      let d = b - a;
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      const q = a + Math.max(-S.turn * dt, Math.min(S.turn * dt, d));
      s.vx = Math.sin(q) * sp; s.vz = Math.cos(q) * sp;
    }
    if (sp > 0.01) { const n = sp < top ? Math.min(top, sp + 40 * dt) : top; s.vx *= n / sp; s.vz *= n / sp; }
  } else if (s.g) {
    const want = keys ? (ducked ? M.run * M.crouch : bits & K.WALK ? M.run * M.walk : top) : 0;
    const glide = ducked && sp > M.run * M.crouch;
    toward(s, wx * want, wz * want, (glide ? (s.keep > 0 ? M.lateDrag : M.crouchDrag) : keys ? M.accel : M.stop) * dt);
  } else if (keys) toward(s, wx * top, wz * top, M.airAccel * dt);

  // ---- the limits. Extra speed can only come from s.boost, and s.boost can not pass the cap.
  sp = speedOf(s);
  const max = s.g ? CAP : top;
  if (sp > max) { s.vx *= max / sp; s.vz *= max / sp; }

  // ---- move
  if (s.g) {
    const y = s.y;
    walk(world, s, dt);
    // a step or kerb: the feet go up at once, the eyes follow smoothly. (On a slope the feet never rise faster than this.)
    const up = s.y - y;
    if (s.g && Math.abs(up) > sp * dt + 0.02) s.eye = Math.max(0.5, Math.min(M.eye.stand + M.step, s.eye - up));
    if (!s.g) { s.free = s.slide > 0 ? 0 : s.hop; if (!s.slide) s.hop = 0; }
  } else {
    s.vy -= M.gravity * dt;
    if (s.vy < -M.maxFall) s.vy = -M.maxFall;
    const fall = s.vy;
    if (fly(world, s, dt)) { ev |= EV.LAND; s.hit = -fall; if (s.free) { s.free = 0; s.keep = S.keep; } }
  }
  sp = speedOf(s);                                               // bouncing off something steep can not help either
  if (sp > CAP) { s.vx *= CAP / sp; s.vz *= CAP / sp; }
  return ev;
}

function toward(s, tx, tz, max) {
  const ax = tx - s.vx, az = tz - s.vz, l = Math.sqrt(ax * ax + az * az);
  if (l <= max) { s.vx = tx; s.vz = tz; } else { s.vx += ax * max / l; s.vz += az * max / l; }
}

// ---------------------------------------------------------------- moving and bumping into things

const W = new Float64Array(12);                                  // walls touched during this step (flat directions)

// Along the ground. Speed is measured flat, so slopes do not make you faster or slower.
function along(world, s, dt, h) {
  const ox = s.vx, oz = s.vz;
  let left = dt, nw = 0, hit = false;
  for (let i = 0; i < 6 && left > 1e-7; i++) {
    const vy = -(s.gx * s.vx + s.gz * s.vz) / s.gy;
    if (Math.abs(s.vx) + Math.abs(s.vz) < 1e-6) break;
    const T = world.sweep(s.x, s.y, s.z, s.x + s.vx * left, s.y + vy * left, s.z + s.vz * left, M.radius, h);
    if (T.solid) { free(world, s, h); return true; }
    s.x += s.vx * left * T.f; s.y += vy * left * T.f; s.z += s.vz * left * T.f;
    if (T.f >= 1) break;
    left *= 1 - T.f;
    if (T.ny >= M.steepest) {                                    // the slope changes: follow it
      if (s.gx === T.nx && s.gz === T.nz && s.gy === T.ny) s.y += 0.0005;
      s.gx = T.nx; s.gy = T.ny; s.gz = T.nz;
      continue;
    }
    hit = true;
    const l = Math.sqrt(T.nx * T.nx + T.nz * T.nz);
    if (l < 0.05 || nw >= 6) { s.vx = s.vz = 0; break; }         // a low ceiling right above a slope
    W[nw * 2] = T.nx / l; W[nw * 2 + 1] = T.nz / l; nw++;
    // slide along the wall; in a corner, stop
    let ok = false;
    for (let a = 0; a < nw && !ok; a++) {
      const d = ox * W[a * 2] + oz * W[a * 2 + 1], vx = ox - W[a * 2] * d, vz = oz - W[a * 2 + 1] * d;
      ok = true;
      for (let b = 0; b < nw; b++) if (b !== a && vx * W[b * 2] + vz * W[b * 2 + 1] < -1e-6) { ok = false; break; }
      if (ok) { s.vx = vx; s.vz = vz; }
    }
    if (!ok) { s.vx = s.vz = 0; break; }
  }
  return hit;
}

const A = {}, B = {};
function walk(world, s, dt) {
  const h = s.h;
  Object.assign(A, s);
  const before = speedOf(s);
  if (along(world, s, dt, h)) {
    // blocked: try again from one step higher, and keep whichever got further
    const T = world.sweep(A.x, A.y, A.z, A.x, A.y + M.step, A.z, M.radius, h), up = T.solid ? 0 : M.step * T.f;
    if (up > 0.02) {
      Object.assign(B, A);
      B.y += up; B.gx = 0; B.gy = 1; B.gz = 0;
      along(world, B, dt, h);
      const D = world.sweep(B.x, B.y, B.z, B.x, B.y - up - 0.02, B.z, M.radius, h);
      if (!D.solid && D.f < 1 && D.ny >= M.steepest) {
        const a = (s.x - A.x) ** 2 + (s.z - A.z) ** 2, b = (B.x - A.x) ** 2 + (B.z - A.z) ** 2;
        if (b > a + 1e-7) { B.y -= (up + 0.02) * D.f; B.gx = D.nx; B.gy = D.ny; B.gz = D.nz; Object.assign(s, B); }
      }
    }
    // running into a wall costs the extra speed that the wall took away
    const now = speedOf(s);
    if (now < before - 0.01) s.boost = Math.min(s.boost, Math.max(0, now / M.run - 1) + (now > M.run * 0.7 ? 0.02 : 0));
  }
  // stay on the ground over edges, small steps and the tops of ramps
  const D = world.sweep(s.x, s.y, s.z, s.x, s.y - M.step, s.z, M.radius, h);
  if (D.solid) { free(world, s, h); return; }
  if (D.f < 1 && D.ny >= M.steepest) { s.y -= M.step * D.f; s.gx = D.nx; s.gy = D.ny; s.gz = D.nz; s.vy = 0; } else {
    s.vy = Math.max(-6, Math.min(4, -(s.gx * s.vx + s.gz * s.vz) / s.gy));
    s.g = 0;
  }
}

// Through the air. Returns true when the player landed.
function fly(world, s, dt) {
  let left = dt;
  const P = [];
  let ox = s.vx, oy = s.vy, oz = s.vz;
  for (let i = 0; i < 6 && left > 1e-7; i++) {
    const T = world.sweep(s.x, s.y, s.z, s.x + s.vx * left, s.y + s.vy * left, s.z + s.vz * left, M.radius, s.h);
    if (T.solid) { free(world, s, s.h); return false; }
    s.x += s.vx * left * T.f; s.y += s.vy * left * T.f; s.z += s.vz * left * T.f;
    if (T.f >= 1) return false;
    left *= 1 - T.f;
    if (T.ny >= M.steepest && s.vy <= 0.01) {
      s.g = 1; s.gx = T.nx; s.gy = T.ny; s.gz = T.nz; s.vy = 0;
      walk(world, s, left);
      return true;
    }
    P.push([T.nx, T.ny, T.nz]);
    let ok = false;
    for (let a = 0; a < P.length && !ok; a++) {
      const n = P[a], d = ox * n[0] + oy * n[1] + oz * n[2], vx = ox - n[0] * d, vy = oy - n[1] * d, vz = oz - n[2] * d;
      ok = true;
      for (let b = 0; b < P.length; b++) if (b !== a && vx * P[b][0] + vy * P[b][1] + vz * P[b][2] < -1e-6) { ok = false; break; }
      if (ok) { s.vx = vx; s.vy = vy; s.vz = vz; }
    }
    if (!ok) {
      if (P.length === 2) {                                      // follow the line where two surfaces meet
        const [p, q] = P, cx = p[1] * q[2] - p[2] * q[1], cy = p[2] * q[0] - p[0] * q[2], cz = p[0] * q[1] - p[1] * q[0], l = cx * cx + cy * cy + cz * cz;
        if (l > 1e-9) { const d = (ox * cx + oy * cy + oz * cz) / l; s.vx = cx * d; s.vy = cy * d; s.vz = cz * d; continue; }
      }
      s.vx = s.vz = 0; s.vy = Math.min(0, s.vy);
      if (P.length > 3) return false;
    }
  }
  return false;
}

// Ended up inside something (should not happen): go to the nearest place with room.
function free(world, s, h) {
  for (let r = 0.02; r < 1.5; r += 0.06) {
    for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7]]) {
      if (world.fits(s.x + dx * r, s.y + dy * r, s.z + dz * r, M.radius, h)) { s.x += dx * r; s.y += dy * r; s.z += dz * r; return; }
    }
  }
}
