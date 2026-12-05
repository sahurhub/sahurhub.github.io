// SLIP STREAM - scenery kit (client/assets/scenery.glb, made by tools/blender/build_scenery.py).
// Piece frame in three.js: x = along the track edge (0 .. module length), y = up, outward = -Z,
// the side that faces the track is at z = 0. Walk each edge with the outside on your LEFT.
// Linear modules (kit.bend) are bent along a path; rigid pieces are placed whole. Pieces are merged per material
// (Batch) so a whole stretch of track costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const fixedMats = new Map();

// Cut-out foliage, fences and seats: alpha test, both sides, and leaf normals that are NOT flipped on the back
// side (the leaf cards carry "round crown" normals from Blender, which only work when they stay as they are).
function fixMaterial(m) {
  if (fixedMats.has(m)) return fixedMats.get(m);
  if (m.name === 'kit_alpha') {
    m.alphaTest = 0.5;
    m.transparent = false;
    m.side = THREE.DoubleSide;
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    };
    m.customProgramCacheKey = () => 'ss_foliage';
  }
  if (m.map) {
    m.map.anisotropy = 8;
    if (m.name.startsWith('ground_')) { m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; m.map.needsUpdate = true; }
  }
  fixedMats.set(m, m);
  return m;
}

// Float copy of a geometry with its node transform applied (meshopt exports may store quantized attributes).
function floatGeometry(mesh) {
  const src = mesh.geometry;
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const size = name === 'color' ? 3 : a.itemSize;
    const out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) {
      out[i * size] = a.getX(i);
      if (size > 1) out[i * size + 1] = a.getY(i);
      if (size > 2) out[i * size + 2] = a.getZ(i);
      if (size > 3) out[i * size + 3] = a.getW(i);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  g.applyMatrix4(mesh.matrixWorld);
  return g;
}

export function kitLibrary(root) {
  root.updateMatrixWorld(true);
  const lib = {};
  for (const node of root.children) {
    const parts = [];
    node.traverse(o => { if (o.isMesh) parts.push({ geometry: floatGeometry(o), material: fixMaterial(o.material) }); });
    if (!parts.length) continue;
    let kit = {};
    try { kit = node.userData.ss_kit ? JSON.parse(node.userData.ss_kit) : {}; } catch (e) { /* keep {} */ }
    lib[node.name] = { name: node.name, parts, kit };
  }
  return lib;
}

// A dense polyline on the ground with smooth tangents. at(s) gives the point and unit direction at distance s.
export class Path {
  constructor(points) {
    this.p = points;
    this.s = [0];
    for (let i = 1; i < points.length; i++) this.s.push(this.s[i - 1] + points[i].distanceTo(points[i - 1]));
    this.length = this.s[this.s.length - 1];
    this.tan = points.map((_, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      return new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    });
  }
  at(s, p = new THREE.Vector3(), t = new THREE.Vector3()) {
    s = Math.min(Math.max(s, 0), this.length);
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    const f = (s - this.s[lo]) / Math.max(1e-9, this.s[hi] - this.s[lo]);
    p.lerpVectors(this.p[lo], this.p[hi], f);
    t.lerpVectors(this.tan[lo], this.tan[hi], f).normalize();
    return { p, t };
  }
  reversed() { return new Path([...this.p].reverse()); }
}

const _p = new THREE.Vector3(), _t = new THREE.Vector3();

// Bend a linear module along a path: module x -> distance s0 + x, module -z -> offset to the left of the path.
export function bentGeometry(geo, path, s0, offset = 0, lift = 0) {
  const g = geo.clone();
  const pos = g.attributes.position, nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    path.at(s0 + x, _p, _t);
    const lx = _t.z, lz = -_t.x, out = offset - z;
    pos.setXYZ(i, _p.x + lx * out, _p.y + y + lift, _p.z + lz * out);
    if (nrm) {
      const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
      nrm.setXYZ(i, nx * _t.x - nz * lx, ny, nx * _t.z - nz * lz);
    }
  }
  g.computeBoundingSphere();
  return g;
}

// Matrix that puts a rigid piece at distance s, offset to the left; turn rotates it further about the vertical.
export function placeMatrix(path, s, offset = 0, lift = 0, turn = 0) {
  path.at(s, _p, _t);
  const a = Math.atan2(-_t.z, _t.x) + turn;
  return new THREE.Matrix4().makeRotationY(a).setPosition(_p.x + _t.z * offset, _p.y + lift, _p.z - _t.x * offset);
}

