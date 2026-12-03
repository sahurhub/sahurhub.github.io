// TURBO TOWN - the admin abuse events running right now, as the server last said (see
// shared/events.js). The race code asks this what to change (raceMods); the screens listen
// for changes. In test mode on this PC the Admin panel sets local events here instead.
import { activeMap, raceMods, rewardMuls } from '../shared/events.js';

export const live = {
  list: [],               // [{ id, value, at, until, by }]
  clock: () => Date.now(), // the server's time (net.serverNow when online)
  listeners: new Set(),
  giftListeners: new Set(),

  now() { return this.clock(); },
  set(list) { this.list = Array.isArray(list) ? list : []; for (const fn of [...this.listeners]) fn(this.list); },
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  // Gift Drop: { by, coins, total }
  gift(info) { for (const fn of [...this.giftListeners]) fn(info); },
  onGift(fn) { this.giftListeners.add(fn); return () => this.giftListeners.delete(fn); },
  // an admin's announcement: { by, text, at }
  announceListeners: new Set(),
  announce(info) { for (const fn of [...this.announceListeners]) fn(info); },
  onAnnounce(fn) { this.announceListeners.add(fn); return () => this.announceListeners.delete(fn); },

  active() { return activeMap(this.list, this.now()); },
  on(id) { return !!this.active()[id]; },
  mods(ctx) { return raceMods(this.list, this.now(), ctx); },
  muls() { return rewardMuls(this.list, this.now()); },
};
