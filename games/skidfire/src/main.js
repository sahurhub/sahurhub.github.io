// SKIDFIRE - puts the pieces together: loading, menus, the mouse, graphics quality, the server and the loop.
import { View } from './view.js';
import { Sfx } from './sfx.js';
import { Hud } from './hud.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { Arms } from './arms.js';
import { load, save } from './settings.js';
import spillway from '../shared/maps/spillway.js';
import drydock from '../shared/maps/drydock.js';
import { modeInfo } from '../shared/modes/list.js';
import { Net } from './net.js';
import { Chat } from './chat.js';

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
const MAPS = { spillway, drydock };
const sfx = new Sfx(flag('mute')), hud = new Hud($('hud')), input = new Input(view.canvas, flag('free')), map = spillway;
const game = new Game(view, sfx, hud, input, map, set);
let state = 'loading', kind = null;                                          // loading, menu, wait (for the mouse), play, pause, end. kind: a mode id, or 'online'

// ---------------------------------------------------------------- the server
const net = new Net(), netState = { status: 'off', name: '', guest: true, admin: false, n: 0, modes: {}, party: null, tries: 0, unread: 0 };
let room = null, waiting = null;                                                // the online room we are in; a match waiting for its map to load
const chat = new Chat(set, (to, text) => net.send({ t: 'chat', to, text }), (on) => { input.typing = on; input.clear(); },
  { report: (key, why) => act.report(key, why), me: () => netState.key });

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
  $('hud').hidden = !(s === 'play' || s === 'wait' || s === 'end' || s === 'arms'); document.body.classList.toggle('playing', s === 'play');
  if (s !== 'arms') arms.hide();
  ui.show({ menu: 'menu', pause: 'pause', wait: 'again', end: 'end' }[s] || null);
  chatPlace();
}
// where the chat goes: over the game in an online match, on the right of the main menu (everybody in the menu), inside the
// Party panel (only the party; act.panel puts it there), or nowhere
function chatPlace() {
  if (kind === 'online' && state !== 'menu' && state !== 'pause') { if (chat.place !== 'match') chat.where('match'); return; }
  if (state === 'menu' && ui.panel === 'party' && chat.place === 'menu') return;
  const lobby = state === 'menu' && !ui.panel && netState.status === 'on' && set.chat;
  if (lobby || chat.place !== 'off') chat.where(lobby ? 'lobby' : 'off');
}
// the weapon menu: lets go of the mouse while it is open; the match carries on
const arms = new Arms(set, (main, pistol) => {
  save(set); net.extra.pick = { main, pistol };
  const m = game.match; if (!m || !m.mode.pick) return false;
  if (m.online) { net.send({ t: 'pick', main, pistol }); return game.me.alive && (game.me.guard > 0 || !!m.mode.anytime); }        // the server decides; this is the same test
  return m.choose(game.me, main, pistol);
});
function openArms() {
  const m = game.match, B = m && m.mode;
  if (state !== 'play' || !m || !(B.pick || B.shop)) return;
  go('arms'); input.release();
  const buy = m.online ? (id) => { const o = B.offer(m, game.me, id); if (!o.can) return o.why || 'Not now'; net.send({ t: 'buy', id }); return true; } : (id) => B.buy(m, game.me, id);
  arms.show(B.shop ? { money: () => game.me.money || 0, time: () => B.buyTime(), offer: (id) => B.offer(m, game.me, id), buy } : null);
}
// another map: a short wait while it loads (only the first time it is needed)
const mapWait = document.createElement('div'); mapWait.className = 'maploading'; mapWait.hidden = true; document.body.appendChild(mapWait);
let mapJob = Promise.resolve();
function useMap(want) { const job = mapJob.then(() => loadMap(want)); mapJob = job.catch(() => {}); return job; }       // one at a time
async function loadMap(want) {
  if (game.map === want) return true;
  mapWait.innerHTML = `Loading ${want.name}<span>One moment</span>`; mapWait.hidden = false;
  try { await view.loadMap(want); game.setMap(want); return true; } catch (e) { console.error(e); ui.note('That map did not load. Check the connection and try again.'); return false; } finally { mapWait.hidden = true; }
}
function closeArms(catchAgain) { if (state !== 'arms') return; arms.hide(); if (catchAgain) { go('wait'); input.catch(); } else go('wait'); }
arms.onDone = () => closeArms(true);
input.onKey = (code) => {
  if (code === 'KeyB') { openArms(); return true; }
  if (kind === 'online' && (code === 'Enter' || code === 'NumpadEnter' || code === 'KeyY')) { chat.open(code === 'KeyY' ? 'party' : 'all'); return true; }
  return false;
};
addEventListener('keydown', (e) => {
  if (state !== 'arms' || e.repeat) return;
  if (e.code === 'KeyB') { e.preventDefault(); closeArms(true); } else if (arms.key(e.code)) e.preventDefault();
});
const act = {
  async start(id) { if (!(await useMap(MAPS[modeInfo(id).map || 'spillway'] || spillway))) return; kind = id; game.start(id, set.level); act.play(); },
  play() { if (!kind) return act.start('practice'); document.activeElement?.blur(); go('wait'); input.catch(); },
  restart() { if (kind === 'online') return; game.start(kind, set.level); act.play(); },
  async leave() { if (kind === 'online') { net.send({ t: 'leave' }); room = null; } kind = null; input.release(); go('menu'); },
  // online
  quick(id) { if (net.send({ t: 'play', mode: id })) ui.note('Finding a match'); else ui.note('Not connected to the Skidfire server yet.'); },
  room(id) { if (net.send({ t: 'create', mode: id })) ui.note('Making a room'); },
  code(c) { c = String(c || '').toUpperCase().trim(); if (!/^[A-Z]{5}$/.test(c)) { ui.note('A room code is 5 letters.'); return; } if (net.send({ t: 'code', code: c })) ui.note('Joining room ' + c); },
  party(what, code, key) { net.send({ t: 'party', do: what, code: String(code || '').toUpperCase().trim(), key }); },
  mute(key, name, on) { if (on) chat.mute(key, name); else chat.unmute(key); },
  muted: (key) => chat.muted.has(key),
  report(key, why) { if (key) net.send({ t: 'report', key, why }); },
  online: () => kind === 'online',
  match: () => game.match,
  roomInfo: () => (room ? (room.code ? `Room ${room.code}: send this code to friends so they can join.` : 'Quick play') : ''),
  panel(p, holder) { if (p === 'party' && holder) { chat.where('menu', holder); netState.unread = 0; } else chatPlace(); },
  mutedList: () => [...chat.muted],
  changed, qualityauto: () => ui.quality('auto'), qualitylow: () => ui.quality('low'), qualitymedium: () => ui.quality('medium'), qualityhigh: () => ui.quality('high'),
  colour() { /* handled below */ },
};
const ui = new UI($('ui'), set, act, sfx, netState);
$('ui').addEventListener('click', (e) => { const b = e.target.closest('[data-do="colour"]'); if (!b) return; set.cross.colour = b.dataset.v; for (const x of b.parentNode.children) x.classList.toggle('on', x === b); changed(); ui.preview(); });

