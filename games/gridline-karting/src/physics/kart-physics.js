// Gridline Karting - go-kart vehicle model.
//
// A real kart has no suspension and no differential: the rear wheels sit on one solid axle, so in a
// corner the inside rear tyre has to scrub (it turns at the same speed as the outside one). Karts get
// round corners by lifting that inside rear wheel: weight moves to the outside under cornering, and
// steering with caster "jacks" the chassis diagonally, unloading the inside rear. This model does the
// same:
//   - 4 tyres with a combined-slip tyre curve (grip rises with slip, peaks, then falls into a slide),
//     grip from the tyre compound and the surface under each wheel, load sensitivity;
//   - weight transfer front/back and side to side (from filtered accelerations) plus steering jacking,
//     so the inside rear can lift right off (its load goes to zero);
//   - one rear axle spin speed shared by both rear wheels (drive, brakes and lock-ups act on it);
//   - engine with a centrifugal clutch (petrol) or a motor with power limit and speed governor (electric);
//   - aero drag, rolling resistance, soft-ground drag on grass and gravel;
//   - assists (Off / Low / High): speed-sensitive steering limit, counter-steer help, traction control,
//     anti-lock, and on High a stability helper.
// The chassis moves on the ground plane (x, z) with yaw only; Rapier moves it and resolves contacts
// with barriers and other karts. Height comes from the track surface.
//
// Frames: world x/z, yaw psi turns +Z towards +X. Kart frame: x = left, z = forward.
import { clamp, curve, damp, smoothstep, sign } from '../core/util.js';
import { SURFACES, compoundGrip } from './surfaces.js';

const G = 9.81, RHO = 1.225;
const VMIN_LAT = 2.0, VMIN_LONG = 2.0;
const TAU_LOAD = 0.06;            // weight transfer lag (s)
const RAD_TO_RPM = 60 / (2 * Math.PI);

export const ASSISTS = {
  off: { steerLimit: 1.6, counter: 0.0, tc: 0, abs: 0, stability: 0 },
  low: { steerLimit: 1.15, counter: 0.7, tc: 1.7, abs: 2.1, stability: 0.25 },
  high: { steerLimit: 1.0, counter: 1.0, tc: 1.15, abs: 1.2, stability: 1 },
  ai: { steerLimit: 1.1, counter: 0.7, tc: 1.35, abs: 1.4, stability: 0.5 },
};

/** Pacejka-style curve on normalised slip (1 = peak). */
function pac(s, C, B) { return Math.sin(C * Math.atan(B * s)); }

export class KartPhysics {
  constructor(def) {
    this.def = def;
    const L = def.wheelbase;
    this.lf = def.cgToFront * L;
    this.lr = L - this.lf;
    this.B = Math.tan(Math.PI / (2 * def.tyre.shape));
    const mk = (px, pz, front, R) => ({ px, pz, front, R, Fz: 0, grip: 1, surface: 'asphalt', wet: 0, slipA: 0, slipK: 0, skid: 0, spin: 0, spinRate: 0, lift: 0, fl: 0, alphaLag: 0 });
    this.w = [
      mk(def.trackF / 2, this.lf, true, def.rF),
      mk(-def.trackF / 2, this.lf, true, def.rF),
      mk(def.trackR / 2, -this.lr, false, def.rR),
      mk(-def.trackR / 2, -this.lr, false, def.rR),
    ];
    this.compound = def.compounds.dry;
    this.assist = ASSISTS.low;
    this.reset(0, 0, 0, 0);
  }

  reset(x, y, z, yaw) {
    this.x = x; this.y = y; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vz = 0; this.r = 0;
    this.omega = 0;
    this.steer = 0;
    this.ax = 0; this.ay = 0;
    this.rpm = this.def.engine.idle || 0;
    this.clutch = 0;
    this.tcGain = 1; this.absGain = 1;
    this.revTimer = 0; this.reversing = false;
    this.throttle = 0; this.brake = 0;
    this.slip = 0;            // body slip angle at the rear (rad)
    this.spinning = false;
    this.driveTorque = 0;
    this.limiterHit = false;
    for (const wh of this.w) { wh.Fz = this.def.mass * G / 4; wh.slipA = 0; wh.slipK = 0; wh.skid = 0; wh.spinRate = 0; wh.lift = 0; wh.alphaLag = 0; }
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  /** Forward speed (m/s, negative when rolling backwards). */
  get u() { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }
  get w_() { return this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw); }

  /** World position of wheel i (on the ground). */
  wheelWorld(i, out) {
    const wh = this.w[i], s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.x = this.x + wh.px * c + wh.pz * s;
    out.z = this.z - wh.px * s + wh.pz * c;
    return out;
  }

