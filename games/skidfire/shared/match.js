// SKIDFIRE - one match: the people in it, their health, shooting, knifing, dying and coming back.
// No browser code: the server runs this file in step 4. The rules of each mode (who wins, where you come back, how long it
// lasts) are small modules in modes/. Players and bots both give key bits and a look direction to step(); nothing else.
import { MOVE as M, EV } from './config.js';
import { World } from './world.js';
import { newPlayer, copyPlayer, step } from './move.js';
import { WEAPONS, WEV, shotDir, kick, damageFor, knifeDamage, direction, slotOf } from './weapons.js';
import { newLoadout, stepLoadout, inHand } from './loadout.js';
import { hitBodies, hitKnife } from './hit.js';

export const MAX_PLAYERS = 10, HEALTH = 100;
const DEG = Math.PI / 180, REACH = 250, TOP = 89 * DEG, NONE = { bits: 0, yaw: 0, pitch: 0 };

// a small random number maker with a seed, so the server and a test get the same match
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Match {
  // mode: a mode object (modes/ffa.js, modes/practice.js)
  constructor(map, mode, seed = 1) {
    this.map = map; this.world = new World(map); this.mode = mode; this.seed = seed | 0; this.random = rng(seed * 31 + 7);
    this.players = []; this.time = 0; this.ticks = 0; this.over = null; this.ev = [];
    mode.start?.(this);
  }

  // o: { bot, colour, level, team, pick: { main, pistol } }. Returns the new player.
  add(name, o = {}) {
    const q = {
      id: this.players.length, name, bot: !!o.bot, level: o.level || null, colour: o.colour || '#d8622a', team: o.team ?? -1,
      pick: { main: 'rifle', pistol: 'pip', ...(o.pick || {}) }, score: 0, lives: 0,
      p: newPlayer(), was: newPlayer(), load: newLoadout(), yaw: 0, pitch: 0, pu: 0, pr: 0,
      hp: 0, alive: false, wait: 0, guard: 0, kills: 0, deaths: 0, pev: 0, wev: 0, by: -1, hurt: 0, died: 0,
      seed: (Math.imul(this.seed + 1, 2654435761) + Math.imul(this.players.length + 1, 40503)) | 0,
      body: { x: 0, y: 0, z: 0, h: M.height.stand, yaw: 0, who: null },
    };
    q.body.who = q; this.players.push(q);
    return q;
  }

  // Put somebody (back) into the match. at: a spawn point [x, y, z, degrees], or the mode picks one.
  spawn(q, at = null) {
    const s = at || this.mode.spawnAt(this, q);
    copyPlayer(q.p, newPlayer(s[0], s[1] + 0.02, s[2])); copyPlayer(q.was, q.p);
    q.yaw = s[3] * DEG; q.pitch = 0; q.pu = q.pr = 0;
    q.load = this.loadout(q); q.hp = HEALTH; q.alive = true; q.wait = 0; q.by = -1; q.hurt = 0;
    q.guard = this.mode.guard || 0;
    this.ev.push({ t: 'spawn', id: q.id });
  }
  // what somebody carries when they come in: the mode decides (Gun Game, One Shot), or their own pick
  loadout(q) { return this.mode.loadout ? this.mode.loadout(this, q) : newLoadout(this.mode.slots || [q.pick.main, q.pick.pistol, 'knife']); }

  // The weapon menu (B). Takes effect at once while still protected after coming in, otherwise the next time.
  choose(q, main, pistol) {
    if (!this.mode.pick) return false;
    if (WEAPONS[main] && slotOf(main) === 0) q.pick.main = main;
    if (WEAPONS[pistol] && slotOf(pistol) === 1) q.pick.pistol = pistol;
    if (q.alive && (q.guard > 0 || this.mode.anytime)) { q.load = this.loadout(q); this.ev.push({ t: 'loadout', id: q.id }); return true; }
    return false;
  }

  // Everybody in at the start. The mode may pick all the places together.
  spawnAll() { if (this.mode.spawnAll) this.mode.spawnAll(this); else for (const q of this.players) this.spawn(q); }

  // can a sees b (or a point [x, y, z])? Eyes to head or chest, walls stop it.
  sees(a, b, eye = true) {
    const p = a.p, ox = p.x, oy = p.y + (eye ? p.eye : 1.5), oz = p.z;
    const pts = Array.isArray(b) ? [[b[0], b[1] + 1.5, b[2]]] : [[b.p.x, b.p.y + b.p.h - 0.15, b.p.z], [b.p.x, b.p.y + b.p.h * 0.6, b.p.z]];
    for (const [x, y, z] of pts) {
      const dx = x - ox, dy = y - oy, dz = z - oz, l = Math.hypot(dx, dy, dz);
      if (l < 0.01 || !this.world.ray(ox, oy, oz, dx / l, dy / l, dz / l, l)) return true;
    }
    return false;
  }

  // everybody a bullet or a knife of q could hit
  bodies(q) {
    const out = [];
    for (const o of this.players) {
      if (o === q || !o.alive || (this.mode.foes && !this.mode.foes(q, o))) continue;          // your own team: bullets go through
      const b = o.body, r = this.back ? this.back(q, o) : null;                                // online: where q saw o (lag compensation)
      if (r === false) continue;
      if (r) { b.x = r[0]; b.y = r[1]; b.z = r[2]; b.h = r[3]; b.yaw = r[4]; } else { b.x = o.p.x; b.y = o.p.y; b.z = o.p.z; b.h = o.p.h; b.yaw = o.yaw; }
      out.push(b);
    }
    if (this.mode.targets) for (const t of this.mode.targets()) out.push(t);
    return out;
  }

  // One step of 1/64 s. inputs[id] = { bits, yaw, pitch }. Returns what happened (a list that is reused next step).
  // Online, the server gives false for somebody whose keys have not arrived yet: they wait for this step (see server/room.js).
  step(inputs) {
    const ev = this.ev, dt = M.tick; ev.length = 0;
    if (this.over) return ev;
    this.ticks++; this.time += dt;
    for (const q of this.players) {
      copyPlayer(q.was, q.p); q.pev = 0; q.wev = 0;
      if (q.hurt > 0) q.hurt -= dt;
      if (!q.alive) { q.died += dt; if (q.wait > 0 && (q.wait -= dt) <= 0) this.spawn(q); continue; }
      const raw = inputs[q.id];
      if (raw === false) continue;
      this.stepOne(q, raw || NONE);
    }
    this.mode.step?.(this);
    return ev;
  }
  // one player's part of a step: keys, movement, weapon. The server also calls it on its own for a second step of keys that came late.
  stepOne(q, raw) {
    const dt = M.tick, i = this.mode.input ? this.mode.input(this, q, raw) : raw;           // Bomb Defusal: frozen at the start, still while planting
    q.yaw = i.yaw; q.pitch = Math.max(-TOP, Math.min(TOP, i.pitch));
    q.pev |= step(this.world, q.p, i.bits, q.yaw);
    const was = inHand(q.load); q.pu = was.up; q.pr = was.right;
    const wev = stepLoadout(q.load, i.bits), ws = inHand(q.load); q.wev |= wev;
    if (q.guard > 0) { q.guard -= dt; if (wev & (WEV.FIRE | WEV.SLASH | WEV.STAB)) q.guard = 0; }     // shooting ends spawn protection
    if (wev & WEV.FIRE) this.fire(q);
    if (wev & (WEV.SLASH | WEV.STAB)) this.swing(q, wev & WEV.STAB ? 'stab' : 'slash');
    if ((wev & WEV.READY) && this.mode.endless) ws.reserve = WEAPONS[ws.id].reserve;
    if (q.p.y < this.map.min[1] - 12 && q.alive) this.mode.fell ? this.mode.fell(this, q) : this.kill(q, null, {});
  }

  fire(q) {
    const p = q.p, ws = inHand(q.load), W = WEAPONS[ws.id], o = [p.x, p.y + p.eye, p.z];
    if (W.pellets) return this.blast(q, ws, W, o);
    const d = shotDir(ws, q.yaw, q.pitch, q.seed);
    kick(ws);
    const w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], REACH), far = w ? w.t : REACH;
    const h = hitBodies(this.bodies(q), o, d, far), l = h ? h.t : far;
    const e = { t: 'shot', id: q.id, weapon: ws.id, o, d, end: [o[0] + d[0] * l, o[1] + d[1] * l, o[2] + d[2] * l], hit: null, wall: null };
    if (h) e.hit = this.hurt(q, h.body, h.part, damageFor(ws.id, h.part, h.t), { weapon: ws.id, d });
    else if (w) e.wall = { nx: w.nx, ny: w.ny, nz: w.nz, mat: w.block.mat };
    this.mode.shot?.(this, q);
    this.ev.push(e);
  }

  // The shotgun: all the pellets fly at once; each person hit takes the sum of the pellets that reached them, as one hit.
  blast(q, ws, W, o) {
    const bodies = this.bodies(q), got = new Map(), ends = [];
    let d0 = null;
    for (let i = 0; i < W.pellets; i++) {
      const d = shotDir(ws, q.yaw, q.pitch, q.seed, i); if (!i) d0 = d;
      const w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], REACH), far = w ? w.t : REACH;
      const h = hitBodies(bodies, o, d, far), l = h ? h.t : far;
      const end = [o[0] + d[0] * l, o[1] + d[1] * l, o[2] + d[2] * l];
      if (h) { const g = got.get(h.body) || { damage: 0, part: 'legs', d, end }; g.damage += damageFor(ws.id, h.part, h.t); if (h.part === 'head' || (h.part === 'body' && g.part === 'legs')) g.part = h.part; got.set(h.body, g); ends.push({ end, hit: 1 }); }
      else ends.push({ end, wall: w ? { nx: w.nx, ny: w.ny, nz: w.nz, mat: w.block.mat } : null });
    }
    kick(ws);
    const e = { t: 'shot', id: q.id, weapon: ws.id, o, d: d0, end: ends[0].end, hit: null, wall: null, pellets: ends, hits: [] };
    for (const [body, g] of got) { const r = this.hurt(q, body, g.part, g.damage, { weapon: ws.id, d: g.d }); r.end = g.end; e.hits.push(r); if (!e.hit || r.down) e.hit = r; }
    this.mode.shot?.(this, q);
    this.ev.push(e);
  }

  swing(q, kind) {
    const p = q.p, ws = inHand(q.load), o = [p.x, p.y + p.eye, p.z], yaw = q.yaw - ws.right * DEG, pitch = q.pitch + ws.up * DEG, reach = WEAPONS.knife[kind].reach;
    const e = { t: 'swing', id: q.id, kind, hit: null, end: null, wall: null };
    const h = hitKnife(this.world, this.bodies(q), o, yaw, pitch, reach);
    if (h) {
      e.end = [0, 1, 2].map((i) => o[i] + h.dir[i] * h.t); e.d = h.dir;
      e.hit = this.hurt(q, h.body, h.part, knifeDamage(kind, h.back), { weapon: 'knife', back: h.back, d: h.dir });
    } else {
      const d = direction(yaw, pitch), w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], reach);
      if (w) { e.end = [0, 1, 2].map((i) => o[i] + d[i] * w.t); e.wall = { nx: w.nx, ny: w.ny, nz: w.nz, mat: w.block.mat }; }
    }
    this.ev.push(e);
  }

  // q hit body. Returns { id or target, part, damage, down, guarded }.
  hurt(q, body, part, damage, how) {
    if (body.target) return { target: body.target, part, ...this.mode.hitTarget(body.target, part, damage, q.p.slide > 0, how.weapon === 'knife' && { back: how.back }) };
    const v = body.who;
    if (v.guard > 0 || (this.mode.canHurt && !this.mode.canHurt(q, v))) return { id: v.id, part, damage: 0, down: false, guarded: true };
    if (this.mode.damage) damage = this.mode.damage(q, v, part, damage, how);                // One Shot: any hit knocks you over
    v.hp -= damage; v.by = q.id; v.hurt = 0.5;
    this.ev.push({ t: 'hurt', id: v.id, by: q.id, damage, part, from: [q.p.x, q.p.y + q.p.eye, q.p.z], d: how.d, hp: Math.max(0, v.hp) });
    if (v.hp > 0) return { id: v.id, part, damage, down: false };
    this.kill(v, q, { weapon: how.weapon, head: part === 'head', back: !!how.back, d: how.d });
    return { id: v.id, part, damage, down: true };
  }

  // v is out. by: who did it (or null: fell off the map).
  kill(v, by, how) {
    v.alive = false; v.hp = 0; v.deaths++; v.died = 0; v.wait = this.mode.respawn ?? 2; v.guard = 0;
    if (by && by !== v) by.kills++;
    this.ev.push({ t: 'kill', id: v.id, by: by ? by.id : -1, weapon: how.weapon || null, head: !!how.head, back: !!how.back, d: how.d || null, left: by ? by.hp : 0 });
    this.mode.kill?.(this, v, by, how);
  }

  // the table, best first: what the mode says (Gun Game: the furthest along), otherwise most kills, then fewest deaths
  table() { const o = this.mode.order; return [...this.players].sort((a, b) => (o ? o(a, b) : 0) || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id); }
}

export { EV };
