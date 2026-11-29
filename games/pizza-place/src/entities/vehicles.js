// Vehicles: the job cars/trucks (driven by players), drive-thru customer cars and the NPC helpers'
// delivery/supply trips. Models come from the Blender GLB; wheels and truck crates are instanced.
//
// Driving model (written for this game): a simple "bicycle" car. Forward speed is changed by throttle,
// brakes and drag; turning rate = speed / wheelbase * tan(steer); sideways speed bleeds off quickly
// (grip), a bit slower with the handbrake so you can slide. Two circles (front/back) bump off walls.
import * as THREE from 'three';
import { Assets } from '../render/assets.js';
import { VEHICLES, DRIVE_PATH, DRIVE_WINDOW_Z, DRIVE_SLOT_GAP, routeTo } from '../../shared/map.js';
import { STOCK_INFO, JOBS } from '../../shared/data.js';

const PI = Math.PI;
export const SPEC = {
  car: { model: 'car_delivery', wheel: 'wheel_car', r: 0.95, half: 1.2, maxSpeed: 21, reverse: 7, accel: 11, brake: 26, steer: 0.62, wheelbase: 2.6,
         wheels: [[0.86, 0.38, 1.3], [-0.86, 0.38, 1.3], [0.86, 0.38, -1.3], [-0.86, 0.38, -1.3]], seat: [0.45, 0.17, -0.35], exit: 2.0 },
  truck: { model: 'truck_supply', wheel: 'wheel_truck', r: 1.2, half: 2.0, maxSpeed: 15, reverse: 5, accel: 6.5, brake: 18, steer: 0.5, wheelbase: 4.1,
           wheels: [[1.08, 0.48, 2.2], [-1.08, 0.48, 2.2], [1.08, 0.48, -1.9], [-1.08, 0.48, -1.9]], seat: [0.5, 0.75, 1.85], exit: 2.4,
           crates: [[0.56, 0.94, 0.3], [-0.56, 0.94, 0.3], [0.56, 0.94, -0.6], [-0.56, 0.94, -0.6], [0.56, 0.94, -1.5], [-0.56, 0.94, -1.5]] },
};
SPEC.customer = { ...SPEC.car, model: 'car_customer' };
const CAR_COLORS = [0xe84a5f, 0x3a8fd8, 0xf2c330, 0x58c46a, 0x9b72cf, 0xf08a24, 0xeeeeee, 0x37404c];

const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _c = new THREE.Color();

// ---- path helpers ----
function offsetPath(pts, d) {   // move a centre-line path to the right-hand lane
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(pts.length - 1, i + 1)];
    let n1x = 0, n1z = 0, n2x = 0, n2z = 0;
    if (i > 0) { const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1; n1x = -dz / L; n1z = dx / L; }
    if (i < pts.length - 1) { const dx = c.x - b.x, dz = c.z - b.z, L = Math.hypot(dx, dz) || 1; n2x = -dz / L; n2z = dx / L; }
    if (i === 0) { n1x = n2x; n1z = n2z; }
    if (i === pts.length - 1) { n2x = n1x; n2z = n1z; }
    let mx = n1x + n2x, mz = n1z + n2z; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = d / Math.max(0.3, mx * n1x + mz * n1z);
    out.push({ x: b.x + mx * k, z: b.z + mz * k });   // (-dz, dx) is the right-hand side of travel
  }
  return out;
}
class Path {
  constructor(pts) {
    this.pts = pts; this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    this.length = this.cum[this.cum.length - 1];
  }
  at(s, out = {}) {
    s = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[i], seg = this.cum[i] - this.cum[i - 1] || 1, f = (s - this.cum[i - 1]) / seg;
    out.x = a.x + (b.x - a.x) * f; out.z = a.z + (b.z - a.z) * f; out.yaw = Math.atan2(b.x - a.x, b.z - a.z);
    return out;
  }
}
const DRIVE = new Path(DRIVE_PATH);
const WINDOW_S = (() => { let s = 0; for (let i = 1; i < DRIVE_PATH.length; i++) { const a = DRIVE_PATH[i - 1], b = DRIVE_PATH[i]; if (a.x === -22 && b.x === -22) return s + (DRIVE_WINDOW_Z - a.z); s += Math.hypot(b.x - a.x, b.z - a.z); } return 0; })();

