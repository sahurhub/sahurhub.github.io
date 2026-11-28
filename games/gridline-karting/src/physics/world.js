// Gridline Karting - collision world (Rapier, WebAssembly).
// Rapier only does barriers and kart-to-kart contact: tyres, engine and steering are in
// kart-physics.js, which hands Rapier a velocity every step. Karts move in the ground plane with
// yaw only (no tipping over: karts are rigid and low); their height is set from the track surface.
// Other players' karts are kinematic: they push you, but you do not push them on this PC.
import RAPIER from 'rapier';

export { RAPIER };

export const G = { WALL: 0x1, KART: 0x2, REMOTE: 0x4, GHOST: 0x8 };
const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
export const GROUPS = {
  wall: groups(G.WALL, G.KART),
  kart: groups(G.KART, G.WALL | G.KART | G.REMOTE),
  kartGhost: groups(G.KART, G.WALL),          // after a reset: no contact with other karts
  remote: groups(G.REMOTE, G.KART),
  remoteGhost: groups(G.REMOTE, 0),
  camera: groups(G.GHOST, G.WALL),
};

// Barrier feel: restitution (bounce) and friction (how much they grab a sliding kart).
export const WALLS = {
  tyre: { restitution: 0.32, friction: 0.55, thick: 0.62, h: 0.9 },
  armco: { restitution: 0.12, friction: 0.18, thick: 0.25, h: 0.75 },
  foam: { restitution: 0.22, friction: 0.35, thick: 0.6, h: 0.9 },
  plastic: { restitution: 0.25, friction: 0.3, thick: 0.5, h: 0.8 },
  concrete: { restitution: 0.06, friction: 0.25, thick: 0.4, h: 1.0 },
  wall: { restitution: 0.08, friction: 0.25, thick: 0.4, h: 3.0 },
  fence: { restitution: 0.1, friction: 0.2, thick: 0.2, h: 1.6 },
};

let ready = null;
export function initRapier() {
  if (!ready) ready = RAPIER.init();
  return ready;
}

export class CollisionWorld {
  constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.dt = 1 / 120;
    this.world.timestep = this.dt;
    this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.wallCount = 0;
  }

  /** A straight barrier piece from (ax, az) to (bx, bz), standing on height y. */
  addWallSegment(type, ax, az, bx, bz, y, h, thick) {
    const t = WALLS[type] || WALLS.tyre;
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const th = thick || t.thick, hh = (h || t.h) / 2;
    const yaw = Math.atan2(dx, dz);
    const desc = RAPIER.ColliderDesc.cuboid(th / 2, hh, len / 2 + th * 0.25)
      .setTranslation((ax + bx) / 2, y + hh, (az + bz) / 2)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setRestitution(t.restitution).setFriction(t.friction)
      .setCollisionGroups(GROUPS.wall);
    this.world.createCollider(desc, this.fixed);
    this.wallCount++;
  }

  /** A polyline barrier: pts = [[x, z, y?], ...]. */
  addWall(type, pts, closed, y0 = 0, h, thick) {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const y = Math.min(p[2] !== undefined ? p[2] : y0, q[2] !== undefined ? q[2] : y0);
      this.addWallSegment(type, p[0], p[1], q[0], q[1], y, h, thick);
    }
  }

  /** A solid box (building, pillar, kart stand). */
  addBox(x, y, z, hx, hy, hz, yaw = 0, type = 'concrete') {
    const t = WALLS[type] || WALLS.concrete;
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y + hy, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setRestitution(t.restitution).setFriction(t.friction).setCollisionGroups(GROUPS.wall);
    this.world.createCollider(desc, this.fixed);
  }

  /** A pillar (round post). */
  addPost(x, y, z, radius, h, type = 'concrete') {
    const t = WALLS[type] || WALLS.concrete;
    const desc = RAPIER.ColliderDesc.cylinder(h / 2, radius).setTranslation(x, y + h / 2, z)
      .setRestitution(t.restitution).setFriction(t.friction).setCollisionGroups(GROUPS.wall);
    this.world.createCollider(desc, this.fixed);
  }

  /** A kart we simulate here (the player or an AI). */
  addKart(def, x, y, z, yaw) {
    const c = def.collider;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setGravityScale(0).setLinearDamping(0).setAngularDamping(0).setCcdEnabled(true),
    );
    body.setEnabledRotations(false, true, false, true);
    body.setEnabledTranslations(true, false, true, true);
    const oz = c.oz || 0, oy = c.hy + 0.06;
    const desc = RAPIER.ColliderDesc.roundCuboid(c.hx - 0.06, c.hy - 0.04, c.hz - 0.06, 0.06)
      .setTranslation(0, oy, oz)
      .setMassProperties(def.mass, { x: 0, y: 0.25 - oy, z: -oz }, { x: def.izz, y: def.izz, z: def.izz }, { x: 0, y: 0, z: 0, w: 1 })
      .setRestitution(0.28).setFriction(0.35)
      .setCollisionGroups(GROUPS.kart);
    const col = this.world.createCollider(desc, body);
    return { body, col };
  }

  /** Another player's kart (moved by the network). */
  addRemote(def) {
    const c = def.collider;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const desc = RAPIER.ColliderDesc.roundCuboid(c.hx - 0.06, c.hy - 0.04, c.hz - 0.06, 0.06)
      .setTranslation(0, c.hy + 0.06, c.oz || 0).setRestitution(0.28).setFriction(0.35).setCollisionGroups(GROUPS.remote);
    const col = this.world.createCollider(desc, body);
    return { body, col };
  }

  removeBody(body) { try { this.world.removeRigidBody(body); } catch (e) { /* already gone */ } }

  step() { this.world.step(); }

  /** Camera collision: how far along a ray from (o) towards (d, unit) before hitting a barrier. */
  castCamera(o, d, maxToi) {
    const ray = new RAPIER.Ray(o, d);
    const hit = this.world.castRay(ray, maxToi, true, undefined, GROUPS.camera);
    return hit ? hit.timeOfImpact : maxToi;
  }

  dispose() { try { this.world.free(); } catch (e) { /* */ } }
}

/** Glue between a KartPhysics and its Rapier body. */
export function pullFromBody(kp, body) {
  const t = body.translation(), q = body.rotation(), v = body.linvel(), w = body.angvel();
  kp.x = t.x; kp.z = t.z;
  kp.yaw = 2 * Math.atan2(q.y, q.w);
  kp.vx = v.x; kp.vz = v.z; kp.r = w.y;
}
export function pushToBody(kp, body) {
  body.setLinvel({ x: kp.vx, y: 0, z: kp.vz }, true);
  body.setAngvel({ x: 0, y: kp.r, z: 0 }, true);
}
export function placeBody(body, x, y, z, yaw) {
  body.setTranslation({ x, y, z }, true);
  body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}
