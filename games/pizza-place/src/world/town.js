// The town around the restaurant: island + water, roads with markings, car parks, sidewalks, gardens,
// supplier depot, bus stop, bridges, street lamps, trees and clouds.
// Grass, roads and sidewalks use Poly Haven detail textures tinted with cartoon colours; trees, lamps,
// benches, hydrants and bins are Blender models (trees and lamps are instanced).
import * as THREE from 'three';
import { GeoBuilder } from '../render/geo.js';
import { Assets } from '../render/assets.js';
import { ISLAND, ROADS, HOUSES, toWorld, SPOTS } from '../../shared/map.js';
import { logoTexture } from './restaurant.js';

const ROAD_TINT = 0x6f727a, LINE = 0xf2f2f2, YELLOW = 0xf2c330, WALK = 0xe2ddd2, GRASS = 0x97d465, HEDGE = 0x3f8a3c;
const PI = Math.PI;

// Small seeded random generator so every player sees the same trees.
export function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Distance from a house's front wall to the road (front yard depth).
export function yardDepth(h) {
  const edge = h.id[0] === 'A' ? -89.5 : h.id[0] === 'C' ? 89.5 : h.x < 0 ? -4.5 : 4.5;
  return Math.abs(edge - h.x) - 5;
}

export function buildTown(ctx) {
  const { scene, collision, atlas } = ctx;
  const A = Assets;
  const B = new GeoBuilder(collision);                          // plain colours + models
  const BG = new GeoBuilder(null, A.texSize('grass'));          // grass
  const BA = new GeoBuilder(null, A.texSize('asphalt'));        // roads
  const BC = new GeoBuilder(collision, A.texSize('concrete'));  // sidewalks
  const solid = { solid: true }, wall = { cam: true };

  // ---- island, beach, water ----
  const cx = (ISLAND.minX + ISLAND.maxX) / 2, cz = (ISLAND.minZ + ISLAND.maxZ) / 2;
  const iw = ISLAND.maxX - ISLAND.minX, id = ISLAND.maxZ - ISLAND.minZ;
  B.box(cx, -2, cz, iw + 14, 1.82, id + 14, 0xe8d49a);
  B.box(cx, -2, cz, iw, 1.995, id, 0x6d5a3c, { skip: 'py' });
  BG.quad(ISLAND.minX, ISLAND.minZ, ISLAND.maxX, ISLAND.maxZ, 0.0, GRASS);
  const r = rng(7);
  for (let i = 0; i < 70; i++) {
    const x = ISLAND.minX + 10 + r() * (iw - 20), z = ISLAND.minZ + 10 + r() * (id - 20), s = 4 + r() * 9;
    BG.quad(x, z, x + s, z + s * (0.6 + r() * 0.8), 0.004, r() < 0.5 ? 0x86c45a : 0xa3dc70);
  }
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.MeshLambertMaterial({ color: 0x3f9fe0 }));
  water.rotation.x = -PI / 2; water.position.set(0, -0.55, 60);
  scene.add(water);
  const E = ISLAND;   // invisible walls at the island edge (gaps for the two bridges)
  collision.add(E.minX - 2, E.minZ - 2, -5, E.minZ, -5, 20); collision.add(5, E.minZ - 2, E.maxX + 2, E.minZ, -5, 20);
  collision.add(E.minX - 2, E.maxZ, E.maxX + 2, E.maxZ + 2, -5, 20);
  collision.add(E.minX - 2, E.minZ, E.minX, E.maxZ, -5, 20);
  collision.add(E.maxX, E.minZ, E.maxX + 2, 100.5, -5, 20); collision.add(E.maxX, 109.5, E.maxX + 2, E.maxZ, -5, 20);

  // ---- roads ----
  for (const [x0, z0, x1, z1] of ROADS) BA.quad(x0, z0, x1, z1, 0.02, ROAD_TINT);
  const dashes = (x0, z0, x1, z1, skip = []) => {
    const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L;
    for (let s = 1; s < L - 2; s += 4) {
      const px = x0 + dx * (s + 1), pz = z0 + dz * (s + 1);
      if (skip.some(([a, b, c, d]) => px > a && px < c && pz > b && pz < d)) continue;
      if (Math.abs(dx) > 0.5) B.quad(px - 1, pz - 0.09, px + 1, pz + 0.09, 0.03, LINE); else B.quad(px - 0.09, pz - 1, px + 0.09, pz + 1, 0.03, LINE);
    }
  };
  const X = [[-6, 64, 6, 76], [-6, 134, 6, 146]];
  dashes(0, -100, 0, -42); dashes(0, 36, 0, 65.5); dashes(0, 74.5, 0, 135.5); dashes(0, 144.5, 0, 170);
  dashes(-85, 70, 85, 70, X); dashes(-85, 140, 85, 140, X); dashes(-85, 74.5, -85, 135.5); dashes(85, 74.5, 85, 135.5, [[80, 99, 90, 111]]);
  dashes(89.5, 105, 150, 105);
  for (let x = -21; x <= 18; x += 3) B.quad(x - 0.07, -42, x + 0.07, -37.2, 0.03, LINE);
  for (let x = -23.25; x <= -5; x += 4.5) B.quad(x - 0.07, 29, x + 0.07, 34.2, 0.03, LINE);
  for (const x of [7.75, 13.25, 18.75]) B.quad(x - 0.07, 27.5, x + 0.07, 34.2, 0.03, LINE);
  for (let x = -1.5; x < 6; x += 1.4) B.quad(x, 18, x + 0.7, 23, 0.03, YELLOW);
  for (const z of [-30, -12, 10]) { B.quad(-22.15, z - 1.4, -21.85, z + 1.2, 0.03, LINE); B.quad(-22.7, z + 0.6, -21.3, z + 1.0, 0.03, LINE); }
  // sidewalks around the building (low steps you can walk onto)
  for (const [x0, z0, x1, z1] of [[-19.5, -20, 20, -16], [-19.5, -16, -18, 18], [18, -20, 22, 18], [-19.5, 16, 20, 18], [-4, -22.4, 4, -20]]) {
    BC.box((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.08, z1 - z0, WALK, solid);
  }

  // ---- bus stop (customers arrive here) ----
  const bs = SPOTS.busStop;
  BC.box(bs.x, 0, bs.z - 1.2, 6, 0.1, 3.2, WALK, solid);
  B.box(bs.x, 0.1, bs.z - 2.4, 5, 2.4, 0.12, 0x9fc9e0, solid);
  B.box(bs.x - 2.5, 0.1, bs.z - 1.6, 0.12, 2.5, 1.6, 0x555b61, solid); B.box(bs.x + 2.5, 0.1, bs.z - 1.6, 0.12, 2.5, 1.6, 0x555b61, solid);
  B.box(bs.x, 2.5, bs.z - 1.5, 5.6, 0.15, 2.2, 0xd23b2a);
  B.addGeo(A.geo('bench'), bs.x, 0.1, bs.z - 1.9, 0, { solid: true });
  B.addGeo(A.geo('bin'), bs.x - 3.4, 0.1, bs.z - 0.4, 0, { solid: true });
  B.box(bs.x + 3.4, 0, bs.z - 0.5, 0.12, 2.6, 0.12, 0x444a52, solid);
  atlas.quad(atlas.draw('BUS STOP', { bg: '#2f74d0', fg: '#fff' }), bs.x + 3.4, 2.3, bs.z - 0.43, 1.2, 0.3, 0);

  // ---- pylon sign at the car park ----
  B.box(21.5, 0, -41, 0.5, 6.5, 0.5, 0x555b61, solid); B.box(26.5, 0, -41, 0.5, 6.5, 0.5, 0x555b61, solid);
  B.box(24, 6.4, -41, 6.4, 1.8, 0.5, 0xc8321f);
  const logo = logoTexture();
  for (const yaw of [0, PI]) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.55), new THREE.MeshBasicMaterial({ map: logo, transparent: true }));
    s.position.set(24, 7.3, -41 + (yaw ? -0.27 : 0.27)); s.rotation.y = yaw; scene.add(s);
  }

  // ---- hydrants and bins along the streets ----
  for (const [x, z] of [[6.2, -60], [-6.2, 50], [6.2, 120], [-91.5, 96], [91.5, 116], [40, 63.8], [-40, 146.2]]) B.addGeo(A.geo('hydrant'), x, 0, z, 0, { solid: true });
  for (const [x, z] of [[21, -18.8], [21, 16.8], [30, 168]]) B.addGeo(A.geo('bin'), x, 0, z, 0, { solid: true });

  // ---- bridges ----
  B.box(0, -0.6, -136, 10, 0.62, 72, 0x9a9488);
  BA.quad(-4.5, -172, 4.5, -100, 0.025, ROAD_TINT);
  for (const x of [-4.9, 4.9]) B.box(x, 0, -136, 0.3, 1.0, 72, 0xd8d2c6, solid);
  for (let z = -165; z <= -105; z += 15) B.box(0, -4, z, 8, 3.4, 1.5, 0x8a8478);
  collision.add(-5, -174, 5, -172, -5, 20);
  B.box(185, -0.6, 105, 70, 0.62, 10, 0x9a9488);
  BA.quad(150, 100.5, 222, 109.5, 0.025, ROAD_TINT);
  for (const z of [100.1, 109.9]) B.box(185, 0, z, 70, 1.0, 0.3, 0xd8d2c6, solid);
  for (let x = 160; x <= 215; x += 15) B.box(x, -4, 105, 1.5, 3.4, 8, 0x8a8478);
  collision.add(220, 100, 222, 110, -5, 20);

  // ---- gardens inside the ring road ----
  const garden = (gcx, side) => {
    const gx0 = side < 0 ? -77 : 25.5, gx1 = side < 0 ? -25.5 : 77;
    const hedgeX = (x0, x1, z) => { for (let x = x0; x < x1 - 0.1; x += 6) { const e = Math.min(x + 4.6, x1); B.box((x + e) / 2, 0, z, e - x, 0.9, 0.8, HEDGE, solid); } };
    const hedgeZ = (z0, z1, x) => { for (let z = z0; z < z1 - 0.1; z += 6) { const e = Math.min(z + 4.6, z1); B.box(x, 0, (z + e) / 2, 0.8, 0.9, e - z, HEDGE, solid); } };
    hedgeX(gx0, gx1, 77.5); hedgeX(gx0, gx1, 132.5); hedgeZ(77.5, 132.5, gx0); hedgeZ(77.5, 132.5, gx1);
    B.quad(gx0, 103.8, gx1, 106.2, 0.012, 0xd9c8a0);
    B.quad(gcx - 1.2, 78, gcx + 1.2, 132, 0.012, 0xd9c8a0);
    const flowers = [0xe84a5f, 0xffd23f, 0xf28c28, 0x9b72cf, 0xffffff];
    for (const [fx, fz] of [[gcx - 14, 84], [gcx + 14, 84], [gcx - 14, 126], [gcx + 14, 126]]) {
      B.box(fx, 0, fz, 6, 0.25, 3, 0x6b4a2b, solid);
      for (let i = 0; i < 14; i++) B.box(fx - 2.5 + (i % 7) * 0.83, 0.25, fz - 0.8 + Math.floor(i / 7) * 1.4, 0.35, 0.3, 0.35, flowers[(i + (fx > 0 ? 2 : 0)) % 5]);
    }
    for (const bx of [gcx - 9, gcx + 9]) for (const bz of [101.4, 108.6]) B.addGeo(A.geo('bench'), bx, 0, bz, bz < 105 ? 0 : PI, { solid: true });
    B.addGeo(A.geo('bin'), gcx + 3, 0, 101.8, 0, { solid: true });
  };
  garden(-51, -1);
  garden(51, 1);
  B.quad(-62, 88, -46, 99, 0.03, 0x4aa8e8);   // pond
  for (const [x, z, w, d] of [[-54, 87.7, 16.6, 0.6], [-54, 99.3, 16.6, 0.6], [-62.3, 93.5, 0.6, 12.2], [-45.7, 93.5, 0.6, 12.2]]) B.box(x, 0, z, w, 0.35, d, 0xa9a49a, solid);
  B.box(-50, 0.03, 92, 1.2, 0.08, 0.6, 0x3a9b45); B.box(-57, 0.03, 95, 0.9, 0.08, 0.9, 0x3a9b45);
  B.box(51, 0, 105, 7, 0.6, 7, 0xbdb6a8, solid); B.quad(48, 102, 54, 108, 0.62, 0x5ab8ee);   // fountain
  B.box(51, 0.6, 105, 0.8, 1.6, 0.8, 0xd8d2c6); B.box(51, 2.2, 105, 2.2, 0.25, 2.2, 0xd8d2c6); B.box(51, 2.45, 105, 0.4, 0.6, 0.4, 0x7fc4ea);
  B.quad(56, 115, 72, 129, 0.01, 0xe8d49a);   // playground
  B.box(60, 0, 118, 2.2, 2.0, 2.2, 0x3a8fd8, solid); B.box(60, 2.0, 118, 2.6, 0.2, 2.6, 0xf2c330);
  for (let i = 0; i < 6; i++) B.box(60, 1.8 - i * 0.33, 119.6 + i * 0.5, 1.0, 0.18, 0.55, 0xe84a5f);
  B.box(67, 0, 124, 0.25, 2.6, 0.25, 0xd23b2a, solid); B.box(67, 0, 128, 0.25, 2.6, 0.25, 0xd23b2a, solid);
  B.box(67, 2.5, 126, 0.25, 0.25, 4.3, 0xd23b2a);
  for (const z of [125, 127]) { B.box(67, 0.6, z, 0.5, 0.08, 0.35, 0x333333); B.box(67, 0.68, z, 0.03, 1.85, 0.03, 0x999999); }

  // ---- supplier depot ----
  const DZ = 193;
  const bays = [{ a: -13, b: -3, y1: 5.2 }, { a: 3, b: 13, y1: 5.2 }];
  B.box(0, 0, DZ, 40, 0.12, 20, 0x9a9a95, solid);
  let cur = -20;
  for (const o of bays) {
    B.box((cur + o.a) / 2, 0, DZ - 10, o.a - cur, 7, 0.4, 0x8e9ba7, wall);
    B.box((o.a + o.b) / 2, o.y1, DZ - 10, o.b - o.a, 7 - o.y1, 0.4, 0x8e9ba7, wall);
    cur = o.b;
  }
  B.box((cur + 20) / 2, 0, DZ - 10, 20 - cur, 7, 0.4, 0x8e9ba7, wall);
  B.box(0, 0, DZ + 10, 40, 7, 0.4, 0x8e9ba7, wall);
  B.box(-20, 0, DZ, 0.4, 7, 20, 0x8e9ba7, wall); B.box(20, 0, DZ, 0.4, 7, 20, 0x8e9ba7, wall);
  for (let x = -19; x <= 19; x += 1.2) B.box(x, 5.4, DZ - 10.25, 0.08, 1.5, 0.08, 0x7d8a96);   // siding ribs above the doors
  for (const x of [-16.5, 0, 16.5]) B.box(x, 0, DZ - 10.25, x === 0 ? 6 : 7, 1.4, 0.15, 0xa04c3a);
  for (const o of bays) { B.box((o.a + o.b) / 2, 4.6, DZ - 10.3, o.b - o.a + 0.4, 0.6, 0.5, 0xb8bec4); B.box(o.a - 0.15, 0, DZ - 10.3, 0.3, 5.2, 0.5, YELLOW); B.box(o.b + 0.15, 0, DZ - 10.3, 0.3, 5.2, 0.5, YELLOW); }
  B.box(0, 7, DZ, 41, 0.4, 21, 0x6d737a);
  B.box(14, 7.4, DZ + 6, 2, 9, 2, 0x8d8d8d); B.box(14, 16.4, DZ + 6, 2.4, 0.5, 2.4, 0x6d6d6d);
  const crateCols = [0xf1dcae, 0xd8402e, 0xf6c945, 0xb3262a, 0x4f9e3a, 0xf2e15b, 0x3a8fd8, 0xd9b98a];
  for (let i = 0; i < 16; i++) {
    const x = -17 + (i % 8) * 4.8, z = i < 8 ? DZ + 7 : DZ + 2, n = 1 + (i * 7) % 3;
    for (let k = 0; k < n; k++) B.addGeo(A.geo('crate'), x, 0.12 + k * 0.6, z, (i * 0.37) % 0.4 - 0.2, { tint: crateCols[(i + k) % 8], solid: k === 0 });
  }
  for (const [x, z] of [[-26, 176], [26, 176], [-26, 180], [26, 180]]) {
    B.box(x, 0, z, 1.2, 0.15, 1.2, 0x8a6a40, solid);
    B.addGeo(A.geo('crate'), x, 0.15, z, 0.1, { tint: crateCols[x > 0 ? 3 : 6] });
    B.addGeo(A.geo('crate'), x, 0.75, z, -0.15, { tint: crateCols[x > 0 ? 2 : 4] });
  }
  for (const s of SPOTS.depot) {
    B.quad(s.x - 3.6, s.z - 4.5, s.x + 3.6, s.z - 4.3, 0.03, YELLOW); B.quad(s.x - 3.6, s.z + 4.3, s.x + 3.6, s.z + 4.5, 0.03, YELLOW);
    B.quad(s.x - 3.6, s.z - 4.5, s.x - 3.4, s.z + 4.5, 0.03, YELLOW); B.quad(s.x + 3.4, s.z - 4.5, s.x + 3.6, s.z + 4.5, 0.03, YELLOW);
  }
  for (let x = -32; x <= 32; x += 4) { if (Math.abs(x) < 8) continue; B.box(x, 0, 170, 0.15, 1.6, 0.15, 0x777777, solid); }
  for (const s of [-1, 1]) { B.box(s * 20, 1.3, 170, 24, 0.1, 0.1, 0x999999); B.box(s * 32, 0, 187.5, 0.15, 1.6, 35, 0x999999, solid); }
  atlas.quad(atlas.draw('SUPPLY DEPOT', { bg: '#4d8f3e', fg: '#fff' }), 0, 5.6, DZ - 10.22, 7, 1.4, PI);
  atlas.quad(atlas.draw('BAY 1', { fg: '#f2c330' }), -8, 5.3, DZ - 10.56, 2, 0.5, PI);
  atlas.quad(atlas.draw('BAY 2', { fg: '#f2c330' }), 8, 5.3, DZ - 10.56, 2, 0.5, PI);

  B.mesh(ctx.matWorld, scene, { cast: true });
  BG.mesh(ctx.mats.grass, scene);
  BA.mesh(ctx.mats.asphalt, scene);
  BC.mesh(ctx.mats.concrete, scene);

  buildLamps(ctx);
  buildTrees(ctx);
  if (ctx.quality.clouds) ctx.clouds = buildClouds(scene);
}

