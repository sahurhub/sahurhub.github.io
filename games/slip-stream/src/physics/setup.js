// SLIP STREAM - turns a design into what the physics needs: mass, weight balance, yaw inertia, springs, the points
// that can touch the ground, and the wind tunnel numbers over a range of ride heights.
// Plain JavaScript (no three.js), like aero/model.js, so the server can build exactly the same car later.
import { aeroModel, RHO_AIR } from '../aero/model.js';
import { massOf, wingGeo, frame, floorCurves } from '../car/spec.js';
import { WHEELBASE } from '../car/regs.js';
import { CHASSIS, GRAV, floorHeight } from './car.js';

// the aero table: front ride height 0 .. 130 mm, rear 0 .. 156 mm
const TF = { step: 0.01, n: 14 }, TR = { step: 0.012, n: 14 };
const KEYS = ['cda', 'cla', 'mom', 'flc', 'flx'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// spec: a sanitized design; sim: its wind tunnel reference run (AeroService.simFor). Throws if not measured yet.
export function carSetup(spec, sim) {
  const aero = aeroModel(spec, sim);
  if (!aero.ready) throw new Error('This design has not been through the wind tunnel yet.');
  const mass = massOf(spec);
  const m = mass.total, fr = mass.front;
  const a = WHEELBASE * (1 - fr), b = WHEELBASE * fr;
  const mF = CHASSIS.sprung * m * fr, mR = CHASSIS.sprung * m * (1 - fr);
  const kF = CHASSIS.springF, kR = CHASSIS.springR;
  const FL = floorCurves(spec);
  const floorAt = { front: Math.max(FL.diff.kick + 0.1, FL.x1 - 0.2), kick: FL.diff.kick };

  // The wind tunnel numbers at other ride heights: the car squats at speed and dives under braking, which moves the
  // floor and the front wing closer to the ground. Worked out once per design on a grid and blended in between.
  const N = TF.n * TR.n, T = {};
  for (const k of KEYS) T[k] = new Float64Array(N);
  for (let i = 0; i < TF.n; i++) {
    for (let j = 0; j < TR.n; j++) {
      const r = aeroModel({ ...spec, rideF: i * TF.step, rideR: j * TR.step }, sim);
      const fl = r.parts.find(p => p.name === 'Floor and diffuser');
      const k = i * TR.n + j;
      T.cda[k] = r.CdA; T.cla[k] = r.ClA; T.mom[k] = r.front * WHEELBASE * r.ClA;
      T.flc[k] = fl ? fl.cl : 0; T.flx[k] = fl ? fl.x : 1.45;
    }
  }
  const look = (hF, hR, out) => {
    const fi = clamp(hF / TF.step, 0, TF.n - 1.0001), fj = clamp(hR / TR.step, 0, TR.n - 1.0001);
    const i = Math.floor(fi), j = Math.floor(fj), ti = fi - i, tj = fj - j;
    const k00 = i * TR.n + j, k10 = k00 + TR.n;
    for (const key of KEYS) {
      const A = T[key];
      out[key] = (A[k00] * (1 - tj) + A[k00 + 1] * tj) * (1 - ti) + (A[k10] * (1 - tj) + A[k10 + 1] * tj) * ti;
    }
    return out;
  };
  // At the design's own ride heights the physics uses exactly the wind tunnel numbers
  const at0 = look(spec.rideF, spec.rideR, {});
  const off = { cda: aero.CdA - at0.cda, cla: aero.ClA - at0.cla, mom: aero.front * WHEELBASE * aero.ClA - at0.mom };
  const aeroAt = (hF, hR, out) => {
    look(hF, hR, out);
    out.cda += off.cda; out.cla += off.cla; out.mom += off.mom;
    return out;
  };

  // Downforce, balance and drag at a steady speed, with the car squashed down on its springs. If that takes the floor
  // below the height where it chokes, it loses most of its grip there: either for good (it stays down) or on and off
  // (porpoising, counted as halfway). Used by the test driver and the live aero panel. One entry per whole m/s.
  const ST = CHASSIS.stall;
  const settle = (q, flow) => {
    const A = {};
    let zF = 0, zR = 0;
    for (let it = 0; it < 40; it++) {
      aeroAt(spec.rideF - zF, spec.rideR - zR, A);
      const lost = A.flc * (1 - flow), cla = A.cla - lost, mom = A.mom - lost * A.flx;
      const dF = mom * q / WHEELBASE;
      zF += (Math.min(dF / kF, spec.rideF) - zF) * 0.5;
      zR += (Math.min((cla * q - dF) / kR, spec.rideR) - zR) * 0.5;
    }
    const lost = A.flc * (1 - flow), cla = A.cla - lost;
    return { cla, front: cla > 1e-6 ? (A.mom - lost * A.flx) / (WHEELBASE * cla) : aero.front, cda: A.cda,
      h: floorHeight(spec.rideF - zF, spec.rideR - zR, floorAt) };
  };
  const steady = [];
  for (let v = 0; v <= 121; v++) {
    const q = 0.5 * RHO_AIR * v * v, on = settle(q, 1);
    let st = 0;
    if (on.h < ST.on) { const off = settle(q, ST.low); st = off.h < ST.off ? 1 : 0.5; }
    const flow = 1 - st * (1 - ST.low), res = st ? settle(q, flow) : on;
    steady.push({ ...res, h: on.h, stall: st });
  }
  const steadyAt = (V) => steady[clamp(Math.round(V), 0, 121)];

  // points that can touch the ground (drawing frame): both ends of the floor plank and the front wing's lowest point
  const contacts = [{ x: FL.x1, y: 0, what: 'floor' }, { x: FL.x0, y: 0, what: 'floor' }];
  if (spec.fw.on) {
    const W = wingGeo(spec, 'fw'), F = frame(spec);
    let best = null;
    for (const p of W.pts) {
      const h = F.toWorld(p[0], p[1])[1];
      if (!best || h < best.h) best = { h, x: p[0], y: p[1] };
    }
    contacts.push({ x: best.x, y: best.y, what: 'front wing' });
  }

  return {
    spec, aero, mass, m, front: fr, a, b, Iz: CHASSIS.izK * m * a * b, cgH: CHASSIS.cgH,
    WF: m * GRAV * fr, WR: m * GRAV * (1 - fr), mF, mR, kF, kR,
    cF: 2 * CHASSIS.zeta * Math.sqrt(kF * mF), cR: 2 * CHASSIS.zeta * Math.sqrt(kR * mR),
    rideF: spec.rideF, rideR: spec.rideR, contacts, floorAt, aeroAt, steadyAt,
    // 2026 straight mode: how drag, downforce and balance change when the flaps open (aero/model.js 'straight')
    activeAero: aero.straight && aero.CdA > 0 && aero.ClA > 0 && aero.front > 0
      ? { kd: aero.straight.CdA / aero.CdA, kl: aero.straight.ClA / aero.ClA, kf: aero.straight.front / aero.front } : null,
  };
}
