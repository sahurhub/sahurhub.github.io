// SKIDFIRE - other people. The crew member from figure.glb, bent in code into running, walking, crouching, sliding, jumping,
// aiming up and down, the knife and falling over. Nothing is stored as an animation: every picture works out where the feet go
// and how the arms must bend to reach the weapon.
// The parts that bend (the soft body) follow their nearest one or two joints; the firm parts follow one joint each. The hands
// belong to the weapon (they are made in its space, so they always grip it) and the arms are bent to reach them.
import * as THREE from 'three';
import { JOINTS } from './figurebones.js';

const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];
const UP = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15];
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const J = Object.fromEntries(Object.entries(JOINTS).map(([k, v]) => [k, new THREE.Vector3(...v)]));
// the soft body: which line each joint pulls on, and how thick the body is there
const SEGS = [['pelvis', 'pelvis', 'spine', 0.13], ['spine', 'spine', 'chest', 0.135], ['chest', 'chest', 'neck', 0.14], ['neck', 'neck', 'head', 0.06], ['head', 'head', 'top', 0.1],
  ['armR', 'armR', 'foreR', 0.075], ['foreR', 'foreR', 'handR', 0.056], ['armL', 'armL', 'foreL', 0.075], ['foreL', 'foreL', 'handL', 0.056],
  ['thighR', 'thighR', 'shinR', 0.1], ['shinR', 'shinR', 'footR', 0.075], ['footR', 'footR', 'toeR', 0.05], ['thighL', 'thighL', 'shinL', 0.1], ['shinL', 'shinL', 'footL', 0.075], ['footL', 'footL', 'toeL', 0.05]];

// in the space of the rifle (see build_models.py): the wrists, the back of the stock, the end of the barrel
const WRIST_R = new THREE.Vector3(0.03, -0.042, 0.085), WRIST_L = new THREE.Vector3(-0.03, 0.002, -0.257);
const BUTT = new THREE.Vector3(0, 0.03, 0.25), MUZZLE = new THREE.Vector3(0, 0.076, -0.70), MAG = new THREE.Vector3(-0.02, -0.15, -0.06);
const POCKET = new THREE.Vector3(0.122, 1.415, -0.075);           // where the stock rests on the right shoulder, standing
const AHEAD = new THREE.Vector3(0.06, 1.46, -0.47);               // where a pistol is held out in both hands, standing
// How each gun is held, in its own space: back of the stock, left wrist, end of the barrel, where the magazine is (the left hand goes there to reload)
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const HOLD = {
  rifle: { butt: BUTT, wl: WRIST_L, muzzle: MUZZLE, mag: MAG },
  halberd: { butt: v3(0, 0.03, 0.316), wl: v3(-0.03, 0.002, -0.282), muzzle: v3(0, 0.074, -0.805), mag: v3(-0.02, -0.15, -0.11) },
  wasp: { butt: v3(0, 0.05, 0.244), wl: v3(-0.03, -0.002, -0.167), muzzle: v3(0, 0.072, -0.413), mag: v3(-0.02, -0.17, -0.10) },
  breaker: { butt: v3(0, 0.02, 0.335), wl: v3(-0.03, -0.016, -0.282), muzzle: v3(0, 0.09, -0.70), mag: v3(-0.02, -0.02, -0.08) },
  longreach: { butt: v3(0, 0.02, 0.357), wl: v3(-0.03, -0.022, -0.282), muzzle: v3(0, 0.076, -1.0), mag: v3(-0.02, -0.08, -0.11) },
  pip: { pistol: true, wl: v3(-0.09, -0.112, 0.15), muzzle: v3(0, 0.068, -0.17), mag: v3(-0.03, -0.2, 0.06) },
  mallet: { pistol: true, wl: v3(-0.09, -0.112, 0.15), muzzle: v3(0, 0.08, -0.24), mag: v3(-0.05, -0.12, 0.08) },
};
export const GUN_IDS = Object.keys(HOLD);
const FIST = new THREE.Vector3(0.006, -0.034, 0.008);             // the middle of the right fist, where a knife handle goes
const LEN_ARM = J.foreR.distanceTo(J.armR), LEN_FORE = J.handR.distanceTo(J.foreR), LEN_THIGH = J.shinR.distanceTo(J.thighR), LEN_SHIN = J.footR.distanceTo(J.shinR);
const STAND = 1.83, CROUCH = 1.3, NEAR = 15;

