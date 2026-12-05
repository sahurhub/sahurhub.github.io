// SLIP STREAM - Slip Stream Park in 3D (stage 5). Draws the track plan (track/park.js) with the scenery kit from
// Blender (client/assets/scenery.glb): road, lines, kerbs, gravel, run-off, armco, tyre walls, the pit building and
// pit lane, grandstands, the start gantry, brake and advert boards, a paddock, rolling parkland with a lake, and a
// few thousand trees (drawn in batches, simpler further away). Plus the sky, fog and a sun whose shadows follow the
// car. The graphics quality (Low / Medium / High) changes shadows, trees, the view distance and the resolution;
// never anything that changes how the car drives.
import * as THREE from 'three';
import { kitLibrary, Path, Batch, ribbon, groundMaterial, placeMatrix, bentGeometry } from '../track/kit.js';
import { parkLayout, trackPlan, barrierOffset } from '../track/park.js';
import { Line } from '../physics/line.js';

const SUN_DIR = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();
const FOG = 0xc9d8e6;

// what each graphics quality draws
export const GFX = {
  low:    { label: 'Low', pixel: 0.8, shadows: false, shadowMap: 1024, trees: 0.35, lod: [22, 70], treeFar: 650, fog: [160, 950], rail: 80 },
  medium: { label: 'Medium', pixel: 1, shadows: true, shadowMap: 1024, trees: 0.65, lod: [35, 110], treeFar: 950, fog: [240, 1350], rail: 110 },
  high:   { label: 'High', pixel: 2, shadows: true, shadowMap: 2048, trees: 1, lod: [55, 170], treeFar: 1400, fog: [340, 1900], rail: 160 },
};
// rail: how far away (from the middle of a 100 m piece of track) the armco turns into a plain strip and the catch
// fences lose their posts

