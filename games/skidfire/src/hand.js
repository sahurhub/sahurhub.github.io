// SKIDFIRE - a hand with joints. The model is one open hand; this file bends it. Fingers point along -Z, the palm faces down (-Y), the thumb is at -X.
import * as THREE from 'three';
import { BONES, THICK } from './handbones.js';

const NAMES = ['thumb', 'index', 'middle', 'ring', 'little'], RAD = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion(), V = new THREE.Vector3();
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// How a hand is held, in degrees: thumb [across the palm, towards the first finger, middle joint, end joint], then for the four fingers
// [knuckle, middle joint] (the end joint follows), then how far the fingers are spread (1 = as in the model, 0 = side by side).
export const FINGERS = 13;

const CHAIN = NAMES.map((n) => {
  const p = BONES[n].map((a) => new THREE.Vector3(...a)), d = [0, 1, 2].map((i) => p[i + 1].clone().sub(p[i])), l = d.map((v) => v.length()); d.forEach((v) => v.normalize());
  const bend = n === 'thumb' ? [0, 1, 2].map((i) => new THREE.Vector3().crossVectors(d[i], new THREE.Vector3(0.86, -0.20, -0.30)).normalize()) : [0, 1, 2].map((i) => new THREE.Vector3().crossVectors(d[i], Y).normalize().negate());
  return { n, p, d, l, bend, r: THICK[n], splay: n === 'thumb' ? 0 : Math.atan2(d[0].x, -d[0].z) };
});

// the turn of every joint for a list of FINGERS numbers (radians)
function turn(c, i, f, out) {
  if (c.n === 'thumb') {
    if (i === 0) return out.setFromAxisAngle(Z, f[0]).multiply(Q.setFromAxisAngle(Y, -f[1]));
    return out.setFromAxisAngle(c.bend[i], f[1 + i]);
  }
  const k = 4 + (NAMES.indexOf(c.n) - 1) * 2;
  if (i === 0) return out.setFromAxisAngle(Y, c.splay * (1 - f[12])).multiply(Q.setFromAxisAngle(c.bend[0], f[k]));
  return out.setFromAxisAngle(c.bend[i], i === 1 ? f[k + 1] : f[k + 1] * 0.62);
}

// Where a point of a finger is (which = 0 thumb, 1 first finger; at = 0 to 3 along it) and which way the finger points there. In the space of the hand.
const A = new THREE.Quaternion(), B = new THREE.Quaternion();
export function along(which, at, f, pos, dir) {
  const c = CHAIN[which]; pos.copy(c.p[0]); A.identity();
  for (let i = 0; i < 3; i++) {
    A.multiply(turn(c, i, f, B)); V.copy(c.d[i]).applyQuaternion(A);
    const k = Math.min(1, at - i); pos.addScaledVector(V, c.l[i] * k);
    if (at - i <= 1) { dir.copy(V); return; }
  }
}

// Which joint moves which part of the glove: worked out once from how far each point is from the bones.
function weights(geo) {
  const P = geo.attributes.position, n = P.count, idx = new Uint8Array(n * 4), w = new Float32Array(n * 4), v = new THREE.Vector3(), q = new THREE.Vector3(), seg = new THREE.Line3();
  const palm = CHAIN.slice(1).map((c) => [new THREE.Vector3(c.p[0].x * 0.45, 0, -0.012), c.p[0]]);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i);
    const all = new Float32Array(16);
    let best = 1e9; const d = CHAIN.map((c) => { let m = 1e9; for (let k = 0; k < 3; k++) { seg.set(c.p[k], c.p[k + 1]); seg.closestPointToPoint(v, true, q); m = Math.min(m, q.distanceTo(v) - c.r); } best = Math.min(best, m); return m; });
    let dp = 1e9; for (const [a, b] of palm) { seg.set(a, b); seg.closestPointToPoint(v, true, q); dp = Math.min(dp, q.distanceTo(v) - 0.0125); } best = Math.min(best, dp);
    const share = (x, s) => Math.exp(-((x - best) ** 2) / (2 * s * s));
    all[0] += share(dp, 0.004);
    CHAIN.forEach((c, k) => {
      const s = q.copy(v).sub(c.p[0]).dot(c.d[0]), thumb = k === 0, g = share(d[k], s > 0.02 && !thumb ? 0.0018 : 0.0042); if (g < 1e-4) return;
      // how far along the finger, counted through its joints (they are straight in the model, so one direction is enough)
      const e = q.copy(v).sub(c.p[1]).dot(c.d[1]), t = q.copy(v).sub(c.p[2]).dot(c.d[2]);
      const a = thumb ? step(-0.012, 0.026, s) : step(-0.013, 0.010, s), b = step(-0.0085, 0.0085, e), z = step(-0.0075, 0.0075, t), o = 1 + k * 3;
      all[0] += g * (1 - a); all[o] += g * a * (1 - b); all[o + 1] += g * a * b * (1 - z); all[o + 2] += g * a * b * z;
    });
    const top = [...all.keys()].sort((x, y) => all[y] - all[x]).slice(0, 4), sum = top.reduce((x, y) => x + all[y], 0);
    top.forEach((b, k) => { idx[i * 4 + k] = b; w[i * 4 + k] = all[b] / sum; });
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
}

export class Hand {
  constructor(geo, trim, cloth, firm, left = false) {
    if (!geo.attributes.skinIndex) weights(geo);
    this.group = new THREE.Group(); if (left) this.group.scale.x = -1;
    const root = new THREE.Bone(), bones = [root]; this.joints = [];
    for (const c of CHAIN) { let up = root, from = new THREE.Vector3(); for (let i = 0; i < 3; i++) { const b = new THREE.Bone(); b.position.copy(c.p[i]).sub(from); from = c.p[i]; up.add(b); up = b; bones.push(b); this.joints.push([b, c, i]); } }
    const m = this.mesh = new THREE.SkinnedMesh(geo, cloth); m.frustumCulled = false; m.add(root);
    m.updateMatrixWorld(true); m.bind(new THREE.Skeleton(bones));
    const t = new THREE.Mesh(trim, firm); t.frustumCulled = false; this.group.add(m, t);
  }
  bend(f) { for (const [b, c, i] of this.joints) turn(c, i, f, b.quaternion); }
}

export const rad = (list) => list.map((v, i) => (i === 12 ? v : v * RAD));
export { X as AXIS };
