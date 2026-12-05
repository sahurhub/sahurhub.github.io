// SLIP STREAM - the car's aerodynamics: drag, downforce and aero balance.
// Plain JavaScript (no three.js), so the server can run exactly the same sums (stage 6).
//
// Where the numbers come from (every drawn part counts, docs/PLAN-2026-CAR.md):
// - Body: the reference wind tunnel run (lbm.js) on the side outline at a fixed size and a fixed 40 mm ride height.
//   It gives the body's drag and the lift on its upper surfaces per metre of width; the body's own width
//   (top view, roundness) turns that into 3D. It only depends on the side view, so it is measured once per side
//   outline and kept (simKey).
// - Wings: worked out element by element from the drawing: chord, angle to the air (rake included) and camber give
//   each element's lift (thin-airfoil theory), the slot between an element and the one in front lets flaps work
//   harder and run steeper; past a stall angle the air breaks away. The top-view drawing gives the area, span and
//   sweep, the endplate drawing makes the span act longer. Ground effect for the front wing, dirty air for a rear
//   wing sitting low behind the body. The beam wing helps the diffuser.
// - Floor and diffuser: ground effect from the ride heights and the tunnel roof height (the floor's underside
//   drawing), the diffuser's angle and length from the same drawing, the floor area from its top-view drawing;
//   the sidepods' undercut and length seal the floor, their falling top line (downwash) helps the diffuser.
// - Sidepods: drag from the area they push through the air.
// - Wheels: fixed (the wheels are the same on every car).
// 2026 active aero: on the straights both wings' flaps flatten (`straight` numbers).
// Everything is per car as "areas": CdA (m2) and ClA (m2, + = downforce). Force = 0.5 * rho * area * v^2.
import { sideShapes, rasterize, TUNNEL } from './shape2d.js';
import { simulate } from './lbm.js';
import { bodyCurves, frame, wingGeo, floorCurves, podCurves } from '../car/spec.js';
import { WHEELBASE, REAR_STRUCTURE } from '../car/regs.js';
import { lerpTable } from '../car/spec.js';

export const AERO_VERSION = 2;
export const RHO_AIR = 1.225;
export const ENGINE_KW = 626;    // about 840 hp, the same for every car
// the reference run: grid, air speed (lattice units), viscosity, Smagorinsky constant, steps, averaging start
// (192 x 48 cells of 6.7 cm: about 2 seconds on a desktop; a finer grid moved the numbers by only a few per cent)
export const REF = { NX: 192, NY: 48, u0: 0.12, nu: 0.009, cs: 0.14, steps: 1600, avgFrom: 700 };
// tuning: the Balanced (F226) car lands near the old Balanced numbers with these, so the lap times stay about the same
export const K = { bodyD: 0.363, bodyL: 0.1425, pods: 0.3, floor: 0.368, fw: 0.84, rw: 2.0, beam: 1.15, flX: 0.38,
  wheelsA: 0.55, wheelsCdA: 0.36 };
// stall: the main element (deg, angle + camber), flaps (deg steeper than the element in front, with a good slot)
export const STALL = { fw: 15, rw: 17, flapBase: 12, flapSlot: 14, loss: 0.08 };

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r4 = (v) => Math.round(v * 10000) / 10000;
// area of a superellipse |y/b|^n + |z/a|^n = 1 is SECTION(n) * a * b (n = the roundness setting)
const SECTION = [[2, 3.1416], [2.5, 3.3809], [3, 3.5332], [4, 3.7082], [5, 3.8006]];

// ------------------------------------------------------------------------------------------------ reference run

// the side outline the reference run uses (rounded to 1 mm, so the key and the run always agree)
function refLines(spec) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { top: spec.top.map(p => [r(p[0]), r(p[1])]), bottom: spec.bottom.map(p => [r(p[0]), r(p[1])]) };
}
function fnv(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}
// Key of the reference run: only the side view (top line and underside) changes it.
export function simKey(spec) {
  const s = JSON.stringify([AERO_VERSION, REF, refLines(spec)]);
  return 'v' + AERO_VERSION + '-' + fnv(s, 2166136261) + fnv(s, 3141592653);
}

// Run the reference wind tunnel (a few seconds; run it in a worker). onProgress(fraction 0..1).
export function runReference(spec, onProgress) {
  const s = { ...spec, ...refLines(spec) };
  const grid = rasterize(sideShapes(s, { wings: false, diffuser: false, standard: true }), REF.NX, REF.NY);
  const xs = new Float64Array(REF.NX);
  for (let i = 0; i < REF.NX; i++) xs[i] = TUNNEL.xUp - (i + 0.5) * grid.dx;
  const r = simulate(grid, { ...REF, xs, onProgress });
  const q = 0.5 * r.rho * REF.u0 * REF.u0;
  return {
    key: simKey(spec), v: AERO_VERSION, ok: r.ok,
    drag: r4(r.fx / q * grid.dx),     // body drag / dynamic pressure, per metre of width (m)
    lift: r4(r.fyUp / q * grid.dx),   // lift on the upper surfaces / dynamic pressure, per metre of width (m)
    liftX: Math.abs(r.fyUp) > 1e-9 ? r4(clamp(r.mUp / r.fyUp, -1.5, 5)) : 1.8,   // where that lift acts (m)
  };
}

