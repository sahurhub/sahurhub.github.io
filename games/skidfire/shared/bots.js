// SKIDFIRE - bots. A bot gives the match exactly what a player gives it: key bits and where it looks. Nothing else.
// So the speed cap, the slide cooldown and the accuracy rule hold for bots in the same way, and the server can run them in step 4.
//
// THE ACCURACY RULE FOR BOTS: where a bot aims = the exact direction to its target + an error. The error only depends on the
// bot's level, the time since it saw the target, chance, and how the TARGET moves. It never depends on how the bot itself moves:
// a bot that runs, slides or jumps aims exactly as well as one that stands still. tools/tests.js checks this.
import { MOVE as M, K } from './config.js';
import { WEAPONS, WEV } from './weapons.js';
import { inHand } from './loadout.js';
import { newPlayer, copyPlayer, step as moveStep } from './move.js';
import { WALK, JUMP } from './nav.js';
import { rng } from './match.js';

const DEG = Math.PI / 180, DT = M.tick, TOP = 88 * DEG;

// how good a bot is. Angles in degrees, times in seconds.
// react: seconds before the first shot. flick: how far off the first turn lands. wobble: unsteadiness that stays. head: share of
// fights where it goes for the head. strafe: share of a fight spent stepping sideways (the rest it stands and shoots).
// slide / jump: how often it slides or jumps. The user found the first bots too strong and too jumpy (2026-12-09), so all of this
// was turned down a lot; Hard is about what Normal was.
export const LEVELS = {
  easy: {
    name: 'Easy', react: [0.75, 1.2], turn: 220, flick: 7, wobble: 2.8, settle: 0.9, delay: 0.3, adapt: 0.75, recoil: 0.65, head: 0.02, tap: 0.38, shake: 2.2,
    fov: 48, burst: [2, 4], pause: [0.6, 1.1], slide: 0.08, jump: 0.01, hear: 16, sure: 2.0, knife: 0.03, strafe: 0.1, fightSlide: 0,
  },
  normal: {
    name: 'Normal', react: [0.5, 0.85], turn: 320, flick: 5.2, wobble: 1.9, settle: 0.62, delay: 0.24, adapt: 0.58, recoil: 0.72, head: 0.06, tap: 0.22, shake: 1.3,
    fov: 56, burst: [3, 6], pause: [0.4, 0.75], slide: 0.25, jump: 0.02, hear: 24, sure: 1.7, knife: 0.05, strafe: 0.25, fightSlide: 0.1,
  },
  hard: {
    name: 'Hard', react: [0.3, 0.48], turn: 480, flick: 2.4, wobble: 0.65, settle: 0.32, delay: 0.15, adapt: 0.36, recoil: 0.85, head: 0.2, tap: 0, shake: 0.3,
    fov: 66, burst: [4, 9], pause: [0.22, 0.45], slide: 0.6, jump: 0.05, hear: 32, sure: 1.4, knife: 0.06, strafe: 0.5, fightSlide: 0.25,
  },
};

// Made-up names, none of them belongs to anybody real.
export const NAMES = ['Rivet', 'Kestrel', 'Brine', 'Tallow', 'Fennel', 'Cobble', 'Marlow', 'Thistle', 'Quill', 'Basalt', 'Juniper', 'Sprocket', 'Gravel', 'Ledger', 'Tamsin', 'Wren', 'Halyard', 'Sorrel', 'Flint', 'Ochre', 'Bramble', 'Cinder', 'Moss', 'Pewter'];
export const COLOURS = ['#2fb3a6', '#e8c547', '#8e6ae0', '#e0485a', '#4a8fe7', '#86c23c', '#e86fb4', '#d9dcd2', '#a8743c', '#5fd0e8', '#f08a3c'];

const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// which main weapon a bot takes, and how often (the sniper rifle is rarer)
const PICKS = [['rifle', 3], ['halberd', 2], ['wasp', 2], ['breaker', 1.4], ['longreach', 0.8]];
// how close a bot wants to be to shoot with each kind of weapon (metres): it closes in when further away
const RANGE = { Rifle: 26, SMG: 15, Shotgun: 8, Sniper: 70, Pistol: 18 };

// All the bots of one match.
export class Bots {
  constructor(match, nav) { this.match = match; this.nav = nav; this.list = []; this.inputs = []; }
  add(q, level = 'normal') { const b = new Brain(this, q, LEVELS[level] || LEVELS.normal, level); this.list.push(b); b.choose(); if (this.match.mode.pick) q.load = this.match.loadout(q); return b; }
  // fills inputs[id] for every bot, for the next step
  think(inputs) { for (const b of this.list) inputs[b.q.id] = b.step(); return inputs; }
  // what happened in the last step: shots can be heard, getting hurt makes a bot look round
  hear(ev) { for (const e of ev) { if (e.t === 'spawn') { const b = this.list.find((x) => x.q.id === e.id); if (b) b.alive = false; continue; } for (const b of this.list) b.hear(e); } }      // a spawn (Bomb Defusal: a new round) starts the bot afresh
}

