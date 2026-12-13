// The chat boxes. Both go through the Sahur Chess server, which filters bad words and stops spam (server/chat.js).
//   Public chat: a box at the bottom right of the menu pages (Play, Bots, Games, Leaderboard, profiles, while
//   looking for a game). Everyone on Sahur Chess sees it. Hub CLP accounts can type, guests can read. T opens it.
//   Game chat: in the side panel of an online game, only between the two players. Quick messages work for
//   everyone; typing your own words needs a Hub CLP account. You can hide your opponent's messages.
// Admins' names glow. Admin commands (/help) are typed in the public chat.
import { h, ICONS } from './ui.js';
import { net, signedIn } from './net.js';
import { signInModal } from './account.js';
import * as S from './settings.js';
import { CHAT_MAX, QUICK } from '../shared/chatrules.js';

const KEEP_LINES = 120;
const timeOf = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const myName = () => (net.me && net.me.me ? net.me.me.name : null);
const amGuest = () => !(net.me && net.me.me && !net.me.me.guest);

// "Name: text". The name opens the player's profile; an admin's name glows.
function lineEl(m, { meName, game = false } = {}) {
  const mine = meName && m.name === meName;
  const nameCls = 'chat-name' + (m.vip ? ' vip' : '');
  const name = m.guest || !m.name
    ? h('b', { class: nameCls }, m.display || m.name)
    : h('a', { class: nameCls, href: '#/u/' + encodeURIComponent(m.name), title: 'See their profile' }, m.display || m.name);
  const el = h('div', { class: 'chat-line' + (mine ? ' me' : '') + (game && !mine ? ' opp' : ''), title: timeOf(m.at), 'data-name': m.name || '' },
    name, h('span', { class: 'chat-text' }, m.text));
  return el;
}
const sysEl = (text) => h('div', { class: 'chat-line sys' }, text);

// The text box + send button. onSend(text) is called with the typed words.
function chatForm(placeholder, onSend) {
  const input = h('input', { class: 'chat-input', type: 'text', maxlength: CHAT_MAX, autocomplete: 'off', spellcheck: 'true', placeholder, 'aria-label': placeholder });
  const send = h('button', { class: 'icon-btn chat-send', type: 'submit', title: 'Send (Enter)', 'aria-label': 'Send', html: ICONS.send });
  const form = h('form', { class: 'chat-form', onsubmit: (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    onSend(text);
    input.value = '';
  } }, input, send);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); input.blur(); } });
  return { form, input };
}

function scrollDown(log, force = false) {
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  if (force || near) log.scrollTop = log.scrollHeight;
}

// ---------------------------------------------------------------------------------------------
// Public chat
class PublicChat {
  constructor() {
    this.shown = false;    // on a page that has it (and turned on in Settings)
    this.unread = 0;
    const saved = localStorage.getItem('sahurchess.chatOpen');
    // first visit: open when it fits beside the page (the content is at most 1180 px wide), a small button otherwise
    this.open = saved === null ? window.innerWidth >= 1880 : saved === '1';
    this.count = h('span', { class: 'pchat-count' }, '');
    this.badge = h('span', { class: 'pchat-badge' }, '');
    this.toggleIco = h('span', { class: 'pchat-tog', html: ICONS.minus });
    this.head = h('button', { class: 'pchat-head', type: 'button', 'aria-expanded': 'false', onclick: () => this.setOpen(!this.open) },
      h('span', { class: 'pchat-ico', html: ICONS.chat }), h('b', {}, 'Chat'), this.count, this.badge, h('span', { class: 'grow' }), this.toggleIco);
    this.log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
    const { form, input } = chatForm('Message everyone (Enter to send)', (text) => net.send({ t: 'pchat', text }));
    this.form = form;
    this.input = input;
    this.guestRow = h('div', { class: 'chat-guest' },
      h('span', { class: 'faint' }, 'Guests can read along.'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => signInModal('Sign in with your Hub CLP account to chat.') }, 'Sign in to chat'));
    this.body = h('div', { class: 'pchat-body' }, this.log, this.form, this.guestRow);
    this.root = h('section', { class: 'pchat hidden', 'aria-label': 'Public chat' }, this.head, this.body);
    document.body.append(this.root);
    this.paintOpen();
    this.paintMe();

