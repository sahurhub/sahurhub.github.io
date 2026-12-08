// SKIDFIRE - everything that is drawn. Knows nothing about rules: game.js tells it what stands where.
// The light on the map was worked out in Blender and is stored in a picture, so a weak computer only has to show it.
import * as THREE from 'three';
import { loadModel, loadTexture, signTexture, flashTexture, puffTexture, holeTexture, shadowTexture, skyDome } from './look.js';
import { Hand } from './hand.js';
import { MOVES, ROW, sample, mixRows, ringAt, GUARD, ELBOW, RING } from './moves.js';

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
const SURFACES = ['concrete', 'layers', 'floor', 'ground', 'roof', 'plaster', 'container', 'tread', 'wood'];
const HOLES = 160, BITS = 220, PUFFS = 60, TRACERS = 12, DUMMIES = 24;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => t * t * (3 - 2 * t);

// Looking at the rifle is a list of moments: [seconds, right, up, back, and turns: up, left, tilt]. Between two moments it glides. The knife's moves are in moves.js.
// They are added to the normal way of holding the weapon. None of this touches where you aim.
const GUN_LOOK = [[0, 0, 0, 0, 0, 0, 0], [0.55, 0.015, 0.075, -0.14, 0.10, 0.92, -0.30], [1.0, 0.020, 0.080, -0.14, 0.13, 1.00, -0.24], [1.95, 0.030, 0.080, -0.14, 0.04, 1.06, -0.36], [2.25, -0.090, 0.020, -0.25, 0.06, 0.10, 0.00], [2.55, -0.240, 0.070, -0.16, 0.12, -0.95, 0.34], [3.0, -0.245, 0.075, -0.16, 0.16, -1.02, 0.26], [3.85, -0.250, 0.075, -0.16, 0.06, -1.06, 0.40], [4.6, 0, 0, 0, 0, 0, 0]];
const O = [0, 0, 0, 0, 0, 0];
function moment(list, t) {
  let i = 1; while (i < list.length - 1 && list[i][0] < t) i++;
  const a = list[i - 1], b = list[i], k = ease(clamp((t - a[0]) / (b[0] - a[0]), 0, 1));
  for (let n = 0; n < 6; n++) O[n] = a[n + 1] + (b[n + 1] - a[n + 1]) * k;
  return O;
}

