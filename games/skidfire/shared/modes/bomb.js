// SKIDFIRE - Bomb Defusal: five against five, nobody comes back during a round. The attackers carry one bomb and plant it at site
// A or B (hold E there for 3 s); the defenders stop them, or defuse it (hold E at the bomb for 7 s, 3.5 s with a kit).
// Money from wins, losses and kills buys weapons (B) in the first seconds of a round. First to 13 rounds wins, the sides swap
// after round 12, and 12-12 is a draw. No browser code: the server runs this file too.
import { MOVE as M, K } from '../config.js';
import { WEAPONS, slotOf } from '../weapons.js';
import { newLoadout, give } from '../loadout.js';
import { TEAMS } from './tdm.js';

export const BOMB_RULES = {
  freeze: 5, round: 115, bomb: 40, plant: 3, defuse: 7, kit: 3.5, after: 5, buy: 20,        // seconds
  win: 13, half: 12,                                                                          // rounds
  start: 800, most: 16000,                                                                    // money
  pay: { win: 3250, loss: 1400, lossUp: 500, lossMost: 3400, kill: 300, plant: 300, defuse: 300 },
  blast: 20, buyZone: 16,                                                                     // metres
};
// what things cost. The Pip and the knife are free: everybody gets them.
export const PRICES = { mallet: 600, breaker: 1100, wasp: 1250, rifle: 2700, halberd: 3100, longreach: 4750, kit: 400, pip: 200 };
export const SHOP = ['rifle', 'halberd', 'wasp', 'breaker', 'longreach', 'pip', 'mallet', 'kit'];
const MOVING = K.F | K.B | K.L | K.R | K.JUMP | K.C | K.FIRE | K.ALT;
const FROZEN = K.SLOT1 | K.SLOT2 | K.SLOT3 | K.INSPECT | K.RELOAD;          // while frozen you can still switch, reload and look at your weapon
const WHY = { elim: 'every enemy is down', time: 'time ran out', bomb: 'the bomb went off', defuse: 'the bomb was defused' };

export class BombDefusal {
  constructor(rules = {}) {
    this.id = 'bomb'; this.name = 'Bomb Defusal'; this.rules = { ...BOMB_RULES, ...rules, pay: { ...BOMB_RULES.pay, ...(rules.pay || {}) } };
    this.teams = TEAMS; this.respawn = 0; this.guard = 0; this.pick = false; this.shop = true; this.bots = 9;
    this.score = [0, 0];
  }
  start(match) {
    this.match = match; this.score = [0, 0]; this.round = 1; this.streak = [0, 0]; this.phase = 'freeze'; this.t = 0;
    this.attack = match.random() < 0.5 ? 0 : 1; this.last = null; this.defuser = null;
    this.bomb = { state: 'none', carrier: -1, x: 0, y: 0, z: 0, site: '', left: 0 };
    this.sites = match.map.sites || [];
  }
  // which side a team is on this round: 0 = attack, 1 = defend
  side(team) { return team === this.attack ? 0 : 1; }
  defend() { return 1 - this.attack; }
  foes(a, b) { return a.team !== b.team; }
  canHurt(a, b) { return a === b || a.team !== b.team; }
  frozen() { return this.phase === 'freeze'; }

  // ---------------------------------------------------------------- rounds
  spawnAll(match) {
    for (const q of match.players) { q.money = this.rules.start; q.owned = { main: null, pistol: 'pip' }; q.kit = false; q.alive = false; }
    this.newRound(match);
  }
  // nobody comes back during a round. (Only used if something asks.)
  spawnAt(match, q) { const S = match.map.sides[this.side(q.team)]; return S[q.id % S.length]; }
  loadout(match, q) { const o = q.owned || { main: null, pistol: 'pip' }; return newLoadout([o.main, o.pistol, 'knife']); }

