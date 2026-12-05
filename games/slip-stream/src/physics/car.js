// SLIP STREAM - car physics on track (stage 4). Plain JavaScript (no three.js), so the server can run the same sums
// later (stage 6). Fixed 120 steps a second (each done as two half steps), the same on every computer.
//
// Frames: car frame x forward, y LEFT; yaw (psi) positive = turning left. World (seen from above): X = three.js x,
// Y = -three.js z. Distances along the car are measured from the rear axle (front axle at WHEELBASE), as in the
// drawing; the physics position (X, Y) is the centre of gravity.
//
// What decides the handling:
// - Aero from the wind tunnel (aero/model.js through setup.js): drag = CdA * q, downforce = ClA * q with
//   q = 0.5 * rho * v^2, split front / rear by the aero balance. The numbers are looked up at the live ride heights,
//   so the car gains downforce as it squats under load, until the floor gets so close that it stalls (porpoising)
//   or touches the ground (bottoming: sparks, drag, and weight taken off the tyres).
// - Four tyres: grip grows with load, but less than in proportion; a grip curve against slip angle that peaks and
//   then falls only a little (slides can be caught); one friction circle shared by cornering, braking and driving.
// - Weight shift: forward and back through the springs (so braking lowers the nose), side to side onto the tyres.
// - The same engine for everyone (about 840 hp), 8 gears, automatic or manual. Rear-wheel drive.
import { WHEELBASE, WHEEL_Y_F, WHEEL_Y_R, TYRE_W_F, TYRE_W_R } from '../car/regs.js';
import { ENGINE_KW, RHO_AIR } from '../aero/model.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const STEP = 1 / 120;
const SUB = 2;
export const GRAV = 9.81;

export const ENGINE = {
  kw: ENGINE_KW, eff: 0.93, idle: 4000, launch: 7500, max: 12500, upshift: 12150,
  // share of full power against rpm (flat at the top, like a hybrid racing engine)
  power: [[2000, 0.2], [4000, 0.40], [6000, 0.62], [8000, 0.80], [9500, 0.92], [10500, 0.98], [11000, 1], [12500, 1]],
  gears: [95, 125, 156, 189, 225, 265, 312, 365],   // top speed of each gear at max rpm (km/h)
  reverse: 45, shiftTime: 0.05,
  engineBrake: 70,   // engine braking torque at max rpm (Nm)
};
// mu: grip at load0 (N); sens: load sensitivity; peak: slip angle of most grip; slide: grip left when sliding;
// relax: relaxation length (m); roll: rolling resistance
// rear: the wider rear tyres grip a little more for the same load (stability)
const TYRE_SENS = 0.12;
export const TYRE = { mu: 1.65, load0: 2500, sens: TYRE_SENS, peak: 6 * D2R, slide: 0.82, relax: 0.3, roll: 0.012, vMin: 4,
  rear: 1.07 * Math.pow(TYRE_W_R / TYRE_W_F, TYRE_SENS) };
export const CHASSIS = {
  cgH: 0.27,                  // centre of gravity height (m)
  izK: 0.55,                  // yaw inertia = izK * m * a * b
  lock: 20 * D2R,             // steering lock at the front wheels
  brakeMax: 42000,            // brake force at full pedal (N, all four wheels)
  brakeBias: 0.57,            // share of the braking on the front wheels
  springF: 450000, springR: 400000,   // wheel rate per axle, tyres included (N/m)
  zeta: 0.4,                  // suspension damping (share of critical)
  sprung: 0.88,               // share of the mass on the springs
  rollF: 0.55,                // share of the side-to-side weight shift taken by the front tyres
  plank: { k: 1.6e6, c: 1.2e4, mu: 0.4 },   // floor plank / wing skid on the ground: stiffness, damping, friction
  // floor stall: when the floor (average height) gets below `on` (m) the air under it breaks away and it keeps only
  // `low` of its downforce, until the car has risen above `off`. The air breaks away fast (tauIn, s) and comes back
  // more slowly (tauOut): with the springs that makes the car bounce on the straights (porpoising).
  stall: { on: 0.014, off: 0.0155, low: 0.3, tauIn: 0.025, tauOut: 0.07 },
};