// Collects pieces and merges them per material.
export class Batch {
  constructor() { this.groups = new Map(); }
  addGeometry(material, g) {
    if (!this.groups.has(material)) this.groups.set(material, []);
    this.groups.get(material).push(g);
  }
  bend(piece, path, s0, offset = 0, lift = 0) {
    for (const part of piece.parts) this.addGeometry(part.material, bentGeometry(part.geometry, path, s0, offset, lift));
  }
  place(piece, matrix) {
    for (const part of piece.parts) this.addGeometry(part.material, part.geometry.clone().applyMatrix4(matrix));
  }
  // modules end to end from s0 to s1
  run(piece, path, s0, s1, offset = 0, lift = 0) {
    const len = piece.kit.len || 2;
    for (let s = s0; s + len <= s1 + 1e-6; s += len) this.bend(piece, path, s, offset, lift);
  }
  build(parent) {
    for (const [mat, geos] of this.groups) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    return parent;
  }
}

// Flat ribbon along a path between two left offsets (road, gravel, pit lane). uv in metres / tile.
export function ribbon(path, s0, s1, off0, off1, tile, lift, material, step = 1) {
  const pos = [], uv = [], idx = [];
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) {
    const s = s0 + (s1 - s0) * i / n;
    path.at(s, _p, _t);
    for (const off of [off0, off1]) {
      pos.push(_p.x + _t.z * off, _p.y + lift, _p.z - _t.x * off);
      uv.push(off / tile, s / tile);
    }
    if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { g.setIndex(idx.map((v, k) => idx[k - (k % 3) + [0, 2, 1][k % 3]])); g.computeVertexNormals(); }
  return new THREE.Mesh(g, material);
}

// A tiling ground material without vertex colours (for ribbons and the big ground plane).
export function groundMaterial(kit, name) {
  const m = kit['ground_' + name].parts[0].material.clone();
  m.vertexColors = false;
  m.polygonOffset = true;           // flat ground sits behind kerbs and lines that touch it
  m.polygonOffsetFactor = 1;
  m.polygonOffsetUnits = 4;
  return m;
}

// Simple daytime sky picture used for reflections and as the background.
export function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#5f8fd0');
  grd.addColorStop(0.47, '#cfe0f2');
  grd.addColorStop(0.5, '#dfe8ee');
  grd.addColorStop(0.53, '#7d8a6c');
  grd.addColorStop(1, '#4a5440');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 256);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function treeLOD(kit, name, rng) {
  const lod = new THREE.LOD();
  lod.name = name;
  const levels = kit[name].kit.lod || [0];
  [name, name + '_lod1', name + '_lod2'].forEach((nm, i) => {
    if (!kit[nm]) return;
    const grp = new THREE.Group();
    for (const part of kit[nm].parts) grp.add(new THREE.Mesh(part.geometry, part.material));
    lod.addLevel(grp, levels[i] || 0);
  });
  lod.rotation.y = rng() * Math.PI * 2;
  lod.scale.setScalar(0.85 + rng() * 0.35);
  return lod;
}

