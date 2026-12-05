// SLIP STREAM - builds a car: the parts drawn by the player (body, sidepods, wings, floor) are made from their
// drawings (body.js, partgeo.js); the parts that are the same on every car come from the Sketchfab model
// "Formula F226" by CarlosCG31, CC BY (client/assets/f226.glb, tools/blender/build_f226.py) plus the helmet and
// a few small bits from client/assets/parts.glb.
// Ground frame: +X forward, +Y up, +Z right (the Blender parts are modelled on the LEFT, which is -Z here;
// right-side copies use scale.z = -1).
//
// The car is built as:
//   car                      ground frame (wheels on the ground)
//   ├─ sprung                the drawing frame, placed by the ride heights (rake): body, floor, wings, sidepods,
//   │                        halo, driver ... merged into one mesh per material
//   ├─ chassis               suspension, merged per material
//   └─ wheel x 4             each merged per material (they spin on their own)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WHEELBASE, TYRE_R, WHEEL_Y_F, WHEEL_Y_R, REF_RIDE, DRIVER, COCKPIT, ROLLHOOP, MIRROR } from './regs.js';
import { bodyGeometry } from './body.js';
import { podGeometry, wingGeometry, floorGeometry } from './partgeo.js';
import { frame, sanitize, templateSpec, podCurves } from './spec.js';
import { bodyPaintMaterial } from './paint.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// one name -> object table for all the loaded part files (the first file wins a name)
export function partLibrary(...roots) {
  const lib = {};
  for (const root of roots) root.traverse(o => { if (o.name && !(o.name in lib)) lib[o.name] = o; });
  return lib;
}

