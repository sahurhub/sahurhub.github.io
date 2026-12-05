// SLIP STREAM - loading the Blender exports (meshopt-compressed .glb) and the baked rooms.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader();

export const ASSET_BASE = new URL('../assets/', import.meta.url).href;

export async function loadGLB(file) {
  const gltf = await loader.loadAsync(ASSET_BASE + file);
  // baked rooms: the lighting is already in the picture, so draw them unlit and without tone mapping
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const fix = (m) => {
      if (m.userData && m.userData.ss_unlit) {
        const b = new THREE.MeshBasicMaterial({ map: m.map, toneMapped: false, name: m.name });
        if (b.map) b.map.anisotropy = 4;
        return b;
      }
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });
  return gltf.scene;
}

export async function loadEnv(file) {
  const t = await texLoader.loadAsync(ASSET_BASE + file);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Soft dark patch under a car (it is not part of any bake because cars move).
export function contactShadow(length = 6.2, width = 2.6, strength = 0.55) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, `rgba(0,0,0,${strength})`);
  grd.addColorStop(0.55, `rgba(0,0,0,${strength * 0.55})`);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(length, width),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.004;
  m.renderOrder = 1;
  return m;
}
