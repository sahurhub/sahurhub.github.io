// SKIDFIRE - one round on this computer: fixed steps of 1/64 s for the rules, and a smooth picture in between.
import { MOVE as M, K, EV } from '../shared/config.js';
import { World } from '../shared/world.js';
import { newPlayer, copyPlayer, speedOf, step } from '../shared/move.js';
import { WEAPONS, WEV, shotDir, kick, damageFor, knifeDamage, direction } from '../shared/weapons.js';
import { newLoadout, stepLoadout, inHand } from '../shared/loadout.js';
import { hitBodies, hitKnife } from '../shared/hit.js';

const DEG = Math.PI / 180, TICK = M.tick, REACH = 250;
// sounds at moments of an action: [share or seconds, sound]
const RELOAD = [[0.23, 'magout'], [0.63, 'magin'], [0.77, 'bolt']];
const LOOK = { rifle: [[0.02, 'handle'], [2.0, 'handle'], [4.0, 'handle']], look1: [[0.12, 'handle'], [0.5, 'flick'], [2.15, 'flick'], [2.45, 'handle'], [4.6, 'flick'], [5.6, 'flick'], [5.85, 'handle']], look2: [[0.1, 'handle'], [0.4, 'flick'], ...Array.from({ length: 19 }, (_, i) => [0.62 + i * 0.2175, 'whirl']), [4.8, 'catch'], [5.1, 'flick'], [5.3, 'handle']] };
const PULL = { out1: [[0.10, 'flick'], [0.22, 'whirl'], [0.33, 'whirl'], [0.46, 'flick'], [0.58, 'catch'], [0.70, 'handle']], out2: [[0.12, 'flick'], [0.42, 'flick'], [0.58, 'handle']] };
const PULLS = Object.keys(PULL), LOOKS = ['look1', 'look2'];
// one of them by chance, but never the same one three times in a row
const any = (a) => { const l = a.last || (a.last = []), b = l[0] && l[0] === l[1] ? a.filter((x) => x !== l[0]) : a, p = b[Math.floor(Math.random() * b.length)]; l.unshift(p); l.length = 2; return p; };
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export class Game {
  constructor(view, sfx, hud, input, map, set) {
    Object.assign(this, { view, sfx, hud, input, map, set });
    this.world = new World(map);
    this.p = newPlayer(); this.prev = newPlayer(); this.seed = (Math.random() * 1e9) | 0;
    this.acc = 0; this.mode = null; this.steps = 0;
    this.cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 70 };
    this.gun = { speed: 0, ground: 1, slide: 0, reload: 0, draw: 0, turnX: 0, turnY: 0, dip: 0, empty: 0 };
  }

  get ws() { return inHand(this.load); }                                   // the weapon in the hands

  start(mode, spawn) {
    this.mode = mode; const s = this.map.spawns[spawn ?? Math.floor(Math.random() * this.map.spawns.length)];
    this.put(s); this.load = newLoadout(); this.rel = this.lk = 0; this.out = 9; this.pull = PULLS[0]; this.look = LOOKS[0]; this.acc = 0; this.stride = 0; this.dip = 0; this.roll = 0; this.wide = 0; this.sun = this.sky = 1; this.sunAt = 0; this.scr = 0;
    this.view.clearEffects(); this.input.clear();
    this.hud.start(mode);
    for (const t of mode.list) t.light = this.sunny(t.x, t.y + 1.2, t.z);
  }
  put([x, y, z, deg]) { copyPlayer(this.p, newPlayer(x, y + 0.02, z)); copyPlayer(this.prev, this.p); this.input.yaw = deg * DEG; this.input.pitch = 0; }

  // Is the sun on this place? Follows the same direction as the light that was painted on the map.
  sunny(x, y, z) { const s = this.map.sun; return this.world.ray(x, y, z, s[0], s[1], s[2], 80) ? 0 : 1; }

  // ------------------------------------------------------------------ rules
  step(t) {
    const p = this.p, was = this.ws;
    copyPlayer(this.prev, p); this.pu = was.up; this.pr = was.right; this.steps++;
    const bits = this.input.take(t);
    const ev = step(this.world, p, bits, this.input.yaw);
    const wev = stepLoadout(this.load, bits), ws = this.ws, was2 = this.out; this.out += TICK;
    if (wev & WEV.SWITCH) { this.sfx.play(ws.id === 'knife' ? 'pullknife' : 'pull'); this.out = 0; if (ws.id === 'knife') this.pull = any(PULLS); }
    else if (ws.id === 'knife' && this.out < 1 && !ws.swing) this.sounds(PULL[this.pull], was2, this.out);
    if (wev & WEV.INSPECT) { this.lk = 0; this.look = any(LOOKS); this.mode.did('look'); }
    if (wev & WEV.FIRE) this.shoot();
    if (wev & (WEV.SLASH | WEV.STAB)) this.swing(wev & WEV.STAB ? 'stab' : 'slash');
    if (wev & WEV.EMPTY) this.sfx.play('dry');
    if (wev & WEV.RELOAD) this.rel = 0;
    if (wev & WEV.READY) ws.reserve = WEAPONS[ws.id].reserve;              // practice: there are always more bullets
    if (ws.reload > 0) { const r = 1 - ws.reload / WEAPONS[ws.id].reload; for (const [at, snd] of RELOAD) if (r >= at && this.rel < at) this.sfx.play(snd); this.rel = r; }
    if (this.load.inspect > 0) { const i = this.load.inspect; this.sounds(LOOK[ws.id] || LOOK[this.look], this.lk, i); this.lk = i; }
    for (const id of this.mode.step(p, ev)) { this.sfx.play('done'); this.hud.tipDone(id); }
    this.noises(ev, bits);
    if (p.y < -25) this.put(this.map.spawns[0]);
  }

  shoot() {
    const p = this.p, ws = this.ws, o = [p.x, p.y + p.eye, p.z], d = shotDir(ws, this.input.yaw, this.input.pitch, this.seed);
    kick(ws);
    this.mode.shot();
    const w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], REACH), far = w ? w.t : REACH, n = w && { t: w.t, nx: w.nx, ny: w.ny, nz: w.nz, mat: w.block.mat };
    const hit = hitBodies(this.mode.bodies(), o, d, far), l = hit ? hit.t : far, e = [o[0] + d[0] * l, o[1] + d[1] * l, o[2] + d[2] * l];
    this.sfx.play('shot'); this.view.shot();
    this.last = { o, d, end: e, part: hit && hit.part };
    const m = this.view.muzzle(); this.view.tracer(m.x, m.y, m.z, e[0], e[1], e[2]);
    if (hit) {
      const r = this.mode.hit(hit.body, hit.part, damageFor(ws.id, hit.part, hit.t), p.slide > 0);
      this.view.spark(e[0], e[1], e[2], d, hit.body.light);
      this.hud.hit(hit.part, r, e); this.sfx.play(hit.part === 'head' ? 'head' : 'hit'); if (r.down) this.sfx.play('kill');
    } else if (n) {
      const b = this.sunny(e[0] + n.nx * 0.05, e[1] + n.ny * 0.05, e[2] + n.nz * 0.05);
      this.view.impact(e[0], e[1], e[2], n.nx, n.ny, n.nz, n.mat, b);
      this.sfx.play(n.mat === 'm' ? 'ping' : n.mat === 'w' ? 'knock' : 'chip', { x: e[0], z: e[2] });
    }
  }

  sounds(list, from, to) { for (const [at, snd] of list) if (to >= at && from < at) this.sfx.play(snd, null, 0.6); }
  swing(kind) {
    const p = this.p, ws = this.ws, o = [p.x, p.y + p.eye, p.z], yaw = this.input.yaw - ws.right * DEG, pitch = this.input.pitch + ws.up * DEG, reach = WEAPONS.knife[kind].reach;
    this.sfx.play(kind === 'stab' ? 'thrust' : 'swing');
    const h = hitKnife(this.world, this.mode.bodies(), o, yaw, pitch, reach);
    if (h) {
      const e = [0, 1, 2].map((i) => o[i] + h.dir[i] * h.t), r = this.mode.hit(h.body, h.part, knifeDamage(kind, h.back), p.slide > 0, { back: h.back });
      this.last = { knife: kind, back: h.back, end: e, damage: r.damage };
      this.view.spark(e[0], e[1], e[2], h.dir, h.body.light); this.hud.hit('body', r, e); this.sfx.play('cut'); if (r.down) this.sfx.play('kill');
      return;
    }
    this.last = { knife: kind };
    const d = direction(yaw, pitch), w = this.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], reach); if (!w) return;
    const e = [0, 1, 2].map((i) => o[i] + d[i] * w.t), n = [w.nx, w.ny, w.nz], mat = w.block.mat;
    this.view.impact(e[0], e[1], e[2], n[0], n[1], n[2], mat, this.sunny(e[0] + n[0] * 0.05, e[1] + n[1] * 0.05, e[2] + n[2] * 0.05), true); this.sfx.play(mat === 'w' ? 'knock' : 'clank', { x: e[0], z: e[2] });
  }

  noises(ev, bits) {
    const p = this.p, v = speedOf(p);
    if (ev & EV.JUMP) this.sfx.play('jump');
    if (ev & EV.LAND && p.hit > 3) { this.sfx.play('land', null, Math.min(1, p.hit / 11)); this.dip = Math.min(1.3, p.hit / 9); this.stride = 0.8; }
    if (ev & EV.SLIDE) this.sfx.play('slide');
    if (p.g && p.slide > 0) { this.scr += TICK; if (this.scr > 0.05) { this.scr = 0; this.view.scrape(p.x, p.y, p.z, this.sun); } }
    if (p.g && !p.slide && v > 1) {
      this.stride += v * TICK;
      if (this.stride > 2.15) {
        this.stride = 0;
        const g = this.world.ray(p.x, p.y + 0.3, p.z, 0, -1, 0, 1), quiet = (bits & K.WALK) || p.h < M.height.stand;
        this.sfx.play(g && g.block.mat === 'm' ? 'stepm' : g && g.block.mat === 'w' ? 'stepw' : 'step', null, quiet ? 0.1 : 0.55);
      }
    }
  }

  // ------------------------------------------------------------------ picture
  frame(dt, now, run) {
    const p = this.p, q = this.prev, ws = this.ws, c = this.cam, g = this.gun;
    if (run) {
      this.acc = Math.min(this.acc + dt, 0.25);
      while (this.acc >= TICK) { this.acc -= TICK; this.step(now - this.acc * 1000); }
    }
    const a = this.acc / TICK, v = speedOf(p) / M.run;
    c.x = mix(q.x, p.x, a); c.y = mix(q.y + q.eye, p.y + p.eye, a); c.z = mix(q.z, p.z, a);
    c.yaw = this.input.yaw - mix(this.pr ?? 0, ws.right, a) * DEG; c.pitch = this.input.pitch + mix(this.pu ?? 0, ws.up, a) * DEG;
    // leaning and a slightly wider view at speed: both leave the middle of the screen, where you aim, exactly where it is
    const side = (p.vx * Math.cos(this.input.yaw) - p.vz * Math.sin(this.input.yaw)) / M.run, k = 1 - Math.exp(-9 * dt);
    this.roll += ((p.slide > 0 ? 0.026 : 0) - side * 0.006 - this.roll) * k; this.wide += (smooth((v - 1) / 0.5) - this.wide) * k * 0.7;
    c.roll = this.roll; c.fov = this.vfov(this.set.fov + this.wide * 5);
    this.sunAt -= dt;
    if (this.sunAt <= 0) { this.sunAt = 0.08; this.sunTo = this.sunny(c.x, c.y, c.z); this.skyTo = this.world.ray(c.x, c.y, c.z, 0, 1, 0, 30) ? 0.35 : 1; for (const t of this.mode.list) if (t.speed) t.light += (this.sunny(t.x, t.y + 1.2, t.z) - t.light) * 0.5; }
    this.sun += ((this.sunTo ?? 1) - this.sun) * k; this.sky += ((this.skyTo ?? 1) - this.sky) * k;
    this.view.lit = this.sun; this.view.open = this.sky;
    this.dip *= Math.exp(-8 * dt);
    const W = WEAPONS[ws.id], late = (1 - a) * TICK;                         // the picture is up to one step behind the rules: show the moment in between
    g.id = ws.id; g.speed = v; g.ground = p.g; g.slide = p.slide > 0; g.draw = ws.draw > 0 ? (ws.draw + late) / W.draw : 0; g.reload = ws.reload > 0 ? Math.max(0.001, 1 - (ws.reload + late) / W.reload) : 0; g.dip = this.dip; g.empty = ws.mag === 0;
    g.inspect = this.load.inspect > 0 ? Math.max(0.001, this.load.inspect - late) : 0; g.look = this.look; g.pull = this.pull; g.out = Math.max(0, this.out - late); g.swing = ws.swing; g.since = Math.max(0, ws.idle - late); g.side = ws.n & 1;
    const s = dt > 0 ? 1 / (dt * 60) : 0; g.turnX = this.input.turnX * s; g.turnY = this.input.turnY * s; this.input.turnX = this.input.turnY = 0;
    this.view.drawDummies(this.mode.look(a));
    this.view.render(run ? dt : 0, c, g);
    this.sfx.ear(c.x, c.z, c.yaw); this.sfx.moving(run && p.slide > 0 && p.g ? 1 : 0, run ? smooth((v - 1) / 0.5) : 0);
    this.hud.frame(dt, p, ws, v, this.mode, this.view.camera, this.load);
  }

  // The setting is the width on a wide (16:9) screen, as other shooters count it; the camera wants the height.
  vfov(wide) { return 2 * Math.atan(Math.tan(wide * DEG / 2) * 9 / 16) / DEG; }

  // the menu: a slow flight over the map
  menu(dt, now) {
    const t = now * 0.00004, c = this.cam;
    c.x = Math.cos(t) * 25; c.z = Math.sin(t) * 17; c.y = 8.2 + Math.sin(t * 1.7) * 1.2;
    const lx = -Math.cos(t) * 6 - c.x, lz = -Math.sin(t) * 5 - c.z, l = Math.hypot(lx, lz);
    c.yaw = Math.atan2(-lx, -lz); c.pitch = Math.atan2(-c.y - 0.5, l); c.roll = 0; c.fov = 58;
    if (this.mode) this.view.drawDummies(this.mode.look(1));
    this.view.render(dt, c, null);
  }
}
