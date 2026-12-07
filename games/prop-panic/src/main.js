// PROP PANIC - start here: loads the school, connects, and passes keys and messages to the right place.
import map from '../shared/maps/school.js';
import { Net, params, local, store } from './net.js';
import { View } from './view.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { Sfx } from './sfx.js';

const $ = (s) => document.querySelector(s);
const set = { sens: 1, vol: 0.7, fov: 72, quality: 'auto', invert: false, tips: true };
try { Object.assign(set, JSON.parse(store.get('proppanic.settings') || '{}')); } catch { /* start again with the usual settings */ }

const sfx = new Sfx(params.has('mute'));
const net = new Net();
let view, game, ui;

// ---- picture quality: "auto" lowers the resolution when the computer can not keep up
const RATIO = { low: 0.62, mid: 0.85, high: 1 };
let auto = 1, slow = 0, fast = 0;
function applyQuality() { const r = set.quality === 'auto' ? auto : RATIO[set.quality] || 1; if (view.ratio !== r) view.setRatio(r); view.fx.max = r < 0.7 ? 110 : 250; }
function saveSet() { store.set('proppanic.settings', JSON.stringify(set)); sfx.setVolume(set.vol); applyQuality(); }

async function boot() {
  if (!window.DecompressionStream) throw new Error('This browser is too old for Prop Panic. Please update it.');
  view = new View($('#stage'));
  const fonts = document.fonts ? Promise.race([Promise.all([document.fonts.load('40px Bungee'), document.fonts.load('800 20px Nunito')]), new Promise((r) => setTimeout(r, 3000))]).catch(() => {}) : null;
  await view.load('assets/packed/', map, (p) => { $('#loadbar').style.width = Math.round(p * 100) + '%'; });
  await fonts;
  ui = new UI({ net, set, saveSet, sfx, canvas: view.canvas });
  game = new Game({ net, view, ui, sfx, set, map });
  ui.game = game;
  ui.free = local && params.has('free');            // tests without a captured mouse
  saveSet();
  controls();
  net.on = message;
  ui.menu();
  net.connect();
  if (local) Object.assign(window, { game, view, ui, net, sfx, set });
  requestAnimationFrame(loop);
  $('#loading').classList.add('done');
  setTimeout(() => $('#loading').remove(), 500);
}

let wantBack = null;
function message(m) {
  if (m.t === 'net') {
    if (m.status === 'off' && game.in) { wantBack = { code: game.code }; ui.say('Connection lost. Trying to get back in.', 20000); }
    if (m.code === 4002) { net.full = true; game.leave(); ui.menu(); ui.say('Prop Panic was opened somewhere else with this account.', 60000); }
    if (m.status === 'on' && wantBack) { net.send({ t: 'back' }); wantBack = null; }
    ui.who(); ui.netState();
    return;
  }
  if (m.t === 'online') { net.online = m.n; ui.netState(); return; }
  if (m.t === 'error' || m.t === 'note') { ui.say(m.msg); return; }
  const was = game.in;
  game.message(m);
  if (m.t === 'match') { ui.h.note.hidden = true; if (!m.code && !was) ui.grab(); }
  if (m.t === 'left') { ui.menu(); if (m.why) ui.say(m.why, 6000); }
}

function controls() {
  const c = view.canvas;
  addEventListener('pointerdown', () => sfx.wake(), true);
  addEventListener('keydown', () => sfx.wake(), true);
  c.addEventListener('mousedown', (e) => {
    if (!game.in || ui.panel) return;
    if (!ui.playing()) { ui.grab(); return; }
    if (e.button === 0) { if (game.seeker) game.fire = true; else game.copy(); } else if (e.button === 2) game.stay();
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) game.fire = false; });
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  let wheel = 0;
  c.addEventListener('wheel', (e) => { if (!ui.playing()) return; e.preventDefault(); wheel += e.deltaY; if (Math.abs(wheel) >= 40) { game.turn(Math.sign(wheel) * Math.PI / 12); wheel = 0; } }, { passive: false });
  let jumpGuard = 0;
  document.addEventListener('mousemove', (e) => { if (!ui.locked) return; if (performance.now() < jumpGuard) return; const x = e.movementX, y = e.movementY; if (Math.abs(x) > 500 || Math.abs(y) > 500) return; game.look(x, y); });
  document.addEventListener('pointerlockchange', () => {
    ui.locked = document.pointerLockElement === c; jumpGuard = performance.now() + 60; game.fire = false;
    if (!ui.locked) { game.keys.clear(); if (game.in && !ui.panel && !ui.roomEl && !ui.noPause) ui.pause(); }
  });
  addEventListener('keydown', (e) => {
    if (e.target.matches && e.target.matches('input')) return;
    if (e.code === 'Tab' && game.in) { e.preventDefault(); ui.scores(game, true); return; }
    if (e.code === 'Escape') { if (ui.panel) { ui.closePanel(); if (game.in) ui.grab(); } else if (ui.free) ui.pause(); return; }
    if (!ui.playing()) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) { if (e.code === 'KeyQ') game.turn(Math.PI / 24); if (e.code === 'KeyE') game.turn(-Math.PI / 24); return; }
    game.keys.add(e.code);
    if (e.code === 'KeyF') game.stay(); else if (e.code === 'KeyQ') game.turn(Math.PI / 12); else if (e.code === 'KeyE') game.turn(-Math.PI / 12); else if (e.code === 'KeyR') game.square(); else if (e.code === 'KeyV') game.whistle(); else if (e.code === 'KeyX') game.drop();
  });
  addEventListener('keyup', (e) => { game.keys.delete(e.code); if (e.code === 'Tab') ui.scores(game, false); });
  addEventListener('blur', () => { game.keys.clear(); game.fire = false; ui.scores(game, false); });
}

let last = performance.now(), fpsT = 0, fpsN = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.max(0, (t - last) / 1000); last = t;
  game.frame(Math.min(dt, 0.25));
  fpsT += dt; fpsN++;
  if (fpsT >= 1) {
    const fps = fpsN / fpsT; fpsT = 0; fpsN = 0; window.fps = fps;
    if (set.quality === 'auto' && !document.hidden) {
      if (fps < 43) { slow++; fast = 0; } else if (fps > 57) { fast++; slow = 0; } else { slow = 0; fast = 0; }
      if (slow >= 3 && auto > 0.5) { auto = Math.max(0.5, auto - 0.15); slow = 0; applyQuality(); }
      if (fast >= 25 && auto < 1) { auto = Math.min(1, auto + 0.1); fast = 0; applyQuality(); }
    }
  }
}

boot().catch((e) => { console.error(e); $('#loadtext').textContent = e.message || 'Something went wrong. Reload the page to try again.'; });
