// SKIDFIRE - Free-for-all: everybody against everybody for 10 minutes, most kills wins.
// A mode only says what is special about it. Moving, shooting and getting hurt are in match.js and the same for every mode.
import { WEAPONS } from '../weapons.js';

export const FFA_RULES = {
  time: 600,            // seconds
  respawn: 2,           // seconds until you come back
  guard: 3,             // spawn protection in seconds. Firing or swinging the knife ends it at once.
};

export const nth = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

// a kill gives one magazine of spare bullets for the weapon that did it (up to a full reserve)
export function refill(by, v, how) {
  if (!by || by === v || !how || !how.weapon) return;
  const ws = by.load.list[how.weapon], W = WEAPONS[how.weapon];
  if (ws && W.reserve) ws.reserve = Math.min(W.reserve, ws.reserve + W.mag);
}

export class FreeForAll {
  constructor(rules = {}) {
    this.id = 'ffa'; this.name = 'Free-for-all'; this.rules = { ...FFA_RULES, ...rules };
    this.respawn = this.rules.respawn; this.guard = this.rules.guard; this.pick = true;
  }
  start(match) { this.match = match; }
  left(match) { return Math.max(0, this.rules.time - match.time); }
  // the line under the clock, and the result at the end
  line(match, me) { const t = match.table(), top = t[0]; return `${nth(t.indexOf(me) + 1)}  ·  ${me.kills} kill${me.kills === 1 ? '' : 's'}${top !== me ? `  ·  top: ${top.name} ${top.kills}` : ''}`; }
  result(match, me) {
    const t = match.table(), top = t[0], mine = t.indexOf(me) + 1, drew = match.over.tie ? t.filter((q) => q.kills === top.kills) : [];
    const head = drew.includes(me) ? 'A draw at the top' : drew.length ? `A draw: ${drew.map((q) => q.name).join(', ')}` : mine === 1 ? 'You won' : `${top.name} won`;
    return { head, sub: `You came ${nth(mine)} with ${me.kills} kill${me.kills === 1 ? '' : 's'}` };
  }

  // Where to come back: far from everybody else and out of their sight, a bit of chance among the best ones.
  spawnAt(match, q) {
    const S = match.map.spawns, foes = match.players.filter((o) => o !== q && o.alive);
    let best = null, top = -Infinity;
    for (const s of S) {
      let near = 40, seen = 0;
      for (const o of foes) {
        const d = Math.hypot(o.p.x - s[0], o.p.y - s[1], o.p.z - s[2]);
        near = Math.min(near, d);
        if (d < 45 && match.sees(o, s)) seen++;
      }
      const score = Math.min(near, 30) - seen * 30 - (near < 2 ? 100 : 0) + match.random() * 5;
      if (score > top) { top = score; best = s; }
    }
    return best;
  }

  // The start, when everybody comes in at once: one spawn point each, picked together so that they see each other as little
  // as possible and are far apart. (One by one, the last few would only have places in sight of somebody left.)
  spawnAll(match) {
    const S = match.map.spawns, n = S.length, P = match.players, k = Math.min(P.length, n), R = match.random, w = match.world;
    const pen = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = S[i], b = S[j], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz);
      const seen = !w.ray(a[0], a[1] + 1.6, a[2], dx / d, dy / d, dz / d, d);
      pen[i][j] = pen[j][i] = (seen && d < 15 ? 200 : 0) + (seen && d < 32 ? 40 + (32 - d) : 0) + (d < 8 ? (8 - d) * 4 : 0) + R() * 4;      // a little chance, so that it is not the same every time
    }
    // start from a random set, swap places in and out while that makes it better; do that a few times and keep the best
    const cost = (set, i, u) => { let s = 0; for (let j = 0; j < k; j++) if (j !== i) s += pen[u][set[j]]; return s; };
    let best = null, top = Infinity;
    for (let t = 0; t < 24; t++) {
      const all = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
      const set = all.slice(0, k), rest = all.slice(k);
      for (let better = true; better;) {
        better = false;
        for (let i = 0; i < k; i++) for (let r = 0; r < rest.length; r++) {
          if (cost(set, i, rest[r]) < cost(set, i, set[i]) - 1e-9) { [set[i], rest[r]] = [rest[r], set[i]]; better = true; }
        }
      }
      let s = 0; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) s += pen[set[i]][set[j]];
      if (s < top) { top = s; best = set; }
    }
    for (let i = k - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [best[i], best[j]] = [best[j], best[i]]; }      // who gets which place: by chance
    P.forEach((q, i) => match.spawn(q, i < k ? S[best[i]] : null));
  }

  // a kill fills up the spare bullets of the weapon that did it by one magazine (up to a full reserve)
  kill(match, v, by, how) { refill(by, v, how); }

  step(match) {
    if (match.over || match.time < this.rules.time) return;
    const t = match.table(), w = t[0], tie = t[1] && t[1].kills === w.kills;
    match.over = { winner: w.id, tie, table: t.map((q) => q.id) };
    match.ev.push({ t: 'end', winner: w.id, tie });
  }
}
