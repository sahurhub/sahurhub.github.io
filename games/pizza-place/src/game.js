// Game: the main loop. Reads messages from the server (or the offline sim), moves the local player or
// vehicle, finds what you can interact with, opens the right job panel, and draws everything.
import * as THREE from 'three';
import { Renderer } from './render/renderer.js';
import { World } from './world/world.js';
import { Crowd } from './entities/crowd.js';
import { Vehicles } from './entities/vehicles.js';
import { Npcs, wantText } from './entities/npcs.js';
import { Player } from './entities/player.js';
import { Input } from './engine/input.js';
import { OrbitCamera } from './engine/camera.js';
import { Audio } from './engine/audio.js';
import { Labels, esc } from './ui/labels.js';
import { Hud } from './ui/hud.js';
import { Panels } from './ui/panels.js';
import { Menus } from './ui/menus.js';
import { BuildMode } from './ui/build.js';
import { JOBS, JOB_ORDER, PIZZAS, DRINKS, HOUSE_PRICE, STOCK, lookFromSeed, jobUi } from '../shared/data.js';
import { SPOTS, RANGE, HOUSES, HOUSE_BY_ID, houseDoor, near, VEHICLE_JOB } from '../shared/map.js';

const ANIM = ['idle', 'walk', 'walk', 'jump', 'drive', 'work'];
const lookFromArr = (a) => ({ skin: a[0], hair: a[1], pants: a[2], shirt: a[3], style: a[4] });
const _v = new THREE.Vector3();

