// SKIDFIRE - sounds, made in code for now (stand-ins until step 6). Nothing starts before the first click, and nothing at
// all with ?mute. Each sound is a function (c, out, t): c = audio context, out = where to connect, t = when.
const tone = (c, out, t, type, f0, f1, dur, vol) => {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
};
let buf = null, bufFor = null;
function noise(c) { if (bufFor !== c) { bufFor = c; buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } const s = c.createBufferSource(); s.buffer = buf; s.loop = true; return s; }
const hiss = (c, out, t, dur, vol, type, f0, f1, q = 1, attack = 0.002) => {
  const s = noise(c), f = c.createBiquadFilter(), g = c.createGain();
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.02);
};
const click = (c, o, t, f, v) => { hiss(c, o, t, 0.03, v, 'bandpass', f, f * 0.7, 3); tone(c, o, t, 'square', f * 0.4, f * 0.2, 0.025, v * 0.3); };

export const SOUNDS = {
  shot: (c, o, t) => { const k = 0.94 + Math.random() * 0.12; hiss(c, o, t, 0.05, 0.95, 'highpass', 1800 * k, 700); hiss(c, o, t, 0.16, 0.9, 'lowpass', 5200 * k, 420); tone(c, o, t, 'triangle', 190 * k, 46, 0.13, 0.85); hiss(c, o, t + 0.03, 0.42, 0.13, 'bandpass', 1300, 320, 0.7); },
  dry: (c, o, t) => click(c, o, t, 2600, 0.7),
  magout: (c, o, t) => { click(c, o, t, 1500, 0.4); hiss(c, o, t + 0.04, 0.12, 0.14, 'bandpass', 1600, 900, 2); },
  magin: (c, o, t) => { hiss(c, o, t, 0.08, 0.14, 'bandpass', 900, 1500, 2); click(c, o, t + 0.07, 1050, 0.6); tone(c, o, t + 0.07, 'triangle', 160, 90, 0.07, 0.3); },
  bolt: (c, o, t) => { click(c, o, t, 1900, 0.4); click(c, o, t + 0.11, 1250, 0.55); },
  swing: (c, o, t) => { const k = 0.9 + Math.random() * 0.2; hiss(c, o, t, 0.17, 0.75, 'bandpass', 900 * k, 2600 * k, 1.1, 0.05); },
  thrust: (c, o, t) => { hiss(c, o, t, 0.2, 0.9, 'bandpass', 600, 1900, 0.9, 0.07); tone(c, o, t + 0.04, 'sine', 170, 80, 0.1, 0.25); },
  cut: (c, o, t) => { hiss(c, o, t + 0.02, 0.09, 0.8, 'lowpass', 2600, 420); tone(c, o, t + 0.02, 'triangle', 210, 70, 0.1, 0.6); },
  clank: (c, o, t) => { const k = 0.95 + Math.random() * 0.1; for (const [q, v] of [[2350, 0.3], [3710, 0.2], [5240, 0.12]]) tone(c, o, t + 0.02, 'triangle', q * k, q * k * 0.99, 0.2, v); hiss(c, o, t + 0.02, 0.05, 0.6, 'highpass', 2600, 1800); },
  pull: (c, o, t) => { hiss(c, o, t, 0.12, 0.35, 'bandpass', 700, 1400, 1.2, 0.03); click(c, o, t + 0.2, 1300, 0.45); },
  pullknife: (c, o, t) => { hiss(c, o, t, 0.2, 0.5, 'bandpass', 2400, 5200, 3, 0.06); tone(c, o, t + 0.1, 'triangle', 3400, 3550, 0.28, 0.16); },
  flick: (c, o, t) => { hiss(c, o, t, 0.1, 0.5, 'bandpass', 1500, 3200, 1.6, 0.04); tone(c, o, t + 0.05, 'triangle', 4100, 4000, 0.09, 0.08); },
  whirl: (c, o, t) => { hiss(c, o, t, 0.12, 0.26, 'bandpass', 900, 1900, 1.4, 0.05); tone(c, o, t + 0.03, 'triangle', 5200, 5100, 0.05, 0.03); },
  catch: (c, o, t) => { hiss(c, o, t, 0.05, 0.5, 'lowpass', 1800, 500); click(c, o, t + 0.01, 1500, 0.4); tone(c, o, t + 0.01, 'triangle', 3300, 3250, 0.12, 0.08); },
  handle: (c, o, t) => { hiss(c, o, t, 0.14, 0.3, 'bandpass', 600, 1100, 1.2, 0.04); click(c, o, t + 0.08, 1700, 0.25); },
  step: (c, o, t) => { hiss(c, o, t, 0.085, 0.5, 'lowpass', 900 + Math.random() * 350, 260); tone(c, o, t, 'sine', 110, 60, 0.06, 0.3); },
  stepm: (c, o, t) => { hiss(c, o, t, 0.07, 0.4, 'bandpass', 1500 + Math.random() * 500, 700, 2.5); tone(c, o, t, 'triangle', 310 + Math.random() * 50, 240, 0.12, 0.14); },
  stepw: (c, o, t) => { hiss(c, o, t, 0.07, 0.4, 'lowpass', 1100, 300); tone(c, o, t, 'triangle', 170 + Math.random() * 30, 110, 0.09, 0.3); },
  jump: (c, o, t) => hiss(c, o, t, 0.13, 0.7, 'bandpass', 500, 1100, 0.8, 0.03),
  land: (c, o, t) => { hiss(c, o, t, 0.13, 0.6, 'lowpass', 800, 160); tone(c, o, t, 'sine', 120, 46, 0.12, 0.6); },
  slide: (c, o, t) => hiss(c, o, t, 0.16, 0.45, 'bandpass', 2300, 900, 0.8, 0.01),
  hit: (c, o, t) => { tone(c, o, t, 'triangle', 1250, 900, 0.055, 0.4); hiss(c, o, t, 0.03, 0.15, 'highpass', 4000, 3000); },
  head: (c, o, t) => { tone(c, o, t, 'triangle', 2150, 1900, 0.16, 0.42); tone(c, o, t, 'sine', 3220, 3100, 0.2, 0.2); },
  kill: (c, o, t) => { tone(c, o, t, 'triangle', 620, 620, 0.08, 0.36); tone(c, o, t + 0.07, 'triangle', 930, 930, 0.15, 0.36); },
  chip: (c, o, t) => hiss(c, o, t, 0.07, 0.4, 'bandpass', 2600 + Math.random() * 900, 900, 0.9),
  ping: (c, o, t) => { const f = 2000 + Math.random() * 1600; tone(c, o, t, 'triangle', f, f * 0.94, 0.2, 0.16); hiss(c, o, t, 0.04, 0.3, 'highpass', 3000, 2000); },
  knock: (c, o, t) => { tone(c, o, t, 'triangle', 420, 170, 0.07, 0.4); hiss(c, o, t, 0.05, 0.25, 'bandpass', 1200, 500); },
  ui: (c, o, t) => { tone(c, o, t, 'square', 980, 1240, 0.035, 0.09); },
  done: (c, o, t) => { [660, 880, 1320].forEach((f, i) => tone(c, o, t + i * 0.07, 'triangle', f, f, 0.14, 0.24)); },
};
const REACH = { chip: 45, ping: 45, knock: 45, clank: 35, shot: 120 };