function lookFromArr(a) { return { skin: a[0], hair: a[1], pants: a[2], shirt: a[3], style: a[4] }; }
function lerpAngle(a, b, f) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * f; }

export class Vehicles {
  constructor(scene, mat) {
    this.scene = scene; this.mat = mat;
    this.list = VEHICLES.map((v) => this._make(v.id, v.type, SPEC[v.type].model, v));
    this.byId = Object.fromEntries(this.list.map((v) => [v.id, v]));
    this.wheels = {};
    for (const k of ['wheel_car', 'wheel_truck']) {
      const m = new THREE.InstancedMesh(Assets.geo(k), mat, 64);
      m.count = 0; m.frustumCulled = false; m.castShadow = true; scene.add(m); this.wheels[k] = m;
    }
    this.crates = new THREE.InstancedMesh(Assets.geo('crate'), new THREE.MeshLambertMaterial({ vertexColors: true }), 24);
    this.crates.count = 0; this.crates.frustumCulled = false; this.crates.setColorAt(0, _c.set(0xffffff)); scene.add(this.crates);
    this.drive = new Map();   // drive-thru car views by id
    this.trips = new Map();   // NPC trip views by id
    this.firstSync = true;
  }

  _make(id, type, model, at) {
    const geo = model === 'car_customer' ? Assets.recolor('car_customer', 0xff00ff, CAR_COLORS[at.color || 0]) : Assets.geo(model);
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const v = { id, type, spec: SPEC[type === 'customer' ? 'customer' : type], mesh, x: at.x, z: at.z, yaw: at.yaw, spd: 0, vl: 0, steer: 0,
                spin: 0, roll: 0, pitch: 0, driver: null, cargo: [], buf: [], local: false, visible: true };
    this._place(v);
    return v;
  }

  _place(v) {
    _e.set(v.pitch, v.yaw, v.roll); _q.setFromEuler(_e);
    v.mesh.position.set(v.x, 0.02, v.z); v.mesh.quaternion.copy(_q);
  }

  // ---- network ----
  onSnapshot(time, arr) {
    arr.forEach((a, i) => {
      const v = this.list[i];
      if (!v || v.local) return;
      v.buf.push({ t: time, x: a[0], z: a[1], yaw: a[2], spd: a[3] });
      if (v.buf.length > 12) v.buf.shift();
    });
  }

  setMeta(veh) {
    for (const [id, driver, cargo] of veh) {
      const v = this.byId[id];
      if (v) { v.driver = driver; v.cargo = cargo; }
    }
  }

