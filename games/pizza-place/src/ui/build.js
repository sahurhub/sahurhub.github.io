// Build mode: decorate your house. Pick an item from the bar, move the see-through preview with the
// mouse (it snaps to a half-metre grid), R to rotate, click to buy and place it. Click a placed item to
// move, rotate or sell it (full refund). The server checks money, space and the house bounds.
import * as THREE from 'three';
import { FURNITURE, FURNITURE_LIST, GRID, HOUSE_INNER } from '../../shared/data.js';
import { HOUSE_BY_ID, toLocal, near, RANGE } from '../../shared/map.js';
import { Sim } from '../../shared/sim.js';
import { furnitureGeometry, itemMatrix, FLOOR_Y } from '../world/furniture.js';
import { fmt } from './hud.js';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class BuildMode {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.k = null; this.r = 0; this.sel = -1; this.moving = -1;
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR_Y);
    this.okMat = new THREE.MeshBasicMaterial({ color: 0x6ee87a, transparent: true, opacity: 0.55, depthWrite: false });
    this.badMat = new THREE.MeshBasicMaterial({ color: 0xff5a4e, transparent: true, opacity: 0.55, depthWrite: false });
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.okMat);
    this.ghost.visible = false; this.ghost.matrixAutoUpdate = false; this.ghost.renderOrder = 3;
    this.selBox = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 1), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.6, depthWrite: false }));
    this.selBox.visible = false;
    game.renderer.scene.add(this.ghost, this.selBox);
    this.bar = document.createElement('div');
    this.bar.className = 'buildbar'; this.bar.hidden = true;
    document.getElementById('hud').appendChild(this.bar);
    this.bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      game.audio.play('click');
      const a = b.dataset.a, v = b.dataset.v;
      if (a === 'pick') { this.k = v; this.r = 0; this.sel = -1; this.moving = -1; this.renderBar(); }
      if (a === 'exit') this.exit();
      if (a === 'rot') this.rotate();
      if (a === 'move' && this.sel >= 0) { const it = this.items()[this.sel]; this.moving = this.sel; this.k = it[0]; this.r = it[3]; game.world.houses.hideItem(this.house.id, this.sel); this.renderBar(); }
      if (a === 'sell' && this.sel >= 0) { game.net.send({ t: 'house', op: 'sell', i: this.sel }); this.sel = -1; game.audio.play('coin'); this.renderBar(); }
      if (a === 'cancel') this.cancel();
    });
  }

  items() { return this.game.me.house.items; }

  toggle() { this.active ? this.exit() : this.enter(); }

  enter() {
    const G = this.game, me = G.me;
    if (!me.house.owned) return G.hud.toast('Buy a house first (H).', 'err');
    if (!me.plot) return G.hud.toast('Move into a house first (H).', 'err');
    const h = HOUSE_BY_ID[me.plot];
    if (!near(G.player, h, RANGE.house) || G.myVehicle) return G.hud.toast('Go inside your house to build.', 'err');
    this.house = h; this.active = true; this.k = null; this.sel = -1; this.moving = -1;
    this.grid = this.makeGrid(h); G.renderer.scene.add(this.grid);
    this.saved = { pitch: G.camera.pitch, want: G.camera.want };
    G.camera.pitch = 1.0; G.camera.want = 15;
    this.bar.hidden = false;
    this.renderBar();
    G.hud.toast('Build mode: pick an item, click to place, R to rotate, Esc to finish.', 'info', 3500);
  }

  exit() {
    const G = this.game;
    if (!this.active) return;
    this.cancel();
    this.active = false; this.bar.hidden = true; this.ghost.visible = false; this.selBox.visible = false;
    if (this.grid) { G.renderer.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid = null; }
    G.camera.pitch = this.saved.pitch; G.camera.want = this.saved.want;
  }

  cancel() {
    if (this.moving >= 0) this.game.world.houses.hideItem(null);
    this.k = null; this.moving = -1; this.sel = -1;
    if (this.active) this.renderBar();
  }

  rotate() {
    if (this.k) { this.r = (this.r + 1) & 3; return; }
    if (this.sel >= 0) {
      const it = this.items()[this.sel];
      this.game.net.send({ t: 'house', op: 'move', i: this.sel, x: it[1], z: it[2], r: (it[3] + 1) & 3 });
    }
  }

  makeGrid(h) {
    const pts = [];
    const X = HOUSE_INNER.x, Z = HOUSE_INNER.z, y = FLOOR_Y + 0.01;
    for (let x = -X; x <= X + 1e-6; x += GRID) pts.push(x, y, -Z, x, y, Z);
    for (let z = -Z; z <= Z + 1e-6; z += GRID) pts.push(-X, y, z, X, y, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    lines.position.set(h.x, 0, h.z); lines.rotation.y = h.face;
    return lines;
  }

  renderBar() {
    const me = this.game.me;
    const selItem = this.sel >= 0 ? this.items()[this.sel] : null;
    const actions = this.k
      ? `<div class="bb-act"><b>${FURNITURE[this.k].name}</b> <button class="btn tiny" data-a="rot">Rotate (R)</button><button class="btn tiny" data-a="cancel">Cancel</button></div>`
      : selItem
        ? `<div class="bb-act"><b>${FURNITURE[selItem[0]].name}</b> <button class="btn tiny" data-a="move">Move</button><button class="btn tiny" data-a="rot">Rotate (R)</button><button class="btn tiny warn" data-a="sell">Sell +${fmt(FURNITURE[selItem[0]].price)}</button></div>`
        : `<div class="bb-act">Pick something to place, or click an item in your house.</div>`;
    this.bar.innerHTML = `<div class="bb-top">${actions}<span class="bb-money">${fmt(me.money)}</span><button class="btn tiny go" data-a="exit">Done (Esc)</button></div>
      <div class="bb-items">${FURNITURE_LIST.map((k) => {
        const F = FURNITURE[k];
        return `<button class="bb-item${this.k === k && this.moving < 0 ? ' sel' : ''}" data-a="pick" data-v="${k}" ${me.money >= F.price ? '' : 'disabled'}><i style="--c:${hex(F.parts[0][6])};--c2:${hex(F.parts[F.parts.length - 1][6])}"></i><span>${F.name}</span><b>${fmt(F.price)}</b></button>`;
      }).join('')}</div>`;
  }

  // Mouse position -> snapped spot in house-local space.
  pointer() {
    const G = this.game, inp = G.input;
    if (inp.mouseX == null) return null;
    const ndc = new THREE.Vector2((inp.mouseX / innerWidth) * 2 - 1, -(inp.mouseY / innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, G.renderer.camera);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, hit)) return null;
    return toLocal(this.house, hit.x, hit.z);
  }

  snap(k, r, lx, lz) {
    const [w, d] = FURNITURE[k].size;
    const fw = r & 1 ? d : w, fd = r & 1 ? w : d;
    const x = Math.round((lx - fw / 2) / GRID) * GRID + fw / 2, z = Math.round((lz - fd / 2) / GRID) * GRID + fd / 2;
    return { x, z };
  }

  update() {
    if (!this.active) return;
    const G = this.game, inp = G.input;
    if (inp.pressed('Escape') || inp.pressed('KeyB')) { inp.hit.delete('Escape'); this.exit(); return; }
    if (inp.pressed('KeyR')) this.rotate();
    if ((inp.pressed('Delete') || inp.pressed('KeyX')) && this.sel >= 0 && !this.k) { G.net.send({ t: 'house', op: 'sell', i: this.sel }); this.sel = -1; this.renderBar(); }
    const p = this.pointer();
    const items = this.items();
    if (this.k && p) {
      const s = this.snap(this.k, this.r, p.x, p.z);
      const why = Sim.prototype.placeProblem.call(null, items, this.k, s.x, s.z, this.r, this.moving);
      if (this.ghost.geometry !== furnitureGeometry(this.k)) this.ghost.geometry = furnitureGeometry(this.k);
      this.ghost.material = why ? this.badMat : this.okMat;
      this.ghost.matrix.copy(itemMatrix(this.house, s.x, s.z, this.r));
      this.ghost.matrixWorldNeedsUpdate = true;
      this.ghost.visible = true;
      for (const c of inp.clicks) {
        if (why) { G.hud.toast(why, 'err'); G.audio.play('error'); continue; }
        if (this.moving >= 0) {
          G.net.send({ t: 'house', op: 'move', i: this.moving, x: s.x, z: s.z, r: this.r });
          G.world.houses.hideItem(null); this.moving = -1; this.k = null; this.renderBar();
        } else {
          if (G.me.money < FURNITURE[this.k].price) { G.hud.toast('Not enough money.', 'err'); continue; }
          G.net.send({ t: 'house', op: 'place', k: this.k, x: s.x, z: s.z, r: this.r });
          G.audio.play('pop');
        }
      }
    } else {
      this.ghost.visible = false;
      if (p) for (const c of inp.clicks) {
        let found = -1;
        items.forEach((it, i) => { const R = Sim.rect(it[0], it[1], it[2], it[3]); if (p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1 && (found < 0 || !FURNITURE[it[0]].flat)) found = i; });
        this.sel = found; this.renderBar();
      }
    }
    const it = this.sel >= 0 && !this.k ? items[this.sel] : null;
    if (it) {
      const R = Sim.rect(it[0], it[1], it[2], it[3]);
      this.selBox.scale.set(R.x1 - R.x0 + 0.1, 1, R.z1 - R.z0 + 0.1);
      const m = itemMatrix(this.house, (R.x0 + R.x1) / 2, (R.z0 + R.z1) / 2, 0);
      this.selBox.position.setFromMatrixPosition(m); this.selBox.position.y = FLOOR_Y + 0.03;
      this.selBox.rotation.set(0, this.house.face, 0);
      this.selBox.visible = true;
    } else this.selBox.visible = false;
  }

  // Money or items changed on the server.
  refresh() { if (this.active) this.renderBar(); }
}
