// PROP PANIC - everything that is drawn. Knows nothing about rules: it is told what stands where.
// Every movable object goes through the same path, whether it is real or a player in disguise: the same shared model, the
// same material, the same soft shadow, the same height above the floor.
import * as THREE from 'three';
import { PROPS } from '../shared/props.js';
import { FL } from '../shared/rules.js';
import { loadModel, cartoon, colour, floorMaterial, floorUVs, shadowTexture, splatTexture, labelTexture } from './look.js';

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
const PARTS = ['fid_body', 'fid_arm_l', 'fid_arm_r', 'fid_foot_l', 'fid_foot_r', 'fid_lids', 'gear_seeker', 'gear_blind', 'gun', 'gun_spring'];
const MAX_PEOPLE = 18;
const WHITE = new THREE.Color(1, 1, 1);

export class View {
  constructor(el) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    el.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbfe9ff, 60, 190);
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.05, 260);
    this.hand = new THREE.Scene();                                   // the Wobblaster in first person, drawn on top
    this.handCam = new THREE.PerspectiveCamera(56, 1, 0.02, 10);
    for (const s of [this.scene, this.hand]) {
      s.add(new THREE.HemisphereLight(0xe8f6ff, 0xeee2ee, 2.1));
      const sun = new THREE.DirectionalLight(0xfff1d0, 1.35); sun.position.set(0.45, 1, 0.62); s.add(sun);
    }
    this.mat = cartoon();
    this.ents = new Map();
    this.types = [];
    this.zones = [];
    this.mask = 0xffffffff;
    this.frustum = new THREE.Frustum();
    this.labels = new Map();
    this.ratio = 1;
    this.sky();
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setRatio(r) { this.ratio = r; this.resize(); }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * this.ratio > 2 ? 2 : Math.max(0.4, (devicePixelRatio || 1) * this.ratio));
    this.renderer.setSize(w, h);
    this.camera.aspect = this.handCam.aspect = w / h;
    this.camera.updateProjectionMatrix(); this.handCam.updateProjectionMatrix();
  }

  sky() {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(200, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float h; void main(){ vec3 a = vec3(0.80, 0.95, 1.0), b = vec3(0.25, 0.66, 1.0); gl_FragColor = vec4(mix(a, b, smoothstep(0.0, 0.55, h)), 1.0); }',
    }));
    dome.renderOrder = -10; dome.frustumCulled = false;
    this.dome = dome; this.scene.add(dome);
    const puff = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), 60);
    let n = 0, a = 5; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    for (let i = 0; i < 12; i++) {
      const an = i / 12 * Math.PI * 2 + r(), d = 120 + r() * 50, y = 34 + r() * 30, s = 5 + r() * 5;
      for (let k = 0; k < 5; k++) { M.compose(V.set(Math.cos(an) * d + (k - 2) * s * 0.9, y + r() * 1.5, Math.sin(an) * d + r() * 4), Q.identity(), S.setScalar(s * (1.1 - Math.abs(k - 2) * 0.28))); puff.setMatrixAt(n++, M); }
    }
    puff.frustumCulled = false; this.scene.add(puff);
  }

  async load(base, map, tell) {
    this.map = map;
    let got = 0; const total = 2300e3, add = (n) => { got += n; tell(Math.min(0.97, got / total)); };
    const [school, props, people] = await Promise.all([loadModel(base + map.model.replace('.glb', '.glbz'), add), loadModel(base + 'props.glbz', add), loadModel(base + 'people.glbz', add)]);
    const aniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());

    // ---- the school
    const glass = new THREE.MeshBasicMaterial({ color: 0xcdf3ff, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    map.zones.forEach((z, i) => { this.zones[i] = []; });
    for (const [name, geo] of Object.entries(school)) {
      const bits = name.split('_'), zone = bits[bits.length - 1], i = map.zones.findIndex((z) => z.id === zone);
      let mat = this.mat;
      if (bits[1] === 'floor') { floorUVs(geo, bits[2]); mat = floorMaterial(bits[2], aniso); } else if (bits[1] === 'glass') mat = glass;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      if (mat === glass) mesh.renderOrder = 5;
      this.scene.add(mesh);
      if (i >= 0) this.zones[i].push(mesh);
    }

    // ---- movable objects: one shared model per kind
    PROPS.forEach((P, i) => {
      const geo = props['prop_' + P.id];
      geo.computeBoundingSphere();
      const t = { geo, n: 0, cap: 0, inst: null, hash: 0, tints: P.tints.map(colour), sphere: geo.boundingSphere, w: (P.bounds[3] - P.bounds[0]) * 1.22 + 0.06, d: (P.bounds[5] - P.bounds[2]) * 1.22 + 0.06, cx: (P.bounds[3] + P.bounds[0]) / 2, cz: (P.bounds[5] + P.bounds[2]) / 2 };
      this.types[i] = t;
      this.grow(t, 12);
    });
    const sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.shadows = new THREE.InstancedMesh(sg, this.shadowMat, 900);
    this.shadows.frustumCulled = false; this.shadows.renderOrder = 1;
    this.scene.add(this.shadows);

    // ---- characters: one shared model per body part
    this.parts = {};
    for (const n of PARTS) {
      const m = new THREE.InstancedMesh(people[n], this.mat, MAX_PEOPLE);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 3).fill(1), 3);
      m.frustumCulled = false; m.count = 0;
      this.parts[n] = m; this.scene.add(m);
    }
    this.jelly = new THREE.InstancedMesh(roundedBox(0.92, 1.5, 0.92, 0.2), new THREE.MeshToonMaterial({ color: 0xff5fae, transparent: true, opacity: 0.5, depthWrite: false }), MAX_PEOPLE);
    this.jelly.frustumCulled = false; this.jelly.count = 0; this.jelly.renderOrder = 6; this.scene.add(this.jelly);

    // ---- first person gun
    const one = (n, col) => { const m = new THREE.InstancedMesh(people[n], this.mat, 1); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3); m.setMatrixAt(0, M.identity()); m.frustumCulled = false; return m; };
    this.vm = { root: new THREE.Group(), gun: one('gun'), spring: one('gun_spring'), arm: one('fid_arm_r') };
    this.vm.gunRoot = new THREE.Group(); this.vm.gunRoot.add(this.vm.gun, this.vm.spring);
    this.vm.root.add(this.vm.gunRoot, this.vm.arm);
    this.hand.add(this.vm.root);
    this.kick = 0;

    // ---- outline for "click to become this", and for showing hiders at the end
    this.lineMat = (hex, through) => new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(hex) }, w: { value: 0.022 } }, side: THREE.BackSide, depthTest: !through, transparent: through, depthWrite: false,
      vertexShader: 'uniform float w; void main(){ vec3 n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); float d = max(1.0, -p.z * 0.35); p.xyz += n * w * d; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c, 1.0); #include <colorspace_fragment>\n }',
    });
    this.outline = new THREE.Mesh(this.types[0].geo, this.lineMat('#ffd23f', false));
    this.outline.matrixAutoUpdate = false; this.outline.visible = false; this.outline.frustumCulled = false; this.scene.add(this.outline);
    this.reveals = [];

    this.fx = new Fx(this);
    tell(1);
  }

  grow(t, cap) {
    if (t.inst) { this.scene.remove(t.inst); t.inst.dispose(); }
    t.cap = cap;
    t.inst = new THREE.InstancedMesh(t.geo, this.mat, cap);
    t.inst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    t.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage); t.inst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    t.inst.frustumCulled = false; t.inst.count = 0; t.hash = -1;
    this.scene.add(t.inst);
  }

  // ------------------------------------------------------------------ movable objects

  clearEnts() { this.ents.clear(); }
  removeEnt(id) { this.ents.delete(id); }
  setEnt(id, type, tint, x, y, z, yaw, zone, floor = y) {
    let e = this.ents.get(id);
    if (!e) this.ents.set(id, e = { m: new Float32Array(16), s: new Float32Array(16), rev: 0, wob: 0, k: Math.floor(Math.random() * 1e6) });
    e.type = type; e.tint = tint; e.x = x; e.y = y; e.z = z; e.yaw = yaw; e.zone = zone; e.floor = floor;
    this.pose(e, 0);
    return e;
  }

  // position, turn and wobble -> matrices for the object and its shadow
  pose(e, wob) {
    const t = this.types[e.type], c = Math.cos(e.yaw), s = Math.sin(e.yaw), sy = 1 - wob, sx = 1 + wob * 0.8, m = e.m;
    m[0] = c * sx; m[1] = 0; m[2] = -s * sx; m[3] = 0; m[4] = 0; m[5] = sy; m[6] = 0; m[7] = 0; m[8] = s * sx; m[9] = 0; m[10] = c * sx; m[11] = 0; m[12] = e.x; m[13] = e.y; m[14] = e.z; m[15] = 1;
    const q = e.s, up = e.y - e.floor, k = 1 + up * 0.25;
    q[0] = c * t.w * k; q[1] = 0; q[2] = -s * t.w * k; q[3] = 0; q[4] = 0; q[5] = 1; q[6] = 0; q[7] = 0; q[8] = s * t.d * k; q[9] = 0; q[10] = c * t.d * k; q[11] = 0;
    q[12] = e.x + t.cx * c + t.cz * s; q[13] = e.floor + 0.012; q[14] = e.z - t.cx * s + t.cz * c; q[15] = 1;
    e.rev = (e.rev + 1) & 1023;
  }

  wobble(id, amount = 0.22) { const e = this.ents.get(id); if (e) { e.wob = amount; e.wobT = 0; } }

  packEnts(dt) {
    for (const t of this.types) { t.n = 0; t.next = 17; }
    let ns = 0;
    const sa = this.shadows.instanceMatrix.array, fr = this.frustum.planes, mask = this.mask, cam = this.camera.position, far = this.ratio < 0.7 ? 90 * 90 : 0;
    for (const e of this.ents.values()) {
      if (e.wob) { e.wobT += dt; const k = Math.exp(-e.wobT * 5); this.pose(e, Math.sin(e.wobT * 26) * e.wob * k); if (k < 0.02) { e.wob = 0; this.pose(e, 0); } }
      if (!((mask >> e.zone) & 1)) continue;
      const t = this.types[e.type], r = t.sphere.radius + 0.1, cy = e.y + t.sphere.center.y;
      let out = false;
      for (let i = 0; i < 6; i++) { const p = fr[i]; if (p.normal.x * e.x + p.normal.y * cy + p.normal.z * e.z + p.constant < -r) { out = true; break; } }
      if (out) continue;
      if (far) { const dx = e.x - cam.x, dz = e.z - cam.z; if (dx * dx + dz * dz > r * r * far) continue; }     // slow computers: leave out specks in the distance
      if (t.n >= t.cap) t.want = t.n + 1; else {
        t.inst.instanceMatrix.array.set(e.m, t.n * 16);
        const c = t.tints.length ? t.tints[e.tint % t.tints.length] : WHITE, a = t.inst.instanceColor.array, o = t.n * 3;
        a[o] = c.r; a[o + 1] = c.g; a[o + 2] = c.b;
      }
      t.n++;
      t.next = (Math.imul(t.next, 31) + e.k * 7 + e.rev * 131 + e.tint) | 0;
      if (ns < 880) sa.set(e.s, ns++ * 16);
    }
    for (const t of this.types) {
      if (t.n > t.cap) { this.grow(t, t.n + 12); continue; }        // shown complete from the next frame
      t.inst.count = t.n; t.inst.visible = t.n > 0;
      if (t.next !== t.hash) { t.hash = t.next; t.inst.instanceMatrix.needsUpdate = true; t.inst.instanceColor.needsUpdate = true; }
    }
    this.ns = ns;
  }

  addShadow(x, y, z, size) { if (this.ns >= 899) return; M.makeScale(size, 1, size); M.setPosition(x, y + 0.014, z); M.toArray(this.shadows.instanceMatrix.array, this.ns++ * 16); }

  showOutline(type, x, y, z, yaw) {
    if (type === null) { this.outline.visible = false; return; }
    this.outline.visible = true;
    this.outline.geometry = this.types[type].geo;
    this.outline.matrix.makeRotationY(yaw); this.outline.matrix.setPosition(x, y, z);
    this.outline.matrixWorldNeedsUpdate = true;
  }

  // end of the round: show where the hiders were, even through walls
  setReveals(list) {
    for (const r of this.reveals) { this.scene.remove(r.mesh, r.label); r.mesh.material.dispose(); }
    this.reveals = list.map((q) => {
      const mesh = new THREE.Mesh(this.types[q.type].geo, this.lineMat(q.hex, true));
      mesh.material.uniforms.w.value = 0.035; mesh.renderOrder = 8; mesh.frustumCulled = false;
      mesh.position.set(q.x, q.y, q.z); mesh.rotation.y = q.yaw;
      const solid = new THREE.Mesh(this.types[q.type].geo, new THREE.MeshBasicMaterial({ color: q.hex, depthTest: false, transparent: true, opacity: 0.55 }));
      solid.renderOrder = 9; mesh.add(solid);
      const label = this.makeLabel(q.name, q.hex, true);
      label.position.set(q.x, q.y + PROPS[q.type].bounds[4] + 0.35, q.z);
      this.scene.add(mesh, label);
      return { mesh, label };
    });
  }

  makeLabel(text, hex, through = false) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(text, hex), transparent: true, depthWrite: false, depthTest: !through, fog: false }));
    s.scale.set(1.5, 0.375, 1); s.renderOrder = 10;
    return s;
  }

  // ------------------------------------------------------------------ characters

  // list of { id, x, y, z, yaw, pitch, flags, hex, name, walk, speed, blink, t }
  drawPeople(list, floorAt) {
    const n = {}; for (const k of PARTS) n[k] = 0;
    let nj = 0;
    const base = new THREE.Matrix4(), m = M2;
    const put = (part, mat, c) => { const P = this.parts[part]; if (n[part] >= MAX_PEOPLE) return; mat.toArray(P.instanceMatrix.array, n[part] * 16); P.instanceColor.array.set([c.r, c.g, c.b], n[part] * 3); n[part]++; };
    const local = (x, y, z, rx, ry, rz, sx = 1, sy = sx, sz = sx) => { m.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz)); return m.premultiply(base); };
    const seen = new Set();
    for (const p of list) {
      const c = colour(p.hex), w = p.walk, g = Math.min(1, p.speed / 4.5), seeker = p.flags & FL.SEEKER, stuck = p.flags & FL.JELLY, blind = p.flags & FL.BLIND, air = !(p.flags & FL.GROUND);
      const bob = air ? 0.05 : Math.abs(Math.sin(w)) * 0.07 * g, idle = Math.sin(p.t * 2.4) * 0.012 * (1 - g), sq = 1 + idle + (air ? 0.06 : 0);
      base.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.yaw + Math.PI), S.setScalar(1));
      const lean = g * 0.13, sway = Math.sin(w) * 0.07 * g;
      put('fid_body', local(0, bob, 0, lean, 0, sway, 1 - idle, sq, 1 - idle), c);
      if (p.blink || stuck) put('fid_lids', local(0, bob, 0, lean, 0, sway, 1 - idle, sq, 1 - idle), c);
      const st = Math.sin(w) * 0.26 * g, li = Math.max(0, Math.cos(w)) * 0.16 * g, ri = Math.max(0, -Math.cos(w)) * 0.16 * g;
      if (air) { put('fid_foot_l', local(0.17, 0.12, 0.08, 0.5, 0, 0), c); put('fid_foot_r', local(-0.17, 0.14, -0.1, -0.4, 0, 0), c); } else { put('fid_foot_l', local(0.17, 0.1 + li, st, -li * 1.5, 0, 0), c); put('fid_foot_r', local(-0.17, 0.1 + ri, -st, -ri * 1.5, 0, 0), c); }
      const sy = 0.74 * sq + bob;
      if (seeker && !blind) {
        const a = p.pitch;
        put('fid_arm_r', local(-0.36, sy, 0.02, -1.25 - a, 0.25, 0), c);
        put('fid_arm_l', local(0.36, sy, 0.02, -1.15 - a, -0.75, 0), c);
        put('gun', local(-0.19, sy - 0.02 + Math.sin(a) * 0.42, 0.44 * Math.cos(a), -a, 0, 0, 0.8), colour(p.jelly || p.hex));
        put('gun_spring', local(-0.19, sy - 0.02 + Math.sin(a) * 0.42, 0.44 * Math.cos(a), -a, 0, 0, 0.8), c);
      } else if (blind) {
        put('fid_arm_r', local(-0.36, sy, 0, -2.5, 0.35, 0.3), c); put('fid_arm_l', local(0.36, sy, 0, -2.5, -0.35, -0.3), c);
      } else {
        const up = air ? -2.2 : 0;
        put('fid_arm_r', local(-0.36, sy, 0, Math.sin(w) * 0.9 * g + up, 0, 0.12 + g * 0.12), c); put('fid_arm_l', local(0.36, sy, 0, -Math.sin(w) * 0.9 * g + up, 0, -0.12 - g * 0.12), c);
      }
      if (seeker) put('gear_seeker', local(0, bob, 0, lean, 0, sway, 1 - idle, sq, 1 - idle), c);
      if (blind) put('gear_blind', local(0, bob, 0, lean, 0, sway, 1 - idle, sq, 1 - idle), c);
      if (stuck) { const k = Math.sin(p.t * 9) * 0.04; local(0, 0.76, 0, 0, 0.3, 0, 1 + k, 1 - k, 1 + k).toArray(this.jelly.instanceMatrix.array, nj++ * 16); }
      this.addShadow(p.x, floorAt ? floorAt(p) : p.y, p.z, 1.05);
      if (p.name) {
        const key = p.id + p.name + p.hex; seen.add(key);
        let l = this.labels.get(key);
        if (!l) { l = this.makeLabel(p.name, p.hex); this.labels.set(key, l); this.scene.add(l); }
        l.position.set(p.x, p.y + 1.85, p.z);
      }
    }
    for (const [k, l] of this.labels) if (!seen.has(k)) { this.scene.remove(l); l.material.map.dispose(); l.material.dispose(); this.labels.delete(k); }
    for (const k of PARTS) { const P = this.parts[k]; P.count = n[k]; P.visible = n[k] > 0; P.instanceMatrix.needsUpdate = true; P.instanceColor.needsUpdate = true; }
    this.jelly.count = nj; this.jelly.visible = nj > 0; this.jelly.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ one picture

  // zones: bit mask of rooms that can be seen from here
  begin(dt, zones) {
    this.mask = zones;
    for (let i = 0; i < this.zones.length; i++) { const on = ((zones >> i) & 1) === 1; for (const m of this.zones[i]) m.visible = on; }
    this.camera.updateMatrixWorld();
    M.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(M);
    this.dome.position.copy(this.camera.position);
    this.packEnts(dt);
  }

  // gun: { hex, bob, speed, stuck } or null
  end(dt, gun) {
    this.shadows.count = this.ns; this.shadows.instanceMatrix.needsUpdate = true;
    this.fx.update(dt);
    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (gun) {
      const v = this.vm, c = colour(gun.hex), k = this.kick = Math.max(0, this.kick - dt * 5.5), k2 = k * k;
      v.arm.instanceColor.array.set([c.r, c.g, c.b]); v.arm.instanceColor.needsUpdate = true;
      const j = colour(gun.jelly); v.gun.instanceColor.array.set([j.r, j.g, j.b]); v.gun.instanceColor.needsUpdate = true;
      this.handCam.position.set(0, 0, 0); this.handCam.rotation.set(0, 0, 0);
      const bx = Math.sin(gun.bob) * 0.012 * gun.speed, by = -Math.abs(Math.cos(gun.bob)) * 0.012 * gun.speed;
      v.root.position.set(0.235 + bx, -0.285 + by + gun.dip * -0.3, -0.56 + k2 * 0.07);
      v.gunRoot.rotation.set(-k2 * 0.22, Math.PI + 0.1, 0); v.gunRoot.scale.setScalar(0.46);
      v.spring.scale.set(1, 1, 1 - k2 * 0.5);
      v.arm.position.set(0.14, -0.2, 0.3 + k2 * 0.05); v.arm.rotation.set(2.05, 0, 0.32); v.arm.scale.setScalar(0.8);
      this.renderer.clearDepth();
      this.renderer.render(this.hand, this.handCam);
    }
  }
}

