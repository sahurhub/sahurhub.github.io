// Gridline Karting - all sound is made live with the Web Audio API (nothing recorded, nothing licensed):
//   engines: two-stroke petrol buzz (GL-125 Sprint), electric motor whine (GL-E Arena),
//            four-stroke thump (GL-X Crossover); the player's kart plus the three nearest others;
//   tyre squeal, kerb rumble, grass / gravel crunch, bumper and barrier hits;
//   ambience: open air (wind, birds, distant crowd) or a hall (hum, echo) - blended on the hybrid track;
//   crowd cheers, start beeps, and PA announcements (speech synthesis, optional).
// With ?mute nothing is created at all.
import { FLAGS } from '../config.js';
import { settings } from '../core/settings.js';
import { clamp } from '../core/util.js';

function noiseBuffer(ctx, secs = 2, pink = false) {
  const b = ctx.createBuffer(1, ctx.sampleRate * secs, ctx.sampleRate);
  const d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (pink) { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; } else d[i] = w;
  }
  return b;
}

function impulse(ctx, secs, decay) {
  const len = ctx.sampleRate * secs;
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return b;
}

/** A pulse-ish periodic wave with the given harmonic falloff (engine character). */
function wave(ctx, harmonics) {
  const real = new Float32Array(harmonics.length + 1), imag = new Float32Array(harmonics.length + 1);
  harmonics.forEach((h, i) => { imag[i + 1] = h; });
  return ctx.createPeriodicWave(real, imag);
}

