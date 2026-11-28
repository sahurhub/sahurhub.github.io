// Gridline Karting - ghost laps (Time Trial): record the player's lap at 20 samples a second, save the
// best valid lap per track and kart in this browser, and play it back as a see-through kart.
import { store } from '../core/util.js';

const KEY = (track, kart) => `gridline.ghost.${track}.${kart}`;
const HZ = 20;

export class GhostRecorder {
  constructor() { this.samples = []; this.t = 0; }
  reset() { this.samples = []; this.t = 0; }
  /** lapMs = time since this lap started. */
  record(lapMs, k) {
    if (lapMs - this.t < 1000 / HZ && this.samples.length) return;
    this.t = lapMs;
    this.samples.push([Math.round(lapMs), +k.x.toFixed(2), +k.y.toFixed(2), +k.z.toFixed(2), +k.yaw.toFixed(3), +k.steer.toFixed(3)]);
  }
}

export function loadGhost(track, kart) {
  const g = store.get(KEY(track, kart));
  return g && Array.isArray(g.s) && g.s.length > 10 ? g : null;
}
export function saveGhost(track, kart, ms, samples, trace) {
  return store.set(KEY(track, kart), { ms, s: samples, trace, at: Date.now() });
}

export class GhostPlayer {
  constructor(data) { this.d = data; this.i = 0; }
  /** Pose at lap time ms (interpolated). */
  sample(ms, out) {
    const s = this.d.s;
    if (ms <= s[0][0]) { this.set(out, s[0], s[0], 0); return out; }
    if (ms >= s[s.length - 1][0]) { this.set(out, s[s.length - 1], s[s.length - 1], 0); return out; }
    if (this.i >= s.length - 1 || s[this.i][0] > ms) this.i = 0;
    while (this.i < s.length - 2 && s[this.i + 1][0] <= ms) this.i++;
    const a = s[this.i], b = s[this.i + 1];
    this.set(out, a, b, (ms - a[0]) / Math.max(1, b[0] - a[0]));
    return out;
  }
  set(o, a, b, f) {
    o.x = a[1] + (b[1] - a[1]) * f; o.y = a[2] + (b[2] - a[2]) * f; o.z = a[3] + (b[3] - a[3]) * f;
    let dy = b[4] - a[4]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    o.yaw = a[4] + dy * f; o.steer = a[5] + (b[5] - a[5]) * f;
    const dt = Math.max(1, b[0] - a[0]) / 1000;
    o.speed = Math.hypot(b[1] - a[1], b[3] - a[3]) / dt;
  }
}
