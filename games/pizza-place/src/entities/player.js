// Local player: walks relative to the camera, jumps, steps onto low things, bumps into walls.
export class Player {
  constructor(spawn) {
    this.x = spawn.x; this.y = 0.08; this.z = spawn.z; this.yaw = spawn.yaw;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.onGround = true; this.phase = 0; this.amt = 0; this.anim = 'idle';
    this.walk = 6; this.run = 9.5; this.r = 0.42;
  }

  teleport(x, z, yaw) { this.x = x; this.z = z; this.y = 0.3; this.vx = this.vz = this.vy = 0; if (yaw != null) this.yaw = yaw; }

  update(dt, input, camYaw, collision, canMove = true) {
    const a = canMove ? input.axis() : { x: 0, y: 0 };
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -fz, rz = fx;
    let mx = fx * a.y + rx * a.x, mz = fz * a.y + rz * a.x;
    const len = Math.hypot(mx, mz);
    const sprint = input.key('ShiftLeft') || input.key('ShiftRight') || input.touchButtons.sprint;
    const speed = (sprint ? this.run : this.walk) * Math.min(1, len);
    if (len > 0.001) { mx /= len; mz /= len; }
    const k = Math.min(1, dt * (this.onGround ? 14 : 4));
    this.vx += (mx * speed - this.vx) * k;
    this.vz += (mz * speed - this.vz) * k;
    const p = { x: this.x + this.vx * dt, z: this.z + this.vz * dt };
    collision.pushOut(p, this.r, this.y + 0.4, this.y + 1.8);
    this.x = p.x; this.z = p.z;
    // gravity, ground and jumping
    const ground = collision.groundAt(this.x, this.z, this.r, this.y);
    if (canMove && this.onGround && (input.pressed('Space') || input.pressed('touch:jump'))) { this.vy = 8.6; this.onGround = false; }
    this.vy -= 26 * dt;
    this.y += this.vy * dt;
    if (this.y <= ground) { this.y = ground; this.vy = 0; this.onGround = true; }
    else if (this.y > ground + 0.05) this.onGround = false;
    // face the way we move
    const hs = Math.hypot(this.vx, this.vz);
    if (hs > 0.4) {
      const want = Math.atan2(this.vx, this.vz);
      let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 12);
    }
    this.amt += ((hs > 0.5 ? Math.min(1, hs / 6) : 0) - this.amt) * Math.min(1, dt * 10);
    this.phase += hs * dt * 1.7;
    this.anim = !this.onGround ? 'jump' : hs > 0.5 ? 'walk' : 'idle';
    this.speed = hs;
  }
}