class EngineVoice {
  constructor(a, kind, out, panned) {
    const ctx = a.ctx;
    this.kind = kind;
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    if (panned) {
      this.pan = ctx.createPanner();
      this.pan.panningModel = 'equalpower'; this.pan.distanceModel = 'inverse'; this.pan.refDistance = 4; this.pan.rolloffFactor = 1.3;
      this.out.connect(this.pan); this.pan.connect(out);
    } else this.out.connect(out);
    this.oscs = [];
    const mk = (type, gain, pw) => {
      const o = ctx.createOscillator();
      if (pw) o.setPeriodicWave(pw); else o.type = type;
      const g = ctx.createGain(); g.gain.value = gain;
      o.connect(g); o.start();
      this.oscs.push({ o, g });
      return { o, g };
    };
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 2.5;
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * (kind === 'twostroke' ? 3.2 : 1.8)); }
    this.shaper.curve = curve;
    this.shaper.connect(this.filter); this.filter.connect(this.out);
    if (kind === 'twostroke') {
      this.a = mk(null, 0.55, wave(ctx, [1, 0.85, 0.7, 0.62, 0.5, 0.42, 0.36, 0.3, 0.24, 0.2, 0.16, 0.12]));
      this.b = mk('sawtooth', 0.22);
      this.c = mk('square', 0.12);
    } else if (kind === 'fourstroke') {
      this.a = mk(null, 0.7, wave(ctx, [1, 0.95, 0.5, 0.7, 0.3, 0.45, 0.2, 0.25, 0.12]));
      this.b = mk('triangle', 0.35);
      this.c = mk('square', 0.08);
    } else {
      this.a = mk('sine', 0.38);
      this.b = mk('triangle', 0.16);
      this.c = mk('sine', 0.08);
    }
    for (const x of this.oscs) x.g.connect(this.shaper);
    // noise (intake / exhaust rasp, or motor hiss)
    const n = ctx.createBufferSource(); n.buffer = a.noise; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.Q.value = 1.2;
    const ng = ctx.createGain(); ng.gain.value = 0;
    n.connect(nf); nf.connect(ng); ng.connect(this.filter); n.start();
    this.noise = { n, nf, ng };
  }

  /** rpm, load 0..1 (throttle), level 0..1 */
  set(rpm, load, level, t) {
    const k = this.kind, tc = 0.03;
    let f;
    if (k === 'twostroke') {
      f = rpm / 60;                              // fires every turn
      this.a.o.frequency.setTargetAtTime(f, t, tc);
      this.b.o.frequency.setTargetAtTime(f * 2.01, t, tc);
      this.c.o.frequency.setTargetAtTime(f * 0.5, t, tc);
      this.filter.frequency.setTargetAtTime(900 + f * 9 + load * 2600, t, 0.05);
      this.noise.nf.frequency.setTargetAtTime(1400 + f * 6, t, 0.05);
      this.noise.ng.gain.setTargetAtTime(0.06 + load * 0.16, t, 0.05);
    } else if (k === 'fourstroke') {
      f = rpm / 120;                             // fires every second turn
      this.a.o.frequency.setTargetAtTime(f, t, tc);
      this.b.o.frequency.setTargetAtTime(f * 2, t, tc);
      this.c.o.frequency.setTargetAtTime(f * 4, t, tc);
      this.filter.frequency.setTargetAtTime(260 + f * 10 + load * 900, t, 0.05);
      this.noise.nf.frequency.setTargetAtTime(500 + f * 4, t, 0.05);
      this.noise.ng.gain.setTargetAtTime(0.03 + load * 0.08, t, 0.05);
    } else {
      f = rpm / 60 * 4;                          // motor poles: a high whine
      this.a.o.frequency.setTargetAtTime(f, t, tc);
      this.b.o.frequency.setTargetAtTime(f * 1.5, t, tc);
      this.c.o.frequency.setTargetAtTime(f * 3.02, t, tc);
      this.filter.frequency.setTargetAtTime(1800 + f * 1.2, t, 0.05);
      this.noise.nf.frequency.setTargetAtTime(3000 + f, t, 0.05);
      this.noise.ng.gain.setTargetAtTime(0.02 + load * 0.04, t, 0.05);
    }
    const base = k === 'electric' ? 0.12 + load * 0.16 : 0.22 + load * 0.3;
    this.out.gain.setTargetAtTime(base * level, t, 0.05);
  }

  position(x, y, z, t) { if (this.pan) { this.pan.positionX.setTargetAtTime(x, t, 0.05); this.pan.positionY.setTargetAtTime(y, t, 0.05); this.pan.positionZ.setTargetAtTime(z, t, 0.05); } }

  stop() {
    for (const x of this.oscs) { try { x.o.stop(); } catch (e) { /* */ } }
    try { this.noise.n.stop(); } catch (e) { /* */ }
    this.out.disconnect();
  }
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = !FLAGS.mute;
    this.voices = [];
    this.lastPA = 0;
  }

  /** Create the audio graph on the first click / key press (browsers require a gesture). */
  unlock() {
    if (!this.enabled || this.ctx) { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { this.enabled = false; return; }
    const ctx = this.ctx = new Ctx();
    this.noise = noiseBuffer(ctx, 2, false);
    this.pink = noiseBuffer(ctx, 3, true);
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.engineBus = ctx.createGain(); this.fxBus = ctx.createGain(); this.ambBus = ctx.createGain();
    // dry / reverb split for indoor echo
    this.dry = ctx.createGain(); this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.verb = ctx.createConvolver(); this.verb.buffer = impulse(ctx, 2.2, 2.6);
    for (const b of [this.engineBus, this.fxBus]) { b.connect(this.dry); b.connect(this.verb); }
    this.verb.connect(this.wet);
    this.dry.connect(this.master); this.wet.connect(this.master);
    this.ambBus.connect(this.master);
    // tyre squeal, kerb rumble, soft-ground crunch (player)
    const loop = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const sq = loop(this.noise);
    this.squealF = ctx.createBiquadFilter(); this.squealF.type = 'bandpass'; this.squealF.frequency.value = 1500; this.squealF.Q.value = 9;
    this.squealG = ctx.createGain(); this.squealG.gain.value = 0;
    sq.connect(this.squealF); this.squealF.connect(this.squealG); this.squealG.connect(this.fxBus);
    this.rumbleO = ctx.createOscillator(); this.rumbleO.type = 'square'; this.rumbleO.frequency.value = 30; this.rumbleO.start();
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 220;
    this.rumbleG = ctx.createGain(); this.rumbleG.gain.value = 0;
    this.rumbleO.connect(rf); rf.connect(this.rumbleG); this.rumbleG.connect(this.fxBus);
    const cr = loop(this.noise);
    this.crunchF = ctx.createBiquadFilter(); this.crunchF.type = 'lowpass'; this.crunchF.frequency.value = 700;
    this.crunchG = ctx.createGain(); this.crunchG.gain.value = 0;
    cr.connect(this.crunchF); this.crunchF.connect(this.crunchG); this.crunchG.connect(this.fxBus);
    // wind (speed), rain
    const wn = loop(this.pink);
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 500;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    wn.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.fxBus);
    const rn = loop(this.noise);
    this.rainF = ctx.createBiquadFilter(); this.rainF.type = 'highpass'; this.rainF.frequency.value = 2500;
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
    rn.connect(this.rainF); this.rainF.connect(this.rainG); this.rainG.connect(this.ambBus);
    // ambience: outdoor (wind + crowd murmur), indoor (hum)
    const am = loop(this.pink);
    this.outF = ctx.createBiquadFilter(); this.outF.type = 'bandpass'; this.outF.frequency.value = 420; this.outF.Q.value = 0.6;
    this.outG = ctx.createGain(); this.outG.gain.value = 0;
    am.connect(this.outF); this.outF.connect(this.outG); this.outG.connect(this.ambBus);
    this.hum = ctx.createOscillator(); this.hum.frequency.value = 100; this.hum.start();
    this.humG = ctx.createGain(); this.humG.gain.value = 0;
    this.hum.connect(this.humG); this.humG.connect(this.ambBus);
    this.applyVolumes();
    settings.on('change', (p) => { if (p.startsWith('volume') || p === '*') this.applyVolumes(); });
  }

  applyVolumes() {
    if (!this.ctx) return;
    const v = settings.get('volume');
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, t, 0.05);
    this.engineBus.gain.setTargetAtTime(v.engine, t, 0.05);
    this.fxBus.gain.setTargetAtTime(v.effects, t, 0.05);
    this.ambBus.gain.setTargetAtTime(v.ambience, t, 0.05);
  }

  /** Start sounds for a session (kart type decides the engine). */
  startSession(session) {
    if (!this.ctx) return;
    this.stopSession();
    this.session = session;
    const kind = session.karts[0] ? session.karts[0].phys ? session.karts[0].phys.def.sound : 'twostroke' : 'twostroke';
    this.kind = (session.player && session.player.phys) ? session.player.phys.def.sound : kind;
    this.player = new EngineVoice(this, this.kind, this.engineBus, false);
    this.voices = [0, 1, 2].map(() => new EngineVoice(this, this.kind, this.engineBus, true));
    this.indoor = 0;
    session.on('impact', (dv) => this.hit(dv));
    session.on('light', (n) => this.beep(n > 0 ? 660 : 0, 0.14));
    session.on('go', () => { this.beep(990, 0.4); this.cheer(0.8); this.pa('And they are away!'); });
    session.on('lap', (ev) => { if (ev.best) this.beep(1320, 0.12); });
    session.on('finish', () => { this.cheer(1.4); this.pa('The chequered flag is out.'); });
    session.on('chequered', (k) => { if (!k.isPlayer) this.pa(k.name + ' takes the win.'); });
    if (session.isRace) setTimeout(() => this.pa('Welcome to ' + session.layout.name + '. Drivers, the race will start shortly.'), 600);
  }

  stopSession() {
    if (this.player) this.player.stop();
    for (const v of this.voices) v.stop();
    this.player = null; this.voices = [];
    if (this.ctx) { const t = this.ctx.currentTime; for (const g of [this.squealG, this.rumbleG, this.crunchG, this.windG, this.rainG, this.outG, this.humG]) g.gain.setTargetAtTime(0, t, 0.1); }
    this.session = null;
  }

  update(dt) {
    const s = this.session;
    if (!this.ctx || !s || !this.player) return;
    const t = this.ctx.currentTime;
    const me = s.player;
    const cam = s.cameras.camera;
    // listener at the camera
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.setTargetAtTime(cam.position.x, t, 0.05); L.positionY.setTargetAtTime(cam.position.y, t, 0.05); L.positionZ.setTargetAtTime(cam.position.z, t, 0.05);
      const f = cam.getWorldDirection(this._fw || (this._fw = cam.position.clone()));
      L.forwardX.setTargetAtTime(f.x, t, 0.05); L.forwardY.setTargetAtTime(f.y, t, 0.05); L.forwardZ.setTargetAtTime(f.z, t, 0.05);
      L.upX.setTargetAtTime(0, t, 0.05); L.upY.setTargetAtTime(1, t, 0.05); L.upZ.setTargetAtTime(0, t, 0.05);
    }
    const paused = s.paused ? 0 : 1;
    if (me && me.phys) {
      const kp = me.phys;
      this.player.set(Math.max(kp.rpm, kp.def.engine.idle || 600), kp.throttle, paused, t);
      const slide = me.slide || 0;
      this.squealG.gain.setTargetAtTime(paused * clamp(slide * 0.22, 0, 0.22) * (s.weather.wetness > 0.4 ? 0.3 : 1), t, 0.04);
      this.squealF.frequency.setTargetAtTime(1100 + kp.speed * 30 + (me.surface === 'resin' ? 700 : 0), t, 0.05);
      const soft = me.surface === 'grass' || me.surface === 'gravel';
      this.crunchG.gain.setTargetAtTime(paused * (soft ? clamp(kp.speed / 12, 0, 1) * 0.35 : 0), t, 0.05);
      this.rumbleG.gain.setTargetAtTime(paused * (me.surface === 'kerb' || me.rumble > 0.5 ? clamp(kp.speed / 10, 0, 1) * 0.35 : 0), t, 0.03);
      this.rumbleO.frequency.setTargetAtTime(clamp(kp.speed * 1.0, 8, 60), t, 0.05);
      this.windG.gain.setTargetAtTime(paused * clamp((kp.speed - 6) / 25, 0, 1) * 0.18, t, 0.1);
      this.windF.frequency.setTargetAtTime(300 + kp.speed * 25, t, 0.1);
      // indoor <-> outdoor
      const here = s.indoorTrack ? 1 : (s.geom.indoor.length && s.geom.isIndoor(kp.x, kp.z) ? 1 : 0);
      this.indoor += (here - this.indoor) * Math.min(1, dt * 2.2);
    }
    this.wet.gain.setTargetAtTime(this.indoor * 0.45, t, 0.1);
    this.dry.gain.setTargetAtTime(1 - this.indoor * 0.2, t, 0.1);
    this.outG.gain.setTargetAtTime(paused * (1 - this.indoor) * 0.05, t, 0.3);
    this.humG.gain.setTargetAtTime(paused * this.indoor * 0.012, t, 0.3);
    this.rainG.gain.setTargetAtTime(paused * s.weather.rain * (1 - this.indoor * 0.85) * 0.16, t, 0.3);
    // three nearest other karts
    const others = s.karts.filter((k) => k !== me).map((k) => {
      const p = k.visual.group.position;
      return { k, d: Math.hypot(p.x - cam.position.x, p.z - cam.position.z) };
    }).sort((a, b) => a.d - b.d).slice(0, 3);
    this.voices.forEach((v, i) => {
      const o = others[i];
      if (!o || o.d > 70) { v.set(1000, 0, 0, t); return; }
      const k = o.k, p = k.visual.group.position;
      const rpm = k.phys ? Math.max(k.phys.rpm, 1500) : (k.netState && k.netState.rpm) || 4000;
      const thr = k.phys ? k.phys.throttle : 0.6;
      v.set(rpm, thr, paused * 0.8, t);
      v.position(p.x, p.y + 0.4, p.z, t);
    });
  }

  hit(dv) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400 + dv * 120;
    const g = ctx.createGain(); g.gain.setValueAtTime(clamp(dv / 8, 0.1, 1) * 0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    s.connect(f); f.connect(g); g.connect(this.fxBus); s.start(t); s.stop(t + 0.3);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
    const og = ctx.createGain(); og.gain.setValueAtTime(clamp(dv / 10, 0.05, 0.8), t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(og); og.connect(this.fxBus); o.start(t); o.stop(t + 0.25);
  }

  beep(freq, len) {
    if (!this.ctx || !freq) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.setTargetAtTime(0, t + len, 0.03);
    o.connect(g); g.connect(this.fxBus); o.start(t); o.stop(t + len + 0.2);
  }

  cheer(len) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.pink; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.4); g.gain.linearRampToValueAtTime(0, t + len + 1.2);
    s.connect(f); f.connect(g); g.connect(this.ambBus); s.start(t); s.stop(t + len + 1.4);
  }

  /** PA announcement: a two-tone chime, then speech (if the browser has a voice and it is on). */
  pa(text) {
    if (!this.ctx || !settings.get('pa')) return;
    const now = performance.now();
    if (now - this.lastPA < 2500) return;
    this.lastPA = now;
    this.beep(784, 0.18); setTimeout(() => this.beep(587, 0.24), 220);
    if (!('speechSynthesis' in window)) return;
    setTimeout(() => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1.02; u.pitch = 0.9;
        u.volume = clamp(settings.get('volume.pa') * settings.get('volume.master'), 0, 1);
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      } catch (e) { /* no voice */ }
    }, 520);
  }

  menuClick() { this.beep(1200, 0.03); }
}
