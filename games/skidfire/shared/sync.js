// SKIDFIRE - what the server sends about a match, packed small, and unpacked again in the browser. No browser code:
// the server and the in-page test hub use it too.
//   body:  one person as everybody else sees them (sent 32 times a second)
//   info:  the slower things about a person: name, team, scores, money (sent when they change)
//   mode:  the mode's own state (round, bomb, team scores), whatever the mode keeps
import { WEAPONS } from './weapons.js';
import { inHand, newLoadout } from './loadout.js';
import { newPlayer } from './move.js';

export const IDS = Object.keys(WEAPONS);
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

// [id, x, y, z, vx, vy, vz, h, yaw, pitch, flags, weapon, reload, scope, swing, idle, hit, pev, wev]
export function packBody(q) {
  const p = q.p, w = inHand(q.load);
  const f = (q.alive ? 1 : 0) | (p.g ? 2 : 0) | (p.slide > 0 ? 4 : 0) | (p.was & 64 ? 8 : 0);
  return [q.id, r2(p.x), r2(p.y), r2(p.z), r1(p.vx), r1(p.vy), r1(p.vz), r2(p.h), r3(q.yaw), r3(q.pitch), f, IDS.indexOf(q.load.now),
    r2(w.reload || 0), r2(w.scope || 0), w.swing || 0, r2(Math.min(w.idle ?? 9, 9)), r1(p.hit || 0), q.npev || 0, q.nwev || 0];
}
// put a packed body (or the mix of two, k from 0 to 1) on a person in the browser
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
export function placeBody(q, a, b = null, k = 0) {
  const p = q.p, m = (i) => (b ? a[i] + (b[i] - a[i]) * k : a[i]);
  p.x = m(1); p.y = m(2); p.z = m(3); p.vx = m(4); p.vy = m(5); p.vz = m(6); p.h = m(7);
  q.yaw = b ? wrap(a[8] + wrap(b[8] - a[8]) * k) : a[8]; q.pitch = m(9);
  const f = a[10]; p.g = f & 2 ? 1 : 0; p.slide = f & 4 ? 0.5 : 0; p.was = f & 8 ? 64 : 0; p.hit = a[16];
  const id = IDS[a[11]] || 'knife';
  if (!q.load || !q.load.list[id]) q.load = newLoadout([id]);
  q.load.now = id;
  const w = q.load.list[id]; w.reload = a[12]; w.scope = a[13]; w.swing = a[14]; w.idle = a[15];
}

// your own movement state, exactly (the browser runs your keys again from it, so it must not be rounded)
const PKEYS = Object.keys(newPlayer());
export const packMe = (p) => PKEYS.map((k) => p[k]);
export function placeMe(p, a) { for (let i = 0; i < PKEYS.length; i++) p[PKEYS[i]] = a[i]; }

// the slower facts about a person
const INFO = ['name', 'colour', 'team', 'bot', 'key', 'party', 'seed', 'kills', 'deaths', 'score', 'lives', 'money', 'kit', 'act', 'wait', 'guard', 'alive', 'hp', 'died', 'by', 'owned', 'ping'];
export function packInfo(q) { const o = {}; for (const k of INFO) if (q[k] !== undefined) o[k] = q[k] && typeof q[k] === 'number' ? r3(q[k]) : q[k]; return o; }
export function placeInfo(q, o) { for (const k of INFO) if (k in o) q[k] = o[k]; }

// a mode's state: everything it keeps that is plain data, with people sent as their id. The rules, the map and the match stay out.
const SKIP = new Set(['match', 'rules', 'teams', 'sites', 'ladder', 'list', 'sides', 'done', 'stats', 'now', 'hop']);
export function packMode(mode) {
  const o = {};
  for (const k of Object.keys(mode)) {
    const v = mode[k];
    if (SKIP.has(k) || typeof v === 'function') continue;
    o[k] = v && typeof v === 'object' && v.p && v.load ? { $p: v.id } : v;
  }
  return JSON.parse(JSON.stringify(o));
}
export function placeMode(mode, o, players) {
  for (const k of Object.keys(o)) { const v = o[k]; mode[k] = v && typeof v === 'object' && '$p' in v ? players[v.$p] || null : v; }
}