// ------------------------------------------------------------------------------------------------ wings

// How well an element works with the one in front: 1 = a good slot, lower = closed, too far apart or on the wrong
// side.
function slotQuality(prev, e) {
  if (e.le[1] < prev.te[1] - 0.006) return 0.3;
  const g = Math.hypot(e.le[0] - prev.te[0], e.le[1] - prev.te[1]) / Math.max(0.03, prev.chord);
  if (g < 0.03) return 0.5 + 0.5 * g / 0.03;
  if (g <= 0.25) return 1;
  return Math.max(0.35, 1 - 0.65 * (g - 0.25) / 0.45);
}

// One wing. open: 2026 straight-line mode (flaps flattened).
function wingAero(spec, which, F, C, open = false) {
  const W = wingGeo(spec, which);
  const front = which === 'fw';
  const pitch = F.theta / D2R;                      // nose up = less angle to the air
  const b = 2 * W.tip;
  const ARg = b / Math.max(0.05, W.cm);
  const ARe = ARg * (1 + 1.9 * W.plateH / Math.max(0.2, b));
  const k3 = ARe / (ARe + 2);
  const sweep = Math.cos(clamp(W.sweep, -50, 50) * D2R);
  const notes = [];
  let sumL = 0, sumD = 0, sep = 0, frontal = 0, stalled = false;
  const angs = [];
  W.els.forEach((e, i) => {
    let ang = e.angle - pitch;
    if (open && i > 0) ang = Math.min(ang, angs[0] + (front ? 4 : 1));
    angs.push(ang);
    const eff = ang + 114.6 * e.camber;
    let boost = 1, limit = front ? STALL.fw : STALL.rw, over = 0;
    if (i === 0) over = eff - limit;
    else {
      const q = slotQuality(W.els[i - 1], e);
      boost = 1 + 0.35 * q;
      over = (ang - angs[i - 1]) - (STALL.flapBase + STALL.flapSlot * q);
    }
    let cl = 2 * Math.PI * eff * D2R * boost;
    if (over > 0) { cl *= Math.max(0.4, 1 - STALL.loss * over); sep += 0.04 * over * e.chord / W.c0; stalled = true; }
    const w = e.chord / W.c0;
    sumL += cl * w;
    sumD += (0.02 + 0.5 * (eff * D2R) ** 2) * w;
    frontal += b * e.chord * Math.abs(Math.sin(ang * D2R)) + b * 0.11 * e.chord;
  });
  // lowest point above the ground and the centre of the wing (sections at the middle and 60% span)
  let low = Infinity, xm = 0, nx = 0;
  for (const z of [0, W.tip * 0.6, W.tip]) {
    for (const e of W.els) {
      for (const p of [e.le, e.te]) {
        const q = F.toWorld(...W.map(p, z));
        low = Math.min(low, q[1]);
        if (z < W.tip) { xm += q[0]; nx++; }
      }
    }
  }
  xm /= Math.max(1, nx);
  let factor = 1, ground = 1;
  if (front) {
    // ground effect: more lift near the ground (until the air under it chokes), and less induced drag
    const r = Math.max(0.01, low / W.c0);
    factor = 1 + 0.15 / (r + 0.2);
    if (r < 0.08) { factor *= 0.55 + 5.625 * r; notes.push('The front wing is so close to the ground that it is losing grip.'); }
    const hb = 16 * Math.max(0.005, low) / Math.max(0.2, b);
    ground = hb * hb / (1 + hb * hb);
  } else {
    // a rear wing sitting low behind the body or the gearbox works in dirty air
    let top = -Infinity;
    for (const e of W.els) for (const x of [e.le[0], e.te[0]]) {
      if (x >= C.x0 && x <= C.x1) top = Math.max(top, C.top(x));
      top = Math.max(top, lerpTable(REAR_STRUCTURE.map(r => [r[0], r[2]]).reverse(), x));
    }
    let lowD = Infinity;
    for (const e of W.els) lowD = Math.min(lowD, e.le[1], e.te[1], e.mid[1]);
    const gap = lowD - top;
    factor = 0.72 + 0.28 * clamp(gap / 0.25, 0, 1) + 0.05 * clamp((gap - 0.25) / 0.2, 0, 1);
    if (gap < 0.12) notes.push('The rear wing sits in the dirty air behind the car: raise it for more grip.');
  }
  const Kw = front ? K.fw : K.rw;
  let cl = Kw * k3 * sweep * factor * sumL * W.S;
  const CL3 = cl / Math.max(0.01, W.S);
  let cd = (sumD + sep) * W.S + CL3 * CL3 / (Math.PI * 0.9 * ARe) * W.S * ground + 0.01 * W.plateH * 0.5;
  if (stalled && !open) notes.push(`The ${front ? 'front' : 'rear'} wing has stalled: an element is too steep, so the air breaks away (less grip, more drag). Flatten it or improve the slot.`);
  // beam wing (rear): a small wing low down, in the gearbox's dirty air
  let beamCl = 0;
  if (W.beam) {
    const e = W.beam, ang = e.angle - pitch, eff = ang + 114.6 * e.camber;
    let c2 = 2 * Math.PI * eff * D2R;
    if (eff > STALL.rw) c2 *= Math.max(0.4, 1 - STALL.loss * (eff - STALL.rw));
    const Sb = e.chord * 0.70, ARb = 0.70 / e.chord, kb = ARb / (ARb + 2);
    beamCl = K.beam * kb * 0.7 * c2 * Sb;
    cl += beamCl;
    cd += (0.02 + 0.5 * (eff * D2R) ** 2) * Sb + (beamCl / Sb) ** 2 / (Math.PI * 0.9 * ARb) * Sb;
    frontal += 0.70 * e.chord * Math.abs(Math.sin(ang * D2R));
  }
  return { cl, cd, x: xm, frontal, notes, stalled, beam: beamCl };
}

