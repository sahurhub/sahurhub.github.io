// SLIP STREAM - the stage 4 test track in 3D: the test loop (track/testloop.js) dressed with the scenery kit
// (client/assets/scenery.glb): road, lines, kerbs, gravel, barriers, pit building, grandstands, start gantry, brake
// boards and trees, plus sky, fog and a sun with shadows that follow the car. Stage 5 replaces this with the real
// parkland circuit; the physics and the drive screen stay the same.
import * as THREE from 'three';
import { kitLibrary, Path, Batch, ribbon, groundMaterial, placeMatrix, skyTexture } from '../track/kit.js';
import { testLoopLayout, LOOP } from '../track/testloop.js';
import { Line } from '../physics/line.js';

const SUN_DIR = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();

function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// root: the loaded scenery.glb. Returns { scene, layout, line, sun, follow(x, z), tvCams, startS }
export function buildTestTrack(root) {
  const kit = kitLibrary(root);
  const layout = testLoopLayout();
  const line = new Line(layout.pts, 2);
  const scene = new THREE.Scene();
  const sky = skyTexture();
  scene.background = sky;
  scene.environment = sky;
  scene.fog = new THREE.Fog(0xcfdced, 220, 1100);

  // sun (with a shadow box that follows the car) and sky light
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -32; sc.right = 32; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe2ff, 0x4a5a3a, 0.75));

  // the centre line as a three.js path (world X, Y -> three x, -z), closed
  const pts = layout.pts.map(([x, y]) => new THREE.Vector3(x, 0, -y));
  const path = new Path(pts), L = path.length;
  const rev = path.reversed(), R = (s) => L - s;   // right-hand side pieces go along the reversed path
  const grp = new THREE.Group();
  scene.add(grp);

  // ground, road, lines
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const gw = maxX - minX + 900, gd = maxZ - minZ + 900;
  const grass = groundMaterial(kit, 'grass');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), grass);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((minX + maxX) / 2, -0.02, (minZ + maxZ) / 2);
  const gu = ground.geometry.attributes.uv;
  for (let i = 0; i < gu.count; i++) gu.setXY(i, gu.getX(i) * gw / 4, gu.getY(i) * gd / 4);
  ground.receiveShadow = true;
  grp.add(ground);
  const road = ribbon(path, 0, L, -LOOP.halfWidth, LOOP.halfWidth, 4, 0.0, groundMaterial(kit, 'asphalt'));
  road.receiveShadow = true;
  grp.add(road);
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.7 });
  const hw = LOOP.halfWidth;
  grp.add(ribbon(path, 0, L, hw - 0.25, hw - 0.1, 4, 0.01, white), ribbon(path, 0, L, -hw + 0.1, -hw + 0.25, 4, 0.01, white));
  grp.add(ribbon(path, LOOP.sfLine, LOOP.sfLine + 0.6, -hw, hw, 4, 0.012, white));
  // grid boxes behind the line
  for (let k = 0; k < 4; k++) {
    const s = LOOP.grid - 8 * k, side = k % 2 ? -2.6 : 2.6;
    grp.add(ribbon(path, s, s + 0.15, side - 1.1, side + 1.1, 4, 0.012, white));
  }

  // corners: kerbs, gravel and the outside barrier
  const corners = layout.parts.filter(p => p.kind !== 'S');
  const gravel = groundMaterial(kit, 'gravel');
  const b = new Batch();
  const runSide = (piece, left, s0, s1, off, lift = 0) => {
    s0 = Math.max(0.5, s0); s1 = Math.min(L - 0.5, s1);
    if (s1 <= s0) return;
    if (left) b.run(piece, path, s0, s1, off, lift); else b.run(piece, rev, R(s1), R(s0), off, lift);
  };
  const ribSide = (left, s0, s1, o0, o1, tile, lift, mat) => {
    s0 = Math.max(0, s0); s1 = Math.min(L, s1);
    if (s1 <= s0) return;
    grp.add(left ? ribbon(path, s0, s1, o0, o1, tile, lift, mat) : ribbon(rev, R(s1), R(s0), o0, o1, tile, lift, mat));
  };
  const outsideBarrier = [];   // [left, s0, s1, offset] for the barrier runs on the outside of corners
  for (const c of corners) {
    const inLeft = c.kind === 'L';          // the inside of a left-hander is on the left
    const slow = c.R < 70;
    runSide(kit.kerb, inLeft, c.s0 - 4, c.s1 + 4, hw);                 // apex kerb
    runSide(kit.kerb, !inLeft, c.s0 - 14, c.s0 + 4, hw);               // turn-in kerb on the outside
    runSide(kit.kerb, !inLeft, c.s1 - 10, c.s1 + 16, hw);              // exit kerb
    if (slow) {
      ribSide(!inLeft, c.s0 - 10, c.s1 + 28, hw + 1, hw + 13, 2, 0.008, gravel);
      outsideBarrier.push([!inLeft, c.s0 - 30, c.s1 + 50, hw + 14]);
      runSide(kit.tyre_wall, !inLeft, c.s0 + 2, c.s1 + 18, hw + 12.8);
    } else outsideBarrier.push([!inLeft, c.s0 - 30, c.s1 + 50, hw + 10]);
  }

  // barriers all round: armco on both sides, set back further on the outside of corners, none on the inside of
  // tight corners (it would fold over itself). The main straight has the pit wall on the right.
  const pit0 = 30, pit1 = 290;
  for (const left of [true, false]) {
    let s = 0;
    const step = 4;
    let runStart = null, runOff = null;
    const flush = (end) => { if (runStart !== null) runSide(kit.armco, left, runStart, end, runOff); runStart = null; };
    while (s < L) {
      let off = hw + 8;
      const k = line.kappa[line.idx(s)];
      const inside = (left && k > 0) || (!left && k < 0);
      const radius = Math.abs(k) > 1e-4 ? 1 / Math.abs(k) : 1e9;
      for (const ob of outsideBarrier) if (ob[0] === left && s >= ob[1] && s <= ob[2]) off = Math.max(off, ob[3]);
      let skip = inside && radius < off + 12;
      if (!left && s > pit0 - 4 && s < pit1 + 4) skip = true;                 // pit wall instead
      if (left && s > LOOP.sfLine - 50 && s < LOOP.sfLine + 6) skip = true;  // grandstands instead
      if (skip) flush(s);
      else if (runStart === null) { runStart = s; runOff = off; }
      else if (Math.abs(off - runOff) > 0.5) { flush(s); runStart = s; runOff = off; }
      s += step;
    }
    flush(L - 0.5);
  }

  // pit building on the right of the main straight: wall, catch fence, pit lane, garages
  runSide(kit.concrete_wall, false, pit0, pit1, hw + 3);
  runSide(kit.catch_fence, false, pit0, pit1, hw + 3.3, 1.0);
  ribSide(false, pit0 - 10, pit1 + 10, hw + 3.6, hw + 18, 4, 0.0, groundMaterial(kit, 'concrete'));
  const g0 = R(pit1 - 40);
  const nGar = 26;
  for (let k = 0; k < nGar; k++) b.place(kit.pit_garage, placeMatrix(rev, g0 + 6 * k, hw + 18));
  b.place(kit.pit_end_l, placeMatrix(rev, g0, hw + 18));
  b.place(kit.pit_end_r, placeMatrix(rev, g0 + 6 * nGar, hw + 18));
  // grandstands and ad boards on the left at the start line
  for (let i = 0; i < 6; i++) b.place(kit['adboard_' + i], placeMatrix(path, LOOP.sfLine - 46 + 7 * i, hw + 2));
  for (let i = 0; i < 4; i++) b.place(kit.grandstand, placeMatrix(path, LOOP.sfLine - 48 + 12.5 * i, hw + 6));
  // start gantry over the line
  const sg = LOOP.sfLine + 0.3;
  b.place(kit.gantry_leg, placeMatrix(path, sg, hw + 2));
  b.place(kit.gantry_leg, placeMatrix(path, sg, -hw - 2));
  const across = placeMatrix(path, sg, hw + 2, 7, -Math.PI / 2);
  for (let k = 0; k < 8; k++) b.place(kit.gantry_beam, new THREE.Matrix4().makeTranslation(2 * k, 0, 0).premultiply(across));
  const centre = placeMatrix(path, sg, 0, 0, -Math.PI / 2);
  b.place(kit.gantry_banner, new THREE.Matrix4().makeTranslation(0, 7, 0.42).premultiply(centre));
  b.place(kit.start_lights, new THREE.Matrix4().makeTranslation(0, 7, 0).premultiply(centre));
  // brake boards before the hairpin (outside = right) and before Turn 4 (right)
  const hp = layout.parts.find(p => p.name === 'Hairpin'), t4 = layout.parts.find(p => p.name === 'Turn 4');
  for (const c of [hp, t4]) {
    [[300, 300], [200, 200], [100, 100]].forEach(([n, d]) => {
      if (c.s0 - d > 0) b.place(kit['brake_board_' + n], placeMatrix(rev, R(c.s0 - d), hw + 2.5, 0, Math.PI));
    });
  }
  b.build(grp);
  grp.traverse(o => { if (o.isMesh && o !== ground && o !== road) o.receiveShadow = true; });

  // trees in the park, away from the track
  const rng = mulberry(7);
  const near = (x, z, d) => { const n = line.nearest(x, -z); return Math.abs(n.off) < d; };
  const tree = (kind) => {
    if (kind === 'bush') {
      const g = new THREE.Group();
      for (const p of kit.bush.parts) g.add(new THREE.Mesh(p.geometry, p.material));
      g.rotation.y = rng() * 6.28;
      return g;
    }
    const lod = new THREE.LOD();
    const levels = kit[kind].kit.lod || [0];
    [kind, kind + '_lod1', kind + '_lod2'].forEach((nm, i) => {
      if (!kit[nm]) return;
      const g = new THREE.Group();
      for (const p of kit[nm].parts) g.add(new THREE.Mesh(p.geometry, p.material));
      lod.addLevel(g, levels[i] || 0);
    });
    lod.rotation.y = rng() * Math.PI * 2;
    lod.scale.setScalar(0.85 + rng() * 0.35);
    return lod;
  };
  let placed = 0;
  for (let tries = 0; tries < 3000 && placed < 260; tries++) {
    const x = minX - 160 + rng() * (maxX - minX + 320), z = minZ - 160 + rng() * (maxZ - minZ + 320);
    const r = rng(), kind = r < 0.45 ? 'tree_oak' : r < 0.82 ? 'tree_pine' : 'bush';
    if (near(x, z, kind === 'bush' ? 24 : 34)) continue;
    // keep the pit building and grandstands clear
    const n = line.nearest(x, -z);
    if (n.s > pit0 - 30 && n.s < pit1 + 30 && Math.abs(n.off) < 60) continue;
    const t = tree(kind);
    t.position.set(x, 0, z);
    grp.add(t);
    placed++;
  }

  // TV cameras: on the outside of every corner and along the straights, up on poles
  const tvCams = [];
  for (const c of corners) {
    const mid = (c.s0 + c.s1) / 2, left = c.kind !== 'L', off = (left ? 1 : -1) * (c.R < 70 ? hw + 22 : hw + 16);
    tvCams.push({ s: c.s0 - 40, at: mid, off, h: c.R < 70 ? 7 : 5 });
  }
  for (const p of layout.parts.filter(p => p.kind === 'S' && p.s1 - p.s0 > 200)) {
    for (let s = p.s0 + 120; s < p.s1 - 80; s += 220) tvCams.push({ s: s - 90, at: s, off: hw + 14, h: 4 });
  }
  for (const c of tvCams) {
    const P = line.at(c.at);
    c.pos = new THREE.Vector3(P.X - Math.sin(P.h) * c.off, c.h, -(P.Y + Math.cos(P.h) * c.off));
  }
  tvCams.sort((a, b2) => a.s - b2.s);

  // the shadow box and sun follow the car
  const follow = (x, z) => {
    sun.position.set(x + SUN_DIR.x * 80, SUN_DIR.y * 80, z + SUN_DIR.z * 80);
    sun.target.position.set(x, 0, z);
    sun.target.updateMatrixWorld();
  };
  follow(0, 0);
  return { scene, layout, line, sun, follow, tvCams };
}
