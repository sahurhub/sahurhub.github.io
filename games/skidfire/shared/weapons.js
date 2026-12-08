// SKIDFIRE - weapons: firing, recoil, reloading, where a bullet goes. Shared by the browser and the server.
//
// THE ACCURACY RULE: nothing in this file is ever given the player's speed, stance or position. stepWeapon() and shotDir()
// only get the weapon, the trigger and where the player is looking, so standing, walking, running, strafing, crouching and
// sliding can not be told apart here. tools/tests.js checks that the bullets really are identical.
import { MOVE } from './config.js';

const DEG = Math.PI / 180;

// Recoil: how far each shot of a spray kicks the view, in degrees [up, right]. Learn it, pull the mouse the other way.
const ridgeback = [
  [0.34, 0.00], [0.44, 0.04], [0.56, -0.05], [0.64, 0.06], [0.66, 0.08], [0.62, 0.12], [0.54, 0.16], [0.44, 0.22], [0.32, 0.28], [0.22, 0.30],
  [0.14, 0.24], [0.10, 0.08], [0.08, -0.16], [0.08, -0.32], [0.10, -0.38], [0.10, -0.38], [0.08, -0.34], [0.08, -0.26], [0.10, -0.12], [0.10, 0.10],
  [0.08, 0.28], [0.06, 0.36], [0.06, 0.36], [0.08, 0.30], [0.08, 0.16], [0.06, -0.10], [0.06, -0.28], [0.06, -0.32], [0.06, -0.26], [0.06, -0.10],
];

export const WEAPONS = {
  rifle: {
    name: 'Ridgeback', kind: 'Rifle', auto: true,
    mag: 30, reserve: 90, rpm: 600, reload: 2.3, draw: 0.6, inspect: 4.6,
    damage: 31, head: 4, legs: 0.75,           // damage to the body, and how much more or less for other hits
    range: [22, 60, 0.82],                     // full damage up to 22 m, falling to 82% at 60 m (a headshot is still 100 or more)
    spread: 0.16,                              // every bullet lands within this many degrees of the crosshair. Always.
    kick: ridgeback, settle: 0.55,             // how quickly the view follows each kick (share of the way per step)
    calm: 0.16, back: 13,                      // recoil starts going away this long after the last shot, this many degrees a second
  },
  knife: {
    name: 'Sluice', kind: 'Knife', melee: true,
    draw: 0.7, inspect: 6.05,
    // gap = time until the next swing, reach = metres from the eyes, back = damage when you hit somebody from behind
    slash: { gap: 0.45, reach: 1.7, damage: 36, back: 80 },        // left click: quick
    stab: { gap: 1.0, reach: 1.45, damage: 70, back: 150 },        // right click: slow and hard
    settle: 0.55, calm: 0, back: 13,
  },
};

export function newWeapon(id) {
  const w = WEAPONS[id];
  return { id, mag: w.mag || 0, reserve: w.reserve || 0, wait: 0, reload: 0, draw: w.draw, shots: 0, idle: 9, n: 0, held: 0, up: 0, right: 0, tu: 0, tr: 0, swing: 0 };
}

export const WEV = { FIRE: 1, EMPTY: 2, RELOAD: 4, READY: 8, SLASH: 16, STAB: 32, SWITCH: 64, INSPECT: 128 };

// the view follows the kick, and comes back down when you stop firing
function calmDown(ws, w, dt) {
  ws.idle += dt;
  if (ws.idle > w.calm) {
    const l = Math.hypot(ws.tu, ws.tr), d = w.back * dt;
    if (l <= d) { ws.tu = ws.tr = 0; ws.shots = 0; } else { ws.tu -= ws.tu / l * d; ws.tr -= ws.tr / l * d; ws.shots = Math.max(0, ws.shots - 22 * dt); }
  }
  ws.up += (ws.tu - ws.up) * w.settle; ws.right += (ws.tr - ws.right) * w.settle;
}