  newRound(match) {
    const R = match.random;
    this.phase = 'freeze'; this.t = 0; this.defuser = null;
    for (let t = 0; t < 2; t++) {
      const side = match.map.sides[this.side(t)].slice();
      for (let i = side.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [side[i], side[j]] = [side[j], side[i]]; }
      match.players.filter((q) => q.team === t).forEach((q, i) => {
        if (!q.alive) { q.owned = { main: null, pistol: 'pip' }; q.kit = false; }               // down last round: back to the pistol
        q.act = null; match.spawn(q, side[i % side.length]);
      });
    }
    // the bomb goes to one of the attackers, by chance
    const att = match.players.filter((q) => q.team === this.attack);
    const c = att.length ? att[Math.floor(R() * att.length)] : null;
    Object.assign(this.bomb, { state: c ? 'carried' : 'none', carrier: c ? c.id : -1, site: '', left: 0 });
    this.aim = this.sites.length ? this.sites[Math.floor(R() * this.sites.length)].id : '';    // where the attacking bots go this round
    this.split = R() < 0.5 ? 0 : 1;                                                             // and how the defending bots split up
    for (const q of match.players) if (q.bot) this.botBuy(match, q);
    match.ev.push({ t: 'round', n: this.round, attack: this.attack });
  }

  step(match) {
    if (match.over) return;
    const R = this.rules, dt = M.tick, b = this.bomb;
    this.t += dt;
    if (this.phase === 'freeze') { if (this.t >= R.freeze) { this.phase = 'live'; this.t = 0; match.ev.push({ t: 'go' }); } return; }
    if (this.phase === 'after') {
      if (this.t < R.after) return;
      const won = this.score[0] >= R.win ? 0 : this.score[1] >= R.win ? 1 : -1;
      if (won >= 0) return this.finish(match, won, false);
      if (this.round >= R.half * 2) return this.finish(match, this.score[0] >= this.score[1] ? 0 : 1, this.score[0] === this.score[1]);
      this.round++;
      if (this.round === R.half + 1) {                                                          // half time: swap sides, money starts again
        this.attack = 1 - this.attack; this.streak = [0, 0];
        for (const q of match.players) { q.money = R.start; q.owned = { main: null, pistol: 'pip' }; q.kit = false; q.alive = false; }
        match.ev.push({ t: 'half' });
      }
      return this.newRound(match);
    }
    // live
    if (b.state === 'planted') {
      b.left -= dt;
      if (b.left <= 0) { b.left = 0; return this.explode(match); }
    } else if (this.t >= R.round) return this.endRound(match, this.defend(), 'time');
    // a dropped bomb: the first attacker to walk over it takes it
    if (b.state === 'dropped') {
      for (const q of match.players) {
        if (!q.alive || q.team !== this.attack) continue;
        if (Math.hypot(q.p.x - b.x, q.p.z - b.z) < 1.1 && Math.abs(q.p.y - b.y) < 1.6) { b.state = 'carried'; b.carrier = q.id; match.ev.push({ t: 'pickup', id: q.id }); break; }
      }
    }
  }

  // the site somebody's feet are on, or null
  siteAt(p) {
    for (const s of this.sites) if (p.x >= s.x0 && p.x <= s.x1 && p.z >= s.z0 && p.z <= s.z1 && p.y > s.y - 0.6 && p.y < s.y + 1.6) return s;
    return null;
  }

  // Each player's keys, before they move. Frozen at the start of a round; while planting or defusing you stand still.
  input(match, q, i) {
    const o = q.inp || (q.inp = { bits: 0, yaw: 0, pitch: 0 }), R = this.rules, b = this.bomb, p = q.p;
    o.bits = i.bits; o.yaw = i.yaw; o.pitch = i.pitch;
    if (this.phase === 'freeze') { o.bits &= FROZEN; return o; }
    if (this.phase !== 'live') { q.act = null; return o; }
    let kind = null;
    if ((i.bits & K.USE) && p.g && (q.act || Math.hypot(p.vx, p.vz) < 2.5)) {
      if (b.state === 'carried' && b.carrier === q.id && this.siteAt(p)) kind = 'plant';
      else if (b.state === 'planted' && q.team !== this.attack && Math.hypot(p.x - b.x, p.z - b.z) < 1.5 && Math.abs(p.y - b.y) < 1.3 && (!this.defuser || this.defuser === q)) kind = 'defuse';
    }
    if (!kind) { if (q.act) this.stop(q); return o; }
    if (!q.act || q.act.kind !== kind) {
      q.act = { kind, t: 0, need: kind === 'plant' ? R.plant : q.kit ? R.kit : R.defuse };
      if (kind === 'defuse') this.defuser = q;
      match.ev.push({ t: kind === 'plant' ? 'planting' : 'defusing', id: q.id, kit: !!q.kit });
    }
    o.bits &= ~MOVING;
    q.act.t += M.tick;
    if (q.act.t >= q.act.need) { q.act = null; if (kind === 'plant') this.plant(match, q); else this.defused(match, q); }
    return o;
  }
  stop(q) { if (this.defuser === q) this.defuser = null; q.act = null; }
  // online: the browser guesses its own movement before the server answers. The same holding still, with no planting or paying.
  mask(match, q, bits) { if (this.phase === 'freeze') return bits & FROZEN; if (q.act) return bits & ~MOVING; return bits; }

