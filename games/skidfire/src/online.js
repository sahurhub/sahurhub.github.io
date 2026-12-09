// SKIDFIRE - a match on the server, as this browser sees it. It looks like a Match to the rest of the page (game.js, the HUD),
// but the rules run on the server:
//   - you: your keys go to the server, and your movement and weapon run here at once with the same code (prediction). Each
//     answer from the server says which keys it has used; we take its state and run the newer keys again (reconciliation).
//     A small difference is smoothed out over a tenth of a second instead of jumping.
//   - everybody else: drawn about 0.1 s in the past, between two answers from the server (interpolation). The server tests your
//     shots against where you saw them then (lag compensation, server/room.js).
//   - what happens to others (shots, kills, rounds) is shown at that same moment, so it matches what you see; what happens to
//     you is shown at once.
import { Match } from '../shared/match.js';
import { makeMode } from '../shared/modes/make.js';
import { MOVE as M } from '../shared/config.js';
import { step as moveStep, copyPlayer } from '../shared/move.js';
import { stepLoadout, inHand } from '../shared/loadout.js';
import { WEAPONS, WEV, shotDir, kick } from '../shared/weapons.js';
import { hitBodies } from '../shared/hit.js';
import { placeBody, placeInfo, placeMode, placeMe } from '../shared/sync.js';

const TICK = M.tick, DELAY = 6, REACH = 250, TOP = 89 * Math.PI / 180;
const r4 = (v) => Math.round(v * 1e4) / 1e4;

export class OnlineMatch extends Match {
  // msg: the server's 'match' message. send(m): to the server.
  constructor(map, msg, send) {
    super(map, makeMode(msg.room.mode), msg.seed);
    this.online = true; this.room = msg.room; this.send = send;
    const info = msg.I.slice().sort((a, b) => a[0] - b[0]);
    for (const [, o] of info) { const q = this.add(o.name, { bot: o.bot, colour: o.colour, team: o.team }); placeInfo(q, o); q.died = q.alive ? 0 : 9; }
    this.me = this.players[msg.you];
    placeMode(this.mode, msg.M, this.players);
    for (const b of msg.B) { const q = this.players[b[0]]; if (q !== this.me) { placeBody(q, b); copyPlayer(q.was, q.p); } }
    if (msg.me) { placeMe(this.me.p, msg.me.p); copyPlayer(this.me.was, this.me.p); this.me.load = msg.me.l; this.me.yaw = msg.me.yaw; }
    this.ticks = msg.k; this.time = msg.T; this.over = msg.O || null; this.next = msg.next || 0;
    this.snaps = [{ k: msg.k, B: byId(msg.B) }]; this.serverK = msg.k; this.recvAt = this.now(); this.renderK = msg.k - DELAY; this.passed = msg.k;
    this.inbox = []; this.later = []; this.pending = []; this.outbox = []; this.seq = Math.max(0, msg.a ?? 0) + 1; this.fix = { x: 0, y: 0, z: 0 };
  }
  spawnAll() {}
  now() { return performance.now(); }                                         // (the tests give it a clock of their own)
  // A hidden tab draws nothing and runs no steps, so answers pile up: past a few seconds' worth, the older ones are used at once
  // without showing what happened in them (only what happened to you is kept).
  receive(m) { this.inbox.push(m); if (this.inbox.length > 96) this.squash(); }
  squash() {
    const old = this.inbox.splice(0, this.inbox.length - 8), ev = [];
    for (const s of old) this.apply(s, ev);
    this.held = (this.held || []).concat(ev.filter((e) => e.id === this.me.id && e.t !== 'shot' && e.t !== 'swing')).slice(-12);
    this.later.length = 0;
  }