// ------------------------------------------------------------------ effects: flying jelly, splats, bits, puffs

class Fx {
  constructor(view) {
    this.view = view;
    this.bitMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshToonMaterial({ color: 0xffffff }), 260);
    this.bitMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(260 * 3).fill(1), 3);
    this.bitMesh.frustumCulled = false; this.bitMesh.count = 0;
    this.bits = [];
    this.max = 250;
    const sm = new THREE.MeshBasicMaterial({ map: splatTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: 0.92 });
    this.splatMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sm, 90);
    this.splatMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(90 * 3).fill(1), 3);
    this.splatMesh.frustumCulled = false; this.splatMesh.renderOrder = 2; this.splatMesh.count = 90;
    for (let i = 0; i < 90; i++) this.splatMesh.setMatrixAt(i, M.makeScale(0, 0, 0));
    this.splats = []; this.si = 0;
    this.blobs = [];
    view.scene.add(this.bitMesh, this.splatMesh);
  }

  bit(x, y, z, vx, vy, vz, size, life, hex, grav = 9, drag = 0) { if (this.bits.length >= this.max) this.bits.shift(); this.bits.push({ x, y, z, vx, vy, vz, size, life, t: 0, c: colour(hex), grav, drag }); }

  // a lump of jelly from a to b; then() runs when it lands
  blob(ax, ay, az, bx, by, bz, hex, then) { const d = Math.hypot(bx - ax, by - ay, bz - az); this.blobs.push({ ax, ay, az, bx, by, bz, t: 0, T: Math.max(0.04, d / 46), c: colour(hex), then }); }

  splat(x, y, z, nx, ny, nz, hex, room = 1) {
    const i = this.si; this.si = (this.si + 1) % 90;
    Q.setFromUnitVectors(FWD, V2.set(nx, ny, nz).normalize());
    const spin = new THREE.Quaternion().setFromAxisAngle(FWD, Math.random() * 7); Q.multiply(spin);
    const s = { i, t: 0, p: new THREE.Vector3(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012), q: Q.clone(), s: Math.min(room, 0.42 + Math.random() * 0.16) };
    this.splats = this.splats.filter((q) => q.i !== i); this.splats.push(s);
    const c = colour(hex); this.splatMesh.instanceColor.array.set([c.r, c.g, c.b], i * 3); this.splatMesh.instanceColor.needsUpdate = true;
    this.burst(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, nx, ny, nz, hex, 9);
  }

  burst(x, y, z, nx, ny, nz, hex, n, power = 2.6) { for (let i = 0; i < n; i++) this.bit(x, y, z, nx * power + (Math.random() - 0.5) * power, ny * power + Math.random() * power, nz * power + (Math.random() - 0.5) * power, 0.03 + Math.random() * 0.035, 0.5 + Math.random() * 0.3, hex); }

  // cloud of puffs when somebody changes shape
  puff(x, y, z, r = 0.4, h = 0.8) {
    for (let i = 0; i < 16; i++) { const a = Math.random() * 7, q = Math.random(); this.bit(x + Math.cos(a) * r * 0.7, y + q * h, z + Math.sin(a) * r * 0.7, Math.cos(a) * 1.6, 0.5 + Math.random(), Math.sin(a) * 1.6, 0.1 + Math.random() * 0.12, 0.4 + Math.random() * 0.2, i % 3 ? '#ffffff' : '#ffe9b8', -1, 4); }
  }

  confetti(x, y, z) { const C = ['#ff4f9a', '#ffd23f', '#2fb6ff', '#3ddc84', '#7b5cff', '#ff8a3d']; for (let i = 0; i < 44; i++) { const a = Math.random() * 7, v = 1 + Math.random() * 2.6; this.bit(x, y + 0.6, z, Math.cos(a) * v, 2 + Math.random() * 4, Math.sin(a) * v, 0.03 + Math.random() * 0.04, 1 + Math.random() * 0.6, C[i % 6], 8, 1); } }

  clear() { this.splats = []; for (let i = 0; i < 90; i++) this.splatMesh.setMatrixAt(i, M.makeScale(0, 0, 0)); this.splatMesh.instanceMatrix.needsUpdate = true; this.bits = []; this.blobs = []; }

  update(dt) {
    const B = this.bitMesh, arr = B.instanceMatrix.array, col = B.instanceColor.array;
    let n = 0;
    const put = (x, y, z, s, c) => { if (n >= 260 || s <= 0) return; const o = n * 16; arr.fill(0, o, o + 16); arr[o] = arr[o + 5] = arr[o + 10] = s; arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1; col[n * 3] = c.r; col[n * 3 + 1] = c.g; col[n * 3 + 2] = c.b; n++; };
    this.bits = this.bits.filter((b) => {
      b.t += dt; if (b.t > b.life) return false;
      const k = Math.max(0, 1 - b.drag * dt);
      b.vx *= k; b.vz *= k; b.vy = b.vy * k - b.grav * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < 0.02 && b.vy < 0) { b.y = 0.02; b.vy *= -0.3; b.vx *= 0.6; b.vz *= 0.6; }
      put(b.x, b.y, b.z, b.size * Math.min(1, (1 - b.t / b.life) * 2.2), b.c);
      return true;
    });
    const landed = [];
    this.blobs = this.blobs.filter((b) => {
      b.t += dt; const k = Math.min(1, b.t / b.T), x = b.ax + (b.bx - b.ax) * k, y = b.ay + (b.by - b.ay) * k, z = b.az + (b.bz - b.az) * k;
      put(x, y, z, 0.085, b.c); put(x - (b.bx - b.ax) * 0.012, y, z - (b.bz - b.az) * 0.012, 0.055, b.c);
      if (k >= 1) { landed.push(b); return false; } return true;
    });
    for (const b of landed) if (b.then) b.then();
    B.count = n; B.visible = n > 0; B.instanceMatrix.needsUpdate = true; B.instanceColor.needsUpdate = true;
    if (this.splats.length) {
      for (const s of this.splats) {
        s.t += dt;
        const grow = s.t < 0.16 ? 0.4 + s.t / 0.16 * 0.75 : s.t < 0.3 ? 1.15 - (s.t - 0.16) : 1, fade = s.t > 42 ? Math.max(0, 1 - (s.t - 42) / 3) : 1;
        if (s.t < 0.4 || s.t > 42) { M.compose(s.p, s.q, S.setScalar(s.s * grow * fade)); this.splatMesh.setMatrixAt(s.i, M); this.splatMesh.instanceMatrix.needsUpdate = true; }
      }
      this.splats = this.splats.filter((s) => s.t < 45.2);
    }
  }
}

function roundedBox(w, h, d, r) {
  const g = new THREE.BoxGeometry(w, h, d, 6, 8, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    V.fromBufferAttribute(p, i);
    V2.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, V.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, V.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, V.z)));
    V.sub(V2); if (V.length() > 1e-6) V.setLength(r); V.add(V2);
    p.setXYZ(i, V.x, V.y, V.z);
  }
  g.computeVertexNormals();
  return g;
}
