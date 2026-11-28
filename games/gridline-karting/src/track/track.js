// Gridline Karting - loads a track (layout.json + track.glb), sets up its materials, props, colliders,
// start lights, sky and fog.
//   L_*  materials: baked light map (the glTF occlusion texture on the 2nd UV set). Real-time lights are
//        switched off on them, and so is the sky's diffuse light (it is already in the bake).
//   *W_* materials: get darker and glossier when the track is wet.
//   PROTO_* nodes: one copy of each repeated prop; layout.instances says where the copies go.
import * as THREE from 'three';
import { loadGLB, loadJSON, loadHDR, loadAll } from '../core/assets.js';
import { TrackGeom } from './track-geom.js';
import { quality } from '../core/quality.js';
import { COLOURS } from '../shared/rules.js';

const BAKED_MAPS = THREE.ShaderChunk.lights_fragment_maps
  .replace('vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;', 'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapTexel.rgb * lightMapIntensity;')
  .replace(/iblIrradiance \+= getIBLIrradiance\( geometryNormal \);/, '');

function patchBaked(mat, intensity) {
  mat.lightMap = mat.aoMap;
  mat.aoMap = null;
  mat.lightMap.channel = 1;
  mat.lightMap.colorSpace = THREE.NoColorSpace;
  mat.lightMapIntensity = intensity;
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.directDiffuse = vec3(0.0); reflectedLight.directSpecular = vec3(0.0);')
      .replace('#include <lights_fragment_maps>', BAKED_MAPS);
  };
  mat.customProgramCacheKey = () => 'gk-baked';
  mat.needsUpdate = true;
}

