// SKIDFIRE - the player's own settings, kept in this browser only.
import { MAIN, PISTOLS } from '../shared/weapons.js';
const KEY = 'skidfire.settings';
export const DEFAULTS = {
  sens: 1.5,            // 0.022 degrees for every mouse count, times this
  volume: 60, quality: 'auto', fov: 104,
  tips: true, fps: false, numbers: true,
  chat: true,           // show the chat (online)
  level: 'normal',      // how good the bots are: easy, normal or hard
  main: 'rifle', pistol: 'pip',     // the weapons picked with B
  name: '',             // the name other people see online (until a SahurHub account is used)
  cross: { colour: '#7dffb0', size: 6, gap: 4, thick: 2, dot: false, outline: true },
};
const LIMIT = { sens: [0.05, 12], volume: [0, 100], fov: [80, 115] }, CL = { size: [1, 16], gap: [0, 14], thick: [1, 5] };
const num = (v, [a, b], d) => (Number.isFinite(+v) && v !== '' && v !== null ? Math.min(b, Math.max(a, +v)) : d);

export function load() {
  const s = { ...DEFAULTS, cross: { ...DEFAULTS.cross } };
  let j = {}; try { j = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nothing saved */ }
  for (const k in LIMIT) s[k] = num(j[k], LIMIT[k], s[k]);
  for (const k of ['tips', 'fps', 'numbers', 'chat']) if (typeof j[k] === 'boolean') s[k] = j[k];
  if (['auto', 'low', 'medium', 'high'].includes(j.quality)) s.quality = j.quality;
  if (['easy', 'normal', 'hard'].includes(j.level)) s.level = j.level;
  if (MAIN.includes(j.main)) s.main = j.main;
  if (PISTOLS.includes(j.pistol)) s.pistol = j.pistol;
  if (typeof j.name === 'string') s.name = j.name.slice(0, 16);
  const c = j.cross || {};
  for (const k in CL) s.cross[k] = num(c[k], CL[k], s.cross[k]);
  for (const k of ['dot', 'outline']) if (typeof c[k] === 'boolean') s.cross[k] = c[k];
  if (/^#[0-9a-f]{6}$/i.test(c.colour)) s.cross.colour = c.colour;
  return s;
}
export function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is off: they last until you leave */ } }

// The crosshair as a small drawing. It has one fixed size: it never opens up, because moving never makes aim worse.
export function crosshair(c) {
  const o = c.outline ? 1 : 0, r = c.gap + c.size + 2, t = c.thick, h = t / 2, n = Math.ceil(r + h) + 1, odd = t % 2 ? 0.5 : 0;
  const bars = [[-h, -c.gap - c.size, t, c.size], [-h, c.gap, t, c.size], [-c.gap - c.size, -h, c.size, t], [c.gap, -h, c.size, t]];
  if (c.dot) bars.push([-h, -h, t, t]);
  const draw = (g, f) => bars.map(([x, y, w, hh]) => `<rect x="${x - g + odd}" y="${y - g + odd}" width="${w + g * 2}" height="${hh + g * 2}" fill="${f}"/>`).join('');
  return `<svg viewBox="${-n} ${-n} ${2 * n} ${2 * n}" width="${2 * n}" height="${2 * n}" shape-rendering="crispEdges">${o ? draw(1, 'rgba(0,0,0,.75)') : ''}${draw(0, c.colour)}</svg>`;
}
