// State-driven props in the restaurant: pizzas on the prep table, in the ovens, on the warm rack, boxes on
// the boxing table / pickup tray / delivery shelf, stock crates in the dock, and the three screens
// (order screen for cooks, stock board, delivery board). Everything is instanced and rebuilt only when
// the shared game state changes; oven colours/lights animate every frame.
import * as THREE from 'three';
import { GeoBuilder, canvasBoard } from '../render/geo.js';
import { Assets } from '../render/assets.js';
import { SPOTS } from '../../shared/map.js';
import { PIZZAS, DRINKS, STOCK_ITEMS, STOCK_INFO, STOCK, T } from '../../shared/data.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const TOP_COL = { pepperoni: 0xa8231f, veggies: 0x3f9a34, pineapple: 0xf4dc4a };
const TOP_OFFS = [[0.16, 0.08], [-0.14, 0.14], [0.02, -0.17], [-0.18, -0.08], [0.2, -0.12], [0, 0.02]];
const PIZZA_TOP = { cheese: null, pepperoni: 'pepperoni', veggie: 'veggies', hawaiian: 'pineapple' };

function inst(scene, geo, mat, n) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.count = 0; m.frustumCulled = false;
  m.setColorAt(0, _c.set(0xffffff));
  scene.add(m);
  return m;
}

export class Dynamic {
  constructor(ctx) {
    const { scene, matWorld } = ctx;
    this.ctx = ctx;
    const plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.base = inst(scene, new THREE.CylinderGeometry(0.42, 0.42, 0.05, 10), plain, 24);
    this.layer = inst(scene, new THREE.CylinderGeometry(0.36, 0.36, 0.02, 10), plain, 48);
    this.tops = inst(scene, new THREE.BoxGeometry(0.11, 0.03, 0.11), plain, 160);
    const cb = new GeoBuilder(); cb.box(0, 0, 0, 0.62, 0.1, 0.62, 0xe3c493, { shade: false }); cb.box(0, 0.1, 0, 0.3, 0.004, 0.3, 0xd2422f, { shade: false });
    this.closed = inst(scene, Assets.geo('pizza_box') || cb.toGeometry(), matWorld, 40);
    const ob = new GeoBuilder(); ob.box(0, 0, 0, 0.62, 0.07, 0.62, 0xe3c493, { shade: false }); ob.box(0, 0.07, -0.31, 0.62, 0.6, 0.02, 0xd8b783, { shade: false });
    this.open = inst(scene, Assets.geo('pizza_box_open') || ob.toGeometry(), matWorld, 4);
    this.cans = inst(scene, new THREE.CylinderGeometry(0.06, 0.06, 0.17, 8), plain, 8);
    const cr = new GeoBuilder(); cr.box(0, 0, 0, 0.78, 0.6, 0.78, 0xffffff, { shade: false }); cr.box(0, 0.24, 0, 0.8, 0.1, 0.8, 0xcfcfcf, { shade: false });
    this.crates = inst(scene, Assets.geo('crate') || cr.toGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), 8 * 6 + 2);
    this.all = [this.base, this.layer, this.tops, this.closed, this.open, this.cans, this.crates];