// options: merge (one mesh per material; default true), cockpit (cut the cockpit opening; default true),
// paint (a ready-made body paint material, e.g. with the livery; otherwise a plain one is made)
export function assembleCar(lib, specIn, { merge = true, cockpit = true, paint = null } = {}) {
  const spec = sanitize(specIn);
  const F = frame(spec);
  const car = new THREE.Group();
  car.name = 'car_' + spec.name;
  const owned = { geos: [], mats: [] };   // things made here, freed by car.userData.dispose()

  const sprung = new THREE.Group();
  sprung.name = 'sprung';
  sprung.position.set(0, spec.rideR, 0);
  sprung.rotation.z = F.theta;
  car.add(sprung);
  // Blender parts stored in car space were modelled with the floor at REF_RIDE
  const fixed = new THREE.Group();
  fixed.position.y = -REF_RIDE;
  sprung.add(fixed);
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  car.add(chassis);

  // materials: the player's colours, and the shared carbon / black so every part merges into the same meshes
  const bodyPaint = paint || bodyPaintMaterial(spec.color);
  if (!paint) owned.mats.push(bodyPaint);
  const mk = (name, colour) => {
    const m = findMaterial(lib, name).clone();
    m.color.set(colour);
    owned.mats.push(m);
    return m;
  };
  const second = mk('paint_secondary', spec.color2);
  const carbon = findMaterial(lib, 'carbon'), black = findMaterial(lib, 'black');
  const swapTo = { paint_primary: bodyPaint, paint_secondary: second, helmet: mk('helmet', spec.helmet), carbon, black };
  const recolour = (obj, extra) => {
    obj.traverse(m => {
      if (!m.isMesh) return;
      const swap = (mat) => (extra && extra[mat.name]) || swapTo[mat.name] || mat;
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
    return obj;
  };
  const part = (name, parent = sprung, extra = null) => {
    const src = lib[name];
    if (!src) throw new Error('missing part ' + name);
    const o = recolour(src.clone(true), extra);
    const g = new THREE.Group();
    g.add(o);
    parent.add(g);
    return g;
  };
  const mesh = (geo, mat, parent = sprung) => {
    if (!geo) return null;
    owned.geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };

  // ---- body (with the cockpit cut) and the cockpit inside
  const pitMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.85, name: 'cockpit_tub' });
  owned.mats.push(pitMat);
  const B = bodyGeometry(spec, { cockpit });
  owned.geos.push(B.geometry);
  if (bodyPaint.userData.livery) bodyPaint.userData.livery.ssPitW.value.set(B.pitW);
  const body = new THREE.Mesh(B.geometry, [bodyPaint, pitMat]);
  body.name = 'body';
  sprung.add(body);
  const { top, bot, wid } = B;
  if (B.rim) {
    const pad = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(B.rim, true, 'centripetal'), B.rim.length * 2, 0.02, 6, true);
    mesh(pad, black);
  }
  if (cockpit) {
    part('f226_seat', fixed);
    // the driver's shoulders (the rest of the driver is hidden inside the tub)
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.8, name: 'suit' });
    owned.mats.push(suitMat);
    const sh = new THREE.CapsuleGeometry(0.085, 0.24, 4, 10);
    sh.rotateX(Math.PI / 2);
    const shoulders = mesh(sh, suitMat);
    shoulders.position.set(DRIVER.helmet[0] + 0.02, DRIVER.helmet[1] - 0.17, 0);
    const helmet = part('helmet');
    helmet.position.set(DRIVER.helmet[0], DRIVER.helmet[1], 0);
    const sw = part('f226_steering', fixed);
    sw.name = 'steering';
  }

  // ---- floor and diffuser (drawn)
  const FG = floorGeometry(spec);
  mesh(FG.floor, carbon);
  mesh(FG.fins, carbon);

  // ---- sidepods (drawn)
  if (spec.pods.on) {
    const PG = podGeometry(spec);
    mesh(PG.skin, bodyPaint);
    mesh(PG.inlet, black);
  }

  // ---- wings (drawn)
  for (const which of ['fw', 'rw']) {
    if (!spec[which].on) continue;
    const WG = wingGeometry(spec, which);
    mesh(WG.elements, carbon);
    mesh(WG.plates, second);
    mesh(WG.pylons, carbon);
  }

  // ---- wheels (left modelled, right mirrored), in the ground frame
  const wheels = [];
  for (const [tag, xa, wy] of [['f', WHEELBASE, WHEEL_Y_F], ['r', 0, WHEEL_Y_R]]) {
    for (const side of [-1, 1]) {
      const wg = part('f226_wheel_' + tag, car);
      wg.position.set(xa, TYRE_R, side * wy);
      if (side > 0) wg.scale.z = -1;
      wg.name = `wheel_${tag}${side < 0 ? 'L' : 'R'}`;
      wheels.push({ g: wg, front: tag === 'f', side });
    }
  }
  // ---- suspension (F226, both sides, ground frame at the standard ride height)
  part('f226_susp_f', chassis);
  part('f226_susp_r', chassis);

  // ---- fixed parts on the body: halo (in the second colour: the body paint hides itself inside the cockpit),
  // gearbox, exhaust, rain light
  part('f226_halo', fixed, { paint_primary: second });
  part('f226_gearbox', fixed);
  part('f226_exhaust', fixed);
  part('f226_rainlight', fixed);
  // airbox intake and onboard camera sit on the drawn body
  const ix = ROLLHOOP.intakeX;
  const intake = part('f226_intake', fixed);
  intake.position.set(0, top(ix) - 0.012 - (0.98 - REF_RIDE), 0);
  const cam = part('f226_camera', fixed);
  cam.position.set(0, top(1.448) - 0.004 - (0.992 - REF_RIDE), 0);

  // ---- mirrors (F226 heads) on stalks down to the sidepods or across to the body
  part('f226_mirrors', fixed);
  {
    const P = spec.pods.on ? podCurves(spec) : null;
    for (const side of [-1, 1]) {
      const head = new THREE.Vector3(MIRROR.x, MIRROR.y, side * MIRROR.z);
      let foot;
      if (P && MIRROR.x > P.x0 && MIRROR.x < P.x1 && P.wid(MIRROR.x) > MIRROR.z + 0.02 && P.top(MIRROR.x) < MIRROR.y - 0.01) {
        foot = new THREE.Vector3(MIRROR.x, P.top(MIRROR.x) - 0.01, side * MIRROR.z);
      } else {
        const x = MIRROR.x, y = Math.min(top(x) - 0.03, MIRROR.y - 0.05);
        foot = new THREE.Vector3(x, y, side * Math.max(0.05, wid(x) * 0.8));
      }
      if (head.distanceTo(foot) > 0.01) barBetween(part('susp_bar'), head, foot);
    }
  }

  if (merge) {
    mergeInto(sprung, owned);
    mergeInto(chassis, owned);
    for (const w of wheels) mergeInto(w.g, owned);
  }
  car.userData = {
    spec, wheels, sprung, paint: bodyPaint,
    dispose() { for (const g of owned.geos) g.dispose(); for (const m of owned.mats) m.dispose(); },
  };
  return car;
}

