// SKIDFIRE - loading models and pictures, and the small pictures that are drawn in code (signs, flashes, bullet holes).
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

export async function loadTexture(url, opts = {}) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = opts.aniso || 1; }
  if (opts.light) { t.channel = 1; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}

const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };

// ---- painted signs. The places match SHEET in tools/blender/build_map.py.
export function signTexture(aniso) {
  const c = canvas(1024, 1024, (g) => {
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const F = (s) => `italic 900 ${s}px "Barlow Condensed", Impact, "Arial Narrow", sans-serif`;
    g.font = F(136);
    for (let i = 0; i < 8; i++) g.fillText(String(i + 1), i * 128 + 60, 70);
    g.beginPath(); g.moveTo(64, 136); g.lineTo(118, 216); g.lineTo(86, 216); g.lineTo(86, 376); g.lineTo(42, 376); g.lineTo(42, 216); g.lineTo(10, 216); g.fill();
    g.save(); g.beginPath(); g.rect(130, 130, 508, 60); g.clip(); for (let x = 100; x < 700; x += 52) { g.beginPath(); g.moveTo(x, 192); g.lineTo(x + 26, 192); g.lineTo(x + 66, 128); g.lineTo(x + 40, 128); g.fill(); } g.restore();
    g.font = F(112); g.fillText('SPILLWAY WORKS', 128 + 352, 260, 690);
    g.font = F(104); g.fillText('PUMP HOUSE', 128 + 256, 388, 500);
    g.font = F(100); g.fillText('LOW: SLIDE', 256, 516, 500);
    // worn paint
    g.globalCompositeOperation = 'destination-out';
    let a = 5; const r = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
    for (let i = 0; i < 5200; i++) { g.globalAlpha = 0.25 + r() * 0.5; const s = 0.6 + r() * r() * 5; g.fillRect(r() * 1024, r() * 600, s, s * (0.5 + r())); }
    for (let i = 0; i < 90; i++) { g.globalAlpha = 0.3; g.fillRect(r() * 1024, r() * 600, 10 + r() * 60, 0.8); }
    // Dry Dock: the two site letters in a frame, and the place names (worn on their own, so Spillway stays the same)
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    for (const [L, x] of [['A', 100], ['B', 300]]) { g.lineWidth = 12; g.strokeStyle = '#fff'; g.strokeRect(x - 88, 612, 176, 176); g.font = F(188); g.fillText(L, x - 4, 708); }
    g.font = F(104); g.fillText('DRY DOCK 4', 712, 660, 600);
    g.font = F(88); g.fillText('GATEHOUSE', 600, 764, 380);
    g.fillText('BOAT SHED', 256, 872, 490); g.fillText('LOADING QUAY', 768, 872, 490);
    g.globalCompositeOperation = 'destination-out'; a = 11;
    for (let i = 0; i < 4400; i++) { g.globalAlpha = 0.25 + r() * 0.5; const s = 0.6 + r() * r() * 5; g.fillRect(r() * 1024, 600 + r() * 424, s, s * (0.5 + r())); }
    for (let i = 0; i < 70; i++) { g.globalAlpha = 0.3; g.fillRect(r() * 1024, 600 + r() * 424, 10 + r() * 60, 0.8); }
  });
  const t = tex(c); t.flipY = false; t.anisotropy = aniso;
  return t;
}

export function flashTexture() {
  return tex(canvas(128, 128, (g) => {
    g.translate(64, 64);
    let q = g.createRadialGradient(0, 0, 0, 0, 0, 60); q.addColorStop(0, 'rgba(255,250,225,1)'); q.addColorStop(0.18, 'rgba(255,214,130,.95)'); q.addColorStop(0.45, 'rgba(255,140,40,.35)'); q.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = q; g.fillRect(-64, -64, 128, 128);
    g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,220,150,.9)';
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.3, l = i % 2 ? 62 : 46; g.beginPath(); g.moveTo(Math.cos(a + 1.5) * 8, Math.sin(a + 1.5) * 8); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.lineTo(Math.cos(a - 1.5) * 8, Math.sin(a - 1.5) * 8); g.fill(); }
  }));
}

export function puffTexture() {
  return tex(canvas(64, 64, (g) => {
    let a = 9; const r = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
    for (let i = 0; i < 22; i++) { const an = r() * 6.283, d = r() * 16, x = 32 + Math.cos(an) * d, y = 32 + Math.sin(an) * d, s = 7 + r() * 8, q = g.createRadialGradient(x, y, 0, x, y, s); q.addColorStop(0, 'rgba(255,255,255,.22)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); }
  }));
}

// four kinds side by side: concrete, metal, wood, and the scratch of a knife
export function holeTexture() {
  return tex(canvas(256, 64, (g) => {
    let a = 3; const r = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
    const blob = (x, rad, n, col, j) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= n; i++) { const an = i / n * 6.283, q = rad * (1 - j + r() * j * 2); g.lineTo(x + Math.cos(an) * q, 32 + Math.sin(an) * q); } g.fill(); };
    blob(32, 24, 15, 'rgba(150,141,126,.75)', 0.25); blob(32, 17, 13, 'rgba(78,72,64,.92)', 0.2); blob(32, 10.5, 12, 'rgba(14,13,12,1)', 0.18);
    blob(96, 17, 18, 'rgba(190,196,200,.95)', 0.08); blob(96, 12.5, 16, 'rgba(60,62,64,1)', 0.06); blob(96, 10, 16, 'rgba(10,10,11,1)', 0.06);
    blob(160, 19, 11, 'rgba(206,164,108,.9)', 0.4); blob(160, 11, 12, 'rgba(28,18,11,1)', 0.22);
    for (const [w, c, o] of [[3.4, 'rgba(190,184,172,.8)', 1.6], [2, 'rgba(22,20,18,.95)', 0]]) { g.fillStyle = c; g.beginPath(); g.moveTo(198, 40 + o); g.quadraticCurveTo(224, 28 + o - w, 250, 27 + o); g.quadraticCurveTo(224, 28 + o + w, 198, 40 + o); g.fill(); }
    g.strokeStyle = 'rgba(30,28,26,.45)'; g.lineWidth = 1; for (let i = 0; i < 5; i++) { const an = r() * 6.283; g.beginPath(); g.moveTo(32 + Math.cos(an) * 8, 32 + Math.sin(an) * 8); g.lineTo(32 + Math.cos(an + 0.2) * 25, 32 + Math.sin(an + 0.2) * 25); g.stroke(); }
  }));
}

export function shadowTexture() {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2), v = Math.max(0, 1 - q); d.set([12, 13, 16, Math.round(255 * v * v * (3 - 2 * v))], (y * n + x) * 4); }
  const t = new THREE.DataTexture(d, n, n); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---- the sky picture covers the upper half of the world and a little below the horizon
export function skyDome(texture, below) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false, uniforms: { t: { value: texture }, b: { value: below } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); }',
    // u follows the same formula as Blender's sky, so the painted sun and the baked shadows agree
    fragmentShader: `varying vec3 d; uniform sampler2D t; uniform float b;
      void main(){ vec3 n = normalize(d); float u = atan(n.z, n.x) / 6.2831853 + 0.5, v = asin(clamp(n.y, -1.0, 1.0)) / 3.14159265 + 0.5;
        float w = clamp((v - 0.5 + b) / (0.5 + b), 0.004, 0.996);
        gl_FragColor = textureLod(t, vec2(u, 1.0 - w), 0.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}
