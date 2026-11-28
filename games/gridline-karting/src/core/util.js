// Gridline Karting - small helpers used everywhere.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
/** Frame-rate independent smoothing: move a towards b with a time constant (seconds). */
export const damp = (a, b, tau, dt) => (tau <= 0 ? b : b + (a - b) * Math.exp(-dt / tau));
export const wrapAngle = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Lap time text: 1:02.345 (or 52.345 under a minute). */
export function fmtTime(ms, digits = 3) {
  if (ms == null || !isFinite(ms)) return '--:--.---';
  const neg = ms < 0; ms = Math.abs(ms);
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  let str = s.toFixed(digits);
  if (m > 0 && s < 10) str = '0' + str;
  return (neg ? '-' : '') + (m > 0 ? m + ':' : '') + str;
}
/** Delta text: +0.123 / -0.456 */
export function fmtDelta(ms) {
  if (ms == null || !isFinite(ms)) return '';
  return (ms >= 0 ? '+' : '-') + (Math.abs(ms) / 1000).toFixed(3);
}

/** Tiny event emitter. */
export class Emitter {
  constructor() { this._h = new Map(); }
  on(t, fn) { if (!this._h.has(t)) this._h.set(t, new Set()); this._h.get(t).add(fn); return () => this.off(t, fn); }
  off(t, fn) { const s = this._h.get(t); if (s) s.delete(fn); }
  emit(t, ...a) { const s = this._h.get(t); if (s) for (const fn of [...s]) { try { fn(...a); } catch (e) { console.error(e); } } }
}

/** Seeded random numbers (mulberry32), so AI and weather can be the same on every PC in a room. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Piecewise-linear lookup: xs ascending, ys same length. */
export function curve(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const n = xs.length - 1;
  if (x >= xs[n]) return ys[n];
  let i = 1; while (xs[i] < x) i++;
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
}

export const store = {
  get(k, def = null) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } },
};

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