class Brain {
  constructor(all, q, L, level) {
    this.all = all; this.match = all.match; this.nav = all.nav; this.q = q; this.L = L; this.level = level;
    const s = (all.match.seed * 977 + q.id * 7919) | 0;
    this.R = rng(s);                 // decisions: where to go, when to slide
    this.A = rng(s ^ 0x5bd1e995);    // aim errors: its own numbers, so that moving can never change them
    this.out = { bits: 0, yaw: 0, pitch: 0 };
    this.wobble = [0, 1, 2, 3].map(() => ({ f: 0.6 + this.A() * 1.1, p: this.A() * 6.283 }));
    this.alive = false; this.t = 0; this.ghost = newPlayer(); this.aimAt = [0, 0, 0];
  }
  rand(a, b) { return a + (b - a) * this.R(); }
  // a weapon for the next life (when the mode lets players pick)
  choose() {
    if (!this.match.mode.pick) return;
    let r = this.R() * PICKS.reduce((s, p) => s + p[1], 0), main = 'rifle';
    for (const [id, w] of PICKS) { r -= w; if (r <= 0) { main = id; break; } }
    this.q.pick.main = main; this.q.pick.pistol = this.R() < 0.6 ? 'pip' : 'mallet';
  }
  main() { return this.q.load.slots[0]; }

  // ---------------------------------------------------------------- a new life
  born() {
    const q = this.q;
    this.look = { yaw: q.yaw, pitch: 0 };
    this.target = null; this.lost = null; this.heard = null; this.shotBy = null;
    this.path = null; this.pi = 0; this.goal = -1; this.plan = 0; this.repath = 0;
    this.keys = 0; this.slideOn = false; this.side = this.R() < 0.5 ? 1 : -1; this.sideT = 0; this.hop = 0; this.strafing = false;
    this.stuck = 0; this.from = { x: q.p.x, z: q.p.z, t: 0 }; this.blocked = 0;
    this.burst = 0; this.wait = 0; this.react = 0; this.gapT = 0; this.off = { y: 0, p: 0 }; this.miss = { y: 0, p: 0 }; this.est = { x: 0, y: 0, z: 0 };
    this.knifer = this.match.mode.id !== 'gungame' && !this.match.mode.bomb && this.R() < this.L.knife; this.using = false; this.watch = null; this.jobNow = null; this.wantSlot = this.knifer ? K.SLOT3 : 0; this.slotT = this.knifer ? 0.8 : 0;
    this.hold = 0; this.holdFor = this.rand(this.L.pause[0], this.L.pause[1]) * 0.7;
    this.reloadT = 0; this.part = 'body'; this.since = 0; this.fightSlide = 0; this.chainOk = false; this.chainT = -9; this.dist = 10; this.seen = false;
  }

  // ---------------------------------------------------------------- one step of 1/64 s
  step() {
    const q = this.q, o = this.out;
    if (!q.alive) { if (this.alive && this.R() < 0.35) this.choose(); this.alive = false; o.bits = 0; o.yaw = q.yaw; o.pitch = q.pitch; return o; }
    if (!this.alive) { this.alive = true; this.born(); }
    if (this.match.mode.frozen?.()) { o.bits = 0; o.yaw = this.look.yaw; o.pitch = this.look.pitch; return o; }     // Bomb Defusal: everybody waits for the round to start
    this.t += DT;
    if ((this.match.ticks + q.id) % 4 === 0) this.think();          // looking round and deciding: 16 times a second
    this.track();                                                    // the aim error: never looks at how the bot itself moves
    this.drive();                                                    // the movement keys
    this.aim();                                                      // where to look: the exact direction from where the eyes will be, plus the error
    this.trigger();
    return o;
  }
  // for tests: the aim error right now, in radians
  error() { return { y: this.off.y, p: this.off.p }; }

  // ---------------------------------------------------------------- seeing
  foes() { const m = this.match, q = this.q; return m.players.filter((o) => o !== q && o.alive && (!m.mode.foes || m.mode.foes(q, o))); }

