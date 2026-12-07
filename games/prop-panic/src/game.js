// PROP PANIC - a match as seen from one browser: your own movement (worked out here at once, then checked against the
// server), everyone else's, both cameras, and what the controls do.
import { RULES, MOVE, K, FL, PLAYER_COLOURS, bodyOf } from '../shared/rules.js';
import { PROPS, PROP_INDEX } from '../shared/props.js';
import { World } from '../shared/world.js';
import { step, newState, copyState, cleanAngle } from '../shared/move.js';

const DELAY = 100;                         // others are shown this many ms ago, so their movement is smooth
const HIST = 600;                          // own steps kept for checking against the server: 10 s, more than any delay
const BATCH = 3;                           // steps sent together: one message every 1/20 s
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const TAU = Math.PI * 2;
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const lerp = (a, b, k) => a + (b - a) * k;
const JELLY = ['#ff4f9a', '#3ddc84', '#ffb02e', '#8f6bff', '#2fb6ff', '#ff6b4a'];
export const jellyHex = (id) => JELLY[id % JELLY.length];

export class Game {
  constructor({ net, view, ui, sfx, set, map }) {
    Object.assign(this, { net, view, ui, sfx, set, map });
    this.world = new World(map);
    this.keys = new Set();
    this.yaw = 0; this.pitch = -0.12; this.fire = false;
    this.off = 0; this.synced = false;
    this.in = false;
    this.reset();
    this.menuScene();
  }

  reset() {
    this.me = { id: 0, role: 'hider', ent: 0, type: -1, tint: 0, locked: false, hits: 3, max: 3, panic: 0, nerve: RULES.nerve, jelly: 0, boost: 0, caught: 0 };
    this.st = newState(); this.prev = newState(); this.err = [0, 0, 0];
    this.hist = []; this.out = []; this.outFrom = 1; this.seq = 0; this.acc = 0; this.fireIn = 0; this.pyaw = 0; this.ack = null;
    this.chars = new Map(); this.dyn = new Map(); this.roster = new Map(); this.host = 0; this.settings = null; this.left = 0;
    this.phase = { phase: 'wait', end: 0, round: 0 };
    this.walk = 0; this.camD = 3; this.target = null; this.whistleAt = 0; this.bob = 0; this.dip = 0; this.lastG = 1;
    this.deadAt = null; this.heard = []; this.tour = null; this.poofs = new Map();
  }

  now() { return performance.now() + this.off; }
  name(id) { const r = this.roster.get(id); return r ? r.name : 'Someone'; }
  hex(id) { const r = this.roster.get(id); return PLAYER_COLOURS[r ? r.colour : 0]; }
  body() { return bodyOf(this.me.type >= 0 ? PROPS[this.me.type] : null); }
  get seeker() { return this.me.role === 'seeker'; }

  // ------------------------------------------------------------------ messages from the server

  message(m) {
    switch (m.t) {
      case 'match': {
        this.reset(); this.in = true; this.view.camera.clearViewOffset(); this.me.id = m.id; this.code = m.code;
        this.off = m.now - performance.now(); this.synced = true;
        this.yaw = 0; this.pitch = -0.12;
        this.view.setReveals([]); this.view.fx.clear();
        this.ui.enterMatch(this);
        break;
      }
      case 'left': this.leave(); break;
      case 'phase': this.onPhase(m); break;
      case 'world': this.onWorld(m); break;
      case 'body': if (this.in) this.onBody(m); break;
      case 'roster': this.onRoster(m); break;
      case 's': this.onSnap(m); break;
      case 'ents': for (const e of m.e) this.putEnt(e, this.now(), true); for (const id of m.g) this.dropEnt(id); break;
      case 'reveal': this.onReveal(m); break;
      case 'shot': this.onShot(m); break;
      case 'ev': this.onEvent(m); break;
      default:
    }
  }

  leave() { this.in = false; this.reset(); this.view.setReveals([]); this.view.fx.clear(); this.menuScene(); }

  onPhase(m) {
    const was = this.phase.phase;
    this.phase = m; this.tour = null;
    if (m.phase === 'hide' || m.phase === 'wait') { this.view.setReveals([]); this.view.fx.clear(); this.deadAt = null; }
    if (m.phase === 'hide' && was !== 'hide') { this.yaw = 0; this.pitch = -0.1; }
    this.me.role = m.role;
    this.ui.phase(this, was);
    if (m.phase === 'hide') this.sfx.play('start');
    if (m.phase === 'seek' && was === 'hide') this.sfx.play('go');
  }

  onWorld(m) {
    this.world.clearProps(); this.view.clearEnts(); this.dyn.clear();
    for (const e of m.list) this.placeEnt(e);
    this.target = null;
  }

  placeEnt([id, type, tint, x, y, z, yaw]) { this.world.setProp(id, type, tint, x, y, z, yaw); this.view.setEnt(id, type, tint, x, y, z, yaw, this.world.zoneAt(x, z)); }