// The knife: hold left to keep slashing, right for a stab. Returns WEV.SLASH, WEV.STAB or 0.
// ws.swing says which one it was (1 or 2), ws.idle how long ago, ws.n how many there were (the hand changes sides).
export function stepKnife(ws, slash, stab) {
  const w = WEAPONS[ws.id], dt = MOVE.tick;
  if (ws.draw > 0) ws.draw -= dt;
  ws.wait -= dt;
  calmDown(ws, w, dt);
  if ((!slash && !stab) || ws.wait > 1e-9 || ws.draw > 0) return 0;
  ws.wait = (slash ? w.slash : w.stab).gap; ws.n++; ws.idle = 0; ws.swing = slash ? 1 : 2;
  return slash ? WEV.SLASH : WEV.STAB;
}

// One step of 1/64 s. Returns WEV bits. At most one bullet per step.
// When WEV.FIRE is set, ask shotDir() for the direction BEFORE the next step.
export function stepWeapon(ws, trigger, reloadKey) {
  const w = WEAPONS[ws.id], dt = MOVE.tick;
  let ev = 0;
  if (ws.draw > 0) ws.draw -= dt;
  ws.wait -= dt;
  calmDown(ws, w, dt);

  if (ws.reload > 0) {
    ws.reload -= dt;
    if (ws.reload <= 0) { const k = Math.min(w.mag - ws.mag, ws.reserve); ws.mag += k; ws.reserve -= k; ws.reload = 0; ev |= WEV.READY; }
  } else if ((reloadKey || (!ws.mag && ws.idle > 0.35)) && ws.mag < w.mag && ws.reserve > 0 && ws.draw <= 0) {      // R, or by itself when empty
    ws.reload = w.reload; ev |= WEV.RELOAD; }

  const pull = trigger && (w.auto || !ws.held);
  if (pull && ws.wait <= 1e-9 && ws.reload <= 0 && ws.draw <= 0) {
    if (ws.mag > 0) {
      const gap = 60 / w.rpm;
      ws.wait = ws.wait > -dt ? ws.wait + gap : gap;             // keeps the average rate right although 0.1 s is not a whole number of steps
      ws.mag--; ws.n++; ws.idle = 0;
      ev |= WEV.FIRE;
    } else if (!ws.held) { ev |= WEV.EMPTY; if (ws.reserve > 0) { ws.reload = w.reload; ev |= WEV.RELOAD; } }
  }
  ws.held = trigger ? 1 : 0;
  return ev;
}

// The kick of the shot that was just fired. Call after shotDir(), so a bullet goes where the crosshair was when it left.
export function kick(ws) {
  const w = WEAPONS[ws.id], k = w.kick[Math.min(w.kick.length - 1, Math.floor(ws.shots))];
  ws.tu += k[0]; ws.tr += k[1]; ws.shots++;
}

// ---- where the bullet goes. The random part only depends on the shot number and the match's seed, so the server gets the
// same bullet as the browser.
function random(a) {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// yaw, pitch: where the player looks, without recoil (radians). Returns a direction of length 1.
export function shotDir(ws, yaw, pitch, seed = 0) {
  const w = WEAPONS[ws.id];
  const s = Math.imul(seed + 1, 7919) + Math.imul(ws.n, 104729);
  const a = random(s) * Math.PI * 2, q = Math.sqrt(random(s + 1)) * w.spread * DEG;
  return direction(yaw - ws.right * DEG, pitch + ws.up * DEG, Math.cos(a) * q, Math.sin(a) * q);
}

// straight ahead, then a small step right and up of the line of sight
export function direction(yaw, pitch, right = 0, up = 0) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const x = -sy * cp + cy * right + sy * sp * up, y = sp + cp * up, z = -cy * cp - sy * right + cy * sp * up;
  const l = Math.sqrt(x * x + y * y + z * z);
  return [x / l, y / l, z / l];
}

export function damageFor(id, part, dist) {
  const w = WEAPONS[id], [a, b, m] = w.range;
  const far = dist <= a ? 1 : dist >= b ? m : 1 - (1 - m) * (dist - a) / (b - a);
  return Math.max(1, Math.round(w.damage * far * (part === 'head' ? w.head : part === 'legs' ? w.legs : 1)));
}

// kind: 'slash' or 'stab'. A knife does the same damage wherever it lands; only the back counts extra.
export function knifeDamage(kind, back) { const k = WEAPONS.knife[kind]; return back ? k.back : k.damage; }