// ------------------------------------------------------------------------------------------------ the model

// Aero of a design. sim = the reference run result for this design's side view (or null if not measured yet).
// Returns { ready, Cd, Cl, CdA, ClA, A, LD, front, parts: [{ name, cd, cl, x }], notes, straight: { CdA, ClA, front } }
export function aeroModel(spec, sim) {
  const F = frame(spec), C = bodyCurves(spec);
  const parts = [], notes = [];
  const add = (name, cd, cl, x) => parts.push({ name, cd, cl, x });

  // body size: frontal area (largest cross-section) and effective width (volume / side area)
  const sf = lerpTable(SECTION, spec.round);
  let aBody = 0, vol = 0, side = 0;
  for (let i = 0; i <= 80; i++) {
    const x = C.x0 + (C.x1 - C.x0) * i / 80;
    const h = Math.max(0, C.top(x) - C.bot(x)), w = Math.max(0, C.wid(x));
    const a = sf * w * h / 2;
    aBody = Math.max(aBody, a);
    vol += a; side += h;
  }
  const wEff = side > 0 ? vol / side : 0.5;
  const ready = !!(sim && sim.ok !== false);
  if (ready) add('Body', K.bodyD * sim.drag * wEff, -K.bodyL * sim.lift * wEff, sim.liftX);

  // sidepods: drag from the area they push aside; undercut, length and downwash help the floor
  let podsFrontal = 0, seal = 0.9, down = 1;
  if (spec.pods.on) {
    const P = podCurves(spec);
    let undercut = 0, n = 0;
    for (let i = 0; i <= 40; i++) {
      const x = P.x0 + (P.x1 - P.x0) * i / 40;
      const extra = Math.max(0, P.wid(x) - Math.max(0, C.wid(clamp(x, C.x0, C.x1))));
      podsFrontal = Math.max(podsFrontal, 2 * extra * Math.max(0, P.top(x) - P.bot(x)));
      if (i >= 12 && i <= 36) { undercut += P.bot(x); n++; }
    }
    undercut = undercut / Math.max(1, n) - 0.065;
    const len = P.x1 - P.x0;
    seal = 0.92 + 0.05 * clamp(len / 2.0, 0, 1) + 0.04 * clamp((undercut - 0.01) / 0.08, 0, 1);
    const xm = P.x0 + 0.5 * len, dw = (P.top(xm) - P.top(P.x0)) / Math.max(0.1, xm - P.x0);
    down = 1 + 0.05 * clamp(dw / 0.2, 0, 1) - 0.08 * clamp((dw - 0.35) / 0.2, 0, 1);
    if (dw > 0.4) notes.push('The sidepods drop too steeply at the back: the air breaks away instead of feeding the diffuser.');
    add('Sidepods', K.pods * podsFrontal, 0, P.x0 + 0.5 * len);
  }

  // wings
  let wingFrontal = 0, beamCl = 0;
  const wingsOpen = [];
  for (const [key, name] of [['fw', 'Front wing'], ['rw', 'Rear wing']]) {
    if (!spec[key].on) continue;
    const r = wingAero(spec, key, F, C);
    add(name, r.cd, r.cl, r.x);
    wingFrontal += r.frontal;
    beamCl += r.beam;
    notes.push(...r.notes);
    const o = wingAero(spec, key, F, C, true);
    wingsOpen.push({ name, cd: o.cd, cl: o.cl, x: o.x });
  }

  // floor and diffuser (ground effect)
  const L = floorCurves(spec);
  const hLe = F.toWorld(L.x1 - 0.3, 0)[1], hTe = F.toWorld(L.diff.kick, 0)[1];
  const hEff = 0.6 * hLe + 0.4 * hTe + 0.5 * L.throat.h;
  let G = 1.9 / (1 + hEff / 0.045);
  const hT = L.throat.h + 0.6 * hLe + 0.4 * hTe;
  if (hT < 0.04) { G *= 0.55 + 11.25 * Math.max(0, hT); notes.push('The tunnels under the floor are so low that the air chokes: raise the tunnel roof or the ride height.'); }
  const rakeDeg = Math.asin(clamp((spec.rideR - spec.rideF) / WHEELBASE, -0.2, 0.2)) / D2R;
  const aEff = Math.max(0, L.diff.angle + 1.5 * rakeDeg);
  const lf = clamp(L.diff.len / 0.7, 0.4, 1.4);
  let D;
  if (aEff <= 18) D = 1 + 0.035 * aEff * (0.6 + 0.4 * lf);
  else {
    D = Math.max(0.8, 1 + 0.035 * 18 * (0.6 + 0.4 * lf) - 0.09 * (aEff - 18));
    notes.push('The diffuser has stalled: it is too steep (angle plus rake), so the air breaks away under the car.');
  }
  D *= down * (1 + 0.04 * clamp(beamCl / 0.12, 0, 1.5));
  const noseUnder = C.bot(clamp(WHEELBASE, C.x0, C.x1));
  const nose = 1 + 0.5 * clamp(noseUnder - 0.12, -0.1, 0.12);
  const inl = 1 + 0.04 * clamp(L.inlet / 0.12, 0, 1.2);
  const flCl = K.floor * L.area * G * D * seal * nose * inl;
  const flCd = 0.02 + 0.015 * flCl + 0.0025 * aEff;
  const flX = clamp(L.xc - K.flX - 0.02 * Math.min(aEff, 16) + 3 * (hTe - hLe), 0.5, 2.2);
  add('Floor and diffuser', flCd, flCl, flX);
  if (hEff > 0.09) notes.push('The floor is high off the ground, so it makes little downforce. Lower the ride height or the tunnel roof.');

  // wheels (the same on every car)
  add('Wheels', K.wheelsCdA, -0.12, WHEELBASE / 2);

  const A = aBody + podsFrontal + K.wheelsA + wingFrontal;
  const sum = (list) => {
    const CdA = list.reduce((s, p) => s + p.cd, 0), ClA = list.reduce((s, p) => s + p.cl, 0);
    const mom = list.reduce((s, p) => s + p.cl * p.x, 0);
    return { CdA, ClA, front: Math.abs(ClA) > 1e-6 ? mom / (WHEELBASE * ClA) : 0.5 };
  };
  const all = sum(parts);
  const st = sum(parts.map(p => wingsOpen.find(o => o.name === p.name) || p));
  return {
    ready, A: r4(A), CdA: r4(all.CdA), ClA: r4(all.ClA),
    Cd: r4(all.CdA / A), Cl: r4(all.ClA / A), LD: r4(all.CdA > 0 ? all.ClA / all.CdA : 0), front: r4(all.front),
    parts: parts.map(p => ({ name: p.name, cd: r4(p.cd), cl: r4(p.cl), x: r4(p.x) })),   // x: where it pushes (m from the rear axle)
    straight: { CdA: r4(st.CdA), ClA: r4(st.ClA), front: r4(st.front) },
    notes,
  };
}

// ------------------------------------------------------------------------------------------------ at a speed

// forces at a speed (km/h): downforce (kg), drag (N), power the drag takes (kW)
export function atSpeed(a, kmh) {
  const v = kmh / 3.6, q = 0.5 * RHO_AIR * v * v;
  return { downKg: a.ClA * q / 9.81, dragN: a.CdA * q, powerKW: a.CdA * q * v / 1000, q };
}

// top speed on a long straight (km/h): engine power against drag and rolling resistance
export function topSpeed(a, mass = 768) {
  const P = ENGINE_KW * 1000 * 0.93;
  const need = (v) => { const q = 0.5 * RHO_AIR * v * v; return (a.CdA * q + 0.012 * (mass * 9.81 + Math.max(0, a.ClA) * q)) * v; };
  let lo = 10, hi = 200;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (need(m) < P) lo = m; else hi = m; }
  return lo * 3.6;
}