const V = Array.from({ length: 12 }, () => new THREE.Vector3()), Q = Array.from({ length: 6 }, () => new THREE.Quaternion()), E = new THREE.Euler(0, 0, 0, 'YXZ'), M4 = new THREE.Matrix4();
const WR = new THREE.Vector3(), WL = new THREE.Vector3();
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const mix = (a, b, t) => a + (b - a) * t;
const toward = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const qe = (q, x, y, z = 0) => q.setFromEuler(E.set(x, y, z, 'YXZ'));

// ---------------------------------------------------------------- building the geometry once
function attr(g, name) { return g.attributes[name]; }
// put several glTF meshes into one geometry. Each part: { g, bone (number), or weigh: true for the soft body, m: matrix or null }
function merge(parts, skin) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += attr(p.g, 'position').count; ni += p.g.index ? p.g.index.count : attr(p.g, 'position').count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), paint = new Float32Array(nv), idx = new Uint32Array(ni);
  const si = skin ? new Uint16Array(nv * 4) : null, sw = skin ? new Float32Array(nv * 4) : null;
  let o = 0, k = 0;
  const nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const p of parts) {
    const P = attr(p.g, 'position'), N = attr(p.g, 'normal'), C = attr(p.g, 'color'), n = P.count;
    if (p.m) nm.getNormalMatrix(p.m);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i); if (p.m) v.applyMatrix4(p.m); pos.set([v.x, v.y, v.z], (o + i) * 3);
      if (N) { v.fromBufferAttribute(N, i); if (p.m) v.applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (o + i) * 3); }
      if (C) { col.set([C.getX(i), C.getY(i), C.getZ(i)], (o + i) * 3); paint[o + i] = C.itemSize > 3 && C.getW(i) < 0.5 ? 1 : 0; } else col.fill(1, (o + i) * 3, (o + i) * 3 + 3);
      if (skin) {
        if (p.weigh) { const w = weigh(pos[(o + i) * 3], pos[(o + i) * 3 + 1], pos[(o + i) * 3 + 2]); si[(o + i) * 4] = w[0]; si[(o + i) * 4 + 1] = w[1]; sw[(o + i) * 4] = w[2]; sw[(o + i) * 4 + 1] = w[3]; }
        else { si[(o + i) * 4] = p.bone; sw[(o + i) * 4] = 1; }
      }
    }
    if (p.g.index) for (let i = 0; i < p.g.index.count; i++) idx[k++] = p.g.index.getX(i) + o; else for (let i = 0; i < n; i++) idx[k++] = i + o;
    o += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
  if (skin) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// which one or two joints a point of the soft body follows
const W4 = [0, 0, 1, 0];
function weigh(x, y, z) {
  let a = -1, da = Infinity, b = -1, db = Infinity;
  for (const [bone, from, to, r] of SEGS) {
    const A = J[from], Bv = J[to], ux = Bv.x - A.x, uy = Bv.y - A.y, uz = Bv.z - A.z, l2 = ux * ux + uy * uy + uz * uz;
    const t = clamp(((x - A.x) * ux + (y - A.y) * uy + (z - A.z) * uz) / l2, 0, 1), d = Math.hypot(x - A.x - ux * t, y - A.y - uy * t, z - A.z - uz * t) - r, i = B[bone];
    if (d < da) { b = a; db = da; a = i; da = d; } else if (d < db) { b = i; db = d; }
  }
  // two joints only share a point when one hangs on the other (shoulder and chest, hip and thigh, knee): never the two legs
  if (b < 0 || !(UP[a] === b || UP[b] === a)) { W4[0] = a; W4[1] = 0; W4[2] = 1; W4[3] = 0; return W4; }
  const t = clamp((db - da) / 0.05, 0, 1), wa = 0.5 + 0.5 * t;
  W4[0] = a; W4[1] = b; W4[2] = wa; W4[3] = 1 - wa; return W4;
}

// the material: lit like the practice dummies; vertex colours with paint = 1 take the player's own colour
function makeMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.userData.paint = { value: new THREE.Color(1, 1, 1) };
  m.onBeforeCompile = function (sh) {
    sh.uniforms.paintCol = this.userData.paint;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float paint; varying float vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 paintCol; varying float vPaint;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), paintCol, vPaint);');
  };
  m.customProgramCacheKey = () => 'skidfire-figure';
  return m;
}