  think() {
    const q = this.q, p = q.p, L = this.L, m = this.match;
    const job = this.jobNow = m.mode.bomb ? this.job() : null, busy = job && job.use && job.urgent;      // defusing at the last moment: no time to look round
    // who can I see? In front of me (or very close, or I was just shot), not behind a wall
    let best = null, bd = Infinity, keep = false;
    for (const o of busy ? [] : this.foes()) {
      const dx = o.p.x - p.x, dz = o.p.z - p.z, d = Math.hypot(dx, dz, o.p.y - p.y);
      if (d > 80) continue;
      const ang = Math.abs(wrap(yawTo(dx, dz) - this.look.yaw)) / DEG;
      const aware = d < 3.5 || ang < L.fov || o === this.target || (this.shotBy && this.shotBy.id === o.id && this.t - this.shotBy.t < 1.2);
      if (!aware || !m.sees(q, o)) continue;
      const score = d * (o.guard > 0 ? 3 : 1) * (o === this.target ? 0.6 : 1);
      if (score < bd) { bd = score; best = o; keep = o === this.target; }
    }
    if (best && !keep) this.spot(best);
    if (!best && this.target) { const T = this.target; this.lost = { x: T.p.x, y: T.p.y, z: T.p.z, t: this.t, id: T.id }; this.target = null; this.burst = 0; }
    this.seen = !!best;

    // where to go
    this.plan -= 4 * DT; this.repath -= 4 * DT;
    const T = this.target;
    let goal = null;
    if (T) {
      const d = Math.hypot(T.p.x - p.x, T.p.z - p.z);
      if (this.knife() || d > this.range()) goal = [T.p.x, T.p.y, T.p.z];          // close in
    } else if (job && job.firm) goal = null;                                                       // the bomb carrier and a defuser do not wander off after noises
    else if (this.lost && this.t - this.lost.t < 5) goal = [this.lost.x, this.lost.y, this.lost.z];
    else if (this.heard && this.t - this.heard.t < 6) goal = [this.heard.x, this.heard.y, this.heard.z];
    if (T || goal) this.using = false;
    if (goal) this.go(goal[0], goal[1], goal[2], T ? 0.5 : 1.5);
    else if (job && !T) this.work(job);
    else if (!this.path || this.pi >= this.path.length || this.plan <= 0) this.roam();
    else if (this.repath <= 0) this.go(...this.goalAt(), 2.5);

    // stuck? (wanted to move, hardly moved in a second)
    this.from.t += 4 * DT;
    if (this.from.t >= 1) {
      const moved = Math.hypot(p.x - this.from.x, p.z - this.from.z);
      if (this.keys & (K.F | K.B | K.L | K.R) && moved < 0.35) this.stuck++; else this.stuck = 0;
      if (this.stuck === 1) { this.hop = 1; this.path = null; }
      else if (this.stuck === 2) { this.roam(); this.side = -this.side; }
      else if (this.stuck >= 3) { this.roam(true); this.stuck = 0; }
      this.from.x = p.x; this.from.z = p.z; this.from.t = 0;
    }

    // weapons: take out the right one, reload when it is quiet
    const ws = inHand(q.load), close = T && Math.hypot(T.p.x - p.x, T.p.z - p.z) < 2.4, S = q.load.slots, L0 = q.load.list;
    if (!this.knifer) {
      const gun = S[0] && L0[S[0]], pistol = S[1] && L0[S[1]], ok = (w) => w && (w.mag > 0 || w.reserve > 0);
      const want = ok(gun) && !(close && gun.reload > 0) && !(close && !gun.mag) ? 0 : ok(pistol) && !(close && pistol.reload > 0) ? 1 : S.indexOf('knife');
      if (want >= 0 && S[want] && q.load.now !== S[want] && !(want === 0 && q.load.now === S[1] && T && pistol && pistol.mag > 0)) this.wantSlot = [K.SLOT1, K.SLOT2, K.SLOT3][want];
    }
    const W = WEAPONS[q.load.now];
    if (!T && !W.melee && ws.mag < W.mag * 0.45 && ws.reserve > 0 && !ws.reload && this.t - (this.lost ? this.lost.t : -9) > 1.2) this.reloadT = 0.1;
  }

  knife() { return this.q.load.now === 'knife' || this.knifer; }

