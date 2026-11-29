// Loads the Blender models (assets/models/pp_models.glb) and the Poly Haven textures.
// Each model in the GLB is one vertex-coloured mesh; we keep just its geometry and draw it with our own
// shared materials (merged into static meshes, or instanced), so models cost almost no extra draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = 'assets/models/pp_models.glb?v=1';
const TEXTURES = {
  brick: { url: 'assets/textures/brick.jpg', size: 1.4 },       // metres covered by one repeat
  woodfloor: { url: 'assets/textures/woodfloor.jpg', size: 1.94 },
  asphalt: { url: 'assets/textures/asphalt.jpg', size: 4.0 },
  grass: { url: 'assets/textures/grass.jpg', size: 3.0 },
  roof: { url: 'assets/textures/roof.jpg', size: 2.0 },
  concrete: { url: 'assets/textures/concrete.jpg', size: 1.8 },
};

export const Assets = {
  geos: {},
  tex: {},
  ok: false,

  async load(onProgress = () => {}) {
    let done = 0;
    const total = 1 + Object.keys(TEXTURES).length;
    const tick = () => onProgress(++done / total);
    const texLoader = new THREE.TextureLoader();
    const texJobs = Object.entries(TEXTURES).map(([k, t]) => texLoader.loadAsync(t.url).then((tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.userData.size = t.size;
      this.tex[k] = tex; tick();
    }).catch((e) => { console.warn('texture failed', k, e); tick(); }));
    const glb = new GLTFLoader().loadAsync(MODEL_URL).then((g) => {
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry;
        if (!geo.attributes.color) console.warn('model without colours', o.name);
        geo.computeBoundingBox();
        this.geos[o.name] = geo;
      });
      tick();
    }).catch((e) => { console.warn('models failed', e); tick(); });
    await Promise.all([glb, ...texJobs]);
    this.ok = Object.keys(this.geos).length > 0;
    return this;
  },

  geo(name) { return this.geos[name] || null; },

  // Copy of a model with one "key" colour (e.g. 0xff00ff) swapped for another colour. Cached.
  recolor(name, keyHex, newHex) {
    const id = `${name}|${keyHex}|${newHex}`;
    if (this.geos[id]) return this.geos[id];
    const src = this.geo(name);
    if (!src) return null;
    const g = src.clone();
    const col = g.attributes.color;
    const key = new THREE.Color(keyHex), to = new THREE.Color(newHex);
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
      if (Math.abs(r - key.r) < 0.08 && Math.abs(gg - key.g) < 0.08 && Math.abs(b - key.b) < 0.08) col.setXYZ(i, to.r, to.g, to.b);
    }
    col.needsUpdate = true;
    return (this.geos[id] = g);
  },

  // Lambert material using a texture; vertex colours tint it.
  texMaterial(name) {
    const t = this.tex[name];
    return new THREE.MeshLambertMaterial({ vertexColors: true, map: t || null });
  },
  texSize(name) { return this.tex[name]?.userData.size || 2; },
};
