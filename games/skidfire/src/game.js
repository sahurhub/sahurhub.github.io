// SKIDFIRE - one match. The rules run in fixed steps of 1/64 s in shared/match.js (the same file the server runs); this file turns
// what happened into sounds, pictures and the screen, and draws a smooth picture in between. Online, the match is an OnlineMatch
// (online.js), which looks the same from here.
import { MOVE as M, K, EV } from '../shared/config.js';
import { World } from '../shared/world.js';
import { speedOf } from '../shared/move.js';
import { WEAPONS, WEV } from '../shared/weapons.js';
import { inHand } from '../shared/loadout.js';
import { Match, rng } from '../shared/match.js';
import { makeMode } from '../shared/modes/make.js';
import { Practice } from '../shared/modes/practice.js';
import { Nav } from '../shared/nav.js';
import { Bots, NAMES, COLOURS } from '../shared/bots.js';
import { FIRE_SOUND } from './sfx.js';
import { OnlineMatch } from './online.js';

const DEG = Math.PI / 180, TICK = M.tick;
export const MY_COLOUR = '#ff6a2b';
// sounds at moments of an action: [share or seconds, sound]
const RELOAD = { mag: [[0.23, 'magout'], [0.63, 'magin'], [0.77, 'bolt']], clip: [[0.14, 'magout'], [0.64, 'magin'], [0.8, 'slidepull']], wheel: [[0.1, 'cylinder'], [0.68, 'magin'], [0.84, 'cylinder']] };
const STYLE = { pip: 'clip', mallet: 'wheel' };
// after each shot: the shotgun's pump, the sniper rifle's bolt
const AFTER = { breaker: [[0.12, 'pump']], longreach: [[0.27, 'cycle']] };
const LOOK = { rifle: [[0.02, 'handle'], [2.0, 'handle'], [4.0, 'handle']], look1: [[0.12, 'handle'], [0.5, 'flick'], [2.15, 'flick'], [2.45, 'handle'], [4.6, 'flick'], [5.6, 'flick'], [5.85, 'handle']], look2: [[0.1, 'handle'], [0.4, 'flick'], ...Array.from({ length: 19 }, (_, i) => [0.62 + i * 0.2175, 'whirl']), [4.8, 'catch'], [5.1, 'flick'], [5.3, 'handle']] };
const PULL = { out1: [[0.10, 'flick'], [0.22, 'whirl'], [0.33, 'whirl'], [0.46, 'flick'], [0.58, 'catch'], [0.70, 'handle']], out2: [[0.12, 'flick'], [0.42, 'flick'], [0.58, 'handle']] };
const PULLS = Object.keys(PULL), LOOKS = ['look1', 'look2'];
// one of them by chance, but never the same one three times in a row
const any = (a) => { const l = a.last || (a.last = []), b = l[0] && l[0] === l[1] ? a.filter((x) => x !== l[0]) : a, p = b[Math.floor(Math.random() * b.length)]; l.unshift(p); l.length = 2; return p; };
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);