export class Game {
  constructor(net, settings, flags) {
    this.net = net; this.settings = settings; this.flags = flags;
    this.renderer = new Renderer(document.getElementById('view'), settings);
    const scene = this.renderer.scene;
    this.world = new World(this.renderer, this.renderer.preset);
    this.collision = this.world.collision;
    this.crowd = new Crowd(scene);
    this.vehicles = new Vehicles(scene, this.world.ctx.matWorld);
    this.npcs = new Npcs();
    this.player = new Player(SPOTS.spawn);
    this.input = new Input(this.renderer.r.domElement);
    this.camera = new OrbitCamera(this.renderer.camera);
    this.camera.yaw = SPOTS.spawn.yaw;
    this.audio = new Audio(settings, flags.mute);
    this.labels = new Labels(document.getElementById('labels'));
    this.myId = null; this.g = null; this.roster = new Map(); this.housesList = HOUSES.map((h) => [h.id, null, null, 0, []]);
    this.me = { money: 0, points: 0, tasks: 0, job: null, carry: [], veh: null, plot: null, house: { owned: false, paint: 0, items: [] }, seen: [], stats: {} };
    this.hud = new Hud(this);
    this.panels = new Panels(this);
    this.menus = new Menus(this);
    this.build = new BuildMode(this);
    this.remote = new Map();
    this.offset = null;
    this.sendT = 0; this.fpsT = 0; this.frames = 0; this.fpsAvg = 60; this.autoT = 0;
    this.myVehicle = null;
    this.applySettings('all');
    window.__game = this;
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // Sim time estimated from the latest server messages.
  simNow() { return performance.now() / 1000 + (this.offset ?? 0); }
  clock(t) {
    const s = t - performance.now() / 1000;
    if (this.offset == null || Math.abs(s - this.offset) > 2) this.offset = s;
    else this.offset += (s - this.offset) * 0.05;
  }

  // ------------------------------------------------------------------------------------------
  // Messages
  // ------------------------------------------------------------------------------------------
  handle(m) {
    if (m.time != null) this.clock(m.time);
    switch (m.t) {
      case 'welcome': this.myId = m.id; this.dev = m.dev; break;
      case 'g': this.onGame(m); break;
      case 's': this.onSnap(m); break;
      case 'roster':
        this.roster = new Map(m.list.map(([id, name, job, away, idle, tasks, look]) => [id, { id, name, job, away, idle, tasks, look: lookFromArr(look) }]));
        this.hud.roster([...this.roster.values()], this.myId, this.g?.mgr.id);
        if (this.menus.kind === 'staff') this.menus.staff();
        break;
      case 'houses': this.housesList = m.list; this.world.houses.set(m.list); this.build.refresh(); break;
      case 'me': this.onMe(m); break;
      case 'ev': this.onEvent(m); break;
      case 'err': this.hud.toast(m.text, 'err'); this.audio.play('error'); break;
      case 'chat': this.hud.chat(m); if (!m.sys) this.audio.play('chat'); break;
      case 'kick': this.disconnected(m.text); break;
    }
  }

  onGame(g) {
    const prev = this.g;
    this.g = g;
    this.world.dynamic.update(g);
    this.vehicles.setMeta(g.veh);
    this.vehicles.syncNpc(g, this.simNow());
    this.npcs.sync(g);
    this.menus.votes(g);
    this.hud.stock(g, this.me.job === 'supplier' || this.me.job === 'cook' || this.me.job === 'manager');
    if (prev && this.me.job === 'cook' && g.orders.filter((o) => o[6] === 'cook').length > prev.orders.filter((o) => o[6] === 'cook').length) this.audio.play('ding');
    if (prev && prev.mgr.id !== g.mgr.id) this.hud.roster([...this.roster.values()], this.myId, g.mgr.id);
  }

  onSnap(m) {
    const seen = new Set();
    for (const [id, x, y, z, yaw, anim, carry] of m.p) {
      if (id === this.myId) continue;
      seen.add(id);
      let r = this.remote.get(id);
      if (!r) { r = { id, buf: [], x, y, z, yaw, phase: 0, amt: 0 }; this.remote.set(id, r); }
      r.buf.push({ t: m.time, x, y, z, yaw, anim, carry });
      if (r.buf.length > 12) r.buf.shift();
      r.seen = m.time;
    }
    for (const [id, r] of this.remote) if (!seen.has(id) && m.time - r.seen > 2) this.remote.delete(id);
    this.vehicles.onSnapshot(m.time, m.v);
  }

  onMe(m) {
    const old = this.me;
    this.me = m;
    this.hud.setMe(m);
    if (m.job !== old.job) {
      this.panels.sel = { pizza: null, drink: undefined, cust: null };
      if (m.job && !m.seen.includes(m.job)) this.menus.tutorial(m.job);
      else if (m.job) this.hud.toast(`You are now a ${JOBS[m.job].name}.`, 'good');
      if (this.g) this.hud.stock(this.g, m.job === 'supplier' || m.job === 'cook' || m.job === 'manager');
    }
    if (m.veh !== old.veh) {
      if (m.veh) {
        const v = this.vehicles.byId[m.veh];
        if (v) { this.myVehicle = v; v.local = true; v.buf.length = 0; v.spd = 0; v.vl = 0; this.audio.play('door'); }
      } else if (this.myVehicle) {
        const v = this.myVehicle, e = this.vehicles.exitPoint(v);
        this.player.teleport(e.x, e.z, v.yaw);
        v.local = false; v.spd = 0; this.myVehicle = null;
        this.audio.setEngine(false, 0);
      }
    }
    if (m.money > old.money && old.money) this.moneyFlash();
    this.build.refresh();
    if (this.menus.kind === 'house') this.menus.house();
  }

  moneyFlash() { const el = document.querySelector('.money'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }

  onEvent(m) {
    const A = this.audio, H = this.hud;
    switch (m.k) {
      case 'toast': H.toast(m.text, m.big ? 'good' : 'info', m.big ? 4000 : 2600); break;
      case 'tip': H.toast(`+$${m.amount} tip from house ${m.house}!`, 'money'); A.play('coin'); break;
      case 'pay': this.menus.payCard(m.amount, m.tasks); A.play(m.amount ? 'pay' : 'error'); break;
      case 'bonus': H.toast(`${m.from} (manager) gave you a $${m.amount} bonus!`, 'money', 4000); A.play('coin'); break;
      case 'burnt': case 'wrong': H.toast(m.text, 'err'); A.play(m.k === 'burnt' ? 'burnt' : 'error'); break;
      case 'ding': A.play('ding'); break;
      case 'oven': A.play('oven'); break;
      case 'cooked': A.play('sizzle'); break;
      case 'sent': A.play('pop'); H.toast(m.kind === 'delivery' ? 'Sent to the delivery shelf.' : 'Sent to the pickup tray.', 'good', 1400); break;
      case 'take': A.play('pop'); H.toast(`Took ${m.n} order${m.n === 1 ? '' : 's'}. Follow the yellow markers!`, 'good'); break;
      case 'unload': A.play('unload'); H.toast(`Unloaded ${m.n} crate${m.n === 1 ? '' : 's'}. The kitchen thanks you!`, 'good'); break;
      case 'vote': A.play('vote'); break;
      case 'voteOut': A.play('vote'); break;
      case 'manager': H.banner(`<b>${esc(m.name)}</b> is the new manager!`); A.play('vote'); break;
      case 'announce': H.banner(`<small>Manager ${esc(m.name)}:</small> ${esc(m.text)}`, 7000); A.play('vote'); break;
    }
  }

  disconnected(text) {
    if (this.dead) return;
    this.dead = true;
    const d = document.createElement('div');
    d.className = 'overlay';
    d.innerHTML = `<div class="modal"><h2>Disconnected</h2><p>${esc(text || 'Lost connection to the server.')}</p><button class="btn go big" onclick="location.reload()">Reconnect</button></div>`;
    document.body.appendChild(d);
  }

  // ------------------------------------------------------------------------------------------
  // Helpers used by the UI
  // ------------------------------------------------------------------------------------------
  teleport(x, z, yaw) {
    if (this.myVehicle) this.net.send({ t: 'veh', op: 'exit' });
    this.player.teleport(x, z, yaw);
    if (yaw != null) this.camera.yaw = yaw;
    this.net.send({ t: 'pos', p: [x, 0.2, z], r: yaw ?? this.player.yaw, a: 0 });
  }

  goToJob(job) {
    const spot = { cashier: SPOTS.tills[0], cook: SPOTS.cooks[0], boxer: SPOTS.boxers[0], delivery: { ...SPOTS.shelf, yaw: Math.PI },
                   supplier: { x: 12.5, z: 25.5, yaw: 0 }, manager: SPOTS.office }[job];
    if (spot) this.teleport(spot.x, spot.z, spot.yaw ?? 0);
  }

  applySettings(k) {
    const S = this.settings, R = this.renderer;
    if (k === 'all' || k === 'quality' || k === 'view') {
      const hadShadows = R.r.shadowMap.enabled;
      R.applyQuality(S.quality);
      this.crowd.setShadows(R.r.shadowMap.enabled);
      if (hadShadows !== R.r.shadowMap.enabled) R.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
    this.input.sens = S.sens; this.input.invertY = S.invertY;
    this.labels.enabled = S.names;
    this.audio.setVolume();
    this.hud.fps(S.fps ? '' : null);
    this.hud.el.map.style.display = S.minimap ? '' : 'none';
    try { localStorage.setItem('pizzaplace.settings', JSON.stringify(S)); } catch { /* blocked storage */ }
  }

  // ------------------------------------------------------------------------------------------
  // Per-frame logic
  // ------------------------------------------------------------------------------------------
  station() {
    const me = this.me, P = this.player;
    if (!this.g || this.menus.open || this.build.active) return null;
    if (this.myVehicle) {
      if (me.job === 'supplier' && this.myVehicle.type === 'truck' && SPOTS.depot.some((b) => near(this.myVehicle, b, RANGE.depot))) return { kind: 'depot' };
      return null;
    }
    if (me.job === 'cashier') {
      let best = null, bd = RANGE.till;
      SPOTS.tills.forEach((t, i) => { const d = Math.hypot(P.x - t.x, P.z - t.z); if (d < bd) { bd = d; best = i; } });
      if (best != null) return { kind: 'cashier', i: best };
    }
    if (me.job === 'cook' && near(P, SPOTS.prep, 4.6)) return { kind: 'cook', i: Math.abs(P.x - SPOTS.cooks[0].x) <= Math.abs(P.x - SPOTS.cooks[1].x) ? 0 : 1 };
    if (me.job === 'boxer' && near(P, SPOTS.boxTable, 3.6)) return { kind: 'boxer', i: Math.abs(P.x - SPOTS.boxers[0].x) <= Math.abs(P.x - SPOTS.boxers[1].x) ? 0 : 1 };
    if (me.job === 'delivery' && near(P, SPOTS.shelf, RANGE.shelf)) return { kind: 'shelf' };
    return null;
  }

  // What can the player use right now? Returns {text, act} for the closest thing.
  interaction() {
    const me = this.me, g = this.g, send = (m) => this.net.send(m);
    if (!g) return null;
    const V = this.myVehicle;
    if (V) {
      if (me.job === 'supplier' && V.type === 'truck' && V.cargo?.length && near(V, SPOTS.dock, RANGE.dock)) return { text: `Unload ${V.cargo.length} crate${V.cargo.length === 1 ? '' : 's'}`, act: () => send({ t: 'unload' }) };
      return { text: 'Get out', act: () => send({ t: 'veh', op: 'exit' }) };
    }
    const P = this.player;
    const out = [];
    const add = (d, text, act) => out.push({ d, text, act });
    const dist = (p) => Math.hypot(P.x - p.x, P.z - p.z);
    // job clock-in boards
    for (const job of JOB_ORDER) {
      const b = SPOTS.boards[job], d = dist(b);
      if (d > RANGE.board) continue;
      if (job === 'manager') {
        const M = g.mgr;
        if (M.id === this.myId) add(d, 'Open the staff panel', () => this.menus.staff());
        else if (M.id != null) add(d, M.out ? 'A replace vote is on' : 'Start a vote to replace the manager', () => { if (!M.out) send({ t: 'mgr', op: 'out' }); });
        else add(d, M.vote ? 'Join the manager vote' : 'Run for manager', () => send({ t: 'mgr', op: 'run' }));
      } else if (me.job !== job) add(d, `Clock in as ${JOBS[job].name}`, () => send({ t: 'job', job }));
    }
    // vehicles
    for (const v of this.vehicles.list) {
      const d = dist(v);
      if (d > RANGE.vehicle - 0.5 || (v.driver != null && v.driver !== this.myId)) continue;
      const need = VEHICLE_JOB[v.type];
      if (me.job === need) add(d + 0.5, v.type === 'car' ? 'Drive the delivery car' : 'Drive the supply truck', () => send({ t: 'veh', op: 'enter', id: v.id }));
      else add(d + 1, `Needs the ${JOBS[need].name} job (J)`, () => this.menus.jobs());
    }
    if (me.job === 'delivery' && dist(SPOTS.shelf) < RANGE.shelf) add(0.2, g.shelf.length ? `Take orders (${g.shelf.length})` : 'No orders on the shelf yet', () => send({ t: 'take' }));
    // deliveries at house doors
    for (const id of me.carry) {
      const o = g.orders.find((x) => x[0] === id);
      if (!o) continue;
      const d = dist(houseDoor(HOUSE_BY_ID[o[5]]));
      if (d < RANGE.door) add(d - 2, `Deliver #${o[1]} to ${o[5]}`, () => send({ t: 'deliver', o: id }));
    }
    // houses
    for (const [hid, owner, ownerName] of this.housesList) {
      const h = HOUSE_BY_ID[hid], d = dist(houseDoor(h));
      if (d > 3.2) continue;
      if (owner == null) {
        if (!me.house.owned) add(d + 0.3, `Buy this house ($${HOUSE_PRICE})`, () => send({ t: 'house', op: 'buy', id: hid }));
        else if (!me.plot) add(d + 0.3, `Move in to ${hid}`, () => send({ t: 'house', op: 'claim', id: hid }));
      } else if (owner === this.myId) add(d + 0.3, 'Build mode (B)', () => this.build.toggle());
    }
    out.sort((a, b) => a.d - b.d);
    return out[0] || null;
  }

  clickables() {
    const me = this.me, list = [];
    for (const b of this.world.ctx.boardHits) list.push({ x: b.x, y: b.y, z: b.z, act: () => (b.job === 'manager' ? this.menus.jobs() : this.net.send({ t: 'job', job: b.job })) });
    if (me.job === 'cook') {
      SPOTS.ovens.forEach((o, i) => list.push({ x: o.x, y: 1.0, z: 4.5, act: () => this.net.send({ t: 'oven', i }) }));
      const st = this.panels.station;
      for (const t of this.world.ctx.tubs) list.push({ x: t.x, y: t.y, z: t.z, act: () => { this.net.send({ t: 'cook', s: st?.kind === 'cook' ? st.i : 0, op: t.k }); this.audio.play('pop'); } });
    }
    for (const v of this.vehicles.list) if (me.job === VEHICLE_JOB[v.type] && v.driver == null) list.push({ x: v.x, y: 1.0, z: v.z, act: () => this.net.send({ t: 'veh', op: 'enter', id: v.id }) });
    return list;
  }

  handleClicks() {
    if (!this.input.clicks.length || this.build.active || this.menus.open) return;
    const cam = this.renderer.camera, P = this.player;
    for (const c of this.input.clicks) {
      let best = null, bd = 52;
      for (const it of this.clickables()) {
        if (Math.hypot(it.x - P.x, it.z - P.z) > 12) continue;
        _v.set(it.x, it.y, it.z).project(cam);
        if (_v.z > 1) continue;
        const sx = (_v.x * 0.5 + 0.5) * innerWidth, sy = (-_v.y * 0.5 + 0.5) * innerHeight;
        const d = Math.hypot(sx - c.x, sy - c.y);
        if (d < bd) { bd = d; best = it; }
      }
      if (best) { this.audio.play('click'); best.act(); }
    }
  }

  keys() {
    const I = this.input, H = this.hud, M = this.menus;
    if (H.chatOpen) return;
    if (I.pressed('Escape')) { if (this.build.active) return; if (M.open) M.close(); else M.settings(); }
    if (I.pressed('Slash') || (I.pressed('Enter') && !this.panels.station && !M.open)) { H.openChat(); return; }
    if (M.open) return;
    if (I.pressed('KeyJ')) M.jobs();
    if (I.pressed('KeyH')) M.house();
    if (I.pressed('KeyB') && !this.build.active) this.build.enter();
    if (I.pressed('Tab')) H.el.plist.classList.toggle('hide');
    if (I.pressed('KeyM')) { this.settings.minimap = !this.settings.minimap; this.applySettings('minimap'); }
    if (this.flags.test && I.pressed('F8')) this.net.send({ t: 'dbg', op: 'money' });
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    try { this.step(dt, now); }
    catch (e) { if (!this.errShown) { this.errShown = true; console.error(e); } }
  }

  step(dt, now = performance.now()) {
    this.net.tick?.();   // offline: advance the in-browser sim with the frames too
    for (const m of this.net.poll()) this.handle(m);
    if (this.net.status === 'closed') this.disconnected(this.net.closeReason);
    const sim = this.simNow();
    const I = this.input, P = this.player, V = this.myVehicle;
    this.keys();
    const canMove = !this.menus.open && !this.hud.chatOpen && !this.build.active;

    // ---- movement ----
    if (V) {
      const a = canMove ? I.axis() : { x: 0, y: 0 };
      const others = [...this.vehicles.list, ...this.vehicles.drive.values(), ...this.vehicles.trips.values()].filter((o) => o !== V);
      const hit = this.vehicles.driveLocal(V, { x: a.x, y: a.y, hand: canMove && (I.key('Space') || I.touchButtons.jump) }, dt, this.collision, others);
      if (hit && now - (this.bumpT || 0) > 600) { this.bumpT = now; this.audio.play('bump'); }
      const s = this.vehicles.seatPose(V);
      P.x = s.x; P.z = s.z; P.y = s.y; P.yaw = V.yaw;
      this.audio.setEngine(true, Math.min(1, Math.abs(V.spd) / V.spec.maxSpeed), V.type === 'truck');
    } else P.update(dt, I, this.camera.yaw, this.collision, canMove);

    // ---- station panel ----
    const st = this.station();

    // ---- interaction prompt + E (hidden while a job panel is open, except at the delivery shelf) ----
    const it = canMove && (!st || st.kind === 'shelf' || V) ? this.interaction() : null;
    this.hud.prompt(it?.text);
    if (it && (I.pressed('KeyE') || I.pressed('touch:use'))) { this.audio.play('click'); it.act(); }
    this.handleClicks();
    this.panels.update(st, this.g, this.me, sim);
    if (st && canMove) this.panels.keys(I);
    this.build.update();

    // ---- camera ----
    if (this.build.active) {
      const h = this.build.house;
      this.camera.update(dt, _v.set(h.x, 1, h.z), I, null, { minDist: 8, maxDist: 24 });
    } else if (V) {
      this.camera.update(dt, _v.set(V.x, 1.7, V.z), I, this.collision, { followYaw: V.spd < -1 ? V.yaw + Math.PI : V.yaw, followPitch: 0.3, maxDist: 26, minDist: 5 });
    } else this.camera.update(dt, _v.set(P.x, P.y + 1.6, P.z), I, this.collision);

    // ---- send our position ~15 times a second ----
    this.sendT += dt;
    if (this.sendT >= 1 / 15 && this.myId != null) {
      this.sendT = 0;
      const anim = V ? 4 : !P.onGround ? 3 : P.speed > 7 ? 2 : P.speed > 0.5 ? 1 : st ? 5 : 0;
      this.net.send({ t: 'pos', p: [+P.x.toFixed(2), +P.y.toFixed(2), +P.z.toFixed(2)], r: +P.yaw.toFixed(2), a: anim,
                      v: V ? [+V.x.toFixed(2), +V.z.toFixed(2), +V.yaw.toFixed(3), +V.spd.toFixed(1)] : undefined });
    }

    // ---- other things move ----
    const renderTime = sim - 0.12;
    this.vehicles.update(dt, renderTime, sim);
    this.npcs.update(dt);

    // ---- draw characters ----
    const C = this.crowd, t = now / 1000, bubbles = [];
    C.begin();
    this.labels.begin(this.renderer.camera);
    const meJob = this.me.job ? JOBS[this.me.job] : null;
    const myLook = this.roster.get(this.myId)?.look || lookFromSeed((this.roster.get(this.myId)?.name || 'me').toLowerCase());
    if (V) C.add({ ...this.vehicles.seatPose(V), look: myLook, anim: 'drive', shirt: meJob?.color, hat: meJob?.hat, hatColor: meJob?.hatColor, t });
    else C.add({ x: P.x, y: P.y, z: P.z, yaw: P.yaw, phase: P.phase, amt: P.amt, anim: st && P.speed < 0.5 ? 'work' : P.anim, look: myLook,
                 shirt: meJob?.color, hat: meJob?.hat, hatColor: meJob?.hatColor, carry: this.me.carry.length, t });
    for (const r of this.remote.values()) {
      const b = r.buf;
      if (!b.length) continue;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > renderTime) i--;
      const A = b[Math.max(0, i - 1)], B = b[i];
      const f = B.t > A.t ? Math.max(0, Math.min(1.2, (renderTime - A.t) / (B.t - A.t))) : 1;
      const nx = A.x + (B.x - A.x) * f, nz = A.z + (B.z - A.z) * f;
      const sp = Math.hypot(nx - r.x, nz - r.z) / Math.max(dt, 1e-3);
      r.x = nx; r.y = A.y + (B.y - A.y) * f; r.z = nz;
      let dy = B.yaw - A.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); r.yaw = A.yaw + dy * Math.min(1, f);
      r.amt += ((sp > 0.5 ? Math.min(1, sp / 6) : 0) - r.amt) * Math.min(1, dt * 10); r.phase += sp * dt * 1.7;
      const info = this.roster.get(r.id), J = info?.job ? JOBS[info.job] : null;
      const look = info?.look || lookFromSeed(String(r.id));
      const anim = ANIM[B.anim] || 'idle';
      if (anim === 'drive') {
        const v = this.vehicles.list.find((x) => x.driver === r.id);
        if (v) C.add({ ...this.vehicles.seatPose(v), look, anim: 'drive', shirt: J?.color, hat: J?.hat, hatColor: J?.hatColor, t });
        if (v && info) this.labels.add(v.x, 2.8, v.z, 'name', esc(info.name), 60);
        continue;
      }
      C.add({ x: r.x, y: r.y, z: r.z, yaw: r.yaw, phase: r.phase, amt: r.amt, anim: anim === 'walk' && r.amt < 0.2 ? 'idle' : anim, look,
              shirt: J?.color, hat: J?.hat, hatColor: J?.hatColor, carry: B.carry, t });
      if (info) this.labels.add(r.x, r.y + 2.45, r.z, 'name', `${esc(info.name)}${J ? `<small style="--c:${jobUi(info.job)}">${J.name}</small>` : ''}`, 45);
    }
    this.npcs.draw(C, t, bubbles);
    const drivers = this.vehicles.npcDrivers([]);
    for (const d of drivers) C.add({ ...d, t });
    C.end();

    // ---- labels: speech bubbles, drive-thru orders, delivery markers, houses ----
    for (const b of bubbles) {
      if (b.kind === 'order') this.labels.add(b.x, b.y, b.z, 'order', esc(wantText(b.want)), 30);
      else if (b.kind === 'helper') this.labels.add(b.x, b.y, b.z, 'helper', esc(b.text), 25);
      else this.labels.add(b.x, b.y, b.z, b.kind, esc(b.text), 30);
    }
    if (this.g) {
      const car = this.g.cars.find((c) => c[5] === 'window' && !c[8] && c[10]);
      const dv = car && this.vehicles.drive.get(car[0]);
      if (dv && dv.target - dv.s < 0.5) this.labels.add(dv.x, 2.6, dv.z, 'order', esc(wantText({ p: car[3], d: car[4] })), 30);
    }
    const targets = [], deliv = [];
    for (const id of this.me.carry) {
      const o = this.g?.orders.find((x) => x[0] === id);
      if (!o) continue;
      const d = houseDoor(HOUSE_BY_ID[o[5]]), dist = Math.round(Math.hypot(d.x - P.x, d.z - P.z));
      targets.push({ x: d.x, z: d.z });
      deliv.push({ house: o[5], num: o[1], dist });
      this.labels.add(d.x, 3.2, d.z, 'marker', `<b>${o[5]}</b><small>${dist} m</small>`);
    }
    this.hud.deliveries(deliv);
    if (this.me.job === 'supplier' && this.g) {
      const truck = V?.type === 'truck' ? V : null;
      if (truck && truck.cargo?.length) { targets.push({ ...SPOTS.dock, color: '#58c46a' }); this.labels.add(SPOTS.dock.x, 3, SPOTS.dock.z, 'marker', '<b>DOCK</b><small>unload</small>'); }
      else if (truck) { targets.push({ ...SPOTS.depot[0], color: '#58c46a' }); this.labels.add(0, 6, 175, 'marker', '<b>DEPOT</b><small>load crates</small>'); }
    }
    for (const [hid, owner, name] of this.housesList) {
      const h = HOUSE_BY_ID[hid], d = houseDoor(h);
      const txt = owner == null ? `<b>${hid}</b><small>for sale</small>` : `<b>${esc(name)}'s house</b><small>${hid}</small>`;
      this.labels.add(d.x, 3.4, d.z, 'house', txt, 22);
    }
    this.labels.end();

    // ---- world, HUD, render ----
    this.world.update(dt, t, sim, P, this.build.active ? this.build.house.id : null);
    this.renderer.updateDay(sim, P);
    this.hud.tick(sim, this.g);
    this.hud.fadeChat(now);
    if (this.settings.minimap) {
      const others = [...this.remote.values()].map((r) => ({ x: r.x, z: r.z }));
      this.hud.minimap(P.x, P.z, V ? V.yaw : P.yaw, others, targets, now);
    }
    this.renderer.render();
    this.perf(dt, now);
    I.endFrame();
  }

  perf(dt, now) {
    this.frames++;
    if (now - this.fpsT < 1000) return;
    const fps = (this.frames * 1000) / (now - this.fpsT);
    this.frames = 0; this.fpsT = now;
    this.fpsAvg = this.fpsAvg * 0.6 + fps * 0.4;
    const info = this.renderer.r.info.render;
    if (this.settings.fps) this.hud.fps(`${Math.round(fps)} fps - ${info.calls} draws - ${Math.round(info.triangles / 1000)}k tris - x${this.renderer.scale.toFixed(2)}`);
    // Auto quality: lower the render resolution when slow, raise it again when there is headroom.
    if (this.settings.quality === 'auto' && !document.hidden) {
      const R = this.renderer;
      if (this.fpsAvg < 42 && R.scale > 0.55) R.setScale(R.scale - 0.1);
      else if (this.fpsAvg > 57 && R.scale < 1) { this.autoT++; if (this.autoT > 4) { R.setScale(R.scale + 0.05); this.autoT = 0; } }
    }
  }
}