function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// smooth value noise (about -1..1)
function makeNoise(seed) {
  const rng = mulberry(seed), N = 256, v = new Float32Array(N * N);
  for (let i = 0; i < v.length; i++) v[i] = rng() * 2 - 1;
  const at = (i, j) => v[((j & 255) << 8) | (i & 255)];
  const sm = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j);
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return (x, y) => n2(x, y) * 0.65 + n2(x * 2.1 + 17, y * 2.1 + 5) * 0.25 + n2(x * 4.3 + 3, y * 4.3 + 11) * 0.1;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// daytime sky with soft clouds (also used for the reflections on the cars)
function cloudSky() {
  const W = 2048, H = 1024, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#4f86cf'); grd.addColorStop(0.32, '#86aee0'); grd.addColorStop(0.47, '#cfdfee');
  grd.addColorStop(0.5, '#dde7ee'); grd.addColorStop(0.53, '#7d8a6c'); grd.addColorStop(1, '#4a5440');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const rng = mulberry(11);
  for (let k = 0; k < 70; k++) {
    const cx = rng() * W, cy = H * (0.18 + rng() * 0.27), size = 30 + rng() * 90;
    for (let j = 0; j < 9; j++) {
      const x = cx + (rng() - 0.5) * size * 3, y = cy + (rng() - 0.5) * size * 0.5, r = size * (0.5 + rng() * 0.7);
      for (const dx of [0, -W, W]) {
        const rg = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        rg.addColorStop(0, 'rgba(255,255,255,0.32)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg;
        g.save(); g.translate(x + dx, y); g.scale(1, 0.42); g.translate(-(x + dx), -y);
        g.beginPath(); g.arc(x + dx, y, r, 0, Math.PI * 2); g.fill(); g.restore();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Trees drawn in batches (one draw per kind, level of detail and material). Every few frames each tree is put in
// the batch for its distance: full tree near, simpler tree further, two crossed pictures far away.
class TreeField {
  constructor(kit, parent, trees) {
    this.kinds = [];
    for (const kind of ['tree_oak', 'tree_pine', 'bush']) {
      const items = trees.filter(t => t.kind === kind);
      if (!items.length || !kit[kind]) continue;
      const names = kind === 'bush' ? [kind] : [kind, kind + '_lod1', kind + '_lod2'];
      const levels = names.filter(n => kit[n]).map(n => kit[n].parts.map(part => {
        const m = new THREE.InstancedMesh(part.geometry, part.material, items.length);
        m.count = 0; m.frustumCulled = false;
        parent.add(m);
        return m;
      }));
      const mats = items.map(t => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), new THREE.Vector3(t.scale, t.scale, t.scale)));
      this.kinds.push({ kind, items, levels, mats });
    }
    this.active = trees.length;
  }
  // share: how many of the trees to draw (0..1); lod: [near, far] switch distances; far: no trees beyond this
  update(cx, cz, lod, far, share) {
    for (const K of this.kinds) {
      const counts = K.levels.map(() => 0), n = Math.round(K.items.length * share);
      const bushFar = Math.min(far, 260);
      for (let i = 0; i < n; i++) {
        const t = K.items[i], d = Math.hypot(t.x - cx, t.z - cz);
        if (d > (K.kind === 'bush' ? bushFar : far)) continue;
        const lv = Math.min(K.levels.length - 1, d < lod[0] ? 0 : d < lod[1] ? 1 : 2);
        for (const m of K.levels[lv]) m.setMatrixAt(counts[lv], K.mats[i]);
        counts[lv]++;
      }
      K.levels.forEach((ms, lv) => { for (const m of ms) { m.count = counts[lv]; m.instanceMatrix.needsUpdate = true; } });
    }
  }
}

// a flat ribbon whose edges follow functions of s (offsets to the left, negative = right)
function ribbonVar(path, s0, s1, f0, f1, tile, lift, material, step = 2) {
  const pos = [], uv = [], idx = [], p = new THREE.Vector3(), t = new THREE.Vector3();
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) {
    const s = s0 + (s1 - s0) * i / n;
    path.at(s, p, t);
    for (const off of [f0(s), f1(s)]) { pos.push(p.x + t.z * off, p.y + lift, p.z - t.x * off); uv.push(off / tile, s / tile); }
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

// root: the loaded scenery.glb. Returns { scene, layout, line, plan, sun, follow(x, z), update(x, z), setQuality(name),
// tvCams, mapPts, pitPts }
export function buildCircuit(root, quality = 'high') {
  const kit = kitLibrary(root);
  const layout = parkLayout();
  const line = new Line(layout.pts, 2);
  const plan = trackPlan(layout, line);
  const D = layout.def, hw = D.halfWidth, P = D.pit;
  const scene = new THREE.Scene();
  const sky = cloudSky();
  scene.background = sky;
  scene.environment = sky;
  scene.fog = new THREE.Fog(FOG, 300, 1800);

  const sun = new THREE.DirectionalLight(0xfff4e2, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 170;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe2ff, 0x4a5a3a, 0.75));

  const pts = layout.pts.map(([x, y]) => new THREE.Vector3(x, 0, -y));
  const path = new Path(pts), L = path.length;
  const rev = path.reversed(), R = (s) => L - s;
  const grp = new THREE.Group();
  scene.add(grp);
  const b = new Batch();
  const placeSide = (piece, left, s, off, lift = 0, turn = 0) => {
    s = ((s % L) + L) % L;
    b.place(piece, left ? placeMatrix(path, s, off, lift, turn) : placeMatrix(rev, R(s), off, lift, turn));
  };
  // Kerbs and barriers are cut into pieces of track 100 m long, so the pieces out of view are skipped. The armco
  // (212 triangles every 4 m, nearly 6 km of it) and the catch fence posts have a cheaper version for further away.
  const CHUNK = 100, chunks = new Map();
  const chunkAt = (s) => {
    const k = Math.floor(Math.min(Math.max(s, 0), L - 1e-3) / CHUNK);
    if (!chunks.has(k)) chunks.set(k, { near: new Batch(), far: new Batch(), both: new Batch(), s: Math.min(L, (k + 0.5) * CHUNK) });
    return chunks.get(k);
  };
  const farRail = (() => {    // the armco seen from far away: a plain strip (the face towards the track, the top, the back)
    const x1 = kit.armco.kit.len || 4, y0 = 0.39, y1 = 1.03, z0 = -0.12, z1 = 0, P = [], N = [];
    const quad = (a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) P.push(...v); for (let k = 0; k < 6; k++) N.push(...n); };
    quad([0, y0, z1], [x1, y0, z1], [x1, y1, z1], [0, y1, z1], [0, 0, 1]);
    quad([0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, y1, z0], [0, 1, 0]);
    quad([x1, y0, z0], [0, y0, z0], [0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    return { parts: [{ geometry: g, material: new THREE.MeshStandardMaterial({ color: 0x9ea5aa, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }) }], kit: { len: x1 } };
  })();
  // modules end to end from s0 to s1 on one side. detail: 'both' (the same from near and far), 'armco' (a plain
  // strip further away) or 'fence' (the posts only up close)
  const runChunked = (piece, left, s0, s1, off, lift = 0, detail = 'both') => {
    s0 = Math.max(0, s0); s1 = Math.min(L, s1);
    const len = piece.kit.len || 2, n = Math.floor((s1 - s0) / len + 1e-6);
    for (let k = 0; k < n; k++) {
      const a = s0 + k * len, c = chunkAt(a + len / 2), pth = left ? path : rev, at = left ? a : R(a + len);
      for (const part of piece.parts) {
        const nearOnly = detail === 'armco' || (detail === 'fence' && part.material.name === 'kit_metal');
        (nearOnly ? c.near : c.both).addGeometry(part.material, bentGeometry(part.geometry, pth, at, off, lift));
      }
      if (detail === 'armco') c.far.bend(farRail, pth, at, off, lift);
    }
  };
  const ribSide = (left, s0, s1, o0, o1, tile, lift, mat) => {
    s0 = Math.max(0, s0); s1 = Math.min(L, s1);
    if (s1 <= s0) return;
    grp.add(left ? ribbon(path, s0, s1, o0, o1, tile, lift, mat) : ribbon(path, s0, s1, -o1, -o0, tile, lift, mat));
  };

  // ---- distance to the track (for the ground and the trees), from the line every 6 m
  const LX = [], LY = [], LS = [];
  for (let i = 0; i < line.n; i += 3) { LX.push(line.X[i]); LY.push(line.Y[i]); LS.push(i * line.ds); }
  const trackDist = (X, Y) => {
    let bd = Infinity, bi = 0;
    for (let i = 0; i < LX.length; i++) { const d = (LX[i] - X) ** 2 + (LY[i] - Y) ** 2; if (d < bd) { bd = d; bi = i; } }
    const h = line.h[bi * 3];
    const off = -(X - LX[bi]) * Math.sin(h) + (Y - LY[bi]) * Math.cos(h);
    return { d: Math.sqrt(bd), s: LS[bi], off };
  };
  // flat ground: the track, the run-off and trees' edge, and the paddock behind the pits
  const flatDist = (X, Y) => {
    const t = trackDist(X, Y);
    let d = t.d;
    if (t.s > P.entry - 80 && t.s < P.exit + 80 && t.off < 0) d = Math.max(0, d - 110);
    return { d, t };
  };

  // ---- a lake in the middle of the park: the point inside the loop furthest from the track
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of layout.pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const inside = (X, Y) => {    // winding test against the centre line
    let c = false;
    for (let i = 0, j = LX.length - 1; i < LX.length; j = i++) {
      if ((LY[i] > Y) !== (LY[j] > Y) && X < (LX[j] - LX[i]) * (Y - LY[i]) / (LY[j] - LY[i]) + LX[i]) c = !c;
    }
    return c;
  };
  let lake = { x: 0, y: 0, d: 0 };
  for (let X = minX; X <= maxX; X += 20) for (let Y = minY; Y <= maxY; Y += 20) {
    if (!inside(X, Y)) continue;
    const d = flatDist(X, Y).d;
    if (d > lake.d) lake = { x: X, y: Y, d };
  }
  lake.r = Math.max(0, Math.min(95, lake.d - 70));
  const noise = makeNoise(5);
  const lakeEdge = (X, Y) => {
    if (lake.r < 10) return 1e9;
    const a = Math.atan2(Y - lake.y, X - lake.x);
    return Math.hypot(X - lake.x, Y - lake.y) / (lake.r * (1 + 0.22 * noise(Math.cos(a) * 1.3 + 4, Math.sin(a) * 1.3 + 9)));
  };
  // ground height: flat round the track, rolling hills further out, a dip for the lake
  const heightAt = (X, Y, fd) => {
    const f = fd || flatDist(X, Y);
    const le = lakeEdge(X, Y), shore = smooth(1.15, 2.6, le);   // flat round the lake
    let h = (0.55 + 0.45 * noise(X / 650, Y / 650)) * 28 * smooth(75, 340, f.d) * shore;
    h += 6 * noise(X / 180 + 40, Y / 180) * smooth(120, 400, f.d) * shore;
    if (le < 1) h -= 2.6 * (1 - smooth(0.75, 1, le));
    return h - 0.02;
  };

  // ---- ground: one big mesh, flat near the track
  const margin = 1700;
  const gx0 = minX - margin, gx1 = maxX + margin, gy0 = minY - margin, gy1 = maxY + margin;
  const step = 24, nx = Math.ceil((gx1 - gx0) / step), ny = Math.ceil((gy1 - gy0) / step);
  const gpos = new Float32Array((nx + 1) * (ny + 1) * 3), gcol = new Float32Array((nx + 1) * (ny + 1) * 3), guv = new Float32Array((nx + 1) * (ny + 1) * 2);
  const gidx = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const X = gx0 + i * step, Y = gy0 + j * step, k = j * (nx + 1) + i;
    const fd = flatDist(X, Y), h = heightAt(X, Y, fd);
    gpos.set([X, h, -Y], k * 3);
    guv.set([X / 4, -Y / 4], k * 2);
    // mown grass near the track, longer and yellower grass out in the park
    const n = noise(X / 140 + 9, Y / 140 + 2), far = smooth(40, 160, fd.t.d);
    gcol.set([1 + far * (0.06 + 0.06 * n), 1.03 - far * (0.03 - 0.04 * n), 0.95 - far * (0.12 + 0.05 * n)], k * 3);
    if (i < nx && j < ny) { const a = k, c = k + nx + 1; gidx.push(a, c, a + 1, a + 1, c, c + 1); }
  }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.BufferAttribute(gpos, 3));
  gg.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  gg.setAttribute('uv', new THREE.BufferAttribute(guv, 2));
  gg.setIndex(gidx);
  gg.computeVertexNormals();
  if (gg.attributes.normal.getY(0) < 0) { gg.setIndex(gidx.map((v, k) => gidx[k - (k % 3) + [0, 2, 1][k % 3]])); gg.computeVertexNormals(); }
  const grassMat = groundMaterial(kit, 'grass');
  grassMat.vertexColors = true;
  // the grass sits a little further back than the road, concrete and paddock that lie on it, so they never flicker
  // through each other when seen from far away
  grassMat.polygonOffsetFactor = 2;
  grassMat.polygonOffsetUnits = 12;
  const ground = new THREE.Mesh(gg, grassMat);
  ground.receiveShadow = true;
  grp.add(ground);
  if (lake.r >= 10) {
    // the water is cut to the lake's own smooth outline and sits just above the shore, with a muddy band round it,
    // so the edge is a clean curve rather than following the ground mesh's big squares
    const N = 120, edgeR = (a) => lake.r * (1 + 0.22 * noise(Math.cos(a) * 1.3 + 4, Math.sin(a) * 1.3 + 9));
    const wp = [lake.x, 0.14, -lake.y], rp = [], wi = [], ri = [];
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2, R = edgeR(a), c = Math.cos(a), s = Math.sin(a);
      wp.push(lake.x + R * c, 0.14, -(lake.y + R * s));
      rp.push(lake.x + (R - 0.5) * c, 0.1, -(lake.y + (R - 0.5) * s), lake.x + (R * 1.06 + 2.5) * c, 0.1, -(lake.y + (R * 1.06 + 2.5) * s));
      const n = (k + 1) % N;
      wi.push(0, n + 1, k + 1);
      ri.push(k * 2, n * 2, k * 2 + 1, k * 2 + 1, n * 2, n * 2 + 1);
    }
    const flat = (pos, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    const water = new THREE.Mesh(flat(wp, wi), new THREE.MeshStandardMaterial({ color: 0x1f4250, roughness: 0.3, metalness: 0,
      envMapIntensity: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    const bank = new THREE.Mesh(flat(rp, ri), new THREE.MeshStandardMaterial({ color: 0x7d7352, roughness: 1,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
    bank.receiveShadow = true;
    grp.add(bank, water);
  }

  // ---- road, lines, start line, grid boxes
  const asphalt = groundMaterial(kit, 'asphalt');
  const road = ribbon(path, 0, L, -hw, hw, 4, 0.0, asphalt, 1);
  road.receiveShadow = true;
  grp.add(road);
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.7 });
  grp.add(ribbon(path, 0, L, hw - 0.25, hw - 0.1, 4, 0.01, white), ribbon(path, 0, L, -hw + 0.1, -hw + 0.25, 4, 0.01, white));
  grp.add(ribbon(path, D.sfLine, D.sfLine + 0.6, -hw, hw, 4, 0.012, white));
  for (let k = 0; k < 6; k++) {
    const s = D.grid - 8 * k, side = k % 2 ? -2.6 : 2.6;
    grp.add(ribbon(path, s, s + 0.15, side - 1.1, side + 1.1, 4, 0.012, white));
  }

  // ---- kerbs, gravel, run-off
  for (const k of plan.kerbs) runChunked(kit.kerb, k.left, k.s0, k.s1, hw);
  const gravel = groundMaterial(kit, 'gravel'), astro = groundMaterial(kit, 'astro');
  for (const gv of plan.gravel) ribSide(gv.left, gv.s0, gv.s1, gv.o0, gv.o1, 2, 0.008, gravel);
  for (const ro of plan.runoff) ribSide(ro.left, ro.s0, ro.s1, ro.o0, ro.o1, 2, 0.006, astro);

  // ---- barriers
  for (const br of plan.barriers) {
    if (br.knots) {
      // the outer pit wall follows the entry road out and the exit road back: its own path, walked with the outside
      // on the left (right-hand side = from the far end back)
      const kp = [], p = new THREE.Vector3(), t = new THREE.Vector3();
      for (let s = br.s1; s >= br.s0 - 1e-6; s -= 2) {
        path.at(s, p, t);
        const off = barrierOffset(br, s);
        kp.push(new THREE.Vector3(p.x - t.z * off, 0, p.z + t.x * off));
      }
      const kpath = new Path(kp);
      b.run(kit.concrete_wall, kpath, 0, kpath.length, 0);
      continue;
    }
    if (br.kind === 'armco') runChunked(kit.armco, br.left, br.s0, br.s1, br.off, 0, 'armco');
    else if (br.kind === 'tyre_wall') runChunked(kit.tyre_wall, br.left, br.s0, br.s1, br.off);
    else {
      runChunked(kit.concrete_wall, br.left, br.s0, br.s1, br.off);
      if (br.fence) runChunked(kit.catch_fence, br.left, br.s0, br.s1, br.off + 0.3, 1.0, 'fence');
    }
  }

  // ---- pits: pit wall with a fence, pit lane, entry and exit roads, garages, paddock
  const pw = plan.pitWall;
  runChunked(kit.concrete_wall, false, pw.s0, pw.s1, pw.off);
  runChunked(kit.catch_fence, false, pw.s0, pw.s1, pw.off + 0.3, 1.0, 'fence');
  const concrete = groundMaterial(kit, 'concrete');
  ribSide(false, P.a - 12, P.b + 12, hw + P.lane0, hw + P.lane1, 4, 0.0, concrete);
  const lane1 = hw + P.lane1, lane0 = hw + P.lane0;
  const rampIn = (s) => -(hw + (lane1 - 0.2) * smooth(P.entry, P.a - 12, s));
  const rampOut = (s) => -(hw + (lane1 - 0.2) * (1 - smooth(P.b + 12, P.exit, s)));
  grp.add(ribbonVar(path, P.entry, P.a - 12, rampIn, () => -hw + 0.02, 4, 0.002, asphalt));
  grp.add(ribbonVar(path, P.b + 12, P.exit, rampOut, () => -hw + 0.02, 4, 0.002, asphalt));
  // painted lines: the pit lane edge (and the entry / exit lines that run into the track edge)
  const lineIn = (s) => -(hw + lane0 * smooth(P.entry, P.a, s));
  const lineOut = (s) => -(hw + lane0 * (1 - smooth(P.b, P.exit, s)));
  grp.add(ribbonVar(path, P.entry, P.a, (s) => lineIn(s) - 0.15, lineIn, 4, 0.012, white));
  grp.add(ribbonVar(path, P.b, P.exit, (s) => lineOut(s) - 0.15, lineOut, 4, 0.012, white));
  grp.add(ribbonVar(path, P.a - 12, P.b + 12, () => -(lane0 + 4.2), () => -(lane0 + 4.05), 4, 0.012, white));
  const nGar = Math.floor((P.garages[1] - P.garages[0]) / 6);
  const g0 = R(P.garages[1]);
  for (let k = 0; k < nGar; k++) b.place(kit.pit_garage, placeMatrix(rev, g0 + 6 * k, lane1));
  b.place(kit.pit_end_l, placeMatrix(rev, g0, lane1));
  b.place(kit.pit_end_r, placeMatrix(rev, g0 + 6 * nGar, lane1));
  ribSide(false, P.garages[0] - 70, P.garages[1] + 70, lane1, lane1 + 85, 4, -0.004, concrete);
  // paddock: team trucks and motorhomes behind the garages (simple boxes)
  {
    const boxes = [], cols = [0x2a5db0, 0xd23c2a, 0x1f8f5a, 0xf2f2f0, 0x222428, 0xf0a020, 0x6a3ab0, 0x18a0c8];
    const rng = mulberry(3);
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    for (let s = P.garages[0] - 40; s < P.garages[1] + 40; s += 21) {
      for (const row of [lane1 + 32, lane1 + 52]) {
        if (rng() < 0.18) continue;
        path.at(s, p, t);
        const g = new THREE.BoxGeometry(15, 3.6, 2.6);
        g.translate(0, 1.8, 0);
        const a = Math.atan2(-t.z, t.x);
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(a).setPosition(p.x - t.z * row, 0, p.z + t.x * row));
        const c = new THREE.Color(cols[Math.floor(rng() * cols.length)]);
        const n = g.attributes.position.count, ca = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) ca.set([c.r, c.g, c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
        boxes.push(g);
      }
    }
    const paddockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
    for (const g of boxes) b.addGeometry(paddockMat, g.toNonIndexed());
  }

  // ---- grandstands, gantry, boards
  for (const st of plan.stands) placeSide(kit.grandstand, st.left, st.s, st.off);
  const sg = D.sfLine + 0.3;
  b.place(kit.gantry_leg, placeMatrix(path, sg, hw + 2));
  b.place(kit.gantry_leg, placeMatrix(path, sg, -hw - 2));
  const across = placeMatrix(path, sg, hw + 2, 7, -Math.PI / 2);
  for (let k = 0; k < 8; k++) b.place(kit.gantry_beam, new THREE.Matrix4().makeTranslation(2 * k, 0, 0).premultiply(across));
  const centre = placeMatrix(path, sg, 0, 0, -Math.PI / 2);
  b.place(kit.gantry_banner, new THREE.Matrix4().makeTranslation(0, 7, 0.42).premultiply(centre));
  b.place(kit.start_lights, new THREE.Matrix4().makeTranslation(0, 7, 0).premultiply(centre));
  for (const bb of plan.brakeBoards) placeSide(kit['brake_board_' + bb.n], bb.left, bb.s, bb.off, 0, bb.left ? 0 : Math.PI);
  for (const ab of plan.adBoards) placeSide(kit['adboard_' + ab.n], ab.left, ab.s, ab.off);
  b.build(grp);
  // the kerb and barrier pieces: each one's meshes are moved to sit round the middle of its 100 m of track, so the
  // level of detail (and the check for being in view) works from there
  const lods = [];
  for (const c of chunks.values()) {
    const mid = new THREE.Vector3();
    path.at(c.s, mid);
    const make = (batch) => {
      const g = batch.build(new THREE.Group());
      for (const m of g.children) { m.geometry.translate(-mid.x, 0, -mid.z); m.geometry.computeBoundingSphere(); }
      g.position.set(mid.x, 0, mid.z);
      return g;
    };
    if (c.both.groups.size) grp.add(make(c.both));
    if (c.near.groups.size || c.far.groups.size) {
      const lod = new THREE.LOD(), near = make(c.near), far = make(c.far);
      near.position.set(0, 0, 0); far.position.set(0, 0, 0);
      lod.position.set(mid.x, 0, mid.z);
      lod.addLevel(near, 0);
      lod.addLevel(far, 120);
      grp.add(lod);
      lods.push(lod);
    }
  }
  grp.traverse(o => { if (o.isMesh && o !== ground && o !== road) o.receiveShadow = true; });

  // ---- trees: clumps and single trees round the park, kept clear of the track, pits, stands and the lake
  const rng = mulberry(7);
  const trees = [];
  const standXY = plan.stands.map(st => { const q = line.at(st.s), o = st.left ? st.off + 6 : -(st.off + 6); return [q.X - Math.sin(q.h) * o, q.Y + Math.cos(q.h) * o]; });
  const tvXY = [];
  const okSpot = (X, Y, kind) => {
    const fd = flatDist(X, Y), t = fd.t;
    if (t.d < (kind === 'bush' ? 27 : 34)) return null;
    if (t.s > P.entry - 60 && t.s < P.exit + 60 && t.off < 0 && t.d < 130) return null;    // pits and paddock
    if (t.s > D.stands[0] - 40 && t.s < D.stands[1] + 40 && t.off > 0 && t.d < 50) return null;
    for (const [sx, sy] of standXY) if ((sx - X) ** 2 + (sy - Y) ** 2 < 26 * 26) return null;
    if (lakeEdge(X, Y) < 1.25) return null;
    return fd;
  };
  const addTree = (X, Y) => {
    const r = rng(), kind = r < 0.45 ? 'tree_oak' : r < 0.82 ? 'tree_pine' : 'bush';
    const fd = okSpot(X, Y, kind);
    if (!fd) return false;
    trees.push({ kind, x: X, y: heightAt(X, Y, fd), z: -Y, rot: rng() * Math.PI * 2, scale: 0.8 + rng() * 0.45 });
    return true;
  };
  const ax0 = minX - 700, ax1 = maxX + 700, ay0 = minY - 700, ay1 = maxY + 700;
  // clumps of trees: woods round the edge of the park and copses inside it
  for (let c = 0; c < 90; c++) {
    const cx = ax0 + rng() * (ax1 - ax0), cy = ay0 + rng() * (ay1 - ay0), sig = 18 + rng() * 55, n = 8 + Math.floor(rng() * 40);
    for (let k = 0, tries = 0; k < n && tries < n * 4; tries++) {
      const a = rng() * Math.PI * 2, rr = sig * Math.sqrt(-2 * Math.log(1 - rng() * 0.999));
      if (addTree(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)) k++;
    }
  }
  // single trees, more of them near the track where people look
  for (let k = 0, tries = 0; k < 900 && tries < 9000; tries++) {
    const X = ax0 + rng() * (ax1 - ax0), Y = ay0 + rng() * (ay1 - ay0);
    if (trackDist(X, Y).d > 300 && rng() < 0.6) continue;
    if (addTree(X, Y)) k++;
  }
  // shuffle so a lower quality (fewer trees) still has trees everywhere
  for (let i = trees.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [trees[i], trees[j]] = [trees[j], trees[i]]; }
  const treeField = new TreeField(kit, grp, trees);

  // ---- TV cameras (on poles on the outside of corners and along the straights)
  const tvCams = plan.tv.map(c => {
    const q = line.at(c.at);
    const X = q.X - Math.sin(q.h) * c.off, Y = q.Y + Math.cos(q.h) * c.off;
    return { ...c, pos: new THREE.Vector3(X, heightAt(X, Y) + c.h, -Y) };
  });

  // ---- for the map: the centre line and the pit lane (world X, Y)
  const mapPts = [];
  for (let i = 0; i < line.n; i += 4) mapPts.push([line.X[i], line.Y[i]]);
  const pitPts = [];
  for (let s = P.entry; s <= P.exit; s += 10) {
    const q = line.at(s);
    const o = s < P.a ? -rampIn(s) * 0.7 + hw * 0.3 : s > P.b ? -rampOut(s) * 0.7 + hw * 0.3 : hw + 11;
    pitPts.push([q.X + Math.sin(q.h) * o, q.Y - Math.cos(q.h) * o]);
  }

  // ---- quality, shadows and trees that follow the camera
  let gfx = GFX[quality] || GFX.high, treeAt = null;
  const setQuality = (name) => {
    gfx = GFX[name] || GFX.high;
    scene.fog.near = gfx.fog[0]; scene.fog.far = gfx.fog[1];
    for (const l of lods) l.levels[1].distance = gfx.rail;
    sun.castShadow = gfx.shadows;
    if (sun.shadow.mapSize.x !== gfx.shadowMap) {
      sun.shadow.mapSize.set(gfx.shadowMap, gfx.shadowMap);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    treeAt = null;
    return gfx;
  };
  setQuality(quality);
  const follow = (x, z) => {
    sun.position.set(x + SUN_DIR.x * 90, SUN_DIR.y * 90, z + SUN_DIR.z * 90);
    sun.target.position.set(x, 0, z);
    sun.target.updateMatrixWorld();
  };
  // the trees' levels of detail, redone when the camera has moved a few metres
  const update = (x, z) => {
    if (treeAt && Math.hypot(treeAt[0] - x, treeAt[1] - z) < 6) return;
    treeAt = [x, z];
    treeField.update(x, z, gfx.lod, gfx.treeFar, gfx.trees);
  };
  follow(0, 0);
  update(0, 0);
  return { scene, layout, line, plan, sun, follow, update, setQuality, tvCams, mapPts, pitPts, lake, trees: trees.length, heightAt };
}
