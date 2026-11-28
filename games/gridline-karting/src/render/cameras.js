// Gridline Karting - the four views (C cycles): Cockpit, Chase close, Chase far, Hood. Smooth blends
// between views, FOV / distance from Settings, camera collision with walls, free look (right mouse or
// right stick), look behind (Q), the rear-view mirror, and shake on kerbs and bumps.
import * as THREE from 'three';
import { settings } from '../core/settings.js';
import { quality } from '../core/quality.js';
import { clamp, damp } from '../core/util.js';

export const VIEWS = ['Cockpit', 'Chase close', 'Chase far', 'Hood'];

export class Cameras {
  constructor(session, renderer) {
    this.s = session;
    this.renderer = renderer;
    this.camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 2000);
    this.mirror = new THREE.PerspectiveCamera(55, 4.5, 0.1, 400);
    this.view = clamp(settings.get('camera.view') | 0, 0, 3);
    this.blend = 1;
    this.fromPos = new THREE.Vector3(); this.fromQ = new THREE.Quaternion();
    this.pos = new THREE.Vector3(); this.q = new THREE.Quaternion();
    this.chaseYaw = 0; this.first = true;
    this.shake = 0;
    this.lookX = 0; this.lookY = 0;
    this.target = null;
    this.free = null;   // spectating position
    renderer.onResize = (w, h) => this.resize(w, h);
    this.resize(renderer.w, renderer.h);
  }

  resize(w, h) { this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix(); }

  follow(kart) { this.target = kart; this.first = true; }

  cycle() {
    this.fromPos.copy(this.camera.position); this.fromQ.copy(this.camera.quaternion);
    this.blend = 0;
    this.view = (this.view + 1) % 4;
    settings.set('camera.view', this.view);
    return VIEWS[this.view];
  }

  /** The rear-view mirror is shown in the cockpit and hood views (Medium / High quality). */
  mirrorOn() { return !!(settings.get('mirror') && quality.p.mirror && (this.view === 0 || this.view === 3)); }

  kick(amount) { if (settings.get('camera.shake')) this.shake = Math.min(1, this.shake + amount); }

  update(dt) {
    const k = this.target;
    const cam = this.camera;
    if (!k) return;
    const vis = k.visual.group;
    const kp = k.phys;
    const yaw = vis.rotation.y;
    const pos = vis.position;
    const inp = this.s.app.input.state;
    const lookBack = inp.lookBack;
    this.lookX = damp(this.lookX, inp.lookX || 0, 0.12, dt);
    this.lookY = damp(this.lookY, inp.lookY || 0, 0.12, dt);
    const speed = kp ? kp.speed : (k.netState ? k.netState.speed || 0 : 0);
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const dist = settings.get('camera.distance') || 1;
    if (this.first) { this.chaseYaw = yaw; this.first = false; }
    let dy = yaw - this.chaseYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.chaseYaw += dy * (1 - Math.exp(-dt * 5.5));
    const want = new THREE.Vector3(), look = new THREE.Vector3();
    const v = this.view;
    let fov = settings.get('camera.fov') || 72;
    const back = lookBack ? Math.PI : 0;
    if (v === 1 || v === 2) {
      const d = (v === 1 ? 3.3 : 5.6) * dist, h = (v === 1 ? 1.25 : 1.9) * dist;
      const cy = this.chaseYaw + back + this.lookX * Math.PI;
      want.set(pos.x - Math.sin(cy) * d, pos.y + h + this.lookY * 1.5, pos.z - Math.cos(cy) * d);
      look.set(pos.x + Math.sin(cy) * 2.2, pos.y + 0.55, pos.z + Math.cos(cy) * 2.2);
      // keep the camera out of walls
      const o = { x: pos.x, y: pos.y + 0.8, z: pos.z };
      const dir = new THREE.Vector3(want.x - o.x, want.y - o.y, want.z - o.z);
      const L = dir.length(); dir.normalize();
      const hit = this.s.cw.castCamera(o, { x: dir.x, y: dir.y, z: dir.z }, L);
      if (hit < L) want.set(o.x + dir.x * Math.max(0.6, hit - 0.25), o.y + dir.y * Math.max(0.6, hit - 0.25), o.z + dir.z * Math.max(0.6, hit - 0.25));
      fov += clamp(speed / 28, 0, 1) * 7;
    } else {
      const anchor = v === 0 ? k.visual.camCockpit : k.visual.camHood;
      const local = new THREE.Vector3(anchor.x, anchor.y + (v === 0 ? 0.06 : 0), anchor.z + (v === 0 ? 0.04 : 0));
      k.visual.body.updateMatrixWorld(true);
      want.copy(local).applyMatrix4(k.visual.body.matrixWorld);
      const headYaw = yaw + back + this.lookX * 1.6;
      // cockpit: looking a little down so the wheel, hands and dash are in view
      look.set(want.x + Math.sin(headYaw) * 10, want.y - (v === 3 ? 0.9 : 4.4) - this.lookY * 4, want.z + Math.cos(headYaw) * 10);
      fov = v === 0 ? (settings.get('camera.cockpitFov') || 78) : fov;
    }
    // shake from kerbs and hits
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const rumble = settings.get('camera.shake') ? (k.rumble || 0) * 0.012 + this.shake * 0.05 : 0;
    if (rumble > 0) { want.x += (Math.random() - 0.5) * rumble; want.y += (Math.random() - 0.5) * rumble; want.z += (Math.random() - 0.5) * rumble; }
    // place the camera
    if (v === 1 || v === 2) {
      if (this.pos.lengthSq() === 0 || this.blend < 1) this.pos.copy(want);
      else this.pos.lerp(want, 1 - Math.exp(-dt * 14));
    } else this.pos.copy(want);
    const m = new THREE.Matrix4().lookAt(this.pos, look, new THREE.Vector3(0, 1, 0));
    this.q.setFromRotationMatrix(m);
    if (v === 0 && kp) {
      // the head leans a little with the corner force
      const roll = clamp(-(kp.ay || 0) * 0.004, -0.06, 0.06);
      this.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.35);
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      cam.position.lerpVectors(this.fromPos, this.pos, e);
      cam.quaternion.slerpQuaternions(this.fromQ, this.q, e);
    } else {
      cam.position.copy(this.pos); cam.quaternion.copy(this.q);
    }
    cam.near = v === 0 ? 0.04 : 0.1;
    cam.fov = damp(cam.fov, fov, 0.2, dt);
    cam.far = quality.p.drawDist;
    cam.updateProjectionMatrix();
    // mirror: from the cockpit looking back
    if (this.mirrorOn()) {
      const mp = new THREE.Vector3(k.visual.camCockpit.x, k.visual.camCockpit.y + 0.22, k.visual.camCockpit.z - 0.45).applyMatrix4(k.visual.body.matrixWorld);
      this.mirror.position.copy(mp);
      this.mirror.lookAt(mp.x - fwd.x * 10, mp.y - 0.4, mp.z - fwd.z * 10);
      this.mirror.far = 160;
      this.mirror.updateProjectionMatrix();
    }
    // cockpit: show the visor edge overlay, hide our own head
    document.body.classList.toggle('view-cockpit', v === 0);
    k.visual.setCockpit(v === 0 && !lookBack);
  }

  renderMirror(renderer, x, y, w, h) {
    this.mirror.aspect = w / h;
    this.mirror.updateProjectionMatrix();
    renderer.renderInset(this.s.scene, this.mirror, x, y, w, h);
  }
}
