// Third-person orbit camera. Drag to look around, wheel to zoom. It pulls in when a wall is between
// the camera and the player. In vehicles it swings in behind the car unless you are dragging.
import * as THREE from 'three';

export class OrbitCamera {
  constructor(camera) {
    this.cam = camera;
    this.yaw = Math.PI;       // camera looks along -z (north) at the start
    this.pitch = 0.32;
    this.dist = 9;
    this.want = 9;
    this.target = new THREE.Vector3();
    this.lastLook = 0;
    this.mode = 'walk';
  }

  // yaw here = direction the camera faces (forward = sin, cos).
  forward() { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }

  update(dt, focus, input, collision, opts = {}) {
    const lk = input.look;
    if (lk.x || lk.y) this.lastLook = performance.now();
    this.yaw -= lk.x;
    this.pitch = Math.min(1.35, Math.max(-0.35, this.pitch + lk.y));
    if (input.zoom) this.want = Math.min(opts.maxDist || 22, Math.max(opts.minDist || 3, this.want * (input.zoom > 0 ? 1.15 : 0.87)));
    if (opts.followYaw != null && performance.now() - this.lastLook > 1200) {
      let d = opts.followYaw - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 2.5);
      if (opts.followPitch != null) this.pitch += (opts.followPitch - this.pitch) * Math.min(1, dt * 1.5);
    }
    this.target.lerp(focus, Math.min(1, dt * 14));
    if (this.target.distanceToSquared(focus) > 400) this.target.copy(focus);
    // direction from target to camera
    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp, dy = Math.sin(this.pitch), dz = -Math.cos(this.yaw) * cp;
    let d = this.want;
    if (collision) d = Math.min(d, collision.ray(this.target.x, this.target.y, this.target.z, dx, dy, dz, d) - 0.25);
    d = Math.max(1.2, d);
    this.dist += (d - this.dist) * Math.min(1, dt * (d < this.dist ? 20 : 4));
    this.cam.position.set(this.target.x + dx * this.dist, Math.max(0.35, this.target.y + dy * this.dist), this.target.z + dz * this.dist);
    this.cam.lookAt(this.target);
  }
}
