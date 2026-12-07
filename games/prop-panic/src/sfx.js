// PROP PANIC - all sounds, made in code. Nothing is created until the first click, and nothing at all with ?mute.
// Each sound is a function (c, out, t): c = audio context, out = where to connect, t = when.
const tone = (c, out, t, type, f0, f1, dur, vol, curve = 'exp') => {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) { if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); else o.frequency.linearRampToValueAtTime(f1, t + dur); }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  return o;
};
let noiseBuf = null, noiseFor = null;
const hiss = (c, out, t, dur, vol, type, f0, f1, q = 1) => {
  if (noiseFor !== c) { noiseFor = c; noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
};
const tune = (c, out, t, notes, gap, type, vol, len = gap * 1.5) => notes.forEach((n, i) => { if (n) tone(c, out, t + i * gap, type, n, n, len, vol); });

export const SOUNDS = {
  click: (c, o, t) => { tone(c, o, t, 'triangle', 520, 760, 0.07, 0.25); },
  fire: (c, o, t) => { tone(c, o, t, 'sine', 620, 150, 0.16, 0.4); tone(c, o, t, 'square', 190, 80, 0.07, 0.1); hiss(c, o, t, 0.09, 0.2, 'bandpass', 1800, 500); },
  splat: (c, o, t) => { hiss(c, o, t, 0.16, 0.38, 'lowpass', 1500, 240, 3); tone(c, o, t, 'sine', 210, 80, 0.13, 0.32); },
  wrong: (c, o, t) => { hiss(c, o, t, 0.12, 0.3, 'lowpass', 1300, 260, 3); tone(c, o, t + 0.03, 'triangle', 240, 170, 0.2, 0.3); tone(c, o, t + 0.17, 'triangle', 180, 120, 0.24, 0.3); },
  boing: (c, o, t) => { const a = tone(c, o, t, 'triangle', 170, 520, 0.42, 0.5), l = c.createOscillator(), g = c.createGain(); l.frequency.value = 24; g.gain.value = 70; l.connect(g); g.connect(a.frequency); l.start(t); l.stop(t + 0.45); tone(c, o, t, 'sine', 900, 1300, 0.1, 0.2); },
  morph: (c, o, t) => { hiss(c, o, t, 0.28, 0.24, 'bandpass', 500, 3200, 0.8); tone(c, o, t, 'sine', 300, 900, 0.2, 0.26); tone(c, o, t + 0.07, 'sine', 450, 1250, 0.18, 0.18); },
  lock: (c, o, t) => { tone(c, o, t, 'square', 320, 210, 0.06, 0.12); tone(c, o, t + 0.05, 'triangle', 200, 130, 0.1, 0.3); },
  unlock: (c, o, t) => { tone(c, o, t, 'triangle', 170, 300, 0.1, 0.26); },
  squeak: (c, o, t) => { tone(c, o, t, 'sine', 950, 2100, 0.1, 0.5); tone(c, o, t + 0.1, 'sine', 2100, 1150, 0.16, 0.5); tone(c, o, t + 0.3, 'sine', 1050, 1900, 0.09, 0.32); },
  whistle: (c, o, t) => { [0, 0.17].forEach((d, i) => { const a = tone(c, o, t + d, 'sine', i ? 1750 : 1300, i ? 1180 : 1780, i ? 0.32 : 0.16, 0.36, 'lin'), l = c.createOscillator(), g = c.createGain(); l.frequency.value = 9; g.gain.value = 22; l.connect(g); g.connect(a.frequency); l.start(t + d); l.stop(t + d + 0.34); }); },
  ouch: (c, o, t) => { tone(c, o, t, 'triangle', 720, 250, 0.22, 0.5); tone(c, o, t, 'square', 130, 70, 0.16, 0.14); },
  caught: (c, o, t) => { tune(c, o, t, [392, 494, 587, 784], 0.08, 'triangle', 0.3); hiss(c, o, t, 0.3, 0.16, 'highpass', 2500, 5000); },
  got: (c, o, t) => { tune(c, o, t, [523, 659, 784, 1047], 0.075, 'square', 0.11); tone(c, o, t + 0.3, 'triangle', 1568, 1568, 0.3, 0.2); },
  jelly: (c, o, t) => { hiss(c, o, t, 0.55, 0.4, 'lowpass', 900, 130, 6); tone(c, o, t, 'sawtooth', 210, 46, 0.6, 0.16); tone(c, o, t + 0.12, 'sine', 130, 62, 0.5, 0.4); },
  start: (c, o, t) => { tune(c, o, t, [392, 0, 392, 0, 523], 0.1, 'square', 0.1); },
  go: (c, o, t) => { tune(c, o, t, [523, 659, 784], 0.11, 'square', 0.13); tone(c, o, t + 0.36, 'square', 1047, 1047, 0.45, 0.14); },
  tick: (c, o, t) => { tone(c, o, t, 'triangle', 1180, 1180, 0.05, 0.28); },
  win: (c, o, t) => { tune(c, o, t, [523, 523, 659, 784, 0, 659, 1047], 0.12, 'square', 0.11, 0.2); tune(c, o, t, [262, 0, 330, 392, 0, 330, 523], 0.12, 'triangle', 0.26, 0.24); },
  lose: (c, o, t) => { tune(c, o, t, [440, 392, 349, 294], 0.17, 'triangle', 0.3, 0.26); },
  step: (c, o, t) => { hiss(c, o, t, 0.07, 0.75, 'lowpass', 520 + Math.random() * 200, 200); },
  jump: (c, o, t) => { tone(c, o, t, 'sine', 260, 470, 0.11, 0.26); },
  land: (c, o, t) => { tone(c, o, t, 'sine', 150, 70, 0.09, 0.34); },
};
const REACH = { step: 10, splat: 22, wrong: 22, morph: 12, fire: 30, jelly: 25 };

export class Sfx {
  constructor(mute) { this.off = mute; this.vol = 0.7; this.x = 0; this.z = 0; this.yaw = 0; this.last = {}; this.count = {}; }
  setVolume(v) { this.vol = v; if (this.out) this.out.gain.value = v * v; }
  ear(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; }

  // call from a click or key press: browsers only allow sound after one
  wake() {
    if (this.off) return;
    if (!this.c) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) { this.off = true; return; }
      this.c = new A(); this.out = this.c.createGain(); this.out.gain.value = this.vol * this.vol;
      const k = this.c.createDynamicsCompressor(); k.threshold.value = -14; k.ratio.value = 6; this.out.connect(k); k.connect(this.c.destination);
    }
    if (this.c.state === 'suspended') this.c.resume();
  }

  play(name, at = null, vol = 1) {
    this.count[name] = (this.count[name] || 0) + 1;
    if (this.off || !this.c || this.c.state !== 'running' || !this.vol) return;
    const now = performance.now(); if (now - (this.last[name] || 0) < 35) return; this.last[name] = now;
    const g = this.c.createGain(); let pan = 0;
    if (at) {
      const dx = at.x - this.x, dz = at.z - this.z, d = Math.hypot(dx, dz), r = REACH[name] || 30; if (d > r) return;
      vol *= (1 - d / r) ** 1.5 * 0.92 + 0.08; if (d > 0.5) pan = ((dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / d) * Math.min(1, d / 3) * 0.85;
    }
    g.gain.value = vol;
    if (pan && this.c.createStereoPanner) { const p = this.c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.out); } else g.connect(this.out);
    SOUNDS[name](this.c, g, this.c.currentTime + 0.005);
  }
}
