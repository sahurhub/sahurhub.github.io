// SKIDFIRE - makes the mode object for a mode id (see list.js). Practice is made by the page itself, so finished tips stay finished.
import { FreeForAll } from './ffa.js';
import { TeamDeathmatch } from './tdm.js';
import { GunGame } from './gungame.js';
import { OneShot } from './oneshot.js';
import { BombDefusal } from './bomb.js';

export function makeMode(id, rules = {}) {
  switch (id) {
    case 'tdm': return new TeamDeathmatch(rules);
    case 'gungame': return new GunGame(rules);
    case 'oneshot': return new OneShot(rules);
    case 'bomb': return new BombDefusal(rules);
    default: return new FreeForAll(rules);
  }
}
