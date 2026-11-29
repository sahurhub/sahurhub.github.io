// World: builds every static part (restaurant, town, houses) plus the state-driven props, and keeps the
// shared materials. Also hides roofs while the local player is inside a building.
import * as THREE from 'three';
import { LabelAtlas } from '../render/geo.js';
import { Assets } from '../render/assets.js';
import { Collision } from '../engine/collide.js';
import { TABLES, BUILDING } from '../../shared/map.js';
import { buildRestaurant } from './restaurant.js';
import { buildTown } from './town.js';
import { Houses } from './houses.js';
import { Dynamic } from './dynamic.js';

export class World {
  constructor(renderer, quality) {
    this.collision = new Collision();
    const scene = renderer.scene;
    const ctx = this.ctx = {
      scene, renderer, quality, collision: this.collision, tables: TABLES,
      atlas: new LabelAtlas(1024, 256, 64),
      matWorld: new THREE.MeshLambertMaterial({ vertexColors: true }),
      matGlass: renderer.glowMaterial(0xbfe3f7, 0xffd27a, { extra: { transparent: true, opacity: 0.38, depthWrite: false } }),
      mats: {
        brick: Assets.texMaterial('brick'), wood: Assets.texMaterial('woodfloor'), concrete: Assets.texMaterial('concrete'),
        grass: Assets.texMaterial('grass'), asphalt: Assets.texMaterial('asphalt'), roof: Assets.texMaterial('roof'),
      },
    };
    this.restaurant = buildRestaurant(ctx);
    buildTown(ctx);
    this.houses = new Houses(ctx);
    this.dynamic = new Dynamic(ctx);
    scene.add(ctx.atlas.mesh());
  }

  insideRestaurant(x, z) {
    return x > BUILDING.minX - 0.2 && x < BUILDING.maxX + 0.2 && z > BUILDING.minZ - 0.2 && z < BUILDING.maxZ + 0.2;
  }

  update(dt, wallTime, simTime, focus, buildHouse) {
    this.restaurant.roof.visible = !this.insideRestaurant(focus.x, focus.z);
    this.houses.updateRoofs(focus.x, focus.z, buildHouse);
    if (this.ctx.clouds) this.ctx.clouds.position.x = ((wallTime * 0.8) % 520) - 260 + 260;
    this.dynamic.tick(simTime);
  }
}