// Place a unit bar (modelled from 0 to -1 along local Z) from p0 to p1, chord kept along the car's X axis.
export function barBetween(g, p0, p1) {
  const d = p1.clone().sub(p0), len = d.length();
  const z = d.clone().normalize().negate();
  let x = new THREE.Vector3(1, 0, 0).addScaledVector(z, -z.x);
  if (x.lengthSq() < 1e-6) x.set(0, 1, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  g.quaternion.setFromRotationMatrix(m);
  g.position.copy(p0);
  g.scale.set(1, 1, len);
  return g;
}

// Replace everything under `group` with one mesh per material (geometry baked into the group's own frame).
// Mirrored parts get their triangles turned round so they still face outwards.
export function mergeInto(group, owned = null) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const byMat = new Map();
  const meshes = [];
  group.traverse(o => { if (o.isMesh && o !== group) meshes.push(o); });
  for (const o of meshes) {
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const flip = m.determinant() < 0;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = (Array.isArray(o.material) && o.geometry.groups.length) ? o.geometry.groups
      : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0];
      if (!mat) continue;
      const g = plainGeometry(o.geometry, gr.start, gr.count);
      g.applyMatrix4(m);
      if (flip) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(g);
    }
  }
  for (const c of [...group.children]) group.remove(c);
  for (const [mat, list] of byMat) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    if (owned) owned.geos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = group.name + ':' + (mat.name || 'mat');
    group.add(mesh);
  }
}

// A float copy of (part of) a geometry with only position / normal / uv, always indexed.
function plainGeometry(src, start = 0, count = Infinity) {
  const index = src.index;
  const nIdx = index ? index.count : src.attributes.position.count;
  const s = Math.max(0, start), e = Math.min(nIdx, start + count);
  const pa = src.attributes.position, na = src.attributes.normal, ua = src.attributes.uv;
  const map = new Map(), P = [], N = [], U = [], I = [];
  for (let i = s; i < e; i++) {
    const v = index ? index.getX(i) : i;
    let k = map.get(v);
    if (k === undefined) {
      k = map.size;
      map.set(v, k);
      P.push(pa.getX(v), pa.getY(v), pa.getZ(v));
      if (na) N.push(na.getX(v), na.getY(v), na.getZ(v));
      if (ua) U.push(ua.getX(v), ua.getY(v)); else U.push(0, 0);
    }
    I.push(k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (na) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  if (!na) g.computeVertexNormals();
  return g;
}

function findMaterial(lib, name) {
  let found = null;
  for (const o of Object.values(lib)) {
    o.traverse(m => {
      if (found || !m.isMesh) return;
      for (const mat of (Array.isArray(m.material) ? m.material : [m.material])) if (mat.name === name) found = mat;
    });
    if (found) break;
  }
  return found ?? new THREE.MeshStandardMaterial({ color: 0x111111, name });
}

// sample designs (the viewer and the track demo use these)
export const SAMPLE_CARS = [templateSpec('balanced'), templateSpec('lowdrag')];
