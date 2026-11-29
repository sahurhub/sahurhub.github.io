// Furniture: each item type is one InstancedMesh shared by ALL houses, so 20 item types = 20 draw calls
// no matter how much people buy. Rebuilt only when a house changes.
import * as THREE from 'three';
import { GeoBuilder } from '../render/geo.js';
import { FURNITURE, FURNITURE_LIST } from '../../shared/data.js';
import { HOUSE_BY_ID } from '../../shared/map.js';
import { Assets } from '../render/assets.js';

const geoCache = {};
// The Blender model (furn_<key>) when loaded, otherwise plain boxes from the same part list.
export function furnitureGeometry(k) {
  if (geoCache[k]) return geoCache[k];
  const model = Assets.geo('furn_' + k);
  if (model) return (geoCache[k] = model);
  const g = new GeoBuilder();
  for (const [x, y, z, w, h, d, c] of FURNITURE[k].parts) g.box(x, y, z, w, h, d, c, { shade: false });
  return (geoCache[k] = g.toGeometry());
}

export const FLOOR_Y = 0.15; // top of a house floor

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);

// World matrix for an item [k, x, z, r] inside house h.
export function itemMatrix(h, x, z, r, out = _m) {
  const c = Math.cos(h.face), s = Math.sin(h.face);
  _p.set(h.x + x * c + z * s, FLOOR_Y, h.z - x * s + z * c);
  _q.setFromAxisAngle(UP, h.face + r * Math.PI / 2);
  return out.compose(_p, _q, _s);
}

export class FurnitureRenderer {
  constructor(scene, mat) {
    this.scene = scene; this.mat = mat; this.meshes = {};
    for (const k of FURNITURE_LIST) this._make(k, 32);
  }

  _make(k, cap) {
    if (this.meshes[k]) { this.scene.remove(this.meshes[k]); this.meshes[k].dispose(); }
    const m = new THREE.InstancedMesh(furnitureGeometry(k), this.mat, cap);
    m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this.meshes[k] = m;
  }

  // houses: [[id, ownerId, name, paint, items]]
  setAll(list, hidden = null) {
    const per = {};
    for (const k of FURNITURE_LIST) per[k] = [];
    for (const [id, owner, , , items] of list) {
      if (owner == null) continue;
      const h = HOUSE_BY_ID[id];
      items.forEach((it, i) => { if (FURNITURE[it[0]] && !(hidden && hidden.house === id && hidden.i === i)) per[it[0]].push([h, it]); });
    }
    for (const k of FURNITURE_LIST) {
      const arr = per[k];
      if (arr.length > this.meshes[k].instanceMatrix.count) this._make(k, Math.ceil(arr.length * 1.5));
      const mesh = this.meshes[k];
      arr.forEach(([h, it], i) => mesh.setMatrixAt(i, itemMatrix(h, it[1], it[2], it[3])));
      mesh.count = arr.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