export class Game {
  constructor(view, sfx, hud, input, map, set) {
    Object.assign(this, { view, sfx, hud, input, map, set });
    this.match = null; this.acc = 0; this.steps = 0; this.inputs = []; this.mine = { bits: 0, yaw: 0, pitch: 0 }; this.draws = [];
    this.cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 70 };
    this.gun = { speed: 0, ground: 1, slide: 0, reload: 0, draw: 0, turnX: 0, turnY: 0, dip: 0, empty: 0 };
    this.world = new World(map);                                                            // for light and shade (the match has its own copy for the rules)
    this.practice = new Practice(map); this.practiceMap = map;                              // kept, so finished tips stay finished
    for (const t of this.practice.list) t.light = this.sunny(t.x, t.y + 1.2, t.z);
  }

  get mode() { return this.match ? this.match.mode : this.practice; }
  // change maps (Bomb Defusal is on Dry Dock). The next match and the walking map for bots use it.
  setMap(map) { if (this.map === map) return; this.map = map; this.world = new World(map); this.nav = null; }
  get ws() { return inHand(this.me.load); }                                                // the weapon in my hands

  // kind: a mode id (shared/modes/list.js) or 'practice'. level: how good the bots are.
  start(kind, level = 'normal') {
    const seed = (Math.random() * 1e9) | 0, R = rng(seed);
    const mode = kind === 'practice' ? this.practice : makeMode(kind);
    if (kind === 'practice') mode.reset();
    const m = this.match = new Match(this.map, mode, seed);
    this.kind = kind; this.level = level;
    const pick = { main: this.set.main, pistol: this.set.pistol }, teams = mode.teams;
    this.me = m.add('You', { colour: teams ? teams[0].colour : MY_COLOUR, team: teams ? 0 : -1, pick });
    this.me.load = m.loadout(this.me);
    this.bots = null;
    if (kind !== 'practice') {
      this.nav = this.nav || new Nav(m.world, this.map);                                    // built once from the blocks of the map (about 0.15 s)
      this.bots = new Bots(m, this.nav);
      const names = [...NAMES].sort(() => R() - 0.5), cols = [...COLOURS].sort(() => R() - 0.5);
      for (let i = 0; i < (mode.bots ?? 9); i++) { const team = teams ? (i < 4 ? 0 : 1) : -1; this.bots.add(m.add(names[i], { bot: true, colour: teams ? teams[team].colour : cols[i], level, team }), level); }
    }
    m.spawnAll(); m.ev.length = 0;
    this.begin();
  }
  // an online match: msg is the server's 'match' message, send(m) goes to the server
  startOnline(msg, send) {
    const m = this.match = new OnlineMatch(this.map, msg, send);
    this.kind = 'online'; this.me = m.me; this.bots = null;
    this.begin();
  }
  begin() {
    const m = this.match, mode = m.mode;
    this.input.yaw = this.me.yaw; this.input.pitch = 0;
    this.rel = this.lk = 0; this.out = 9; this.pull = PULLS[0]; this.look = LOOKS[0]; this.acc = 0; this.stride = 0; this.dip = 0; this.roll = 0; this.wide = 0; this.sun = this.sky = 1; this.sunAt = 0; this.scr = 0;
    this.others = m.players.map(() => ({ stride: 0, shot: 9, light: 1, lightAt: Math.random() * 0.1, fall: null }));
    this.dying = null; this.over = false; this.beepT = 0; this.boomT = 9;
    this.view.clearEffects(); this.input.clear();
    this.hud.start(m, this.me);
    if (mode.bomb && mode.phase === 'freeze') this.bombEvent({ t: 'round', n: mode.round }, false);   // the round started before anybody was listening
    if (mode.list) for (const t of mode.list) t.light = this.sunny(t.x, t.y + 1.2, t.z);
  }

  // Is the sun on this place? Follows the same direction as the light that was painted on the map.
  sunny(x, y, z) { const s = this.map.sun; return this.world.ray(x, y, z, s[0], s[1], s[2], 80) ? 0 : 1; }
  name(id) { const q = this.match.players[id]; return q ? q.name : ''; }

  // ------------------------------------------------------------------ rules
  step(t) {
    const m = this.match, me = this.me, i = this.mine;
    this.steps++;
    i.bits = this.input.take(t); i.yaw = this.input.yaw; i.pitch = this.input.pitch;
    this.inputs[me.id] = i;
    if (this.bots) this.bots.think(this.inputs);
    const ev = m.step(this.inputs);
    if (this.bots) this.bots.hear(ev);
    if (me.alive) this.myWeapon(me);
    for (const e of ev) this.event(e);
    this.noises(me, i.bits);
    for (const q of m.players) if (q !== me && q.alive) this.theirNoises(q);
    if (m.mode.bomb) this.bombSounds(m.mode);
    if (m.over && !this.over) { this.over = true; this.onEnd?.(); }
  }

  // my own weapon: sounds of switching, reloading and looking at it
  myWeapon(me) {
    const wev = me.wev, ws = this.ws, was = this.out; this.out += TICK;
    const W = WEAPONS[ws.id];
    if (wev & WEV.SWITCH) { this.sfx.play(ws.id === 'knife' ? 'pullknife' : W.kind === 'Pistol' ? 'slidepull' : 'pull'); this.out = 0; this.cycle = false; if (ws.id === 'knife') this.pull = any(PULLS); }
    else if (ws.id === 'knife' && this.out < 1 && !ws.swing) this.sounds(PULL[this.pull], was, this.out);
    if (wev & WEV.INSPECT) { this.lk = 0; this.look = any(LOOKS); }
    if (wev & WEV.EMPTY) this.sfx.play('dry');
    if (wev & WEV.RELOAD) this.rel = 0;
    if (wev & WEV.SHELL) this.sfx.play('shell');
    if (wev & WEV.SCOPE) this.sfx.play('zoom');
    if (wev & WEV.FIRE) { this.cycle = true; this.aft = 0; }
    if (this.cycle && AFTER[ws.id] && !ws.reload) { const t = ws.idle; this.sounds(AFTER[ws.id], this.aft, t, 0.8); this.aft = t; }
    if (ws.reload > 0 && !W.shells) { const r = 1 - ws.reload / W.reload; for (const [at, snd] of RELOAD[STYLE[ws.id] || 'mag']) if (r >= at && this.rel < at) this.sfx.play(snd); this.rel = r; }
    if (me.load.inspect > 0) { const k = me.load.inspect; this.sounds(LOOK[ws.id === 'knife' ? this.look : 'rifle'], this.lk, k); this.lk = k; }
  }
  sounds(list, from, to, vol = 0.6) { for (const [at, snd] of list) if (to >= at && from < at) this.sfx.play(snd, null, vol); }

  // something happened in the match
  event(e) {
    const me = this.me, mine = e.id === me.id;
    if (e.echo) {                                                                           // online: my own shot or swing, back from the server. Only who it hit is new.
      if (e.t === 'shot') { if (e.pellets) { for (const h of e.hits) this.landed(e, true, h, h.end, e.d); } else if (e.hit) this.landed(e, true, e.hit, e.end, e.d); }
      else if (e.hit) this.landed(e, true, e.hit, e.end, e.d, true);
      else if (e.wall && e.end) { const n = e.wall, p = e.end; this.view.impact(p[0], p[1], p[2], n.nx, n.ny, n.nz, n.mat, this.sunny(p[0] + n.nx * 0.05, p[1] + n.ny * 0.05, p[2] + n.nz * 0.05), true); this.sfx.play(n.mat === 'w' ? 'knock' : 'clank', { x: p[0], z: p[2] }); }
      return;
    }
    if (e.t === 'shot') {
      const d = e.d, end = e.end;
      const snd = FIRE_SOUND[e.weapon] || 'shot', many = e.pellets;
      if (mine) {
        this.sfx.play(snd); this.view.shot(); this.last = { o: e.o, d, end, part: e.hit && e.hit.part };
        const mz = this.view.muzzle();
        if (many) for (let i = 0; i < many.length; i += 3) this.view.tracer(mz.x, mz.y, mz.z, many[i].end[0], many[i].end[1], many[i].end[2]);
        else if (!this.zoomed) this.view.tracer(mz.x, mz.y, mz.z, end[0], end[1], end[2]);
      } else {
        const o = this.others[e.id], rig = this.view.figures && this.view.figures.rigs[e.id], from = rig && rig.root.visible ? rig.muzzle : { x: e.o[0], y: e.o[1] - 0.1, z: e.o[2] };
        o.shot = 0; this.sfx.play(snd, { x: e.o[0], z: e.o[2] }, 0.9);
        if (Math.hypot(e.o[0] - this.cam.x, e.o[2] - this.cam.z) > 1.5) for (const p of many ? many.filter((x, i) => i % 3 === 0) : [{ end }]) this.view.tracer(from.x, from.y, from.z, p.end[0], p.end[1], p.end[2]);
      }
      if (many) {
        for (const h of e.hits) this.landed(e, mine, h, h.end, d);
        let n = 0;
        for (const p of many) if (p.wall && n++ < 6) this.wallHit(p.end, p.wall, n > 2);
      } else if (e.hit) this.landed(e, mine, e.hit, end, d);
      else if (e.wall) this.wallHit(end, e.wall);
    } else if (e.t === 'swing') {
      if (mine) this.sfx.play(e.kind === 'stab' ? 'thrust' : 'swing'); else { const q = this.match.players[e.id]; this.sfx.play('swing', { x: q.p.x, z: q.p.z }, 0.7); }
      if (mine) this.last = { knife: e.kind, back: e.hit && e.hit.back, end: e.end, damage: e.hit && e.hit.damage };
      if (e.hit) this.landed(e, mine, e.hit, e.end, e.d, true);
      else if (e.wall && e.end) { const n = e.wall, p = e.end; this.view.impact(p[0], p[1], p[2], n.nx, n.ny, n.nz, n.mat, this.sunny(p[0] + n.nx * 0.05, p[1] + n.ny * 0.05, p[2] + n.nz * 0.05), true); this.sfx.play(n.mat === 'w' ? 'knock' : 'clank', { x: p[0], z: p[2] }); }
    } else if (e.t === 'hurt') {
      if (mine) { this.hud.hurt(e.from, e.damage, me.hp); this.sfx.play('hurt', null, Math.min(1, 0.5 + e.damage / 60)); }
    } else if (e.t === 'kill') {
      const by = e.by >= 0 ? this.match.players[e.by] : null, v = this.match.players[e.id];
      this.hud.feed({ by: by ? by.name : '', who: v.name, weapon: e.weapon, head: e.head, back: e.back, me: by === me ? 'by' : v === me ? 'who' : '', self: !by || by === v });
      if (e.d) this.others[e.id].fall = [e.d[0], e.d[2]];
      if (by === me && v !== me) this.hud.got(v.name, e.head);
      if (v === me) {
        const p = me.p;
        this.dying = { t: 0, x: p.x, y: p.y, z: p.z, yaw: this.input.yaw, look: this.input.yaw, pitch: this.input.pitch, by: e.by };
        this.hud.dead(by && by !== me ? by.name : '', e.weapon, e.head, e.back, e.left, this.match.mode.respawn ?? 2);
        this.sfx.play('down');
      }
    } else if (e.t === 'spawn') {
      this.others[e.id].fall = null;
      if (mine) { this.input.yaw = me.yaw; this.input.pitch = 0; this.dying = null; this.out = 9; this.rel = 0; this.hud.alive(); }
    } else if (e.t === 'tip') { this.sfx.play('done'); this.hud.tipDone(e.id); }
    else if (e.t === 'level' && mine) { this.out = 0; this.cycle = false; this.sfx.play('done'); this.hud.say(e.weapon === 'knife' ? 'Knife! Get a knife kill to win' : `Next: ${WEAPONS[e.weapon].name}`); }
    else if (e.t === 'bullet' && mine) { this.sfx.play('magin'); this.hud.say('+1 bullet'); }
    else if (e.t === 'loadout' && mine) { this.out = 0; this.cycle = false; }
    else if (this.match.mode.bomb) this.bombEvent(e, mine);
  }

  // ------------------------------------------------------------------ Bomb Defusal
  bombEvent(e, mine) {
    const m = this.match, B = m.mode, me = this.me, b = B.bomb, at = (p) => ({ x: p[0], z: p[2] });
    const attack = me.team === B.attack;
    if (e.t === 'round') {
      this.sfx.play('round');
      const carry = b.carrier === me.id;
      this.hud.banner(e.n === B.rules.half * 2 ? 'Last round' : e.n === B.rules.half ? 'Last round before the sides swap' : `Round ${e.n}`, attack ? (carry ? 'You have the bomb: plant it at A or B (hold E)' : 'Attack: get the bomb to A or B') : 'Defend sites A and B', 3.2);
    } else if (e.t === 'go') this.sfx.play('go');
    else if (e.t === 'planting' || e.t === 'defusing') { const q = m.players[e.id]; this.sfx.play(e.t === 'planting' ? 'arming' : 'snip', mine ? null : { x: q.p.x, z: q.p.z }, 0.8); }
    else if (e.t === 'plant') { this.sfx.play('planted', at(e.at)); this.beepT = 0; this.hud.banner('The bomb is planted', `Site ${e.site}${attack ? ': keep them off it' : ': defuse it (hold E)'}`, 2.6); }
    else if (e.t === 'defuse') { this.sfx.play('defused', at(e.at)); }
    else if (e.t === 'blast') {
      this.sfx.play('blast', at(e.at)); this.view.blast(e.at[0], e.at[1], e.at[2]);
      const d = Math.hypot(this.cam.x - e.at[0], this.cam.z - e.at[2]); this.boomT = 0; this.boomK = Math.max(0, 1 - d / 60);
    } else if (e.t === 'drop' && attack) this.hud.say(mine ? 'You dropped the bomb' : `${this.name(e.id)} dropped the bomb`);
    else if (e.t === 'pickup' && attack) { if (mine) this.sfx.play('pickup'); this.hud.say(mine ? 'You have the bomb: plant it at A or B (hold E)' : `${this.name(e.id)} has the bomb`); }
    else if (e.t === 'buy' && mine) { this.sfx.play('buy'); this.out = 0; this.cycle = false; }
    else if (e.t === 'roundend') {
      const won = e.winner === me.team;
      this.sfx.play(won ? 'win' : 'lose');
      this.hud.banner(won ? 'Round won' : 'Round lost', `${B.teams[e.winner].name}: ${B.why(e.why)}`, 4);
    } else if (e.t === 'half') this.hud.say('Half time: the sides swap and money starts again');
  }
  // the bomb ticks faster and faster, and you can hear where it is
  bombSounds(B) {
    const b = B.bomb;
    if (b.state !== 'planted') return;
    this.beepT -= TICK;
    if (this.beepT <= 0) { const f = b.left / B.rules.bomb; this.beepT = 0.12 + 0.88 * f * f; this.sfx.play(b.left < 2 ? 'beep2' : 'beep', { x: b.x, z: b.z }); }
  }
  // what to draw of the bomb: lying on the floor (dropped) or planted with its light blinking
  bombLook() {
    const B = this.match && this.match.mode, b = B && B.bomb;
    if (!b || (b.state !== 'planted' && b.state !== 'dropped' && b.state !== 'defused')) return null;
    const blink = b.state === 'planted' ? (this.beepT > Math.max(0.05, (0.12 + 0.88 * (b.left / B.rules.bomb) ** 2) - 0.08) ? 1 : 0.15) : 0.05;
    return { x: b.x, y: b.y, z: b.z, yaw: b.x * 1.7 + b.z, blink, planted: b.state !== 'dropped' };
  }

  // a bullet hit the map. quiet: no sound (the shotgun's pellets would make too many)
  wallHit(end, n, quiet = false) {
    const b = this.sunny(end[0] + n.nx * 0.05, end[1] + n.ny * 0.05, end[2] + n.nz * 0.05);
    this.view.impact(end[0], end[1], end[2], n.nx, n.ny, n.nz, n.mat, b);
    if (!quiet) this.sfx.play(n.mat === 'm' ? 'ping' : n.mat === 'w' ? 'knock' : 'chip', { x: end[0], z: end[2] });
  }

  // a bullet or a knife reached somebody (or a practice target)
  landed(e, mine, h, end, d, knife = false) {
    const t = h.target, q = t ? null : this.match.players[h.id], light = t ? t.light : this.others[h.id].light;
    if (h.id === this.me.id) return;                                                        // my own hurt is shown by the 'hurt' event
    if (d) this.view.spark(end[0], end[1], end[2], d, light, !t);
    if (mine) {
      this.hud.hit(h.part, h, end);
      if (h.guarded) this.sfx.play('clank', null, 0.4);
      else { this.sfx.play(knife ? 'cut' : h.part === 'head' ? 'head' : 'hit'); if (h.down) this.sfx.play('kill'); }
    } else if (q) this.sfx.play(knife ? 'cut' : 'hit', { x: end[0], z: end[2] }, 0.5);
  }

  // my steps, jumps, landings and slides
  noises(me, bits) {
    const p = me.p, ev = me.pev, v = speedOf(p);
    if (!me.alive) return;
    if (ev & EV.JUMP) this.sfx.play('jump');
    if (ev & EV.LAND && p.hit > 3) { this.sfx.play('land', null, Math.min(1, p.hit / 11)); this.dip = Math.min(1.3, p.hit / 9); this.stride = 0.8; }
    if (ev & EV.SLIDE) this.sfx.play('slide');
    if (p.g && p.slide > 0) { this.scr += TICK; if (this.scr > 0.05) { this.scr = 0; this.view.scrape(p.x, p.y, p.z, this.sun); } }
    if (p.g && !p.slide && v > 1) {
      this.stride += v * TICK;
      if (this.stride > 2.15) {
        this.stride = 0;
        const g = this.match.world.ray(p.x, p.y + 0.3, p.z, 0, -1, 0, 1), quiet = (bits & K.WALK) || p.h < M.height.stand;
        this.sfx.play(g && g.block.mat === 'm' ? 'stepm' : g && g.block.mat === 'w' ? 'stepw' : 'step', null, quiet ? 0.1 : 0.55);
      }
    }
  }
  // other people's: you hear them run and slide, but walking with Shift or crouching is silent
  theirNoises(q) {
    const p = q.p, o = this.others[q.id], ev = q.pev, at = { x: p.x, z: p.z };
    if (ev & EV.JUMP) this.sfx.play('jump', at, 0.5);
    if (ev & EV.LAND && p.hit > 4) this.sfx.play('land', at, Math.min(0.8, p.hit / 12));
    if (ev & EV.SLIDE) this.sfx.play('slide', at, 0.7);
    if (q.wev & WEV.RELOAD) this.sfx.play('magout', at, 0.5);
    if (p.g && p.slide > 0) { o.scr = (o.scr || 0) + TICK; if (o.scr > 0.07) { o.scr = 0; this.view.scrape(p.x, p.y, p.z, o.light); } }
    if (p.g && !p.slide && speedOf(p) > 1) {
      o.stride += speedOf(p) * TICK;
      if (o.stride > 2.15) { o.stride = 0; if (!((p.was & K.WALK) || p.h < M.height.stand)) this.sfx.play('step', at, 0.75); }
    }
  }

  // ------------------------------------------------------------------ picture
  frame(dt, now, run) {
    const m = this.match, me = this.me, p = me.p, q = me.was, ws = this.ws, c = this.cam, g = this.gun;
    if (run) {
      this.acc = Math.min(this.acc + dt, 0.25);
      while (this.acc >= TICK && (!m.over || m.online)) { this.acc -= TICK; this.step(now - this.acc * 1000); }      // online: the next match comes from the server
    }
    const a = this.acc / TICK, v = speedOf(p) / M.run, k = 1 - Math.exp(-9 * dt);
    let gun = null, watched = '';
    if (me.alive) {
      const f = m.fix;                                                                       // online: a small correction from the server, smoothed out
      c.x = mix(q.x, p.x, a); c.y = mix(q.y + q.eye, p.y + p.eye, a); c.z = mix(q.z, p.z, a);
      if (f) { c.x += f.x; c.y += f.y; c.z += f.z; }
      c.yaw = this.input.yaw - mix(me.pr ?? 0, ws.right, a) * DEG; c.pitch = this.input.pitch + mix(me.pu ?? 0, ws.up, a) * DEG;
      // leaning and a slightly wider view at speed: both leave the middle of the screen, where you aim, exactly where it is
      const side = (p.vx * Math.cos(this.input.yaw) - p.vz * Math.sin(this.input.yaw)) / M.run;
      this.roll += ((p.slide > 0 ? 0.026 : 0) - side * 0.006 - this.roll) * k; this.wide += (smooth((v - 1) / 0.5) - this.wide) * k * 0.7;
      const W = WEAPONS[ws.id], late = (1 - a) * TICK;                                       // the picture is up to one step behind the rules: show the moment in between
      // the scope: the view closes in (and the mouse turns slower to match). It never changes where the bullets go, only how well you see.
      const sc = W.scope ? (ws.zoom ? Math.min(1, ws.scope + a * TICK / W.scope.time) : 0) : 0, normal = this.vfov(this.set.fov + this.wide * 5);
      c.roll = this.roll * (1 - sc); c.fov = sc > 0 ? mix(normal, W.scope.fov, smooth(sc)) : normal;
      this.zoomed = sc >= 0.999; this.input.scale = sc > 0 ? Math.tan(c.fov * DEG / 2) / Math.tan(normal * DEG / 2) : 1;
      this.dip *= Math.exp(-8 * dt);
      g.id = ws.id; g.speed = v; g.ground = p.g; g.slide = p.slide > 0; g.draw = ws.draw > 0 ? (ws.draw + late) / W.draw : 0; g.dip = this.dip; g.empty = ws.mag === 0;
      if (W.shells) { g.reload = 0; g.loading = ws.reload > 0; g.shell = ws.reload > 0 ? clamp01(1 - (ws.reload + late) / W.reload) : 0; }
      else { g.loading = false; g.reload = ws.reload > 0 ? Math.max(0.001, 1 - (ws.reload + late) / W.reload) : 0; }
      g.inspect = me.load.inspect > 0 ? Math.max(0.001, me.load.inspect - late) : 0; g.look = this.look; g.pull = this.pull; g.out = Math.max(0, this.out - late); g.swing = ws.swing; g.since = Math.max(0, ws.idle - late); g.side = ws.n & 1;
      g.scope = sc; g.cycle = this.cycle && ws.n > 0;
      gun = g;
    } else {
      // out of lives (One Shot): after a moment, watch somebody who is still in, from behind
      const who = me.wait <= 0 && me.died > 3 && !m.over && this.watchWho();
      if (who) { gun = this.watch(who.id, a); watched = who.name; } else this.deathView(dt, run);
      this.zoomed = false; this.input.scale = 1;
    }
    if (this.spy != null) gun = this.watch(this.spy, a);                                   // test pages: follow somebody from behind
    const s = dt > 0 ? 1 / (dt * 60) : 0; g.turnX = this.input.turnX * s; g.turnY = this.input.turnY * s; this.input.turnX = this.input.turnY = 0;
    // light: is the sun on me, is there a roof over me
    this.sunAt -= dt;
    if (this.sunAt <= 0) { this.sunAt = 0.08; this.sunTo = this.sunny(c.x, c.y, c.z); this.skyTo = m.world.ray(c.x, c.y, c.z, 0, 1, 0, 30) ? 0.35 : 1; if (m.mode.list) for (const t of m.mode.list) if (t.speed) t.light += (this.sunny(t.x, t.y + 1.2, t.z) - t.light) * 0.5; }
    this.sun += ((this.sunTo ?? 1) - this.sun) * k; this.sky += ((this.skyTo ?? 1) - this.sky) * k;
    this.view.lit = this.sun; this.view.open = this.sky;
    this.view.drawDummies(m.mode.look ? m.mode.look(a) : []); this.view.drawBomb(this.bombLook());
    if (this.boomT < 1.2) { this.boomT += dt; const s = this.boomK * Math.max(0, 1 - this.boomT / 1.2) * 0.02; c.yaw += (Math.random() - 0.5) * s; c.pitch += (Math.random() - 0.5) * s; }
    const people = this.people(a, dt, run);
    this.view.drawPeople(people, run ? dt : 0, this.cam);
    this.view.render(run ? dt : 0, c, gun);
    this.sfx.ear(c.x, c.z, c.yaw); this.sfx.moving(run && me.alive && p.slide > 0 && p.g ? 1 : 0, run && me.alive ? smooth((v - 1) / 0.5) : 0);
    this.hud.frame(dt, { p, ws, v, mode: m.mode, cam: this.view.camera, load: me.load, match: m, me, board: this.input.tab, alive: me.alive, zoomed: this.zoomed && me.alive, people, watched });
  }

  // out and not coming back: watch a teammate who is still in (or anybody, without teams), the same one until they go down.
  // Click (fire) moves on to the next one.
  watchWho() {
    const m = this.match, me = this.me, can = m.players.filter((o) => o.alive && o !== me && (me.team < 0 || o.team === me.team || !m.players.some((t) => t.alive && t.team === me.team)));
    if (!can.length) return null;
    const now = this.input.down.has('mouse0');
    if (now && !this.clickWas) this.watchI = (this.watchI || 0) + 1;
    this.clickWas = now;
    let w = m.players[this.watchId];
    if (!w || !can.includes(w) || this.watchStep !== this.watchI) { w = can[(this.watchI || 0) % can.length]; this.watchId = w.id; this.watchStep = this.watchI; }
    return w;
  }

  // what to draw for everybody else (and for me while I am down)
  people(a, dt, run) {
    const m = this.match, me = this.me, out = [];
    for (const q of m.players) {
      if (q === me && me.alive && this.spy == null) continue;
      if (!q.alive && q.died > 2.3) continue;
      const o = this.others[q.id], d = this.draws[q.id] || (this.draws[q.id] = {}), w = inHand(q.load), P = q.p, Q = q.was;
      if (run) o.shot += dt;
      o.lightAt -= dt; if (o.lightAt <= 0) { o.lightAt = 0.1; o.light += (this.sunny(P.x, P.y + 1.3, P.z) - o.light) * 0.6; }
      d.id = q.id; d.x = mix(Q.x, P.x, a); d.y = mix(Q.y, P.y, a); d.z = mix(Q.z, P.z, a); d.h = mix(Q.h, P.h, a);
      d.yaw = q.yaw; d.pitch = q.pitch; d.vx = P.vx; d.vz = P.vz; d.g = P.g; d.slide = P.slide > 0;
      d.alive = q.alive; d.died = q.alive ? 0 : q.died + a * TICK; d.fall = o.fall;
      const W = WEAPONS[w.id];
      d.weapon = q.load.now; d.swing = w.swing; d.since = w.idle; d.reload = w.reload > 0 ? (W.shells ? 0.5 : clamp01(1 - w.reload / W.reload)) : 0; d.scope = w.scope || 0;
      d.shot = o.shot; d.hurt = q.hurt; d.colour = q.colour; d.light = o.light;
      d.mate = me.team >= 0 && q.team === me.team && q !== me; d.name = q.name;                // teammates get their name over their head
      out.push(d);
    }
    return out;
  }

  // down: the camera rises up and back from where I fell and turns to whoever got me
  deathView(dt, run) {
    const d = this.dying, c = this.cam, m = this.match, w = m.world;
    if (!d) return;
    if (run) d.t += dt;
    const e = smooth(d.t / 0.9), fx = -Math.sin(d.yaw), fz = -Math.cos(d.yaw), hx = d.x, hy = d.y + 1.5, hz = d.z;
    let wx = -fx * 2.4 * e, wy = 0.25 + 0.9 * e, wz = -fz * 2.4 * e; const l = Math.hypot(wx, wy, wz);
    const hit = l > 0.01 && w.ray(hx, hy, hz, wx / l, wy / l, wz / l, l + 0.3);
    if (hit) { const s = Math.max(0, hit.t - 0.3) / l; wx *= s; wy *= s; wz *= s; }
    c.x = hx + wx; c.y = hy + wy; c.z = hz + wz;
    const by = d.by >= 0 && d.by !== this.me.id ? m.players[d.by] : null;
    const tx = by && by.alive ? by.p.x : d.x, ty = by && by.alive ? by.p.y + 1.2 : d.y + 0.3, tz = by && by.alive ? by.p.z : d.z;
    const ly = Math.atan2(-(tx - c.x), -(tz - c.z)), lp = Math.atan2(ty - c.y, Math.hypot(tx - c.x, tz - c.z)), k = 1 - Math.exp(-4 * dt);
    d.look = wrap(d.look + wrap(ly - d.look) * k); d.pitch += (lp - d.pitch) * k;
    c.yaw = d.look; c.pitch = d.pitch; c.roll *= 0.9; c.fov = this.vfov(this.set.fov);
  }

  // For testing on this computer only: the camera behind and to the side of player id (game.spy = id; game.spyAt = [back, up, side]).
  watch(id, a) {
    const q = this.match.players[id], c = this.cam, [back, up, side] = this.spyAt || [3.2, 0.9, 1.1];
    if (!q) return null;
    const x = mix(q.was.x, q.p.x, a), y = mix(q.was.y, q.p.y, a), z = mix(q.was.z, q.p.z, a), fx = -Math.sin(q.yaw), fz = -Math.cos(q.yaw);
    c.x = x - fx * back - fz * side; c.y = y + 1.4 + up; c.z = z - fz * back + fx * side;
    // a wall between them and the camera: come in closer
    const wx = c.x - x, wy = c.y - y - 1.4, wz = c.z - z, l = Math.hypot(wx, wy, wz), hit = this.match.world.ray(x, y + 1.4, z, wx / l, wy / l, wz / l, l + 0.3);
    if (hit) { const s = Math.max(0.15, hit.t - 0.3) / l; c.x = x + wx * s; c.y = y + 1.4 + wy * s; c.z = z + wz * s; }
    c.yaw = Math.atan2(-(x - c.x + fx * 4), -(z - c.z + fz * 4)); c.pitch = Math.atan2(y + 1.1 - c.y, back + 4); c.roll = 0; c.fov = this.vfov(90);
    return null;
  }

  // The setting is the width on a wide (16:9) screen, as other shooters count it; the camera wants the height.
  vfov(wide) { return 2 * Math.atan(Math.tan(wide * DEG / 2) * 9 / 16) / DEG; }

  // the menu: a slow flight over the map, sized to it
  menu(dt, now) {
    const t = now * 0.00004, c = this.cam, mp = this.map, rx = (mp.max[0] - mp.min[0]) * 0.42, rz = (mp.max[2] - mp.min[2]) * 0.39, k = rx / 25;
    const cx = (mp.max[0] + mp.min[0]) / 2, cz = (mp.max[2] + mp.min[2]) / 2;
    c.x = cx + Math.cos(t) * rx; c.z = cz + Math.sin(t) * rz; c.y = 8.2 * (0.6 + 0.4 * k) + Math.sin(t * 1.7) * 1.2;
    const lx = cx - Math.cos(t) * 6 * k - c.x, lz = cz - Math.sin(t) * 5 * k - c.z, l = Math.hypot(lx, lz);
    c.yaw = Math.atan2(-lx, -lz); c.pitch = Math.atan2(-c.y - 0.5, l); c.roll = 0; c.fov = 58;
    this.view.drawDummies(this.map === this.practiceMap ? this.practice.look(1) : []); this.view.drawBomb(null); this.view.drawPeople([], 0, c);
    this.view.render(dt, c, null);
  }
}
