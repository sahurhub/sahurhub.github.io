// Gridline Karting - quality presets, automatic detection and the low-FPS fallback.
import { settings } from './settings.js';
import { Emitter } from './util.js';
import { FLAGS } from '../config.js';

export const PRESETS = {
  low: { name: 'low', scale: 0.62, maxDpr: 1, shadows: false, shadowSize: 0, antialias: false, lod: [8, 22], drawDist: 170, instDist: 95, particles: 0.35, rain: 500, post: false, mirror: false, skids: 350, envSize: 128, aiLod: true },
  medium: { name: 'medium', scale: 0.85, maxDpr: 1.25, shadows: true, shadowSize: 1024, antialias: false, lod: [12, 32], drawDist: 320, instDist: 160, particles: 0.7, rain: 1300, post: false, mirror: true, skids: 900, envSize: 256, aiLod: true },
  high: { name: 'high', scale: 1.0, maxDpr: 2, shadows: true, shadowSize: 2048, antialias: true, lod: [18, 45], drawDist: 700, instDist: 300, particles: 1, rain: 2600, post: true, mirror: true, skids: 1600, envSize: 512, aiLod: false },
};
const ORDER = ['low', 'medium', 'high'];

/** Guess a preset from the device: core count, memory and the graphics chip name. */
export function detectQuality() {
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
  } catch (e) { /* no info */ }
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const cros = /CrOS/.test(navigator.userAgent);
  const weakGpu = /Mali|PowerVR|Adreno [1-5]|SwiftShader|llvmpipe|Intel\(R\) (HD|UHD) Graphics( [1-6]\d{2})?\b|Intel\(R\) Graphics/i.test(gpu);
  const strongGpu = /NVIDIA|GeForce|RTX|Radeon RX|Apple M\d|Arc/i.test(gpu);
  let q = 'medium';
  if (cros || weakGpu || cores <= 4 || mem <= 4) q = 'low';
  if (strongGpu && cores >= 6 && !cros) q = 'high';
  return { quality: q, gpu, cores, mem };
}

class Quality extends Emitter {
  constructor() {
    super();
    this.detected = null;
    this.extraScale = 1;     // lowered by the fallback
    this.resolve();
    settings.on('change', (path) => { if (path === 'quality' || path === 'renderScale' || path === 'shadows' || path === '*') { this.extraScale = 1; this.resolve(); this.emit('change'); } });
  }
  resolve() {
    let q = FLAGS.quality && PRESETS[FLAGS.quality] ? FLAGS.quality : settings.get('quality');
    if (q === 'auto' || !PRESETS[q]) {
      if (!this.detected) this.detected = detectQuality();
      q = this.detected.quality;
    }
    this.name = q;
    this.p = { ...PRESETS[q] };
    const rs = settings.get('renderScale');
    if (rs) this.p.scale = rs;
    if (!settings.get('shadows')) this.p.shadows = false;
    this.p.scale *= this.extraScale;
  }
  /** Called by the FPS monitor when the game is too slow. Returns a short message or null. */
  stepDown() {
    if (this.p.scale > 0.55) {
      this.extraScale = Math.max(0.5 / (PRESETS[this.name].scale || 1), this.extraScale * 0.85);
      this.resolve(); this.emit('change');
      return 'Lowered the render scale to keep the game smooth';
    }
    const i = ORDER.indexOf(this.name);
    if (i > 0) {
      this.name = ORDER[i - 1];
      this.p = { ...PRESETS[this.name] };
      this.extraScale = 1;
      this.emit('change');
      return 'Switched to ' + this.name + ' quality to keep the game smooth';
    }
    return null;
  }
}
export const quality = new Quality();

/** Watches the frame rate; if it stays under ~30 for a while, steps the quality down. */
export class FpsMonitor extends Emitter {
  constructor() { super(); this.frames = 0; this.t = 0; this.fps = 60; this.bad = 0; this.grace = 6; }
  tick(dt) {
    this.frames++; this.t += dt;
    if (this.t >= 2) {
      this.fps = this.frames / this.t;
      this.frames = 0; this.t = 0;
      if (this.grace > 0) { this.grace -= 2; return; }
      if (document.hidden) return;
      if (this.fps < 28) this.bad++; else this.bad = Math.max(0, this.bad - 1);
      if (this.bad >= 3 && settings.get('autoFallback')) {
        this.bad = 0; this.grace = 6;
        const msg = quality.stepDown();
        if (msg) this.emit('fallback', msg);
      }
    }
  }
}