  /**
   * One physics step. inp = { throttle 0..1, brake 0..1, steer -1..1 (+ = left) or steerAngle (rad),
   * handbrake bool, hold bool (start lights) }. Wheel surfaces must be set before (setWheelSurface).
   */
  step(dt, inp) {
    this.throttle = inp.hold ? 0 : clamp(inp.throttle || 0, 0, 1);
    this.brake = clamp(inp.brake || 0, 0, 1);
    if (inp.hold) this.brake = 1;
    this.updateSteer(dt, inp);
    const n = 2, h = dt / n;
    for (let k = 0; k < n; k++) this.substep(h, inp);
  }

  setWheelSurface(i, surface, wetness) {
    const wh = this.w[i];
    wh.surface = surface;
    wh.wet = wetness;
    wh.grip = compoundGrip(this.compound, surface, wetness);
  }

  updateSteer(dt, inp) {
    const d = this.def, a = this.assist;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const u = this.vx * s + this.vz * c, w = this.vx * c - this.vz * s;
    const v = Math.abs(u);
    // rear slip angle (how far the back is stepping out)
    this.slip = Math.atan2(w - this.r * this.lr, Math.max(v, 1));
    this.spinning = v > 1.5 && Math.abs(Math.atan2(w, Math.abs(u) + 0.01)) > 1.3;
    let target;
    if (inp.steerAngle !== undefined) {
      target = inp.steerAngle;
    } else {
      // speed-sensitive limit: about the angle that uses all the front grip, times the assist factor
      const aLat = d.tyre.mu * G;
      const lim = (d.wheelbase * aLat) / Math.max(v * v, 4) + d.steerMargin;
      const maxA = Math.min(d.maxSteer, lim * a.steerLimit);
      target = (inp.steer || 0) * maxA;
    }
    // counter-steer help: steer towards where the kart is travelling when the back slides
    if (a.counter > 0 && v > 3) {
      const slide = Math.abs(this.slip) > 0.07 ? this.slip - Math.sign(this.slip) * 0.07 : 0;
      target += a.counter * slide;
    }
    target = clamp(target, -d.maxSteer, d.maxSteer);
    const rate = d.steerRate * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
  }

