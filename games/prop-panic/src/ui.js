// PROP PANIC - menus and everything written on the screen during a round.
import { RULES, PLAYER_COLOURS, seekerCount } from '../shared/rules.js';
import { PROPS } from '../shared/props.js';
import { account, signOut, signedIn } from './net.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

const HIDER_KEYS = [['WASD', 'Move'], ['Space', 'Jump'], ['Click', 'Turn into what you look at'], ['F', 'Stay still'], ['Q E', 'Turn round (or scroll)'], ['R', 'Stand straight'], ['V', 'Whistle'], ['X', 'Be yourself again']];
const SEEKER_KEYS = [['WASD', 'Move'], ['Space', 'Jump'], ['Click', 'Fire the Wobblaster'], ['Tab', 'Scores']];
const keyRows = (a) => a.map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('');

export class UI {
  constructor({ net, set, saveSet, sfx, canvas }) {
    Object.assign(this, { net, set, saveSet, sfx, canvas });
    this.ui = $('#ui'); this.hudEl = $('#hud');
    this.screen = ''; this.panel = null; this.locked = false; this.t = {};
    this.hudEl.innerHTML = `
      <div class="nerves"></div><div class="goo" hidden></div>
      <div class="cross"></div><div class="ears"></div><div class="hint" hidden></div>
      <div class="role card"></div>
      <div class="top"><div class="clock card"><span></span><b></b></div><div class="left"></div></div>
      <div class="feed"></div><div class="tips"></div>
      <div class="low card"><div class="line"><span class="lab"></span><span class="val"></span></div><div class="meter"><i></i></div></div>
      <div class="blind" hidden><h1>No peeking!</h1><div class="n"></div><p>The hiders are finding their spots. You get your Wobblaster when the time is up.</p></div>
      <div class="note" hidden></div><div class="board card" hidden></div><div class="ends card" hidden></div>
      <div class="click card" hidden>Click to play</div>`;
    const h = this.hudEl;
    this.h = { nerves: $('.nerves', h), goo: $('.goo', h), cross: $('.cross', h), ears: $('.ears', h), hint: $('.hint', h), role: $('.role', h), clock: $('.clock', h), clockL: $('.clock span', h), clockN: $('.clock b', h), left: $('.left', h), feed: $('.feed', h), tips: $('.tips', h), low: $('.low', h), lab: $('.low .lab', h), val: $('.low .val', h), meter: $('.low .meter', h), fill: $('.low .meter i', h), blind: $('.blind', h), blindN: $('.blind .n', h), note: $('.note', h), board: $('.board', h), ends: $('.ends', h), click: $('.click', h) };
    this.last = {};
  }

  // only touch the page when something changed
  put(k, node, prop, v) { if (this.last[k] === v) return; this.last[k] = v; node[prop] = v; }

  playing() { return this.game && this.game.in && !this.panel && (this.locked || this.free); }

  // ------------------------------------------------------------------ menu

  menu() {
    this.screen = 'menu'; this.closePanel(); this.hudEl.hidden = true;
    this.ui.innerHTML = '';
    const m = el(`<div class="menu">
      <div class="logo"><span>Prop</span><span>Panic</span></div>
      <button class="btn pink huge" data-a="play">Play</button>
      <div class="pair"><button class="btn yellow" data-a="room">Private room</button><button class="btn" data-a="how">How to play</button></div>
      <button class="btn" data-a="settings">Settings</button>
    </div>`);
    m.onclick = (e) => { const a = e.target.closest('[data-a]'); if (!a) return; this.sfx.play('click'); this['go_' + a.dataset.a](); };
    this.ui.append(m, el('<div class="who card"></div>'), el('<div class="state card"><i></i><span></span></div>'));
    this.who(); this.netState();
  }

  go_play() { this.ask({ t: 'play' }); }
  go_room() { this.open(this.roomPanel()); }
  go_how() { this.open(this.howPanel()); }
  go_settings() { this.open(this.settingsPanel()); }

  ask(m) { if (!this.net.send(m)) this.say('Still connecting to the server. Try again in a moment.'); }

  who() {
    const w = $('.who', this.ui); if (!w) return;
    const me = this.net.me, name = me ? me.name : signedIn() ? 'Signing in' : 'Guest';
    w.innerHTML = `<span>${esc(name)}</span>`;
    const b = el(`<button class="btn small ${signedIn() ? '' : 'green'}">${signedIn() ? 'Sign out' : 'Sign in'}</button>`);
    b.onclick = () => { if (signedIn()) { this.confirmOut(); } else this.open(this.signPanel()); };
    w.append(b);
  }

