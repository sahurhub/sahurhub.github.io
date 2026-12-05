// SLIP STREAM - turns the player's drawing into a smooth 3D body.
// The side view gives the top and bottom line, the top view gives the half-width. The car is cut into slices from
// nose to tail; each slice gets a rounded cross-section (a "superellipse": 2 = oval, higher = boxier) between those
// limits, and the slices are joined into one smooth surface. Same method as tools/blender/preview_car.py.
// The cockpit is cut into the body: around the top of each slice there is a band of points that stays on the
// rounded surface away from the cockpit and drops into a tub (walls and floor) inside the opening (regs.js COCKPIT).
// Coordinates: the drawing frame (x forward, y up from the floor, z sideways).
import * as THREE from 'three';
import { curveFn, bodyCurves, cockpitHalfWidth } from './spec.js';
import { COCKPIT } from './regs.js';

export { curveFn };

const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// resample a polyline of [y, z] points to n + 1 points evenly spaced along its length
function resample(poly, n) {
  const d = [0];
  for (let i = 1; i < poly.length; i++) d.push(d[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const L = d[d.length - 1] || 1, out = [];
  let j = 1;
  for (let k = 0; k <= n; k++) {
    const t = L * k / n;
    while (j < poly.length - 1 && d[j] < t) j++;
    const f = (t - d[j - 1]) / Math.max(1e-9, d[j] - d[j - 1]);
    out.push([poly[j - 1][0] + (poly[j][0] - poly[j - 1][0]) * f, poly[j - 1][1] + (poly[j][1] - poly[j - 1][1]) * f]);
  }
  return out;
}

// options: slices (along the car), outer / band (points around each slice), cockpit (cut the opening)
export function bodyGeometry(spec, { slices = 64, outer = 40, band = 24, cockpit = true } = {}) {
  const { top, bot, wid, x0, x1 } = bodyCurves(spec);
  const e = 2 / (spec.round ?? 2.6);
  const cx0 = COCKPIT.xs[0], cx1 = COCKPIT.xs[COCKPIT.xs.length - 1], ramp = 0.035;

  // slice positions: more at the nose and tail, and every 2 cm around the cockpit
  let X = [];
  for (let i = 0; i <= slices; i++) X.push(x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(Math.PI * i / slices)));
  if (cockpit) for (let x = cx0 - 0.06; x <= cx1 + 0.061; x += 0.02) if (x > x0 + 0.02 && x < x1 - 0.02) X.push(x);
  if (cockpit) for (const x of [cx0, cx0 + ramp * 0.5, cx0 + ramp, cx1 - ramp, cx1 - ramp * 0.5, cx1]) if (x > x0 + 0.02 && x < x1 - 0.02) X.push(x);
  X.sort((a, b) => a - b);
  X = X.filter((x, i) => i === 0 || x - X[i - 1] > 0.004);
  X[0] = x0; X[X.length - 1] = x1;

  const ring = outer + band;
  const n = X.length;
  const pos = new Float32Array(n * ring * 3);
  const sOf = new Float32Array(n);
  const rimR = [], rimL = [];
  for (let i = 0; i < n; i++) {
    const x = X[i];
    const end = i === 0 || i === n - 1;
    const yt = top(x), yb = Math.min(bot(x), yt - 0.004);
    const w = end ? 0.004 : Math.max(0.004, wid(x));
    const yc = (yt + yb) / 2, hy = Math.max(0.002, (yt - yb) / 2);
    const s = (cockpit && !end) ? smooth(cx0, cx0 + ramp, x) * (1 - smooth(cx1 - ramp, cx1, x)) : 0;
    sOf[i] = s;
    // width of the top band: follows the cockpit opening near the cockpit, a fixed share of the width elsewhere
    const ow = cockpitHalfWidth(Math.min(cx1, Math.max(cx0, x)));
    const dist = x < cx0 ? cx0 - x : (x > cx1 ? x - cx1 : 0);
    const prox = cockpit ? 1 - smooth(0, 0.3, dist) : 0;
    const frac = 0.45 + (Math.min(0.85, ow / w) - 0.45) * prox;
    const zb = Math.max(0.002, frac * w);
    const ar = Math.acos(Math.min(0.999, Math.pow(zb / w, 1 / e)));
    const P = (a) => [yc + hy * spow(Math.sin(a), e), w * spow(Math.cos(a), e)];
    let k = 0;
    const put = (y, z) => { const o = (i * ring + k++) * 3; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; };
    // outer arc: left rim, down the left side, under, up the right side, right rim
    for (let j = 0; j <= outer; j++) { const [y, z] = P(Math.PI - ar + (Math.PI + 2 * ar) * j / outer); put(y, z); }
    // top band: right rim to left rim, on the surface (s = 0) or down into the cockpit tub (s = 1)
    const yRim = P(ar)[0];
    let tub = null;
    if (s > 0) {
      const floorY = Math.max(yb + 0.05, Math.min(COCKPIT.floor, yRim - 0.08));
      const zi = Math.max(0.02, zb - 0.04);
      tub = resample([[yRim, zb], [yRim - 0.012, zb - 0.01], [yRim - 0.04, zb - 0.022], [floorY + 0.035, zi + 0.004],
        [floorY, zi - 0.03], [floorY, -(zi - 0.03)], [floorY + 0.035, -(zi + 0.004)], [yRim - 0.04, -(zb - 0.022)],
        [yRim - 0.012, -(zb - 0.01)], [yRim, -zb]], band);
      if (s > 0.5) { rimR.push(new THREE.Vector3(x, yRim + 0.004, zb - 0.004)); rimL.push(new THREE.Vector3(x, yRim + 0.004, -zb + 0.004)); }
    }
    for (let j = 1; j < band; j++) {
      let [y, z] = P(ar + (Math.PI - 2 * ar) * j / band);
      if (tub) { y += (tub[j][0] - y) * s; z += (tub[j][1] - z) * s; }
      put(y, z);
    }
  }

  // faces: one quad per pair of neighbouring points on neighbouring slices; the cockpit tub gets its own group
  const paint = [], pit = [];
  for (let i = 0; i < n - 1; i++) {
    const inPit = (sOf[i] + sOf[i + 1]) / 2 > 0.02;
    for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring;
      const a = i * ring + k, b = i * ring + k2, c = (i + 1) * ring + k2, d = (i + 1) * ring + k;
      (inPit && k >= outer ? pit : paint).push(a, b, c, a, c, d);
    }
  }
  // end caps (fans to a centre point)
  const extra = [];
  for (const [i, flip] of [[0, true], [n - 1, false]]) {
    const base = n * ring + extra.length / 3;
    let cy = 0, cz = 0;
    for (let k = 0; k < ring; k++) { cy += pos[(i * ring + k) * 3 + 1]; cz += pos[(i * ring + k) * 3 + 2]; }
    extra.push(X[i], cy / ring, cz / ring);
    for (let k = 0; k < ring; k++) {
      const a = i * ring + k, b = i * ring + (k + 1) % ring;
      if (flip) paint.push(base, b, a); else paint.push(base, a, b);
    }
  }
  const all = new Float32Array(pos.length + extra.length);
  all.set(pos); all.set(extra, pos.length);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(all, 3));
  const build = (flip) => {
    const idx = flip ? [...paint, ...pit].map((v, i, arr) => (i % 3 === 1 ? arr[i + 1] : i % 3 === 2 ? arr[i - 1] : v)) : [...paint, ...pit];
    g.setIndex(idx);
    g.clearGroups();
    g.addGroup(0, paint.length, 0);
    if (pit.length) g.addGroup(paint.length, pit.length, 1);
    g.computeVertexNormals();
  };
  build(false);
  // make sure the faces point outwards: the top of a slice away from the cockpit must face up
  let probeSlice = 0, bestD = -1;
  for (let i = 1; i < n - 1; i++) { const d = sOf[i] > 0 ? -1 : Math.min(X[i] - x0, x1 - X[i]); if (d > bestD) { bestD = d; probeSlice = i; } }
  if (g.attributes.normal.array[(probeSlice * ring + outer + (band >> 1)) * 3 + 1] < 0) build(true);
  g.computeBoundingSphere();
  const rim = (rimR.length > 2) ? [...rimR, ...rimL.reverse()] : null;
  // half-width of the space inside the cockpit tub at 16 points from cx0 to cx1 (paint.js hides paint inside it)
  const pitW = new Float32Array(16);
  for (let i = 0; i < 16; i++) {
    const x = cx0 + (cx1 - cx0) * i / 15, w = Math.max(0.004, wid(x));
    pitW[i] = cockpit ? Math.min(cockpitHalfWidth(x), 0.85 * w) - 0.02 : -1;
  }
  return { geometry: g, top, bot, wid, x0, x1, rim, pitW };
}
