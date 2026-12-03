// TURBO TOWN - Coin Rain (an admin abuse event) in Turbo City: coins fall from the sky onto
// the streets and the first driver through one gets it. The server decides where coins land,
// who got each one and pays it (server/lib/live-events.js); this file shows them, sends
// where you are while you drive the city alone, and asks for a coin when you touch it.
import * as THREE from 'three';
import { EV } from '../shared/events.js';
import { live } from './live.js';

const SEND_EVERY = 0.1; // seconds between position updates while driving the city alone

let shared = null;
function parts() {
  if (shared) return shared;
  const geo = new THREE.CylinderGeometry(0.75, 0.75, 0.2, 24);
  geo.rotateX(Math.PI / 2); // stand the coin up like a wheel
  const rim = new THREE.MeshToonMaterial({ color: '#d98a00', emissive: new THREE.Color('#5a3400') });
  const face = new THREE.MeshToonMaterial({ color: '#ffd23f', emissive: new THREE.Color('#7a5200') });
  // a tall soft beam so coins can be seen from down the street
  const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, 14, 8, 1, true);
  beamGeo.translate(0, 7, 0);
  const beam = new THREE.MeshBasicMaterial({ color: '#ffe680', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  shared = { geo, mats: [rim, face, face], beamGeo, beam };
  return shared;
}

export class CoinRain {
  constructor(app, net) {
    this.app = app; this.net = net;
    this.coins = new Map(); // id -> { id, x, z, big, y, ground, root, coin, fallT, pending }
    this.race = null;        // the Turbo City drive the coins belong to
    this.sendT = 0;
    if (!net) return;
    net.on('coins', (m) => this.onCoins(m));
    live.onChange(() => { if (this.race && live.on('coinRain')) this.net.send('coinSync'); });
  }

  // the Turbo City you are driving in right now (free roam alone, a party lobby or the public city)
  cityRace() {
    const g = this.app.game;
    const r = g && g.view === 'race' && g.race;
    return r && r.roam && g.map && g.map.id === 'turbo-city' && r.player ? r : null;
  }

  tick(dt) {
    if (!this.net) return;
    const race = this.cityRace();
    if (race !== this.race) {
      this.clear();
      this.race = race;
      if (race && live.on('coinRain')) this.net.send('coinSync');
    }
    if (!race) return;
    if (!live.on('coinRain')) { if (this.coins.size) this.clear(); return; }
    const k = race.player.kart;
    // alone in the city: tell the server where you are (a party lobby already does that)
    const inParty = this.app.online && this.app.online.mode === 'lobby';
    if (!inParty) {
      this.sendT += dt;
      if (this.sendT >= SEND_EVERY) { this.sendT = 0; this.net.send('p', { x: k.x, y: k.y, z: k.z, yaw: k.yaw, sp: k.speed, fl: 0 }); }
    }
    const t = performance.now() / 1000;
    const g = this.app.game;
    for (const c of this.coins.values()) {
      // falling from the sky, then spinning on the street
      if (c.fallT > 0) {
        c.fallT = Math.max(0, c.fallT - dt);
        const f = c.fallT / EV.coinFall;
        c.y = c.ground + 1.1 + 30 * f * f;
        if (c.fallT === 0) g.fx.emit({ x: c.x, y: c.ground + 0.3, z: c.z, color: '#ffe680', size: 0.35, life: 0.5, spread: 6, vy: 3, gravity: 10 }, 10);
      } else c.y = c.ground + 1.1 + Math.sin(t * 3 + c.id) * 0.15;
      c.root.position.set(c.x, c.y, c.z);
      c.coin.rotation.y = t * 3 + c.id;
      // touched it: ask the server (first one there gets it)
      if (!c.pending && c.fallT < 0.4) {
        const dx = c.x - k.x, dz = c.z - k.z;
        if (dx * dx + dz * dz < EV.coinRadius * EV.coinRadius && Math.abs(c.y - 1.1 - k.y) < 3) this.grab(c);
      }
    }
    // coins on the minimap
    g.hud.mapDots = this.coins.size ? [...this.coins.values()].map((c) => [c.x, c.z, c.big]) : null;
  }

  grab(c) {
    c.pending = true;
    c.root.visible = false; // feels instant; it comes back if someone else was quicker
    this.net.request('coin', { id: c.id }).then((res) => {
      if (res && res.coins) {
        const prof = this.app.profile && this.app.profile.get();
        if (prof && typeof res.total === 'number') prof.coins = res.total;
        const g = this.app.game;
        const text = `${res.big ? 'Big coin! ' : ''}+${res.coins} coins`;
        // (the party lobby hides the race HUD, so its toast would not show there)
        if (g.hud.root.classList.contains('hidden')) this.app.ui.toast(text, 'good'); else g.hud.toast(text, 'coin');
        g.sfx.play('coin');
        g.fx.emit({ x: c.x, y: c.y, z: c.z, color: '#ffd23f', size: 0.4, life: 0.6, spread: 8, vy: 4, gravity: 8 }, 16);
        this.remove(c.id);
      } else if (res && res.gone) this.remove(c.id);
      else setTimeout(() => { if (this.coins.get(c.id) === c) { c.pending = false; c.root.visible = true; } }, 800);
    }).catch(() => { c.pending = false; c.root.visible = true; });
  }

  onCoins(m) {
    if (m.clear) { this.clear(); return; }
    if (!this.race) return;
    if (m.all) { this.clear(); for (const row of m.all) this.add(row, false); }
    if (m.add) for (const row of m.add) this.add(row, true);
    if (m.gone) for (const [id, uid] of m.gone) {
      const c = this.coins.get(id);
      if (!c) continue;
      // someone else got it: a little puff where it was
      if (uid && (!this.net.me || uid !== this.net.me.uid)) this.app.game.fx.emit({ x: c.x, y: c.y, z: c.z, color: '#ffd23f', size: 0.3, life: 0.4, spread: 5, vy: 2 }, 8);
      this.remove(id);
    }
  }

  add([id, x, z, big], falling) {
    if (this.coins.has(id) || !this.race) return;
    const g = this.app.game;
    const P = parts();
    const ground = (g.map && g.map.world && g.map.world.ground(x, 12, z)) || null;
    const gy = ground ? ground.y : 0.12;
    const root = new THREE.Group();
    const coin = new THREE.Mesh(P.geo, P.mats);
    if (big) coin.scale.setScalar(1.6);
    const beam = new THREE.Mesh(P.beamGeo, P.beam);
    beam.position.y = -1.1;
    root.add(coin, beam);
    g.r.scene.add(root);
    const c = { id, x, z, big: !!big, ground: gy, y: gy + 1.1, root, coin, fallT: falling ? EV.coinFall : 0, pending: false };
    this.coins.set(id, c);
    root.position.set(x, c.y, z);
  }

  remove(id) {
    const c = this.coins.get(id);
    if (!c) return;
    c.root.removeFromParent();
    this.coins.delete(id);
  }

  clear() {
    for (const c of this.coins.values()) c.root.removeFromParent();
    this.coins.clear();
    if (this.app.game && this.app.game.hud) this.app.game.hud.mapDots = null;
  }
}