  // ---------------------------------------------------------------- Bomb Defusal: where to be when there is nobody to fight
  // { at: [x, y, z], near: metres, use: hold E there, urgent, firm: ignore noises, look: [x, y, z] to keep watch on }
  job() {
    const m = this.match, B = m.mode, q = this.q, b = B.bomb;
    if (B.phase !== 'live' || !B.sites.length) return null;
    const att = q.team === B.attack, mates = m.players.filter((o) => o.alive && o.team === q.team);
    const byBomb = () => mates.slice().sort((a, c) => Math.hypot(a.p.x - b.x, a.p.z - b.z) - Math.hypot(c.p.x - b.x, c.p.z - b.z));
    const home = m.map.sides[0], west = [home[0][0], home[0][1] + 1.5, home[0][2]];
    if (b.state === 'dropped' && att && byBomb().indexOf(q) < 2) return { at: [b.x, b.y, b.z], near: 0.8, firm: true };
    if (b.state === 'planted') {
      const at = { x: b.x, y: b.y, z: b.z, id: 'bomb' }, look = [b.x, b.y + 0.8, b.z];
      if (att) return { at: this.place('guard', at, 11), near: 2, look };
      if (byBomb()[0] === q) { const short = b.left < (q.kit ? B.rules.kit : B.rules.defuse) + 1.5; return { at: [b.x, b.y, b.z], near: 1.25, use: true, urgent: short, firm: true }; }
      return { at: this.place('cover', at, 8), near: 2.5, look };
    }
    if (b.state === 'defused' || b.state === 'exploded') return null;
    if (att) {
      const s = B.sites.find((x) => x.id === B.aim) || B.sites[0];
      if (b.state === 'carried' && b.carrier === q.id) return { at: this.place('plant', s), near: 0.7, use: !!B.siteAt(q.p), firm: true };
      return { at: this.place('take', s), near: 3 };
    }
    const all = m.players.filter((o) => o.team === q.team), s = B.sites[(all.indexOf(q) + B.split) % B.sites.length];
    return { at: this.place('hold', s), near: 2.5, look: west };
  }
  // a place for that job: inside a site, or round a point (r metres), on the walking map. Kept for the rest of the round.
  place(kind, w, r = 0) {
    const B = this.match.mode, key = kind + (w.id || '') + B.round + ',' + Math.round(w.x || 0) + ',' + Math.round(w.z || 0);
    if (this.spotKey === key) return this.spotAt;
    const n = this.nav, W = this.match.world, pts = [];
    if (w.x0 !== undefined) {
      for (const a of n.good) if (n.X[a] > w.x0 + 0.9 && n.X[a] < w.x1 - 0.9 && n.Z[a] > w.z0 + 0.9 && n.Z[a] < w.z1 - 0.9 && Math.abs(n.Y[a] - w.y) < 0.5 && n.C[a] === 2) pts.push(a);
    } else {
      for (const a of n.good) {
        const dx = w.x - n.X[a], dy = w.y + 0.5 - n.Y[a] - 1.5, dz = w.z - n.Z[a], d = Math.hypot(dx, dz);
        if (d < r * 0.35 || d > r || Math.abs(n.Y[a] - w.y) > 2.5 || n.C[a] !== 2) continue;
        const l = Math.hypot(dx, dy, dz); if (!W.ray(n.X[a], n.Y[a] + 1.5, n.Z[a], dx / l, dy / l, dz / l, l - 0.3)) pts.push(a);      // from there you can see it
      }
    }
    const a = pts.length ? pts[Math.floor(this.R() * pts.length)] : n.near(w.x ?? (w.x0 + w.x1) / 2, w.y, w.z ?? (w.z0 + w.z1) / 2, true);
    this.spotKey = key; this.spotAt = a >= 0 ? [n.X[a], n.Y[a], n.Z[a]] : [w.x ?? (w.x0 + w.x1) / 2, w.y, w.z ?? (w.z0 + w.z1) / 2];
    return this.spotAt;
  }
  // go to the job's place; once there, stand still and hold E, or keep watch
  work(j) {
    const p = this.q.p, d = Math.hypot(j.at[0] - p.x, j.at[2] - p.z);
    if (d > j.near || Math.abs(j.at[1] - p.y) > 1.5) { this.using = false; this.watch = null; this.go(j.at[0], j.at[1], j.at[2], 2); return; }
    this.path = null; this.using = !!j.use; this.watch = j.look || null;
  }
  range() { const W = WEAPONS[this.q.load.now]; return RANGE[W.kind] || 26; }

  // a new target: the bot needs a moment to react, and its first turn lands a bit off
  spot(o) {
    const L = this.L, A = this.A;
    this.target = o; this.since = 0; this.burst = 0; this.wait = 0;
    this.react = L.react[0] + (L.react[1] - L.react[0]) * A();
    this.part = A() < L.head ? 'head' : 'body';
    this.est.x = this.est.y = this.est.z = 0;                         // it does not know yet how they move
    const ex = this.exact(o, this.q.p); this.off.y = wrap(this.look.yaw - ex.yaw); this.off.p = this.look.pitch - ex.pitch;
    const a = A() * 6.283, r = L.flick * DEG * (0.4 + 0.6 * A()); this.miss.y = Math.cos(a) * r; this.miss.p = Math.sin(a) * r * 0.6;
  }