// share of full power at an rpm
export function powerShare(rpm) {
  const P = ENGINE.power;
  if (rpm <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++) {
    if (rpm <= P[i][0]) return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * (rpm - P[i - 1][0]) / (P[i][0] - P[i - 1][0]);
  }
  return P[P.length - 1][1];
}
// engine rpm per m/s of road speed in a gear (-1 = reverse)
export function rpmPerMs(gear) {
  return ENGINE.max / ((gear < 0 ? ENGINE.reverse : ENGINE.gears[clamp(gear, 1, 8) - 1]) / 3.6);
}
// tyre grip (peak friction coefficient) at a load (N)
export function tyreMu(Fz) { return TYRE.mu * Math.pow(Math.max(Fz, 300) / TYRE.load0, -TYRE.sens); }
// share of the peak sideways grip at a slip angle (radians, any sign)
export function gripCurve(alpha) {
  const x = Math.abs(alpha) / TYRE.peak;
  return x <= 1 ? 2 * x / (1 + x * x) : TYRE.slide + (1 - TYRE.slide) * Math.exp(-(x - 1) * 1.3);
}

// how high the working part of the floor is (m), from the ride heights at the front and rear axle: mostly the
// front of the floor, some of the diffuser kick. Below CHASSIS.stall.on the air under the floor chokes.
// at = { front, kick }: where those are on this car (x, m from the rear axle; carSetup works them out).
export function floorHeight(hF, hR, at = { front: 2.55, kick: 0.5 }) {
  return 0.6 * (hR + (hF - hR) * at.front / WHEELBASE) + 0.4 * (hR + (hF - hR) * at.kick / WHEELBASE);
}

export class CarPhysics {
  constructor(setup) {
    this.alpha = new Float64Array(4);
    this.load = new Float64Array(4);
    this.use = new Float64Array(4);
    this.A = { cda: 0, cla: 0, mom: 0, flc: 0, flx: 0 };
    this.auto = true; this.tc = true; this.abs = true;
    this.setSetup(setup);
    this.reset(0, 0, 0);
  }

  // a new setup (the design changed): keep the car moving
  setSetup(setup) {
    this.setup = setup;
    this.wheelX = [setup.a, setup.a, -setup.b, -setup.b];
    this.wheelY = [WHEEL_Y_F, -WHEEL_Y_F, WHEEL_Y_R, -WHEEL_Y_R];
    this.contactF = new Float64Array(setup.contacts.length);
  }

  reset(X, Y, psi, speed = 0) {
    Object.assign(this, {
      X, Y, psi, u: speed, v: 0, r: 0, zF: 0, zR: 0, vzF: 0, vzR: 0, axF: 0, ayF: 0, flow: 1, stalled: false,
      gear: 1, shiftT: 0, revT: 0, rpm: ENGINE.idle, delta: 0, time: 0, spin: 0,
      V: Math.abs(speed), q: 0, down: 0, downF: 0, drag: 0, cla: 0, cda: 0, contact: 0, slipNow: 0, beta: 0,
      hF: this.setup.rideF, hR: this.setup.rideR, hEff: 0, thr: 0, brk: 0, open: 0,
    });
    this.alpha.fill(0); this.use.fill(0); this.contactF.fill(0);
    if (speed > 0) {
      // rolling start: the right gear, and the springs already squashed by the downforce at that speed
      let g = 1;
      while (g < 8 && speed * rpmPerMs(g) > ENGINE.upshift - 600) g++;
      this.gear = g;
      const S = this.setup, q = 0.5 * RHO_AIR * speed * speed;
      for (let i = 0; i < 40; i++) {
        const A = S.aeroAt(S.rideF - this.zF, S.rideR - this.zR, this.A);
        const dF = A.mom * q / WHEELBASE;
        this.zF += (dF / S.kF - this.zF) * 0.5;
        this.zR += ((A.cla * q - dF) / S.kR - this.zR) * 0.5;
      }
    }
  }