export class Track {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'track';
    this.chunks = [];
    this.startLights = [];
    this.wetMats = [];
    this.wetness = 0;
  }

  static async load(id, renderer, onProgress) {
    const t = new Track();
    t.id = id;
    const base = `tracks/${id}/`;
    const [layout, glb] = await loadAll([
      { fn: () => loadJSON(base + 'layout.json'), weight: 1 },
      { fn: (p) => loadGLB(base + 'track.glb', p), weight: 8 },
    ], (f) => onProgress && onProgress(f * 0.85));
    t.layout = layout;
    t.geom = new TrackGeom(layout);
    const env = layout.env || {};
    t.env = env;
    let sky = null;
    if (env.file) {
      try { sky = await loadHDR(env.file, (f) => onProgress && onProgress(0.85 + f * 0.1)); } catch (e) { console.warn(e); }
    }
    t.setup(glb, renderer, sky);
    if (onProgress) onProgress(1);
    return t;
  }

  setup(glb, renderer, sky) {
    const L = this.layout, env = this.env;
    const root = glb.scene.clone(true);
    const protos = new Map();
    const lmGain = (env.lmGain || Math.PI) / (env.lmScale || 0.25);
    const seen = new Set();
    root.traverse((o) => {
      if (o.name && o.name.startsWith('PROTO_') && !o.name.includes('__')) protos.set(o.name.slice(6), o);
    });
    for (const p of protos.values()) p.parent && p.parent.remove(p);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.matrixAutoUpdate = false; o.updateMatrix();
      o.castShadow = false; o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (seen.has(m)) continue;
        seen.add(m);
        this.prepMaterial(m, lmGain);
      }
      if (/^START_LIGHT_(\d)/.test(o.name)) {
        o.material = o.material.clone();
        o.material.emissive = new THREE.Color(1, 0.05, 0.02);
        o.material.emissiveIntensity = 0;
        this.startLights[Number(o.name.match(/^START_LIGHT_(\d)/)[1]) - 1] = o;
      }
    });
    this.group.add(root);
    this.root = root;
    // instanced props, in 100 m chunks so far ones can be hidden
    const CH = 100;
    const inst = L.instances || {};
    const dummy = new THREE.Object3D();
    const pal = COLOURS.map((c) => new THREE.Color(c.body)).concat([new THREE.Color('#e8e2d6'), new THREE.Color('#2a3142'), new THREE.Color('#c23b22')]);
    for (const [name, rows] of Object.entries(inst)) {
      const proto = protos.get(name);
      if (!proto || !rows.length) continue;
      proto.updateMatrixWorld(true);
      const meshes = [];
      proto.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const byChunk = new Map();
      for (const r of rows) {
        const k = Math.floor(r[0] / CH) + ',' + Math.floor(r[2] / CH);
        if (!byChunk.has(k)) byChunk.set(k, []);
        byChunk.get(k).push(r);
      }
      for (const [k, list] of byChunk) {
        const cg = new THREE.Group();
        let cx = 0, cz = 0;
        for (const r of list) { cx += r[0]; cz += r[2]; }
        cg.userData.cx = cx / list.length; cg.userData.cz = cz / list.length;
        for (const m of meshes) {
          const mat = m.material;
          this.prepMaterial(mat, lmGain);
          const im = new THREE.InstancedMesh(m.geometry, mat, list.length);
          const local = new THREE.Matrix4().copy(m.matrixWorld).premultiply(new THREE.Matrix4().copy(proto.matrixWorld).invert());
          list.forEach((r, i) => {
            dummy.position.set(r[0], r[1], r[2]);
            dummy.rotation.set(0, r[3], 0);
            dummy.scale.setScalar(r[4] || 1);
            dummy.updateMatrix();
            dummy.matrix.multiply(local);
            im.setMatrixAt(i, dummy.matrix);
            if (r.length > 5 && r[5] !== null) {
              const c = pal[(r[5] + i) % pal.length];
              im.setColorAt(i, c);
            }
          });
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.computeBoundingSphere();
          im.castShadow = false; im.receiveShadow = false;
          im.matrixAutoUpdate = false;
          cg.add(im);
        }
        cg.userData.kind = name;
        this.chunks.push(cg);
        this.group.add(cg);
      }
    }
    // sky, environment light, sun, fog
    if (sky) {
      this.envMap = renderer.envFrom(sky);
      this.background = L.kind === 'indoor' ? null : sky;
    }
    const fog = env.fog;
    this.fog = fog ? new THREE.Fog(new THREE.Color(fog[0], fog[1], fog[2]), fog[3], fog[4]) : null;
    this.sunDir = new THREE.Vector3().fromArray(env.sunDir || [0.4, 0.8, 0.3]).normalize();
  }

  prepMaterial(m, lmGain) {
    if (m.userData.gkDone) return;
    m.userData.gkDone = true;
    const n = m.name || '';
    if (n.startsWith('L_') && m.aoMap) patchBaked(m, lmGain);
    if (n.includes('W_')) {
      m.userData.dryRough = m.roughness;
      m.userData.dryColor = m.color.clone();
      this.wetMats.push(m);
    }
    if (n.startsWith('B_fence')) { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }
    if (n.startsWith('B_glass')) { m.envMapIntensity = 1.6; }
    if (n.startsWith('E_')) { m.emissiveIntensity = 0; }
    if (m.map) m.map.anisotropy = 4;
  }

  /** Apply to a THREE.Scene. */
  applyTo(scene, renderer) {
    scene.add(this.group);
    scene.environment = this.envMap || null;
    scene.background = this.background || new THREE.Color(0x15181c);
    scene.environmentIntensity = this.env.envIntensity || 1.0;
    scene.backgroundIntensity = this.env.skyIntensity || 1.0;
    scene.fog = this.fog;
    renderer.r.toneMappingExposure = this.env.exposure || 1.0;
  }

  addColliders(cw) {
    for (const w of this.layout.walls) cw.addWall(w.type, w.pts.map((p) => [p[0], p[1], p[2] || 0]), !!w.closed, 0, w.h);
    for (const b of this.layout.boxes || []) cw.addBox(b[0], b[1], b[2], b[3], b[4], b[5], b[6] || 0, b[7] || 'concrete');
    for (const p of this.layout.posts || []) cw.addPost(p[0], p[1] || 0, p[2], p[3], p[4] || 3);
  }

  /** 0 = dry, 1 = soaked (outdoor surfaces only). */
  setWetness(w) {
    if (Math.abs(w - this.wetness) < 0.003) return;
    this.wetness = w;
    for (const m of this.wetMats) {
      m.roughness = THREE.MathUtils.lerp(m.userData.dryRough, 0.12, w * 0.85);
      m.color.copy(m.userData.dryColor).multiplyScalar(1 - 0.35 * w);
    }
  }

  /** n red lamps on (0..5); green = all lamps green (used in practice when the pit exit opens). */
  setStartLights(n, green = false) {
    this.startLights.forEach((o, i) => {
      if (!o) return;
      o.material.emissive.setRGB(green ? 0.05 : 1, green ? 1 : 0.05, green ? 0.1 : 0.02);
      o.material.emissiveIntensity = (green || i < n) ? 9 : 0;
    });
  }

  /** Hide far prop chunks. */
  update(camPos) {
    const d2 = quality.p.instDist * quality.p.instDist;
    for (const c of this.chunks) {
      const dx = c.userData.cx - camPos.x, dz = c.userData.cz - camPos.z;
      const far = c.userData.kind.startsWith('tree') ? 2.2 : 1;
      c.visible = dx * dx + dz * dz < d2 * far * far;
    }
  }

  dispose() {
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    this.group.removeFromParent();
  }
}