  // ---------------------------------------------------------------- aiming
  // the exact direction from eyes at e (a move state) to the part of o the bot wants to hit, where the bot believes o is
  exact(o, e) {
    const L = this.L, op = o.p, a = this.aimAt;
    // the bot sees o a moment late, and only slowly learns how o is moving: o changing direction throws its aim off
    const h = this.part === 'head' ? op.h - 0.155 : op.h * 0.56;           // the body: aimed at the belly, so a wobble up does not land on the head
    a[0] = op.x + (this.est.x - op.vx) * L.delay; a[1] = op.y + h + (this.est.y - op.vy) * L.delay * 0.5; a[2] = op.z + (this.est.z - op.vz) * L.delay;
    const dx = a[0] - e.x, dy = a[1] - (e.y + e.eye), dz = a[2] - e.z;
    return { yaw: yawTo(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), d: Math.hypot(dx, dy, dz) };
  }

  // The aim error. It only follows time, chance and the target: nothing in here knows how the bot itself moves.
  track() {
    const L = this.L, T = this.target;
    if (!T || !T.alive) return;
    this.since += DT;
    // what the bot knows about how the target moves follows the real thing slowly
    const k = 1 - Math.exp(-DT / L.adapt); this.est.x += (T.p.vx - this.est.x) * k; this.est.y += (T.p.vy - this.est.y) * k; this.est.z += (T.p.vz - this.est.z) * k;
    // the first turn lands off by "miss", which then shrinks; a small unsteadiness stays
    const m = Math.exp(-this.since / L.settle), t = this.t;
    let wy = 0, wp = 0; for (let i = 0; i < 2; i++) { const w = this.wobble[i], v = this.wobble[i + 2]; wy += Math.sin(t * w.f * 6.283 + w.p); wp += Math.sin(t * v.f * 6.283 + v.p); }
    const gy = this.miss.y * m + wy * 0.5 * L.wobble * DEG, gp = this.miss.p * m + wp * 0.35 * L.wobble * DEG;
    // move the error towards that, no faster than the bot can turn (a flick slows down at the end)
    const dy = gy - this.off.y, dp = gp - this.off.p, l = Math.hypot(dy, dp), most = L.turn * DEG * DT;
    if (this.since > 0.04 && l > 0) { const s = Math.min(most, l * Math.min(1, 14 * DT)) / l; this.off.y += dy * s; this.off.p += dp * s; }
  }

  aim() {
    const q = this.q, L = this.L, T = this.target, o = this.out, lk = this.look, ws = inHand(q.load);
    const ry = ws.right * DEG * L.recoil, rp = ws.up * DEG * L.recoil;      // holding the recoil down. Never fully, so a long spray still climbs a little.
    if (T && T.alive) {
      // where will the eyes be when the bullet leaves? Run this bot's own movement one step ahead on a copy. Twice, because
      // where it goes also depends on where it looks. So running, sliding and jumping are fully made up for.
      let ex = null;
      for (let i = 0; i < 2; i++) {
        copyPlayer(this.ghost, q.p); moveStep(this.match.world, this.ghost, this.keys, wrap(lk.yaw + ry));
        ex = this.exact(T, this.ghost);
        lk.yaw = wrap(ex.yaw + this.off.y); lk.pitch = clamp(ex.pitch + this.off.p, -TOP, TOP);
      }
      this.dist = ex.d;
    } else {
      // look where we are going, or at the place where somebody was
      const want = this.lookWant();
      if (want) {
        const dy = wrap(want.yaw - lk.yaw), dp = want.pitch - lk.pitch, most = L.turn * 0.45 * DEG * DT;
        lk.yaw = wrap(lk.yaw + clamp(dy * 0.12, -most, most)); lk.pitch += clamp(dp * 0.1, -most, most);
      }
    }
    o.yaw = wrap(lk.yaw + ry); o.pitch = clamp(lk.pitch - rp, -TOP, TOP);
  }