  substep(h, inp) {
    const d = this.def, m = d.mass, tyre = d.tyre, eng = d.engine, a = this.assist;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const u = this.vx * s + this.vz * c;
    const w = this.vx * c - this.vz * s;
    const r = this.r;
    const L = d.wheelbase;
    const W = m * G;

    // ---- wheel loads ----
    const longT = (m * this.ax * d.cgH) / L;
    const FzF = (W * this.lr) / L - longT;
    const FzR = (W * this.lf) / L + longT;
    const latM = m * this.ay * d.cgH;
    const dF = (latM * (this.lr / L)) / d.trackF;
    const dR = (latM * (this.lf / L)) / d.trackR;
    // steering jacking: caster lifts the inside rear (at full lock it comes right off the ground)
    const J = d.jack * Math.pow(Math.min(1, Math.abs(this.steer) / d.maxSteer), 1.3) * ((W * this.lf) / L) * 0.5;
    const jl = this.steer >= 0 ? 1 : -1; // inside = left when steering left
    const fz = [FzF / 2 - dF + 0.35 * J * jl, FzF / 2 + dF - 0.35 * J * jl, FzR / 2 - dR - J * jl, FzR / 2 + dR + J * jl];
    let tot = 0;
    for (let i = 0; i < 4; i++) { if (fz[i] < 0) fz[i] = 0; tot += fz[i]; }
    const norm = tot > 1 ? W / tot : 1;
    const Fz0 = W / 4;

    // ---- drive and brakes ----
    const rearR = d.rR;
    let Tdrive = 0, Tbrake = 0, Iax = d.axleI;
    const thr = this.throttle * this.tcGain;
    const wheelOmega = this.omega;
    // reverse: hold the brake when stopped (karts have no reverse; this is the "marshal push")
    if (this.brake > 0.5 && this.throttle < 0.05 && Math.abs(u) < 0.7 && !inp.hold) this.revTimer += h; else if (this.throttle > 0.05 || this.brake < 0.2) this.revTimer = 0;
    this.reversing = this.revTimer > 0.5;
    if (eng.kind === 'electric') {
      const wm = Math.abs(wheelOmega) * eng.ratio;
      this.rpm = wm * RAD_TO_RPM;
      const govern = clamp((eng.vmax + 0.25 - u) / 1.0, 0, 1);
      let Te = Math.min(eng.maxTorque, eng.maxPower / Math.max(wm, 1)) * thr * govern;
      if (thr < 0.02 && u > 1) Te = -eng.regen * Math.min(1, u / 4);
      this.limiterHit = govern < 0.5 && thr > 0.5;
      Tdrive = Te * eng.ratio * eng.eff;
      Iax += eng.inertia * eng.ratio * eng.ratio;
      this.clutch = 1;
    } else {
      const rpmC = Math.abs(wheelOmega) * eng.ratio * RAD_TO_RPM;
      if (rpmC >= eng.clutchFull) {
        this.rpm = rpmC;
      } else {
        const target = eng.idle + (eng.clutchFull - eng.idle) * Math.pow(this.throttle, 0.7);
        this.rpm = damp(this.rpm, Math.max(target, rpmC), this.throttle > 0.05 ? 0.09 : 0.18, h);
      }
      this.clutch = smoothstep(eng.clutchIn, eng.clutchFull, this.rpm);
      let Te = curve(eng.rpm, eng.torque, this.rpm) * thr;
      this.limiterHit = this.rpm > eng.limiter;
      if (this.limiterHit) Te = 0;
      if (thr < 0.02 && this.clutch > 0.5) Te = -eng.engBrake * (this.rpm / eng.limiter);
      Tdrive = Te * this.clutch * eng.ratio * eng.eff * (wheelOmega < -0.5 ? 0 : 1);
      if (this.clutch > 0.95 && rpmC >= eng.clutchFull * 0.98) Iax += eng.inertia * eng.ratio * eng.ratio;
    }
    if (this.reversing) Tdrive = u > -1.8 ? -55 : 0;
    else Tbrake = d.brakes.rear * this.brake * this.absGain;
    if (inp.handbrake && !this.reversing) Tbrake = Math.max(Tbrake, d.brakes.rear * 1.8);
    this.driveTorque = Tdrive;
    const frontBrake = this.reversing ? 0 : d.brakes.front * this.brake * this.absGain;

    // ---- tyres ----
    let sumX = 0, sumZ = 0, Mz = 0;
    let rearFx = 0, rearFmax = 0, rearVl = 0, kSum = 0;
    const C = tyre.shape, B = this.B;
    for (let i = 0; i < 4; i++) {
      const wh = this.w[i];
      const Fz = fz[i] * norm;
      wh.Fz = Fz;
      wh.lift = Fz < Fz0 * 0.06 ? 1 : 0;
      const vcx = w + r * wh.pz;
      const vcz = u - r * wh.px;
      let delta = 0;
      if (wh.front) delta = this.steer * (1 + 0.12 * Math.sign(wh.px) * Math.sign(this.steer));
      const sd = Math.sin(delta), cd = Math.cos(delta);
      const vl = vcx * sd + vcz * cd;
      const vt = vcx * cd - vcz * sd;
      const mu = tyre.mu * wh.grip * (wh.front ? 1 : tyre.rearGrip) * Math.max(0.6, 1 - tyre.loadSens * (Fz / Fz0 - 1));
      const Fmax = mu * Fz;
      // tyres take a short rolling distance to build side force (relaxation length)
      const alphaNow = Math.atan2(vt, Math.max(Math.abs(vl), VMIN_LAT));
      wh.alphaLag += (alphaNow - wh.alphaLag) * Math.min(1, (Math.max(Math.abs(vl), 1) * h) / 0.3);
      const alpha = wh.alphaLag;
      const sf = SURFACES[wh.surface] || SURFACES.asphalt;
      let Fl = 0, Ft = 0;
      if (wh.front) {
        const sy = alpha / tyre.alphaPeak;
        Ft = -Fmax * pac(Math.abs(sy), C, B) * Math.sign(sy);
        if (frontBrake > 0 && Math.abs(vl) > 0.05) {
          const fb = Math.min(frontBrake / 2 / wh.R, Fmax * 0.85);
          Fl -= Math.sign(vl) * fb;
          Ft *= Math.sqrt(Math.max(0, 1 - (fb / Math.max(Fmax, 1)) ** 2));
        }
        wh.slipA = alpha; wh.slipK = 0;
        wh.spinRate = vl / wh.R;
        const scrub = Math.abs(sy) - 1.25;
        wh.skid = scrub > 0 ? clamp(scrub * 0.8, 0, 1) * clamp(Math.abs(vl) / 6, 0, 1) : 0;
      } else {
        const kappa = (wheelOmega * wh.R - vl) / Math.max(Math.abs(vl), VMIN_LONG);
        const sx = kappa / tyre.kappaPeak, sy = alpha / tyre.alphaPeak;
        const sn = Math.hypot(sx, sy);
        if (sn > 1e-6) {
          const F = Fmax * pac(sn, C, B);
          Fl = (F * sx) / sn;
          Ft = (-F * sy) / sn;
        }
        rearFx += Fl; rearFmax += Fmax; rearVl += vl * 0.5; kSum += kappa * 0.5;
        wh.slipA = alpha; wh.slipK = kappa;
        wh.spinRate = wheelOmega;
        const ex = Math.max(Math.abs(sx) - 1.3, Math.abs(sy) - 1.15);
        wh.skid = ex > 0 && Fz > 20 ? clamp(ex * 0.9, 0, 1) * clamp(Math.hypot(vl, vt) / 5, 0, 1) : 0;
      }
      // rolling resistance and soft-ground drag
      const vmag = Math.hypot(vl, vt);
      const rollF = sf.roll * d.crr * Fz * clamp(Math.abs(vl) / 0.5, 0, 1);
      Fl -= Math.sign(vl) * rollF;
      if (sf.drag > 0 && vmag > 0.05) {
        const dg = sf.drag * Fz * clamp(vmag / 1.5, 0, 1);
        Fl -= (dg * vl) / vmag;
        Ft -= (dg * 0.5 * vt) / vmag;
      }
      const fx = Fl * sd + Ft * cd;
      const fzf = Fl * cd - Ft * sd;
      sumX += fx; sumZ += fzf;
      Mz += wh.pz * fx - wh.px * fzf;
    }

    // ---- rear axle (semi-implicit so it stays stable with stiff tyres) ----
    const K = ((rearFmax * B * C) / tyre.kappaPeak) * (rearR / Math.max(Math.abs(rearVl), VMIN_LONG));
    const Tnet = Tdrive - rearR * rearFx;
    let om = this.omega + (h * Tnet) / Iax / (1 + (h * rearR * K) / Iax);
    const dB = (Tbrake * h) / Iax;
    if (dB > 0) om = Math.abs(om) <= dB ? 0 : om - Math.sign(om) * dB;
    this.omega = om;

    // ---- assists: traction control and anti-lock on the rear axle ----
    if (a.tc > 0 && this.throttle > 0.1) {
      const lim = tyre.kappaPeak * a.tc;
      const target = kSum > lim ? clamp(1 - (kSum / lim - 1) * 2.5, 0.15, 1) : 1;
      this.tcGain = damp(this.tcGain, target, target < this.tcGain ? 0.02 : 0.15, h);
    } else this.tcGain = damp(this.tcGain, 1, 0.1, h);
    if (a.abs > 0 && this.brake > 0.1 && u > 2) {
      const lim = tyre.kappaPeak * a.abs;
      const target = kSum < -lim ? clamp(1 - (-kSum / lim - 1) * 2.0, 0.2, 1) : 1;
      this.absGain = damp(this.absGain, target, target < this.absGain ? 0.02 : 0.12, h);
    } else this.absGain = damp(this.absGain, 1, 0.08, h);

    // ---- aero drag ----
    const vm = Math.hypot(u, w);
    const dragK = 0.5 * RHO * d.cdA * vm;
    sumZ -= dragK * u;
    sumX -= dragK * w * 1.4;

    // ---- stability helper (High assist / AI) ----
    if (a.stability > 0 && vm > 3) {
      const ex = Math.abs(this.slip) > 0.16 ? this.slip - Math.sign(this.slip) * 0.16 : 0;
      Mz += a.stability * ex * d.izz * 9;
      Mz -= a.stability * r * d.izz * 0.6 * clamp(Math.abs(this.slip) / 0.4, 0, 1);
    }

    // ---- integrate (world frame) ----
    const aF = sumZ / m, aL = sumX / m;
    this.vx += (aF * s + aL * c) * h;
    this.vz += (aF * c - aL * s) * h;
    this.r += (Mz / d.izz) * h;
    this.yaw += this.r * h;
    this.ax = damp(this.ax, aF, TAU_LOAD, h);
    this.ay = damp(this.ay, aL, TAU_LOAD, h);

    // standing still: tyres hold the kart (no creeping)
    if (vm < 0.25 && this.throttle < 0.05 && !this.reversing) {
      this.vx *= 0.85; this.vz *= 0.85; this.r *= 0.8;
      if (Math.abs(this.omega) < 3) this.omega *= 0.8;
    }

    // wheel spin angles for the model
    for (const wh of this.w) wh.spin += wh.spinRate * h;
  }
}
