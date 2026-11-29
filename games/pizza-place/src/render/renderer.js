// Renderer: WebGL setup, quality presets, lights and the cheap day/night cycle.
// Chromebook rules: pixel ratio is capped at 1 (then scaled down further on Low / Auto), no shadows unless
// the player picks High, simple Lambert lighting from one hemisphere light + one sun.
import * as THREE from 'three';
import { T } from '../../shared/data.js';

export const QUALITY = {
  low:    { scale: 0.6,  view: 120, trees: 0.45, clouds: false, shadows: false },
  medium: { scale: 0.85, view: 175, trees: 0.75, clouds: true,  shadows: false },
  high:   { scale: 1.0,  view: 260, trees: 1.0,  clouds: true,  shadows: true },
};

// Sky keyframes over one day (0 = midnight, 0.5 = noon).
const KEYS = [
  { t: 0.00, sky: 0x0d1733, hs: 0x31457a, hg: 0x141a24, hi: 0.62, sc: 0x9fb2ff, si: 0.25 },
  { t: 0.20, sky: 0x2a2f5c, hs: 0x51517e, hg: 0x2a2420, hi: 0.7,  sc: 0xffa070, si: 0.25 },
  { t: 0.26, sky: 0xf2a774, hs: 0xffcf9e, hg: 0x5a4a30, hi: 0.85, sc: 0xffb47a, si: 0.7 },
  { t: 0.34, sky: 0x8fd2ff, hs: 0xe4f4ff, hg: 0x5f7040, hi: 1.0,  sc: 0xfff0d2, si: 1.05 },
  { t: 0.50, sky: 0x78c6ff, hs: 0xeaf6ff, hg: 0x62743f, hi: 1.05, sc: 0xffffff, si: 1.2 },
  { t: 0.68, sky: 0x86c9f5, hs: 0xe4f1ff, hg: 0x5f7040, hi: 1.0,  sc: 0xfff2da, si: 1.05 },
  { t: 0.76, sky: 0xf3925f, hs: 0xffc49a, hg: 0x5a4430, hi: 0.85, sc: 0xff9a5c, si: 0.65 },
  { t: 0.82, sky: 0x33305e, hs: 0x55507e, hg: 0x2a2420, hi: 0.7,  sc: 0xb0a0ff, si: 0.3 },
  { t: 1.00, sky: 0x0d1733, hs: 0x31457a, hg: 0x141a24, hi: 0.62, sc: 0x9fb2ff, si: 0.25 },
];
const _a = new THREE.Color(), _b = new THREE.Color();
function lerpHex(out, h1, h2, f) { _a.setHex(h1); _b.setHex(h2); return out.copy(_a).lerp(_b, f); }

export class Renderer {
  constructor(container, settings) {
    this.settings = settings;
    this.r = new THREE.WebGLRenderer({ antialias: settings.quality === 'high', powerPreference: 'high-performance', stencil: false });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.15, 400);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x556644, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.position.set(30, 60, 20);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(0x8fd2ff, 60, 170);
    this.scene.background = new THREE.Color(0x8fd2ff);
    this.night = 0;
    this.dayFrac = 0.3;
    this.glowMats = [];          // materials that light up at night (windows, lamps)
    this.scale = 1;
    this.applyQuality(settings.quality);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  get preset() { return QUALITY[this.settings.quality === 'auto' ? 'medium' : this.settings.quality] || QUALITY.medium; }

  applyQuality(q) {
    const p = QUALITY[q === 'auto' ? 'medium' : q] || QUALITY.medium;
    this.scale = q === 'auto' ? (this.scale || 0.85) : p.scale;
    this.setScale(this.scale);
    const view = this.settings.view || p.view;
    this.camera.far = view + 40;
    this.camera.updateProjectionMatrix();
    this.scene.fog.near = view * 0.45; this.scene.fog.far = view;
    const shadows = p.shadows && this.settings.shadows !== false;
    this.r.shadowMap.enabled = shadows;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.sun.castShadow = shadows;
    if (shadows) {
      const s = this.sun.shadow;
      s.mapSize.set(1024, 1024);
      Object.assign(s.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 140 });
      s.camera.updateProjectionMatrix();
      s.bias = -0.0008;
    }
  }

  setScale(s) {
    this.scale = Math.max(0.45, Math.min(1, s));
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * this.scale);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // time = sim seconds. Day starts in the morning.
  updateDay(time, focus) {
    const f = ((time / T.dayLength) + 0.3) % 1;
    this.dayFrac = f;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].t < f) i++;
    const A = KEYS[i], B = KEYS[i + 1];
    const k = Math.min(1, Math.max(0, (f - A.t) / (B.t - A.t)));
    lerpHex(this.scene.background, A.sky, B.sky, k);
    this.scene.fog.color.copy(this.scene.background);
    lerpHex(this.hemi.color, A.hs, B.hs, k);
    lerpHex(this.hemi.groundColor, A.hg, B.hg, k);
    this.hemi.intensity = A.hi + (B.hi - A.hi) * k;
    lerpHex(this.sun.color, A.sc, B.sc, k);
    this.sun.intensity = A.si + (B.si - A.si) * k;
    // sun (or moon) direction
    const ang = (f - 0.25) * Math.PI * 2;
    const up = Math.sin(ang);
    const dir = up > -0.1 ? 1 : -1;
    this.sun.position.set(focus.x + Math.cos(ang) * 50 * dir, focus.y + Math.max(18, Math.abs(up) * 70), focus.z + 25);
    this.sun.target.position.set(focus.x, focus.y, focus.z);
    // night amount (0 day .. 1 night) for glowing windows and lamps
    const night = f < 0.24 ? 1 : f < 0.32 ? 1 - (f - 0.24) / 0.08 : f < 0.74 ? 0 : f < 0.82 ? (f - 0.74) / 0.08 : 1;
    if (Math.abs(night - this.night) > 0.01) {
      this.night = night;
      for (const m of this.glowMats) {
        const day = m.userData.day, nightC = m.userData.night;
        m.color.copy(day).lerp(nightC, night);
      }
    }
  }

  // A material that is dim by day and glows at night.
  glowMaterial(dayHex, nightHex, opts = {}) {
    const m = new THREE.MeshBasicMaterial({ vertexColors: !!opts.vertexColors, ...opts.extra });
    m.userData.day = new THREE.Color(dayHex);
    m.userData.night = new THREE.Color(nightHex);
    m.color.copy(m.userData.day);
    this.glowMats.push(m);
    return m;
  }

  render() { this.r.render(this.scene, this.camera); }
}