  // ---- local driving ----
  driveLocal(v, inp, dt, collision, others) {
    const S = v.spec;
    const fwdIn = inp.y, steerIn = -inp.x, hand = inp.hand;
    const speedK = Math.min(1, Math.abs(v.spd) / S.maxSpeed);
    const target = steerIn * S.steer * (1 - 0.55 * speedK);
    v.steer += (target - v.steer) * Math.min(1, dt * 7);
    if (fwdIn > 0.05) v.spd += (v.spd < -0.3 ? S.brake : S.accel * (1 - 0.6 * speedK)) * fwdIn * dt;
    else if (fwdIn < -0.05) v.spd -= (v.spd > 0.3 ? S.brake : S.accel * 0.7) * -fwdIn * dt;
    else v.spd -= Math.sign(v.spd) * Math.min(Math.abs(v.spd), (2.2 + Math.abs(v.spd) * 0.08) * dt);
    if (hand) v.spd -= Math.sign(v.spd) * Math.min(Math.abs(v.spd), 9 * dt);
    v.spd = Math.max(-S.reverse, Math.min(S.maxSpeed, v.spd));
    const yawRate = (v.spd / S.wheelbase) * Math.tan(v.steer);
    v.yaw += yawRate * dt;
    v.vl += yawRate * v.spd * (hand ? 0.22 : 0.08) * dt;      // slide outwards in fast turns
    v.vl *= Math.exp(-(hand ? 2.2 : 9) * dt);
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = -fz, rz = fx;
    v.x += (fx * v.spd + rx * v.vl) * dt;
    v.z += (fz * v.spd + rz * v.vl) * dt;
    // bump off walls / trees: test a circle at the front and at the back
    let hit = false;
    for (const sgn of [1, -1]) {
      const p = { x: v.x + fx * S.half * sgn, z: v.z + fz * S.half * sgn };
      const ox = p.x, oz = p.z;
      if (collision.pushOut(p, S.r, 0.3, 1.5)) { v.x += p.x - ox; v.z += p.z - oz; hit = true; }
    }
    for (const o of others) {   // other vehicles: simple circle push
      const dx = v.x - o.x, dz = v.z - o.z, d = Math.hypot(dx, dz), R = 2.4;
      if (d < R && d > 0.01) { v.x += (dx / d) * (R - d); v.z += (dz / d) * (R - d); hit = true; }
    }
    if (hit) { v.spd *= Math.pow(0.15, dt * 6); }
    v.roll += ((yawRate * v.spd * 0.012) - v.roll) * Math.min(1, dt * 6);
    v.pitch += ((fwdIn > 0 ? -0.015 : fwdIn < 0 && v.spd > 1 ? 0.03 : 0) - v.pitch) * Math.min(1, dt * 4);
    return hit;
  }