  // the most steering that is still useful at a speed (radians): enough for the tightest line the tyres can hold,
  // plus a little to play with. Keyboard, mouse and gamepad steering are scaled to this.
  usefulLock(V) {
    const S = this.setup, q = 0.5 * RHO_AIR * V * V;
    const aLat = TYRE.mu * 0.9 * (GRAV + Math.max(0, S.aero.ClA) * q / S.m);
    const geo = WHEELBASE * aLat / Math.max(V * V, 1);
    return clamp(geo * 1.15 + 0.45 * TYRE.peak, 3 * D2R, CHASSIS.lock);
  }

  // Steering help: a steering angle wanted (radians) cut back when the front tyres are already sliding well past
  // their best angle (more lock would only scrub), so a full press on a key turns the car as hard as it can go.
  steerHelp(want) {
    const af = (this.alpha[0] + this.alpha[1]) / 2, over = Math.abs(af) - 1.3 * TYRE.peak;
    if (over > 0 && Math.sign(want) === -Math.sign(af)) {
      const lim = Math.abs(this.delta) - over * 0.6;
      if (Math.abs(want) > lim) return Math.sign(want) * Math.max(0, lim);
    }
    return want;
  }

  // inp: { steer (front wheel angle, radians, + = left), throttle 0..1, brake 0..1, up, down (gear buttons, one step),
  //        slip (share of drag taken away by a car ahead, 0..0.4) }
  step(inp) {
    this.gears(inp);
    for (let k = 0; k < SUB; k++) this.sub(inp, STEP / SUB);
    this.time += STEP;
  }

  gears(inp) {
    const V = Math.hypot(this.u, this.v);
    if (this.shiftT > 0) this.shiftT -= STEP;
    // reverse: hold the brake while stopped (automatic gears), or shift down from first while stopped (manual)
    if (this.gear > 0) {
      if (this.auto && V < 0.8 && inp.brake > 0.5 && inp.throttle < 0.05) {
        this.revT += STEP;
        if (this.revT > 0.4) this.shift(-1);
      } else this.revT = 0;
    } else if (inp.throttle > 0.1 && this.u > -1) this.shift(1);
    if (!this.auto) {
      if (inp.up) this.shift(this.gear < 0 ? 1 : Math.min(8, this.gear + 1));
      if (inp.down) { if (this.gear > 1) this.shift(this.gear - 1); else if (this.gear === 1 && V < 1.5) this.shift(-1); }
      return;
    }
    if (this.gear > 0 && this.shiftT <= 0) {
      const sp = Math.abs(this.u);
      if (this.gear < 8 && sp * rpmPerMs(this.gear) > ENGINE.upshift) this.shift(this.gear + 1);
      else if (this.gear > 1 && sp * rpmPerMs(this.gear - 1) < (inp.brake > 0.1 ? 11800 : 10300)) this.shift(this.gear - 1);
    }
  }
  shift(g) {
    if (g === this.gear) return;
    this.gear = g; this.shiftT = ENGINE.shiftTime; this.revT = 0;
  }

