// SKIDFIRE - One Shot: a pistol with one bullet, and the knife. Any hit knocks anybody over. Every kill gives one bullet back.
// Everybody has 3 lives; the last one still in wins. If 10 minutes run out first: most lives left, then most kills (the same is a draw).
import { newLoadout } from '../loadout.js';
import { FreeForAll, nth } from './ffa.js';

// With bots: you and 5 of them. Every hit kills, so a round with 10 people was over in about 40 seconds (with 6: about a minute,
// and you get a bigger share of it).
export const OS_RULES = { time: 600, lives: 3, respawn: 3, guard: 0, gun: 'pip', bots: 5 };

export class OneShot extends FreeForAll {
  constructor(rules = {}) {
    super({ ...OS_RULES, ...rules });
    this.id = 'oneshot'; this.name = 'One Shot'; this.pick = false; this.guard = this.rules.guard; this.bots = this.rules.bots;
  }
  // everybody's lives are filled when they all come in at the start (players are added after the mode starts)
  spawnAll(match) { for (const q of match.players) q.lives = this.rules.lives; super.spawnAll(match); }
  loadout() { const g = this.rules.gun; return newLoadout([null, g, 'knife'], { [g]: [1, 0] }); }
  damage() { return 1000; }
  order(a, b) { return b.lives - a.lives; }
  kill(match, v, by) {
    v.lives = Math.max(0, v.lives - 1);
    if (v.lives === 0) v.wait = 0;                                                                // out: stays down and watches
    if (by && by !== v && by.alive) { const ws = by.load.list[this.rules.gun]; if (ws) ws.mag++; match.ev.push({ t: 'bullet', id: by.id }); }
    const still = match.players.filter((q) => q.lives > 0);
    if (!match.over && still.length <= 1 && match.players.length > 1) this.finish(match, still[0] || by || v, false);
  }
  step(match) {
    if (match.over || match.time < this.rules.time) return;
    const t = match.table(), a = t[0], b = t[1];
    this.finish(match, a, !!b && a.lives === b.lives && a.kills === b.kills);
  }
  finish(match, q, tie) {
    match.over = { winner: q.id, tie, table: match.table().map((p) => p.id) };
    match.ev.push({ t: 'end', winner: q.id, tie });
  }
  line(match, me) {
    const still = match.players.filter((q) => q.lives > 0).length;
    return `${me.lives > 0 ? `${me.lives} ${me.lives === 1 ? 'life' : 'lives'} left` : 'You are out'}  ·  ${still} still in  ·  ${me.kills} kill${me.kills === 1 ? '' : 's'}`;
  }
  result(match, me) {
    const t = match.table(), top = t[0], mine = t.indexOf(me) + 1;
    const head = match.over.tie ? 'A draw at the top' : top === me ? 'You won' : `${top.name} won`;
    return { head, sub: `${match.time < this.rules.time ? 'Last one standing' : 'Time ran out'}  ·  you came ${nth(mine)} with ${me.kills} kill${me.kills === 1 ? '' : 's'}` };
  }
}
