// SKIDFIRE - Practice: targets that fall over and stand up again, things to try, and how well you are doing.
// One player, no bots. Runs in the same match as every other mode (match.js), so shooting works exactly the same.
import { MOVE as M, EV } from '../config.js';
import { WEV } from '../weapons.js';

const UP_AGAIN = 1.6, HEALTH = 100, RAD = Math.PI / 180;

export const TIPS = [
  ['slide', 'Run, then press C to slide'],
  ['chain', 'Press C again the moment a slide ends. Do 3 in a row'],
  ['hop', 'Slide, jump, slide again as you land'],
  ['fast', 'Reach 140% speed by chaining'],
  ['down', 'Hit a target while you are sliding'],
  ['head', 'Knock a target over with one headshot'],
  ['back', 'Press 3 for the knife and stab a target in the back with right click'],
  ['look', 'Press F to look at your weapon'],
];

export class Practice {
  constructor(map) {
    this.id = 'practice'; this.name = 'Practice'; this.endless = true; this.respawn = 0; this.guard = 0; this.pick = true; this.anytime = true;
    this.list = map.targets.map((t) => ({ ...t, yaw: t.yaw * RAD, sx: t.x, sz: t.z, h: M.height.stand, hp: HEALTH, wait: 0, fall: 0, push: 0, flash: 0, light: 1, way: 0, px: t.x, pz: t.z }));
    for (const t of this.list) t.target = t;
    this.done = new Set(); this.reset();
  }
  reset() { this.stats = { shots: 0, hits: 0, heads: 0, down: 0, top: 0, chain: 0 }; for (const t of this.list) { t.hp = HEALTH; t.wait = t.fall = 0; } this.hop = 0; }
  start(match) { this.match = match; }
  spawnAt(match) { return match.map.spawns[Math.floor(match.random() * match.map.spawns.length)]; }
  fell(match, q) { match.spawn(q, match.map.spawns[0]); }
  targets() { return this.list.filter((t) => t.hp > 0); }

  // one step of 1/64 s: the targets, and the things to try that were done just now
  step(match) {
    const dt = M.tick, s = this.stats, q = match.players[0], p = q.p, ev = q.pev, sp = Math.hypot(p.vx, p.vz) / M.run;
    for (const t of this.list) {
      t.px = t.x; t.pz = t.z;
      t.push *= 0.88; t.flash *= 0.8;
      if (t.hp <= 0) {
        t.wait -= dt; t.fall = t.wait > 0 ? Math.min(1, t.fall + dt * (3 + t.fall * 9)) : Math.max(0, t.fall - dt * 3.2);
        if (t.wait <= 0 && t.fall <= 0) t.hp = HEALTH;
        continue;
      }
      if (t.speed) {
        const ex = t.way ? t.sx : t.tx, ez = t.way ? t.sz : t.tz, dx = ex - t.x, dz = ez - t.z, l = Math.hypot(dx, dz), d = t.speed * dt;
        if (l <= d) { t.x = ex; t.z = ez; t.way = 1 - t.way; } else { t.x += dx / l * d; t.z += dz / l * d; }
      }
    }
    if (q.wev & WEV.INSPECT) this.did('look');
    s.top = Math.max(s.top, sp); s.chain = Math.max(s.chain, p.slides);
    const ok = (id) => { if (!this.done.has(id)) { this.done.add(id); match.ev.push({ t: 'tip', id }); } };
    if (ev & EV.SLIDE) { ok('slide'); if (p.slides >= 3) ok('chain'); if (this.hop === 2 && p.slides >= 2) ok('hop'); this.hop = 1; }
    if ((ev & EV.JUMP) && this.hop === 1) this.hop = 2;
    if (!p.boost) this.hop = 0;
    if (sp >= 1.4) ok('fast');
    if (this.now) { for (const id of this.now) ok(id); this.now = null; }
  }

  shot() { this.stats.shots++; }
  did(id) { (this.now = this.now || []).push(id); }
  // A target was hit. knife: false, or { back }. Returns { damage, down }. Knife swings do not count as shots or hits.
  hitTarget(t, part, damage, sliding, knife = false) {
    const s = this.stats, full = t.hp === HEALTH;
    t.hp -= damage; t.push = part === 'legs' ? 0.5 : 1; t.flash = 1; if (!knife) { s.hits++; if (part === 'head') s.heads++; }
    if (sliding) this.did('down');
    if (t.hp > 0) return { damage, down: false };
    t.hp = 0; t.wait = UP_AGAIN; t.fall = 0.02; s.down++; if (part === 'head' && full && !knife) this.did('head'); if (knife && knife.back) this.did('back');
    return { damage, down: true };
  }
  // what to draw, a share (0-1) of the way between the last two steps
  look(a) { for (const t of this.list) { t.draw = t.draw || {}; Object.assign(t.draw, { x: t.px + (t.x - t.px) * a, y: t.y, z: t.pz + (t.z - t.pz) * a, yaw: t.yaw, fall: t.fall, push: t.push, flash: t.flash, light: t.light }); } return this.list.map((t) => t.draw); }
}
