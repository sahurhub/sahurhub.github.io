// SKIDFIRE - Team Deathmatch: two teams of five. First team to 75 kills wins, or the team with most kills after 10 minutes.
// Friendly fire is off: bullets and knives go through your own team. Respawns, protection and the weapon menu as in Free-for-all.
import { refill } from './ffa.js';

export const TDM_RULES = { time: 600, goal: 75, respawn: 2, guard: 3 };
export const TEAMS = [{ name: 'Ember', colour: '#ff6a2b' }, { name: 'Tide', colour: '#2fb3a6' }];

// the spawn points at the two ends of the map, along its longest side: one end for each team at the start.
// The ones in the middle are left out, so the two teams never start close to each other.
export function halves(map) {
  const S = map.spawns, xs = S.map((s) => s[0]), zs = S.map((s) => s[2]);
  const wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs) ? 0 : 2;
  const order = S.map((s, i) => i).sort((a, b) => S[a][wide] - S[b][wide]), h = Math.min(Math.floor(order.length / 2), Math.max(5, Math.floor(order.length * 0.4)));
  return [order.slice(0, h), order.slice(order.length - h)];
}

export class TeamDeathmatch {
  constructor(rules = {}) {
    this.id = 'tdm'; this.name = 'Team Deathmatch'; this.rules = { ...TDM_RULES, ...rules }; this.teams = TEAMS;
    this.respawn = this.rules.respawn; this.guard = this.rules.guard; this.pick = true; this.score = [0, 0];
  }
  start(match) { this.match = match; this.score = [0, 0]; this.sides = halves(match.map); }
  left(match) { return Math.max(0, this.rules.time - match.time); }
  foes(a, b) { return a.team !== b.team; }
  canHurt(a, b) { return a === b || a.team !== b.team; }

  // the line under the clock, and the result at the end
  line(match, me) { const s = this.score, t = me.team; return `${TEAMS[t].name} ${s[t]}  ·  ${s[1 - t]} ${TEAMS[1 - t].name}  ·  first to ${this.rules.goal}`; }
  result(match, me) {
    const o = match.over, s = this.score;
    return { head: o.tie ? 'A draw' : o.winner === me.team ? 'Your team won' : `${TEAMS[o.winner].name} won`, sub: `${TEAMS[0].name} ${s[0]}  ·  ${s[1]} ${TEAMS[1].name}` };
  }

  // Coming back: far from enemies and out of their sight, a little nearer to your own team.
  spawnAt(match, q) {
    const S = match.map.spawns;
    let best = null, top = -Infinity;
    for (const s of S) {
      let foe = 40, mate = 40, seen = 0;
      for (const o of match.players) {
        if (o === q || !o.alive) continue;
        const d = Math.hypot(o.p.x - s[0], o.p.y - s[1], o.p.z - s[2]);
        if (o.team === q.team) mate = Math.min(mate, d);
        else { foe = Math.min(foe, d); if (d < 45 && match.sees(o, s)) seen++; }
      }
      const score = Math.min(foe, 30) - seen * 30 - Math.min(mate, 30) * 0.25 - (mate < 2 || foe < 2 ? 100 : 0) + match.random() * 5;
      if (score > top) { top = score; best = s; }
    }
    return best;
  }

  // The start: each team on its own half, spread over it
  spawnAll(match) {
    const S = match.map.spawns;
    for (let t = 0; t < 2; t++) {
      const team = match.players.filter((q) => q.team === t), side = this.sides[t].slice();
      for (let i = side.length - 1; i > 0; i--) { const j = Math.floor(match.random() * (i + 1)); [side[i], side[j]] = [side[j], side[i]]; }
      team.forEach((q, i) => match.spawn(q, i < side.length ? S[side[i]] : null));
    }
  }

  kill(match, v, by, how) {
    if (by && by !== v && by.team !== v.team) { this.score[by.team]++; refill(by, v, how); }
    if (!match.over && by && this.score[by.team] >= this.rules.goal) this.finish(match, by.team, false);
  }
  step(match) {
    if (match.over || match.time < this.rules.time) return;
    const s = this.score; this.finish(match, s[0] >= s[1] ? 0 : 1, s[0] === s[1]);
  }
  finish(match, team, tie) {
    match.over = { winner: team, tie, team: true, table: match.table().map((q) => q.id) };
    match.ev.push({ t: 'end', winner: team, tie, team: true });
  }
}