  seatPose(v) {
    const [sx, sy, sz] = v.spec.seat, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    return { x: v.x + sx * c + sz * s, y: sy, z: v.z - sx * s + sz * c, yaw: v.yaw };
  }
  exitPoint(v) {
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw), d = v.spec.exit;
    return { x: v.x + c * d, z: v.z - s * d };
  }

  // ---- computer-driven cars from the game state ----
  syncNpc(g, now) {
    const seen = new Set();
    for (const c of g.cars) {
      const [id, look, color, , , st, slot] = c;
      seen.add(id);
      let d = this.drive.get(id);
      const target = st === 'leave' ? DRIVE.length : WINDOW_S - slot * DRIVE_SLOT_GAP;
      if (!d) {
        d = this._make('dt' + id, 'customer', 'car_customer', { x: 0, z: 0, yaw: 0, color });
        d.s = this.firstSync ? target : 0; d.look = lookFromArr(look);
        this.drive.set(id, d);
      }
      d.target = target;
    }
    for (const [id, d] of this.drive) if (!seen.has(id)) d.target = DRIVE.length;
    // trips
    const tseen = new Set();
    for (const [id, kind, route, t0, dur] of g.trips) {
      tseen.add(id);
      if (this.trips.has(id)) continue;
      const center = routeTo(route);
      const out = new Path(offsetPath(center, 2.2)), back = new Path(offsetPath(center.slice().reverse(), 2.2));
      const v = this._make('trip' + id, kind, SPEC[kind].model, { x: center[0].x, z: center[0].z, yaw: 0 });
      v.trip = { out, back, t0, dur, pause: kind === 'car' ? 8 : 14, kind };
      v.cargo = [];
      this.trips.set(id, v);
    }
    for (const [id, v] of this.trips) if (!tseen.has(id)) { this.scene.remove(v.mesh); this.trips.delete(id); }
    this.firstSync = false;
  }

  // Remote vehicles interpolate ~0.12 s behind; NPC cars move along their paths.
  update(dt, renderTime, simNow) {
    for (const v of this.list) {
      if (v.local) continue;
      const b = v.buf;
      if (b.length >= 2) {
        let i = b.length - 1;
        while (i > 0 && b[i - 1].t > renderTime) i--;
        const A = b[Math.max(0, i - 1)], B = b[i];
        const f = B.t > A.t ? Math.max(0, Math.min(1.2, (renderTime - A.t) / (B.t - A.t))) : 1;
        v.x = A.x + (B.x - A.x) * f; v.z = A.z + (B.z - A.z) * f; v.yaw = lerpAngle(A.yaw, B.yaw, f); v.spd = B.spd;
      } else if (b.length === 1) { v.x = b[0].x; v.z = b[0].z; v.yaw = b[0].yaw; v.spd = b[0].spd; }
      v.roll *= 0.9; v.pitch *= 0.9;
    }
    for (const [id, d] of this.drive) {
      const gap = d.target - d.s;
      if (gap > 0.01) d.s += Math.min(gap, Math.min(10, gap * 1.3 + 1.5) * dt), d.spd = Math.min(10, gap * 1.3 + 1.5);
      else d.spd = 0;
      const p = DRIVE.at(d.s);
      d.x = p.x; d.z = p.z; d.yaw = lerpAngle(d.yaw, p.yaw, Math.min(1, dt * 6));
      if (d.s >= DRIVE.length - 0.5) { this.scene.remove(d.mesh); this.drive.delete(id); }
    }
    for (const v of this.trips.values()) {
      const T = v.trip, travel = Math.max(1, (T.dur - T.pause) / 2), el = simNow - T.t0;
      let p;
      if (el < travel) { p = T.out.at((el / travel) * T.out.length); v.spd = T.out.length / travel; }
      else if (el < travel + T.pause) { p = T.out.at(T.out.length); v.spd = 0; if (T.kind === 'truck' && !v.cargo.length) v.cargo = ['dough', 'cheese', 'sauce', 'boxes']; }
      else { p = T.back.at(((el - travel - T.pause) / travel) * T.back.length); v.spd = T.back.length / travel; }
      v.x = p.x; v.z = p.z; v.yaw = lerpAngle(v.yaw, p.yaw, Math.min(1, dt * 5));
    }
    // place meshes, wheels and crates
    for (const k in this.wheels) this.wheels[k].count = 0;
    this.crates.count = 0;
    const all = [...this.list, ...this.drive.values(), ...this.trips.values()];
    for (const v of all) {
      this._place(v);
      v.spin += (v.spd || 0) * dt / (v.spec.wheels[0][1]);
      const W = this.wheels[v.spec.wheel];
      v.wheels = v.wheels || 0;
      for (let i = 0; i < 4; i++) {
        const [wx, wy, wz] = v.spec.wheels[i];
        _e.set(v.spin, i < 2 ? (v.steer || 0) : 0, 0); _q.setFromEuler(_e);
        _p.set(wx, wy, wz);
        _w.compose(_p, _q, _s).premultiply(v.mesh.matrixWorld.compose(v.mesh.position, v.mesh.quaternion, _s));
        if (W.count < 64) W.setMatrixAt(W.count++, _w);
      }
      if (v.spec.crates && v.cargo) {
        v.cargo.forEach((item, i) => {
          if (i >= 6 || this.crates.count >= 24) return;
          const [cx, cy, cz] = v.spec.crates[i];
          _q.identity(); _p.set(cx, cy, cz);
          _w.compose(_p, _q, _s).premultiply(v.mesh.matrixWorld);
          this.crates.setMatrixAt(this.crates.count, _w);
          this.crates.setColorAt(this.crates.count++, _c.set(STOCK_INFO[item]?.color || '#d9b98a'));
        });
      }
    }
    for (const k in this.wheels) this.wheels[k].instanceMatrix.needsUpdate = true;
    this.crates.instanceMatrix.needsUpdate = true;
    if (this.crates.instanceColor) this.crates.instanceColor.needsUpdate = true;
  }

  // Drivers of computer-driven cars, for the crowd renderer.
  npcDrivers(out) {
    for (const d of this.drive.values()) out.push({ ...this.seatPose(d), look: d.look, anim: 'drive' });
    for (const v of this.trips.values()) {
      const job = v.trip.kind === 'car' ? 'delivery' : 'supplier';
      out.push({ ...this.seatPose(v), look: NPC_LOOK, anim: 'drive', shirt: JOBS[job].color, hat: JOBS[job].hat, hatColor: JOBS[job].hatColor });
    }
    return out;
  }
}
const NPC_LOOK = { skin: 0xeec39a, hair: 0x4a2c17, pants: 0x2f3b58, shirt: 0xffffff, style: 0 };
