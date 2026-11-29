// The twelve houses (A1-A3, B1-B6, C1-C3). They are delivery stops AND player homes.
// All house walls are one merged mesh (rebuilt when someone repaints); each roof is its own mesh so it
// can hide while you are inside or building.
import * as THREE from 'three';
import { GeoBuilder } from '../render/geo.js';
import { HOUSES, HOUSE_SIZE, toWorld } from '../../shared/map.js';
import { PAINTS } from '../../shared/data.js';
import { wallX, wallZ } from './restaurant.js';
import { FurnitureRenderer } from './furniture.js';
import { Assets } from '../render/assets.js';
import { yardDepth } from './town.js';

const DEFAULT_PAINT = [0, 2, 4, 1, 3, 5, 6, 0, 2, 5, 1, 3];
const ROOFS = [0xb9644a, 0x5f7690, 0x8c5a44, 0x6f8a5a];   // tints for the Poly Haven roof-tile detail map
const TRIM = 0xfaf6ee;

export class Houses {
  constructor(ctx) {
    this.ctx = ctx;
    this.paint = HOUSES.map((_, i) => DEFAULT_PAINT[i]);
    this.list = HOUSES.map((h) => [h.id, null, null, 0, []]);
    this.body = null;
    this.roofs = [];
    this.furniture = new FurnitureRenderer(ctx.scene, ctx.matWorld);
    this._static();
    this._rebuild(true);
  }

  // Glass, roofs, mailbox number labels: built once.
  _static() {
    const { scene, atlas, renderer } = this.ctx;
    const G = new GeoBuilder();
    const F = new GeoBuilder(null, Assets.texSize('woodfloor'));
    HOUSES.forEach((h, i) => {
      G.frame(h.x, h.z, h.face);
      for (const x of [-3.2, 3.2]) { G.box(x, 1.0, 4.85, 2.0, 1.2, 0.08, 0xffffff); G.box(x * 0.62, 1.0, -4.85, 2.0, 1.2, 0.08, 0xffffff); }
      for (const s of [-1, 1]) G.box(s * 5.85, 1.0, 0, 0.08, 1.2, 3.0, 0xffffff);
      F.frame(h.x, h.z, h.face);
      F.quad(-5.7, -4.7, 5.7, 4.7, 0.151, 0xfff2e2);
      const R = new GeoBuilder(null, Assets.texSize('roof'));
      R.frame(h.x, h.z, h.face);
      R.prism(0, HOUSE_SIZE.wallH, 0, 13.2, 2.3, 11.4, ROOFS[i % 4], { end: 0xf2ece0 });
      R.box(3.2, HOUSE_SIZE.wallH, -2.4, 0.8, 3.2, 0.8, 0xa86450);
      const roof = R.mesh(this.ctx.mats.roof, scene, { cast: true });
      this.roofs.push(roof);
      // mailbox number, readable from both sides of the path
      const yd = yardDepth(h);
      const mb = toWorld(h, 2.0, 5 + yd - 0.8);
      const uv = atlas.draw(h.id, { bg: '#ffffff', fg: '#2b2e3b', border: '#2b2e3b' });
      atlas.quad(uv, mb.x, 1.45, mb.z, 0.7, 0.35, h.face);
      const back = toWorld(h, 2.0, 5 + yd - 0.8);
      atlas.quad(uv, back.x, 1.45, back.z, 0.7, 0.35, h.face + Math.PI);
      // house number over the door
      const dw = toWorld(h, 0, 4.99);
      atlas.quad(uv, dw.x, 2.6, dw.z, 0.8, 0.4, h.face);
    });
    const glassMat = renderer.glowMaterial(0xbfe3f7, 0xffd27a, { extra: { transparent: true, opacity: 0.45, depthWrite: false } });
    const glass = new THREE.Mesh(G.toGeometry(), glassMat);
    glass.matrixAutoUpdate = false; glass.renderOrder = 2;
    scene.add(glass);
    F.mesh(this.ctx.mats.wood, scene);
  }

