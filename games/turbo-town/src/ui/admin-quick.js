// TURBO TOWN - admin quick commands while driving. Only admin accounts get this, and the
// server checks every command again (server.js 'adminRace' and 'adminEvent'). It works like
// Rocket League's quick chat:
//   1          pause the race straight away, no vote (press 1 again to carry on) - online races
//   2, 3, 4    open a menu (Race, Me, Everyone) - online races only
//   5, 6       open the admin abuse event menus (Rewards, Race events) - anywhere you drive
//   then the number next to a command runs it; 1 closes the menu (it also closes by itself
//   after a few seconds), and another menu's number switches to that menu
import { EVENTS, eventLabel } from '../shared/events.js';
import { live } from '../events/live.js';

const QUICK_MINUTES = 10; // events started from the quick menus run this long
const QUICK_GIFT = 500;   // coins in a Gift Drop from the quick menu

export const ADMIN_MENUS = {
  2: { name: 'Race', cmds: { 2: ['end', 'End the race now'], 3: ['lobby', 'Stop: back to the lobby'], 4: ['clear', 'Clear items off the track'] } },
  3: { name: 'Me', cmds: { 2: ['boost', 'Big boost'], 3: ['item', 'Give me an item'], 4: ['rainbow', 'Rainbow Rush'] } },
  4: { name: 'Everyone', cmds: { 2: ['freezeAll', 'Freeze everyone'], 3: ['rocketLeader', 'Rocket the leader'], 4: ['itemAll', 'Item for everyone'] } },
  // admin abuse events: each one starts (10 minutes, smallest size) or stops if it is on
  5: { name: 'Reward events', anywhere: true, cmds: { 2: ['ev:coinRush'], 3: ['ev:xpBoost'], 4: ['ev:coinRain'], 5: ['gift', 'Gift Drop: ' + QUICK_GIFT + ' coins for everyone'] } },
  6: { name: 'Race events', anywhere: true, cmds: { 2: ['ev:itemFrenzy'], 3: ['ev:rainbowRush'], 4: ['ev:moonGravity'], 5: ['ev:speedMadness'] } },
};
const OPEN_FOR = 5; // seconds a menu stays open

export class AdminQuick {
  constructor(app) {
    this.app = app;
    this.menu = 0;
    this.t = 0;
    this.el = null;
    this.online = false; // in an online race right now (1-4 only work there)
    // every press of 1-6 is queued in order (even two quick presses of the same key)
    this.queue = [];
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const m = /^(Digit|Numpad)([1-6])$/.exec(e.code);
      if (m) this.queue.push(Number(m[2]));
    });
  }

  // every frame while an admin is driving (online: in an online race)
  tick(dt, online) {
    this.online = online;
    if (this.menu && !online && !ADMIN_MENUS[this.menu].anywhere) this.close();
    if (this.menu) { this.t -= dt; if (this.t <= 0) this.close(); else this.render(); }
    const q = this.queue;
    this.queue = [];
    for (const k of q) this.press(k);
  }

  press(key) {
    if (key === 1) {
      if (this.menu) this.close();
      else if (this.online) this.send('pause');
      return;
    }
    const m = this.menu && ADMIN_MENUS[this.menu];
    if (m && m.cmds[key]) {
      const [cmd] = m.cmds[key];
      this.close();
      this.run(cmd);
      return;
    }
    // open a menu (or switch from another one)
    const want = ADMIN_MENUS[key];
    if (want && (this.online || want.anywhere)) this.open(key);
  }

  run(cmd) {
    if (cmd.startsWith('ev:')) this.toggleEvent(cmd.slice(3));
    else if (cmd === 'gift') this.adminEvent('gift', { coins: QUICK_GIFT }).then((o) => { if (o) this.say(`${QUICK_GIFT} coins dropped for ${o.players} player${o.players === 1 ? '' : 's'}`); });
    else this.send(cmd);
  }

  // start an event (everyone gets the ADMIN ABUSE! banner), or stop it if it is on
  toggleEvent(id) {
    const d = EVENTS[id];
    const on = live.active()[id];
    if (on) this.adminEvent('stop', { id }).then((o) => { if (o) this.say(eventLabel(on) + ' stopped'); });
    else this.adminEvent('start', { id, minutes: QUICK_MINUTES, value: d.values ? d.values[0] : null });
  }

  adminEvent(op, o) {
    const prof = this.app.profile;
    return prof.adminEvent(op, o).catch((e) => { this.say(e.message, 'bad'); return null; });
  }

  send(cmd) {
    const net = this.app.online && this.app.online.net;
    if (!net) return;
    net.request('adminRace', { cmd }).catch((e) => this.say(e.message, 'bad'));
  }

  // a short note to the admin (the race HUD's notes, or the menu notes when it is hidden)
  say(text, kind = 'good') {
    const g = this.app.game;
    if (g.hud && !g.hud.root.classList.contains('hidden')) g.hud.toast(text, kind === 'bad' ? 'bad' : 'coin');
    else this.app.ui.toast(text, kind);
  }

  open(n) { this.menu = n; this.t = OPEN_FOR; this.html = ''; this.render(); }
  // also called every frame when the admin is not driving: presses made then are dropped
  close() { this.queue.length = 0; if (!this.menu && !this.el) return; this.menu = 0; this.render(); }

  // the event commands show what each key does right now (start it, or stop it and how long is left)
  label(cmd, text) {
    if (!cmd.startsWith('ev:')) return text;
    const id = cmd.slice(3), d = EVENTS[id];
    const on = live.active()[id];
    if (!on) return `Start ${eventLabel({ id, value: d.values ? d.values[0] : null })} <i>${QUICK_MINUTES} min</i>`;
    const s = Math.max(0, Math.ceil((on.until - live.now()) / 1000));
    return `Stop ${eventLabel(on)} <i class="on">ON ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</i>`;
  }

  render() {
    if (!this.menu) { if (this.el) { this.el.remove(); this.el = null; } this.html = ''; return; }
    if (!this.el) { this.el = document.createElement('div'); this.el.className = 'admin-quick'; document.body.appendChild(this.el); }
    const m = ADMIN_MENUS[this.menu];
    const row = (k, text, cls = '') => `<div class="aq-row ${cls}"><kbd>${k}</kbd><span>${text}</span></div>`;
    const html = `<div class="aq-title">ADMIN: ${m.name.toUpperCase()}</div>`
      + Object.keys(m.cmds).map((k) => row(k, this.label(m.cmds[k][0], m.cmds[k][1]))).join('')
      + row(1, 'Close', 'dim');
    if (html !== this.html) { this.el.innerHTML = html; this.html = html; } // (only when something changed)
  }
}
