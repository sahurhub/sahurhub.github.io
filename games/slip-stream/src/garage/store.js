// SLIP STREAM - saved designs. Kept in this browser until stage 6 moves them to the player's SahurHub account.
import { sanitize } from '../car/spec.js';

const KEY = 'slipstream.garage.v1';
export const MAX_SLOTS = 10;

export function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.slots)) {
      s.slots = s.slots.filter(d => d && typeof d.id === 'string').slice(0, MAX_SLOTS)
        .map(d => ({ id: d.id, t: d.t || 0, spec: sanitize(d.spec) }));
      return s;
    }
  } catch (e) { /* broken data: start again */ }
  return { slots: [], current: null };
}

export function saveStore(store) {
  try { localStorage.setItem(KEY, JSON.stringify(store)); return true; } catch (e) { return false; }
}

export function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
