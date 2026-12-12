// SKIDFIRE - the chat (online only).
//   In a match: Enter writes to everybody in it, Y to your party, Esc closes it.
//   On the main menu ('lobby'): a box on the right for everybody online who is in the menu, with a Party tab when you are in one.
//   In the Party panel ('menu'): only your party.
// Messages are always shown as plain text, never as HTML. The server filters words, stops spam and checks every message.
// Muting is kept in this browser. Clicking a name in the menu chat lets you mute or report that person.
import { store } from './net.js';

const MUTED = 'skidfire.muted', KEEP = 80, FADE = 10;
const PLACES = { all: 'All', party: 'Party', menu: 'Everyone' };
const WHY = [['words', 'Bad words'], ['spam', 'Spam'], ['name', 'Bad name'], ['other', 'Something else']];

export class Chat {
  // send(to, text): to the server. onType(on): the box opened or closed in a match.
  // act: { report(key, why), me() } (me: your own key, so your own name is not a button)
  constructor(set, send, onType, act = {}) {
    this.set = set; this.send = send; this.onType = onType; this.act = act;
    this.lines = []; this.to = null; this.place = 'off'; this.inParty = false; this.unread = 0; this.closedAt = 0; this.lastMenu = 0;
    let m = {}; try { m = JSON.parse(store.get(MUTED)) || {}; } catch { m = {}; }
    this.muted = new Map(Object.entries(m).filter(([k, v]) => typeof k === 'string' && typeof v === 'string').slice(0, 500));
    const el = this.el = document.createElement('div'); el.className = 'chat'; el.hidden = true;
    el.innerHTML = '<div class="chead"><b>Chat</b><span class="cwho"></span><div class="ctabs" role="group" aria-label="Who reads it"><button type="button" data-to="menu">Everyone</button><button type="button" data-to="party">Party</button></div></div>'
      + '<ol aria-live="polite"></ol><div class="cpick" hidden></div>'
      + '<form><label><span></span><input maxlength="120" autocomplete="off" spellcheck="false" aria-label="Message"></label></form>';
    document.body.appendChild(el);
    this.ol = el.querySelector('ol'); this.form = el.querySelector('form'); this.box = el.querySelector('input'); this.tag = el.querySelector('form span');
    this.tabs = el.querySelector('.ctabs'); this.who = el.querySelector('.cwho'); this.pickEl = el.querySelector('.cpick');
    this.form.addEventListener('submit', (e) => { e.preventDefault(); this.post(); });
    this.tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { this.to = b.dataset.to; this.label(); this.box.focus({ preventScroll: true }); } });
    this.ol.addEventListener('click', (e) => { const b = e.target.closest('button.who'); if (b) this.pick(b.dataset.key, b.dataset.name); });
    // while typing, no key reaches the game or the menu
    for (const t of ['keydown', 'keyup']) this.box.addEventListener(t, (e) => {
      e.stopPropagation();
      if (t !== 'keydown') return;
      if (e.code === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.code === 'Tab' && this.inParty && (this.place === 'match' || this.place === 'lobby')) {
        e.preventDefault(); const other = this.place === 'match' ? 'all' : 'menu'; this.to = this.to === 'party' ? other : 'party'; this.label();
      }
    });
    this.box.addEventListener('blur', () => { if (this.place === 'match' && this.to) setTimeout(() => { if (document.activeElement !== this.box) this.close(); }, 0); });
    setInterval(() => this.fade(), 1000);
  }
  get typing() { return !!this.to && this.place === 'match'; }

  // where the chat is: 'match' (bottom left over the game), 'lobby' (the main menu, on the right),
  // 'menu' (inside the Party panel: holder) or 'off'
  where(place, holder = null) {
    const was = this.place;
    if (this.typing && place !== 'match') this.close();
    if (place !== was && document.activeElement === this.box) this.box.blur();
    this.place = place; this.pickEl.hidden = true;
    if (place === 'menu' && holder) { holder.appendChild(this.el); this.to = 'party'; }
    else {
      if (this.el.parentNode !== document.body) document.body.appendChild(this.el);
      if (place === 'lobby') { if (was !== 'lobby' || !this.to || (this.to === 'party' && !this.inParty)) this.to = 'menu'; }
      else if (was !== 'match' || place !== 'match') this.to = null;                // only typing in a match stays open
    }
    const still = place === 'menu' || place === 'lobby';
    this.el.classList.toggle('inpanel', place === 'menu'); this.el.classList.toggle('lobby', place === 'lobby');
    this.el.classList.toggle('open', still || this.typing);
    this.el.hidden = place === 'off' || (place === 'menu' && !holder);
    if (still) this.unread = 0;
    this.label(); this.draw();
  }
  party(on) {
    this.inParty = on;
    if (!on && this.to === 'party' && (this.place === 'match' || this.place === 'lobby')) this.to = this.place === 'match' ? 'all' : 'menu';
    this.label();
  }
  count(n) { this.who.textContent = n > 1 ? `${n} in the menu` : 'Only you in the menu'; }

  open(to) {
    if (this.place !== 'match') return;
    if (to === 'party' && !this.inParty) { this.add({ to: 'note', text: 'You are not in a party. Make one in the menu (Party), then press Y.' }); return; }
    this.to = to; this.el.classList.add('open'); this.label(); this.draw();
    this.onType(true);
    this.box.value = ''; this.box.focus({ preventScroll: true });
  }
  focus() { if (this.place === 'lobby') this.box.focus({ preventScroll: true }); }
  close() {
    if (this.place !== 'match') { this.box.blur(); return; }
    if (!this.to) return;
    this.to = null; this.closedAt = performance.now(); this.el.classList.remove('open'); this.box.blur(); this.draw();
    this.onType(false);
  }
  post() {
    const text = this.box.value.replace(/\s+/g, ' ').trim(), to = this.to || 'party';
    this.box.value = '';
    if (text) this.send(to, text);
    if (this.place === 'match') this.close();
  }
  label() {
    const lobby = this.place === 'lobby';
    this.tag.textContent = (this.place === 'menu' ? 'Party' : PLACES[this.to] || '') + ':';
    this.el.classList.toggle('toparty', this.to === 'party');
    this.tabs.hidden = !lobby || !this.inParty;
    for (const b of this.tabs.children) b.classList.toggle('on', b.dataset.to === this.to);
  }

  // m: { to: 'all' | 'party' | 'menu' | 'system' | 'note', id (menu only), name, key, text, admin, team colour }
  // old: a line from the menu chat's history (only added if it is newer than what is here, and nothing is counted)
  add(m, old = false) {
    if (m.key && this.muted.has(m.key)) return;
    if (m.to === 'menu' && m.id) { if (old && m.id <= this.lastMenu) return; this.lastMenu = Math.max(this.lastMenu, m.id); }
    this.lines.push({ ...m, at: performance.now() }); if (this.lines.length > KEEP) this.lines.shift();
    if (old) return;
    if (m.to === 'party' && this.place !== 'menu' && this.place !== 'lobby') this.unread++;
    this.draw();
  }
  history(list) { for (const m of list) if (m && typeof m.text === 'string') this.add({ ...m, to: 'menu' }, true); this.draw(); }
  unsay(key) { this.lines = this.lines.filter((l) => l.key !== key); this.draw(); }
  shows(l) {                                                                     // which lines each place shows
    if (this.place === 'match') return l.to !== 'menu';
    if (this.place === 'menu') return l.to !== 'all' && l.to !== 'menu';
    return l.to !== 'all';
  }
  draw() {
    const ol = this.ol, now = performance.now(), open = this.place !== 'match' || this.typing, hide = !this.set.chat && !open;
    const me = this.act.me ? this.act.me() : null, click = this.place === 'lobby' || this.place === 'menu';
    ol.textContent = '';
    for (const l of this.lines.filter((x) => this.shows(x)).slice(open ? -40 : -8)) {
      const li = document.createElement('li'); li.className = 'c-' + l.to + (l.admin ? ' admin' : '');      // (c-: "menu" and "note" are taken by the page)
      if (!open && (hide && l.to !== 'note' && l.to !== 'system' || now - l.at > FADE * 1000)) li.className += ' old';
      if (l.name) {
        const who = click && l.key && l.key !== me, b = document.createElement(who ? 'button' : 'b');
        if (who) { b.type = 'button'; b.className = 'who'; b.dataset.key = l.key; b.dataset.name = l.name; b.title = 'Mute or report'; }
        b.textContent = (l.to === 'party' && this.place !== 'menu' ? '[Party] ' : '') + l.name + (l.admin ? ' (admin)' : '') + ':';
        if (l.colour && l.to === 'all') b.style.color = l.colour;
        li.appendChild(b); li.append(' ');
      }
      li.append(l.text);
      ol.appendChild(li);
    }
    ol.scrollTop = ol.scrollHeight;
  }
  fade() { if (this.place === 'match' && !this.typing && this.lines.length) this.draw(); }

  // clicked a name: mute or report that person
  pick(key, name) {
    const p = this.pickEl; p.textContent = '';
    const add = (tag, text, fn) => { const e = document.createElement(tag); e.textContent = text; if (fn) { e.type = 'button'; e.className = 'plain'; e.addEventListener('click', fn); } p.appendChild(e); return e; };
    add('b', name);
    add('button', 'Mute', () => { this.mute(key, name); this.add({ to: 'note', text: `${name} is muted on this computer. Settings lets you undo it.` }); p.hidden = true; });
    add('span', 'Report for:');
    for (const [v, t] of WHY) add('button', t, () => { this.act.report?.(key, v); p.hidden = true; });
    add('button', 'Cancel', () => { p.hidden = true; });
    p.hidden = false;
  }
  mute(key, name) { this.muted.set(key, name); this.keep(); this.lines = this.lines.filter((l) => l.key !== key); this.draw(); }
  unmute(key) { this.muted.delete(key); this.keep(); }
  keep() { store.set(MUTED, JSON.stringify(Object.fromEntries(this.muted))); }
}
