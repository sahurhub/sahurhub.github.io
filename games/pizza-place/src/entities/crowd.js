// Crowd: draws EVERY blocky character (players, customers, NPC helpers) with a handful of
// InstancedMeshes - one per body part - so 60 characters cost about 10 draw calls in total.
// Each frame: crowd.begin(), crowd.add(pose) for each visible character, crowd.end().
import * as THREE from 'three';
import { GeoBuilder } from '../render/geo.js';
import { Assets } from '../render/assets.js';

const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _bq = new THREE.Quaternion(), _bp = new THREE.Vector3();
const _col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

// A simple, original cartoon face: two dark eyes and a smile on a white square (tinted by skin colour).
function faceTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#20160f';
  g.beginPath(); g.ellipse(22, 26, 4, 6, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(42, 26, 4, 6, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.fillRect(23, 22, 2, 3); g.fillRect(43, 22, 2, 3);
  g.strokeStyle = '#20160f'; g.lineWidth = 3.5; g.lineCap = 'round';
  g.beginPath(); g.arc(32, 36, 11, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
  g.fillStyle = 'rgba(230,110,110,0.35)';
  g.beginPath(); g.arc(15, 38, 4, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(49, 38, 4, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  return t;
}

function headGeometry() {
  const g = new THREE.BoxGeometry(0.46, 0.46, 0.46);
  const uv = g.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 vertices each). Only +z (the front) shows the face.
  for (let f = 0; f < 6; f++) {
    if (f === 4) continue;
    for (let i = 0; i < 4; i++) uv.setXY(f * 4 + i, 0.03, 0.03);
  }
  return g;
}

function hatGeometries() {
  const cap = new GeoBuilder();
  cap.box(0, 0.2, 0, 0.5, 0.14, 0.5, 0xffffff); cap.box(0, 0.2, 0.3, 0.44, 0.04, 0.22, 0xffffff);
  const chef = new GeoBuilder();
  chef.box(0, 0.2, 0, 0.5, 0.1, 0.5, 0xffffff); chef.box(0, 0.3, 0, 0.56, 0.3, 0.56, 0xffffff);
  const hard = new GeoBuilder();
  hard.box(0, 0.2, 0, 0.52, 0.18, 0.52, 0xffffff); hard.box(0, 0.38, 0, 0.36, 0.06, 0.4, 0xffffff); hard.box(0, 0.2, 0.06, 0.62, 0.04, 0.62, 0xffffff);
  const band = new GeoBuilder();
  band.box(0, 0.1, 0, 0.5, 0.08, 0.5, 0xffffff);
  return { cap: cap.toGeometry(), chef: chef.toGeometry(), hard: hard.toGeometry(), band: band.toGeometry() };
}

function hairGeometries() {
  const short = new GeoBuilder();
  short.box(0, 0.2, -0.02, 0.5, 0.1, 0.52, 0xffffff); short.box(0, 0.0, -0.23, 0.5, 0.22, 0.08, 0xffffff);
  short.box(-0.235, 0.08, -0.05, 0.05, 0.14, 0.38, 0xffffff); short.box(0.235, 0.08, -0.05, 0.05, 0.14, 0.38, 0xffffff);
  const long = new GeoBuilder();
  long.box(0, 0.2, -0.02, 0.52, 0.12, 0.54, 0xffffff); long.box(0, -0.32, -0.24, 0.52, 0.56, 0.1, 0xffffff);
  long.box(-0.25, -0.16, -0.06, 0.06, 0.44, 0.4, 0xffffff); long.box(0.25, -0.16, -0.06, 0.06, 0.44, 0.4, 0xffffff);
  return [short.toGeometry(), long.toGeometry()];
}

export class Crowd {
  constructor(scene, max = 100) {
    this.max = max;
    const plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const vc = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    const face = new THREE.MeshLambertMaterial({ color: 0xffffff, map: faceTexture() });
    const mk = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false; m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, _col.set(0xffffff));
      scene.add(m);
      return m;
    };
    // Blender models when loaded (chamfered, with shoes and sleeves), plain boxes as a fallback.
    const part = (name, fallback, n) => {
      const g = Assets.geo(name) || (fallback && fallback());
      if (!g) return null;
      const mat = name === 'char_head' || !Assets.geo(name) && fallback === headGeometry
        ? (g.attributes.color ? faceVC : face) : (g.attributes.color ? vc : plain);
      return mk(g, mat, n);
    };
    const faceVC = new THREE.MeshLambertMaterial({ color: 0xffffff, map: face.map, vertexColors: true });
    const hairFb = hairGeometries(), hatFb = hatGeometries();
    this.torso = part('char_torso', () => new THREE.BoxGeometry(0.7, 0.72, 0.36), max);
    this.head = part('char_head', headGeometry, max);
    this.arms = part('char_arm', () => new THREE.BoxGeometry(0.3, 0.72, 0.32), max * 2);
    this.sleeves = part('char_sleeve', null, max * 2);
    this.legs = part('char_leg', () => new THREE.BoxGeometry(0.34, 0.78, 0.34), max * 2);
    this.hair = [part('hair_short', () => hairFb[0], max), part('hair_long', () => hairFb[1], max)];
    this.hats = { cap: part('hat_cap', () => hatFb.cap, max), chef: part('hat_chef', () => hatFb.chef, max),
                  hard: part('hat_hard', () => hatFb.hard, max), band: part('hat_band', () => hatFb.band, max) };
    this.boxes = part('pizza_box', () => { const b = new GeoBuilder(); b.box(0, 0, 0, 0.56, 0.1, 0.56, 0xe3c493); return b.toGeometry(); }, max * 4);
    this.all = [this.torso, this.head, this.arms, this.sleeves, this.legs, ...this.hair, ...Object.values(this.hats), this.boxes].filter(Boolean);
    this.counts = new Map();
  }

  setShadows(on) { for (const m of this.all) m.castShadow = on; }

  begin() { for (const m of this.all) this.counts.set(m, 0); this.n = 0; }

  _put(mesh, ox, oy, oz, rx, rz, cy, color) {
    if (!mesh) return;
    const i = this.counts.get(mesh);
    if (i >= mesh.instanceMatrix.count) return;
    _e.set(rx, 0, rz); _q.setFromEuler(_e);
    _v.set(0, cy, 0).applyQuaternion(_q); _v.x += ox; _v.y += oy; _v.z += oz;
    _m.compose(_v, _q, _s).premultiply(_b);
    mesh.setMatrixAt(i, _m);
    mesh.setColorAt(i, _col.setHex(color));
    this.counts.set(mesh, i + 1);
  }

  // pose: { x, y, z, yaw, phase, amt (0..1 walking), anim, look, shirt, hat, hatColor, carry, t }
  add(p) {
    if (this.n >= this.max) return;
    this.n++;
    _bq.setFromAxisAngle(UP, p.yaw);
    _bp.set(p.x, p.y, p.z);
    _b.compose(_bp, _bq, _s);
    const L = p.look, t = p.t || 0, a = p.anim || 'idle';
    const sw = Math.sin(p.phase || 0) * (p.amt || 0);
    let legL = sw * 0.75, legR = -sw * 0.75, armL = -sw * 0.65, armR = sw * 0.65, sprL = 0.04, sprR = -0.04, bob = 0;
    if (a === 'idle') { armL = Math.sin(t * 1.6) * 0.04; armR = -armL; }
    if (a === 'sit' || a === 'drive') { legL = legR = -1.45; armL = armR = a === 'drive' ? -1.15 : -0.25; }
    if (a === 'jump') { legL = -0.35; legR = 0.25; armL = armR = -0.3; sprL = 0.5; sprR = -0.5; }
    if (a === 'work') { armL = -1.05 + Math.sin(t * 9) * 0.22; armR = -1.05 - Math.sin(t * 9) * 0.22; }
    if (a === 'carry' || p.carry > 0) { armL = armR = -1.4; sprL = sprR = 0; }
    if (a === 'wave') { armR = -2.9 + Math.sin(t * 10) * 0.25; }
    if (a === 'cheer') { armL = armR = -2.9; sprL = 0.3; sprR = -0.3; bob = Math.abs(Math.sin(t * 8)) * 0.1; }
    const shirt = p.shirt ?? L.shirt;
    this._put(this.legs, -0.175, 0.78 + bob, 0, legL, 0, -0.39, L.pants);
    this._put(this.legs, 0.175, 0.78 + bob, 0, legR, 0, -0.39, L.pants);
    this._put(this.torso, 0, 1.14 + bob, 0, 0, 0, 0, shirt);
    this._put(this.arms, -0.5, 1.44 + bob, 0, armL, sprL, -0.3, L.skin);
    this._put(this.arms, 0.5, 1.44 + bob, 0, armR, sprR, -0.3, L.skin);
    this._put(this.sleeves, -0.5, 1.44 + bob, 0, armL, sprL, -0.3, shirt);
    this._put(this.sleeves, 0.5, 1.44 + bob, 0, armR, sprR, -0.3, shirt);
    this._put(this.head, 0, 1.73 + bob, 0, 0, 0, 0, L.skin);
    const hat = p.hat && p.hat !== 'none' ? this.hats[p.hat] : null;
    if (!hat || p.hat === 'band') this._put(this.hair[L.style ? 1 : 0], 0, 1.73 + bob, 0, 0, 0, 0, L.hair);
    else this._put(this.hair[0], 0, 1.73 + bob, 0, 0, 0, 0, L.hair);
    if (hat) this._put(hat, 0, 1.73 + bob, 0, 0, 0, 0, p.hatColor ?? 0xffffff);
    const n = Math.min(p.carry || 0, 4);
    for (let i = 0; i < n; i++) this._put(this.boxes, 0, 1.12 + i * 0.11 + bob, 0.46, 0, 0, 0, 0xffffff);
  }

  end() {
    for (const m of this.all) {
      m.count = this.counts.get(m);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