    net.on('pchatLog', (m) => {
      this.log.innerHTML = '';
      this.log.append(sysEl('Public chat: everyone on Sahur Chess can read it. Be kind; bad words are hidden.'));
      for (const x of m.list || []) this.log.append(lineEl(x, { meName: myName() }));
      scrollDown(this.log, true);
    });
    net.on('pchat', (m) => this.add(m.m));
    net.on('pchatClear', (m) => { this.log.innerHTML = ''; this.log.append(sysEl(`${m.by || 'An admin'} cleared the chat.`)); });
    net.on('pchatUnsay', (m) => { this.log.querySelectorAll('.chat-line[data-name]').forEach((el) => { if (el.dataset.name === m.name) el.remove(); }); });
    net.on('chatNote', (m) => { if (m.where === 'public') this.system(m.msg); });
    net.on('welcome', () => this.paintMe());
    net.on('status', () => this.paintMe());
    net.on('lobby', (l) => { this.count.textContent = l.online ? `${l.online} online` : ''; });
    S.onChange((k) => { if (k === 'publicChat') this.apply(); });

    // T opens the chat and puts the cursor in it (when you are not typing somewhere else)
    document.addEventListener('keydown', (e) => {
      if (!this.shown || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 't') return;
      const t = e.target;
      if (t && (/input|textarea|select/i.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector('.modal-back')) return;
      e.preventDefault();
      if (!this.open) this.setOpen(true);
      if (!amGuest()) this.input.focus();
    });
  }

  add(m) {
    if (!m) return;
    const mine = m.name && m.name === myName();
    this.log.append(lineEl(m, { meName: myName() }));
    while (this.log.children.length > KEEP_LINES) this.log.firstChild.remove();
    scrollDown(this.log, mine);
    if (!mine && (!this.open || !this.shown)) { this.unread = Math.min(99, this.unread + 1); this.paintBadge(); }
  }

  system(text) { this.log.append(sysEl(text)); scrollDown(this.log, true); }

  // guests get a sign-in button instead of the text box
  paintMe() {
    const online = net.status === 'open' && net.me;
    const guest = online ? amGuest() : !signedIn();
    this.form.style.display = guest ? 'none' : '';
    this.guestRow.style.display = guest ? '' : 'none';
    this.input.disabled = !online;
    this.input.placeholder = !online ? 'Connecting...' : net.me.me.admin ? 'Message everyone (/help for admin commands)' : 'Message everyone (Enter to send)';
  }

  paintBadge() { this.badge.textContent = this.unread ? String(this.unread) : ''; this.badge.classList.toggle('on', !!this.unread); }

  // While the box is open, the page makes room for it (style.css: body.pchat-docked), so it never covers a button.
  paintDock() { document.body.classList.toggle('pchat-docked', this.shown && this.open); }

  paintOpen() {
    this.paintDock();
    this.root.classList.toggle('open', this.open);
    this.head.setAttribute('aria-expanded', String(this.open));
    this.head.title = this.open ? 'Hide the chat' : 'Open the chat (T)';
    this.toggleIco.innerHTML = this.open ? ICONS.minus : ICONS.plus;
  }

  setOpen(on) {
    this.open = on;
    localStorage.setItem('sahurchess.chatOpen', on ? '1' : '0');
    this.paintOpen();
    if (on) { this.unread = 0; this.paintBadge(); requestAnimationFrame(() => scrollDown(this.log, true)); }
  }

  // Called on every page change: shown on menu pages, hidden on board pages (games, bots games, analysis, review).
  setPage(wanted) { this.wanted = wanted; this.apply(); }
  apply() {
    const show = !!this.wanted && S.get('publicChat') !== false;
    if (show === this.shown) return;
    this.shown = show;
    this.root.classList.toggle('hidden', !show);
    this.paintDock();
    if (show) {
      net.ready();
      if (this.open) { this.unread = 0; this.paintBadge(); requestAnimationFrame(() => scrollDown(this.log, true)); }
    } else if (document.activeElement === this.input) this.input.blur();
  }
}

let publicChat = null;
export function initPublicChat() { if (!publicChat) publicChat = new PublicChat(); return publicChat; }