function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Stage 1 demo corner: 140 m straight with the start gantry, grandstand, pit wall and garages, then a 90 degree
// right-hander (radius 45 m) with kerbs, gravel, tyre wall and armco, then a short straight. Trees all around.
export function buildDemo(kit) {
  const root = new THREE.Group();
  const pts = [];
  for (let x = -140; x <= 0; x += 1) pts.push(new THREE.Vector3(x, 0, 0));
  for (let i = 1; i <= 70; i++) { const a = (i / 70) * Math.PI / 2; pts.push(new THREE.Vector3(45 * Math.sin(a), 0, 45 - 45 * Math.cos(a))); }
  for (let z = 46; z <= 110; z += 1) pts.push(new THREE.Vector3(45, 0, z));
  const path = new Path(pts), rev = path.reversed(), Lp = path.length;
  const arc0 = 140, arc1 = 140 + 45 * Math.PI / 2;
  const R = (s) => Lp - s;                           // forward distance -> distance on the reversed path

  // ground, road, lines, gravel, pit lane
  const grass = groundMaterial(kit, 'grass');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), grass);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(-40, -0.02, 30);
  const gu = ground.geometry.attributes.uv;
  for (let i = 0; i < gu.count; i++) gu.setXY(i, gu.getX(i) * 200, gu.getY(i) * 200);
  root.add(ground);
  const asphalt = groundMaterial(kit, 'asphalt');
  root.add(ribbon(path, 0, Lp, -6, 6, 4, 0.0, asphalt));
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.7 });
  root.add(ribbon(path, 0, Lp, 5.75, 5.9, 4, 0.01, white), ribbon(path, 0, Lp, -5.9, -5.75, 4, 0.01, white));
  root.add(ribbon(path, 21, 21.6, -6, 6, 4, 0.012, white));                       // start line
  root.add(ribbon(path, arc0 - 10, arc1 + 15, 7, 14, 2, 0.01, groundMaterial(kit, 'gravel')));
  root.add(ribbon(rev, R(150), R(0), 6, 7, 2, 0.006, groundMaterial(kit, 'astro')));
  root.add(ribbon(rev, R(110), R(0), 9.6, 24, 4, 0.0, groundMaterial(kit, 'concrete')));

  const b = new Batch();
  // kerbs: inside of the bend (right edge = reversed path), outside at turn-in and exit
  b.run(kit.kerb, rev, R(arc1 + 6), R(arc0 - 8), 6);
  b.run(kit.kerb, path, arc0 - 16, arc0 + 4, 6);
  b.run(kit.kerb, path, arc1 - 24, arc1 + 10, 6);
  // outside of the bend: tyre wall in front of the armco
  b.run(kit.armco, path, arc0 - 40, arc1 + 60, 15.2);
  b.run(kit.tyre_wall, path, arc0 + 8, arc1 - 4, 14);
  // pit wall with catch fence on the right of the main straight, garages behind
  b.run(kit.concrete_wall, rev, R(120), R(0), 9);
  b.run(kit.catch_fence, rev, R(120), R(0), 9.3, 1.0);
  const g0 = R(96);
  for (let k = 0; k < 10; k++) b.place(kit.pit_garage, placeMatrix(rev, g0 + 6 * k, 24));
  b.place(kit.pit_end_l, placeMatrix(rev, g0, 24));
  b.place(kit.pit_end_r, placeMatrix(rev, g0 + 60, 24));
  // left of the main straight: ad boards, grandstand, brake boards, armco behind
  for (let i = 0; i < 6; i++) b.place(kit['adboard_' + i], placeMatrix(path, 30 + 7 * i, 8));
  b.place(kit.grandstand, placeMatrix(path, 40, 12));
  b.place(kit.grandstand, placeMatrix(path, 52, 12));
  [[300, 80], [200, 100], [100, 120]].forEach(([n, s]) => b.place(kit['brake_board_' + n], placeMatrix(path, s, 7.5)));
  b.run(kit.armco, path, 0, 28, 9);
  b.run(kit.armco, path, 76, arc0 - 40, 9);
  // start gantry at s = 20: legs outside the track, beam modules across, banner on the beam, start lights below
  const sg = 20;
  b.place(kit.gantry_leg, placeMatrix(path, sg, 8));
  b.place(kit.gantry_leg, placeMatrix(path, sg, -8));
  const across = placeMatrix(path, sg, 8, 7, -Math.PI / 2);       // local x runs across the track, front faces the cars
  for (let k = 0; k < 8; k++) b.place(kit.gantry_beam, new THREE.Matrix4().makeTranslation(2 * k, 0, 0).premultiply(across));
  const centre = placeMatrix(path, sg, 0, 0, -Math.PI / 2);
  b.place(kit.gantry_banner, new THREE.Matrix4().makeTranslation(0, 7, 0.42).premultiply(centre));
  const lightsM = new THREE.Matrix4().makeTranslation(0, 7, 0).premultiply(centre);
  b.place(kit.start_lights, lightsM);
  b.build(root);
  // start lamps: own materials so the demo can switch them on one by one
  const lamps = [];
  for (let j = 0; j < 5; j++) {
    const part = kit['start_lamp_' + j].parts[0];
    const m = part.material.clone();
    m.emissive = new THREE.Color(1, 0.06, 0.03);
    m.emissiveIntensity = 0;
    const mesh = new THREE.Mesh(part.geometry.clone().applyMatrix4(lightsM), m);
    root.add(mesh);
    lamps.push(m);
  }

  // trees (levels of detail by distance)
  const rng = mulberry(42);
  const near = (x, z, d) => { for (let s = 0; s <= Lp; s += 4) { path.at(s, _p); if ((_p.x - x) ** 2 + (_p.z - z) ** 2 < d * d) return true; } return false; };
  let placed = 0;
  for (let tries = 0; tries < 600 && placed < 70; tries++) {
    const x = -230 + rng() * 330, z = -110 + rng() * 260;
    const r = rng();
    const kind = r < 0.45 ? 'tree_oak' : r < 0.8 ? 'tree_pine' : 'bush';
    if (near(x, z, kind === 'bush' ? 18 : 30)) continue;
    const t = kind === 'bush' ? (() => { const grp = new THREE.Group(); for (const p of kit.bush.parts) grp.add(new THREE.Mesh(p.geometry, p.material)); grp.rotation.y = rng() * 6.28; return grp; })() : treeLOD(kit, kind, rng);
    t.position.set(x, 0, z);
    root.add(t);
    placed++;
  }

  // start lights sequence: one column per second, then all out
  const tick = (time) => {
    const ph = time % 8;
    lamps.forEach((m, j) => { m.emissiveIntensity = ph < 6 && ph > j + 1 ? 3 : 0; });
  };
  return { group: root, path, tick };
}