// ---------------------------------------------------------------- all the people
export class Figures {
  // parts: the meshes of figure.glb. flash: a texture for muzzle flashes. guns: the meshes of guns.glb.
  constructor(scene, parts, flash, guns = {}) {
    this.scene = scene; this.rigs = [];
    const firm = (lo) => Object.keys(parts).filter((k) => k.startsWith(lo + 'on_') && !k.includes('hand')).map((k) => ({ g: parts[k], bone: B[k.slice(lo.length + 3)] }));
    this.geo = {
      near: merge([{ g: parts.body, weigh: true }, ...firm('')], true),
      far: merge([{ g: parts.lo_body, weigh: true }, ...firm('lo_')], true),
    };
    // the knife sits in the right fist: its handle (z 0.068 in its own space) in the middle of the fist, the blade out along the
    // line of the rifle grip, so it points up out of the thumb side. The knife pose then turns the hand to point it forwards.
    const kq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0.96, -0.27).normalize());
    const km = new THREE.Matrix4().makeTranslation(FIST.x, FIST.y, FIST.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(kq)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.068));
    for (const [lo, n] of [['', 'near'], ['lo_', 'far']]) {
      this.geo['rifle_' + n] = merge([{ g: parts.far_rifle }, { g: parts[lo + 'on_handR'] }, { g: parts[lo + 'on_handL'] }], false);
      this.geo['knife_' + n] = merge([{ g: parts.far_knife, m: km }, { g: parts[lo + 'on_handR'] }], false);
      this.geo['left_' + n] = merge([{ g: parts[lo + 'on_handL'] }], false);
      // the other guns: the left hand sits further forward or back along each one (or round the right hand, on a pistol)
      for (const id of GUN_IDS) {
        if (id === 'rifle' || !guns['far_' + id]) continue;
        const H = HOLD[id], m = H.pistol ? null : new THREE.Matrix4().makeTranslation(H.wl.x - WRIST_L.x, H.wl.y - WRIST_L.y, H.wl.z - WRIST_L.z);
        this.geo[id + '_' + n] = merge([{ g: guns['far_' + id] }, { g: parts[lo + 'on_handR'] }, H.pistol ? { g: guns.on_handLP } : { g: parts[lo + 'on_handL'], m }], false);
      }
    }
    this.flashMat = new THREE.MeshBasicMaterial({ map: flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.flashGeo = new THREE.PlaneGeometry(0.34, 0.34);
    this.frustum = new THREE.Frustum(); this.sphere = new THREE.Sphere();
  }

  rig(i) {
    if (this.rigs[i]) return this.rigs[i];
    const r = new Rig(this, i); this.rigs[i] = r; return r;
  }

  // Draw once with every kind of pose and part, so that nothing is compiled during a match.
  warm(renderer, camera) {
    const r = this.rig(0), s = { x: 0, y: -50, z: 0, yaw: 0, pitch: 0, h: STAND, vx: 0, vz: 0, g: 1, slide: false, alive: true, weapon: 'rifle', colour: '#ffffff', light: 1 };
    this.draw([s], camera, 0, true); r.lod('near'); renderer.compile(this.scene, camera);
    s.weapon = 'knife'; this.draw([s], camera, 0, true); renderer.compile(this.scene, camera);
    this.draw([], camera, 0);
  }

  // list: what to draw for each person (see Rig.pose). Returns nothing; each rig keeps its muzzle position for tracers.
  draw(list, camera, dt, all = false) {
    this.frustum.setFromProjectionMatrix(M4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0;
    for (const s of list) {
      const r = this.rig(s.id ?? n); n++;
      r.used = true;
      this.sphere.center.set(s.x, s.y + 0.9, s.z); this.sphere.radius = 1.4;
      const d = camera.position.distanceTo(this.sphere.center);
      const seen = all || this.frustum.intersectsSphere(this.sphere);
      r.root.visible = seen;
      r.pose(s, dt, camera, d);
      if (seen) r.lod(d > NEAR ? 'far' : 'near');
    }
    for (const r of this.rigs) { if (r && !r.used) { r.root.visible = false; r.flash.visible = false; } if (r) r.used = false; }
  }
}

// ---------------------------------------------------------------- one person
class Rig {
  constructor(F, i) {
    this.F = F; this.i = i;
    this.root = new THREE.Group(); this.root.matrixAutoUpdate = true;
    this.bones = BONES.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
    this.bones.forEach((b, k) => { const p = UP[k]; if (p < 0) { b.position.copy(J.pelvis); this.root.add(b); } else { b.position.copy(J[BONES[k]]).sub(J[BONES[p]]); this.bones[p].add(b); } });
    this.mat = makeMaterial();
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(this.bones);
    this.near = new THREE.SkinnedMesh(F.geo.near, this.mat); this.far = new THREE.SkinnedMesh(F.geo.far, this.mat);
    for (const m of [this.near, this.far]) { m.frustumCulled = false; this.root.add(m); m.bind(skel); }
    this.gunMat = makeMaterial();
    this.gun = new THREE.Group(); this.knife = new THREE.Group(); this.left = new THREE.Group();
    const mk = (g, parent) => { const m = new THREE.Mesh(g, this.gunMat); m.frustumCulled = false; m.visible = false; parent.add(m); return m; };
    this.parts = { knife_near: mk(F.geo.knife_near, this.knife), knife_far: mk(F.geo.knife_far, this.knife), left_near: mk(F.geo.left_near, this.left), left_far: mk(F.geo.left_far, this.left) };
    this.guns = {};
    for (const id of GUN_IDS) if (F.geo[id + '_near']) this.guns[id] = { near: mk(F.geo[id + '_near'], this.gun), far: mk(F.geo[id + '_far'], this.gun) };
    this.held = '';
    this.root.add(this.gun, this.knife, this.left);
    this.flash = new THREE.Mesh(F.flashGeo, F.flashMat); this.flash.visible = false; this.flash.frustumCulled = false; F.scene.add(this.flash);
    F.scene.add(this.root);
    this.BQ = BONES.map(() => new THREE.Quaternion()); this.BP = BONES.map(() => new THREE.Vector3());
    this.a = { phase: Math.random(), crouch: 0, slide: 0, air: 0, hip: 0, run: 0, lean: 0, kick: 0, fall: 0, look: 0 };
    this.muzzle = new THREE.Vector3(); this.lodNow = '';
    this.colour = '';
  }

  lod(which) {
    if (this.lodNow === which) return; this.lodNow = which;
    const near = which === 'near';
    this.near.visible = near; this.far.visible = !near;
    const P = this.parts; P.knife_near.visible = P.left_near.visible = near; P.knife_far.visible = P.left_far.visible = !near;
    this.hold(this.held, true);
  }
  // show the gun in the hands (one of GUN_IDS), in the detail it is drawn in
  hold(id, again = false) {
    if (this.held === id && !again) return;
    const was = this.guns[this.held]; if (was) was.near.visible = was.far.visible = false;
    this.held = id; const g = this.guns[id]; if (g) { g.near.visible = this.lodNow === 'near'; g.far.visible = this.lodNow !== 'near'; }
  }

  // s: { x, y, z (feet), yaw, pitch, h, vx, vz, g, slide, alive, died, fall: [x, z], weapon, swing, since, reload 0-1, shot (seconds since), hurt, colour, light }
  pose(s, dt, camera, dist) {
    const a = this.a, root = this.root;
    if (s.colour !== this.colour) { this.colour = s.colour; this.mat.userData.paint.value.set(s.colour); }
    const lit = 0.42 + 0.72 * (s.light ?? 1); this.mat.color.setScalar(lit); this.gunMat.color.setScalar(lit);
    // ---- how the body is moving, as seen from where it looks
    const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw), lx = s.vx * cy - s.vz * sy, lz = s.vx * sy + s.vz * cy, v = Math.hypot(lx, lz);
    const dead = !s.alive, slide = s.slide && !dead;
    a.crouch = toward(a.crouch, slide || dead ? 0 : clamp((STAND - s.h) / (STAND - CROUCH), 0, 1), 14, dt);
    a.slide = toward(a.slide, slide ? 1 : 0, slide ? 16 : 9, dt);
    a.air = toward(a.air, s.g || dead ? 0 : 1, 10, dt);
    a.run = toward(a.run, s.g && !slide && !dead ? clamp(v / 2.2, 0, 1) : 0, 10, dt);
    if (!root.visible && !dead) { root.position.set(s.x, s.y, s.z); this.flash.visible = false; return; }        // off screen: only keep the numbers going
    const move = Math.atan2(lx, -lz), back = Math.abs(move) > 1.95;                                              // 0 = forwards, + = to the right
    let hipWant = 0;
    if (slide) hipWant = -clamp(move, -1.45, 1.45) * 0.9;
    else if (v > 0.6 && s.g) hipWant = -clamp(back ? wrap(move - Math.PI) : move, -1.15, 1.15) * 0.6;
    a.hip = toward(a.hip, hipWant, 9, dt);
    // stride: one whole cycle (two steps) every 2.3 m running, less walking
    const stride = mix(1.3, 2.3, clamp((v - 2) / 4, 0, 1));
    if (s.g && !slide) a.phase = (a.phase + v * dt / stride) % 1;
    const knife = s.weapon === 'knife', pitch = dead ? 0 : clamp(s.pitch, -1.3, 1.3);
    a.kick = Math.max(0, 1 - (s.shot ?? 9) / 0.07);
    // a knife swing turns the right shoulder into it
    const kt = s.since ?? 9, into = knife ? (s.swing === 2 ? ease(kt / 0.12) * (1 - ease((kt - 0.3) / 0.4)) : s.swing === 1 ? ease(kt / 0.1) * (1 - ease((kt - 0.22) / 0.2)) * 0.6 : 0) : 0;
    const blade = knife ? -0.18 + 0.55 * into : -0.52;

    // ---- the trunk: how high the hips are, how far it leans
    const c = a.crouch * (1 - a.slide), sl = a.slide, w = a.run;
    const bob = w * 0.032 * (0.5 - 0.5 * Math.cos(a.phase * Math.PI * 4));
    const hipY = mix(mix(0.98 - 0.035 * w - bob, 0.53, c), 0.27, sl) + a.air * 0.04;
    const lean = -0.11 * w - 0.36 * c + 0.52 * sl - 0.08 * a.air;
    const BQ = this.BQ, BP = this.BP;
    BP[0].set(0, hipY, sl * 0.10 + c * 0.05);
    qe(BQ[0], lean * 0.35, a.hip, 0);
    qe(BQ[1], lean * 0.7, (a.hip + blade) * 0.5, 0);
    const flinch = (s.hurt > 0 ? s.hurt / 0.5 : 0) ** 2 * 0.2;
    qe(BQ[2], lean + pitch * 0.42 + flinch + a.kick * 0.04 - 0.16 * into, blade, 0);
    qe(BQ[3], lean * 0.4 + pitch * 0.7, blade * 0.45, 0);
    qe(BQ[4], pitch * 0.92, 0, knife ? 0 : 0.12);
    for (const k of [1, 2, 3, 4]) BP[k].copy(J[BONES[k]]).sub(J[BONES[UP[k]]]).applyQuaternion(BQ[UP[k]]).add(BP[UP[k]]);
    const chain = (k) => BP[k].copy(J[BONES[k]]).sub(J[BONES[UP[k]]]).applyQuaternion(BQ[UP[k]]).add(BP[UP[k]]);
    chain(B.armR); chain(B.armL); chain(B.thighR); chain(B.thighL);

    // ---- the weapon and the arms
    const gq = qe(Q[1], pitch, 0, 0);
    this.gun.visible = !knife && !dead; this.knife.visible = this.left.visible = knife && !dead;
    let wr, wl, poleR = V[8].set(0.9, -0.7, 0.35), poleL = V[9].set(-0.35, -1, -0.1);
    if (!knife) {
      // a long gun: the stock on the shoulder, the barrel along the line of sight. A pistol: held out in front in both hands.
      const H = HOLD[s.weapon] || HOLD.rifle; this.hold(HOLD[s.weapon] ? s.weapon : 'rifle');
      let origin;
      if (H.pistol) {
        origin = V[1].copy(AHEAD).sub(J.chest).applyQuaternion(BQ[2]).add(BP[2]);
        origin.add(V[2].set(0, 0.02 * a.kick, 0.03 * a.kick).applyQuaternion(gq));
        poleR.set(0.7, -0.9, 0.1); poleL.set(-0.7, -0.9, 0.1);
      } else {
        const pocket = V[0].copy(POCKET).sub(J.chest).applyQuaternion(BQ[2]).add(BP[2]);
        origin = V[1].copy(H.butt).multiplyScalar(-1).applyQuaternion(gq).add(pocket);
        origin.add(V[2].set(0, 0, 0.045 * a.kick).applyQuaternion(gq));
      }
      this.gun.position.copy(origin); this.gun.quaternion.copy(gq);
      if (H.pistol && a.kick > 0) this.gun.quaternion.multiply(qe(Q[2], a.kick * 0.25, 0, 0));
      wr = V[3].copy(WRIST_R).applyQuaternion(gq).add(origin);
      const r = s.reload || 0, toMag = r > 0 ? ease((r - 0.08) / 0.15) * (1 - ease((r - 0.68) / 0.2)) : 0;
      wl = V[4].copy(H.wl).lerp(H.mag, toMag).applyQuaternion(gq).add(origin);
      this.muzzle.copy(H.muzzle).applyQuaternion(gq).add(origin);
    } else {
      // the knife: held low in front, a slash goes across, a stab goes straight out
      const t = s.since ?? 9, sw = s.swing || 0;
      const hold = V[5].set(0.17, 1.14 - 0.4 * c, -0.30);
      let hx = 0, hy = 0, hz = 0, tilt = -1.25, turn = 0.15;
      if (sw === 1 && t < 0.42) { const k = ease(t / 0.14) * (1 - ease((t - 0.2) / 0.22)), u = ease(t / 0.2); hx = mix(0.12, -0.3, u) * k; hy = mix(0.26, -0.08, u) * k; hz = -0.16 * k; turn += mix(0.6, -0.9, u) * k; }
      if (sw === 2 && t < 0.8) { const k = ease(t / 0.12) * (1 - ease((t - 0.3) / 0.4)); hx = -0.05 * k; hy = 0.12 * k; hz = -0.32 * k; tilt -= 0.2 * k; }
      qe(this.knife.quaternion, tilt + pitch * 0.5, turn, 0);
      wr = V[3].copy(hold).add(V[6].set(hx, hy, hz)).applyAxisAngle(V[7].set(1, 0, 0), pitch * 0.35);
      qe(this.left.quaternion, -0.9, -0.5, 0.4);
      wl = V[4].set(-0.12, 1.24 - 0.4 * c, -0.25);
      poleR.set(0.8, -0.8, 0.2);
    }
    if (dead) { wr = V[3].set(0.28, hipY - 0.05, -0.08); wl = V[4].set(-0.28, hipY - 0.05, -0.08); }
    WR.copy(wr); WL.copy(wl);
    this.reach(B.armR, B.foreR, B.handR, WR, poleR, LEN_ARM, LEN_FORE, BQ[2]);
    this.reach(B.armL, B.foreL, B.handL, WL, poleL, LEN_ARM, LEN_FORE, BQ[2]);
    if (knife && !dead) {
      // the hands go where the arms really got to, so a long stab never pulls the hand off the arm
      this.knife.position.copy(WRIST_R).applyQuaternion(this.knife.quaternion).multiplyScalar(-1).add(BP[B.handR]);
      this.left.position.copy(WRIST_L).applyQuaternion(this.left.quaternion).multiplyScalar(-1).add(BP[B.handL]);
      this.muzzle.copy(BP[B.handR]);
    }

    // ---- the legs: feet planted and swinging along the way it moves
    const mx = v > 0.05 ? lx / v : 0, mz = v > 0.05 ? lz / v : 0, hr = V[10].set(Math.cos(a.hip), 0, -Math.sin(a.hip)), hf = V[11].set(-Math.sin(a.hip), 0, -Math.cos(a.hip));
    for (const [th, sh, ft, side, off] of [[B.thighR, B.shinR, B.footR, 1, 0], [B.thighL, B.shinL, B.footL, -1, 0.5]]) {
      const T = V[5];
      if (sl > 0.01) {
        // sliding: the left leg out in front, the right one folded under
        const lead = side < 0, fx = lead ? -0.06 : 0.2, fz = lead ? -0.78 : 0.02, fy = lead ? 0.1 : 0.06;
        const sx = fx * Math.cos(a.hip) + fz * -Math.sin(a.hip), sz = -fx * Math.sin(a.hip) + fz * Math.cos(a.hip);
        T.set(side * 0.11 + mix(0, sx - side * 0.11, sl), mix(0.092, fy, sl), mix(0.018, sz, sl));
      } else {
        const u = (a.phase + off) % 1, st = 0.52;
        let o, lift;
        if (u < st) { o = 0.5 - u / st; lift = 0; } else { const k = (u - st) / (1 - st); o = -0.5 + ease(k); lift = Math.sin(k * Math.PI); }
        const S = Math.min(1.05, v * 0.17) * w;
        T.copy(hr).multiplyScalar(side * mix(0.105, 0.13, c)).add(V[6].set(mx * o * S, 0.092 + lift * (0.1 + 0.16 * w) * w, mz * o * S));
        T.x += BP[0].x * 0.5; T.z += BP[0].z * 0.6;
        // in the air: knees up
        T.y += a.air * (0.32 + side * 0.05); T.addScaledVector(hf, a.air * 0.08);
      }
      const pole = V[7].copy(hf).addScaledVector(hr, side * 0.15);
      if (sl > 0.5 && side > 0) pole.set(hr.x * 0.6, -1, hr.z * 0.6);
      this.reach(th, sh, ft, T, pole, LEN_THIGH, LEN_SHIN, BQ[0]);
      qe(BQ[ft], 0, a.hip, 0);
    }

    // ---- falling over: the whole figure tips over its feet, away from the shot, and then sinks into the floor
    root.position.set(s.x, s.y, s.z);
    if (dead) {
      const t = s.died || 0, f = clamp(t / 0.62, 0, 1), k = f * f;
      a.fall = k;
      const fx = s.fall ? s.fall[0] : 0, fz = s.fall ? s.fall[1] : 1, L = Math.hypot(fx, fz) || 1;
      const bx = (fx * cy - fz * sy) / L, bz = (fx * sy + fz * cy) / L;                 // in the figure's own space
      Q[4].setFromAxisAngle(V[0].set(-bz, 0, bx).normalize(), -1.42 * k);
      root.quaternion.setFromAxisAngle(V[1].set(0, 1, 0), s.yaw).multiply(Q[4]);
      root.position.y -= 0.12 * k + Math.max(0, t - 1.4) * 0.6;
    } else root.quaternion.setFromAxisAngle(V[1].set(0, 1, 0), s.yaw);

    // ---- into the bones: each one is turned relative to the one it hangs on
    const bones = this.bones;
    bones[0].position.copy(BP[0]); bones[0].quaternion.copy(BQ[0]);
    for (let k = 1; k < bones.length; k++) bones[k].quaternion.copy(Q[5].copy(BQ[UP[k]]).invert().multiply(BQ[k]));

    // ---- muzzle flash, seen from the camera
    root.updateMatrixWorld(true);
    this.muzzle.applyMatrix4(root.matrixWorld);
    const fl = !knife && !dead && (s.shot ?? 9) < 0.05 && root.visible;
    this.flash.visible = fl;
    if (fl) { this.flash.position.copy(this.muzzle); this.flash.quaternion.copy(camera.quaternion); this.flash.rotateZ(Math.random() * 6.28); this.flash.scale.setScalar(0.8 + Math.random() * 0.5); }
    void dist;
  }

  // two joints reaching for a point: upper bone a, lower bone b, the wrist or ankle c. pole: which way the elbow or knee points.
  reach(a, b, c, T, pole, la, lb, R) {
    const BP = this.BP, BQ = this.BQ, S = BP[a];
    const d = V[0].copy(T).sub(S); let l = d.length();
    const most = (la + lb) * 0.999, least = Math.abs(la - lb) + 0.01; if (l > most) { d.multiplyScalar(most / l); l = most; } else if (l < least) { d.multiplyScalar(least / (l || 1)); l = least; }
    d.divideScalar(l);
    const along = (la * la - lb * lb + l * l) / (2 * l), up = Math.sqrt(Math.max(0, la * la - along * along));
    const p = V[1].copy(pole).addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-8) p.set(0, -1, 0); p.normalize();
    const elbow = V[2].copy(S).addScaledVector(d, along).addScaledVector(p, up), end = V[3].copy(S).addScaledVector(d, l);
    // turn each bone from its resting direction to the new one, inside the frame R of the body part it hangs on (so it does not twist)
    const Ri = Q[5].copy(R).invert();
    const rest1 = V[4].copy(J[BONES[b]]).sub(J[BONES[a]]).normalize(), now1 = V[6].copy(elbow).sub(S).normalize().applyQuaternion(Ri);
    BQ[a].copy(R).multiply(Q[0].setFromUnitVectors(rest1, now1));
    const rest2 = V[4].copy(J[BONES[c]]).sub(J[BONES[b]]).normalize(), now2 = V[6].copy(end).sub(elbow).normalize().applyQuaternion(Ri);
    BQ[b].copy(R).multiply(Q[0].setFromUnitVectors(rest2, now2));
    BQ[c].copy(BQ[b]);
    BP[b].copy(elbow); BP[c].copy(end);
  }
}
