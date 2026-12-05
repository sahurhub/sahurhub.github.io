// SLIP STREAM - the test driver. Drives a car round a line using the same controls a player has (steering angle,
// throttle, brake), at the speeds that car can manage: worked out from its own grip, downforce, drag, weight and the
// engine. Used to compare designs on the test track and for the pace car. Plain JavaScript.
import { RHO_AIR } from '../aero/model.js';
import { WHEELBASE, WHEEL_Y_F, WHEEL_Y_R } from '../car/regs.js';
import { ENGINE, CHASSIS, TYRE, GRAV, powerShare, rpmPerMs, tyreMu } from './car.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const VMAX = 120;

// Target speed (m/s) at every sample of the line for this car. margin < 1 keeps something in hand.
export function speedPlan(line, setup, margin = 0.95) {
  const n = line.n, ds = line.ds, m = setup.m, fr = setup.front, h = setup.cgH;
  // downforce and drag at each speed come from the car squashed on its springs (and any floor stall), not just the
  // wind tunnel's standing-still numbers
  const air = (v) => setup.steadyAt ? setup.steadyAt(v) : { cla: setup.aero.ClA, cda: setup.aero.CdA, front: setup.aero.front };
  // most sideways grip (m/s^2) at each speed: whichever axle runs out first, with the weight shift onto the outside
  // tyres (worked out once per whole m/s and blended)
  const latTable = new Float64Array(VMAX + 2);
  for (let iv = 0; iv <= VMAX + 1; iv++) {
    const A = air(iv), cla = Math.max(0, A.cla), frontAero = A.front;
    const q = 0.5 * RHO_AIR * iv * iv, D = cla * q;
    const Nf = m * GRAV * fr + D * frontAero, Nr = m * GRAV * (1 - fr) + D * (1 - frontAero);
    const cap = (N, t, share, k) => (ay) => {
      const d = share * m * ay * h / (2 * t), a = Math.max(0, N / 2 + d), b = Math.max(0, N / 2 - d);
      return (tyreMu(a) * a + tyreMu(b) * b) * k;
    };
    const capF = cap(Nf, WHEEL_Y_F, CHASSIS.rollF, 1), capR = cap(Nr, WHEEL_Y_R, 1 - CHASSIS.rollF, TYRE.rear);
    let lo = 0, hi = 90;
    for (let it = 0; it < 30; it++) {
      const ay = (lo + hi) / 2;
      if (capF(ay) >= m * ay * fr && capR(ay) >= m * ay * (1 - fr)) lo = ay; else hi = ay;
    }
    latTable[iv] = lo * margin;
  }
  const latMax = (v) => {
    const f = Math.min(Math.max(v, 0), VMAX), i = Math.floor(f);
    return latTable[i] + (latTable[i + 1] - latTable[i]) * (f - i);
  };
  // corner speed: the highest speed where the grip still covers v^2 * curvature
  const cornerV = (k) => {
    if (k < 1e-5) return VMAX;
    const ok = (v) => latMax(v) >= k * v * v;
    let lo = 0, hi = 0;
    for (let v = 2; v <= VMAX; v += 2) { if (!ok(v)) { hi = v; break; } lo = v; }
    if (!hi) return VMAX;
    for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
    return lo;
  };
  const vmax = new Float64Array(n);
  for (let i = 0; i < n; i++) vmax[i] = cornerV(Math.abs(line.kappa[i]));
  const share = (v, k) => { const f = Math.min(1, k * v * v / latMax(v)); return Math.sqrt(Math.max(0.05, 1 - f * f)); };
  // braking: grip left over by cornering, plus drag, but no more than the brakes
  const decel = (v, k) => {
    const q = 0.5 * RHO_AIR * v * v;
    return Math.min(latMax(v) * share(v, k), CHASSIS.brakeMax / m * 0.97) + air(v).cda * q / m;
  };
  // driving: engine in its best gear, limited by the rear tyres' grip
  const accel = (v, k) => {
    const q = 0.5 * RHO_AIR * v * v;
    let Fe = 0;
    for (let g = 1; g <= 8; g++) {
      const kg = rpmPerMs(g);
      if (v * kg > ENGINE.max) continue;
      const rpm = Math.max(v * kg, ENGINE.launch);
      Fe = Math.max(Fe, ENGINE.kw * 1000 * ENGINE.eff * powerShare(rpm) * kg / rpm);
    }
    const A = air(v), cla = Math.max(0, A.cla);
    const rearN = m * GRAV * (1 - setup.front) + cla * q * (1 - A.front);
    const grip = tyreMu(rearN / 2) * rearN * TYRE.rear * margin * share(v, k);
    return (Math.min(Fe, grip) - A.cda * q - TYRE.roll * (m * GRAV + cla * q)) / m;
  };
  const fwd = Float64Array.from(vmax), back = Float64Array.from(vmax);
  for (let j = 1; j <= 2 * n; j++) {
    const i = j % n, p = (j - 1) % n;
    const lim = Math.sqrt(Math.max(0, fwd[p] * fwd[p] + 2 * Math.max(0, accel(fwd[p], Math.abs(line.kappa[p]))) * ds));
    if (lim < fwd[i]) fwd[i] = lim;
  }
  for (let j = 2 * n - 1; j >= 0; j--) {
    const i = j % n, nx = (j + 1) % n;
    const lim = Math.sqrt(back[nx] * back[nx] + 2 * decel(back[nx], Math.abs(line.kappa[i])) * ds);
    if (lim < back[i]) back[i] = lim;
  }
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(fwd[i], back[i]);
  return v;
}