// the match is over: show the results and let go of the mouse
game.onEnd = () => { ui.results(game.match, game.me, game.map.name); go('end'); input.release(); };

// ---------------------------------------------------------------- what the server says
const NOTES = { 4002: 'Skidfire was opened in another tab, so this one stopped.', 4003: '' };
net.on = (m) => {
  switch (m.t) {
    case 'net':
      netState.status = m.status; netState.tries = net.tries;
      if (m.status !== 'on') {
        netState.party = null; chat.party(false);
        const say = m.code === 4003 ? null : NOTES[m.code] ?? 'Lost the connection to the Skidfire server. Trying again.';     // (banned: that message stays)
        if (kind === 'online') { kind = null; room = null; waiting = null; input.release(); go('menu'); }
        if (say && (m.was === 'on' || NOTES[m.code])) ui.note(say);
      }
      ui.refresh(); chatPlace(); break;
    case 'welcome': Object.assign(netState, { name: m.name, guest: m.guest, admin: m.admin, key: m.key }); ui.refresh(); chatPlace(); break;
    case 'online': netState.n = m.n; netState.modes = m.modes || {}; chat.count(m.menu || 1); if (state === 'menu' && ui.pageNow === 'modes') ui.page('modes'); break;      // (only the Play page shows the numbers)
    case 'chatlog': if (Array.isArray(m.lines)) chat.history(m.lines); break;
    case 'unsay': chat.unsay(m.key); break;
    case 'match': joinMatch(m); break;
    case 's': if (waiting) waiting.after.push(m); else if (kind === 'online' && game.match && game.match.online) game.match.receive(m); break;
    case 'left': if (kind === 'online') { kind = null; room = null; input.release(); go('menu'); } break;
    case 'party':
      netState.party = m.code ? m : null; chat.party(!!m.code);
      if (!m.code && ui.panel === 'party') chat.where('off');
      ui.refresh(); break;
    case 'chat': {
      const T = game.match && game.match.mode.teams, colour = m.team >= 0 && T ? T[m.team].colour : null;
      chat.add({ to: m.to, id: m.id, name: m.name, key: m.key, text: m.text, admin: m.admin, colour });
      if (m.to === 'party' && state === 'menu' && ui.panel !== 'party') { netState.unread = chat.unread; ui.nav(); }
      break;
    }
    case 'note': case 'error': chat.add({ to: 'note', text: m.msg }); if (state === 'menu' || state === 'pause') ui.note(m.msg); break;
    case 'banned': {
      const until = m.until ? ` until ${new Date(m.until).toLocaleString()}` : '';
      ui.note(`You are banned from playing Skidfire online${until}.${m.why ? ' Reason: ' + m.why : ''} You can still play on this computer.`); break;
    }
    default: break;
  }
};
// a match from the server (the first one, or the next one in the same room): load its map, then start it
async function joinMatch(m) {
  const w = waiting = { m, after: [] }, first = kind !== 'online';
  if (!(await useMap(MAPS[m.room.map] || spillway))) { if (waiting === w) waiting = null; net.send({ t: 'leave' }); return; }
  if (waiting !== w) return;                                                     // a newer one came while the map was loading
  waiting = null; room = m.room; kind = 'online'; ui.note('');
  game.startOnline(m, (x) => net.send(x));
  for (const s of w.after) game.match.receive(s);
  if (first || state === 'end' || state === 'menu' || state === 'arms') act.play(); else chat.where('match');
}
// (Esc while chatting also lets go of the mouse: then it is only 'click to play', not the pause menu)
input.onLock = (on) => { if (on) { if (state === 'wait') { last = performance.now(); go('play'); } else if (state !== 'play') input.release(); } else if (state === 'play') go(chat.typing || performance.now() - chat.closedAt < 600 ? 'wait' : 'pause'); };
// (losing the mouse while the weapon menu is open is expected, so nothing happens then)
input.onFail = () => { if (state === 'play') go('pause'); };                 // the browser says no for a second after Esc: "Click to play" stays up
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  if (state === 'arms') closeArms(false); else if (state === 'play' && input.free) go('pause'); else if (ui.panel) ui.open(null); else if (state === 'wait') go('pause'); else if (state === 'menu') ui.page('main');
});
// Enter on the main menu: write in the menu chat (unless a box or button has the keyboard)
addEventListener('keydown', (e) => {
  if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || state !== 'menu' || chat.place !== 'lobby') return;
  const a = document.activeElement; if (a && /^(INPUT|BUTTON|TEXTAREA|SELECT|A)$/.test(a.tagName)) return;
  e.preventDefault(); chat.focus();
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
  if (state === 'menu') game.menu(dt, now); else game.frame(dt, now, kind === 'online' || state === 'play' || state === 'end' || state === 'arms');      // online, the match never waits
  if (state === 'end' && kind === 'online' && game.match.online) ui.nextIn(game.match.next);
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
  go('menu'); last = performance.now(); requestAnimationFrame(frame);
  $('loading').classList.add('gone'); setTimeout(() => $('loading').remove(), 600);
  net.extra = { pick: { main: set.main, pistol: set.pistol } }; net.connect();
  if (local) Object.assign(window, { game, view, input, ui, hud, sfx, act, arms, openArms, settings: set, getState: () => state, net, chat, netState });
})();
