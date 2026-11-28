// Gridline Karting - loading 3D files, textures and JSON with progress, cached.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { asset, VERSION } from '../config.js';

const draco = new DRACOLoader();
draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const gltf = new GLTFLoader();
gltf.setDRACOLoader(draco);
gltf.setMeshoptDecoder(MeshoptDecoder);
const rgbe = new RGBELoader();
const texLoader = new THREE.TextureLoader();

const cache = new Map();
const v = (p) => asset(p) + (p.includes('?') ? '&' : '?') + 'v=' + VERSION;

function once(key, fn) {
  if (!cache.has(key)) cache.set(key, fn().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}

/** Load a .glb. onProgress(fraction 0..1). Returns the parsed glTF (shared; clone what you change). */
export function loadGLB(path, onProgress) {
  return once('glb:' + path, () => new Promise((res, rej) => {
    gltf.load(v(path), res, (e) => { if (onProgress && e.total) onProgress(e.loaded / e.total); }, (err) => rej(new Error('Could not load ' + path + ': ' + (err && err.message || err))));
  }));
}

export function loadJSON(path) {
  return once('json:' + path, async () => {
    const r = await fetch(v(path));
    if (!r.ok) throw new Error('Could not load ' + path);
    return r.json();
  });
}

export function loadHDR(path, onProgress) {
  return once('hdr:' + path, () => new Promise((res, rej) => {
    rgbe.load(v(path), (t) => { t.mapping = THREE.EquirectangularReflectionMapping; res(t); },
      (e) => { if (onProgress && e.total) onProgress(e.loaded / e.total); }, () => rej(new Error('Could not load ' + path)));
  }));
}

export function loadTexture(path, srgb = true) {
  return once('tex:' + path, () => new Promise((res, rej) => {
    texLoader.load(v(path), (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, () => rej(new Error('Could not load ' + path)));
  }));
}

/** Several loads with one combined progress bar. items = [{ fn(onProgress) -> Promise, weight }] */
export async function loadAll(items, onProgress) {
  const prog = items.map(() => 0);
  const total = items.reduce((a, b) => a + (b.weight || 1), 0);
  const report = () => onProgress && onProgress(items.reduce((a, it, i) => a + prog[i] * (it.weight || 1), 0) / total);
  return Promise.all(items.map((it, i) => it.fn((f) => { prog[i] = f; report(); }).then((r) => { prog[i] = 1; report(); return r; })));
}