  lookWant() {
    const p = this.q.p;
    const at = (x, y, z) => { const dx = x - p.x, dz = z - p.z; return Math.hypot(dx, dz) < 0.3 ? null : { yaw: yawTo(dx, dz), pitch: clamp(Math.atan2(y - p.y - p.eye, Math.hypot(dx, dz)), -0.5, 0.5) }; };
    if (this.shotBy && this.t - this.shotBy.t < 1) return at(this.shotBy.x, this.shotBy.y + 1.4, this.shotBy.z);
    if (this.lost && this.t - this.lost.t < 2.5) return at(this.lost.x, this.lost.y + 1.4, this.lost.z);
    if (this.watch && (!this.path || this.pi >= this.path.length)) return at(this.watch[0], this.watch[1], this.watch[2]);
    const n = this.nav, P = this.path;
    if (P && this.pi < P.length) { const j = Math.min(P.length - 1, this.pi + 6), a = P[j]; return at(n.X[a], n.Y[a] + 1.55, n.Z[a]); }
    return null;
  }

  // ---------------------------------------------------------------- shooting and the knife
  trigger() {
    const q = this.q, o = this.out, T = this.target, L = this.L, ws = inHand(q.load);
    let fire = false, alt = false;
    if (this.react > 0 && T) this.react -= DT;
    if (this.wait > 0) this.wait -= DT;
    if (T && T.alive && this.seen && this.react <= 0) {
      const d = this.dist || 1, err = Math.hypot(this.off.y, this.off.p);
      if (q.load.now === 'knife') {
        const near = Math.hypot(T.p.x - q.p.x, T.p.z - q.p.z);
        const behind = -Math.sin(T.yaw) * (q.p.x - T.p.x) - Math.cos(T.yaw) * (q.p.z - T.p.z) < -0.3 * near;
        if (near < 1.55 && err < 0.35) { if (behind && near < 1.3) alt = true; else fire = true; }
      } else if (WEAPONS[ws.id].scope && ws.scope < 1 && !ws.reload && ws.draw <= 0) {
        // the sniper rifle: scope in first (a fresh right click), then shoot once it is all the way in
        if (!ws.zoom && !(q.load.was & K.ALT)) alt = true;
      } else if (!ws.reload && ws.draw <= 0 && ws.mag > 0 && !(T.guard > 0)) {
        // a shot left in the last step: one less in this burst, and a short gap before the next (Easy and Normal tap instead of spraying)
        if ((q.wev & WEV.FIRE) && this.burst > 0) {
          // a nervous hand: each shot throws the aim off a little, by chance (its own numbers, never its own movement)
          if (L.shake) { const a = this.A() * 6.283, r = L.shake * DEG * (0.5 + 0.5 * this.A()); this.off.y += Math.cos(a) * r; this.off.p += Math.sin(a) * r * 0.7; }
          this.burst--; this.gapT = Math.max(L.tap ? this.rand(L.tap * 0.8, L.tap * 1.3) : 0, WEAPONS[ws.id].auto ? 0 : 2 * DT);
          if (this.burst <= 0) { this.burst = 0; this.wait = this.rand(L.pause[0], L.pause[1]) * (d > 25 ? 1.4 : 1); }
        }
        // fire when it believes it is on target: the target is about half a metre wide
        const sure = Math.atan(0.24 / d) * L.sure + 0.2 * DEG;
        if (this.burst > 0) fire = this.gapT <= 0;
        else if (this.wait <= 0 && err < sure && ws.mag + ws.reserve === 1 && (this.hold += DT) < this.holdFor) { /* the last bullet (One Shot): hold the aim a moment first */ }
        else if (this.wait <= 0 && err < sure) {
          this.hold = 0; this.holdFor = this.rand(L.pause[0], L.pause[1]) * 0.7;
          const W = WEAPONS[ws.id], one = !W.auto && W.rpm < 200;             // pump, bolt and the heavy pistol: one shot, then think again
          const n = one ? [1, 1] : d > 32 ? [1, 3] : d > 16 ? [Math.min(3, L.burst[0]), Math.max(4, L.burst[0] + 1)] : L.burst;
          this.burst = Math.round(this.rand(n[0], n[1])); fire = true;
        }
      }
    } else this.burst = 0;
    if (this.gapT > 0) this.gapT -= DT;
    let b = this.keys & ~(K.FIRE | K.ALT | K.RELOAD | K.SLOT1 | K.SLOT2 | K.SLOT3);
    if (fire) b |= K.FIRE;
    if (this.using) b = (b & ~(K.F | K.B | K.L | K.R | K.JUMP | K.C | K.FIRE)) | K.USE;
    if (alt) b |= K.ALT;
    if (this.reloadT > 0) { this.reloadT -= DT; b |= K.RELOAD; }
    if (this.slotT > 0) this.slotT -= DT;
    if (this.wantSlot && this.slotT <= 0) { const id = q.load.slots[[K.SLOT1, K.SLOT2, K.SLOT3].indexOf(this.wantSlot)]; if (id && q.load.now !== id) b |= this.wantSlot; this.wantSlot = 0; }
    o.bits = b;
  }