// ---- street lamps (instanced Blender model) ----
function buildLamps(ctx) {
  const pts = [];
  // [x, z, dir]: dir +-1 = arm points along +-z, +-2 = along +-x (always towards the road)
  for (let z = -95; z < -44; z += 18) pts.push([5.6, z, -2], [-5.6, z + 9, 2]);
  for (let z = 40; z < 64; z += 20) pts.push([5.6, z, -2]);
  for (let x = -80; x <= 80; x += 22) { pts.push([x, 64.4, 1]); pts.push([x + 11, 145.6, -1]); }
  for (let z = 80; z <= 132; z += 20) { pts.push([-91, z, 2]); pts.push([91, z, -2]); pts.push([5.4, z + 8, -2]); }
  for (let z = 148; z < 170; z += 16) pts.push([-5.6, z, 2]);
  const poles = new THREE.InstancedMesh(Assets.geo('lamp_pole'), ctx.matWorld, pts.length);
  const heads = new THREE.InstancedMesh(Assets.geo('lamp_head'), ctx.renderer.glowMaterial(0xd9d4c2, 0xffe9a8, { vertexColors: true }), pts.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  pts.forEach(([x, z, dir], i) => {
    const yaw = Math.abs(dir) === 2 ? (dir > 0 ? PI / 2 : -PI / 2) : dir > 0 ? 0 : PI;
    q.setFromAxisAngle(up, yaw); p.set(x, 0, z); m.compose(p, q, one);
    poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    ctx.collision.addCircle(x, z, 0.25, 4.6);
  });
  for (const mesh of [poles, heads]) { mesh.computeBoundingSphere(); ctx.scene.add(mesh); }
  poles.castShadow = true;
}

// ---- trees (instanced Blender models): round and pine, green and autumn colours ----
function buildTrees(ctx) {
  const r = rng(1234);
  const blocked = [];
  for (const [x0, z0, x1, z1] of ROADS) blocked.push([x0 - 3, z0 - 3, x1 + 3, z1 + 3]);
  blocked.push([-30, -48, 30, 40], [-36, 166, 36, 210], [3, -50, 16, -42], [-79, 76, -24, 134], [24, 76, 79, 134], [18, -44, 30, -38]);
  for (const h of HOUSES) {
    const a = toWorld(h, -8, -7), b = toWorld(h, 8, 5 + yardDepth(h) + 1);
    blocked.push([Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)]);
  }
  const ok = (x, z) => !blocked.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);
  const spots = [];
  const target = Math.round(330 * ctx.quality.trees);
  for (let tries = 0; spots.length < target && tries < 6000; tries++) {
    const x = ISLAND.minX + 6 + r() * (ISLAND.maxX - ISLAND.minX - 12), z = ISLAND.minZ + 6 + r() * (ISLAND.maxZ - ISLAND.minZ - 12);
    if (ok(x, z) && !spots.some((s) => (s[0] - x) ** 2 + (s[1] - z) ** 2 < 36)) spots.push([x, z]);
  }
  for (const gcx of [-51, 51]) {
    for (const [dx, dz] of [[-20, 82], [-6, 82], [8, 82], [20, 82], [-20, 128], [-6, 128], [8, 128], [20, 128], [-22, 95], [-22, 115], [22, 95], [22, 115]]) {
      const x = gcx + dx; if (gcx > 0 && x > 55 && dz > 112) continue;
      spots.push([x, dz]);
    }
  }
  const greens = [0x5fae45, 0x6bbb4c, 0x4f9e3a, 0x7cc256];
  const autumn = [0xe8823a, 0xd9543a, 0xf2b84a, 0xd0652e];
  const n = spots.length;
  const leafMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const trunks = new THREE.InstancedMesh(Assets.geo('tree_trunk'), ctx.matWorld, n);
  const rounds = new THREE.InstancedMesh(Assets.geo('tree_round'), leafMat, n);
  const pines = new THREE.InstancedMesh(Assets.geo('tree_pine'), leafMat, n);
  let nr = 0, np = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const k = 0.8 + r() * 0.55, pine = r() < 0.3;
    q.setFromAxisAngle(up, Math.floor(r() * 4) * PI / 2 + (r() - 0.5) * 0.3);
    s.set(k, k * (0.9 + r() * 0.3), k); p.set(x, 0, z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    c.setHex(pine ? 0x3f8a40 : (r() < 0.45 ? autumn : greens)[Math.floor(r() * 4)]);
    if (pine) { pines.setMatrixAt(np, m); pines.setColorAt(np++, c); } else { rounds.setMatrixAt(nr, m); rounds.setColorAt(nr++, c); }
    ctx.collision.addCircle(x, z, 0.45 * k, 3);
  });
  rounds.count = nr; pines.count = np;
  for (const mesh of [trunks, rounds, pines]) { mesh.computeBoundingSphere(); mesh.castShadow = true; ctx.scene.add(mesh); }
}

// ---- clouds: a few blocky clouds drifting overhead ----
function buildClouds(scene) {
  const r = rng(99);
  const g = new GeoBuilder();
  for (let i = 0; i < 18; i++) {
    const x = -260 + r() * 520, z = -200 + r() * 520, y = 55 + r() * 25;
    const parts = 3 + Math.floor(r() * 3);
    for (let k = 0; k < parts; k++) g.box(x + (k - parts / 2) * 7 + r() * 3, y + r() * 2, z + r() * 6, 9 + r() * 6, 3 + r() * 2, 7 + r() * 5, 0xffffff, { shade: false });
  }
  const mesh = new THREE.Mesh(g.toGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.92 }));
  scene.add(mesh);
  return mesh;
}
