// SKIDFIRE - everything that is drawn. Knows nothing about rules: game.js tells it what stands where.
// The light on the map was worked out in Blender and is stored in a picture, so a weak computer only has to show it.
import * as THREE from 'three';
import { loadModel, loadTexture, signTexture, flashTexture, puffTexture, holeTexture, shadowTexture, skyDome } from './look.js';
import { Hand } from './hand.js';
import { MOVES, ROW, sample, mixRows, ringAt, GUARD, ELBOW, RING } from './moves.js';
import { Figures } from './figure.js';

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
const SURFACES = ['concrete', 'layers', 'floor', 'ground', 'roof', 'plaster', 'container', 'tread', 'wood'];
const HOLES = 160, BITS = 220, PUFFS = 60, TRACERS = 12, DUMMIES = 24;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => t * t * (3 - 2 * t);

// Looking at the rifle is a list of moments: [seconds, right, up, back, and turns: up, left, tilt]. Between two moments it glides. The knife's moves are in moves.js.
// They are added to the normal way of holding the weapon. None of this touches where you aim.
const GUN_LOOK = [[0, 0, 0, 0, 0, 0, 0], [0.55, 0.015, 0.075, -0.14, 0.10, 0.92, -0.30], [1.0, 0.020, 0.080, -0.14, 0.13, 1.00, -0.24], [1.95, 0.030, 0.080, -0.14, 0.04, 1.06, -0.36], [2.25, -0.090, 0.020, -0.25, 0.06, 0.10, 0.00], [2.55, -0.240, 0.070, -0.16, 0.12, -0.95, 0.34], [3.0, -0.245, 0.075, -0.16, 0.16, -1.02, 0.26], [3.85, -0.250, 0.075, -0.16, 0.06, -1.06, 0.40], [4.6, 0, 0, 0, 0, 0, 0]];
const O = [0, 0, 0, 0, 0, 0];
// How each gun sits in your hands (all in the rifle's own space: x right, y up, -z forward). pos: [right, up, forward, turn] of the whole
// gun on screen; flash: the end of the barrel; left: where the left hand moves to from its place on the rifle; reach: from there to the
// magazine; style: the kind of reload; kick: how far the gun jumps back and up when it fires.
const KIT = {
  rifle: { flash: [0, 0.076, -0.71], left: [0, 0, 0], reach: [-0.004, -0.118, 0.205], style: 'mag', kick: [0.036, 0.028] },
  halberd: { flash: [0, 0.074, -0.815], left: [0, 0, -0.025], reach: [-0.004, -0.122, 0.236], style: 'mag', kick: [0.042, 0.036] },
  wasp: { flash: [0, 0.072, -0.423], left: [0, -0.004, 0.09], reach: [-0.004, -0.15, 0.13], style: 'mag', kick: [0.026, 0.02], pos: [0.13, -0.172, -0.25, 0.05] },
  breaker: { flash: [0, 0.090, -0.71], left: [0, -0.018, -0.025], style: 'shell', kick: [0.07, 0.09] },
  longreach: { flash: [0, 0.076, -1.01], left: [0, -0.024, -0.025], reach: [-0.004, -0.09, 0.24], style: 'mag', bolt: true, kick: [0.06, 0.07], scope: [0, -0.138, -0.2], pos: [0.15, -0.205, -0.30, 0.05] },
  pip: { flash: [0, 0.068, -0.18], pistol: true, style: 'clip', kick: [0.03, 0.10], pos: [0.1, -0.108, -0.4, 0.2] },
  mallet: { flash: [0, 0.080, -0.25], pistol: true, style: 'wheel', kick: [0.045, 0.16], pos: [0.1, -0.112, -0.4, 0.2] },
};
const BASE = [0.138, -0.178, -0.27, 0.05];
const PORT = new THREE.Vector3(0, 0.03, -0.075);              // where shells go into the shotgun (under the gun)
const span = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
const bump = (t, a, b, c, d) => span(t, a, b) * (1 - span(t, c, d));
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

  // The map: one mesh for each kind of surface, lit by its light picture. Called again to change maps (only the surface pictures
  // the new map needs and has not loaded yet are fetched). add(bytes): for the loading bar; pics: how much the pictures count for.
  async loadMap(map, add = () => {}, pics = 0) {
    const base = this.base, aniso = this.aniso, have = this.surf || (this.surf = {});
    const need = (map.mats || SURFACES).filter((n) => !have[n]);
    const [world, light, ...surf] = await Promise.all([loadModel(base + 'packed/' + map.id + '.glbz', add), loadTexture(base + 'tex/' + map.id + '_light.webp', { light: true }),
      ...need.map((n) => loadTexture(base + 'tex/' + n + '.webp', { repeat: true, aniso }))]);
    add(pics);
    need.forEach((n, i) => { have[n] = surf[i]; });
    // the old map goes (its geometry and its light picture; surface pictures are kept for later)
    for (const m of this.mapMeshes || []) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    if (this.mapLight) this.mapLight.dispose();
    this.mapMeshes = []; this.mapLight = light; this.map = map;
    for (const [name, geo] of Object.entries(world)) {
      let mat;
      if (name.startsWith('M_')) mat = new THREE.MeshBasicMaterial({ map: have[name.slice(2)], lightMap: light, lightMapIntensity: Math.PI * map.lightMax, vertexColors: true });
      else { mat = new THREE.MeshBasicMaterial({ vertexColors: true }); mat.color.setScalar(map.lightMax); if (name === 'decals') Object.assign(mat, { map: this.signs || (this.signs = signTexture(aniso)), transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false; mesh.renderOrder = name === 'decals' ? 2 : 0;
      this.scene.add(mesh); this.mapMeshes.push(mesh);
    }
    this.sunDir = new THREE.Vector3(...map.sun);
    if (this.lights) { for (const L of this.lights) L.d.position.copy(this.sunDir); this.clearEffects(); this.renderer.compile(this.scene, this.camera); }
  }
  resize() {
    const w = innerWidth || 1, h = innerHeight || 1;
    this.renderer.setPixelRatio(clamp(this.ratio, 0.4, 2));
    this.renderer.setSize(w, h);
    this.camera.aspect = this.handCam.aspect = w / h;
    this.camera.updateProjectionMatrix(); this.handCam.updateProjectionMatrix();
  }

  async load(base, map, tell) {
    let got = 0; const add = (n) => { got += n; tell(Math.min(0.97, got / 2030e3)); }, done = (p, n) => p.then((r) => { add(n); return r; });
    this.base = base; this.aniso = this.low ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tx = (n, o) => done(loadTexture(base + 'tex/' + n + '.webp', o), n.length > 10 ? 250e3 : 105e3);
    const [, rifle, knife, hands, dummy, figure, guns, sky] = await Promise.all([this.loadMap(map, add, 355e3), loadModel(base + 'packed/rifle.glbz', add), loadModel(base + 'packed/knife.glbz', add), loadModel(base + 'packed/hands.glbz', add), loadModel(base + 'packed/dummy.glbz', add), loadModel(base + 'packed/figure.glbz', add), loadModel(base + 'packed/guns.glbz', add), tx('sky')]);
    this.scene.fog = new THREE.Fog(0x9fb4c6, 70, 330);
    sky.wrapS = THREE.RepeatWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.needsUpdate = true;
    this.dome = skyDome(sky, 1 / 64); this.scene.add(this.dome);

    // ---- light for things that move: the same sun, and the sky from above
    this.lights = [];
    for (const s of [this.scene, this.hand]) {
      const h = new THREE.HemisphereLight(0xc3d6f0, 0x8d7c62, 1.9), d = new THREE.DirectionalLight(0xffe3b8, 3.6);
      d.position.copy(this.sunDir); s.add(h, d); this.lights.push({ h, d });
    }
    this.lit = 1; this.open = 1;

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
    const v = this.vm = { root: new THREE.Group(), gun: new THREE.Group(), left: new THREE.Group(), pleft: new THREE.Group(), sets: {} };
    v.right = new THREE.Group(); v.right.add(g(hands.hand_r, cloth), g(hands.sleeve_r, cloth)); v.left.add(g(hands.hand_l, cloth), g(hands.sleeve_l, cloth)); v.pleft.add(g(guns.hand_lp, cloth), g(guns.sleeve_lp, cloth));
    // every gun: its body, the magazine the left hand takes out, and the part that moves when it fires (bolt, pump, slide or cylinder)
    const kit = (id, src, pre) => {
      const s = { root: new THREE.Group(), body: g(src[pre + '_body'], metal), mag: g(src[pre + '_mag'], metal), bolt: g(src[pre + '_bolt'], metal), turn: new THREE.Group() };
      if (id === 'longreach') { s.turn.position.set(0, 0.076, 0); s.bolt.position.set(0, -0.076, 0); s.turn.add(s.bolt); s.root.add(s.body, s.mag, s.turn); }      // the bolt turns round the barrel
      else if (id === 'mallet') { s.turn.position.set(-0.012, 0.045, 0); s.bolt.position.set(0.012, -0.045, 0); s.turn.add(s.bolt); s.root.add(s.body, s.mag, s.turn); }   // the cylinder swings out to the left
      else s.root.add(s.body, s.mag, s.bolt);
      s.root.visible = false; v.gun.add(s.root); v.sets[id] = s;
    };
    kit('rifle', rifle, 'rifle'); for (const id of ['halberd', 'wasp', 'breaker', 'longreach', 'pip', 'mallet']) kit(id, guns, id);
    v.now = null;
    v.gun.add(v.right, v.left, v.pleft); v.root.add(v.gun); this.hand.add(v.root);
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

    // ---- other people
    this.figures = new Figures(this.scene, figure, ft, guns);
    this.figures.warm(this.renderer, this.camera);

    this.effects();
    this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.hand, this.handCam);
    v.flash.visible = v.flash2.visible = true; for (const s of Object.values(v.sets)) s.root.visible = true;
    this.renderer.render(this.hand, this.handCam); v.flash.visible = v.flash2.visible = false; for (const s of Object.values(v.sets)) s.root.visible = false; this.renderer.clear();      // draw every weapon once now, so that the first pull-out does not stutter
    this.useGun('rifle');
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
  // a hit on a practice dummy: foam bits fly out. On a person: grey bits of the suit and a little dust.
  spark(x, y, z, d, light, person = false) {
    const b = 0.4 + light * 0.9;
    for (let n = this.low ? 4 : 9; n--;) this.bit(x, y, z, -d[0] * 2.2 * Math.random() + (Math.random() - 0.5) * 2.4, Math.random() * 2.4, -d[2] * 2.2 * Math.random() + (Math.random() - 0.5) * 2.4, 0.016 + Math.random() * 0.018, 0.45, person ? (n % 3 ? [0.3 * b, 0.32 * b, 0.34 * b] : [0.75 * b, 0.72 * b, 0.66 * b]) : n % 3 ? [0.95 * b, 0.36 * b, 0.12 * b] : [0.9 * b, 0.85 * b, 0.7 * b]);
    if (person) this.puff(x, y, z, -d[0] * 0.6, 0.3, -d[2] * 0.6, 0.12, 0.35, 0.4, [0.6 * b, 0.58 * b, 0.55 * b]);
  }
  // where the end of the barrel appears to be (the rifle has its own camera, so the sideways part is stretched to match)
  muzzle() {
    this.vm.root.updateMatrixWorld(); V.setFromMatrixPosition(this.vm.flash.matrixWorld);
    const k = Math.tan(this.camera.fov * Math.PI / 360) / Math.tan(this.handCam.fov * Math.PI / 360);
    V.x *= k; V.y *= k; return V.applyMatrix4(this.camera.matrixWorld);
  }
  clearEffects() { this.hn = this.hi = this.holes.count = 0; this.bits = []; this.puffs = []; this.tracers = []; if (this.fire) this.fire.visible = false; }

  // ------------------------------------------------------------------ the bomb (Bomb Defusal): { x, y, z, yaw, blink 0-1, planted } or null
  drawBomb(b) {
    if (!this.bombObj) {
      const g = this.bombObj = new THREE.Group(), lam = (c) => new THREE.MeshLambertMaterial({ color: c });
      const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
      add(new THREE.BoxGeometry(0.36, 0.11, 0.24), lam(0x3c4236), 0, 0.055, 0);                                        // the case
      add(new THREE.BoxGeometry(0.2, 0.012, 0.13), lam(0x1a1c1e), -0.04, 0.116, 0);                                   // keypad
      for (const z of [-0.085, 0, 0.085]) add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10).rotateZ(Math.PI / 2), lam(0x8a7a4e), 0, 0.03, z); // canisters
      for (const [c, z] of [[0xb83a2a, -0.03], [0x2a6ab8, 0.03]]) add(new THREE.BoxGeometry(0.012, 0.012, 0.16), lam(c), 0.13, 0.112, z);   // wires
      this.bombLed = add(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }), 0.1, 0.12, -0.07);
      g.visible = false; this.scene.add(g);
      this.fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), color: new THREE.Color(1, 0.62, 0.3), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false, blending: THREE.AdditiveBlending }));
      this.fire.visible = false; this.fire.renderOrder = 8; this.scene.add(this.fire);
    }
    const g = this.bombObj; g.visible = !!b;
    if (!b) return;
    g.position.set(b.x, b.y + 0.002, b.z); g.rotation.set(0, b.yaw, b.planted ? 0 : 0.18);
    this.bombLed.material.color.setRGB(b.planted ? 1 + 5 * b.blink : 0.3, b.planted ? 0.1 + 0.4 * b.blink : 0.05, 0.05);
  }
  // the bomb goes off: a ball of fire, smoke rolling out, bits flying
  blast(x, y, z) {
    this.fireT = 0; this.fireAt = [x, y + 0.6, z]; this.fire.visible = true;
    for (let n = 0; n < 34; n++) {
      const a = Math.random() * 6.283, s = 2 + Math.random() * 7, up = Math.random();
      const hot = n < 12, c = hot ? [1, 0.48, 0.12] : [0.42, 0.4, 0.38].map((v) => v * (0.7 + Math.random() * 0.5));
      this.puff(x + Math.cos(a) * 0.6, y + 0.6 + up * 1.4, z + Math.sin(a) * 0.6, Math.cos(a) * s, 1.5 + up * 4, Math.sin(a) * s, hot ? 1.2 : 1.6 + Math.random(), hot ? 0.7 : 2.6 + Math.random() * 1.4, hot ? 0.9 : 0.55, c);
    }
    for (let n = 0; n < 40; n++) { const a = Math.random() * 6.283, s = 4 + Math.random() * 12; this.bit(x, y + 0.4, z, Math.cos(a) * s, 3 + Math.random() * 9, Math.sin(a) * s, 0.03 + Math.random() * 0.05, 1.4, n % 2 ? [1, 0.6, 0.2] : [0.2, 0.2, 0.2]); }
  }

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
    this.shadowN = n;
  }

  // ------------------------------------------------------------------ people (figure.js), each with a soft shadow under the feet
  drawPeople(list, dt, c) {
    this.place(c); this.camera.updateMatrixWorld();
    this.figures.draw(list, this.camera, dt);
    let n = this.shadowN || 0;
    for (const d of list) {
      if (n >= DUMMIES) break;
      const tip = d.alive ? 0 : Math.min(1, d.died / 0.6), k = d.alive ? (d.slide ? 1.5 : 1.15) : 1.2 + tip * 0.8, f = d.alive ? 1 : Math.max(0, 1 - Math.max(0, d.died - 1.4) / 0.6);
      let x = d.x, z = d.z;
      if (tip && d.fall) { const l = Math.hypot(d.fall[0], d.fall[1]) || 1; x += d.fall[0] / l * 0.8 * tip; z += d.fall[1] / l * 0.8 * tip; }      // under the body as it lies down
      this.shadows.setMatrixAt(n++, M.makeScale(k * f, 1, k * f).setPosition(x, d.y + 0.012, z));
    }
    this.shadows.count = n; this.shadows.instanceMatrix.needsUpdate = true;
  }
  place(c) { const cam = this.camera; cam.position.set(c.x, c.y, c.z); cam.rotation.set(c.pitch, c.yaw, c.roll || 0); const fov = c.fov || this.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } }

  // ------------------------------------------------------------------ one picture
  shot() { this.kick = 1; this.flashT = 0.045; const v = this.vm; v.flash.rotation.z = Math.random() * 6.28; v.flash.scale.setScalar(0.75 + Math.random() * 0.5); v.flash2.scale.setScalar(0.8 + Math.random() * 0.5); }

  // c: { x, y, z, yaw, pitch, roll, fov }   gun: null, or { id, speed 0-1.5, ground, slide, reload 0-1, draw 0-1, turnX, turnY, dip, empty,
  //   inspect: seconds or 0, look: which way of looking, swing: 0, 1 = slash, 2 = stab, since: seconds since the swing, side: 0 or 1, out: seconds since it was taken out, pull: which pull-out }
  render(dt, c, gun) {
    const cam = this.camera;
    this.place(c); this.dt = dt;
    this.updateEffects(dt);
    if (this.fire && this.fire.visible) { this.fireT += dt; const k = this.fireT / 0.55; if (k >= 1) this.fire.visible = false; else { this.fire.position.set(...this.fireAt); this.fire.scale.setScalar(6 + 16 * Math.sqrt(k)); this.fire.material.rotation = k * 0.6; this.fire.material.opacity = (1 - k) * (1 - k); } }
    this.renderer.info.reset(); this.renderer.clear();
    this.renderer.render(this.scene, cam);
    // through the scope you see no gun, only the picture (the scope's ring is drawn by the page on top)
    if (gun && !(gun.scope >= 0.999)) { this.poseGun(dt, c, gun); this.renderer.clearDepth(); this.renderer.render(this.hand, this.handCam); }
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

  // show only the gun in the hands, with the right left hand, and the flash at the end of its barrel
  useGun(id) {
    const v = this.vm; if (v.now === id || !v.sets[id]) return;
    if (v.now) v.sets[v.now].root.visible = false;
    v.now = id; const s = v.sets[id], K = KIT[id]; s.root.visible = true;
    v.left.visible = !K.pistol; v.pleft.visible = !!K.pistol;
    v.flash.position.set(...K.flash); v.flash2.position.set(K.flash[0], K.flash[1], K.flash[2] - (K.pistol ? 0.07 : 0.11)); v.flash2.scale.y = K.pistol ? 0.7 : 1;
  }

  poseRifle(g, s, k) {
    const v = this.vm, w = this.sway, K = KIT[g.id] || KIT.rifle, P = K.pos || BASE;
    this.useGun(g.id); const set = v.sets[g.id];
    let px = P[0] + s.x, py = P[1] + s.y, pz = P[2] + k * K.kick[0] + s.z, rx = k * K.kick[1] + s.rx, ry = P[3] + s.ry, rz = s.rz;    // sliding: the gun is held tilted, but the crosshair and the bullets do not care
    px -= w.slide * 0.018; py -= w.slide * 0.012; rz += w.slide * (K.pistol ? 0.2 : 0.30); ry += w.slide * 0.03;
    const dr = g.draw > 0 ? ease(clamp(g.draw, 0, 1)) : 0; py -= dr * 0.22; rx -= dr * 0.7;
    const L = K.left, mag = set.mag, bolt = set.bolt, hand = K.pistol ? v.pleft : v.left;
    mag.position.set(0, 0, 0); mag.rotation.set(0, 0, 0); mag.visible = K.style !== 'shell' && K.style !== 'wheel';
    hand.position.set(L ? L[0] : 0, L ? L[1] : 0, L ? L[2] : 0); hand.rotation.set(0, 0, 0);
    bolt.position.z = 0; set.turn.rotation.set(0, 0, 0); set.turn.position.z = 0;
    const r = g.reload;
    if (K.style === 'mag') {
      // the hand goes to the magazine (0.10-0.22), pulls it out (-0.38), brings a new one (0.45-0.66), back to the handguard (-0.95); the bolt at 0.78
      const up = r > 0 ? span(r, 0, 0.16) * (1 - span(r, 0.86, 1)) : 0;
      px -= up * 0.03; py += up * 0.026; rz += up * -0.42; rx += up * 0.20; ry += up * 0.16;
      if (r > 0) {
        const reach = span(r, 0.08, 0.21) * (1 - span(r, 0.70, 0.9)), away = span(r, 0.23, 0.37) * (1 - span(r, 0.44, 0.64)), R = K.reach;
        hand.position.x += R[0] * reach - 0.06 * away; hand.position.y += R[1] * reach - 0.30 * away; hand.position.z += R[2] * reach + 0.09 * away; hand.rotation.set(-0.25 * reach, 0.1 * reach, 0.35 * reach);
        mag.position.set(-0.05 * away, -0.30 * away, 0.08 * away); mag.rotation.set(0.5 * away, 0, 0.2 * away); mag.visible = !(r > 0.37 && r < 0.45);
        const tap = clamp(1 - Math.abs(r - 0.655) / 0.03, 0, 1); py += tap * 0.010; rx += tap * 0.02;
      }
      const rack = r > 0.74 && r < 0.86 ? Math.sin((r - 0.74) / 0.12 * Math.PI) : 0;
      if (K.bolt) this.boltTurn(set, g, rack, k);
      else bolt.position.z = Math.max(rack * 0.045, k * 0.034, g.empty ? 0.034 : 0);
    } else if (K.style === 'shell') this.poseShells(g, set, hand, w, (dx, dy, dz, ax, ay, az) => { px += dx; py += dy; pz += dz; rx += ax; ry += ay; rz += az; });
    else if (K.style === 'clip') {
      // the pistol: tilt, the magazine drops out of the grip, the left hand brings a new one, the slide goes forward
      const up = r > 0 ? span(r, 0, 0.12) * (1 - span(r, 0.85, 1)) : 0; rz -= up * 0.35; rx += up * 0.18; py += up * 0.02;
      if (r > 0) {
        const drop = span(r, 0.10, 0.28), low = span(r, 0.08, 0.3) * (1 - span(r, 0.42, 0.62)), back = span(r, 0.62, 0.68);
        hand.position.set(-0.03 * low, -0.16 * low, 0.05 * low); hand.rotation.set(0.4 * low, 0, 0.3 * low);
        if (r < 0.3) mag.position.set(0, -0.3 * drop, 0.02 * drop); else if (r < 0.4) mag.visible = false; else mag.position.set(-0.03 * (1 - back) * low, -0.16 * (1 - back) * low - 0.02 * (1 - back), 0.05 * (1 - back) * low);
      }
      const shut = g.empty && !(r > 0.78) ? 1 : r > 0.78 ? 1 - span(r, 0.78, 0.82) : 0;
      bolt.position.z = Math.max(k * 0.032, shut * 0.03, r > 0 && r < 0.78 && g.empty ? 0.03 : 0);
    } else if (K.style === 'wheel') {
      // the heavy pistol: muzzle up, the cylinder swings out, a speed loader goes in, the cylinder swings back
      const up = r > 0 ? span(r, 0, 0.14) * (1 - span(r, 0.86, 1)) : 0; rx += up * 0.55; rz -= up * 0.25; py += up * 0.03; px -= up * 0.02;
      if (r > 0) {
        const open = span(r, 0.06, 0.16) * (1 - span(r, 0.8, 0.88)), low = span(r, 0.1, 0.3) * (1 - span(r, 0.42, 0.64)), push = span(r, 0.62, 0.7);
        set.turn.rotation.z = open * 1.2;
        hand.position.set(-0.04 * low - 0.03 * open, -0.15 * low, 0.07 * low); hand.rotation.set(0.5 * low, 0, 0.25 * low);
        mag.visible = r > 0.36 && r < 0.74;
        // the loader rides in the left hand, then into the back of the swung-out cylinder
        mag.position.set(-0.04 * low - 0.045 * open, 0.03 - 0.15 * low, 0.04 + 0.07 * low - 0.02 * push);
      }
      set.turn.position.z = 0;
    }
    if (K.scope && g.scope > 0) { const sc = ease(g.scope), A = K.scope; px += (A[0] - px) * sc; py += (A[1] - py) * sc; pz += (A[2] - pz) * sc; rx *= 1 - sc; ry *= 1 - sc; rz *= 1 - sc; }
    v.root.position.set(px, py, pz); v.root.rotation.set(rx, ry, rz, 'YXZ');
  }

  // the sniper rifle's bolt: up, back, forward, down after every shot, and once at the end of a reload
  boltTurn(set, g, rack, k) {
    const t = g.since, cyc = g.cycle ? 1 : 0;
    let lift = 0, back = 0;
    if (cyc && t > 0.26 && t < 1.12) { lift = bump(t, 0.26, 0.38, 0.95, 1.08); back = bump(t, 0.4, 0.58, 0.72, 0.9); }
    if (rack) { lift = Math.max(lift, Math.min(1, rack * 2)); back = Math.max(back, rack); }
    set.turn.rotation.z = lift * 1.05; set.turn.position.z = back * 0.08 + k * 0.004;
  }

  // the shotgun: the pump after every shot; loading turns the gun on its side and the left hand pushes shells in one by one
  poseShells(g, set, hand, w, move) {
    const t = g.since, dt = this.dt || 0.016;
    w.load = (w.load || 0) + ((g.loading ? 1 : 0) - (w.load || 0)) * (1 - Math.exp(-10 * dt));
    let pump = 0;
    if (!g.loading && g.cycle && t > 0.1 && t < 0.62) pump = Math.sin((t - 0.1) / 0.52 * Math.PI);
    set.bolt.position.z = pump * 0.075; hand.position.z += pump * 0.075;
    const l = w.load; move(-0.01 * l, 0.03 * l, 0.01 * l, 0.16 * l, 0.12 * l, -0.55 * l);
    const kick = pump * 0.012; move(0, 0, kick, -pump * 0.02, 0, 0);
    if (l > 0.01) {
      // one shell: the hand drops for it (0-0.35), brings it up (-0.72), pushes it in (-0.88)
      const p = g.loading ? g.shell : 1, down = (1 - span(p, 0.0, 0.3)) * 0 + span(p, 0.0, 0.3) * (1 - span(p, 0.38, 0.72)), push = span(p, 0.72, 0.88);
      const hx = -0.05 * down, hy = -0.05 - 0.2 * down, hz = 0.295 + 0.03 * down - 0.035 * push;
      hand.position.x += hx * l; hand.position.y += hy * l; hand.position.z += hz * l; hand.rotation.set(0.3 * l, 0, 0.5 * l);
      set.mag.visible = g.loading && p > 0.3 && p < 0.9;
      set.mag.position.set(PORT.x + hx, PORT.y + 0.01 + (hy + 0.05), PORT.z + 0.02 + (hz - 0.295));
    }
  }
}
