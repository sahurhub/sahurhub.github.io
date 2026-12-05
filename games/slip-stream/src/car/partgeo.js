// SLIP STREAM - the drawn parts in 3D: sidepods, wings (elements, endplates, beam wing, pylons) and the floor.
// Each is made from its own drawing (spec.js: podCurves, wingGeo, floorCurves), in the drawing frame (x forward,
// y up from the floor, z sideways; three.js +z = the car's right). Parts are built for both sides unless noted.
import * as THREE from 'three';
import { podCurves, wingGeo, floorCurves, bodyCurves } from './spec.js';
import { WING, REAR_STRUCTURE } from './regs.js';
import { lerpTable } from './spec.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Join rings of points (each ring = [[x, y, z], ...], all the same length) into a surface.
// closed: each ring is a loop. capStart / capEnd: fan the first / last ring shut. orient: turn the faces so they
// point away from the middle of each ring (for closed sections).
function loft(rings, { closed = true, capStart = false, capEnd = false, orient = true } = {}) {
  const n = rings[0].length, m = rings.length;
  const pos = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  const idx = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < m - 1; i++) {
    for (let k = 0; k < segs; k++) {
      const k2 = (k + 1) % n;
      const a = i * n + k, b = i * n + k2, c = (i + 1) * n + k2, d = (i + 1) * n + k;
      idx.push(a, b, c, a, c, d);
    }
  }
  const cap = (ri, flip) => {
    const base = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (const p of rings[ri]) { cx += p[0]; cy += p[1]; cz += p[2]; }
    pos.push(cx / n, cy / n, cz / n);
    for (let k = 0; k < segs; k++) {
      const a = ri * n + k, b = ri * n + (k + 1) % n;
      if (flip) idx.push(base, b, a); else idx.push(base, a, b);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(m - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // make the faces point outwards: at the point of the middle ring furthest from its centre, the normal must point
  // away from the centre
  if (orient) {
    const mid = Math.floor(m / 2), r = rings[mid];
    let cx = 0, cy = 0, cz = 0;
    for (const p of r) { cx += p[0] / n; cy += p[1] / n; cz += p[2] / n; }
    let best = 0, bd = -1;
    for (let k = 0; k < n; k++) { const d = (r[k][0] - cx) ** 2 + (r[k][1] - cy) ** 2 + (r[k][2] - cz) ** 2; if (d > bd) { bd = d; best = k; } }
    const nr = g.attributes.normal, o = mid * n + best, p = r[best];
    if (nr.getX(o) * (p[0] - cx) + nr.getY(o) * (p[1] - cy) + nr.getZ(o) * (p[2] - cz) < 0) flipFaces(g);
  }
  return g;
}
function flipFaces(g) {
  const ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  g.index.needsUpdate = true;
  g.computeVertexNormals();
}
const mirrorZ = (g) => { const c = g.clone(); c.scale(1, 1, -1); flipFaces(c); return c; };

// ------------------------------------------------------------------------------------------------ sidepods

// The right sidepod (+z); the left one is its mirror. Returns { skin, inlet } geometries (both sides merged).
export function podGeometry(spec, { stations = 30, ring = 30 } = {}) {
  const P = podCurves(spec), C = bodyCurves(spec), FL = floorCurves(spec);
  const X = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    X.push(P.x0 + (P.x1 - P.x0) * (0.5 - 0.5 * Math.cos(Math.PI * Math.pow(t, 0.85))));
  }
  const section = (x) => {
    const yt = P.top(x), yb = Math.min(P.bot(x), yt - 0.03);
    const zi = 0.55 * Math.max(0.03, C.wid(clamp(x, C.x0, C.x1)));
    const wo = Math.max(zi + 0.03, P.wid(x));
    const yf = x > FL.x0 && x < FL.x1 ? Math.min(yb, FL.under(x) + 0.016) : Math.min(yb, 0.02);
    const h = yt - yb, w = wo - zi;
    const r = Math.min(0.32 * h, 0.45 * w), r2 = Math.min(0.5 * r, 0.3 * w);
    const zu = wo - Math.max(r2, 0.42 * w);
    const pts = [];
    const arc = (cz, cy, rad, a0, a1, k) => { for (let j = 0; j <= k; j++) { const a = a0 + (a1 - a0) * j / k; pts.push([cz + rad * Math.cos(a), cy + rad * Math.sin(a)]); } };
    pts.push([zi, yt]);
    pts.push([zi + 0.5 * (wo - r - zi), yt - 0.004]);
    arc(wo - r, yt - r, r, Math.PI / 2, 0, 6);                 // top outer corner
    arc(wo - r2, yb + r2, r2, 0, -Math.PI / 2, 4);              // bottom outer corner
    pts.push([zu, yb]);
    // undercut: the underside curves down into the floor next to the body
    for (let j = 1; j <= 6; j++) { const t = j / 6, e = 1 - Math.cos(t * Math.PI / 2); pts.push([zu + (zi + 0.01 - zu) * t, yb + (yf - yb) * e]); }
    pts.push([zi, yf]);
    pts.push([zi, (yf + yt) / 2]);
    return resampleLoop(pts, ring);
  };
  const rings = X.map(x => section(x).map(([z, y]) => [x, y, z]));
  // the back end closes to a line
  const skin = loft(rings, { capStart: true });
  // inlet: the front face is a lip going into a dark opening
  const last = rings[rings.length - 1], x1 = P.x1;
  let cz = 0, cy = 0;
  for (const p of last) { cy += p[1] / last.length; cz += p[2] / last.length; }
  const lip = last.map(p => [x1 - 0.012, cy + (p[1] - cy) * 0.86, cz + (p[2] - cz) * 0.86]);
  const deep = last.map(p => [x1 - 0.12, cy + (p[1] - cy) * 0.80, cz + (p[2] - cz) * 0.80]);
  const lipG = loft([last, lip], { orient: false });
  orientTo(lipG, [1, 0, 0]);
  const inG = loft([lip, deep], { capEnd: true, orient: false });
  // the opening faces forward-in: point the normals to +x (seen from the front)
  orientTo(inG, [1, 0, 0]);
  const both = (g) => merge([g, mirrorZ(g)]);
  return { skin: merge([both(skin), both(lipG)]), inlet: both(inG) };
}

function orientTo(g, dir) {
  const n = g.attributes.normal;
  let s = 0;
  for (let i = 0; i < n.count; i++) s += n.getX(i) * dir[0] + n.getY(i) * dir[1] + n.getZ(i) * dir[2];
  if (s < 0) flipFaces(g);
}

// resample a closed loop of [a, b] points to n points evenly spaced along its length
function resampleLoop(pts, n) {
  const P = [...pts, pts[0]];
  const d = [0];
  for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = d[d.length - 1] || 1, out = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const t = L * k / n;
    while (j < P.length - 1 && d[j] < t) j++;
    const f = (t - d[j - 1]) / Math.max(1e-9, d[j] - d[j - 1]);
    out.push([P[j - 1][0] + (P[j][0] - P[j - 1][0]) * f, P[j - 1][1] + (P[j][1] - P[j - 1][1]) * f]);
  }
  return out;
}