  plant(match, q) {
    const b = this.bomb, s = this.siteAt(q.p);
    Object.assign(b, { state: 'planted', carrier: -1, x: q.p.x, y: q.p.y, z: q.p.z, site: s.id, left: this.rules.bomb });
    this.earn(q, this.rules.pay.plant);
    match.ev.push({ t: 'plant', id: q.id, site: s.id, at: [b.x, b.y, b.z] });
  }
  defused(match, q) {
    this.bomb.state = 'defused'; this.defuser = null;
    this.earn(q, this.rules.pay.defuse);
    match.ev.push({ t: 'defuse', id: q.id, at: [this.bomb.x, this.bomb.y, this.bomb.z] });
    this.endRound(match, this.defend(), 'defuse');
  }
  explode(match) {
    const b = this.bomb, R = this.rules;
    b.state = 'exploded';
    match.ev.push({ t: 'blast', at: [b.x, b.y, b.z] });
    this.endRound(match, this.attack, 'bomb');
    for (const q of match.players) {
      if (!q.alive) continue;
      const d = Math.hypot(q.p.x - b.x, q.p.y + 1 - b.y, q.p.z - b.z);
      if (d >= R.blast) continue;
      const damage = Math.round(260 * (1 - d / R.blast) ** 1.6);
      if (damage < 1) continue;
      q.hp -= damage; q.hurt = 0.5;
      match.ev.push({ t: 'hurt', id: q.id, by: -1, damage, part: 'body', from: [b.x, b.y + 0.3, b.z], d: null, hp: Math.max(0, q.hp) });
      if (q.hp <= 0) match.kill(q, null, { weapon: 'bomb' });
    }
  }

  kill(match, v, by) {
    v.wait = 0;                                                                                // out until the next round
    if (v.act) this.stop(v);
    if (by && by !== v && by.team !== v.team) this.earn(by, this.rules.pay.kill);
    const b = this.bomb;
    if (b.state === 'carried' && b.carrier === v.id) {
      Object.assign(b, { state: 'dropped', carrier: -1, x: v.p.x, y: Math.max(v.p.y, match.map.min[1]), z: v.p.z });
      match.ev.push({ t: 'drop', id: v.id, at: [b.x, b.y, b.z] });
    }
    if (this.phase === 'live') this.check(match);
  }
  // is one side all down?
  check(match) {
    const alive = (t) => match.players.some((q) => q.alive && q.team === t), any = (t) => match.players.some((q) => q.team === t);
    const A = this.attack, D = this.defend();
    if (this.bomb.state === 'planted') { if (any(D) && !alive(D)) this.endRound(match, A, 'elim'); return; }
    if (any(A) && !alive(A)) this.endRound(match, D, 'elim');
    else if (any(D) && !alive(D)) this.endRound(match, A, 'elim');
  }

  endRound(match, team, why) {
    const P = this.rules.pay;
    this.phase = 'after'; this.t = 0; this.score[team]++; this.defuser = null;
    this.streak[team] = 0; this.streak[1 - team]++;
    const loss = Math.min(P.lossMost, P.loss + P.lossUp * (this.streak[1 - team] - 1));
    for (const q of match.players) { q.act = null; if (q.team === team) this.earn(q, P.win); else if (q.team === 1 - team) this.earn(q, loss); }
    this.last = { winner: team, why, round: this.round, side: team === this.attack ? 0 : 1 };
    match.ev.push({ t: 'roundend', winner: team, why, n: this.round, side: this.last.side, loss });
  }
  finish(match, team, tie) {
    this.phase = 'done';
    match.over = { winner: team, tie, team: true, table: match.table().map((q) => q.id) };
    match.ev.push({ t: 'end', winner: team, tie, team: true });
  }
  earn(q, n) { q.money = Math.min(this.rules.most, (q.money || 0) + n); }