  // An object that changed: a disguised player. Kept as a short history so it can be shown a moment late, smoothly.
  putEnt(e, t, jump = false) {
    const [id, type, tint, x, y, z, yaw] = e, old = this.world.props.get(id);
    const poof = performance.now() - (this.poofs.get(id) || -1e9) < 400;                 // we could see it change shape
    let d = this.dyn.get(id);
    if (!d) this.dyn.set(id, d = { buf: [], shown: !!old });
    const b = d.buf[d.buf.length - 1], near = old && Math.hypot(old.x - x, old.z - z) < 0.8;
    const watched = !jump && (poof || (b && t - b.t < 200) || (near && old.type === type));    // otherwise it changed out of sight: just be there
    if (d.goneAt) { d.goneAt = 0; d.buf = []; }
    const s = { t, x, y, z, yaw, type, tint };
    if (!watched) { d.buf = [s]; d.shown = true; d.snap = true; } else {
      const last = d.buf[d.buf.length - 1];
      if (last && t - last.t > 130) d.buf.push({ ...last, t: t - 50 });
      if (!last && old) d.buf.push({ t: t - 50, x: old.x, y: old.y, z: old.z, yaw: old.yaw, type: old.type, tint: old.tint });
      d.buf.push(s); if (poof) { d.poof = t; this.poofs.delete(id); }
      if (d.buf.length > 24) d.buf.shift();
    }
    d.still = false;
    this.world.setProp(id, type, tint, x, y, z, yaw);
  }

  dropEnt(id) { this.world.removeProp(id); const d = this.dyn.get(id); if (d && d.buf.length) d.goneAt = this.now(); else { this.view.removeEnt(id); this.dyn.delete(id); } }

  onBody(m) {
    const me = this.me, wasType = me.type, wasEnt = me.ent, wasRole = me.role;
    Object.assign(me, { role: m.role, ent: m.ent, type: m.type, tint: m.tint, locked: m.locked, hits: m.hits, max: m.max, jelly: m.jelly, boost: m.boost, caught: m.caught });
    if (m.jelly > this.now()) me.jellyFor = m.jelly - this.now();
    if (m.locked || m.type !== wasType || !m.ent) this.pyaw = m.ent && m.locked ? m.pyaw : this.pyaw;
    if (m.seq > this.seq) { this.seq = m.seq; this.hist = []; this.out = []; this.ack = null; }
    const far = this.correct(m.seq, m.st);
    if (far) { this.err = [0, 0, 0]; copyState(this.prev, this.st); if (!m.caught && this.phase.phase !== 'end') { this.yaw = 0; this.pitch = -0.1; } }
    if (m.type !== wasType || (!!m.ent !== !!wasEnt)) {
      if (!far && !m.caught) { const b = this.body(); this.view.fx.puff(this.st.x, this.st.y, this.st.z, b.r, b.h); this.sfx.play('morph'); }
      if (m.ent && !wasEnt) this.pyaw = cleanAngle(Math.round((this.yaw + Math.PI) / (Math.PI / 2)) * Math.PI / 2);
      this.ui.disguise(this);
    }
    if (m.caught) this.deadAt = [this.st.x, this.st.y, this.st.z];
    else if (this.deadAt && m.role === 'seeker') { this.deadAt = null; if (this.phase.phase === 'seek') this.ui.becameSeeker(this); }
    if (wasRole !== m.role) this.ui.role(this);
  }