export class TestDriver {
  constructor(line, setup, { margin = 0.93, offset = 0 } = {}) {
    this.line = line;
    this.margin = margin;
    this.offset = offset;   // drive this far to the left of the line (m)
    this.setSetup(setup);
    this.i = -1;
  }
  setSetup(setup) { this.setup = setup; this.plan = speedPlan(this.line, setup, this.margin); }
  planAt(s) {
    const L = this.line, f = L.wrapS(s) / L.ds, i = Math.floor(f) % L.n, t = f - Math.floor(f);
    return this.plan[i] + (this.plan[(i + 1) % L.n] - this.plan[i]) * t;
  }

  // inputs for this step: { steer (radians), throttle, brake }
  drive(car) {
    const L = this.line;
    const near = L.nearest(car.X, car.Y, this.i);
    this.i = near.i;
    const V = Math.max(0, car.u);
    // steering: aim at a point ahead on the line (pure pursuit from the rear axle), damp any spin
    const look = clamp(5 + 0.32 * V, 7, 38);
    const p = L.at(near.s + look);
    const c = Math.cos(car.psi), s = Math.sin(car.psi);
    const rx = car.X - car.setup.b * c, ry = car.Y - car.setup.b * s;
    const tx = p.X - Math.sin(p.h) * this.offset, ty = p.Y + Math.cos(p.h) * this.offset;
    const dx = tx - rx, dy = ty - ry;
    const lx = dx * c + dy * s, ly = -dx * s + dy * c;
    const ld = Math.max(1, Math.hypot(lx, ly));
    const kp = 2 * (ly / ld) / ld;   // curvature of the arc to the aim point
    let steer = Math.atan(WHEELBASE * kp);
    steer -= 0.06 * (car.r - V * kp);  // turning faster than that arc (a slide): steer less
    const lock = car.usefulLock(car.V) * 1.25;
    steer = car.steerHelp(clamp(steer, -lock, lock));
    // speed: follow the plan a moment ahead. The force needed (to speed up or slow down towards it, plus drag,
    // rolling and tyre scrub) is turned into throttle or brake.
    const vT = this.planAt(near.s + V * 0.12 + 1);
    const S = car.setup, m = S.m, q = 0.5 * RHO_AIR * V * V;
    const aWant = clamp(2.5 * (vT - V), -60, 30);
    const A = S.steadyAt ? S.steadyAt(V) : { cda: S.aero.CdA, cla: S.aero.ClA };
    const F = m * aWant + A.cda * q + TYRE.roll * (m * GRAV + Math.max(0, A.cla) * q) + 0.04 * m * Math.abs(car.ayF);
    let throttle = 0, brake = 0;
    if (F > 0) {
      const g = Math.max(1, car.gear), kg = rpmPerMs(g), rpm = Math.max(V * kg, ENGINE.launch);
      const full = ENGINE.kw * 1000 * ENGINE.eff * powerShare(rpm) * kg / rpm;
      throttle = clamp(F / full, 0, 1);
    } else brake = clamp(-F / (CHASSIS.brakeMax * 0.95), 0, 1);
    if (Math.abs(car.beta) > 0.07) throttle *= 0.4;   // sliding: ease off
    this.target = vT;
    this.s = near.s;
    return { steer, throttle, brake };
  }
}