  // ---------------------------------------------------------------- moving
  // a path to the nav point nearest to (x, y, z)
  go(x, y, z, again) {
    const n = this.nav, p = this.q.p, g = this.goal;
    if (this.path && this.repath > 0 && g >= 0 && Math.hypot(n.X[g] - x, n.Z[g] - z) < 2.5 && Math.abs(n.Y[g] - y) < 1.5) return;      // still about the same place
    const a = n.near(p.x, p.y, p.z), b = n.near(x, y, z, true);
    if (a < 0 || b < 0) { this.path = null; return; }
    const P = a === b ? [a] : n.path(a, b);
    this.path = P; this.pi = 0; this.goal = b; this.repath = again; this.plan = 12;
  }
  goalAt() { const n = this.nav, g = this.goal; return [n.X[g], n.Y[g], n.Z[g]]; }

  // somewhere else on the map, not too close
  roam(any = false) {
    const n = this.nav, p = this.q.p;
    for (let i = 0; i < 12; i++) {
      const g = n.good[Math.floor(this.R() * n.good.length)], d = Math.hypot(n.X[g] - p.x, n.Z[g] - p.z);
      if (any || (d > 12 && d < 45) || i === 11) { this.path = null; this.goal = -1; this.go(n.X[g], n.Y[g], n.Z[g], 3); this.plan = 10 + this.R() * 8; return; }
    }
  }

  // the keys for this step
  drive() {
    const q = this.q, p = q.p, n = this.nav, L = this.L, T = this.target, fight = T && T.alive && this.seen;
    if (this.using) { this.keys = 0; return; }
    let bits = 0, mx = 0, mz = 0, slide = false, low = 0;
    if (this.t - this.chainT > 1.2) { this.chainT = this.t; this.chainOk = this.R() < L.slide; }        // in the mood for a slide chain?
    // 1. which way: along the path
    const P = this.path, d = this.dist || 10;
    const R = this.range();
    if (P && this.pi < P.length && !(fight && !this.knife() && d <= R)) {
      // the point to run to: skip points that are reached, and look ahead along straight bits
      while (this.pi < P.length) { const a = P[this.pi]; if (Math.hypot(n.X[a] - p.x, n.Z[a] - p.z) < 0.55 && Math.abs(n.Y[a] - p.y) < 1.2) this.pi++; else break; }
      if (this.pi < P.length) {
        const a = P[this.pi], prev = this.pi > 0 ? P[this.pi - 1] : -1, kind = prev >= 0 ? n.kind(prev, a) : WALK;
        let to = this.pi;
        if (kind === WALK) for (let j = this.pi + 1; j < Math.min(P.length, this.pi + 5); j++) { if (n.kind(P[j - 1], P[j]) !== WALK || Math.abs(n.Y[P[j]] - p.y) > 0.4) break; to = j; }
        const b = P[to]; mx = n.X[b] - p.x; mz = n.Z[b] - p.z;
        // a jump: take off when close to the edge, running towards the far side
        if (kind === JUMP && prev >= 0 && p.g && Math.hypot(n.X[prev] - p.x, n.Z[prev] - p.z) < 0.9) bits |= K.JUMP;
        // low places: crouch, or slide where only a slide fits
        for (let j = this.pi; j < Math.min(P.length, this.pi + 4); j++) low = Math.max(low, 2 - n.C[P[j]]);
        // a long straight run ahead: chain slides
        if (!low && p.g && this.chainOk && this.straight(P)) slide = true;
      } else this.path = null;
    }
    if (fight && this.knife()) {
      // knife: run straight at them once they are close
      const tx = T.p.x - p.x, tz = T.p.z - p.z;
      if (Math.hypot(tx, tz) < 5) { mx = tx; mz = tz; slide = Math.hypot(tx, tz) > 3 && this.chainOk; }
    } else if (fight) {
      // fighting: mostly stand and shoot; now and then step to the side, and on Hard sometimes a slide or a jump.
      // Closing in only from far away.
      const tx = T.p.x - p.x, tz = T.p.z - p.z, l = Math.hypot(tx, tz) || 1;
      this.sideT -= DT;
      if (this.sideT <= 0) {
        this.strafing = this.R() < L.strafe; this.side = this.R() < 0.6 ? -this.side : this.side; this.sideT = this.strafing ? this.rand(0.4, 0.9) : this.rand(0.7, 1.6);
        if (this.R() < L.fightSlide) this.fightSlide = 0.5; if (this.R() < L.jump) this.hop = 1;
      }
      let sx = 0, sz = 0;
      if (this.strafing) { sx = -tz / l * this.side; sz = tx / l * this.side; if (!this.room(sx, sz)) { this.side = -this.side; sx = -sx; sz = -sz; if (!this.room(sx, sz)) sx = sz = 0; } }
      const close = d < Math.min(7, R * 0.4) ? -0.5 : d > R ? 0.8 : 0;
      if (close > 0 && (mx || mz)) { const ml = Math.hypot(mx, mz); mx = mx / ml * close + sx; mz = mz / ml * close + sz; }
      else { mx = sx + tx / l * close; mz = sz + tz / l * close; if (close < 0 && !this.room(tx / l * close, tz / l * close)) { mx = sx; mz = sz; } }
      slide = this.fightSlide > 0; if (this.fightSlide > 0) this.fightSlide -= DT;
    }
    // 2. keys for that direction, as seen from where the bot looks (8 directions, like a keyboard)
    if (mx || mz) {
      const a = wrap(yawTo(mx, mz) - this.look.yaw), s = Math.round(a / (Math.PI / 4)) & 7;
      bits |= [K.F, K.F | K.L, K.L, K.B | K.L, K.B, K.B | K.R, K.R, K.F | K.R][s];
    }
    // 3. sliding: press C (a fresh press), keep it down while the slide runs, let go when it ends, and press again
    const fast = Math.hypot(p.vx, p.vz) >= M.run * 0.84;
    if (low === 2) slide = true;
    if (p.slide > 0) { if (slide || low) bits |= K.C; }
    else if (low === 1 && !(slide && fast)) bits |= K.C;                                      // crouch through
    else if (slide && fast && p.g && p.cd <= 0 && !(p.was & K.C)) bits |= K.C;                // only a fresh press starts a slide
    // jumping: a press for one step only
    if (this.hop) { if (p.g) bits |= K.JUMP; this.hop = 0; }
    if ((bits & K.JUMP) && (p.was & K.JUMP)) bits &= ~K.JUMP;
    this.keys = bits;
  }