export class View {
  constructor(el, low) {
    this.renderer = new THREE.WebGLRenderer({ antialias: !low, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.84;
    this.renderer.autoClear = false; this.renderer.info.autoReset = false;
    el.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.low = low; this.ratio = 1; this.fov = 78;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(this.fov, 1, 0.06, 420); this.camera.rotation.order = 'YXZ';
    this.hand = new THREE.Scene(); this.handCam = new THREE.PerspectiveCamera(56, 1, 0.01, 4);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setRatio(r) { this.ratio = r; this.resize(); }
  resize() {
    const w = innerWidth || 1, h = innerHeight || 1;
    this.renderer.setPixelRatio(clamp(this.ratio, 0.4, 2));
    this.renderer.setSize(w, h);
    this.camera.aspect = this.handCam.aspect = w / h;
    this.camera.updateProjectionMatrix(); this.handCam.updateProjectionMatrix();
  }

  async load(base, map, tell) {
    this.map = map;
    let got = 0; const add = (n) => { got += n; tell(Math.min(0.97, got / 1900e3)); }, done = (p, n) => p.then((r) => { add(n); return r; });
    const aniso = this.low ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tx = (n, o) => done(loadTexture(base + 'tex/' + n + '.webp', o), n.length > 10 ? 250e3 : 105e3);
    const [world, rifle, knife, hands, dummy, light, sky, ...surf] = await Promise.all([loadModel(base + 'packed/' + map.id + '.glbz', add), loadModel(base + 'packed/rifle.glbz', add), loadModel(base + 'packed/knife.glbz', add), loadModel(base + 'packed/hands.glbz', add), loadModel(base + 'packed/dummy.glbz', add),
      tx(map.id + '_light', { light: true }), tx('sky'), ...SURFACES.map((n) => tx(n, { repeat: true, aniso }))]);

    // ---- the map: one mesh for each kind of surface, lit by the light picture
    this.scene.fog = new THREE.Fog(0x9fb4c6, 70, 330);
    sky.wrapS = THREE.RepeatWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.needsUpdate = true;
    this.dome = skyDome(sky, 1 / 64); this.scene.add(this.dome);
    for (const [name, geo] of Object.entries(world)) {
      let mat;
      if (name.startsWith('M_')) mat = new THREE.MeshBasicMaterial({ map: surf[SURFACES.indexOf(name.slice(2))], lightMap: light, lightMapIntensity: Math.PI * map.lightMax, vertexColors: true });
      else { mat = new THREE.MeshBasicMaterial({ vertexColors: true }); mat.color.setScalar(map.lightMax); if (name === 'decals') Object.assign(mat, { map: signTexture(aniso), transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false; mesh.renderOrder = name === 'decals' ? 2 : 0;
      this.scene.add(mesh);
    }

    // ---- light for things that move: the same sun, and the sky from above
    const sun = new THREE.Vector3(...map.sun);
    this.lights = [];
    for (const s of [this.scene, this.hand]) {
      const h = new THREE.HemisphereLight(0xc3d6f0, 0x8d7c62, 1.9), d = new THREE.DirectionalLight(0xffe3b8, 3.6);
      d.position.copy(sun); s.add(h, d); this.lights.push({ h, d });
    }
    this.sunDir = sun; this.lit = 1; this.open = 1;

    // ---- practice dummies
    const soft = new THREE.MeshLambertMaterial({ vertexColors: true });
    const many = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; this.scene.add(m); return m; };
    this.dummies = many(dummy.dummy, soft, DUMMIES); this.bases = many(dummy.dummy_base, soft, DUMMIES);
    this.shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), DUMMIES);
    this.shadows.frustumCulled = false; this.shadows.renderOrder = 3; this.shadows.count = 0; this.scene.add(this.shadows);

    // ---- the rifle and hands you see yourself: a small scene of its own, drawn on top
    let env = null;
    if (!this.low) { const g = new THREE.PMREMGenerator(this.renderer), s = new THREE.Scene(); const dome = skyDome(sky, 1 / 64); s.add(dome); env = g.fromScene(s, 0.02).texture; g.dispose(); }
    const metal = this.low ? soft : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, envMap: env, envMapIntensity: 1.1 });
    const cloth = this.low ? soft : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMap: env, envMapIntensity: 1 });
    if (!this.low) metal.color.setScalar(1.9);
    const g = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m; };
    const v = this.vm = { root: new THREE.Group(), gun: new THREE.Group(), left: new THREE.Group(), mag: g(rifle.rifle_mag, metal), bolt: g(rifle.rifle_bolt, metal), body: g(rifle.rifle_body, metal) };
    v.right = new THREE.Group(); v.right.add(g(hands.hand_r, cloth), g(hands.sleeve_r, cloth)); v.left.add(g(hands.hand_l, cloth), g(hands.sleeve_l, cloth));
    v.gun.add(v.body, v.mag, v.bolt, v.right, v.left); v.root.add(v.gun); this.hand.add(v.root);
    // the knife: a hand with joints that holds it, and the same hand mirrored that only guards
    const steel = this.low ? soft : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.7, envMap: env, envMapIntensity: 1.5 }); if (!this.low) steel.color.setScalar(1.5);
    Object.assign(v, { kroot: new THREE.Group(), knife: new THREE.Group(), kh: new Hand(knife.hand_x, knife.hand_trim, cloth, cloth), arm: g(knife.sleeve_x, cloth), guard: new THREE.Group(), gh: new Hand(knife.hand_x, knife.hand_trim, cloth, cloth, true), garm: g(knife.sleeve_x, cloth) });
    v.knife.add(g(knife.knife_blade, steel), g(knife.knife_grip, metal)); v.kroot.add(v.knife, v.kh.group, v.arm); v.guard.add(v.gh.group, v.garm); this.hand.add(v.kroot, v.guard);
    v.gh.bend(GUARD.hold); v.gh.group.position.copy(GUARD.at); v.gh.group.quaternion.copy(GUARD.turn); v.garm.position.copy(GUARD.at); v.garm.quaternion.setFromUnitVectors(FWD, V.copy(GUARD.elbow).sub(GUARD.at).normalize());
    this.row = sample('hold', 0, new Float64Array(ROW)); this.rowWas = new Float64Array(ROW); this.rowNew = new Float64Array(ROW); this.doing = { name: 'hold', t: 0, mix: 1, over: 0.1 };
    this.off = [0, 0, 0, 0, 0, 0];
    const ft = flashTexture(), fm = () => new THREE.MeshBasicMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    v.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), fm()); v.flash.position.set(0, 0.076, -0.71); v.flash.visible = false; v.gun.add(v.flash);
    v.flash2 = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.09), fm()); v.flash2.position.set(0, 0.076, -0.82); v.flash2.rotation.y = Math.PI / 2; v.flash2.visible = false; v.gun.add(v.flash2);
    this.kick = 0; this.sway = { x: 0, y: 0, t: 0, slide: 0, air: 0, dip: 0, bob: 0 }; this.flashT = 0;

    this.effects();
    this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.hand, this.handCam);
    v.flash.visible = v.flash2.visible = true; this.renderer.render(this.hand, this.handCam); v.flash.visible = v.flash2.visible = false; this.renderer.clear();      // draw both weapons once now, so that the first pull-out does not stutter
    tell(1);
  }

  // ------------------------------------------------------------------ bullet holes, dust, sparks, tracers
  effects() {
    const hg = new THREE.PlaneGeometry(1, 1), ht = holeTexture();
    const kind = this.holeKind = new THREE.InstancedBufferAttribute(new Float32Array(HOLES), 1); hg.setAttribute('kind', kind);
    const hm = new THREE.MeshBasicMaterial({ map: ht, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    hm.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + kind) / 4.0, uv.y);'); };
    this.holes = new THREE.InstancedMesh(hg, hm, HOLES); this.holes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(HOLES * 3).fill(1), 3);
    this.holes.frustumCulled = false; this.holes.renderOrder = 4; this.hi = 0; this.hn = 0; this.holes.count = 0; this.scene.add(this.holes);

    this.bits = []; this.bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), BITS);
    this.bitMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3).fill(1), 3); this.bitMesh.frustumCulled = false; this.bitMesh.count = 0; this.scene.add(this.bitMesh);

    this.puffs = []; const pg = new THREE.PlaneGeometry(1, 1), fade = this.puffFade = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1); pg.setAttribute('fade', fade);
    const pm = new THREE.MeshBasicMaterial({ map: puffTexture(), transparent: true, depthWrite: false });
    pm.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float fade; varying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = fade;')
        .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0); mvPosition.xy += position.xy * instanceMatrix[0][0]; gl_Position = projectionMatrix * mvPosition;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <opaque_fragment>', 'diffuseColor.a *= vFade;\n#include <opaque_fragment>');
    };
    this.puffMesh = new THREE.InstancedMesh(pg, pm, PUFFS); this.puffMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 3).fill(1), 3); this.puffMesh.frustumCulled = false; this.puffMesh.renderOrder = 6; this.puffMesh.count = 0; this.scene.add(this.puffMesh);

    this.tracers = []; this.tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.4, 1.5), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), TRACERS);
    this.tracerMesh.frustumCulled = false; this.tracerMesh.count = 0; this.tracerMesh.renderOrder = 7; this.scene.add(this.tracerMesh);
  }

  // light: how bright it is there (0.3 in the shade, 1 in the sun)
  impact(x, y, z, nx, ny, nz, mat, light, cut = false) {
    const k = mat === 'm' ? 1 : mat === 'w' ? 2 : 0, i = this.hi; this.hi = (this.hi + 1) % HOLES; this.hn = Math.min(HOLES, this.hn + 1);
    Q.setFromUnitVectors(FWD, V.set(nx, ny, nz)); Q2.setFromAxisAngle(FWD, Math.random() * 6.28); Q.multiply(Q2);
    this.holes.setMatrixAt(i, M.compose(V2.set(x + nx * 0.004, y + ny * 0.004, z + nz * 0.004), Q, S.setScalar(cut ? 0.26 + Math.random() * 0.08 : 0.12 + Math.random() * 0.035)));
    this.holeKind.array[i] = cut ? 3 : k; this.holeKind.needsUpdate = true; this.holes.instanceColor.array.fill(0.35 + light * 0.75, i * 3, i * 3 + 3); this.holes.instanceColor.needsUpdate = true; this.holes.instanceMatrix.needsUpdate = true; this.holes.count = this.hn;
    const b = 0.35 + light;
    const c = k === 1 ? [6, 3.6, 1.4] : k === 2 ? [0.42 * b, 0.27 * b, 0.14 * b] : [0.44 * b, 0.41 * b, 0.36 * b];
    for (let n = this.low ? 4 : 8; n--;) { const v = k === 1 ? 4.5 : 2.4; this.bit(x, y, z, nx * v * Math.random() + (Math.random() - 0.5) * v, ny * v * Math.random() + Math.random() * v * 0.7, nz * v * Math.random() + (Math.random() - 0.5) * v, k === 1 ? 0.012 : 0.012 + Math.random() * 0.02, k === 1 ? 0.16 + Math.random() * 0.16 : 0.5, c); }
    if (k !== 1 && !cut) for (let n = 2; n--;) this.puff(x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, nx * (0.5 + n * 0.5), ny * 0.6 + 0.25, nz * (0.5 + n * 0.5), 0.16, 0.5 + n * 0.16, 0.5, c.map((q) => q * 1.3));
  }
  bit(x, y, z, vx, vy, vz, size, life, c) { if (this.bits.length >= BITS) this.bits.shift(); this.bits.push({ x, y, z, vx, vy, vz, size, life, t: 0, c }); }
  puff(x, y, z, vx, vy, vz, size, life, alpha, c) { if (this.puffs.length >= PUFFS) this.puffs.shift(); this.puffs.push({ x, y, z, vx, vy, vz, size, life, t: 0, alpha, c }); }
  tracer(ax, ay, az, bx, by, bz) { if (this.tracers.length >= TRACERS) this.tracers.shift(); const l = Math.hypot(bx - ax, by - ay, bz - az); if (l > 3) this.tracers.push({ ax, ay, az, dx: (bx - ax) / l, dy: (by - ay) / l, dz: (bz - az) / l, l, d: 0.6 }); }
  scrape(x, y, z, light) { const b = 0.35 + light; this.puff(x + (Math.random() - 0.5) * 0.4, y + 0.08, z + (Math.random() - 0.5) * 0.4, 0, 0.35, 0, 0.3, 0.55, 0.26, [0.5 * b, 0.46 * b, 0.4 * b]); }
  // a hit on a practice dummy: foam bits fly out
  spark(x, y, z, d, light) { const b = 0.4 + light * 0.9; for (let n = this.low ? 4 : 9; n--;) this.bit(x, y, z, -d[0] * 2.2 * Math.random() + (Math.random() - 0.5) * 2.4, Math.random() * 2.4, -d[2] * 2.2 * Math.random() + (Math.random() - 0.5) * 2.4, 0.016 + Math.random() * 0.018, 0.45, n % 3 ? [0.95 * b, 0.36 * b, 0.12 * b] : [0.9 * b, 0.85 * b, 0.7 * b]); }
  // where the end of the barrel appears to be (the rifle has its own camera, so the sideways part is stretched to match)
  muzzle() {
    this.vm.root.updateMatrixWorld(); V.setFromMatrixPosition(this.vm.flash.matrixWorld);
    const k = Math.tan(this.camera.fov * Math.PI / 360) / Math.tan(this.handCam.fov * Math.PI / 360);
    V.x *= k; V.y *= k; return V.applyMatrix4(this.camera.matrixWorld);
  }
  clearEffects() { this.hn = this.hi = this.holes.count = 0; this.bits = []; this.puffs = []; this.tracers = []; }

  updateEffects(dt) {
    let n = 0; const A = this.bitMesh.instanceMatrix.array, C = this.bitMesh.instanceColor.array;
    this.bits = this.bits.filter((b) => {
      b.t += dt; if (b.t > b.life) return false;
      b.vy -= 12 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const s = b.size * (1 - b.t / b.life * 0.6), o = n * 16; A.fill(0, o, o + 16); A[o] = A[o + 5] = A[o + 10] = s; A[o + 12] = b.x; A[o + 13] = b.y; A[o + 14] = b.z; A[o + 15] = 1; C.set(b.c, n * 3); n++;
      return true;
    });
    this.bitMesh.count = n; this.bitMesh.visible = n > 0; if (n) { this.bitMesh.instanceMatrix.needsUpdate = true; this.bitMesh.instanceColor.needsUpdate = true; }
    n = 0; const P = this.puffMesh.instanceMatrix.array, PC = this.puffMesh.instanceColor.array;
    this.puffs = this.puffs.filter((b) => {
      b.t += dt; if (b.t > b.life) return false;
      const k = b.t / b.life, dr = Math.exp(-3 * dt); b.vx *= dr; b.vy *= dr; b.vz *= dr; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const o = n * 16; P.fill(0, o, o + 16); P[o] = P[o + 5] = P[o + 10] = b.size * (1 + k * 2.6); P[o + 12] = b.x; P[o + 13] = b.y; P[o + 14] = b.z; P[o + 15] = 1; PC.set(b.c, n * 3); this.puffFade.array[n] = b.alpha * (1 - k) * Math.min(1, b.t * 30); n++;
      return true;
    });
    this.puffMesh.count = n; this.puffMesh.visible = n > 0; if (n) { this.puffMesh.instanceMatrix.needsUpdate = true; this.puffMesh.instanceColor.needsUpdate = true; this.puffFade.needsUpdate = true; }
    n = 0;
    this.tracers = this.tracers.filter((b) => {
      b.d += 210 * dt; if (b.d > b.l) return false;
      const len = Math.min(2.6, b.l - b.d); Q.setFromUnitVectors(FWD, V.set(b.dx, b.dy, b.dz)); this.tracerMesh.setMatrixAt(n++, M.compose(V2.set(b.ax + b.dx * (b.d + len / 2), b.ay + b.dy * (b.d + len / 2), b.az + b.dz * (b.d + len / 2)), Q, S.set(0.014, 0.014, len)));
      return true;
    });
    this.tracerMesh.count = n; this.tracerMesh.visible = n > 0; if (n) this.tracerMesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ practice dummies: { x, y, z, yaw, fall 0-1, push, light, flash }
  drawDummies(list) {
    let n = 0;
    for (const d of list) {
      const b = 0.3 + 0.7 * d.light, f = d.flash * 2.2;
      Q.setFromAxisAngle(UP, d.yaw + Math.PI);
      M.compose(V.set(d.x, d.y, d.z), Q, S.set(1, 1, 1)); this.bases.setMatrixAt(n, M); this.bases.instanceColor.array.fill(b, n * 3, n * 3 + 3);
      const k = d.fall < 0 ? 0 : d.fall, rock = d.push * 0.12;
      Q2.setFromEuler(E.set(-(k * 1.5 + rock), 0, 0)); Q.multiply(Q2);
      M.compose(V.set(d.x, d.y, d.z), Q, S); this.dummies.setMatrixAt(n, M); this.dummies.instanceColor.array.set([b + f, b + f * 0.5, b + f * 0.3], n * 3);
      this.shadows.setMatrixAt(n, M.makeScale(1.25, 1, 1.25).setPosition(d.x, d.y + 0.012, d.z));
      n++;
    }
    for (const m of [this.bases, this.dummies, this.shadows]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    this.bases.instanceColor.needsUpdate = this.dummies.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ one picture
  shot() { this.kick = 1; this.flashT = 0.045; const v = this.vm; v.flash.rotation.z = Math.random() * 6.28; v.flash.scale.setScalar(0.75 + Math.random() * 0.5); v.flash2.scale.setScalar(0.8 + Math.random() * 0.5); }

  // c: { x, y, z, yaw, pitch, roll, fov }   gun: null, or { id, speed 0-1.5, ground, slide, reload 0-1, draw 0-1, turnX, turnY, dip, empty,
  //   inspect: seconds or 0, look: which way of looking, swing: 0, 1 = slash, 2 = stab, since: seconds since the swing, side: 0 or 1, out: seconds since it was taken out, pull: which pull-out }
  render(dt, c, gun) {
    const cam = this.camera;
    cam.position.set(c.x, c.y, c.z); cam.rotation.set(c.pitch, c.yaw, c.roll || 0);
    const fov = c.fov || this.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.updateEffects(dt);
    this.renderer.info.reset(); this.renderer.clear();
    this.renderer.render(this.scene, cam);
    if (gun) { this.poseGun(dt, c, gun); this.renderer.clearDepth(); this.renderer.render(this.hand, this.handCam); }
  }

  poseGun(dt, c, g) {
    const v = this.vm, w = this.sway, to = (a, b, k) => a + (b - a) * (1 - Math.exp(-k * dt));
    this.kick = Math.max(0, this.kick - dt * 9); this.flashT -= dt;
    v.flash.visible = v.flash2.visible = this.flashT > 0;
    // light of the place you are in, turned so that the sun keeps its direction while you look around
    const L = this.lights[1]; L.d.intensity = 3.6 * this.lit + (this.flashT > 0 ? 2 : 0); L.h.intensity = 0.95 + 1.05 * this.open;
    L.d.position.copy(this.sunDir).applyQuaternion(Q.copy(this.camera.quaternion).invert());
    w.x = to(w.x, clamp(g.turnX * 0.0009, -0.035, 0.035), 12); w.y = to(w.y, clamp(g.turnY * 0.0009, -0.03, 0.03), 12);
    w.slide = to(w.slide, g.slide ? 1 : 0, 11); w.air = to(w.air, g.ground ? 0 : 1, 9); w.dip = to(w.dip, g.dip, 14);
    w.t += dt * (g.ground && !g.slide ? 4 + g.speed * 8.4 : 1.2); w.bob = to(w.bob, g.ground && !g.slide ? g.speed : 0, 8);
    const b = w.bob * 0.011, k = this.kick * this.kick, sn = Math.sin(w.t), cs = Math.cos(w.t * 2), idle = Math.sin(performance.now() * 0.0016) * 0.0012;
    // looking at the rifle. It starts and stops quickly but without a jump.
    const want = g.inspect > 0 && g.id !== 'knife' ? moment(GUN_LOOK, g.inspect) : null, f = this.off, q = 1 - Math.exp(-24 * dt);
    for (let n = 0; n < 6; n++) f[n] += ((want ? want[n] : 0) - f[n]) * q;
    const s = { x: sn * b - w.x + f[0], y: -Math.abs(Math.cos(w.t)) * b * 1.1 + idle + w.y * 0.6 - w.dip * 0.035 + w.air * 0.008 + f[1], z: f[2], rx: w.y * 1.2 - w.dip * 0.06 + f[3], ry: w.x * 1.6 + f[4], rz: sn * b * 1.3 - w.x * 1.4 + f[5] };
    const knife = g.id === 'knife'; v.root.visible = !knife; v.kroot.visible = v.guard.visible = knife;
    if (knife) this.poseKnife(dt, g, s); else this.poseRifle(g, s, k);
  }

  poseKnife(dt, g, s) {
    const v = this.vm, w = this.sway, d = this.doing, r = this.row;
    let name = 'hold', t = 0;
    const hit = g.swing === 2 ? 'stab' : 'slash' + g.side;
    if (g.inspect > 0) { name = g.look; t = g.inspect; } else if (g.swing && g.since < MOVES[hit].len) { name = hit; t = g.since; } else if (g.out < MOVES[g.pull].len) { name = g.pull; t = g.out; }
    // a new move takes over from wherever the hand is. Pulling it out starts from nothing.
    if (name !== d.name || t < d.t - 0.02) { this.rowWas.set(r); d.mix = name === g.pull ? 1 : 0; d.over = name.startsWith('s') ? 0.028 : name === 'hold' ? 0.16 : 0.10; }
    d.name = name; d.t = t; d.mix = Math.min(1, d.mix + dt / d.over);
    sample(name, t, this.rowNew); if (d.mix < 1) mixRows(this.rowWas, this.rowNew, ease(d.mix), r); else r.set(this.rowNew);
    // hand, knife in the hand, sleeve towards the elbow
    const h = v.kh.group; h.position.set(r[0], r[1], r[2]).sub(RING); h.quaternion.set(r[3], r[4], r[5], r[6]).normalize(); v.kh.bend(r.subarray(7, 20));
    v.knife.position.copy(ringAt(r, V)).applyQuaternion(h.quaternion).add(h.position); v.knife.quaternion.set(r[20], r[21], r[22], r[23]).normalize().premultiply(h.quaternion);
    v.arm.position.copy(h.position); v.arm.quaternion.setFromUnitVectors(FWD, V.copy(ELBOW).sub(RING).sub(h.position).normalize().addScaledVector(V2.set(0, 0, 1).applyQuaternion(h.quaternion), 0.9).normalize());      // half towards the elbow, half straight on from the hand
    v.kroot.position.set(RING.x + s.x - w.slide * 0.01, RING.y + s.y - w.slide * 0.006, RING.z + s.z); v.kroot.rotation.set(s.rx, s.ry, s.rz + w.slide * 0.22, 'YXZ');
    v.guard.position.set(s.x * 0.3, s.y * 0.4 - r[27] * 0.24 - w.slide * 0.015, 0); v.guard.rotation.set(s.rx * 0.2, 0, w.slide * 0.1);
  }

  poseRifle(g, s, k) {
    const v = this.vm, w = this.sway;
    let px = 0.138 + s.x, py = -0.178 + s.y, pz = -0.27 + k * 0.036 + s.z, rx = k * 0.028 + s.rx, ry = 0.05 + s.ry, rz = s.rz;    // sliding: the rifle is held tilted, but the crosshair and the bullets do not care
    px -= w.slide * 0.018; py -= w.slide * 0.012; rz += w.slide * 0.30; ry += w.slide * 0.03;
    // taking it out, and reloading: the left hand swaps the magazine
    const dr = g.draw > 0 ? ease(clamp(g.draw, 0, 1)) : 0; py -= dr * 0.22; rx -= dr * 0.7;
    const r = g.reload, up = r > 0 ? ease(clamp(r / 0.16, 0, 1)) * ease(clamp((1 - r) / 0.14, 0, 1)) : 0;
    px -= up * 0.03; py += up * 0.026; rz += up * -0.42; rx += up * 0.20; ry += up * 0.16;
    v.mag.position.set(0, 0, 0); v.mag.rotation.set(0, 0, 0); v.mag.visible = true; v.left.position.set(0, 0, 0); v.left.rotation.set(0, 0, 0);
    if (r > 0) {
      // the hand goes to the magazine (0.10-0.22), pulls it out (-0.38), brings a new one (0.45-0.66), back to the handguard (-0.95); the bolt at 0.78
      const reach = ease(clamp((r - 0.08) / 0.13, 0, 1)) * (1 - ease(clamp((r - 0.70) / 0.2, 0, 1)));
      const away = ease(clamp((r - 0.23) / 0.14, 0, 1)) * (1 - ease(clamp((r - 0.44) / 0.20, 0, 1)));
      v.left.position.set(-0.004 * reach - 0.06 * away, -0.118 * reach - 0.30 * away, 0.205 * reach + 0.09 * away); v.left.rotation.set(-0.25 * reach, 0.1 * reach, 0.35 * reach);
      v.mag.position.set(-0.05 * away, -0.30 * away, 0.08 * away); v.mag.rotation.set(0.5 * away, 0, 0.2 * away); v.mag.visible = !(r > 0.37 && r < 0.45);
      const tap = clamp(1 - Math.abs(r - 0.655) / 0.03, 0, 1); py += tap * 0.010; rx += tap * 0.02;
    }
    const rack = r > 0.74 && r < 0.86 ? Math.sin((r - 0.74) / 0.12 * Math.PI) : 0; v.bolt.position.z = Math.max(rack * 0.045, k * 0.034, g.empty ? 0.034 : 0);
    v.root.position.set(px, py, pz); v.root.rotation.set(rx, ry, rz, 'YXZ');
  }
}
