// Sounds, all made with the Web Audio API (no sound files, nothing copied from anywhere).
// With ?mute in the address the AudioContext is never created at all.
export class Audio {
  constructor(settings, muted) {
    this.settings = settings;
    this.muted = muted;
    this.ctx = null;
    this.engine = null;
    if (!muted) {
      const start = () => { this.init(); removeEventListener('pointerdown', start); removeEventListener('keydown', start); };
      addEventListener('pointerdown', start);
      addEventListener('keydown', start);
    }
  }

  init() {
    if (this.ctx || this.muted) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.vol();
    this.master.connect(this.ctx.destination);
  }

  vol() { return (this.settings.volume ?? 0.7) * (this.settings.sfx ?? 0.8); }
  setVolume() { if (this.master) this.master.gain.value = this.vol(); }

  tone(freq, dur, type = 'sine', gain = 0.25, when = 0, slide = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur, gain = 0.2, freq = 1200, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  }

  play(name) {
    if (!this.ctx) return;
    switch (name) {
      case 'click': this.tone(660, 0.06, 'triangle', 0.15); break;
      case 'pop': this.tone(520, 0.08, 'sine', 0.22, 0, 1.8); break;
      case 'ding': this.tone(1320, 0.25, 'sine', 0.22); this.tone(1760, 0.35, 'sine', 0.18, 0.08); break;
      case 'error': this.tone(180, 0.18, 'square', 0.12); this.tone(140, 0.2, 'square', 0.1, 0.09); break;
      case 'coin': [988, 1319, 1568].forEach((f, i) => this.tone(f, 0.16, 'square', 0.08, i * 0.06)); break;
      case 'pay': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.18, i * 0.09)); break;
      case 'oven': this.noise(0.25, 0.15, 500); this.tone(220, 0.15, 'sine', 0.12); break;
      case 'ready': this.tone(1046, 0.18, 'sine', 0.2); this.tone(1046, 0.18, 'sine', 0.2, 0.22); break;
      case 'burnt': this.tone(300, 0.4, 'sawtooth', 0.12, 0, 0.4); break;
      case 'fold': this.noise(0.09, 0.22, 2400); break;
      case 'sizzle': this.noise(0.35, 0.12, 3500); break;
      case 'unload': [0, 0.12, 0.24].forEach((w) => this.noise(0.12, 0.3, 300, w)); break;
      case 'door': this.tone(330, 0.12, 'triangle', 0.15); this.tone(440, 0.12, 'triangle', 0.12, 0.1); break;
      case 'vote': [660, 880, 660].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.15, i * 0.14)); break;
      case 'honk': this.tone(392, 0.25, 'square', 0.1); this.tone(494, 0.25, 'square', 0.08); break;
      case 'bump': this.noise(0.16, 0.4, 160); this.tone(90, 0.15, 'sine', 0.2); break;
      case 'chat': this.tone(880, 0.05, 'sine', 0.08); break;
    }
  }

  // Engine hum for the vehicle you drive. speed01 = 0..1, on = in a vehicle.
  setEngine(on, speed01, truck) {
    if (!this.ctx) return;
    if (on && !this.engine) {
      const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o2.type = 'square';
      f.type = 'lowpass'; f.frequency.value = 500;
      g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.master);
      o.start(); o2.start();
      this.engine = { o, o2, f, g };
    }
    if (!this.engine) return;
    const e = this.engine, t = this.ctx.currentTime;
    const base = truck ? 38 : 55;
    e.o.frequency.setTargetAtTime(base + speed01 * (truck ? 60 : 110), t, 0.1);
    e.o2.frequency.setTargetAtTime((base + speed01 * (truck ? 60 : 110)) * 0.5, t, 0.1);
    e.f.frequency.setTargetAtTime(350 + speed01 * 900, t, 0.1);
    e.g.gain.setTargetAtTime(on ? 0.05 + speed01 * 0.05 : 0, t, 0.15);
  }
}