  _rebuild(first) {
    const B = new GeoBuilder(first ? this.ctx.collision : null);
    const solid = { solid: true }, wall = { cam: true };
    HOUSES.forEach((h, i) => {
      const paint = PAINTS[this.paint[i]] ?? PAINTS[0];
      const yd = yardDepth(h);
      B.frame(h.x, h.z, h.face);
      B.box(0, 0, 0, 12, 0.15, 10, 0xc8a06a, solid);
      const front = [{ a: -0.85, b: 0.85, y0: 0, y1: 2.45 }, { a: -4.2, b: -2.2, y0: 1, y1: 2.2 }, { a: 2.2, b: 4.2, y0: 1, y1: 2.2 }];
      const back = [{ a: -3, b: -1, y0: 1, y1: 2.2 }, { a: 1, b: 3, y0: 1, y1: 2.2 }];
      const side = [{ a: -1.5, b: 1.5, y0: 1, y1: 2.2 }];
      wallX(B, -6, 6, 4.85, 0.3, HOUSE_SIZE.wallH, paint, front, wall);
      wallX(B, -6, 6, -4.85, 0.3, HOUSE_SIZE.wallH, paint, back, wall);
      wallZ(B, -4.7, 4.7, -5.85, 0.3, HOUSE_SIZE.wallH, paint, side, wall);
      wallZ(B, -4.7, 4.7, 5.85, 0.3, HOUSE_SIZE.wallH, paint, side, wall);
      for (const [x, z, w, d] of [[0, 5.05, 12.3, 0.12], [0, -5.05, 12.3, 0.12], [-6.05, 0, 0.12, 10.2], [6.05, 0, 0.12, 10.2]]) B.box(x, 0, z, w, 0.35, d, 0x8e8478);
      B.box(-0.95, 0, 4.85, 0.12, 2.55, 0.42, TRIM); B.box(0.95, 0, 4.85, 0.12, 2.55, 0.42, TRIM); B.box(0, 2.45, 4.85, 2.0, 0.12, 0.42, TRIM);
      B.box(-1.0, 0, 4.4, 0.1, 2.4, 0.9, 0x6b4223);  // open door
      for (const x of [-3.2, 3.2]) B.box(x, 0.9, 5.05, 2.3, 0.1, 0.22, TRIM);
      B.box(0, 0, 5.75, 3.2, 0.18, 1.5, 0xbdb6a8, solid);
      B.box(-1.5, 0.18, 5.9, 0.15, 2.3, 0.15, TRIM); B.box(1.5, 0.18, 5.9, 0.15, 2.3, 0.15, TRIM);
      B.box(0, 2.48, 5.7, 3.4, 0.12, 1.8, TRIM);
      B.quad(-0.75, 6.5, 0.75, 5 + yd, 0.02, 0xd8d2c6);
      B.addGeo(Assets.geo('mailbox'), 2.0, 0, 5 + yd - 0.8, 0, { solid: first });
      for (const s of [-1, 1]) for (let z = 6.6; z < 5 + yd - 1.5; z += 3.2) B.box(s * 6.6, 0, z + 1.3, 0.6, 0.6, 2.6, 0x3f8a3c, solid);
      for (const s of [-1, 1]) B.box(s * 3.2, 0, 5.6, 2.0, 0.35, 0.6, 0x6b4a2b, { top: [0xe84a5f, 0xffd23f, 0x9b72cf][i % 3] });
    });
    if (this.body) { this.ctx.scene.remove(this.body); this.body.geometry.dispose(); }
    this.body = new THREE.Mesh(B.toGeometry(), this.ctx.matWorld);
    this.body.matrixAutoUpdate = false; this.body.receiveShadow = true; this.body.castShadow = true;
    this.ctx.scene.add(this.body);
  }

  // list from the server: [[id, ownerId, ownerName, paint, items]]
  set(list) {
    this.list = list;
    let changed = false;
    list.forEach(([id, owner, , paint], i) => {
      const want = owner != null ? paint : DEFAULT_PAINT[i];
      if (this.paint[i] !== want) { this.paint[i] = want; changed = true; }
    });
    if (changed) this._rebuild(false);
    this.furniture.setAll(list, this.hiddenItem);
  }

  hideItem(house, i) { this.hiddenItem = house ? { house, i } : null; this.furniture.setAll(this.list, this.hiddenItem); }

  // Which house (if any) a world point is inside.
  houseAt(x, z) {
    for (const h of HOUSES) {
      const dx = x - h.x, dz = z - h.z, c = Math.cos(h.face), s = Math.sin(h.face);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < 6.1 && Math.abs(lz) < 5.1) return h;
    }
    return null;
  }

  updateRoofs(x, z, forceHide) {
    const inside = this.houseAt(x, z);
    HOUSES.forEach((h, i) => { this.roofs[i].visible = !(inside === h || forceHide === h.id); });
  }
}