  // Is the path ahead a long, straight, open run (worth sliding)?
  straight(P) {
    const n = this.nav, p = this.q.p, sp = Math.hypot(p.vx, p.vz);
    if (sp < 1) return false;
    const vx = p.vx / sp, vz = p.vz / sp;
    let len = 0, x = p.x, z = p.z;
    for (let j = this.pi; j < P.length && len < 6; j++) {
      const a = P[j]; if (j > this.pi && n.kind(P[j - 1], a) !== WALK) return false;
      const dx = n.X[a] - x, dz = n.Z[a] - z, l = Math.hypot(dx, dz);
      if (l > 0.01 && (dx * vx + dz * vz) / l < 0.94) return false;
      len += l; x = n.X[a]; z = n.Z[a];
    }
    return len >= 5;
  }

  // is there floor and room 0.8 m that way?
  room(dx, dz) {
    const p = this.q.p, w = this.match.world, l = Math.hypot(dx, dz);
    if (l < 1e-6) return true;
    const x = p.x + dx / l * 0.8, z = p.z + dz / l * 0.8;
    const T = w.sweep(p.x, p.y + 0.05, p.z, x, p.y + 0.05, z, M.radius, Math.min(p.h, M.height.crouch) - 0.06);
    if (T.solid || T.f < 1) return false;
    const g = w.ray(x, p.y + 0.3, z, 0, -1, 0, 1.6);
    return !!g;
  }

  // ---------------------------------------------------------------- hearing
  hear(e) {
    const q = this.q;
    if (!this.alive || e.id === q.id && e.t !== 'hurt') return;
    if (e.t === 'shot' || e.t === 'swing') {
      if (e.t === 'swing') return;
      const s = this.match.players[e.id]; if (!s || s === q) return;
      const d = Math.hypot(s.p.x - q.p.x, s.p.z - q.p.z);
      if (d < this.L.hear && (!this.heard || this.t - this.heard.t > 1.5 || d < this.heard.d)) this.heard = { x: s.p.x, y: s.p.y, z: s.p.z, t: this.t, d };
    } else if (e.t === 'hurt' && e.id === q.id && e.by >= 0 && e.by !== q.id) {
      const s = this.match.players[e.by];
      this.shotBy = { id: e.by, x: s.p.x, y: s.p.y, z: s.p.z, t: this.t };
      if (!this.target) this.lost = { x: s.p.x, y: s.p.y, z: s.p.z, t: this.t, id: e.by };
    } else if (e.t === 'kill' && this.target && e.id === this.target.id) { this.target = null; this.burst = 0; this.lost = null; this.wait = this.rand(0.1, 0.3); }
  }
}