  // ---------------------------------------------------------------- buying (B)
  // Can q buy right now? Only in the first seconds of a round, and only near your own start.
  buyTime() { return this.phase === 'freeze' ? this.rules.freeze - this.t + this.rules.buy : this.phase === 'live' ? Math.max(0, this.rules.buy - this.t) : 0; }
  canBuy(match, q) {
    if (!q.alive || this.buyTime() <= 0) return false;
    const S = match.map.sides[this.side(q.team)];
    return S.some((s) => Math.hypot(q.p.x - s[0], q.p.z - s[2]) < this.rules.buyZone);
  }
  // what one thing is for q: { price, owned, can (affordable and allowed), why (when not) }
  offer(match, q, id) {
    const price = PRICES[id], owned = id === 'kit' ? !!q.kit : (q.owned && (q.owned.main === id || q.owned.pistol === id));
    let why = '';
    if (id === 'kit' && q.team === this.attack) why = 'Defenders only';
    else if (owned) why = 'You have it';
    else if (!this.canBuy(match, q)) why = this.buyTime() <= 0 ? 'Buying time is over' : 'Too far from your start';
    else if ((q.money || 0) < price) why = 'Not enough money';
    return { price, owned, can: !why, why };
  }
  buy(match, q, id) {
    const o = this.offer(match, q, id);
    if (!o.can) return o.why;
    q.money -= o.price;
    if (id === 'kit') q.kit = true;
    else {
      const slot = slotOf(id);
      if (slot === 0) q.owned.main = id; else q.owned.pistol = id;
      give(q.load, slot, id);
    }
    match.ev.push({ t: 'buy', id: q.id, item: id });
    return true;
  }
  // bots buy at the start of a round: a rifle when they can, something cheaper when money is short, a kit to defend
  botBuy(match, q) {
    const R = match.random, has = q.owned.main;
    if (!has) {
      const m = q.money, wants = m >= 6000 && R() < 0.18 ? 'longreach' : m >= 3600 && R() < 0.4 ? 'halberd' : m >= 2700 ? 'rifle' : m >= 1900 || (this.round === 2 && m >= 1250) || this.round === this.rules.half + 2 ? (R() < 0.6 ? 'wasp' : 'breaker') : null;
      if (wants && m >= PRICES[wants]) this.buy(match, q, wants);
      else if (!wants && m >= 1000 && R() < 0.35 && q.owned.pistol === 'pip') this.buy(match, q, 'mallet');
    }
    if (q.team !== this.attack && !q.kit && q.money >= PRICES.kit + 200 && R() < 0.65) this.buy(match, q, 'kit');
  }

  // ---------------------------------------------------------------- the screen
  // the clock: time left in this part of the round (the bomb's own clock once it is planted)
  left() {
    const R = this.rules;
    if (this.phase === 'freeze') return Math.max(0, R.freeze - this.t);
    if (this.phase === 'live') return this.bomb.state === 'planted' ? this.bomb.left : Math.max(0, R.round - this.t);
    return Math.max(0, R.after - this.t);
  }
  line(match, me) {
    const s = this.score, t = me.team < 0 ? 0 : me.team;
    return `${TEAMS[t].name} ${s[t]}  ·  ${s[1 - t]} ${TEAMS[1 - t].name}  ·  round ${this.round}  ·  ${t === this.attack ? 'attack' : 'defend'}`;
  }
  // how many of each team are still standing
  standing(match) { return [0, 1].map((t) => match.players.filter((q) => q.team === t && q.alive).length); }
  why(w) { return WHY[w] || ''; }
  result(match, me) {
    const o = match.over, s = this.score;
    return { head: o.tie ? 'A draw, 12 to 12' : o.winner === me.team ? 'Your team won' : `${TEAMS[o.winner].name} won`, sub: `Rounds: ${TEAMS[0].name} ${s[0]}  ·  ${s[1]} ${TEAMS[1].name}` };
  }
}