  // The server says where we were after input number seq: take that and redo the inputs it has not seen yet.
  // Only a real difference counts as a correction (this.fixes), and the same answer twice is checked once.
  correct(seq, b) {
    const a = this.ack;
    if (a && a[7] === seq && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5] && a[6] === b[6]) return false;
    this.ack = [...b, seq];
    const h = this.hist;
    let i = 0; while (i < h.length && h[i].s < seq) i++;
    const at = h[i] && h[i].s === seq ? h[i] : null;
    this.hist = h.slice(at ? i + 1 : i);
    if (at && Math.abs(at.x - b[0]) < 1e-4 && Math.abs(at.y - b[1]) < 1e-4 && Math.abs(at.z - b[2]) < 1e-4) return false;
    const ox = this.st.x, oy = this.st.y, oz = this.st.z, s = this.st;
    s.x = b[0]; s.y = b[1]; s.z = b[2]; s.vx = b[3]; s.vy = b[4]; s.vz = b[5]; s.g = b[6];
    const body = this.body();
    for (const q of this.hist) { step(this.world, s, this.frozen(q.at, q.lk) ? 0 : q.bits, q.yaw, body, q.at < this.me.boost ? MOVE.boost : 1, null); q.x = s.x; q.y = s.y; q.z = s.z; }
    const dx = ox - s.x, dy = oy - s.y, dz = oz - s.z, d = Math.hypot(dx, dy, dz);
    if (d > 2.5) return true;
    if (d < 1e-4) return false;
    this.err[0] += dx; this.err[1] += dy; this.err[2] += dz;
    this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz;
    this.fixes = (this.fixes || 0) + 1; this.worstFix = Math.max(this.worstFix || 0, d);
    if (d > 0.1) this.bigFixes = (this.bigFixes || 0) + 1;
    return false;
  }

  onRoster(m) {
    this.roster.clear();
    for (const [id, name, colour, bot, seeker, points, catches, caught, gone, survived] of m.list) this.roster.set(id, { id, name, colour, bot, seeker, points, catches, caught, gone, survived });
    this.host = m.host; this.settings = m.set; this.left = m.left;
    this.ui.roster(this);
  }

  onSnap(m) {
    if (!this.in) return;
    const o = m.n - performance.now();
    if (o > this.off) this.off = o; else this.off += (o - this.off) * 0.01;
    this.correct(m.a, m.b);
    const me = this.me;
    if (this.seeker) me.nerve = m.v[0]; else if (m.v.length === 3) { me.panic = m.v[0] / 100; me.hits = m.v[1]; me.max = m.v[2]; }
    for (const [id, x, y, z, yaw, pitch, f] of m.c) {
      let c = this.chars.get(id);
      if (!c) this.chars.set(id, c = { id, buf: [], walk: Math.random() * 6, t: Math.random() * 9, blink: 1 + Math.random() * 3 });
      const last = c.buf[c.buf.length - 1];
      if (last && (m.n - last.t > 300 || Math.hypot(x - last.x, z - last.z) > 3)) c.buf = [];
      c.buf.push({ t: m.n, x, y, z, yaw, pitch, f });
      if (c.buf.length > 16) c.buf.shift();
    }
    if (m.e) for (const e of m.e) this.putEnt(e, m.n);
    if (m.g) for (const id of m.g) this.dropEnt(id);
    if (m.k) this.netDebug = m.k;                  // test server only: [own steps thrown away, steps made up]
    this.lastSnap = performance.now();
  }

  onReveal(m) {
    const list = [];
    for (const [ent, id] of m.list) {
      if (id === this.me.id) { if (this.me.type >= 0) list.push({ type: this.me.type, x: this.st.x, y: this.st.y, z: this.st.z, yaw: this.pyaw, name: 'You', hex: this.hex(id) }); continue; }
      const e = this.world.props.get(ent);
      if (e) list.push({ type: e.type, x: e.x, y: e.y, z: e.z, yaw: e.yaw, name: this.name(id), hex: this.hex(id) });
    }
    setTimeout(() => { if (this.in && this.phase.phase === 'end') this.view.setReveals(list); }, 150);
    if (list.length) this.tour = { list: list.sort(() => Math.random() - 0.5), from: performance.now() + 1500, end: this.phase.end };
    this.sfx.play(m.winner === (this.seeker ? 'seekers' : 'hiders') ? 'win' : 'lose');
  }

  onShot(m) {
    const mine = m.by === this.me.id, [x, y, z] = m.p, hex = jellyHex(m.by);
    const land = () => {
      if (m.k === 0 || m.k === 1) { this.view.fx.splat(x, y, z, m.n[0], m.n[1], m.n[2], hex, this.splatRoom(x, y, z, m.n)); this.sfx.play(m.k === 1 ? 'wrong' : 'splat', { x, y, z }, mine ? 1 : 0.8); } else if (m.k === 2) { this.view.fx.burst(x, y, z, m.n[0], m.n[1], m.n[2], hex, 22, 3.4); this.sfx.play('boing', { x, y, z }); const e = this.nearEnt(x, y, z); if (e) this.view.wobble(e, 0.3); }
      if (mine) { if (m.k === 2) this.ui.hitMark(true); else if (m.k === 1) this.ui.wrong(); }
    };
    if (mine) { const b = this.myBlob; if (b && performance.now() - b < 900) setTimeout(land, 40); else land(); return; }
    const c = this.chars.get(m.by), s = c && c.buf[c.buf.length - 1];
    if (!s) { land(); return; }
    c.kick = 1;
    const f = [-Math.sin(s.yaw), -Math.cos(s.yaw)];
    this.sfx.play('fire', { x: s.x, y: s.y + 1, z: s.z }, 0.7);
    this.view.fx.blob(s.x + f[0] * 0.9, s.y + 0.8, s.z + f[1] * 0.9, x, y, z, hex, land);
  }

  // How big a splat can be here without hanging over an edge: feel for the surface in a ring round the spot.
  splatRoom(x, y, z, n) {
    const up = Math.abs(n[1]) > 0.8, l = Math.hypot(n[0], n[2]) || 1, a = up ? [1, 0, 0] : [-n[2] / l, 0, n[0] / l], b = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
    for (const r of [0.22, 0.16, 0.11]) {
      let all = true;
      for (let i = 0; i < 8 && all; i++) { const c = Math.cos(i * Math.PI / 4) * r, s = Math.sin(i * Math.PI / 4) * r; all = !!this.world.ray(x + a[0] * c + b[0] * s + n[0] * 0.08, y + a[1] * c + b[1] * s + n[1] * 0.08, z + a[2] * c + b[2] * s + n[2] * 0.08, -n[0], -n[1], -n[2], 0.16, null, true); }
      if (all) return r * 2.4;
    }
    return 0.17;
  }

  nearEnt(x, y, z) { let best = null, d = 1.3; for (const [id] of this.dyn) { const e = this.world.props.get(id); if (!e) continue; const q = Math.hypot(e.x - x, e.y + PROPS[e.type].bounds[4] / 2 - y, e.z - z); if (q < d) { d = q; best = id; } } return best; }

  onEvent(m) {
    const me = this.me;
    if (m.k === 'squeak' || m.k === 'whistle') {
      if (m.me) { me.panic = 0; this.sfx.play(m.k, null, 0.8); this.wobT = 0; this.wob = m.k === 'squeak' ? 0.28 : 0.12; this.ui.noise(m.k, true); if (m.k === 'squeak') this.view.fx.burst(this.st.x, this.st.y + this.body().h, this.st.z, 0, 1, 0, '#ffd23f', 8, 2); } else {
        this.sfx.play(m.k, m);
        if (m.e) { this.view.wobble(m.e, m.k === 'squeak' ? 0.26 : 0.1); const e = this.world.props.get(m.e); if (e) this.view.fx.burst(e.x, e.y + PROPS[e.type].bounds[4], e.z, 0, 1, 0, '#ffd23f', 6, 2); }
        if (this.seeker) this.heard.push({ x: m.x, z: m.z, t: performance.now(), k: m.k });
      }
    } else if (m.k === 'poof') this.poofs.set(m.e, performance.now()); else if (m.k === 'ouch') { this.ui.ouch(m.left); this.sfx.play('ouch'); this.wobT = 0; this.wob = 0.3; } else if (m.k === 'caught') {
      this.view.fx.confetti(m.x, m.y, m.z); this.view.fx.puff(m.x, m.y, m.z);
      this.ui.caught(this, m); this.sfx.play(m.id === me.id ? 'lose' : 'caught', m.id === me.id ? null : m);
    } else if (m.k === 'got') this.sfx.play('got'); else if (m.k === 'jelly') { const mine = m.id === me.id; if (mine) { setTimeout(() => this.ui.jelly(Math.round((this.me.jellyFor || 10000) / 1000)), 60); this.sfx.play('jelly'); } else { const c = this.chars.get(m.id); if (c) { const s = c.buf[c.buf.length - 1]; this.sfx.play('jelly', s); } } }
  }

  // ------------------------------------------------------------------ your own movement

  // t = when the server will most likely use this step (see lead()); locked = whether we had chosen to stay still then
  frozen(t, locked = this.me.locked) { const me = this.me, p = this.phase; if (me.caught) return true; if (this.seeker) return (p.phase === 'hide' && !(p.end && t >= p.end)) || t < me.jelly; return locked; }
  // how far ahead of our idea of the server's clock a step we make now is used there: the time there and back, plus waiting to be sent
  lead() { return Math.min(600, this.net.lag || 0) + BATCH * MOVE.dt * 500; }

  bits() {
    if (!this.ui.playing() || this.touring()) return 0;
    const k = this.keys, has = (...c) => c.some((q) => k.has(q));
    return (has('KeyW', 'ArrowUp') ? K.F : 0) | (has('KeyS', 'ArrowDown') ? K.B : 0) | (has('KeyA', 'ArrowLeft') ? K.L : 0) | (has('KeyD', 'ArrowRight') ? K.R : 0) | (has('Space') ? K.JUMP : 0) | (this.fire && this.seeker ? K.FIRE : 0);
  }

  fixed() {
    const t = this.now() + this.lead(), me = this.me, yaw = cleanAngle(this.yaw), pitch = r4(this.pitch);
    const want = this.auto ? this.auto(this) : this.bits(), lk = me.locked;
    const bits = this.frozen(t, lk) ? 0 : want;
    copyState(this.prev, this.st);
    if (this.fireIn > 0) this.fireIn--;
    step(this.world, this.st, bits, yaw, this.body(), t < me.boost ? MOVE.boost : 1, null);
    if ((bits & K.FIRE) && this.seeker && this.phase.phase === 'seek' && this.fireIn <= 0) { this.fireIn = RULES.fireSteps; this.shoot(yaw, pitch); }
    if (me.ent && !me.locked && (bits & 15) && Math.hypot(this.st.vx, this.st.vz) > 0.8) { const d = angDiff(yaw + Math.PI, this.pyaw); this.pyaw = cleanAngle(this.pyaw + Math.max(-0.14, Math.min(0.14, d * 0.25))); }
    this.seq++;
    if (!this.out.length) this.outFrom = this.seq;
    this.out.push(want, yaw, pitch);
    this.hist.push({ s: this.seq, bits: want, yaw, at: t, lk, x: this.st.x, y: this.st.y, z: this.st.z });
    if (this.hist.length > HIST) this.hist.shift();
    if (this.out.length >= BATCH * 3) this.flush();
  }

  flush() { if (!this.out.length) return; const m = { t: 'i', s: this.outFrom, d: this.out, l: Math.round(this.net.lag) }; if (this.me.ent && !this.me.locked) m.o = this.pyaw; this.net.send(m); this.out = []; }

  shoot(yaw, pitch) {
    const s = this.st, ox = s.x, oy = s.y + MOVE.fidget.eye, oz = s.z, cp = Math.cos(pitch), dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
    const h = this.world.ray(ox, oy, oz, dx, dy, dz, RULES.range, null, true), t = h ? h.t : RULES.range;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.view.kick = 1; this.sfx.play('fire');
    this.myBlob = performance.now();
    this.view.fx.blob(ox + dx * 0.7 + rx * 0.2, oy + dy * 0.7 - 0.15, oz + dz * 0.7 + rz * 0.2, ox + dx * t, oy + dy * t, oz + dz * t, jellyHex(this.me.id), null);
  }

  // ------------------------------------------------------------------ things you can do

  canHide() { return this.in && !this.seeker && !this.me.caught && this.phase.phase !== 'end'; }
  copy() { if (!this.canHide() || !this.target) return; this.flush(); this.net.send({ t: 'morph', id: this.target.id }); }
  drop() { if (!this.canHide() || !this.me.ent) return; this.flush(); this.net.send({ t: 'drop' }); }
  stay() { if (!this.canHide() || !this.me.ent) return; this.flush(); this.me.locked = !this.me.locked; this.net.send({ t: 'lock', on: this.me.locked, yaw: this.pyaw }); this.sfx.play(this.me.locked ? 'lock' : 'unlock'); this.ui.disguise(this); }
  turn(d) { if (!this.canHide() || !this.me.ent) return; this.pyaw = cleanAngle(this.pyaw + d); if (this.me.locked) { this.net.send({ t: 'lock', on: true, yaw: this.pyaw }); } }
  square() { if (!this.canHide() || !this.me.ent) return; this.pyaw = cleanAngle(Math.round(this.pyaw / (Math.PI / 2)) * Math.PI / 2); if (this.me.locked) this.net.send({ t: 'lock', on: true, yaw: this.pyaw }); }
  whistle() { if (!this.canHide() || performance.now() < this.whistleAt) return; this.whistleAt = performance.now() + RULES.whistleWait * 1000; this.net.send({ t: 'whistle' }); }
  look(dx, dy) { const s = 0.0023 * this.set.sens; this.yaw -= dx * s; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * s * (this.set.invert ? -1 : 1))); }

  // Which object is in the middle of the screen and close enough to copy?
  findTarget(cam) {
    this.target = null;
    if (!this.canHide() || this.me.locked) return;
    const V = this.view.camera, d = { x: 0, y: 0, z: 0 }, cp = Math.cos(this.pitch);
    d.x = -Math.sin(this.yaw) * cp; d.y = Math.sin(this.pitch); d.z = -Math.cos(this.yaw) * cp;
    const o = V.position, b = this.body(), s = this.st, front = cam.dist - b.r - 0.2;
    const near = (e) => { const P = PROPS[e.type].bounds, cy = e.y + P[4] / 2; return Math.hypot(e.x - s.x, Math.max(0, Math.abs(cy - (s.y + b.h / 2)) - 0.6), e.z - s.z) - Math.max(P[3] - P[0], P[5] - P[2]) / 2 <= RULES.copyRange; };
    const h = this.world.ray(o.x + d.x * front, o.y + d.y * front, o.z + d.z * front, d.x, d.y, d.z, 9, null, true);
    let best = h && h.box && h.box.prop && near(h.box.prop) ? h.box.prop : null;
    if (!best) {                                                           // nothing exactly in the middle: the closest to it
      let bd = 0.16;                                                       // how far off the dot may be, measured from the edge of the object
      for (const c of this.world.near(s.x, s.z, 4.5)) {
        const e = c.prop; if (!e || !near(e)) continue;
        const cy = e.y + PROPS[e.type].bounds[4] / 2, vx = e.x - o.x, vy = cy - o.y, vz = e.z - o.z, l = Math.hypot(vx, vy, vz), B = PROPS[e.type].bounds, a = Math.max(0, Math.acos(Math.min(1, (vx * d.x + vy * d.y + vz * d.z) / l)) - Math.atan(Math.max(B[3] - B[0], B[4], B[5] - B[2]) * 0.42 / l)) + l * 0.004;
        if (a < bd && l > front && this.world.clear(o.x, o.y, o.z, e.x, cy, e.z, (q) => true, true)) { bd = a; best = e; }
      }
    }
    this.target = best && !(best.type === this.me.type && best.tint === this.me.tint) ? best : best;
  }

  // ------------------------------------------------------------------ one picture

  frame(dt) {
    if (!this.in) { this.menuFrame(dt); return; }
    this.acc += Math.min(dt, 0.25);
    while (this.acc >= MOVE.dt) { this.acc -= MOVE.dt; this.fixed(); }
    const k = this.acc / MOVE.dt, me = this.me, s = this.st, p = this.prev, e = this.err, fade = Math.exp(-dt * 14);
    e[0] *= fade; e[1] *= fade; e[2] *= fade;
    const x = lerp(p.x, s.x, k) + e[0], y = lerp(p.y, s.y, k) + e[1], z = lerp(p.z, s.z, k) + e[2];
    this.pos = { x, y, z };
    const speed = Math.hypot(s.vx, s.vz), t = this.now();
    this.walk += speed * dt * 2.6;

    const cam = this.camera(x, y, z, dt, speed);
    // rooms that can be seen from here
    const zc = this.world.zoneAt(this.view.camera.position.x, this.view.camera.position.z), zp = this.world.zoneAt(x, z);
    const mask = this.map.sees[zc] | this.map.sees[zp];

    this.showEnts(t - DELAY);
    // your own disguise is drawn like any other object
    if (me.ent && me.type >= 0 && !me.caught) {
      const b = this.body();
      let wob = 0; if (this.wob) { this.wobT += dt; wob = Math.sin(this.wobT * 26) * this.wob * Math.exp(-this.wobT * 5); if (this.wobT > 1) this.wob = 0; }
      const v = this.view.setEnt('me', me.type, me.tint, x, y, z, this.pyaw, zp, this.floorUnder(x, y, z)); if (wob) this.view.pose(v, wob);
      void b;
    } else this.view.removeEnt('me');

    this.view.begin(dt, mask);
    this.view.drawPeople(this.people(t - DELAY, dt, x, y, z, speed), (q) => this.floorUnder(q.x, q.y, q.z));
    this.findTarget(cam);
    if (this.target) this.view.showOutline(this.target.type, this.target.x, this.target.y, this.target.z, this.target.yaw); else this.view.showOutline(null);
    const gun = this.seeker && !me.caught && this.phase.phase !== 'hide' && !this.touring();
    this.bob += speed * dt * 2.1;
    this.view.end(dt, gun ? { hex: this.hex(me.id), jelly: jellyHex(me.id), bob: this.bob, speed: s.g ? Math.min(1, speed / 4) : 0, dip: t < me.jelly ? 0.6 : this.dip } : null);
    if (s.g && !this.lastG) this.sfx.play('land', null, 0.4); if (!s.g && this.lastG && s.vy > 3) this.sfx.play('jump', null, 0.4);
    this.lastG = s.g;
    if (s.g && speed > 1.5 && Math.floor(this.walk / Math.PI) !== this.stepN) { this.stepN = Math.floor(this.walk / Math.PI); this.sfx.play('step', null, me.ent ? 0.2 : 0.35); }
    this.sfx.ear(x, z, this.yaw);
    this.ui.hud(this, t, dt);
  }

  floorUnder(x, y, z) { const h = this.world.ray(x, y + 0.3, z, 0, -1, 0, 8, null, true); return h ? Math.min(y, y + 0.3 - h.t) : 0; }

  camera(x, y, z, dt, speed) {
    const C = this.view.camera, cp = Math.cos(this.pitch), fx = -Math.sin(this.yaw) * cp, fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * cp;
    C.rotation.order = 'YXZ';
    let fov = 66;
    const out = { dist: 0 };
    if (this.touring()) { this.tourCamera(C); return out; }
    if (this.seeker && !this.me.caught) {
      const bob = this.st.g ? Math.sin(this.bob * 2) * 0.018 * Math.min(1, speed / 4) : 0;
      C.position.set(x, y + MOVE.fidget.eye + bob, z); fov = this.set.fov;
    } else {
      const b = this.me.caught ? MOVE.fidget : this.body(), P = this.me.type >= 0 ? PROPS[this.me.type].bounds : null;
      const size = P ? Math.max(P[3] - P[0], P[4], P[5] - P[2]) : 1.2;
      // a little above and to the right, so the middle of the screen is free
      const small = (c) => PROPS[c.prop.type].bounds[4] < 1.3, py = y + Math.min(b.h + 0.36, 2.35), want = 2.3 + size * 0.85, rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const side = this.world.ray(x, py, z, rx, 0, rz, 0.8, small, true), off = Math.min(0.5, side ? Math.max(0, side.t - 0.28) : 0.5);
      this.side = this.side === undefined ? off : this.side + (off - this.side) * Math.min(1, dt * 8);
      const sd = this.side * Math.min(1, this.camD / 2.2), px = x + rx * sd, pz = z + rz * sd;
      const h = this.world.ray(px, py, pz, -fx, -fy, -fz, want + 0.25, small, true);
      const d = Math.max(0.45, h ? h.t - 0.25 : want);
      this.camD = d < this.camD ? d : this.camD + (d - this.camD) * Math.min(1, dt * 6);
      out.dist = this.camD;
      C.position.set(px - fx * this.camD, Math.max(0.12, py - fy * this.camD), pz - fz * this.camD);
    }
    C.rotation.set(this.pitch, this.yaw, 0);
    if (this.now() < this.me.boost) fov += 7;
    if (Math.abs(C.fov - fov) > 0.05) { C.fov += (fov - C.fov) * Math.min(1, dt * 8); C.updateProjectionMatrix(); }
    return out;
  }

  // After the round: a look at the hiding places of everyone who was not found.
  touring() { return !!this.tour && performance.now() > this.tour.from; }
  tourCamera(C) {
    const T = this.tour, t = (performance.now() - T.from) / 1000, each = (T.each = T.each || Math.max(1.2, (T.end - this.now()) / 1000 / T.list.length)), q = T.list[Math.min(T.list.length - 1, Math.floor(t / each))], P = PROPS[q.type].bounds, cy = q.y + P[4] * 0.55;
    if (T.at !== q) {                                    // the side with the most room
      T.at = q; T.a = 0; let best = 0;
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, h = this.world.ray(q.x, cy + 0.5, q.z, Math.sin(a) * 0.92, 0.38, Math.cos(a) * 0.92, 4, (c) => Math.hypot(c.prop.x - q.x, c.prop.z - q.z) < 0.4, true), d = h ? h.t : 4; if (d > best + 0.05) { best = d; T.a = a; } }
      T.d = Math.max(0.9, best - 0.35); T.t = performance.now();
    }
    const a = T.a + (performance.now() - T.t) / 1000 * 0.1;
    C.position.set(q.x + Math.sin(a) * 0.92 * T.d, cy + 0.5 + 0.38 * T.d, q.z + Math.cos(a) * 0.92 * T.d); C.lookAt(q.x, cy + 0.15, q.z);
    if (Math.abs(C.fov - 62) > 0.1) { C.fov = 62; C.updateProjectionMatrix(); }
  }

  showEnts(rt) {
    for (const [id, d] of this.dyn) {
      if (d.goneAt) { if (rt >= d.goneAt) { this.view.removeEnt(id); this.dyn.delete(id); } continue; }
      if (d.still) continue;
      const B = d.buf;
      while (B.length > 2 && B[1].t <= rt) B.shift();
      const a = B[0], b = B[1];
      if (!b) { if (!d.shown && rt < a.t) continue; this.place(id, a); d.shown = true; d.still = true; d.snap = false; if (d.poof) { this.poof(a); d.poof = 0; } continue; }
      if (!d.shown && rt < a.t) continue;
      d.shown = true;
      const q = rt <= a.t ? 0 : Math.min(1, (rt - a.t) / (b.t - a.t)), jump = Math.hypot(b.x - a.x, b.z - a.z) > 2;
      if (q >= 1) { this.place(id, b); if (a.type !== b.type || (d.poof && d.poof <= b.t)) { if (d.poof) this.poof(b); d.poof = 0; } B.shift(); d.still = B.length < 2; } else if (jump) this.place(id, a); else this.place(id, a, b, q);
    }
  }

  poof(s) { const b = bodyOf(PROPS[s.type]); this.view.fx.puff(s.x, s.y, s.z, b.r, b.h); this.sfx.play('morph', s, 0.7); }

  place(id, a, b, q) {
    const x = b ? lerp(a.x, b.x, q) : a.x, y = b ? lerp(a.y, b.y, q) : a.y, z = b ? lerp(a.z, b.z, q) : a.z, yaw = b ? a.yaw + angDiff(b.yaw, a.yaw) * q : a.yaw;
    let floor = y;
    if (y > 0.001) { const h = this.world.ray(x, y + 0.02, z, 0, -1, 0, 8, id, true); if (h && h.t > 0.06) floor = y + 0.02 - h.t; }
    this.view.setEnt(id, a.type, a.tint, x, y, z, yaw, this.world.zoneAt(x, z), floor);
  }

  people(rt, dt, x, y, z, speed) {
    const list = [], me = this.me;
    for (const [id, c] of this.chars) {
      const B = c.buf;
      while (B.length > 2 && B[1].t <= rt) B.shift();
      const a = B[0], b = B[1];
      if (!a || rt - B[B.length - 1].t > 160) { this.chars.delete(id); continue; }
      if (rt < a.t - 60) continue;
      const q = b ? Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t))) : 0, g = b || a;
      const px = lerp(a.x, g.x, q), py = lerp(a.y, g.y, q), pz = lerp(a.z, g.z, q), sp = b ? Math.hypot(b.x - a.x, b.z - a.z) / Math.max(0.02, (b.t - a.t) / 1000) : 0;
      c.speed = (c.speed || 0) + (sp - (c.speed || 0)) * Math.min(1, dt * 10); c.walk += c.speed * dt * 2.6; c.t += dt; c.blink -= dt; if (c.blink < -0.12) c.blink = 2 + Math.random() * 3;
      list.push({ id, x: px, y: py, z: pz, yaw: a.yaw + angDiff(g.yaw, a.yaw) * q, pitch: lerp(a.pitch, g.pitch, q), flags: g.f, hex: this.hex(id), jelly: jellyHex(id), name: this.name(id), walk: c.walk, speed: c.speed, blink: c.blink < 0, t: c.t });
    }
    if (!this.seeker && !me.ent && !me.caught) {
      this.face = this.face === undefined ? this.yaw : this.face;
      if (speed > 0.6) { const to = Math.atan2(-this.st.vx, -this.st.vz); this.face += angDiff(to, this.face) * Math.min(1, dt * 12); }
      const pt = performance.now() / 1000;
      list.push({ id: me.id, x, y, z, yaw: this.face, pitch: 0, flags: this.st.g ? FL.GROUND : 0, hex: this.hex(me.id), name: '', walk: this.walk, speed, blink: pt % 3.4 < 0.12, t: pt });
    }
    return list;
  }

  // ------------------------------------------------------------------ behind the menu: a small scene in the lobby

  menuScene() {
    this.world.clearProps(); this.view.clearEnts(); this.view.showOutline(null);
    const P = [['sofa', 0.2, 12.2, 3.5], ['plant', 1.3, 10.4, 0], ['vending', 1.35, 8.2, -Math.PI / 2], ['bin', 1.2, 6.9, 0], ['box', -1.2, 11.2, 0.5], ['chair', -2.6, 12.0, 2.7], ['globe', -3.5, 10.7, 0.6], ['cone', -0.3, 9.7, 0], ['backpack', -2.1, 10.2, 3.6], ['trophy', -4.6, 12.1, 2.8], ['gym_ball', -5.6, 10.9, 0], ['skateboard', -4.4, 9.4, 1.2], ['extinguisher', -7.2, 11.7, 0], ['box_big', -6.9, 12.8, 0.3], ['guitar', -1.9, 13, 3.1]];
    P.forEach(([id, x, z, yaw], i) => { const type = PROP_INDEX[id]; if (type !== undefined) this.placeEnt([i + 1, type, i, x, 0, z, yaw]); });
    this.menuT = 0;
  }

  menuFrame(dt) {
    const t = this.menuT = (this.menuT || 0) + dt, C = this.view.camera;
    const a = Math.sin(t * 0.11) * 0.35;
    C.rotation.order = 'YXZ'; C.position.set(-2.6 + Math.sin(a) * 4.6, 1.75 + Math.sin(t * 0.2) * 0.12, 11.2 - Math.cos(a) * 6.4);
    C.lookAt(-2.8, 0.95, 11.2);
    const w = innerWidth, h = innerHeight;                                  // the picture sits to the right of the buttons
    C.fov = 58; C.setViewOffset(w, h, -Math.min(0.2 * w, 300), 0, w, h);
    // two seekers wander about; whatever is behind their back gives a little hop
    const ppl = [0, 1].map((i) => {
      const w = t * 0.42 + i * Math.PI, x = -2.7 + Math.cos(w) * 1.9, z = 9.0 + Math.sin(w) * 0.7, yaw = Math.atan2(Math.sin(w) * 1.9, -Math.cos(w) * 0.7);
      return { id: 'm' + i, x, y: 0, z, yaw, pitch: 0, flags: FL.SEEKER | FL.GROUND, hex: PLAYER_COLOURS[i ? 1 : 0], jelly: jellyHex(i), name: '', walk: t * 4.2 + i, speed: 1.5, blink: (t + i) % 3 < 0.12, t: t + i };
    });
    if (Math.floor(t / 1.7) !== this.hopN) { this.hopN = Math.floor(t / 1.7); this.view.wobble(1 + Math.floor(Math.random() * 15), 0.16); }
    const z = this.world.zoneAt(C.position.x, C.position.z);
    this.view.begin(dt, this.map.sees[z]);
    this.view.drawPeople(ppl);
    this.view.end(dt, null);
  }
}