  netState() {
    const s = $('.state', this.ui); if (!s) return;
    const on = this.net.status === 'on', n = this.net.online || 0;
    s.className = 'state card ' + (on ? 'on' : this.net.status === 'off' ? 'off' : '');
    $('span', s).textContent = on ? (n > 1 ? n + ' players online' : 'Online') : this.net.tries > 1 ? 'Can not reach the server, trying again' : 'Connecting';
    if (this.net.full) $('span', s).textContent = 'Open in another tab';
  }

  // ------------------------------------------------------------------ panels

  open(node) { this.closePanel(); this.panel = node; this.ui.append(node); node.addEventListener('mousedown', (e) => { if (e.target === node && node.dataset.easy) this.closePanel(); }); const f = $('input[type=text]', node); if (f) f.focus(); if (document.pointerLockElement) document.exitPointerLock(); }
  closePanel() { if (this.panel) { this.panel.remove(); this.panel = null; if (this.onPanelClose) this.onPanelClose(); } }
  sheet(title, body, easy = true) { const v = el(`<div class="veil" ${easy ? 'data-easy="1"' : ''}><div class="card" role="dialog" aria-label="${title}"><div class="head"><h2>${title}</h2><button class="btn small" data-x>Close</button></div>${body}</div></div>`); $('[data-x]', v).onclick = () => { this.sfx.play('click'); this.closePanel(); }; return v; }

  roomPanel() {
    const v = this.sheet('Private room', `<p>Make a room and share its code, or type a code a friend gave you.</p>
      <div class="row"><button class="btn green" data-make>Make a room</button></div>
      <form class="row"><input class="codein" maxlength="5" placeholder="CODE" aria-label="Room code" autocomplete="off" spellcheck="false"><button class="btn yellow">Join</button></form><div class="err"></div>`);
    $('[data-make]', v).onclick = () => { this.sfx.play('click'); this.ask({ t: 'create' }); };
    $('form', v).onsubmit = (e) => { e.preventDefault(); const c = $('.codein', v).value.trim().toUpperCase(); if (c.length < 5) { $('.err', v).textContent = 'A code has 5 letters.'; return; } this.ask({ t: 'code', code: c }); };
    setTimeout(() => $('.codein', v).focus(), 30);
    return v;
  }

  howPanel() {
    const v = this.sheet('How to play', `<div class="how">
      <div><h3>Hiders</h3><p>You have ${RULES.hideTime} seconds. Walk up to an object and click to turn into it, then stand where it would really stand.</p><p>Your panic rises, faster when a seeker is close. When it is full you squeak! Whistle first, when it is safe, to calm down.</p><p>If you are hit, run: you are faster for a moment.</p><div class="keys">${keyRows(HIDER_KEYS)}</div></div>
      <div class="s"><h3>Seekers</h3><p>Look for anything that moves, squeaks or stands where it should not, and hit it with the Wobblaster.</p><p>Hitting a real object costs nerve, which comes back slowly. With no nerve left, the Wobblaster backfires and you are stuck in jelly for ${RULES.jellyTime} seconds, longer each time.</p><p>A hider you catch joins the seekers. Find them all before the time is up!</p><div class="keys">${keyRows(SEEKER_KEYS)}</div></div></div>`);
    $('.card', v).style.width = 'min(840px, 100%)';
    return v;
  }

