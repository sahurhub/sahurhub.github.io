// SKIDFIRE - what a player carries: the weapon in the hands, switching with 1, 2 and 3, and looking at it with F.
// Shared by the browser and the server. Like weapons.js, nothing in here knows how the player is moving.
import { MOVE, K } from './config.js';
import { WEAPONS, WEV, newWeapon, stepWeapon, stepKnife } from './weapons.js';

const KEY = [K.SLOT1, K.SLOT2, K.SLOT3];

// slots: what the keys 1, 2 and 3 take out: main weapon, pistol, knife. An empty slot is null.
// ammo: { id: [mag, reserve] } to start a weapon with fewer bullets than full (One Shot).
export function newLoadout(slots = ['rifle', 'pip', 'knife'], ammo = null) {
  const list = {};
  for (const id of slots) if (id && !list[id]) list[id] = ammo && ammo[id] ? newWeapon(id, ammo[id][0], ammo[id][1]) : newWeapon(id);
  const now = slots.find((s) => s) || 'knife';
  if (!list[now]) list[now] = newWeapon(now);
  return { slots, list, now, inspect: 0, was: 0 };
}
export const inHand = (l) => l.list[l.now];

function takeOut(l, id) {
  const a = inHand(l), b = l.list[id];
  a.reload = 0; a.shots = 0; a.zoom = 0; a.scope = 0;            // putting a weapon away stops its reload (no new bullets) and leaves the scope
  b.up = a.up; b.right = a.right; b.tu = a.tu; b.tr = a.tr;      // the view comes back down smoothly instead of jumping
  if (a !== b) { a.up = a.right = a.tu = a.tr = 0; }
  b.draw = WEAPONS[id].draw; b.wait = Math.max(0, b.wait); b.idle = 9; b.swing = 0;
  l.now = id;
}

// Swap the weapon in slot i for another one (Gun Game), and take it out.
export function give(l, i, id, ammo = null) {
  const old = l.slots[i];
  l.slots = l.slots.slice(); l.slots[i] = id;
  if (old && old !== id && !l.slots.includes(old)) { if (l.now === old) l.now = id; delete l.list[old]; }
  l.list[id] = ammo ? newWeapon(id, ammo[0], ammo[1]) : newWeapon(id);
  takeOut(l, id);
}

// One step of 1/64 s. Returns WEV bits.
export function stepLoadout(l, bits) {
  const fresh = bits & ~l.was; l.was = bits;
  let ev = 0;
  for (let i = 0; i < KEY.length; i++) if ((fresh & KEY[i]) && l.slots[i] && l.slots[i] !== l.now) { takeOut(l, l.slots[i]); ev |= WEV.SWITCH; break; }
  const ws = inHand(l), W = WEAPONS[l.now];
  ev |= W.melee ? stepKnife(ws, (bits & K.FIRE) !== 0, (bits & K.ALT) !== 0) : stepWeapon(ws, (bits & K.FIRE) !== 0, (bits & K.RELOAD) !== 0, (bits & K.ALT) !== 0);

  // looking at the weapon: anything useful stops it, and it never makes you wait
  if (ev & (WEV.FIRE | WEV.EMPTY | WEV.RELOAD | WEV.SLASH | WEV.STAB | WEV.SWITCH | WEV.SCOPE)) l.inspect = 0;
  else if ((fresh & K.INSPECT) && ws.draw <= 0 && !ws.reload && ws.wait <= 0 && !ws.zoom) { l.inspect = MOVE.tick; ev |= WEV.INSPECT; }
  else if (l.inspect > 0) { l.inspect += MOVE.tick; if (l.inspect >= W.inspect) l.inspect = 0; }
  return ev;
}