  sub(inp, dt) {
    const S = this.setup, m = S.m, WB = WHEELBASE;
    let throttle = clamp(inp.throttle || 0, 0, 1), brake = clamp(inp.brake || 0, 0, 1);
    if (this.gear < 0) { const t = throttle; throttle = brake; brake = t; }   // in reverse the pedals swap
    const delta = clamp(inp.steer || 0, -CHASSIS.lock, CHASSIS.lock);
    this.delta = delta;
    const u = this.u, v = this.v, r = this.r;
    const V = Math.sqrt(u * u + v * v);

    // ---- aero at the live ride heights (floor height at the axles)
    const hF = S.rideF - this.zF, hR = S.rideR - this.zR;
    const A = S.aeroAt(hF, hR, this.A);
    const hEff = floorHeight(hF, hR, S.floorAt);
    const ST = CHASSIS.stall;
    if (!this.stalled && hEff < ST.on) this.stalled = true;
    else if (this.stalled && hEff > ST.off) this.stalled = false;
    const tgt = this.stalled ? ST.low : 1;
    this.flow += (tgt - this.flow) * (1 - Math.exp(-dt / (tgt < this.flow ? ST.tauIn : ST.tauOut)));
    const lost = A.flc * (1 - this.flow);
    const q = 0.5 * RHO_AIR * V * V;
    const slip = clamp(inp.slip || 0, 0, 0.4);
    // 2026 active aero ("straight mode"): flat out on a straight the wing flaps open (less drag, less downforce);
    // they close as soon as the driver brakes, lifts or turns. open: 0 = corner mode, 1 = straight mode.
    const AA = S.activeAero;
    if (AA) {
      const want = throttle > 0.9 && brake === 0 && Math.abs(delta) < 0.03 && V > 40 ? 1 : 0;
      this.open += (want - this.open) * (1 - Math.exp(-dt / (want ? 0.4 : 0.1)));
    }
    const o = AA ? this.open : 0;
    const aD = AA ? 1 + (AA.kd - 1) * o : 1, aL = AA ? 1 + (AA.kl - 1) * o : 1, aF = AA ? 1 + (AA.kf - 1) * o : 1;
    const cda = A.cda * (1 - slip) * aD;
    const cla = A.cla * aL - lost, mom = A.mom * aL * aF - lost * A.flx;
    const down = cla * q, downF = mom * q / WB, downR = down - downF, drag = cda * q;

    // ---- floor plank and front wing touching the ground (points in the drawing frame)
    const th = (hF - hR) / WB;
    const vhR = -this.vzR, vhF = -this.vzF;
    let cF = 0, cR = 0, cSum = 0;
    const P = CHASSIS.plank;
    for (let i = 0; i < S.contacts.length; i++) {
      const c = S.contacts[i];
      const y = hR + c.x * th + c.y;
      let f = 0;
      if (y < 0) f = Math.max(0, -y * P.k - (vhR + (vhF - vhR) * c.x / WB) * P.c);
      this.contactF[i] = f;
      cSum += f; cF += f * c.x / WB; cR += f * (1 - c.x / WB);
    }

    // ---- suspension: each axle squashes under its share of the downforce and of the weight shift
    const dLong = -m * this.axF * S.cgH / WB;   // braking (axF < 0) moves weight to the front
    const eF = downF + dLong - cF, eR = downR - dLong - cR;
    this.vzF += (eF - S.kF * this.zF - S.cF * this.vzF) / S.mF * dt;
    this.vzR += (eR - S.kR * this.zR - S.cR * this.vzR) / S.mR * dt;
    this.zF += this.vzF * dt;
    this.zR += this.vzR * dt;
    const NF = Math.max(0, S.WF + S.kF * this.zF + S.cF * this.vzF);
    const NR = Math.max(0, S.WR + S.kR * this.zR + S.cR * this.vzR);
    // side to side (turning left, ayF > 0, loads the right-hand tyres)
    const roll = m * this.ayF * S.cgH;
    const dF = roll * CHASSIS.rollF / (2 * WHEEL_Y_F), dR = roll * (1 - CHASSIS.rollF) / (2 * WHEEL_Y_R);
    const L = this.load;
    L[0] = NF / 2 - dF; L[1] = NF / 2 + dF; L[2] = NR / 2 - dR; L[3] = NR / 2 + dR;
    for (const [i, j] of [[0, 1], [2, 3]]) {
      if (L[i] < 0) { L[j] += L[i]; L[i] = 0; }
      if (L[j] < 0) { L[i] += L[j]; L[j] = 0; }
    }

    // ---- engine
    const kg = rpmPerMs(this.gear), dir = this.gear < 0 ? -1 : 1;
    const wheelRpm = Math.abs(u) * kg;
    let thr = this.shiftT > 0 ? 0 : throttle;
    if (wheelRpm > ENGINE.max) thr = 0;   // rev limiter
    const rpm = Math.max(wheelRpm, ENGINE.idle + (ENGINE.launch - ENGINE.idle) * thr);   // the clutch slips below this
    let drive = 0;
    if (thr > 0) drive = dir * thr * ENGINE.kw * 1000 * ENGINE.eff * powerShare(rpm) * kg / rpm;
    if (wheelRpm > ENGINE.idle * 0.5) drive -= Math.sign(u) * ENGINE.engineBrake * (1 - thr) * (wheelRpm / ENGINE.max) * kg * 0.10472;
    const brakeF = brake * CHASSIS.brakeMax;

    // ---- tyres
    let Fx = 0, Fy = 0, Mz = 0, spin = 0;
    const cd = Math.cos(delta), sd = Math.sin(delta);
    const kRel = (vl) => 1 - Math.exp(-(Math.abs(vl) + 1) * dt / TYRE.relax);
    for (let i = 0; i < 4; i++) {
      const front = i < 2, x = this.wheelX[i], y = this.wheelY[i];
      const vx = u - r * y, vy = v + r * x;
      const c = front ? cd : 1, s = front ? sd : 0;
      const vl = vx * c + vy * s, vt = -vx * s + vy * c;
      this.alpha[i] += (Math.atan2(vt, Math.max(Math.abs(vl), TYRE.vMin)) - this.alpha[i]) * kRel(vl);
      const al = this.alpha[i], Fz = L[i];
      const Fmax = tyreMu(Fz) * Fz * (front ? 1 : TYRE.rear);
      const Ft = -Math.sign(al) * Fmax * gripCurve(al);
      // grip left over by the cornering force (the assists keep braking and driving inside it; traction help also
      // backs off while the rear is sliding, so the throttle alone can't spin the car)
      const spare = Fmax * Math.sqrt(Math.max(0.0225, 1 - (Ft / Math.max(Fmax, 1)) ** 2));
      let Fd = front ? 0 : drive / 2;
      if (!front && Math.abs(Fd) > spare) spin = Math.max(spin, Math.abs(Fd) / Math.max(spare, 1) - 1);
      if (!front && this.tc && thr > 0) {
        const cap = spare * (Math.abs(al) > 1.3 * TYRE.peak ? 0.3 : 1);
        if (Math.abs(Fd) > cap) Fd = Math.sign(Fd) * cap;
      }
      // braking help: the fronts brake right up to the grip left over, the rears keep some for cornering, so braking
      // into a corner doesn't swing the back round
      let Fb = brakeF * (front ? CHASSIS.brakeBias : 1 - CHASSIS.brakeBias) / 2;
      if (this.abs) Fb = Math.min(Fb, front ? spare : 0.75 * spare);
      const sv = Math.abs(vl) > 0.5 ? Math.sign(vl) : vl / 0.5;
      let Fl = Fd - (Fb + TYRE.roll * Fz) * sv, Ftt = Ft;
      const mag = Math.hypot(Fl, Ftt);
      this.use[i] = Fmax > 1 ? mag / Fmax : 0;
      if (mag > Fmax && mag > 0) { const k = Fmax / mag; Fl *= k; Ftt *= k; }
      const fx = Fl * c - Ftt * s, fy = Fl * s + Ftt * c;
      Fx += fx; Fy += fy; Mz += x * fy - y * fx;
    }
    // ---- air and the plank sliding on the ground
    if (V > 0.05) { const k = (drag + P.mu * cSum) / V; Fx -= k * u; Fy -= k * v; }

    // ---- move
    const ax = Fx / m, ay = Fy / m;
    this.u += (ax + r * v) * dt;
    this.v += (ay - r * u) * dt;
    this.r += Mz / S.Iz * dt;
    const kf = 1 - Math.exp(-dt / 0.05);
    this.axF += (ax - this.axF) * kf;
    this.ayF += (ay - this.ayF) * kf;
    // standing still: the tyres hold the car; the brakes never push it backwards
    if (V < 0.25 && thr === 0 && (brake > 0.05 || V < 0.08)) { this.u *= 0.5; this.v *= 0.5; this.r *= 0.5; }
    if (brake > 0 && thr === 0 && u !== 0 && Math.sign(this.u) !== Math.sign(u)) this.u = 0;
    this.psi += this.r * dt;
    const cp = Math.cos(this.psi), sp = Math.sin(this.psi);
    this.X += (this.u * cp - this.v * sp) * dt;
    this.Y += (this.u * sp + this.v * cp) * dt;

    // ---- for the screen
    this.V = V; this.q = q; this.down = down; this.downF = downF; this.drag = drag; this.cla = cla; this.cda = cda;
    this.hF = hF; this.hR = hR; this.hEff = hEff; this.contact = cSum; this.slipNow = slip;
    this.rpm = rpm; this.spin = spin; this.thr = thr; this.brk = brake;
    this.beta = Math.atan2(this.v, Math.max(Math.abs(this.u), 1));
  }

