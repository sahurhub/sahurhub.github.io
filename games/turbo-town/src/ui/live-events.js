// TURBO TOWN - admin abuse events on screen: a big ADMIN ABUSE! banner when an admin starts
// one (or drops a gift), and a small timer for each running event at the top of the screen,
// in the menus and in races. The server sends 'events' (the list) and 'gift' messages.
import { EVENTS, eventLabel } from '../shared/events.js';
import { live } from '../events/live.js';

const BANNER_MS = 4800;
const FRESH_MS = 20000; // an event that started less than this ago still gets its banner
const ANNOUNCE_COLOR = '#ffd23f';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return m + ':' + String(s % 60).padStart(2, '0');
}

export class LiveEventsUI {
  constructor(app, net) {
    this.app = app;
    this.seen = new Set();   // id|at of events already announced
    this.running = new Map(); // id -> event shown last time (to say when one ends)
    this.queue = [];
    this.bar = el('div', 'ev-bar hidden');
    this.banner = el('div', 'ev-banner');
    document.body.append(this.bar, this.banner);
    if (net) {
      live.clock = () => net.serverNow();
      net.on('events', (m) => live.set(m.list));
      net.on('gift', (m) => live.gift(m));
      net.on('announce', (m) => live.announce(m));
    }
    live.onChange((list) => this.onList(list));
    live.onGift((g) => this.onGift(g));
    live.onAnnounce((a) => this.show({ kind: 'announce', a }));
    this.first = true;
    setInterval(() => this.render(), 500);
  }

  onList(list) {
    const now = live.now();
    const active = live.active();
    for (const e of list) {
      const key = e.id + '|' + e.at;
      if (this.seen.has(key) || !(e.until > now)) continue;
      this.seen.add(key);
      // just started: the big banner (an event that was already running when you came in
      // only shows its timer)
      if (now - e.at < FRESH_MS) this.show({ kind: 'event', e });
    }
    // ended (early or on time): a short message
    if (!this.first) {
      for (const [id, e] of this.running) if (!active[id]) this.app.ui.toast(eventLabel(e) + ' is over');
    }
    this.first = false;
    this.running = new Map(Object.entries(active));
    this.render();
  }

  onGift(g) {
    this.show({ kind: 'gift', g });
    const prof = this.app.profile && this.app.profile.get();
    if (prof && typeof g.total === 'number') prof.coins = g.total;
  }

  // ---------------------------------------------------------------- the big banner

  show(item) {
    this.queue.push(item);
    if (!this.busy) this.next();
  }

  next() {
    const item = this.queue.shift();
    if (!item) { this.busy = false; return; }
    this.busy = true;
    const b = this.banner;
    b.innerHTML = '';
    b.classList.toggle('ann', item.kind === 'announce');
    let color, title, sub, who, top = 'ADMIN ABUSE!', ms = BANNER_MS;
    if (item.kind === 'announce') {
      // an admin's message: their words big in the middle, shown longer when it is long
      color = ANNOUNCE_COLOR;
      top = 'ANNOUNCEMENT';
      title = '';
      sub = String(item.a.text || '');
      who = item.a.by ? 'from ' + item.a.by : '';
      ms = Math.min(11000, BANNER_MS + sub.length * 45);
    } else if (item.kind === 'gift') {
      color = EVENTS.giftDrop.color;
      title = 'GIFT DROP!';
      sub = `+${Number(item.g.coins).toLocaleString('en-GB')} coins for everyone online`;
      who = item.g.by ? 'from ' + item.g.by : '';
    } else {
      const e = item.e, d = EVENTS[e.id];
      const mins = Math.round((e.until - e.at) / 60000);
      color = d.color;
      title = eventLabel(e).toUpperCase();
      sub = d.desc;
      who = `${e.by ? 'by ' + e.by + ' - ' : ''}${mins} minute${mins === 1 ? '' : 's'}`;
    }
    b.style.setProperty('--ev', color);
    b.append(el('div', 'ev-b-top', top), title ? el('div', 'ev-b-title', title) : '', el('div', item.kind === 'announce' ? 'ev-b-msg' : 'ev-b-sub', sub), who ? el('div', 'ev-b-who', who) : '');
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    const g = this.app.game;
    if (g && g.sfx) g.sfx.play('levelup');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { b.classList.remove('show'); setTimeout(() => this.next(), 450); }, ms);
  }

  // ---------------------------------------------------------------- timers at the top

  render() {
    const now = live.now();
    const list = Object.values(live.active()).sort((a, b) => a.until - b.until);
    const html = list.map((e) => {
      const d = EVENTS[e.id];
      return `<div class="ev-pill" style="--ev:${d.color}"><i></i><b>${eventLabel(e)}</b><span>${clock(e.until - now)}</span></div>`;
    }).join('');
    if (html !== this.html) { this.bar.innerHTML = html; this.html = html; }
    const on = list.length > 0;
    this.bar.classList.toggle('hidden', !on);
    document.body.classList.toggle('ev-on', on);
    if (on) document.body.style.setProperty('--ev-h', this.bar.offsetHeight + 'px'); // phones keep the menus below the timers
    // a running event can end without a message from the server (its time is simply up)
    if (on || this.running.size) {
      const act = live.active();
      let changed = false;
      for (const id of this.running.keys()) if (!act[id]) changed = true;
      if (changed) this.onList(live.list);
    }
  }
}
