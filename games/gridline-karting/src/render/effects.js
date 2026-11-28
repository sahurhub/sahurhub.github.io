// Gridline Karting - tyre marks, tyre smoke, grass / gravel dust, spray in the wet, and rain.
// Each effect is a single mesh (one draw call) that is reused round and round.
import * as THREE from 'three';
import { quality } from '../core/quality.js';

const SMOKE_VS = `
attribute float size; attribute float alpha; attribute vec3 tint;
varying float vA; varying vec3 vT;
void main(){ vA = alpha; vT = tint; vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = size * (300.0 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const SMOKE_FS = `
uniform sampler2D map; varying float vA; varying vec3 vT;
void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vT, t.a * vA); if (gl_FragColor.a < 0.01) discard; }`;

function puffTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

class Particles {
  constructor(scene, max) {
    this.max = max;
    this.n = 0; this.i = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.size0 = new Float32Array(max); this.grow = new Float32Array(max);
    this.a0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('size', this.size); g.setAttribute('alpha', this.alpha); g.setAttribute('tint', this.tint);
    g.setDrawRange(0, max);
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: puffTexture() } }, vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, transparent: true, depthWrite: false });
    this.mesh = new THREE.Points(g, m);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, alpha, r, g, b) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = life; this.age[i] = 0; this.size0[i] = size; this.grow[i] = grow; this.a0[i] = alpha;
    this.tint.array[i * 3] = r; this.tint.array[i * 3 + 1] = g; this.tint.array[i * 3 + 2] = b;
  }
  update(dt) {
    const s = this.size.array, a = this.alpha.array;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { a[i] = 0; continue; }
      this.age[i] += dt;
      const f = this.age[i] / this.life[i];
      if (f >= 1) { this.life[i] = 0; a[i] = 0; continue; }
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.v[i * 3] *= 0.97; this.v[i * 3 + 2] *= 0.97; this.v[i * 3 + 1] *= 0.98;
      s[i] = this.size0[i] + this.grow[i] * f;
      a[i] = this.a0[i] * (1 - f) * Math.min(1, f * 6);
    }
    this.pos.needsUpdate = true; this.size.needsUpdate = true; this.alpha.needsUpdate = true; this.tint.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

class SkidMarks {
  constructor(scene, max) {
    this.max = max; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.posA = new Float32Array(max * 4 * 3);
    this.colA = new Float32Array(max * 4 * 4);
    const idx = new Uint32Array(max * 6);
    for (let q = 0; q < max; q++) { const v = q * 4; idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(this.posA, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colA, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.last = new Map();
  }
  /** key = kart+wheel; a = alpha 0..1 (0 ends the mark). */
  add(key, x, y, z, nx, nz, w, a, r, g, b) {
    const prev = this.last.get(key);
    if (a <= 0.02) { this.last.delete(key); return; }
    if (prev && Math.hypot(x - prev.x, z - prev.z) < 0.35) return;
    if (prev && Math.hypot(x - prev.x, z - prev.z) < 3) {
      const q = this.i; this.i = (this.i + 1) % this.max;
      const P = this.posA, C = this.colA, o = q * 12;
      const pts = [[prev.x - prev.nx * w, prev.y, prev.z - prev.nz * w], [prev.x + prev.nx * w, prev.y, prev.z + prev.nz * w], [x + nx * w, y, z + nz * w], [x - nx * w, y, z - nz * w]];
      for (let k = 0; k < 4; k++) { P[o + k * 3] = pts[k][0]; P[o + k * 3 + 1] = pts[k][1] + 0.012; P[o + k * 3 + 2] = pts[k][2]; }
      const aa = [prev.a, prev.a, a, a];
      for (let k = 0; k < 4; k++) { C[q * 16 + k * 4] = r; C[q * 16 + k * 4 + 1] = g; C[q * 16 + k * 4 + 2] = b; C[q * 16 + k * 4 + 3] = aa[k]; }
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.geometry.attributes.color.needsUpdate = true;
    }
    this.last.set(key, { x, y, z, nx, nz, a });
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

class Rain {
  constructor(scene, max) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.p = new Float32Array(max * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.35, depthWrite: false }));
    this.mesh.frustumCulled = false;
    this.seeded = false;
    scene.add(this.mesh);
  }
  update(dt, cam, amount, isIndoor) {
    const n = Math.floor(this.max * amount);
    this.mesh.visible = n > 0;
    this.mesh.geometry.setDrawRange(0, n * 2);
    if (!n) return;
    const P = this.p, cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    const R = 22, fall = 14 * dt;
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      if (!this.seeded || P[o + 1] < cy - 6 || Math.abs(P[o] - cx) > R || Math.abs(P[o + 2] - cz) > R) {
        let x, z, tries = 0;
        do { x = cx + (Math.random() * 2 - 1) * R; z = cz + (Math.random() * 2 - 1) * R; tries++; } while (isIndoor(x, z) && tries < 4);
        const y = cy + Math.random() * 14 - 2;
        P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = x + 0.03; P[o + 4] = y + 0.55; P[o + 5] = z;
        if (isIndoor(x, z)) { P[o + 1] = -100; P[o + 4] = -100; }
      } else {
        P[o + 1] -= fall; P[o + 4] -= fall;
      }
    }
    this.seeded = true;
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

export class Effects {
  constructor(scene, geom) {
    this.geom = geom;
    const p = quality.p;
    this.smoke = new Particles(scene, Math.round(500 * p.particles) + 60);
    this.skids = new SkidMarks(scene, p.skids);
    this.rain = new Rain(scene, p.rain);
    this.t = 0;
    this._w = {};
  }

  /** Per kart, per frame: tyre marks, smoke, dust, spray. */
  kart(k, dt, wet, indoorHere) {
    const kp = k.phys;
    const q = quality.p.particles;
    const c = Math.cos(kp.yaw), s = Math.sin(kp.yaw);
    const nx = c, nz = -s;             // kart left in world
    const speed = kp.speed;
    for (let w = 0; w < 4; w++) {
      const wh = kp.w[w];
      const p = kp.wheelWorld(w, this._w);
      const surf = k.wq[w].surface;
      const soft = surf === 'grass' || surf === 'gravel';
      const skid = wh.skid * (wh.lift ? 0 : 1);
      const key = k.id + w;
      const y = k.cur.y;
      if (soft && speed > 2) {
        this.skids.add(key, p.x, y, p.z, nx, nz, w < 2 ? 0.08 : 0.11, Math.min(0.5, speed / 20), 0.22, 0.17, 0.1);
        if (Math.random() < 0.6 * q) this.smoke.emit(p.x, y + 0.1, p.z, (Math.random() - 0.5) * 1.5 - kp.vx * 0.15, 0.6 + Math.random(), (Math.random() - 0.5) * 1.5 - kp.vz * 0.15, 1.1, 0.5, 1.6, surf === 'gravel' ? 0.5 : 0.35, surf === 'gravel' ? 0.62 : 0.45, surf === 'gravel' ? 0.56 : 0.4, surf === 'gravel' ? 0.48 : 0.28);
      } else if (skid > 0.05) {
        this.skids.add(key, p.x, y, p.z, nx, nz, w < 2 ? 0.07 : 0.1, Math.min(0.75, skid) * (wet > 0.4 ? 0.3 : 1), 0.03, 0.03, 0.035);
        if (!wet || wet < 0.3) {
          if (Math.random() < skid * 0.9 * q) this.smoke.emit(p.x, y + 0.12, p.z, (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8, 1.6, 0.6, 2.6, 0.3 * skid + 0.1, 0.92, 0.92, 0.92);
        }
      } else this.skids.add(key, 0, 0, 0, 0, 0, 0, 0);
      // spray off the rear tyres in the wet
      if (wet > 0.25 && !indoorHere && w >= 2 && speed > 6 && Math.random() < 0.5 * q * wet) {
        this.smoke.emit(p.x - Math.sin(kp.yaw) * 0.2, y + 0.15, p.z - Math.cos(kp.yaw) * 0.2, -kp.vx * 0.25 + (Math.random() - 0.5), 0.8 + Math.random(), -kp.vz * 0.25 + (Math.random() - 0.5), 0.7, 0.35, 1.4, 0.25 * wet, 0.85, 0.88, 0.92);
      }
    }
  }

  update(dt, cam, weather, player) {
    this.smoke.update(dt);
    const g = this.geom;
    this.rain.update(dt, cam, weather.rain, (x, z) => g.layout.kind === 'indoor' || (g.indoor.length > 0 && g.isIndoor(x, z)));
  }

  dispose() { this.smoke.dispose(); this.skids.dispose(); this.rain.dispose(); }
}
