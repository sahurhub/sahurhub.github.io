// SKIDFIRE - what a player carries: the weapon in the hands, switching with 1, 2 and 3, and looking at it with F.
// Shared by the browser and the server. Like weapons.js, nothing in here knows how the player is moving.
import { MOVE, K } from './config.js';
import { WEAPONS, WEV, newWeapon, stepWeapon, stepKnife } from './weapons.js';

const KEY = [K.SLOT1, K.SLOT2, K.SLOT3];

// slots: what the keys 1, 2 and 3 take out. Until there are pistols (step 3) both 2 and 3 are the knife.
export function newLoadout(slots = ['rifle', 'knife', 'knife']) {
  const list = {};
  for (const id of slots) if (!list[id]) list[id] = newWeapon(id);
  return { slots, list, now: slots[0], inspect: 0, was: 0 };
}
export const inHand = (l) => l.list[l.now];

function takeOut(l, id) {
  const a = inHand(l), b = l.list[id];
  a.reload = 0; a.shots = 0;                                     // putting a weapon away stops its reload: no new bullets
  b.up = a.up; b.right = a.right; b.tu = a.tu; b.tr = a.tr;      // the view comes back down smoothly instead of jumping
  a.up = a.right = a.tu = a.tr = 0;
  b.draw = WEAPONS[id].draw; b.wait = 0; b.idle = 9; b.swing = 0;
  l.now = id;
}

// One step of 1/64 s. Returns WEV bits.
export function stepLoadout(l, bits) {
  const fresh = bits & ~l.was; l.was = bits;
  let ev = 0;
  for (let i = 0; i < KEY.length; i++) if ((fresh & KEY[i]) && l.slots[i] && l.slots[i] !== l.now) { takeOut(l, l.slots[i]); ev |= WEV.SWITCH; break; }
  const ws = inHand(l), W = WEAPONS[l.now];
  ev |= W.melee ? stepKnife(ws, (bits & K.FIRE) !== 0, (bits & K.ALT) !== 0) : stepWeapon(ws, (bits & K.FIRE) !== 0, (bits & K.RELOAD) !== 0);

  // looking at the weapon: anything useful stops it, and it never makes you wait
  if (ev & (WEV.FIRE | WEV.EMPTY | WEV.RELOAD | WEV.SLASH | WEV.STAB | WEV.SWITCH)) l.inspect = 0;
  else if ((fresh & K.INSPECT) && ws.draw <= 0 && !ws.reload && ws.wait <= 0) { l.inspect = MOVE.tick; ev |= WEV.INSPECT; }
  else if (l.inspect > 0) { l.inspect += MOVE.tick; if (l.inspect >= W.inspect) l.inspect = 0; }
  return ev;
}
