// Sounds made in code with the Web Audio API (no sound files), so they are this game's own.
import * as S from './settings.js';

let ctx = null;
let master = null;
let noiseBuf = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = S.get('volume');
  master.connect(ctx.destination);
  // one second of white noise, reused for the wooden "clack" sounds
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

// Browsers only allow audio after a click/tap: unlock on the first one.
export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
}
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { once: false, passive: true }));

S.onChange((k, v) => { if (k === 'volume' && master) master.gain.value = v; });

function knock(t, { freq = 1700, q = 1.4, dur = 0.05, gain = 0.9, thump = 170, thumpGain = 0.55 } = {}) {
  // short filtered noise burst + low sine "thump" = a piece set down on wood
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.02);

  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(thump, t);
  o.frequency.exponentialRampToValueAtTime(thump * 0.6, t + dur * 1.6);
  const og = ctx.createGain();
  og.gain.setValueAtTime(thumpGain, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.8);
  o.connect(og).connect(master);
  o.start(t); o.stop(t + dur * 2);
}

function tone(t, freq, dur, { type = 'triangle', gain = 0.25, attack = 0.005 } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS = {
  move(t) { knock(t); },
  premove(t) { knock(t, { gain: 0.45, thumpGain: 0.25, freq: 2200 }); },
  capture(t) {
    knock(t, { freq: 1100, q: 1.1, dur: 0.07, gain: 1, thump: 120, thumpGain: 0.8 });
    knock(t + 0.035, { freq: 2400, q: 2, dur: 0.035, gain: 0.5, thump: 260, thumpGain: 0.2 });
  },
  castle(t) { knock(t); knock(t + 0.09, { freq: 1500 }); },
  check(t) { knock(t, { gain: 0.6 }); tone(t + 0.01, 880, 0.18, { gain: 0.16 }); tone(t + 0.07, 1318, 0.22, { gain: 0.14 }); },
  promote(t) { knock(t); [659, 831, 988].forEach((f, i) => tone(t + 0.05 + i * 0.06, f, 0.18, { gain: 0.13 })); },
  start(t) { tone(t, 523, 0.35, { gain: 0.12, type: 'sine' }); tone(t + 0.1, 784, 0.45, { gain: 0.12, type: 'sine' }); },
  end(t) { [784, 659, 523, 659].forEach((f, i) => tone(t + i * 0.11, f, 0.32, { gain: 0.12, type: 'sine' })); },
  win(t) { [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.09, f, 0.35, { gain: 0.12, type: 'sine' })); },
  lowtime(t) { tone(t, 1250, 0.06, { type: 'square', gain: 0.05 }); tone(t + 0.12, 1250, 0.06, { type: 'square', gain: 0.05 }); },
  illegal(t) { tone(t, 150, 0.12, { type: 'square', gain: 0.05 }); },
  notify(t) { tone(t, 740, 0.16, { gain: 0.12, type: 'sine' }); tone(t + 0.12, 988, 0.22, { gain: 0.12, type: 'sine' }); },
  correct(t) { tone(t, 660, 0.15, { gain: 0.12 }); tone(t + 0.1, 990, 0.25, { gain: 0.12 }); },
};

export function play(name) {
  if (!S.get('sound')) return;
  const c = ensure();
  if (!c || c.state !== 'running' || !SOUNDS[name]) return;
  SOUNDS[name](c.currentTime + 0.005);
}

// Pick the right sound for a chess.js move object.
export function forMove(m, { inCheck, premove } = {}) {
  if (inCheck) return play('check');
  if (m.promotion) return play('promote');
  if (m.flags && (m.flags.includes('k') || m.flags.includes('q'))) return play('castle');
  if (m.captured) return play('capture');
  play(premove ? 'premove' : 'move');
}
