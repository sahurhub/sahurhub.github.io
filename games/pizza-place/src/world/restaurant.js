// The restaurant building: dining room, counter + tills, drive-thru window, kitchen (prep table, ovens,
// warm rack, boxing table, delivery shelf), manager office and the supply dock.
// Walls/floors are merged boxes (brick + wood floor use Poly Haven textures); the kitchen equipment,
// tables, kiosks and office furniture are the Blender models, merged into the same few meshes.
// The roof is separate so it can hide while you are inside.
import * as THREE from 'three';
import { GeoBuilder } from '../render/geo.js';
import { Assets } from '../render/assets.js';
import { SPOTS, BUILDING } from '../../shared/map.js';
import { STOCK_ITEMS, STOCK_INFO, JOBS, JOB_ORDER } from '../../shared/data.js';

const TRIM = 0xf3ead8, CREAM = 0xf4e7cf, STEEL = 0xb9bfc5, BRICK_DARK = 0x7a3427;
const PI = Math.PI;

// Wall along x (from x0 to x1) centred on z. holes: [{a, b, y0, y1}] along x.
export function wallX(B, x0, x1, z, t, h, color, holes = [], opt = {}) {
  let cur = x0;
  for (const o of holes.slice().sort((p, q) => p.a - q.a)) {
    if (o.a > cur) B.box((cur + o.a) / 2, 0, z, o.a - cur, h, t, color, opt);
    if (o.y0 > 0) B.box((o.a + o.b) / 2, 0, z, o.b - o.a, o.y0, t, color, opt);
    if (o.y1 < h) B.box((o.a + o.b) / 2, o.y1, z, o.b - o.a, h - o.y1, t, color, opt);
    cur = o.b;
  }
  if (cur < x1) B.box((cur + x1) / 2, 0, z, x1 - cur, h, t, color, opt);
}
// Wall along z (from z0 to z1) centred on x.
export function wallZ(B, z0, z1, x, t, h, color, holes = [], opt = {}) {
  let cur = z0;
  for (const o of holes.slice().sort((p, q) => p.a - q.a)) {
    if (o.a > cur) B.box(x, 0, (cur + o.a) / 2, t, h, o.a - cur, color, opt);
    if (o.y0 > 0) B.box(x, 0, (o.a + o.b) / 2, t, o.y0, o.b - o.a, color, opt);
    if (o.y1 < h) B.box(x, o.y1, (o.a + o.b) / 2, t, h - o.y1, o.b - o.a, color, opt);
    cur = o.b;
  }
  if (cur < z1) B.box(x, 0, (cur + z1) / 2, t, h, z1 - cur, color, opt);
}

function panesX(G, holes, z) { for (const o of holes) if (o.y0 > 0) G.box((o.a + o.b) / 2, o.y0, z, o.b - o.a, o.y1 - o.y0, 0.06, 0xffffff); }
function panesZ(G, holes, x) { for (const o of holes) if (o.y0 > 0) G.box(x, o.y0, (o.a + o.b) / 2, 0.06, o.y1 - o.y0, o.b - o.a, 0xffffff); }