  // ---------------------------------------------------------------- one step of 1/64 s
  step(inputs) {
    const ev = this.ev, me = this.me; ev.length = 0;
    if (this.held) { ev.push(...this.held); this.held = null; }
    for (const s of this.inbox) this.apply(s, ev);
    this.inbox.length = 0;
    const f = this.fix; f.x *= 0.86; f.y *= 0.86; f.z *= 0.86;
    if (!this.over) {
      this.time += TICK; this.ticks++;
      const B = this.mode;                                                  // the mode's clocks run on between answers
      if (B.phase !== undefined && B.t !== undefined) B.t += TICK;
      if (B.bomb && B.bomb.state === 'planted') B.bomb.left = Math.max(0, B.bomb.left - TICK);
    } else this.next = Math.max(0, this.next - TICK);
    this.others(ev);
    copyPlayer(me.was, me.p); me.pev = 0; me.wev = 0;
    if (me.hurt > 0) me.hurt -= TICK;
    if (!me.alive) { me.died += TICK; if (me.wait > 0) me.wait -= TICK; }
    else if (!this.over) this.predict(inputs[me.id], ev);
    this.flush(false);
    return ev;
  }

  // ---------------------------------------------------------------- my own keys
  predict(i, ev) {
    const me = this.me, mode = this.mode;
    const bits = mode.mask ? mode.mask(this, me, i.bits) : i.bits, yaw = r4(i.yaw), pitch = r4(i.pitch);     // exactly what the server gets
    const s = this.seq++;
    this.pending.push({ s, bits, yaw });
    if (!this.outbox.length) this.outS = s;
    this.outbox.push([i.bits, yaw, pitch]);
    me.yaw = yaw; me.pitch = Math.max(-TOP, Math.min(TOP, pitch));
    me.pev = moveStep(this.world, me.p, bits, me.yaw);
    const was = inHand(me.load); me.pu = was.up; me.pr = was.right;
    const wev = me.wev = stepLoadout(me.load, bits);
    if (me.guard > 0) { me.guard -= TICK; if (wev & (WEV.FIRE | WEV.SLASH | WEV.STAB)) me.guard = 0; }
    if (wev & WEV.FIRE) { this.guessShot(me, ev); this.flush(true); }
    if (wev & (WEV.SLASH | WEV.STAB)) { ev.push({ t: 'swing', id: me.id, kind: wev & WEV.STAB ? 'stab' : 'slash', hit: null, end: null, wall: null, guess: true }); this.flush(true); }
  }
  // my shot, shown at once: the same direction the server will use. Whether it hit somebody is the server's to say.
  guessShot(q, ev) {
    const p = q.p, ws = inHand(q.load), W = WEAPONS[ws.id], o = [p.x, p.y + p.eye, p.z], bodies = this.bodies(q);
    const ray = (d) => { const w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], REACH), far = w ? w.t : REACH, h = hitBodies(bodies, o, d, far), l = h ? h.t : far; return { end: [o[0] + d[0] * l, o[1] + d[1] * l, o[2] + d[2] * l], wall: !h && w ? { nx: w.nx, ny: w.ny, nz: w.nz, mat: w.block.mat } : null }; };
    if (W.pellets) {
      const ends = []; let d0 = null;
      for (let n = 0; n < W.pellets; n++) { const d = shotDir(ws, q.yaw, q.pitch, q.seed, n); if (!n) d0 = d; ends.push(ray(d)); }
      kick(ws);
      ev.push({ t: 'shot', id: q.id, weapon: ws.id, o, d: d0, end: ends[0].end, hit: null, wall: null, pellets: ends, hits: [], guess: true });
    } else {
      const d = shotDir(ws, q.yaw, q.pitch, q.seed); kick(ws);
      const r = ray(d);
      ev.push({ t: 'shot', id: q.id, weapon: ws.id, o, d, end: r.end, hit: null, wall: r.wall, guess: true });
    }
  }
  flush(now) {
    if (!this.outbox.length || (!now && this.outbox.length < 2)) return;
    this.send({ t: 'i', s: this.outS, v: Math.round(this.renderK * 10) / 10, f: this.outbox });
    this.outbox = [];
  }
  // the server's state of me after the keys it has used, then my newer keys again
  // (What you carry comes 4 times a second: in between, the one guessed here is kept, and it already has every key in it.)
  reconcile(a, S, born = false) {
    const me = this.me, p = me.p, bx = p.x, by = p.y, bz = p.z;
    placeMe(p, S.p); if (S.l) me.load = S.l;
    while (this.pending.length && this.pending[0].s <= a) this.pending.shift();
    for (const r of this.pending) {
      moveStep(this.world, p, r.bits, r.yaw);
      if (S.l && (stepLoadout(me.load, r.bits) & WEV.FIRE)) kick(inHand(me.load));
    }
    const dx = bx - p.x, dy = by - p.y, dz = bz - p.z, f = this.fix;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 2) { f.x += dx; f.y += dy; f.z += dz; } else f.x = f.y = f.z = 0;
    if (!born) { this.misses = (this.misses || 0) + (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 0.001 ? 1 : 0); this.checks = (this.checks || 0) + 1; }     // (for the tests)
  }

  // ---------------------------------------------------------------- answers from the server
  apply(s, ev) {
    const me = this.me;
    if (s.k > this.serverK) { this.serverK = s.k; this.recvAt = this.now(); }
    if (s.T != null && !this.over) this.time = s.T;
    if (s.I) for (const [id, o] of s.I) {
      const q = this.players[id]; if (!q) continue;
      const was = q.alive;
      if (q === me) { placeInfo(q, o); if (was && !q.alive) q.died = 0; }
      else { const al = q.alive; placeInfo(q, o); q.alive = al; }                // others are alive or not at the moment they are drawn
    }
    if (s.M) placeMode(this.mode, s.M, this.players);
    if (s.O) { if (!this.over) this.over = s.O; this.next = s.next || 0; }
    if (s.B) { this.snaps.push({ k: s.k, B: byId(s.B) }); if (this.snaps.length > 40) this.snaps.shift(); }
    let born = false;
    for (const e of s.E || []) {
      if (e.t === 'spawn' && e.id === me.id) { me.yaw = e.yaw; me.pitch = 0; this.pending.length = 0; born = true; }
      if (e.t === 'hurt' && e.id === me.id) { me.hurt = 0.5; me.hp = e.hp; }
      const mine = e.id === me.id || e.by === me.id;
      if ((e.t === 'shot' || e.t === 'swing') && e.id === me.id) e.echo = true;     // my own: already shown, only the hits are new
      if (mine || e.t === 'end') ev.push(e); else this.later.push(e);
    }
    if (s.me && me.alive) this.reconcile(s.a, s.me, born);
    if (born) { copyPlayer(me.was, me.p); this.fix.x = this.fix.y = this.fix.z = 0; }      // came in somewhere new: no smoothing from where you were
  }

  // ---------------------------------------------------------------- everybody else, a little in the past
  others(ev) {
    const now = this.now(), want = this.serverK + (now - this.recvAt) / 1000 / TICK - DELAY;
    this.renderK += 1;
    if (Math.abs(want - this.renderK) > 8) this.renderK = want; else this.renderK += (want - this.renderK) * 0.06;
    const S = this.snaps, k = this.renderK;
    let a = S[0], b = null;
    for (let i = S.length - 1; i >= 0; i--) if (S[i].k <= k) { a = S[i]; b = S[i + 1] || null; break; }
    const f = b ? Math.max(0, Math.min(1, (k - a.k) / (b.k - a.k))) : 0, fresh = a.k !== this.passed; this.passed = a.k;
    for (const q of this.players) {
      if (q === this.me) continue;
      const A = a.B[q.id]; if (!A) continue;
      copyPlayer(q.was, q.p);
      placeBody(q, A, b && b.B[q.id], f);
      const al = !!(A[10] & 1);
      if (q.alive && !al) q.died = 0; else if (!al) q.died += TICK;
      q.alive = al; q.pev = fresh ? A[17] : 0; q.wev = fresh ? A[18] : 0;
      if (q.hurt > 0) q.hurt -= TICK;
    }
    while (this.later.length && this.later[0].k <= k) { const e = this.later.shift(); if (e.t === 'hurt') { const q = this.players[e.id]; if (q) q.hurt = 0.5; } ev.push(e); }
  }
}

function byId(list) { const o = []; for (const b of list) o[b[0]] = b; return o; }