export class Sfx {
  constructor(mute) { this.off = mute; this.vol = 0.6; this.x = this.z = this.yaw = 0; this.last = {}; this.count = {}; this.rush = null; }
  setVolume(v) { this.vol = v; if (this.out) this.out.gain.value = v * v; }
  ear(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; }

  // call from a click or key press: browsers only allow sound after one
  wake() {
    if (this.off) return;
    if (!this.c) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) { this.off = true; return; }
      this.c = new A({ latencyHint: 'interactive' }); this.out = this.c.createGain(); this.out.gain.value = this.vol * this.vol;
      const k = this.c.createDynamicsCompressor(); k.threshold.value = -12; k.ratio.value = 7; k.attack.value = 0.002; this.out.connect(k); k.connect(this.c.destination);
    }
    if (this.c.state === 'suspended') this.c.resume();
  }

  play(name, at = null, vol = 1) {
    this.count[name] = (this.count[name] || 0) + 1;
    if (this.off || !this.c || this.c.state !== 'running' || !this.vol) return;
    const now = performance.now(); if (now - (this.last[name] || 0) < 30) return; this.last[name] = now;
    const g = this.c.createGain(); let pan = 0;
    if (at) {
      const dx = at.x - this.x, dz = at.z - this.z, d = Math.hypot(dx, dz), r = REACH[name] || 30; if (d > r) return;
      vol *= (1 - d / r) ** 1.8; if (d > 0.5) pan = ((dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / d) * Math.min(1, d / 3) * 0.8;
    }
    g.gain.value = vol;
    if (pan && this.c.createStereoPanner) { const p = this.c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.out); } else g.connect(this.out);
    SOUNDS[name](this.c, g, this.c.currentTime + 0.003);
  }

  // the long scraping sound of a slide (on: 0 to 1), and air rushing past when you are fast (wind: 0 to 1)
  moving(on, wind) {
    if (this.off || !this.c || this.c.state !== 'running') return;
    if (!this.rush) {
      const mk = (type, f, q) => { const s = noise(this.c), b = this.c.createBiquadFilter(), g = this.c.createGain(); b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.out); s.start(); return g; };
      this.rush = { a: mk('bandpass', 1150, 0.7), b: mk('lowpass', 520, 0.4) };
    }
    const t = this.c.currentTime;
    this.rush.a.gain.setTargetAtTime(on * 0.3, t, on ? 0.02 : 0.05); this.rush.b.gain.setTargetAtTime(wind * 0.22, t, 0.12);
  }
}