  settingsPanel() {
    const s = this.set, v = this.sheet('Settings', `
      <div class="opt"><label for="o1">Mouse speed</label><input id="o1" type="range" min="0.2" max="3" step="0.05" value="${s.sens}"></div>
      <div class="opt"><label for="o2">Sound</label><input id="o2" type="range" min="0" max="1" step="0.05" value="${s.vol}"></div>
      <div class="opt"><label for="o3">Wide view (seeker)</label><input id="o3" type="range" min="60" max="90" step="1" value="${s.fov}"></div>
      <div class="opt"><span>Picture</span><div class="seg" data-k="quality">${[['auto', 'Auto'], ['low', 'Fast'], ['mid', 'Normal'], ['high', 'Sharp']].map(([k, t]) => `<button data-v="${k}" class="${s.quality === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <div class="opt"><span>Mouse up and down</span><div class="seg" data-k="invert"><button data-v="" class="${s.invert ? '' : 'on'}">Normal</button><button data-v="1" class="${s.invert ? 'on' : ''}">Swapped</button></div></div>
      <div class="opt"><span>Show the keys on screen</span><div class="seg" data-k="tips"><button data-v="1" class="${s.tips ? 'on' : ''}">Yes</button><button data-v="" class="${s.tips ? '' : 'on'}">No</button></div></div>`);
    $('#o1', v).oninput = (e) => { s.sens = +e.target.value; this.saveSet(); };
    $('#o2', v).oninput = (e) => { s.vol = +e.target.value; this.saveSet(); };
    $('#o3', v).oninput = (e) => { s.fov = +e.target.value; this.saveSet(); };
    for (const g of v.querySelectorAll('.seg')) g.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const k = g.dataset.k; s[k] = k === 'quality' ? b.dataset.v : !!b.dataset.v; g.querySelectorAll('button').forEach((q) => q.classList.toggle('on', q === b)); this.saveSet(); this.last.tips = null; };
    return v;
  }

  signPanel() {
    const v = this.sheet('SahurHub account', `<p>Use the same name and password as SahurHub Chat. You can also play as a guest without one.</p>
      <form class="field"><div class="field"><label for="n">Name</label><input id="n" type="text" autocomplete="username" maxlength="20"></div><div class="field"><label for="p">Password</label><input id="p" type="password" autocomplete="current-password"></div><div class="err"></div><div class="row"><button class="btn green" value="in">Sign in</button><button class="btn" value="new">Make an account</button></div></form>`);
    $('form', v).onsubmit = async (e) => {
      e.preventDefault();
      const kind = e.submitter ? e.submitter.value : 'in', name = $('#n', v).value.trim(), pass = $('#p', v).value, err = $('.err', v);
      if (!name || !pass) { err.textContent = 'Type a name and a password.'; return; }
      err.textContent = ''; v.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { await account(kind, name, pass); this.closePanel(); this.net.reconnect(); this.who(); } catch (x) { err.textContent = x.message; }
      v.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    };
    return v;
  }

  confirmOut() {
    const v = this.sheet('Sign out?', '<p>This also signs you out of SahurHub Chat and the other opsecs in this browser.</p><div class="row"><button class="btn pink" data-y>Sign out</button></div>');
    $('[data-y]', v).onclick = () => { signOut(); this.closePanel(); this.net.reconnect(); this.who(); };
    this.open(v);
  }

  pause() {
    if (this.panel || !this.game.in) return;
    const v = this.sheet('Paused', `<p class="dim">The round goes on while this is open.</p><div class="row"><button class="btn green" data-r>Back to the round</button></div><div class="row"><button class="btn" data-h>How to play</button><button class="btn" data-s>Settings</button><button class="btn pink" data-l>Leave</button></div>`, false);
    $('[data-x]', v).remove();
    $('[data-r]', v).onclick = () => { this.closePanel(); this.grab(); };
    $('[data-h]', v).onclick = () => this.open(this.howPanel());
    $('[data-s]', v).onclick = () => this.open(this.settingsPanel());
    $('[data-l]', v).onclick = () => { this.net.send({ t: 'leave' }); this.game.leave(); this.closePanel(); this.menu(); };
    this.open(v);
  }

  say(text, ms = 3500) {
    if (this.screen === 'menu') { const e = this.panel && $('.err', this.panel); if (e) { e.textContent = text; return; } let n = $('.saymenu', this.ui); if (!n) { n = el('<div class="tag saymenu"></div>'); $('.menu', this.ui).append(n); } n.textContent = text; clearTimeout(this.t.say); this.t.say = setTimeout(() => n.remove(), ms); return; }
    this.h.note.textContent = text; this.h.note.hidden = false; clearTimeout(this.t.note); this.t.note = setTimeout(() => { this.h.note.hidden = true; }, ms);
  }

  grab() { if (this.free) return; try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not allowed right now */ } }

  // ------------------------------------------------------------------ in a match

  enterMatch(g) {
    this.game = g; this.screen = 'match'; this.ui.innerHTML = ''; this.panel = null; this.hudEl.hidden = false; this.last = {};
    this.h.feed.innerHTML = ''; this.h.ends.hidden = true; this.h.board.hidden = true; this.roomEl = null; this.clearBanner();
    this.role(g); this.disguise(g);
  }

  role(g) { this.hudEl.classList.toggle('seeker', g.seeker); this.last.tips = null; this.last.role = null; }
  disguise() { this.last.tips = null; this.last.role = null; }

  phase(g, was) {
    const p = g.phase;
    this.role(g);
    this.h.ends.hidden = p.phase !== 'end';
    this.clearBanner();
    if (p.phase === 'hide' && !g.seeker) this.banner('Hide!', 'Find something to turn into. Seekers are let out in ' + RULES.hideTime + ' seconds.', 3600);
    if (p.phase === 'seek') this.banner(g.seeker ? 'Seek!' : 'They are coming!', g.seeker ? 'Find the fakes. Every wrong hit costs nerve.' : 'Keep still and keep calm.', 3000, g.seeker ? 'pink' : '');
    if (p.phase === 'end') { const won = p.winner === (g.seeker ? 'seekers' : 'hiders'); this.banner(p.winner === 'hiders' ? 'Hiders win!' : 'Seekers win!', p.winner === 'hiders' ? 'Not everyone was found in time.' : 'Every hider was found.', 2000, won ? 'green' : 'pink'); this.ends(g); }
    if (p.phase === 'wait' && !g.code) this.banner('Get ready', 'The first round starts in a moment. Try turning into something!', 4200);
    this.room(g);
    void was;
  }

  banner(title, text, ms, cls = '') { this.clearBanner(); const b = this.bannerEl = el(`<div class="banner ${cls}"><h1>${title}</h1><br><p>${text}</p></div>`); this.hudEl.append(b); clearTimeout(this.t.banner); this.t.banner = setTimeout(() => this.clearBanner(), ms); }
  clearBanner() { if (this.bannerEl) { this.bannerEl.remove(); this.bannerEl = null; } }

  feed(html) { const d = el(`<div>${html}</div>`); this.h.feed.prepend(d); while (this.h.feed.children.length > 5) this.h.feed.lastChild.remove(); setTimeout(() => d.remove(), 7000); }

  hitMark() { this.anim(this.h.cross, 'hit'); }
  wrong() { this.anim(this.h.cross, 'bad'); }
  anim(n, c) { n.classList.remove('hit', 'bad'); void n.offsetWidth; n.classList.add(c); }
  ouch(left) { const f = el('<div class="flash"></div>'); this.hudEl.append(f); setTimeout(() => f.remove(), 520); this.say(left === 1 ? 'One more hit and you are caught. Run!' : 'You have been found. Run!', 2200); }
  noise(k) { if (k === 'squeak') this.say('You squeaked! Whistle earlier next time.', 2400); }
  jelly(s) { this.banner('Backfired!', 'Out of nerve. Stuck in jelly for ' + s + ' seconds.', 3200, 'pink'); }
  caught(g, m) {
    const n = (id) => `<b style="color:${PLAYER_COLOURS[(g.roster.get(id) || {}).colour || 0]}">${id === g.me.id ? 'You' : esc(g.name(id))}</b>`;
    this.feed(`${n(m.by)} found ${n(m.id)}${m.as >= 0 ? ' (' + esc(PROPS[m.as].name.toLowerCase()) + ')' : ''}`);
    if (m.id === g.me.id) this.h.note.hidden = true;
    if (m.id === g.me.id) this.banner('Caught!', esc(g.name(m.by)) + ' found you. You help to look now.', 2900, 'pink');
    else if (m.by === g.me.id) this.banner('Got one!', esc(g.name(m.id)) + (m.as >= 0 ? ' was the ' + esc(PROPS[m.as].name.toLowerCase()) + '.' : '.'), 2000, 'green');
  }
  becameSeeker() { this.banner('You are a seeker', 'Help to find the others.', 2600, 'pink'); }

  rows(g) {
    const list = [...g.roster.values()].sort((a, b) => b.points - a.points);
    return list.map((r) => `<tr class="${r.id === g.me.id ? 'me' : ''}"><td><i style="display:block;background:${PLAYER_COLOURS[r.colour]}"></i></td><td>${esc(r.name)}${r.bot ? ' <span class="dim">bot</span>' : ''}${r.gone ? ' <span class="dim">gone</span>' : ''}</td><td>${r.seeker ? (r.caught ? 'caught' : 'seeker') : r.survived ? 'safe' : 'hider'}</td><td>${r.catches}</td><td>${r.points}</td></tr>`).join('');
  }
  table(g) { return `<table><tr><th></th><th>Player</th><th>Role</th><th>Found</th><th>Points</th></tr>${this.rows(g)}</table>`; }

  ends(g) { this.h.ends.innerHTML = `<h3>Scores</h3>${this.table(g)}<div class="nx dim"></div>`; this.last.nx = null; }

  roster(g) {
    if (!this.h.board.hidden) this.h.board.innerHTML = this.table(g);
    if (g.phase.phase === 'end') this.ends(g);
    this.room(g);
  }

  scores(g, on) { this.h.board.hidden = !on; if (on) this.h.board.innerHTML = this.table(g); }

  // private room: shown while waiting for the host to start
  room(g) {
    const show = g.in && g.code && g.phase.phase === 'wait' && g.settings;
    if (!show) { if (this.roomEl) { this.roomEl.remove(); this.roomEl = null; } return; }
    if (!this.roomEl) {
      this.roomEl = el('<div class="room card"></div>'); this.ui.append(this.roomEl);
      this.roomEl.onclick = (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return; this.sfx.play('click');
        const s = g.settings, a = b.dataset.a;
        if (a === 'copy') { navigator.clipboard.writeText(g.code).then(() => this.say('Code copied.', 1500), () => {}); return; }
        if (a === 'start') { this.net.send({ t: 'start' }); this.grab(); return; }
        if (a === 'leave') { this.net.send({ t: 'leave' }); g.leave(); this.menu(); return; }
        const [k, d] = a.split(':'); this.net.send({ t: 'set', ...s, [k]: s[k] + +d });
      };
      if (document.pointerLockElement) document.exitPointerLock();
    }
    const s = g.settings, host = g.host === g.me.id, humans = [...g.roster.values()].filter((r) => !r.bot), total = Math.min(RULES.maxPlayers, humans.length + s.bots), auto = total > 1 ? seekerCount(total, 0) : 1;
    const num = (k, t, lo, hi, show2) => `<div class="opt"><span>${t}</span>${host ? `<div class="num"><button data-a="${k}:-1" ${s[k] <= lo ? 'disabled' : ''} aria-label="Less">-</button><span>${show2}</span><button data-a="${k}:1" ${s[k] >= hi ? 'disabled' : ''} aria-label="More">+</button></div>` : `<span>${show2}</span>`}</div>`;
    const html = `<h2>Private room</h2><div class="code"><span>${esc(g.code)}</span><button class="btn small" data-a="copy">Copy</button></div>
      <div class="people">${humans.map((r) => `<div><i style="background:${PLAYER_COLOURS[r.colour]}"></i><span>${esc(r.name)}${r.id === g.me.id ? ' (you)' : ''}</span>${r.id === g.host ? '<b>host</b>' : ''}</div>`).join('')}</div>
      ${num('bots', 'Bots', 0, 15, s.bots)}${num('seekers', 'Seekers', 0, 8, s.seekers || 'Auto (' + auto + ')')}${num('minutes', 'Seeking time', 2, 8, s.minutes + ' min')}
      <div class="push"><p class="dim">Click the picture to walk round and practise while you wait.</p>${host ? '<button class="btn green huge" data-a="start">Start</button>' : '<p>Waiting for the host to start.</p>'}<button class="btn" data-a="leave">Leave the room</button></div>`;
    if (this.last.room !== html) { this.last.room = html; const y = this.roomEl.scrollTop; this.roomEl.innerHTML = html; this.roomEl.scrollTop = y; }
  }

  hud(g, t, dt) {
    const h = this.h, me = g.me, ph = g.phase.phase, seeker = g.seeker, rest = g.phase.end ? (g.phase.end - t) / 1000 : 0, put = (k, n, p, v) => this.put(k, n, p, v);
    put('cl', h.clockL, 'textContent', ph === 'wait' ? (g.code ? 'Practice' : 'Starts in') : ph === 'hide' ? 'Hiding' : ph === 'seek' ? 'Seeking' : g.code ? 'Back in' : 'Next round');
    put('cn', h.clockN, 'textContent', g.phase.end ? clock(rest) : '-');
    put('late', h.clock, 'className', 'clock card' + (ph === 'seek' && rest < RULES.panicTime ? ' late' : ''));
    if (ph === 'seek' && rest < 10.5 && Math.ceil(rest) !== this.tickAt && rest > 0) { this.tickAt = Math.ceil(rest); this.sfx.play('tick'); }
    put('left', h.left, 'textContent', ph === 'wait' ? (g.code ? 'Nobody is looking for you yet' : 'Walk round and try things') : g.left === 1 ? '1 hider left' : g.left + ' hiders left');
    put('role', h.role, 'textContent', seeker ? 'Seeker' : me.type >= 0 ? PROPS[me.type].name : 'Hider');

    // blindfold
    const blind = seeker && ph === 'hide';
    put('blind', h.blind, 'hidden', !blind);
    if (blind) put('bn', h.blindN, 'textContent', String(Math.max(0, Math.ceil(rest))));
    put('goo', h.goo, 'hidden', !(seeker && t < me.jelly));
    put('cross', h.cross, 'hidden', !!me.caught || blind || g.touring());

    // what a click would do
    const tg = g.target, same = tg && tg.type === me.type && tg.tint === me.tint;
    const hint = tg && !same ? `Click: turn into <b>${esc(PROPS[tg.type].name.toLowerCase())}</b>` : '';
    if (this.last.hint !== hint) { this.last.hint = hint; h.hint.innerHTML = hint; h.hint.hidden = !hint; }

    // bottom meter
    const low = ph === 'seek' || (ph === 'hide' && !seeker);
    put('low', h.low, 'hidden', !low || !!me.caught);
    if (seeker) {
      const stuck = t < me.jelly, v = stuck ? 1 - (me.jelly - t) / (me.jellyFor || 10000) : me.nerve / RULES.nerve;
      put('lab', h.lab, 'textContent', stuck ? 'Stuck in jelly' : 'Nerve'); put('val', h.val, 'innerHTML', stuck ? Math.ceil((me.jelly - t) / 1000) + ' s' : String(Math.round(me.nerve)));
      put('mc', h.meter, 'className', 'meter' + (stuck || v < 0.31 ? ' full' : v < 0.61 ? ' warn' : '')); put('mw', h.fill.style, 'width', Math.round(v * 100) + '%'); put('shake', h.low, 'className', 'low card');
    } else {
      const v = me.panic;
      put('lab', h.lab, 'textContent', v > 0.75 ? 'Panic! Press V to whistle' : 'Panic');
      put('val', h.val, 'innerHTML', `<span class="lives">${Array.from({ length: me.max }, (_, i) => `<i class="${i < me.hits ? '' : 'off'}"></i>`).join('')}</span>`);
      put('mc', h.meter, 'className', 'meter' + (v > 0.75 ? ' full' : v > 0.45 ? ' warn' : '')); put('mw', h.fill.style, 'width', Math.round(v * 100) + '%'); put('shake', h.low, 'className', 'low card' + (v > 0.82 ? ' shake' : ''));
    }
    put('nv', h.nerves.style, 'opacity', !seeker && ph === 'seek' && me.panic > 0.7 ? String(Math.round((me.panic - 0.7) * 20) / 10) : '0');

    // keys
    const tips = !this.set.tips || ph === 'end' || blind || me.caught ? '' : seeker ? keyRows(SEEKER_KEYS) : keyRows(me.ent ? HIDER_KEYS.slice(0, 2).concat(HIDER_KEYS.slice(2)) : [HIDER_KEYS[0], HIDER_KEYS[1], HIDER_KEYS[2], HIDER_KEYS[6]]).replace('<kbd>F</kbd><span>Stay still', me.locked ? '<kbd>F</kbd><span class="on">Staying still (press to move)' : '<kbd>F</kbd><span>Stay still');
    if (this.last.tips !== tips) { this.last.tips = tips; h.tips.innerHTML = tips; h.tips.hidden = !tips; }

    if (ph === 'end') { const nx = $('.nx', h.ends); if (nx) put('nx', nx, 'textContent', (g.code ? 'Back to the room in ' : 'Next round in ') + Math.max(0, Math.ceil(rest)) + ' s'); }
    put('click', h.click, 'hidden', this.playing() || !!this.panel || !!this.roomEl || blind || ph === 'end');

    // where sounds came from (seekers)
    const now = performance.now(); g.heard = g.heard.filter((q) => now - q.t < 1800);
    while (h.ears.children.length < g.heard.length) h.ears.append(document.createElement('div'));
    while (h.ears.children.length > g.heard.length) h.ears.lastChild.remove();
    g.heard.forEach((q, i) => { const a = Math.atan2(-(q.x - g.st.x), -(q.z - g.st.z)), d = h.ears.children[i]; d.style.transform = `rotate(${g.yaw - a}rad)`; d.style.opacity = Math.min(1, (1800 - (now - q.t)) / 700); });
    void dt;
  }
}