function merge(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, ov * 3);
    nrm.set(g.attributes.normal.array, ov * 3);
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) idx[oi + i] = ix[i] + ov;
    ov += g.attributes.position.count; oi += ix.length;
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------------------------------------ wings

// Airfoil around an element's camber line (a curve through leading edge, middle and trailing edge), as a loop of
// [x, y] points: upper side from the trailing edge to the leading edge, then the lower side back.
export function elementSection(e, n = 12, thick = 0.11) {
  const [te, mid, le] = [e.te, e.mid, e.le];
  // quadratic curve through le (t = 0), mid (t = 0.5), te (t = 1)
  const c = [2 * mid[0] - (le[0] + te[0]) / 2, 2 * mid[1] - (le[1] + te[1]) / 2];
  const at = (t) => [(1 - t) * (1 - t) * le[0] + 2 * (1 - t) * t * c[0] + t * t * te[0], (1 - t) * (1 - t) * le[1] + 2 * (1 - t) * t * c[1] + t * t * te[1]];
  const tan = (t) => { const dx = 2 * (1 - t) * (c[0] - le[0]) + 2 * t * (te[0] - c[0]), dy = 2 * (1 - t) * (c[1] - le[1]) + 2 * t * (te[1] - c[1]); const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const yt = (x) => 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4) * e.chord;
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const t = 0.5 - 0.5 * Math.cos(Math.PI * i / n);
    const p = at(t), d = tan(t), h = Math.max(0.0012, yt(t));
    // the normal that points up when the element runs backwards (-x)
    const nx = d[1], ny = -d[0];
    up.push([p[0] + nx * h, p[1] + ny * h]);
    lo.push([p[0] - nx * h, p[1] - ny * h]);
  }
  return [...up.reverse(), ...lo.slice(1, -1)];
}