    // oven status lights
    this.lights = SPOTS.ovens.map((o) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.04), new THREE.MeshBasicMaterial({ color: 0x333333 }));
      m.position.set(o.x + 0.72, 1.79, 4.53); scene.add(m); return m;
    });
    // smoke puffs for burnt pizzas
    this.smoke = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), new THREE.MeshLambertMaterial({ color: 0x555555, transparent: true, opacity: 0.6 }), 12);
    this.smoke.count = 0; this.smoke.frustumCulled = false; scene.add(this.smoke);

    // screens
    this.orderBoard = canvasBoard(3.2, 1.3, 640, 260);
    this.orderBoard.mesh.position.set(-1, 3.0, 1.12); this.orderBoard.mesh.rotation.y = Math.PI;
    const hang = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.45, 0.08), new THREE.MeshLambertMaterial({ color: 0x2a2d33 }));
    hang.position.set(-1, 3.0, 1.17);
    this.stockBoard = canvasBoard(2.4, 1.3, 480, 260);
    this.stockBoard.mesh.position.set(-10.8, 2.7, 5.83); this.stockBoard.mesh.rotation.y = Math.PI;
    const stock2 = new THREE.Mesh(this.stockBoard.mesh.geometry, this.stockBoard.mesh.material);
    stock2.position.set(-3, 2.7, 6.17);
    this.deliveryBoard = canvasBoard(2.6, 1.1, 520, 220);
    this.deliveryBoard.mesh.position.set(15.4, 3.1, 5.83); this.deliveryBoard.mesh.rotation.y = Math.PI;
    scene.add(this.orderBoard.mesh, hang, this.stockBoard.mesh, stock2, this.deliveryBoard.mesh);
    this.sig = {};
    this.ovenIdx = [];
  }

  _put(mesh, x, y, z, color, yaw = 0, sx = 1, sy = 1, sz = 1) {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return -1;
    _q.setFromAxisAngle(UP, yaw); _p.set(x, y, z); _s.set(sx, sy, sz);
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    mesh.setColorAt(i, _c.setHex(color));
    mesh.count = i + 1;
    return i;
  }

  // A pizza at (x,y,z) made of the given layers. scale shrinks it (rack). Returns the base instance index.
  _pizza(x, y, z, layers, scale = 1, crust = 0xf1dcae) {
    const bi = this._put(this.base, x, y + 0.025 * scale, z, crust, 0, scale, 1, scale);
    let li = -1;
    if (layers.includes('sauce')) this._put(this.layer, x, y + 0.055, z, 0xd8402e, 0, scale, 1, scale);
    if (layers.includes('cheese')) li = this._put(this.layer, x, y + 0.068, z, 0xf6c945, 0, scale * 0.94, 1, scale * 0.94);
    const top = layers.find((l) => TOP_COL[l]);
    if (top) for (const [ox, oz] of TOP_OFFS) this._put(this.tops, x + ox * scale, y + 0.085, z + oz * scale, TOP_COL[top], ox * 3, scale, 1, scale);
    return { bi, li };
  }

  layersOf(p) { const t = PIZZA_TOP[p]; return ['dough', 'sauce', 'cheese'].concat(t ? [t] : []); }

  // Rebuild from the shared game state g.
  update(g) {
    for (const m of this.all) m.count = 0;
    // prep table
    g.prep.forEach(([layers], s) => { if (layers.length) this._pizza(SPOTS.cooks[s].x, 1.01, 0.05, layers); });
    // ovens
    this.ovenIdx = g.ovens.map((ov, i) => {
      if (!ov) return null;
      const o = SPOTS.ovens[i];
      return { ...this._pizza(o.x, 0.78, 4.47, this.layersOf(ov[1]), 0.9), s: ov[2] };
    });
    // warm rack
    g.rack.forEach(([, p], i) => this._pizza(3.6 + ((i % 4) - 1.5) * 0.56, 1.05, 4.75 + Math.floor(i / 4) * 0.6, this.layersOf(p), 0.62, 0xe0a24a));
    // boxing table
    const orderById = new Map(g.orders.map((o) => [o[0], o]));
    g.boxes.forEach(([f, oid, d], s) => {
      if (!f) return;
      const x = SPOTS.boxers[s].x, z = 0.6;
      this._put(this.open, x, 1.01, z, 0xffffff);
      const o = orderById.get(oid);
      if (o) this._pizza(x, 1.08, z + 0.02, this.layersOf(o[3]), 0.68, 0xe0a24a);
      if (d && o && o[4]) this._put(this.cans, x + 0.45, 1.095, z, parseInt(DRINKS[o[4]].color.slice(1), 16));
    });
    // pickup tray + delivery shelf
    g.pickup.forEach((id, i) => this._put(this.closed, 6.8 + (i % 3) * 0.62, 1.1 + Math.floor(i / 3) * 0.11, -5.5, 0xffffff));
    g.shelf.forEach((id, i) => {
      const tier = Math.floor(i / 6), k = i % 6;
      this._put(this.closed, 13.65 + k * 0.72, [0.69, 1.29, 1.89][Math.min(tier, 2)], 5.3, 0xffffff);
    });
    // stock crates in the dock (one crate per 10 units, up to 6)
    this.ctx.crateSpots?.forEach((sp) => {
      const n = Math.min(6, Math.ceil(g.stock[sp.k] / STOCK.perCrate));
      const col = parseInt(STOCK_INFO[sp.k].color.slice(1), 16);
      for (let i = 0; i < n; i++) this._put(this.crates, sp.x + ((i % 2) - 0.5) * 0.82, 0.24 + Math.floor(i / 2) * 0.62, sp.z + 0.0, col);
    });
    for (const m of this.all) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.drawBoards(g);
  }

  // Every frame: oven pizzas brown over time, lights show ready (green) or burning (red flashing).
  tick(now) {
    let smoke = 0;
    this.ovenIdx.forEach((ov, i) => {
      const light = this.lights[i].material.color;
      if (!ov) { light.setHex(0x333333); return; }
      const age = now - ov.s;
      const k = Math.min(1, age / T.ovenReady);
      const burnt = age >= T.ovenBurn, warn = age > T.ovenBurn - 4;
      _c.setHex(0xf1dcae).lerp(new THREE.Color(0xd99a3e), k);
      if (age > T.ovenReady) _c.lerp(new THREE.Color(0x2e221b), Math.min(1, (age - T.ovenReady - 4) / (T.ovenBurn - T.ovenReady - 4)) * (age > T.ovenReady + 4 ? 1 : 0));
      if (ov.bi >= 0) { this.base.setColorAt(ov.bi, _c); this.base.instanceColor.needsUpdate = true; }
      if (ov.li >= 0) {
        const cc = new THREE.Color(0xf6c945).lerp(new THREE.Color(0xe8a93a), k);
        if (burnt) cc.setHex(0x3a2a1c);
        this.layer.setColorAt(ov.li, cc); this.layer.instanceColor.needsUpdate = true;
      }
      if (age < T.ovenReady) light.setHex(0xff9a2e);
      else if (burnt) light.setHex(Math.floor(now * 4) % 2 ? 0xff2a2a : 0x551010);
      else if (warn) light.setHex(Math.floor(now * 6) % 2 ? 0xffd42a : 0x2aff6a);
      else light.setHex(0x2aff6a);
      if (burnt) {
        for (let j = 0; j < 3 && smoke < 12; j++) {
          const ph = (now * 0.6 + j / 3) % 1;
          _q.identity(); _p.set(SPOTS.ovens[i].x + Math.sin(ph * 6 + j) * 0.2, 1.0 + ph * 1.6, 4.3); const sc = 0.6 + ph;
          _s.set(sc, sc, sc);
          this.smoke.setMatrixAt(smoke++, _m.compose(_p, _q, _s));
        }
      }
    });
    this.smoke.count = smoke;
    if (smoke) this.smoke.instanceMatrix.needsUpdate = true;
  }

  drawBoards(g) {
    const orders = g.orders;
    const sigO = JSON.stringify(orders.map((o) => [o[0], o[6]]));
    if (sigO !== this.sig.o) {
      this.sig.o = sigO;
      const { ctx: c, tex } = this.orderBoard;
      c.fillStyle = '#1b1d22'; c.fillRect(0, 0, 640, 260);
      c.fillStyle = '#ffd66b'; c.font = '700 30px Fredoka, sans-serif'; c.textAlign = 'left'; c.fillText('ORDERS', 18, 36);
      const list = orders.filter((o) => o[6] === 'cook' || o[6] === 'oven').slice(0, 8);
      c.font = '600 22px Fredoka, sans-serif'; c.fillStyle = '#9aa3ad'; c.textAlign = 'right';
      c.fillText(`${orders.filter((o) => o[6] === 'cook').length} to make`, 622, 36);
      list.forEach((o, i) => {
        const x = 14 + (i % 2) * 312, y = 52 + Math.floor(i / 2) * 51;
        c.fillStyle = o[6] === 'oven' ? '#3a2f1f' : '#2c3038'; c.beginPath(); c.roundRect(x, y, 300, 44, 8); c.fill();
        c.fillStyle = o[6] === 'oven' ? '#ff9a2e' : '#ffd66b'; c.textAlign = 'left'; c.font = '700 22px Fredoka, sans-serif';
        c.fillText(`#${o[1]}`, x + 10, y + 30);
        c.fillStyle = '#fff'; c.font = '600 22px Fredoka, sans-serif';
        c.fillText(PIZZAS[o[3]].name.toUpperCase(), x + 66, y + 30);
        c.fillStyle = o[6] === 'oven' ? '#ff9a2e' : (o[2] === 'delivery' ? '#7fb7ff' : '#9fe0a0'); c.textAlign = 'right'; c.font = '600 18px Fredoka, sans-serif';
        c.fillText(o[6] === 'oven' ? 'IN OVEN' : o[2] === 'delivery' ? o[5] : o[2] === 'drive' ? 'DRIVE' : 'TABLE', x + 290, y + 29);
      });
      if (!list.length) { c.fillStyle = '#6f7782'; c.textAlign = 'center'; c.font = '600 26px Fredoka, sans-serif'; c.fillText('No pizzas to make right now', 320, 150); }
      tex.needsUpdate = true;
    }
    const sigS = JSON.stringify(g.stock);
    if (sigS !== this.sig.s) {
      this.sig.s = sigS;
      const { ctx: c, tex } = this.stockBoard;
      c.fillStyle = '#1b1d22'; c.fillRect(0, 0, 480, 260);
      c.fillStyle = '#9fe0a0'; c.font = '700 26px Fredoka, sans-serif'; c.textAlign = 'left'; c.fillText('STOCK', 16, 32);
      STOCK_ITEMS.forEach((k, i) => {
        const x = 16 + (i % 2) * 232, y = 48 + Math.floor(i / 2) * 52, v = g.stock[k];
        c.fillStyle = '#c9ced6'; c.font = '600 19px Fredoka, sans-serif'; c.fillText(STOCK_INFO[k].name, x, y + 16);
        c.fillStyle = '#2c3038'; c.fillRect(x, y + 24, 200, 14);
        c.fillStyle = v <= 0 ? '#ff4040' : v < STOCK.lowAt ? '#ff8a3a' : v < 20 ? '#f2c94c' : '#58c46a';
        c.fillRect(x, y + 24, 200 * Math.min(1, v / STOCK.max), 14);
        c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(String(v), x + 200, y + 16); c.textAlign = 'left';
      });
      tex.needsUpdate = true;
    }
    const sigD = JSON.stringify(g.shelf) + orders.filter((o) => o[6] === 'out').length;
    if (sigD !== this.sig.d) {
      this.sig.d = sigD;
      const { ctx: c, tex } = this.deliveryBoard;
      const byId = new Map(orders.map((o) => [o[0], o]));
      c.fillStyle = '#16263d'; c.fillRect(0, 0, 520, 220);
      c.fillStyle = '#7fb7ff'; c.font = '700 26px Fredoka, sans-serif'; c.textAlign = 'left'; c.fillText('READY TO DELIVER', 16, 32);
      g.shelf.slice(0, 8).forEach((id, i) => {
        const o = byId.get(id); if (!o) return;
        const x = 16 + (i % 4) * 124, y = 50 + Math.floor(i / 4) * 66;
        c.fillStyle = '#24426a'; c.beginPath(); c.roundRect(x, y, 114, 58, 8); c.fill();
        c.fillStyle = '#fff'; c.font = '700 28px Fredoka, sans-serif'; c.textAlign = 'center'; c.fillText(o[5], x + 57, y + 32);
        c.fillStyle = '#9fc4ff'; c.font = '500 15px Fredoka, sans-serif'; c.fillText(`#${o[1]}`, x + 57, y + 51);
      });
      if (!g.shelf.length) { c.fillStyle = '#5f7a9e'; c.textAlign = 'center'; c.font = '600 22px Fredoka, sans-serif'; c.fillText('Nothing on the shelf', 260, 120); }
      c.fillStyle = '#9fc4ff'; c.textAlign = 'right'; c.font = '600 18px Fredoka, sans-serif';
      c.fillText(`${orders.filter((o) => o[6] === 'out').length} out on the road`, 504, 32);
      tex.needsUpdate = true;
    }
  }
}
