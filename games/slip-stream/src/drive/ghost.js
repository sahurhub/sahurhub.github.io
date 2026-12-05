// SLIP STREAM - your best lap, kept so it can be raced: the car's position every 1/20 s through the lap (the ghost
// car replays it, see-through) and the lap time at every 5 m along it (for the live "ahead / behind" time).
// Saved in this browser for each design and track (moves to the player's account in stage 6).
const KEY = (track, slot) => `slipstream.ghost.v1.${track}.${slot || 'none'}`;
export const GHOST_DT = 1 / 20;
const F = 7;    // numbers per sample: X, Y, heading, front and rear ride height, steering, speed
const PROFILE_DS = 5;

export class LapRecorder {
  constructor() { this.reset(null); }
  // start a new lap at physics time t0 (the lap's start, between two steps) and distance d0 round the loop
  reset(t0, d0 = 0) { this.t0 = t0; this.d0 = d0; this.data = []; this.prof = [0]; this.next = null; this.first = 0; }
  // called every physics step while the lap runs. The first sample is at the first step after the line (a moment
  // after the lap started); the time of that moment is kept so the replay lines up exactly.
  add(p, dist) {
    if (this.t0 === null) return;
    const t = p.time - this.t0;
    if (this.next === null) { this.first = t; this.next = t; }
    while (t >= this.next - 1e-6) {
      this.data.push(p.X, p.Y, p.psi, p.hF, p.hR, p.delta, p.u);
      this.next += GHOST_DT;
    }
    const along = dist - this.d0;
    while (this.prof.length * PROFILE_DS <= along) this.prof.push(t);
  }
  // the finished lap, ready to save: { time, sec, data (Float32Array), prof (Float32Array) }
  finish(time, sec) {
    return { time, sec, first: this.first, data: new Float32Array(this.data), prof: new Float32Array(this.prof), date: Date.now() };
  }
}

const toB64 = (f32) => { let s = ''; const u8 = new Uint8Array(f32.buffer); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (b64) => { const s = atob(b64), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return new Float32Array(u8.buffer); };

export function saveGhost(track, slot, lap) {
  try {
    localStorage.setItem(KEY(track, slot), JSON.stringify({ time: lap.time, sec: lap.sec, first: lap.first, date: lap.date, data: toB64(lap.data), prof: toB64(lap.prof) }));
    return true;
  } catch (e) { return false; }
}
export function loadGhost(track, slot) {
  try {
    const j = JSON.parse(localStorage.getItem(KEY(track, slot)) || 'null');
    if (!j || !j.data) return null;
    return { time: j.time, sec: j.sec, first: j.first || 0, date: j.date, data: fromB64(j.data), prof: fromB64(j.prof) };
  } catch (e) { return null; }
}
export function clearGhost(track, slot) { localStorage.removeItem(KEY(track, slot)); }

// the ghost car's pose at time t into the lap (null once the lap is over)
export function ghostPose(lap, t, out = {}) {
  const n = lap.data.length / F, f = (t - (lap.first || 0)) / GHOST_DT;
  if (!(f >= 0) || f >= n - 1) return null;
  const i = Math.floor(f), a = f - i, d = lap.data, o = i * F, q = o + F;
  const lerp = (k) => d[o + k] + (d[q + k] - d[o + k]) * a;
  let dh = d[q + 2] - d[o + 2];
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  out.X = lerp(0); out.Y = lerp(1); out.psi = d[o + 2] + dh * a;
  out.hF = lerp(3); out.hR = lerp(4); out.delta = lerp(5); out.u = lerp(6);
  return out;
}
// how far ahead (-) or behind (+) of the best lap you are, in seconds, at this distance and time into the lap
export function lapDelta(lap, along, t) {
  const P = lap.prof, f = along / PROFILE_DS;
  if (!(f >= 0) || f >= P.length - 1) return null;
  const i = Math.floor(f);
  return t - (P[i] + (P[i + 1] - P[i]) * (f - i));
}
