// PROP PANIC - loading the models, the one shared cartoon material, and the small pictures made in code (floors, shadows, splats).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---- models are gzipped .glb files
export async function loadModel(url, onBytes = () => {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load ' + url);
  const parts = [], reader = res.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); onBytes(value.length); }
  let buf = new Uint8Array(await new Blob(parts).arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const gltf = await new GLTFLoader().parseAsync(buf.buffer, '');
  const out = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh) out[o.name] = o.geometry; });
  return out;
}

// ---- cartoon shading: light falls in 4 flat steps
const steps = new THREE.DataTexture(new Uint8Array([150, 200, 235, 255]), 4, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter;
steps.needsUpdate = true;

// Vertex colours carry everything. Their 4th value: 0 = plain, 0.5 = glows, 1 = takes the colour of this copy (paint).
export function cartoon(opts = {}) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps, ...opts });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <color_vertex>', `
        vColor = vec4(color.rgb, 1.0);
        vGlow = step(0.25, color.a) * step(color.a, 0.75);
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, step(0.75, color.a));
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, vGlow);\n#include <opaque_fragment>');
  };
  return m;
}

const colourCache = new Map();
export function colour(hex) { let c = colourCache.get(hex); if (!c) colourCache.set(hex, c = new THREE.Color(hex)); return c; }

// ---- pictures
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
function rng(seed) { let a = seed; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

// Floor patterns. They repeat in metres, and are near white because the floor's own colour comes from the model.
const FLOORS = {
  tile: [2, (g, w) => { const r = rng(3), n = w / 2; for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) { const v = 244 + (i ^ k ? 0 : 11) - r() * 4; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * n, k * n, n, n); } g.strokeStyle = 'rgba(70,60,110,.16)'; g.lineWidth = w / 90; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * n, 0); g.lineTo(i * n, w); g.moveTo(0, i * n); g.lineTo(w, i * n); g.stroke(); } }],
  smalltile: [1.6, (g, w) => { const r = rng(5), n = w / 4; for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) { const v = 246 + r() * 9; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * n, k * n, n, n); } g.strokeStyle = 'rgba(70,60,110,.2)'; g.lineWidth = w / 80; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * n, 0); g.lineTo(i * n, w); g.moveTo(0, i * n); g.lineTo(w, i * n); g.stroke(); } }],
  carpet: [1.2, (g, w) => { const r = rng(7); g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, w); for (let i = 0; i < 5200; i++) { const v = 205 + r() * 50; g.fillStyle = `rgba(${v},${v},${v},.7)`; g.fillRect(r() * w, r() * w, w / 100, w / 60); } }],
  wood: [2.4, (g, w) => { const r = rng(9), n = w / 8; for (let i = 0; i < 8; i++) { let y = -r() * w * 0.5; while (y < w) { const l = w * (0.35 + r() * 0.3), v = 228 + r() * 27; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(i * n, y, n, l); g.fillStyle = 'rgba(80,40,20,.28)'; g.fillRect(i * n, y, n, w / 170); y += l; } g.fillStyle = 'rgba(80,40,20,.28)'; g.fillRect(i * n, 0, w / 170, w); } }],
  concrete: [3, (g, w) => { const r = rng(11); g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, w); for (let i = 0; i < 900; i++) { const v = 215 + r() * 40; g.fillStyle = `rgba(${v},${v},${v},.5)`; g.beginPath(); g.arc(r() * w, r() * w, r() * w / 60, 0, 7); g.fill(); } g.strokeStyle = 'rgba(70,60,110,.16)'; g.lineWidth = w / 130; g.strokeRect(0, 0, w, w); }],
  asphalt: [2, (g, w) => { const r = rng(13); g.fillStyle = '#eeeeee'; g.fillRect(0, 0, w, w); for (let i = 0; i < 2600; i++) { const v = 185 + r() * 70; g.fillStyle = `rgba(${v},${v},${v},.8)`; const s = w / 200 + r() * w / 120; g.fillRect(r() * w, r() * w, s, s); } }],
};
const floorMats = {};
export function floorMaterial(kind, aniso) {
  if (!floorMats[kind]) {
    const t = new THREE.CanvasTexture(canvas(256, 256, FLOORS[kind][1]));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    floorMats[kind] = cartoon({ map: t });
  }
  return floorMats[kind];
}
export function floorUVs(geo, kind) {
  const p = geo.attributes.position, s = FLOORS[kind][0], uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / s; uv[i * 2 + 1] = p.getZ(i) / s; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// soft dark patch where something touches the floor
export function shadowTexture() {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = Math.abs(x + 0.5 - n / 2) / (n / 2), b = Math.abs(y + 0.5 - n / 2) / (n / 2);
    const q = Math.pow(Math.pow(a, 3.2) + Math.pow(b, 3.2), 1 / 3.2), v = Math.max(0, Math.min(1, (1 - q) / 0.42));
    d.set([30, 22, 80, Math.round(255 * v * v * (3 - 2 * v))], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(d, n, n); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// white jelly splat, coloured per copy
export function splatTexture() {
  const c = canvas(128, 128, (g) => {
    const r = rng(21);
    g.translate(64, 64);
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2, q = 30 + Math.sin(a * 3 + 1) * 5 + Math.sin(a * 7) * 6; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
    g.fill();
    for (let i = 0; i < 9; i++) { const a = r() * 7, q = 40 + r() * 16; g.beginPath(); g.arc(Math.cos(a) * q, Math.sin(a) * q, 2.5 + r() * 4.5, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(0,0,40,.16)'; g.beginPath(); g.arc(5, 9, 33, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(-3, -2, 25, 0, 7); g.fill();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function labelTexture(text, hex) {
  const c = canvas(256, 64, (g) => {
    g.font = '800 34px Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 9; g.strokeStyle = '#2b2560'; g.strokeText(text, 128, 33, 240); g.fillStyle = hex; g.fillText(text, 128, 33, 240);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
