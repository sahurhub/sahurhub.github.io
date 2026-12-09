// SKIDFIRE - the chat (online only). In a match: Enter writes to everybody in it, Y to your party, Esc closes it. In the menu,
// party chat sits in the Party panel. Messages are always shown as plain text, never as HTML. The server filters words, stops
// spam and checks every message; muting is kept in this browser.
import { store } from './net.js';

const MUTED = 'skidfire.muted', KEEP = 60, FADE = 10;
const PLACES = { all: 'All', party: 'Party' };

export class Chat {
  // send(to, text): to the server. onType(on): the box opened or closed.
  constructor(set, send, onType) {
    this.set = set; this.send = send; this.onType = onType;
    this.lines = []; this.to = null; this.place = 'off'; this.inParty = false; this.unread = 0; this.closedAt = 0;
    let m = {}; try { m = JSON.parse(store.get(MUTED)) || {}; } catch { m = {}; }
    this.muted = new Map(Object.entries(m).filter(([k, v]) => typeof k === 'string' && typeof v === 'string').slice(0, 500));
    const el = this.el = document.createElement('div'); el.className = 'chat'; el.hidden = true;
    el.innerHTML = '<ol aria-live="polite"></ol><form><label><span></span><input maxlength="120" autocomplete="off" spellcheck="false" aria-label="Message"></label></form>';
    document.body.appendChild(el);
    this.ol = el.querySelector('ol'); this.form = el.querySelector('form'); this.box = el.querySelector('input'); this.tag = el.querySelector('span');
    this.form.addEventListener('submit', (e) => { e.preventDefault(); this.post(); });
    // while typing, no key reaches the game
    for (const t of ['keydown', 'keyup']) this.box.addEventListener(t, (e) => {
      e.stopPropagation();
      if (t !== 'keydown') return;
      if (e.code === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.code === 'Tab' && this.place === 'match' && this.inParty) { e.preventDefault(); this.to = this.to === 'party' ? 'all' : 'party'; this.label(); }
    });
    this.box.addEventListener('blur', () => { if (this.place === 'match' && this.to) setTimeout(() => { if (document.activeElement !== this.box) this.close(); }, 0); });
    setInterval(() => this.fade(), 1000);
  }
  get typing() { return !!this.to && this.place === 'match'; }

  // where the chat is: 'match' (bottom left over the game), 'menu' (inside the Party panel: holder) or 'off'
  where(place, holder = null) {
    const was = this.place;
    if (this.typing && place !== 'match') this.close();
    this.place = place;
    if (place === 'menu' && holder) { holder.appendChild(this.el); this.to = 'party'; }
    else {
      if (this.el.parentNode !== document.body) document.body.appendChild(this.el);
      if (was !== 'match' || place !== 'match') this.to = null;                // only typing in a match stays open
    }
    this.el.classList.toggle('inpanel', place === 'menu'); this.el.classList.toggle('open', place === 'menu' || this.typing);
    this.el.hidden = place === 'off' || (place === 'menu' && !holder);
    if (place === 'menu') this.unread = 0;
    this.label(); this.draw();
  }
  party(on) { this.inParty = on; if (!on && this.to === 'party' && this.place === 'match') { this.to = 'all'; this.label(); } }

  open(to) {
    if (this.place !== 'match') return;
    if (to === 'party' && !this.inParty) { this.add({ to: 'note', text: 'You are not in a party. Make one in the menu (Party), then press Y.' }); return; }
    this.to = to; this.el.classList.add('open'); this.label(); this.draw();
    this.onType(true);
    this.box.value = ''; this.box.focus({ preventScroll: true });
  }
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
  label() { this.tag.textContent = (this.place === 'menu' ? 'Party' : PLACES[this.to] || '') + ':'; this.el.classList.toggle('toparty', this.to === 'party'); }

  // m: { to: 'all' | 'party' | 'system' | 'note', name, key, text, admin, team colour }
  add(m) {
    if (m.key && this.muted.has(m.key)) return;
    this.lines.push({ ...m, at: performance.now() }); if (this.lines.length > KEEP) this.lines.shift();
    if (m.to === 'party' && this.place !== 'menu') this.unread++;
    this.draw();
  }
  draw() {
    const ol = this.ol, show = this.place === 'menu' ? this.lines.filter((l) => l.to !== 'all') : this.lines, now = performance.now();
    const open = this.place === 'menu' || this.typing, hide = !this.set.chat && !open;
    ol.textContent = '';
    for (const l of show.slice(open ? -40 : -8)) {
      const li = document.createElement('li'); li.className = l.to + (l.admin ? ' admin' : '');
      if (!open && (hide && l.to !== 'note' && l.to !== 'system' || now - l.at > FADE * 1000)) li.className += ' old';
      if (l.name) { const b = document.createElement('b'); b.textContent = (l.to === 'party' && this.place !== 'menu' ? '[Party] ' : '') + l.name + (l.admin ? ' (admin)' : '') + ':'; if (l.colour && l.to === 'all') b.style.color = l.colour; li.appendChild(b); li.append(' '); }
      li.append(l.text);
      ol.appendChild(li);
    }
    ol.scrollTop = ol.scrollHeight;
  }
  fade() { if (this.place === 'match' && !this.typing && this.lines.length) this.draw(); }

  mute(key, name) { this.muted.set(key, name); this.keep(); this.lines = this.lines.filter((l) => l.key !== key); this.draw(); }
  unmute(key) { this.muted.delete(key); this.keep(); }
  keep() { store.set(MUTED, JSON.stringify(Object.fromEntries(this.muted))); }
}
