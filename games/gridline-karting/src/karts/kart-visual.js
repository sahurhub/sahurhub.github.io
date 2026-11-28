// Gridline Karting - a kart on screen: the GLB with its 3 levels of detail, wheels that spin and steer,
// a steering wheel the driver's hands follow (two-bone arm IK), kart / suit colours, race numbers,
// the live dash screen, chassis roll and pitch, a soft contact shadow, ghost mode.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB } from '../core/assets.js';
import { quality } from '../core/quality.js';
import { COLOURS } from '../shared/rules.js';

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

function numberTexture(num, plateColour = '#f4d21f') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = plateColour; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#111'; g.font = 'bold 84px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Rotate a bone (about its own pivot) so that the world vector `from` turns into `to`. */
function rotateBoneWorld(bone, from, to) {
  _q1.setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  bone.getWorldQuaternion(_q2);
  const parentQ = new THREE.Quaternion();
  if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
  const world = _q1.multiply(_q2);
  bone.quaternion.copy(parentQ.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

export class KartVisual {
  /** type = 'outdoor' | 'indoor' | 'hybrid'; colour index 0..7; number 1..99 */
  static async create(type, colour = 0, number = 1, opts = {}) {
    const glb = await loadGLB(`karts/${type}.glb`);
    const v = new KartVisual();
    v.init(glb, type, colour, number, opts);
    return v;
  }

  init(glb, type, colour, number, opts) {
    this.type = type;
    this.group = new THREE.Group();
    this.group.name = 'kart-' + type;
    this.body = new THREE.Group();      // rolls and pitches
    this.group.add(this.body);
    const src = SkeletonUtils.clone(glb.scene);
    const find = (re) => { let f = null; src.traverse((o) => { if (!f && re.test(o.name)) f = o; }); return f; };
    const kart = find(/^KART/) || src;
    this.camCockpit = (find(/^CAM_COCKPIT/) || { position: new THREE.Vector3(0, 0.73, -0.03) }).position.clone();
    this.camHood = (find(/^CAM_HOOD/) || { position: new THREE.Vector3(0, 0.42, 0.78) }).position.clone();
    this.lod = new THREE.LOD();
    this.levels = [];
    const col = COLOURS[colour % COLOURS.length];
    this.mats = [];
    for (let i = 0; i < 3; i++) {
      const lv = find(new RegExp('^LOD' + i + '$')) || find(new RegExp('^LOD' + i));
      if (!lv) continue;
      lv.position.set(0, 0, 0);
      const level = { node: lv, wheels: {}, steer: null, dash: null };
      lv.traverse((o) => {
        const m = o.name.match(/^WHEEL_(FL|FR|RL|RR)_/);
        if (m && o.isMesh || (m && o.children.length)) level.wheels[m[1]] = level.wheels[m[1]] || o;
        if (/^STEER_PIVOT_/.test(o.name)) level.steer = o;
        if (/^DASH_/.test(o.name)) level.dash = o;
        if (o.isMesh || o.isSkinnedMesh) {
          o.castShadow = i === 0; o.receiveShadow = i === 0;
          o.frustumCulled = !o.isSkinnedMesh;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const out = mats.map((mm) => {
            const m2 = mm.clone();
            const n = mm.name || '';
            if (n.startsWith('GK_body')) m2.color.set(col.body);
            if (n.startsWith('GK_suit')) m2.color.set(col.suit);
            if (n.startsWith('GK_NUMBER')) { m2.map = numberTexture(number); m2.color.set(0xffffff); }
            if (n.startsWith('GK_DASH')) { m2.emissive = new THREE.Color(0xffffff); m2.emissiveIntensity = 0.9; m2.color.set(0x111111); }
            this.mats.push(m2);
            return m2;
          });
          o.material = Array.isArray(o.material) ? out : out[0];
        }
      });
      // wrap each wheel in a pivot (steer about Y, spin about X)
      for (const k of Object.keys(level.wheels)) {
        const w = level.wheels[k];
        const piv = new THREE.Group();
        piv.position.copy(w.position);
        w.parent.add(piv);
        piv.add(w);
        w.position.set(0, 0, 0);
        level.wheels[k] = { piv, mesh: w, y0: piv.position.y };
      }
      if (level.steer) level.steerQ0 = level.steer.quaternion.clone();
      this.levels.push(level);
    }
    const lodD = opts.lodDistances || quality.p.lod;
    this.levels.forEach((lv, i) => { lv.node.removeFromParent(); this.lod.addLevel(lv.node, i === 0 ? 0 : lodD[i - 1]); });
    this.body.add(this.lod);
    // driver rig (LOD0 only)
    this.rig = null;
    this.lod.traverse((o) => { if (o.isSkinnedMesh && !this.driverMesh) this.driverMesh = o; });
    if (this.driverMesh) {
      const sk = this.driverMesh.skeleton;
      const bone = (n) => sk.bones.find((b) => b.name === n || b.name.startsWith(n));
      const arms = {};
      for (const s of ['L', 'R']) arms[s] = { upper: bone('upperarm_' + s), fore: bone('forearm_' + s), hand: bone('hand_' + s) };
      if (arms.L.upper && arms.R.upper) this.rig = { arms, ready: false };
    }
    // dash screen canvas (only drawn for the player's kart)
    this.dashCanvas = null;
    // contact shadow
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.3), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    blob.rotation.x = -Math.PI / 2; blob.position.set(0, 0.02, 0.12); blob.renderOrder = 1;
    this.group.add(blob);
    this.blob = blob;
    this.spin = 0;
    this.ghost = false;
  }

  /** Make this kart's dash screen live (the player's kart). */
  enableDash() {
    const lv = this.levels[0];
    if (!lv || !lv.dash) return null;
    const c = document.createElement('canvas'); c.width = 256; c.height = 176;
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;
    const m = lv.dash.material;
    m.map = t; m.emissiveMap = t; m.color.set(0xffffff); m.emissiveIntensity = 1.1; m.needsUpdate = true;
    this.dashCanvas = c; this.dashTex = t; this.dashT = 0;
    return c;
  }

  /** Draw speed, lap and timing onto the dash screen (about 8 times a second). */
  drawDash(dt, info) {
    if (!this.dashCanvas) return;
    this.dashT -= dt;
    if (this.dashT > 0) return;
    this.dashT = 0.12;
    const g = this.dashCanvas.getContext('2d');
    g.fillStyle = '#05080a'; g.fillRect(0, 0, 256, 176);
    // rev / power bar
    const f = Math.max(0, Math.min(1, info.rev || 0));
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i / 12 < f ? (i < 7 ? '#3cff6a' : i < 10 ? '#ffd21f' : '#ff3b30') : '#1b2228';
      g.fillRect(10 + i * 20, 8, 16, 14);
    }
    g.fillStyle = '#e8f6ff'; g.textAlign = 'center';
    g.font = 'bold 64px "Barlow Condensed", Arial, sans-serif';
    g.fillText(String(Math.round(info.speed || 0)), 128, 92);
    g.font = '16px Arial'; g.fillStyle = '#8fa4b3'; g.fillText(info.units || 'km/h', 128, 112);
    g.font = 'bold 22px "Barlow Condensed", Arial'; g.textAlign = 'left'; g.fillStyle = '#c8f031';
    g.fillText(info.lap || '', 10, 166);
    g.textAlign = 'right'; g.fillStyle = info.deltaColour || '#e8f6ff';
    g.fillText(info.time || '', 246, 166);
    g.textAlign = 'center'; g.fillStyle = '#e8f6ff'; g.font = 'bold 20px "Barlow Condensed", Arial';
    if (info.pos) g.fillText(info.pos, 128, 140);
    this.dashTex.needsUpdate = true;
  }

  /** Update from a physics state. k: { x, y, z, yaw, steer, spin rates, ax, ay, lift[], rumble } */
  update(dt, s, camPos, fullDetail) {
    const g = this.group;
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.yaw;
    // chassis feel: a little roll and pitch from the forces, a buzz on kerbs
    const roll = THREE.MathUtils.clamp(-(s.ay || 0) * 0.0045, -0.06, 0.06);
    const pitch = THREE.MathUtils.clamp((s.ax || 0) * 0.004, -0.04, 0.04);
    const buzz = (s.rumble || 0) * 0.006;
    this.body.rotation.set(pitch + (Math.random() - 0.5) * buzz, 0, roll + (Math.random() - 0.5) * buzz);
    this.body.position.y = (Math.random() - 0.5) * buzz * 2;
    const lvIndex = this.lod.getCurrentLevel ? this.lod.getCurrentLevel() : 0;
    const lv = this.levels[lvIndex] || this.levels[0];
    if (lv) {
      for (const [k, w] of Object.entries(lv.wheels)) {
        const front = k[0] === 'F';
        const rate = front ? (s.spinF || 0) : (s.spinR || 0);
        w.spin = (w.spin || 0) + rate * dt;
        w.mesh.rotation.x = w.spin;
        if (front) w.piv.rotation.y = (s.steer || 0) * (1 + 0.12 * Math.sign(s.steer || 0) * (k === 'FL' ? 1 : -1));
        const li = { FL: 0, FR: 1, RL: 2, RR: 3 }[k];
        w.piv.position.y = w.y0 + ((s.lift && s.lift[li]) ? 0.025 : 0);
      }
      if (lv.steer) {
        const ang = (s.steer || 0) * 1.9;
        lv.steer.quaternion.copy(lv.steerQ0).multiply(_q1.setFromAxisAngle(_v1.set(0, 1, 0), ang));
      }
    }
    if (this.rig && fullDetail && lvIndex === 0) this.solveArms();
  }

  solveArms() {
    const lv = this.levels[0];
    if (!lv || !lv.steer) return;
    const piv = lv.steer;
    this.group.updateMatrixWorld(true);
    const R = this.rig;
    if (!R.ready) {
      // remember where each hand holds the wheel (in the pivot's space) and the arm lengths
      const savedQ = piv.quaternion.clone();
      piv.quaternion.copy(lv.steerQ0); piv.updateMatrixWorld(true);
      const pivInv = piv.matrixWorld.clone().invert();
      const pivQ = piv.getWorldQuaternion(new THREE.Quaternion());
      for (const s of ['L', 'R']) {
        const a = R.arms[s];
        const hp = a.hand.getWorldPosition(new THREE.Vector3());
        a.grip = hp.applyMatrix4(pivInv);
        a.l1 = a.upper.getWorldPosition(new THREE.Vector3()).distanceTo(a.fore.getWorldPosition(new THREE.Vector3()));
        a.l2 = a.fore.getWorldPosition(new THREE.Vector3()).distanceTo(a.hand.getWorldPosition(new THREE.Vector3()));
        a.handInPiv = pivQ.clone().invert().multiply(a.hand.getWorldQuaternion(new THREE.Quaternion()));
        a.upperQ0 = a.upper.quaternion.clone(); a.foreQ0 = a.fore.quaternion.clone(); a.handQ0 = a.hand.quaternion.clone();
      }
      piv.quaternion.copy(savedQ); piv.updateMatrixWorld(true);
      R.ready = true;
    }
    const pivQ = piv.getWorldQuaternion(_q2.clone());
    for (const s of ['L', 'R']) {
      const a = R.arms[s];
      a.upper.quaternion.copy(a.upperQ0); a.fore.quaternion.copy(a.foreQ0); a.hand.quaternion.copy(a.handQ0);
      a.upper.updateMatrixWorld(true);
      const target = _v1.copy(a.grip).applyMatrix4(piv.matrixWorld);
      const A = a.upper.getWorldPosition(_v2.clone());
      const B = a.fore.getWorldPosition(_v3.clone());
      const C = a.hand.getWorldPosition(_v4.clone());
      const dir = target.clone().sub(A);
      const dist = Math.min(dir.length(), (a.l1 + a.l2) * 0.999);
      dir.normalize();
      // elbow keeps bending the way it does at rest (outwards and down)
      const pole = B.clone().sub(A); pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      const ca = (a.l1 * a.l1 + dist * dist - a.l2 * a.l2) / (2 * a.l1 * dist);
      const along = a.l1 * ca, up = Math.sqrt(Math.max(0, a.l1 * a.l1 - along * along));
      const E = A.clone().add(dir.clone().multiplyScalar(along)).add(pole.multiplyScalar(up));
      rotateBoneWorld(a.upper, B.clone().sub(A), E.clone().sub(A));
      const B2 = a.fore.getWorldPosition(new THREE.Vector3());
      const C2 = a.hand.getWorldPosition(new THREE.Vector3());
      rotateBoneWorld(a.fore, C2.clone().sub(B2), target.clone().sub(B2));
      // the hand turns with the wheel
      const want = pivQ.clone().multiply(a.handInPiv);
      const pq = new THREE.Quaternion(); a.hand.parent.getWorldQuaternion(pq);
      a.hand.quaternion.copy(pq.invert().multiply(want));
    }
  }

  setVisible(v) { this.group.visible = v; }

  /** See-through kart (ghosts, karts that have just been reset). */
  setGhost(on, opacity = 0.35) {
    if (this.ghost === on) return;
    this.ghost = on;
    for (const m of this.mats) {
      m.transparent = on || m.userData.wasTransparent;
      m.opacity = on ? opacity : 1;
      m.depthWrite = !on;
      m.needsUpdate = true;
    }
    this.blob.visible = !on;
  }

  /** Cockpit camera: shrink the driver's own head away (the camera is where the eyes are; the visor
   *  edge is drawn as a screen overlay) so the arms, hands and wheel are seen from inside the helmet. */
  setCockpit(on) {
    if (this.cockpit === on) return;
    this.cockpit = on;
    if (!this.driverMesh) return;
    const sk = this.driverMesh.skeleton;
    // only the head bone: the arms hang off the neck in this skeleton
    for (const b of sk.bones) if (b.name === 'head') b.scale.setScalar(on ? 0.001 : 1);
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.mats) { if (m.map && m.map.isCanvasTexture) m.map.dispose(); m.dispose(); }
  }
}