  // where the car is for drawing: rear axle on the ground (world X, Y), heading, and the sprung body's height and
  // pitch (the car frame of assembleCar)
  pose() {
    const b = this.setup.b, c = Math.cos(this.psi), s = Math.sin(this.psi);
    return { X: this.X - b * c, Y: this.Y - b * s, psi: this.psi, rideR: this.hR, pitch: Math.asin(clamp((this.hF - this.hR) / WHEELBASE, -0.2, 0.2)) };
  }
  // a wheel's position on the ground (world X, Y), i = 0 FL, 1 FR, 2 RL, 3 RR
  wheelPos(i) {
    const c = Math.cos(this.psi), s = Math.sin(this.psi), x = this.wheelX[i], y = this.wheelY[i];
    return [this.X + x * c - y * s, this.Y + x * s + y * c];
  }
}

// ------------------------------------------------------------------------------------------------ slipstream

// How much of your drag the cars ahead take away (0..0.35): up to about 30% close behind a car, fading over
// about 70 m and to nothing a couple of metres to the side. A car with more drag punches a bigger hole in the air.
// others: [{ X, Y, psi, V, cda }]
export function slipstream(me, others) {
  let best = 0;
  const fx0 = Math.cos(me.psi), fy0 = Math.sin(me.psi);
  for (const o of others) {
    if (o === me || o.V < 15) continue;
    const fx = Math.cos(o.psi), fy = Math.sin(o.psi);
    if (fx * fx0 + fy * fy0 < 0.85) continue;   // not going the same way
    const dx = me.X - o.X, dy = me.Y - o.Y;
    const back = -(dx * fx + dy * fy);           // how far behind it
    if (back < 3 || back > 80) continue;
    const side = Math.abs(-dx * fy + dy * fx);
    const width = 1.5 + back * 0.025;
    if (side > width) continue;
    const near = back < 6 ? (back - 3) / 3 : 1;
    const s = 0.3 * near * Math.exp(-(back - 6) / 40) * (1 - (side / width) ** 2) *
      clamp((o.cda || 1.2) / 1.2, 0.7, 1.25) * clamp((o.V - 15) / 25, 0, 1);
    best = Math.max(best, s);
  }
  return Math.min(0.35, best);
}