// Front or rear wing: elements lofted along the span from the drawings, endplates, pylons, beam wing.
// Returns { elements, plates, pylons } geometries (merged per kind).
export function wingGeometry(spec, which, { stations = 10, sectionN = 12 } = {}) {
  const W = wingGeo(spec, which);
  const C = bodyCurves(spec);
  const front = which === 'fw';
  const zs = [];
  for (let i = -stations; i <= stations; i++) zs.push(W.tip * Math.sin(Math.PI / 2 * i / stations));
  const els = [];
  for (const e of W.els) {
    const sec = elementSection(e, sectionN);
    const rings = zs.map(z => sec.map(p => { const q = W.map(p, Math.abs(z)); return [q[0], q[1], z]; }));
    els.push(loft(rings, { capStart: true, capEnd: true }));
  }
  // endplates: the outline extruded to the plate thickness, at both tips
  const plates = [];
  const shape = new THREE.Shape(W.plate.map(([x, y]) => new THREE.Vector2(x, y)));
  const pg = new THREE.ExtrudeGeometry(shape, { depth: WING.plateT, bevelEnabled: false, curveSegments: 1 });
  const plain = toIndexed(pg);
  for (const s of [-1, 1]) {
    const g = plain.clone();
    g.translate(0, 0, s * W.tip - WING.plateT / 2);
    plates.push(g);
  }
  plain.dispose();
  // pylons
  const pylons = [];
  const m = W.els[0];
  if (front) {
    const px = m.le[0] - 0.12, top = m.le[1] + (m.te[1] - m.le[1]) * clamp((m.le[0] - px) / Math.max(0.01, m.le[0] - m.te[0]), 0, 1);
    const y0 = top + 0.01, y1 = C.bot(clamp(px, C.x0, C.x1)) + 0.02;
    if (px < C.x1 && y1 > y0 + 0.01) for (const s of [-1, 1]) pylons.push(blade(px, y0, y1, 0.10, 0.012, s * WING.fwPylonZ));
  } else {
    const px = m.le[0] - WING.rwPylonX;
    const gearTop = lerpTable(REAR_STRUCTURE.map(r => [r[0], r[2]]).reverse(), px);
    const yWing = Math.min(m.le[1], m.te[1]) + 0.01;
    if (yWing > gearTop + 0.02) for (const s of [-1, 1]) pylons.push(blade(px, gearTop - 0.02, yWing, 0.14, 0.014, s * 0.045));
    if (W.beam) {
      const b = W.beam, sec = elementSection(b, 10);
      const half = WING.beamSpan / 2;
      const rings = [-half, -half * 0.5, 0, half * 0.5, half].map(z => sec.map(([x, y]) => [x, y, z]));
      els.push(loft(rings, { capStart: true, capEnd: true }));
      // small plates holding the beam wing
      for (const s of [-1, 1]) pylons.push(blade(b.le[0] + 0.02, b.le[1] - 0.03, Math.max(b.te[1], b.le[1]) + 0.05, b.chord + 0.06, 0.008, s * half));
    }
  }
  return { elements: merge(els), plates: merge(plates), pylons: pylons.length ? merge(pylons) : null };
}

// a thin vertical blade (pylon) with its leading edge at x, from y0 up to y1, chord long, t thick, centred on z
function blade(x, y0, y1, chord, t, z) {
  const g = toIndexed(new THREE.BoxGeometry(chord, Math.max(0.005, y1 - y0), t));
  g.translate(x - chord / 2, (y0 + y1) / 2, z);
  return g;
}
function toIndexed(g) {
  const out = g.index ? g : g;
  if (!out.index) {
    const n = out.attributes.position.count, ix = new Uint32Array(n);
    for (let i = 0; i < n; i++) ix[i] = i;
    out.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}

// ------------------------------------------------------------------------------------------------ floor

// The floor: a sheet following the drawn outline; its underside is the drawn tunnel roof (flat plank down the
// middle), so the diffuser rises at the back. Diffuser fins underneath. Returns { floor, fins } geometries.
export function floorGeometry(spec, { stations = 44, across = 9 } = {}) {
  const FL = floorCurves(spec);
  const T = 0.014, PLANK = 0.10;
  const X = [];
  for (let i = 0; i <= stations; i++) X.push(FL.x0 + (FL.x1 - FL.x0) * i / stations);
  // across: z from -w to +w; underside height: plank in the middle, tunnel roof elsewhere
  const under = (x, z) => FL.under(x) * smooth(PLANK - 0.02, PLANK + 0.06, Math.abs(z));
  const rings = X.map(x => {
    const w = Math.max(0.06, FL.edge(x));
    const zz = [];
    for (let j = -across; j <= across; j++) zz.push(w * Math.sin(Math.PI / 2 * j / across));
    const bottom = zz.map(z => [x, under(x, z), z]);
    const topS = zz.slice().reverse().map(z => [x, Math.max(under(x, z), FL.under(x) * 0.6) + T, z]);
    return [...bottom, ...topS];
  });
  const floor = loft(rings, { capStart: true, capEnd: true });
  // make sure the underside faces down
  orientUnder(floor, rings, across);
  // diffuser fins: from the roof down towards the plank level over the diffuser
  const fins = [];
  const k = FL.diff.kick;
  if (k - FL.x0 > 0.1) {
    for (const zf of [0.13, 0.27]) {
      for (const s of [-1, 1]) {
        if (zf > FL.edge(FL.x0) - 0.04) continue;
        const pts = [];
        const n = 8;
        for (let i = 0; i <= n; i++) { const x = FL.x0 + (k - FL.x0) * i / n; pts.push([x, FL.under(x)]); }
        const outline = [...pts, ...pts.slice().reverse().map(([x, y]) => [x, Math.max(0.012, y * 0.25)])];
        const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
        const g = toIndexed(new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false, curveSegments: 1 }));
        g.translate(0, 0, s * zf - 0.003);
        fins.push(g);
      }
    }
  }
  return { floor, fins: fins.length ? merge(fins) : null };
}
function orientUnder(g, rings, across) {
  const mid = Math.floor(rings.length / 2), k = across;   // the bottom middle point of the middle ring
  const n = rings[0].length;
  if (g.attributes.normal.getY(mid * n + k) > 0) flipFaces(g);
}
