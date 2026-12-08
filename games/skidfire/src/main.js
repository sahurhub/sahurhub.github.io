// SKIDFIRE - puts the pieces together: loading, menus, the mouse, graphics quality and the loop.
import { View } from './view.js';
import { Sfx } from './sfx.js';
import { Hud } from './hud.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { Practice } from './practice.js';
import { load, save } from './settings.js';
import spillway from '../shared/maps/spillway.js';

const $ = (id) => document.getElementById(id);
const local = ['localhost', '127.0.0.1'].includes(location.hostname), q = new URLSearchParams(location.search);
const flag = (n) => q.has(n) && (n === 'mute' || local);                     // ?mute works everywhere, the rest only on this computer

const set = load();
let auto = 1; try { auto = Math.min(1, Math.max(0.5, +localStorage.getItem('skidfire.auto') || 1)); } catch { /* no storage */ }
const low = set.quality === 'low' || (set.quality === 'auto' && auto < 0.75); // smooth edges can only be chosen when the page starts

let view;
try { view = new View($('stage'), low); } catch (e) {
  $('loadtext').textContent = 'Skidfire needs WebGL, and this browser has it switched off or does not have it.'; throw e;
}
const sfx = new Sfx(flag('mute')), hud = new Hud($('hud')), input = new Input(view.canvas, flag('free')), map = spillway;
const game = new Game(view, sfx, hud, input, map, set);
let state = 'loading', mode = null;                                          // loading, menu, wait (for the mouse), play, pause

// ---------------------------------------------------------------- graphics quality
const dpr = () => devicePixelRatio || 1;
function applyQuality() {
  const r = { low: 0.66, medium: Math.min(1, dpr()), high: Math.min(2, dpr()) }[set.quality] ?? Math.min(1.25, dpr()) * auto;
  if (Math.abs(view.ratio - r) > 0.001) view.setRatio(r);
}
let slow = 0, fast = 0, ceiling = 1;
function watchSpeed(fps) {                                                    // once a second while playing
  if (set.quality !== 'auto') return;
  if (fps < 50) { slow++; fast = 0; } else if (fps > 57) { fast++; slow = 0; } else slow = fast = 0;
  if (slow >= 2 && auto > 0.5) { ceiling = auto - 0.05; auto = Math.max(0.5, auto - 0.12); slow = 0; } else if (fast >= 12 && auto < Math.min(1, ceiling)) { auto = Math.min(1, ceiling, auto + 0.08); fast = 0; } else return;
  applyQuality(); try { localStorage.setItem('skidfire.auto', auto.toFixed(2)); } catch { /* no storage */ }
}

// ---------------------------------------------------------------- menus
function changed() { input.sens = set.sens; sfx.setVolume(set.volume / 100); hud.apply(set); applyQuality(); save(set); }
function go(s) {
  state = s; input.on = s === 'play'; if (s !== 'play') input.clear();
  $('hud').hidden = !(s === 'play' || s === 'wait'); document.body.classList.toggle('playing', s === 'play');
  ui.show({ menu: 'menu', pause: 'pause', wait: 'again' }[s] || null);
}
const act = {
  play() { if (!mode) { mode = new Practice(map); game.start(mode); } document.activeElement?.blur(); go('wait'); input.catch(); },
  restart() { mode.reset(); game.start(mode); act.play(); },
  leave() { mode = null; go('menu'); },
  changed, qualityauto: () => ui.quality('auto'), qualitylow: () => ui.quality('low'), qualitymedium: () => ui.quality('medium'), qualityhigh: () => ui.quality('high'),
  colour() { /* handled below */ },
};
const ui = new UI($('ui'), set, act, sfx);
$('ui').addEventListener('click', (e) => { const b = e.target.closest('[data-do="colour"]'); if (!b) return; set.cross.colour = b.dataset.v; for (const x of b.parentNode.children) x.classList.toggle('on', x === b); changed(); ui.preview(); });

input.onLock = (on) => { if (on) { if (state === 'wait') { last = performance.now(); go('play'); } else if (state !== 'play') input.release(); } else if (state === 'play') go('pause'); };
input.onFail = () => { if (state === 'play') go('pause'); };                 // the browser says no for a second after Esc: "Click to play" stays up
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  if (state === 'play' && input.free) go('pause'); else if (ui.panel) ui.open(null); else if (state === 'wait') go('pause');
});
addEventListener('blur', () => { if (state === 'play' && !input.free) go('pause'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') go('pause'); });
view.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => location.reload(), 800); });

// ---------------------------------------------------------------- the loop
let last = performance.now(), ft = 0, fn = 0, worst = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); last = now;
  if (state === 'loading') return;
  if (state === 'menu') game.menu(dt, now); else game.frame(dt, now, state === 'play');
  ft += dt; fn++; worst = Math.max(worst, dt);
  if (ft >= 1) { const fps = fn / ft; window.fps = fps; if (state === 'play') { watchSpeed(fps); hud.$.fps.textContent = `${Math.round(fps)} fps, slowest ${Math.round(worst * 1000)} ms, sharpness ${Math.round(view.ratio * 100)}%`; } ft = fn = worst = 0; }
}

// ---------------------------------------------------------------- start
changed();
(async () => {
  try {
    await document.fonts.load('italic 900 100px "Barlow Condensed"').catch(() => {});
    await view.load('assets/', map, (k) => { $('loadbar').style.transform = `scaleX(${k})`; });
  } catch (e) { console.error(e); window.loadFailed(); return; }
  if (matchMedia('(any-pointer: fine)').matches === false) ui.note('You need a keyboard and a mouse for this one.');
  game.mode = new Practice(map);
  for (const t of game.mode.list) t.light = game.sunny(t.x, t.y + 1.2, t.z);
  go('menu'); last = performance.now(); requestAnimationFrame(frame);
  $('loading').classList.add('gone'); setTimeout(() => $('loading').remove(), 600);
  if (local) Object.assign(window, { game, view, input, ui, hud, sfx, act, settings: set, getState: () => state });
})();