// The original "Pizza Place" logo, drawn on a canvas.
export function logoTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c8321f';
  g.beginPath(); g.roundRect(8, 8, 1008, 240, 60); g.fill();
  g.lineWidth = 14; g.strokeStyle = '#ffe9c2'; g.beginPath(); g.roundRect(22, 22, 980, 212, 48); g.stroke();
  g.save(); g.translate(150, 128); g.rotate(-0.3);
  g.fillStyle = '#e7a94a'; g.beginPath(); g.moveTo(-70, -60); g.quadraticCurveTo(0, -95, 70, -60); g.lineTo(0, 85); g.closePath(); g.fill();
  g.fillStyle = '#ffd34e'; g.beginPath(); g.moveTo(-58, -46); g.quadraticCurveTo(0, -76, 58, -46); g.lineTo(0, 70); g.closePath(); g.fill();
  g.fillStyle = '#b8261e';
  for (const [x, y] of [[-22, -30], [20, -22], [0, 10], [-8, 40], [24, 12]]) { g.beginPath(); g.arc(x, y, 11, 0, PI * 2); g.fill(); }
  g.restore();
  g.fillStyle = '#ffe9c2';
  g.font = '700 118px Fredoka, "Segoe UI", sans-serif';
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('PIZZA PLACE', 250, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function menuTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#2d2a28'; g.fillRect(0, 0, 1024, 320);
  g.strokeStyle = '#e8b04a'; g.lineWidth = 8; g.strokeRect(10, 10, 1004, 300);
  g.fillStyle = '#ffd66b'; g.font = '700 54px Fredoka, sans-serif'; g.textAlign = 'center';
  g.fillText('MENU', 512, 70);
  const items = [['Cheese', '#f6c945'], ['Pepperoni', '#d8402e'], ['Veggie', '#4f9e3a'], ['Hawaiian', '#f2c94c']];
  g.font = '600 40px Fredoka, sans-serif';
  items.forEach(([n, col], i) => {
    const x = 140 + i * 248;
    g.fillStyle = '#e7a94a'; g.beginPath(); g.arc(x, 165, 52, 0, PI * 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(x, 165, 40, 0, PI * 2); g.fill();
    g.fillStyle = '#fff'; g.fillText(n, x, 262);
  });
  g.fillStyle = '#9ad1ff'; g.font = '500 30px Fredoka, sans-serif';
  g.fillText('Drinks: Cola  -  Lemon Fizz  -  Orange Pop', 512, 302);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildRestaurant(ctx) {
  const { scene, collision, atlas, renderer } = ctx;
  const A = Assets;
  const B = new GeoBuilder(collision);                                // colour boxes + models
  const BR = new GeoBuilder(collision, A.texSize('brick'));           // brick outside walls
  const BW = new GeoBuilder(null, A.texSize('woodfloor'));            // dining floor
  const BC = new GeoBuilder(null, A.texSize('concrete'));             // dock floor
  const R = new GeoBuilder();                                         // roof
  const G = new GeoBuilder();                                         // window glass
  const solid = { solid: true }, wall = { cam: true };
  const H = BUILDING.wallH;

  // ---- floor ----
  B.box(0, 0, 0, 36, 0.12, 32, 0xd9d2c3, solid);
  BW.quad(-17.8, -15.8, 17.8, -5.2, 0.121, 0xf0dcc4);
  for (let x = -17.8, i = 0; x < 17.8; x += 1.5, i++) {
    for (let z = -5.2, j = 0; z < 5.85; z += 1.5, j++) {
      B.quad(x, z, Math.min(x + 1.5, 17.8), Math.min(z + 1.5, 5.85), 0.122, (i + j) % 2 ? 0xf2efe8 : 0xd6dde3);
    }
  }
  B.quad(-17.8, 6.15, -9.15, 15.8, 0.121, 0x48618a);
  BC.quad(-8.85, 6.15, 17.8, 15.8, 0.121, 0xc4c2bb);
  for (let x = -1.6; x < 6; x += 1.2) B.quad(x, 13.2, x + 0.6, 15.6, 0.124, 0xf2c330);

  // ---- outer walls (textured brick outside, cream inside) ----
  const north = [{ a: -2, b: 2, y0: 0, y1: 3 }, { a: -15.5, b: -9, y0: 1, y1: 3.4 }, { a: -7, b: -3.4, y0: 1, y1: 3.4 },
                 { a: 3.4, b: 7, y0: 1, y1: 3.4 }, { a: 9, b: 15.5, y0: 1, y1: 3.4 }];
  const south = [{ a: -2, b: 6, y0: 0, y1: 4.2 }, { a: 12, b: 13.6, y0: 0, y1: 2.6 }];
  const west = [{ a: -3.6, b: -1.4, y0: 1.0, y1: 2.4 }, { a: -14, b: -8.5, y0: 1, y1: 3.4 }];
  const east = [{ a: -14, b: -8.5, y0: 1, y1: 3.4 }];
  const brick = 0xffffff;
  wallX(BR, -18.2, 18.2, -16.1, 0.2, H, brick, north, wall);   wallX(B, -17.9, 17.9, -15.9, 0.2, H, CREAM, north);
  wallX(BR, -18.2, 18.2, 16.1, 0.2, H, brick, south, wall);    wallX(B, -17.9, 17.9, 15.9, 0.2, H, 0xd8d2c6, south);
  wallZ(BR, -16, 16, -18.1, 0.2, H, brick, west, wall);        wallZ(B, -15.8, 15.8, -17.9, 0.2, H, CREAM, west);
  wallZ(BR, -16, 16, 18.1, 0.2, H, brick, east, wall);         wallZ(B, -15.8, 15.8, 17.9, 0.2, H, CREAM, east);
  panesX(G, north, -16.0); panesZ(G, west, -18.0); panesZ(G, east, 18.0);
  for (const [x, z, w, d] of [[0, -16.25, 36.6, 0.12], [0, 16.25, 36.6, 0.12], [-18.25, 0, 0.12, 32.6], [18.25, 0, 0.12, 32.6]]) B.box(x, 4.7, z, w, 0.3, d, TRIM);
  for (const [x0, x1] of [[-18.3, -15.5], [-9, -7], [-3.4, -2], [2, 3.4], [7, 9], [15.5, 18.3]]) B.box((x0 + x1) / 2, 0, -16.25, x1 - x0, 0.6, 0.12, BRICK_DARK);
  for (const [x0, x1] of [[-15.5, -9], [-7, -3.4], [3.4, 7], [9, 15.5]]) B.box((x0 + x1) / 2, 0.92, -16.28, x1 - x0 + 0.2, 0.1, 0.25, TRIM);
  B.box(-2.1, 0, -16.1, 0.2, 3.1, 0.5, TRIM); B.box(2.1, 0, -16.1, 0.2, 3.1, 0.5, TRIM); B.box(0, 3, -16.1, 4.4, 0.2, 0.5, TRIM);
  B.box(2, 3.7, 16.2, 8.2, 0.5, 0.35, 0x9aa3ab);
  B.box(-2.15, 0, 16.2, 0.3, 4.2, 0.4, 0xf2c330); B.box(6.15, 0, 16.2, 0.3, 4.2, 0.4, 0xf2c330);
  B.box(12.8, 0, 16.6, 2.2, 0.15, 1.2, 0xbdb6a8, solid);
  for (let x = -16, i = 0; x < 16; x += 1, i++) B.box(x + 0.5, 3.45, -16.85, 1, 0.12, 1.3, i % 2 ? 0xfff1d8 : 0xd23b2a, { shade: false });
  B.box(-18.35, 0.9, -2.5, 0.5, 0.12, 2.6, TRIM); B.box(-18.35, 2.4, -2.5, 0.5, 0.15, 2.6, TRIM);
  B.box(-19.0, 2.9, -2.5, 1.8, 0.12, 3.6, 0xd23b2a);

  // ---- interior walls ----
  wallX(B, -17.8, 17.8, 6.0, 0.3, H, CREAM, [{ a: -14, b: -12.4, y0: 0, y1: 2.6 }, { a: 10, b: 12.4, y0: 0, y1: 2.6 }], wall);
  wallZ(B, 6.15, 15.8, -9.0, 0.3, H, 0xe2d6bf, [], wall);
  B.box(0, 0.12, 5.83, 35.4, 1.0, 0.04, 0xdfe6ea);               // kitchen tile splash-back

  // ---- counter, tills, display case ----
  B.box(-4.4, 0, -5.5, 26.8, 0.98, 1.0, 0xd8452f, solid);
  B.box(-4.4, 0.98, -5.5, 27.0, 0.08, 1.15, 0x7a4b2a);
  B.box(-4.4, 0.2, -6.03, 26.8, 0.1, 0.05, 0xffe0a0);
  B.box(14.2, 0, -5.5, 7.2, 0.8, 1.0, 0x7a4b2a, solid);
  B.box(14.2, 0.8, -5.5, 7.2, 0.3, 1.0, 0xcfe8f3);
  for (let i = 0; i < 6; i++) B.box(11.4 + i * 1.1, 0.84, -5.5, 0.5, 0.12, 0.5, [0xe7a94a, 0xf6c945, 0xd8402e][i % 3]);  // treats in the case
  for (const t of [SPOTS.tills[0], SPOTS.tills[1]]) B.addGeo(A.geo('till'), t.x, 1.06, -5.45, 0);
  B.box(7.4, 1.06, -5.5, 2.2, 0.04, 0.9, 0xf3c237);
  B.box(-17.35, 0, -2.5, 0.9, 1.0, 3.0, 0xd8452f, solid); B.box(-17.35, 1.0, -2.5, 1.0, 0.06, 3.1, 0x7a4b2a);
  B.addGeo(A.geo('till'), -17.25, 1.06, -3.3, PI / 2);
  for (const z of [-9, -11, -13]) { B.box(-5.6, 0.12, z, 0.1, 0.9, 0.1, 0x9aa1a8); B.box(-3.4, 0.12, z, 0.1, 0.9, 0.1, 0x9aa1a8); }
  B.box(-5.6, 0.9, -11, 0.06, 0.06, 4.0, 0xd23b2a); B.box(-3.4, 0.9, -11, 0.06, 0.06, 4.0, 0xd23b2a);

  // ---- dining room ----
  for (const [x, z] of ctx.tables) {
    B.addGeo(A.geo('dining_set'), x, 0.12, z, 0);
    collision.add(x - 0.65, z - 0.65, x + 0.65, z + 0.65, 0, 0.82);
  }
  for (const [x, z, s, col] of [[-17.75, -6.6, 1, 0xf2c94c], [17.75, -15, -1, 0x6fb35a], [-17.75, -15, 1, 0xd8402e], [17.75, -6.6, -1, 0xf08a24]]) {
    B.box(x, 1.6, z, 0.06, 1.0, 1.0, 0x6b4223); B.box(x + s * 0.04, 1.7, z, 0.04, 0.8, 0.8, col);
    B.box(x + s * 0.06, 1.95, z, 0.03, 0.3, 0.3, 0xfff3d6);
  }
  B.addGeo(A.geo('bin'), 16.9, 0.12, -15.0, 0, { solid: true });
  B.addGeo(A.geo('furn_plant'), -17.2, 0.12, -15.2, 0, { solid: true });
  B.addGeo(A.geo('furn_plant'), 3.0, 0.12, -15.2, 0, { solid: true });

  // ---- kitchen (Blender models) ----
  B.addGeo(A.geo('prep_table'), -1, 0.12, 0.3, PI, { solid: true });
  for (const o of SPOTS.ovens) B.addGeo(A.geo('oven'), o.x, 0.12, 5.2, PI, { solid: true });
  B.box(-3.75, 2.2, 5.3, 9.6, 0.5, 1.0, 0x8d949b);   // extractor hood over the ovens
  B.box(-3.75, 2.7, 5.6, 1.0, 2.3, 0.6, 0x8d949b);
  B.addGeo(A.geo('warm_rack'), 3.6, 0.12, 5.1, PI, { solid: true });
  B.box(5.6, 0.12, 5.15, 1.3, 2.4, 1.2, 0xd8dde0, solid);
  B.addGeo(A.geo('box_table'), 8.3, 0.12, 0.75, PI, { solid: true });
  B.addGeo(A.geo('box_stack'), 12.0, 0.12, 0.7, 0, { solid: true });
  B.addGeo(A.geo('drink_cooler'), 13.1, 0.12, 0.6, PI, { solid: true });
  B.addGeo(A.geo('delivery_shelf'), 15.4, 0.12, 5.3, PI, { solid: true });
  B.addGeo(A.geo('fridge_tall'), 17.4, 0.12, -2.5, -PI / 2, { solid: true });
  B.box(-17.4, 0.12, 2.5, 0.8, 0.9, 2.6, STEEL, solid);
  B.box(-17.4, 0.98, 2.5, 0.6, 0.04, 1.2, 0x7fa9c9);
  B.addGeo(A.geo('bin'), -16.9, 0.12, 4.8, 0, { solid: true });

  // ---- manager office (furniture models) ----
  B.addGeo(A.geo('furn_desk'), -13.5, 0.12, 12.2, 0, { solid: true });
  B.addGeo(A.geo('furn_chair'), -13.5, 0.12, 13.3, PI);
  B.addGeo(A.geo('furn_bookshelf'), -17.4, 0.12, 9.5, PI / 2, { solid: true });
  B.addGeo(A.geo('furn_plant'), -9.8, 0.12, 15.2, 0, { solid: true });
  B.addGeo(A.geo('furn_sofa'), -15.8, 0.12, 15.2, PI, { solid: true });
  B.addGeo(A.geo('furn_rug'), -13.5, 0.122, 10.2, 0);

  // ---- supply dock: crate stands per ingredient (the crates themselves are dynamic) ----
  ctx.crateSpots = STOCK_ITEMS.map((k, i) => ({ k, x: -7.4 + i * 2.05, z: 7.1 }));
  for (const s of ctx.crateSpots) { B.box(s.x, 0.12, s.z, 1.7, 0.12, 1.4, 0x8a6a40); collision.add(s.x - 0.85, s.z - 0.7, s.x + 0.85, s.z + 0.7, 0, 2.0, 0); }
  B.addGeo(A.geo('crate'), 15.5, 0.12, 14.6, 0.3, { tint: 0xd9b98a, solid: true });
  B.addGeo(A.geo('crate'), 16.6, 0.12, 14.8, -0.2, { tint: 0xd9b98a, solid: true });
  B.addGeo(A.geo('crate'), 16.0, 0.72, 14.7, 0.1, { tint: 0xc9a97a });

  // ---- job clock-in kiosks (model, panel recoloured per job) ----
  ctx.boardHits = [];
  for (const job of JOB_ORDER) {
    const b = SPOTS.boards[job];
    const col = job === 'cook' ? 0xe0ddd2 : JOBS[job].color;
    B.addGeo(A.recolor('kiosk', 0xff00ff, col), b.x, 0.12, b.z, 0, { solid: true, pad: 0.25 });
    const uv = atlas.draw(JOBS[job].name.toUpperCase(), { fg: job === 'cook' ? '#333' : '#fff' });
    atlas.quad(uv, b.x, 1.62, b.z + 0.07, 0.85, 0.22, 0);
    atlas.quad(uv, b.x, 1.62, b.z - 0.07, 0.85, 0.22, PI);
    const sub = atlas.draw('CLOCK IN', { fg: job === 'cook' ? '#555' : '#ffffffcc', font: 600 });
    atlas.quad(sub, b.x, 1.48, b.z + 0.07, 0.6, 0.12, 0);
    atlas.quad(sub, b.x, 1.48, b.z - 0.07, 0.6, 0.12, PI);
    ctx.boardHits.push({ job, x: b.x, y: 1.7, z: b.z });
  }
  atlas.quad(atlas.draw('MANAGER', { bg: '#2b2e3b', fg: '#ffd66b' }), -13.2, 2.75, 5.84, 1.4, 0.35, PI);
  atlas.quad(atlas.draw('SUPPLY DOCK', { bg: '#4d8f3e', fg: '#fff' }), 11.2, 2.75, 5.84, 1.6, 0.4, PI);
  atlas.quad(atlas.draw('DRIVE-THRU', { bg: '#d23b2a', fg: '#fff' }), -19.95, 3.05, -2.5, 2.2, 0.55, -PI / 2);
  atlas.quad(atlas.draw('PICKUP', { bg: '#f3c237', fg: '#5a3a00' }), 7.4, 1.12, -6.02, 1.4, 0.35, PI);
  atlas.quad(atlas.draw('DELIVERIES', { bg: '#2f74d0', fg: '#fff' }), 15.4, 2.2, 4.68, 2.0, 0.42, PI);
  atlas.quad(atlas.draw('WARM RACK', { bg: '#555b61', fg: '#ffd66b' }), 3.6, 2.4, 4.42, 1.6, 0.35, PI);
  for (const s of ctx.crateSpots) atlas.quad(atlas.draw(STOCK_INFO[s.k].name.toUpperCase(), { bg: '#3a3d44', fg: STOCK_INFO[s.k].color }), s.x, 0.25, s.z - 0.72, 1.4, 0.32, PI);

  // ---- roof ----
  R.box(0, H, 0, 36.6, 0.35, 32.6, 0x6b6e75, { top: 0x7d8088 });
  for (const [x, z, w, d] of [[0, -16.15, 36.6, 0.3], [0, 16.15, 36.6, 0.3], [-18.15, 0, 0.3, 32.6], [18.15, 0, 0.3, 32.6]]) R.box(x, H + 0.35, z, w, 0.45, d, TRIM);
  R.box(-8, H + 0.35, 4, 3, 1.2, 2.2, 0xb8bec4); R.box(6, H + 0.35, 9, 2.2, 1.0, 2.2, 0xb8bec4); R.box(-3.75, H + 0.35, 5.6, 1.0, 1.8, 0.6, 0x8d949b);

  const shell = B.mesh(ctx.matWorld, scene, { cast: true });
  const bricks = BR.mesh(ctx.mats.brick, scene, { cast: true });
  BW.mesh(ctx.mats.wood, scene);
  BC.mesh(ctx.mats.concrete, scene);
  const roof = R.mesh(ctx.matWorld, scene, { cast: true });
  const glass = G.mesh(ctx.matGlass, scene);
  glass.renderOrder = 2;

  const logo = logoTexture();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), new THREE.MeshBasicMaterial({ map: logo, transparent: true }));
  sign.position.set(0, 4.35, -16.33); sign.rotation.y = PI;
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.0), new THREE.MeshBasicMaterial({ map: menuTexture() }));
  // hangs over the display case, so it never blocks the cashiers' view
  menu.position.set(14.2, 3.0, -5.6); menu.rotation.y = PI;
  const menuBack = new THREE.Mesh(new THREE.BoxGeometry(6.6, 2.2, 0.12), new THREE.MeshLambertMaterial({ color: 0x2d2a28 }));
  menuBack.position.set(14.2, 3.0, -5.52);
  scene.add(sign, menu, menuBack);

  // pendant lamps glow at night
  const L = new GeoBuilder();
  for (const [x, z] of ctx.tables) L.box(x, 3.0, z, 0.5, 0.3, 0.5, 0xffffff);
  L.mesh(renderer.glowMaterial(0xe8e2cf, 0xfff0b8, { vertexColors: true }), scene, { receive: false });
  const cords = new GeoBuilder();
  for (const [x, z] of ctx.tables) cords.box(x, 3.3, z, 0.03, 1.7, 0.03, 0x333333);
  cords.mesh(ctx.matWorld, scene, { receive: false });

  ctx.tubs = [['dough', -4.4], ['sauce', -3.4], ['cheese', -2.4], ['pepperoni', 0.0], ['veggies', 1.0], ['pineapple', 2.0]].map(([k, x]) => ({ k, x, y: 1.1, z: 0.75 }));
  return { shell, bricks, roof, glass, sign, logo };
}