// ---------------------------------------------------------------------------------------------
// Game chat: built by the online game page for the two players. game: the server's game state.
export class GameChat {
  constructor(game) {
    this.id = game.id;
    this.you = game.you;
    const opp = game[this.you === 'w' ? 'black' : 'white'];
    this.oppName = opp.name;
    this.muteKey = 'sahurchess.mute.' + String(opp.name).toLowerCase();
    this.muted = sessionStorage.getItem(this.muteKey) === '1';
    this.subs = [];
    this.muteBtn = h('button', { class: 'icon-btn small', type: 'button', onclick: () => this.setMuted(!this.muted) });
    this.log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
    this.quick = h('div', { class: 'chat-quick' }, ...QUICK.map((q, i) => h('button', { class: 'chip', type: 'button', onclick: () => net.send({ t: 'gchat', id: this.id, q: i }) }, q)));
    const { form, input } = chatForm('Say something (Enter to send)', (text) => net.send({ t: 'gchat', id: this.id, text }));
    this.form = form;
    this.input = input;
    this.guestRow = h('div', { class: 'chat-guest' },
      h('span', { class: 'faint' }, 'Guests can send the quick messages above.'),
      h('button', { class: 'btn small', type: 'button', onclick: () => signInModal('Sign in with your Hub CLP account to type your own messages.') }, 'Sign in to type'));
    this.offRow = h('div', { class: 'chat-off faint' }, 'Chat is turned off. You can turn it on in Settings.');
    this.root = h('div', { class: 'gchat' },
      h('div', { class: 'gchat-head' }, h('span', { class: 'pchat-ico', html: ICONS.chat }), h('b', {}, 'Chat'), h('span', { class: 'faint gchat-who' }, `with ${opp.display || opp.name}`), h('span', { class: 'grow' }), this.muteBtn),
      this.log, this.quick, this.form, this.guestRow, this.offRow);
    this.setLines(game.chat || []);
    this.paint();
    this.subs.push(net.on('gchat', (m) => { if (m.id === this.id) this.add(m.m); }));
    this.subs.push(net.on('chatNote', (m) => { if (m.where === 'game' && (!m.id || m.id === this.id)) this.system(m.msg); }));
    this.subs.push(net.on('welcome', () => this.paint()));
    this.subs.push(S.onChange((k) => { if (k === 'gameChat') this.paint(); }));
  }

  destroy() { this.subs.forEach((f) => f()); this.subs = []; }

  // the whole chat (first load, reconnects)
  setLines(list) {
    this.log.innerHTML = '';
    this.log.append(sysEl('Only you and your opponent see this chat. Be kind; bad words are hidden.'));
    for (const m of list) {
      const el = lineEl(m, { meName: this.mineName(), game: true });
      if (m.from) { el.classList.toggle('opp', m.from !== this.you); el.classList.toggle('me', m.from === this.you); }
      this.log.append(el);
    }
    if (this.muted) this.log.append(sysEl(`${this.oppName}'s messages are hidden.`));
    scrollDown(this.log, true);
    requestAnimationFrame(() => scrollDown(this.log, true)); // the first time, once the box is on the page
  }

  mineName() { return myName(); }

  add(m) {
    if (!m) return;
    const el = lineEl(m, { meName: this.mineName(), game: true });
    if (m.from) { el.classList.toggle('opp', m.from !== this.you); el.classList.toggle('me', m.from === this.you); }
    this.log.append(el);
    while (this.log.children.length > KEEP_LINES) this.log.firstChild.remove();
    scrollDown(this.log, m.from === this.you);
  }

  system(text) { this.log.append(sysEl(text)); scrollDown(this.log, true); }

  setMuted(on) {
    this.muted = on;
    if (on) sessionStorage.setItem(this.muteKey, '1'); else sessionStorage.removeItem(this.muteKey);
    this.system(on ? `${this.oppName}'s messages are hidden.` : `${this.oppName}'s messages are shown again.`);
    this.paint();
  }

  paint() {
    const on = S.get('gameChat') !== false;
    const guest = amGuest();
    this.root.classList.toggle('off', !on);
    this.root.classList.toggle('mute-opp', this.muted);
    this.form.style.display = on && !guest ? '' : 'none';
    this.guestRow.style.display = on && guest ? '' : 'none';
    this.offRow.style.display = on ? 'none' : '';
    // the button shows what a click does: hide them (chat off), or show them again
    this.muteBtn.innerHTML = this.muted ? ICONS.chat : ICONS.chatOff;
    this.muteBtn.classList.toggle('on', this.muted);
    this.muteBtn.title = this.muted ? `Show ${this.oppName}'s messages` : `Hide ${this.oppName}'s messages`;
    this.muteBtn.setAttribute('aria-label', this.muteBtn.title);
    this.muteBtn.style.display = on ? '' : 'none';
  }

  // The game is over: a line to say the chat still works for now.
  ended() { this.system('Game over. You can still chat here for a few minutes.'); }
}
