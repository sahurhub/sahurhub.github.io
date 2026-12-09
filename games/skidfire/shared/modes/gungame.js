// SKIDFIRE - Gun Game: everybody against everybody, and every kill swaps your gun for the next one on the list.
// The last step is the knife: the first person to get a kill with it wins. Back 2 s after going down, protected until you fire.
// If 10 minutes run out first, whoever got furthest wins (then most kills; the same is a draw).
import { newLoadout } from '../loadout.js';
import { WEAPONS, slotOf } from '../weapons.js';
import { FreeForAll, nth } from './ffa.js';

// every gun comes twice (with 10 people, once each made a match last about a minute), the pistols near the end, the knife last
export const LADDER = ['wasp', 'rifle', 'halberd', 'breaker', 'longreach', 'rifle', 'wasp', 'breaker', 'halberd', 'longreach', 'mallet', 'pip', 'mallet', 'pip', 'knife'];
export const GG_RULES = { time: 600, respawn: 2, guard: 3 };

export class GunGame extends FreeForAll {
  constructor(rules = {}) {
    super({ ...GG_RULES, ...rules });
    this.id = 'gungame'; this.name = 'Gun Game'; this.pick = false; this.ladder = LADDER;
  }
  // the gun for your step on the list, and the knife (always on 3)
  loadout(match, q) {
    const id = LADDER[Math.min(q.score, LADDER.length - 1)], slots = [null, null, 'knife'];
    if (id !== 'knife') slots[slotOf(id)] = id;
    return newLoadout(slots);
  }
  order(a, b) { return b.score - a.score; }
  kill(match, v, by, how) {
    if (!by || by === v || match.over) return;
    const last = LADDER.length - 1;
    if (by.score >= last) { if (how.weapon === 'knife') this.finish(match, by, false); return; }     // on the knife only a knife kill counts
    by.score++;
    const was = by.load.was; by.load = this.loadout(match, by); by.load.was = was;                  // the next gun, straight into the hands
    match.ev.push({ t: 'level', id: by.id, level: by.score, weapon: LADDER[by.score] });
  }
  step(match) {
    if (match.over || match.time < this.rules.time) return;
    const t = match.table(), a = t[0], b = t[1];
    this.finish(match, a, !!b && a.score === b.score && a.kills === b.kills);
  }
  finish(match, q, tie) {
    match.over = { winner: q.id, tie, table: match.table().map((p) => p.id) };
    match.ev.push({ t: 'end', winner: q.id, tie });
  }
  line(match, me) {
    const t = match.table(), top = t[0], w = LADDER[Math.min(me.score, LADDER.length - 1)];
    return `${WEAPONS[w].name} (${me.score + 1} of ${LADDER.length})${top !== me ? `  ·  ahead: ${top.name} on ${top.score + 1}` : `  ·  you are ahead`}`;
  }
  result(match, me) {
    const t = match.table(), top = t[0], mine = t.indexOf(me) + 1, knifed = match.time < this.rules.time;
    const head = match.over.tie ? 'A draw at the top' : top === me ? 'You won' : `${top.name} won`;
    return { head, sub: `${knifed ? 'Finished with a knife kill' : 'Time ran out'}  ·  you came ${nth(mine)}, ${me.score + 1} of ${LADDER.length}` };
  }
}
