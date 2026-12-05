// SLIP STREAM - a car design ("spec"): templates, tidying, the ride-height frame, the parts worked out from their
// drawings, the regulations check and the weight. Plain JavaScript (no three.js), so the server can run exactly
// the same checks later (stage 6). Frames and fixed numbers: see regs.js. Everything in a spec is in the drawing
// frame (x forward from the rear axle, y up from the floor, z = half-width).
//
// Every part has its own drawing (docs/PLAN-2026-CAR.md):
// spec = {
//   v: 2, name,
//   top, bottom: [[x, y], ...]   body side view: top line and underside, nose and tail shared
//   width: [[x, halfWidth], ...] body top view (one half, mirrored)
//   round                        body cross-section: 2 = oval, 5 = boxy
//   pods: { on, top, bottom, width }     sidepods: side view top line and underside (undercut), top view outer
//                                        edge; x from the back end to the inlet (shared by the three lines)
//   fw, rw: { on, els, le, te, plate }   wings. els: elements, each [trailing edge, middle, leading edge] in the
//                                        side view (the wing's middle section; main element first). le / te: the
//                                        wing seen from above: [z, d] from the middle (z = 0) to the tip, d = how far
//                                        the leading / trailing edge sits forward of the middle section's.
//                                        plate: endplate outline [dx, dy] from the tip section's leading edge.
//   rw.beam                              beam wing element [te, mid, le] or null
//   floor: { edge, under }               floor: top view edge [x, halfWidth], side view underside [x, height of the
//                                        tunnel roof above the plank]; x from the diffuser exit to the floor's front
//   rideF, rideR                 ride height (m) at the front and rear axle
//   ballastX                     where the ballast sits (m from the rear axle)
//   color, color2, helmet        '#rrggbb'
//   livery                       painted livery or null
// }
import { WHEELBASE, TYRE_R, WHEEL_W_F, WHEEL_W_R, WHEEL_Y_F, WHEEL_Y_R, REGS, WING, REAR_STRUCTURE, REAR_STRUCTURE_TOP,
  REAR_STRUCTURE_END, COCKPIT, ROLLHOOP, HALO, DRIVER, SUSP_F, MIRROR, RANGES, DRAW_LIMITS } from './regs.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const r3 = (v) => Math.round(v * 1000) / 1000;
const copy = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------------------------------------ curves

// Smooth curve through (x, v) control points (Catmull-Rom), returned as a function x -> v.
export function curveFn(points, samples = 240) {
  const P = points.map(p => [p[0], p[1]]);
  const n = P.length;
  if (n < 2) return () => (n ? P[0][1] : 0);
  if (n === 2) return (x) => lerpTable(P, x);
  const ext = [[2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]], ...P,
    [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]]];
  const per = Math.max(4, Math.ceil(samples / (n - 1)));
  const xs = [], vs = [];
  for (let i = 1; i < ext.length - 2; i++) {
    const [p0, p1, p2, p3] = [ext[i - 1], ext[i], ext[i + 1], ext[i + 2]];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      for (let d = 0; d < 2; d++) {
        const v = 0.5 * ((2 * p1[d]) + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 +
          (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3);
        (d === 0 ? xs : vs).push(v);
      }
    }
  }
  xs.push(P[n - 1][0]); vs.push(P[n - 1][1]);
  // keep x increasing (the drawing tool only allows points in order)
  const idx = xs.map((x, i) => i).sort((a, b) => xs[a] - xs[b]);
  const X = idx.map(i => xs[i]), V = idx.map(i => vs[i]);
  return (x) => {
    if (x <= X[0]) return V[0];
    if (x >= X[X.length - 1]) return V[V.length - 1];
    let lo = 0, hi = X.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X[m] <= x) lo = m; else hi = m; }
    const t = (x - X[lo]) / Math.max(1e-9, X[hi] - X[lo]);
    return V[lo] + (V[hi] - V[lo]) * t;
  };
}

// straight-line interpolation through [x, v] points (clamped at the ends)
export function lerpTable(tbl, x) {
  if (x <= tbl[0][0]) return tbl[0][1];
  for (let i = 1; i < tbl.length; i++) {
    if (x <= tbl[i][0]) {
      const t = (x - tbl[i - 1][0]) / (tbl[i][0] - tbl[i - 1][0]);
      return tbl[i - 1][1] + (tbl[i][1] - tbl[i - 1][1]) * t;
    }
  }
  return tbl[tbl.length - 1][1];
}

// cockpit opening half-width at x (0 outside the opening)
export function cockpitHalfWidth(x) {
  const { xs, hw } = COCKPIT;
  if (x < xs[0] || x > xs[xs.length - 1]) return 0;
  return lerpTable(xs.map((v, i) => [v, hw[i]]), x);
}

// ------------------------------------------------------------------------------------------------ templates

// Balanced = the F226 as it is (measured in Blender, tools/blender/build_f226.py)
const F226 = {
  v: 2, name: 'Balanced', round: 2.6, rideF: 0.032, rideR: 0.05,
  top: [[0.0, 0.52], [0.15, 0.66], [0.4, 0.78], [0.7, 0.875], [1.0, 0.935], [1.3, 0.955], [1.47, 0.952], [1.56, 0.80],
    [1.68, 0.715], [1.95, 0.705], [2.3, 0.69], [2.6, 0.66], [2.9, 0.63], [3.3, 0.585], [3.7, 0.522], [4.1, 0.431],
    [4.4, 0.345], [4.69, 0.24]],
  bottom: [[0.0, 0.30], [0.25, 0.10], [0.6, 0.03], [2.1, 0.03], [2.4, 0.13], [2.7, 0.22], [3.2, 0.265], [3.7, 0.275],
    [4.1, 0.255], [4.45, 0.21], [4.69, 0.16]],
  width: [[0.0, 0.10], [0.1, 0.13], [0.3, 0.18], [0.5, 0.215], [0.7, 0.27], [0.9, 0.30], [1.1, 0.32], [1.3, 0.34],
    [1.5, 0.36], [1.8, 0.355], [2.1, 0.33], [2.3, 0.30], [2.6, 0.25], [3.0, 0.215], [3.5, 0.18], [4.0, 0.145],
    [4.4, 0.115], [4.69, 0.07]],
  pods: { on: true,
    top: [[0.05, 0.29], [0.5, 0.375], [0.9, 0.445], [1.3, 0.54], [1.75, 0.575], [2.2, 0.565]],
    bottom: [[0.05, 0.22], [0.45, 0.12], [1.0, 0.105], [1.6, 0.115], [1.95, 0.16], [2.2, 0.205]],
    width: [[0.05, 0.17], [0.5, 0.37], [0.9, 0.575], [1.3, 0.66], [1.75, 0.70], [2.05, 0.67], [2.2, 0.62]] },
  fw: { on: true,
    els: [[[4.41, 0.135], [4.52, 0.112], [4.63, 0.112]],
      [[4.31, 0.188], [4.375, 0.163], [4.44, 0.150]],
      [[4.24, 0.236], [4.285, 0.214], [4.33, 0.200]]],
    le: [[0, 0], [0.30, -0.12], [0.55, -0.24], [0.86, -0.36]],
    te: [[0, 0], [0.30, -0.10], [0.55, -0.16], [0.86, -0.20]],
    plate: [[0.16, -0.03], [0.14, 0.12], [0.02, 0.215], [-0.22, 0.245], [-0.45, 0.22], [-0.485, 0.06], [-0.40, -0.035]] },
  rw: { on: true,
    els: [[[-0.47, 0.778], [-0.355, 0.766], [-0.237, 0.773]],
      [[-0.615, 0.855], [-0.54, 0.815], [-0.465, 0.796]]],
    le: [[0, 0], [0.30, 0], [0.552, 0]],
    te: [[0, 0], [0.30, 0], [0.552, 0]],
    plate: [[0.01, 0.11], [-0.30, 0.115], [-0.50, 0.105], [-0.50, -0.25], [-0.42, -0.44], [-0.10, -0.44], [0.01, -0.30]],
    beam: [[-0.529, 0.385], [-0.47, 0.362], [-0.411, 0.36]] },
  floor: {
    edge: [[-0.35, 0.365], [0.2, 0.37], [0.37, 0.375], [0.47, 0.69], [1.0, 0.705], [1.6, 0.725], [2.1, 0.75], [2.4, 0.82],
      [2.62, 0.875], [2.75, 0.88]],
    under: [[-0.35, 0.215], [-0.05, 0.165], [0.25, 0.065], [0.5, 0.05], [1.8, 0.05], [2.3, 0.08], [2.75, 0.19]] },
  ballastX: 1.7, color: '#c0281e', color2: '#15161a', helmet: '#f2f2f2', livery: null,
};

// turn a wing element [te, mid, le] about its leading edge (deg, + = trailing edge up)
function turnEl(el, deg) {
  const a = -deg * D2R, [cx, cy] = el[2];
  return el.map(([x, y]) => [r3(cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a)), r3(cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a))]);
}
const shift = (pts, dx, dy) => pts.map(([x, y]) => [r3(x + dx), r3(y + dy)]);

function lowDrag() {
  const s = copy(F226);
  Object.assign(s, { name: 'Low drag', round: 2.3, rideF: 0.038, rideR: 0.048, ballastX: 1.6,
    color: '#1a4fc4', color2: '#e8e8e8', helmet: '#ffd23f' });
  s.fw.els = [turnEl(s.fw.els[0], 2), turnEl(shift(s.fw.els[1], 0, -0.006), 4)];
  s.rw.els = [turnEl(s.rw.els[0], -1), turnEl(shift(s.rw.els[1], 0, -0.008), -10)];
  s.rw.beam = null;
  s.pods.width = s.pods.width.map(([x, w]) => [x, r3(Math.max(0.17, w * 0.9))]);
  s.pods.top = s.pods.top.map(([x, y]) => [x, r3(y - 0.02)]);
  s.floor.under = [[-0.35, 0.165], [-0.05, 0.13], [0.25, 0.06], [0.5, 0.05], [1.8, 0.05], [2.3, 0.08], [2.75, 0.19]];
  return s;
}
function highDownforce() {
  const s = copy(F226);
  Object.assign(s, { name: 'High downforce', round: 2.8, rideF: 0.03, rideR: 0.068, ballastX: 1.9,
    color: '#14a06a', color2: '#111317', helmet: '#f2f2f2' });
  const fw = s.fw.els;
  s.fw.els = [turnEl(fw[0], -1), turnEl(shift(fw[1], 0, 0.004), 0), turnEl(shift(fw[2], 0.004, 0.012), 0),
    [[4.175, 0.302], [4.21, 0.278], [4.245, 0.262]]];
  s.rw.els = [turnEl(s.rw.els[0], 5), turnEl(shift(s.rw.els[1], 0, 0.016), 10)];
  s.rw.beam = turnEl(s.rw.beam, 4);
  s.floor.under = [[-0.35, 0.25], [-0.05, 0.19], [0.25, 0.07], [0.5, 0.048], [1.8, 0.048], [2.3, 0.08], [2.75, 0.19]];
  return s;
}

// ---- quick wing changes for the panels (they change the drawing, so the board shows them)
// angle of a wing's main element (deg, trailing edge up)
export function wingAngle(spec, which) { return elementOf(spec[which].els[0]).angle; }
// turn the whole wing (every element) about the main element's leading edge so the main element sits at deg
export function setWingAngle(spec, which, deg) {
  const w = spec[which], d = deg - wingAngle(spec, which);
  if (Math.abs(d) < 1e-6) return;
  const a = -d * D2R, [cx, cy] = w.els[0][2], c = Math.cos(a), sn = Math.sin(a);
  w.els = w.els.map(e => e.map(([x, y]) => [r3(cx + (x - cx) * c - (y - cy) * sn), r3(cy + (x - cx) * sn + (y - cy) * c)]));
}
// add a flap just behind and above the last element (a slot gap of about 1.3 cm), up to the rule's limit
export function addFlap(spec, which) {
  const w = spec[which], max = (which === 'fw' ? REGS.fwEls : REGS.rwEls)[1];
  if (w.els.length >= max) return false;
  const last = elementOf(w.els[w.els.length - 1]);
  const ch = Math.max(0.05, last.chord * 0.85), a = (last.angle + 9) * D2R;
  const le = [last.te[0] + 0.15 * ch, last.te[1] + 0.013];
  const te = [le[0] - ch * Math.cos(a), le[1] + ch * Math.sin(a)];
  const mid = [(le[0] + te[0]) / 2 - 0.06 * ch * Math.sin(a), (le[1] + te[1]) / 2 - 0.06 * ch * Math.cos(a)];
  w.els.push([te, mid, le].map(([x, y]) => [r3(x), r3(y)]));
  return true;
}
export function removeFlap(spec, which) {
  const w = spec[which], min = (which === 'fw' ? REGS.fwEls : REGS.rwEls)[0];
  if (w.els.length <= min) return false;
  w.els.pop();
  return true;
}
export function setBeam(spec, on) { spec.rw.beam = on ? copy(F226.rw.beam) : null; }

const TEMPLATES = { balanced: F226, lowdrag: lowDrag(), downforce: highDownforce() };
export const TEMPLATE_NAMES = { balanced: 'Balanced', lowdrag: 'Low drag', downforce: 'High downforce' };

export function templateSpec(key = 'balanced') {
  return copy(TEMPLATES[key] || TEMPLATES.balanced);
}

// ------------------------------------------------------------------------------------------------ tidying

export function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
export function setPath(obj, path, v) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = v;
}

const finitePts = (pts) => (Array.isArray(pts) ? pts : [])
  .filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(p => [p[0], p[1]]);

// a line of points sorted along x (or z): clamped, at least `gap` apart, between min and max points
function cleanLine(pts, def, { x0 = DRAW_LIMITS.x0, x1 = DRAW_LIMITS.x1, lo = 0, hi = DRAW_LIMITS.yMax, min = 3, max = 40, gap = 0.02 } = {}) {
  const raw = finitePts(pts);
  if (raw.length < min || raw.length > max) return copy(def);
  const ok = raw.map(p => [clamp(p[0], x0, x1), clamp(p[1], lo, hi)]).sort((a, b) => a[0] - b[0]);
  const res = [];
  for (const p of ok) if (!res.length || p[0] - res[res.length - 1][0] >= gap) res.push(p);
  return res.length >= min ? res : copy(def);
}
// lines that share their first and last x (the first line decides)
function shareEnds(lines) {
  const x0 = lines[0][0][0], x1 = lines[0][lines[0].length - 1][0];
  for (const L of lines.slice(1)) {
    L[0][0] = x0; L[L.length - 1][0] = x1;
    while (L.length > 2 && L[1][0] - x0 < 0.02) L.splice(1, 1);
    while (L.length > 2 && x1 - L[L.length - 2][0] < 0.02) L.splice(L.length - 2, 1);
  }
}
// a wing element: exactly 3 points [te, mid, le] in order along x
function cleanEl(el, def) {
  const e = cleanLine(el, def, { lo: -0.05, hi: DRAW_LIMITS.yMax, min: 3, max: 3, gap: 0.008 });
  return e.length === 3 ? e : copy(def);
}
// a closed outline (endplate)
function cleanPoly(pts, def) {
  const raw = finitePts(pts);
  if (raw.length < 3 || raw.length > 16) return copy(def);
  return raw.map(p => [clamp(p[0], -1.2, 1.2), clamp(p[1], -1.2, 1.2)]);
}

function cleanWing(s, t, which) {
  const front = which === 'fw';
  const [nMin, nMax] = front ? REGS.fwEls : REGS.rwEls;
  const w = (s && typeof s === 'object') ? s : {};
  const out = { on: typeof w.on === 'boolean' ? w.on : t.on };
  let els = Array.isArray(w.els) ? w.els.slice(0, 6).map((e, i) => cleanEl(e, t.els[Math.min(i, t.els.length - 1)])) : null;
  if (!els || els.length < 2) els = copy(t.els);
  els.sort((a, b) => b[2][0] - a[2][0]);   // main element (furthest forward) first
  out.els = els.slice(0, Math.max(nMax, 2));
  if (out.els.length < nMin) out.els = copy(t.els);
  const plan = { x0: 0, x1: 1.0, lo: -0.9, hi: 0.9, min: 2, max: 12 };
  out.le = cleanLine(w.le, t.le, plan);
  out.te = cleanLine(w.te, t.te, plan);
  for (const L of [out.le, out.te]) { L[0] = [0, 0]; }
  out.le[out.le.length - 1][0] = Math.max(0.1, out.le[out.le.length - 1][0]);
  shareEnds([out.le, out.te]);
  out.plate = cleanPoly(w.plate, t.plate);
  if (!front) out.beam = w.beam === null ? null : (Array.isArray(w.beam) ? cleanEl(w.beam, t.beam || F226.rw.beam) : (t.beam ? copy(t.beam) : null));
  return out;
}

// Returns a clean copy: defaults filled in, numbers clamped, points sorted, shared ends lined up.
// Anything sent by a player (or loaded from storage) goes through this first. Old (v1) designs were drawn for the
// old, longer car and cannot fit the 2026 chassis, so they become the Balanced (F226) car with their own name,
// colours and paint.
export function sanitize(input) {
  const t = templateSpec();
  const s0 = (input && typeof input === 'object') ? input : {};
  const s = s0.v === 2 ? s0 : { ...t, name: s0.name, color: s0.color, color2: s0.color2, helmet: s0.helmet, livery: s0.livery };
  const v1 = false;
  const out = { v: 2 };
  out.name = (typeof s.name === 'string' ? s.name : t.name).replace(/[\u0000-\u001f]/g, '').slice(0, 24) || 'My car';
  // body
  out.top = cleanLine(s.top, t.top);
  out.bottom = cleanLine(s.bottom, t.bottom);
  out.width = cleanLine(s.width, t.width, { lo: DRAW_LIMITS.wMin, hi: DRAW_LIMITS.wMax });
  shareEnds([out.top, out.bottom, out.width]);
  for (const end of [0, -1]) {
    const i = end === 0 ? 0 : out.top.length - 1, j = end === 0 ? 0 : out.bottom.length - 1;
    if (out.top[i][1] < out.bottom[j][1] + 0.005) out.top[i][1] = out.bottom[j][1] + 0.005;
  }
  const R = (key, d) => clamp(num(getPath(s, key), d), RANGES[key][0], RANGES[key][1]);
  out.round = R('round', t.round);
  out.rideF = R('rideF', t.rideF);
  out.rideR = R('rideR', t.rideR);
  const on = (o, d) => (o && typeof o.on === 'boolean' ? o.on : d);
  // sidepods
  const sp = (!v1 && s.pods && typeof s.pods === 'object') ? s.pods : {};
  const podLim = { x0: -0.4, x1: 3.0 };
  out.pods = { on: on(s.pods, true),
    top: cleanLine(sp.top, t.pods.top, { ...podLim, lo: 0.05, hi: 0.95 }),
    bottom: cleanLine(sp.bottom, t.pods.bottom, { ...podLim, lo: 0.0, hi: 0.9 }),
    width: cleanLine(sp.width, t.pods.width, { ...podLim, lo: 0.05, hi: 1.0 }) };
  shareEnds([out.pods.top, out.pods.bottom, out.pods.width]);
  // wings
  out.fw = cleanWing(v1 ? { on: on(s.fw, true) } : s.fw, t.fw, 'fw');
  out.rw = cleanWing(v1 ? { on: on(s.rw, true) } : s.rw, t.rw, 'rw');
  // floor
  const fl = (!v1 && s.floor && typeof s.floor === 'object') ? s.floor : {};
  out.floor = {
    edge: cleanLine(fl.edge, t.floor.edge, { x0: -1.0, x1: 3.4, lo: 0.05, hi: 0.95 }),
    under: cleanLine(fl.under, t.floor.under, { x0: -1.0, x1: 3.4, lo: 0.0, hi: 0.45 }) };
  shareEnds([out.floor.edge, out.floor.under]);
  out.ballastX = R('ballastX', t.ballastX);
  const col = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
  out.color = col(s.color, t.color);
  out.color2 = col(s.color2, t.color2);
  out.helmet = col(s.helmet, t.helmet);
  // livery: two PNG pictures and up to 24 decals (numbers / text)
  out.livery = null;
  const lv = s.livery;
  if (lv && typeof lv === 'object') {
    const png = (v) => (typeof v === 'string' && v.startsWith('data:image/png;base64,') && v.length < 700000 ? v : null);
    const decals = (Array.isArray(lv.decals) ? lv.decals : []).filter(d => d && typeof d.text === 'string' && d.text.trim())
      .slice(0, 24).map(d => ({
        view: d.view === 'top' ? 'top' : 'side', text: d.text.replace(/[\u0000-\u001f]/g, '').slice(0, 12),
        x: clamp(num(d.x, 1.8), DRAW_LIMITS.x0, DRAW_LIMITS.x1), v: clamp(num(d.v, 0.4), -1.2, 1.2),
        h: clamp(num(d.h, 0.25), 0.04, 0.8), color: col(d.color, '#ffffff'), outline: !!d.outline,
      }));
    const side = png(lv.side), top = png(lv.top);
    if (side || top || decals.length) out.livery = { side, top, decals };
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ frame

// Drawing frame -> ground frame. theta > 0 = nose up. Rotation about the point on the floor above the rear axle.
export function frame(spec) {
  const th = Math.asin(clamp((spec.rideF - spec.rideR) / WHEELBASE, -0.2, 0.2));
  const c = Math.cos(th), sn = Math.sin(th);
  return {
    theta: th,
    toWorld: (x, y) => [x * c - y * sn, spec.rideR + x * sn + y * c],
    toDraw: (X, Y) => { const dy = Y - spec.rideR; return [X * c + dy * sn, -X * sn + dy * c]; },
  };
}

// ------------------------------------------------------------------------------------------------ parts

export function bodyCurves(spec) {
  const top = curveFn(spec.top), bot = curveFn(spec.bottom), wid = curveFn(spec.width);
  const x0 = spec.top[0][0], x1 = spec.top[spec.top.length - 1][0];
  return { top, bot, wid, x0, x1 };
}

export function podCurves(spec) {
  const p = spec.pods;
  return { top: curveFn(p.top), bot: curveFn(p.bottom), wid: curveFn(p.width), x0: p.top[0][0], x1: p.top[p.top.length - 1][0] };
}

// Floor: outline, area, the tunnel throat (lowest roof) and the diffuser (the roof rising towards the back).
export function floorCurves(spec) {
  const f = spec.floor;
  const edge = curveFn(f.edge), under = curveFn(f.under);
  const x0 = f.edge[0][0], x1 = f.edge[f.edge.length - 1][0];
  const n = 60;
  let area = 0, mx = 0, tH = Infinity, tX = (x0 + x1) / 2;
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, w = Math.max(0, edge(x)), dA = 2 * w * (x1 - x0) / n * (i === 0 || i === n ? 0.5 : 1);
    area += dA; mx += dA * x;
    const u = under(x);
    if (i > n * 0.15 && i < n * 0.9 && u < tH) { tH = u; tX = x; }
  }
  // diffuser: from the back end forward to where the roof comes down to the throat
  let kick = x0;
  for (let i = 0; i <= n; i++) { const x = x0 + (tX - x0) * i / n; kick = x; if (under(x) <= tH + 0.006) break; }
  const exit = under(x0), len = Math.max(0.01, kick - x0);
  const angle = Math.atan2(Math.max(0, exit - tH), len) / D2R;
  return { edge, under, x0, x1, area, xc: area > 0 ? mx / area : 1.4, throat: { h: tH, x: tX },
    diff: { kick, len, exit, angle }, inlet: under(x1) - tH };
}

// One wing element from its three points [te, mid, le]: chord, angle (deg, trailing edge up), camber (fraction of
// the chord; + = curved for downforce: the middle sits below the chord line).
export function elementOf(el) {
  const [te, mid, le] = el;
  const dx = te[0] - le[0], dy = te[1] - le[1], chord = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / chord, uy = dy / chord;
  const camber = ((mid[0] - le[0]) * -uy + (mid[1] - le[1]) * ux) / chord;
  return { te, mid, le, chord, angle: Math.atan2(dy, -dx) / D2R, camber };
}

// A wing worked out from its drawings. The side view is the middle section; the top view moves and scales it along
// the span. at(z) = { xl (leading edge x), s (scale), c (chord) }; map(p, z) moves a middle-section point to z.
export function wingGeo(spec, which) {
  const w = spec[which];
  const els = w.els.map(elementOf);
  const rootLE = els[0].le, rootTE = els[els.length - 1].te;
  const c0 = Math.max(0.05, rootLE[0] - rootTE[0]);
  const tip = w.le[w.le.length - 1][0];
  const fle = curveFn(w.le), fte = curveFn(w.te);
  const at = (z) => {
    const xl = rootLE[0] + fle(z), xt = rootTE[0] + fte(z), c = Math.max(0.03, xl - xt);
    return { xl, s: c / c0, c };
  };
  const map = (p, z) => { const a = at(z); return [a.xl + (p[0] - rootLE[0]) * a.s, rootLE[1] + (p[1] - rootLE[1]) * a.s]; };
  let S = 0, sw = 0, thin = Infinity;
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const z = tip * i / n, a = at(z), k = (i === 0 || i === n) ? 0.5 : 1;
    S += 2 * a.c * tip / n * k;
    thin = Math.min(thin, rootLE[0] + fle(z) - (rootTE[0] + fte(z)));
  }
  // sweep of the quarter-chord line from the middle to the tip
  sw = Math.atan2(-(0.75 * fle(tip) + 0.25 * fte(tip)), Math.max(0.05, tip)) / D2R;
  const tipLE = [rootLE[0] + fle(tip), rootLE[1]];
  const plate = w.plate.map(p => [tipLE[0] + p[0], tipLE[1] + p[1]]);
  let pTop = -Infinity, pBot = Infinity;
  for (const p of plate) { pTop = Math.max(pTop, p[1]); pBot = Math.min(pBot, p[1]); }
  const beam = (which === 'rw' && w.beam) ? elementOf(w.beam) : null;
  // every point of the wing in the side view (all sections, endplate, beam wing) for the rules
  const pts = [...plate];
  for (const z of [0, tip * 0.5, tip]) for (const e of els) pts.push(map(e.le, z), map(e.mid, z), map(e.te, z));
  if (beam) pts.push(beam.le, beam.te);
  return { which, els, rootLE, rootTE, c0, tip, span: 2 * tip + WING.plateT, at, map, S, cm: S / Math.max(0.05, 2 * tip),
    sweep: sw, thin, plate, tipLE, plateH: Math.max(0, pTop - pBot), beam, pts };
}

// Surface area (m2) and its centre (x) of the body, from rounded slices (same shape as body.js).
export function bodyArea(spec, C = bodyCurves(spec)) {
  const e = 2 / spec.round, n = 60, ring = 24;
  const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
  let area = 0, mx = 0, prevX = null, prevP = 0;
  for (let i = 0; i <= n; i++) {
    const x = C.x0 + (C.x1 - C.x0) * i / n;
    const w = Math.max(0.004, C.wid(x)), hy = Math.max(0.002, (C.top(x) - C.bot(x)) / 2);
    let p = 0, py = null, pz = null;
    for (let k = 0; k <= ring; k++) {
      const a = 2 * Math.PI * k / ring, y = hy * spow(Math.sin(a), e), z = w * spow(Math.cos(a), e);
      if (py !== null) p += Math.hypot(y - py, z - pz);
      py = y; pz = z;
    }
    if (prevX !== null) { const dA = (p + prevP) / 2 * (x - prevX); area += dA; mx += dA * (x + prevX) / 2; }
    prevX = x; prevP = p;
  }
  return { area, cx: area > 0 ? mx / area : 1.5 };
}

// Sidepod volume (both, m3) and its centre, the part outside the body
export function podVolume(spec, C = bodyCurves(spec), P = podCurves(spec)) {
  let vol = 0, mx = 0;
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const x = P.x0 + (P.x1 - P.x0) * i / n;
    const a = 2 * Math.max(0, P.wid(x) - 0.8 * Math.max(0, C.wid(clamp(x, C.x0, C.x1)))) * Math.max(0, P.top(x) - P.bot(x)) * 0.85;
    const dV = a * (P.x1 - P.x0) / n * (i === 0 || i === n ? 0.5 : 1);
    vol += dV; mx += dV * x;
  }
  return { vol, cx: vol > 0 ? mx / vol : (P.x0 + P.x1) / 2 };
}

// ------------------------------------------------------------------------------------------------ weight

// Simple weight model: a fixed base (chassis, engine, gearbox, driver), the body shell by its surface area and the
// parts by their size. Ballast tops it up to the minimum weight; the player chooses where the ballast sits.
export function massOf(spec, C = bodyCurves(spec)) {
  const items = [];
  items.push(['Chassis, engine and driver', 528, 1.5]);
  const { area, cx } = bodyArea(spec, C);
  items.push(['Body', area * 9, cx]);
  const FL = floorCurves(spec);
  items.push(['Floor and diffuser', 4.6 * FL.area, FL.xc]);
  items.push(['Wheels', 64, WHEELBASE / 2]);
  for (const [key, name] of [['fw', 'Front wing'], ['rw', 'Rear wing']]) {
    if (!spec[key].on) continue;
    const W = wingGeo(spec, key);
    const kg = 20 * W.S * (W.els.reduce((s, e) => s + e.chord, 0) / W.c0) * 0.75 + 2 * 3 * WING.plateT * 50 * Math.max(0.05, W.plateH);
    items.push([name, kg, W.rootLE[0] - 0.5 * W.c0 + (key === 'fw' ? -0.15 : 0)]);
    if (W.beam) items.push(['Beam wing', 1.5, W.beam.le[0] - W.beam.chord / 2]);
  }
  if (spec.pods.on) {
    const pv = podVolume(spec, C);
    items.push(['Sidepods', 28 * pv.vol / 0.42, pv.cx]);
  }
  const bare = items.reduce((s, it) => s + it[1], 0);
  const ballast = Math.max(0, REGS.minWeight - bare);
  if (ballast > 0) items.push(['Ballast', ballast, spec.ballastX]);
  const total = bare + ballast;
  const moment = items.reduce((s, it) => s + it[1] * it[2], 0);
  const front = clamp(moment / (WHEELBASE * total), 0, 1);
  return { items, bare, ballast, total, front, area };
}

// ------------------------------------------------------------------------------------------------ regulations

const fmtM = (v) => v.toFixed(2) + ' m';
// small amounts in mm so a rule that is only just broken never says "0 cm"
const fmtCm = (v) => (v < 0.0095 ? Math.max(1, Math.round(v * 1000)) + ' mm' : Math.round(v * 100) + ' cm');

// distance from point p to segment ab
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L > 0 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Checks every rule. Returns { legal, rules: [{ id, name, ok, value, detail, mark }], ext, mass }.
// mark tells the drawing where to show a problem: { part, view: 'side' | 'top' | 'plan', x, y }.
export function checkRules(spec) {
  const C = bodyCurves(spec);
  const F = frame(spec);
  const P = spec.pods.on ? podCurves(spec) : null;
  const FL = floorCurves(spec);
  const FW = spec.fw.on ? wingGeo(spec, 'fw') : null;
  const RW = spec.rw.on ? wingGeo(spec, 'rw') : null;
  const rules = [];
  const rule = (id, name, ok, value, detail, mark) => rules.push({ id, name, ok, value, detail: ok ? '' : detail, mark });

  const xs = [];
  for (let i = 0; i <= 160; i++) xs.push(C.x0 + (C.x1 - C.x0) * i / 160);
  const inner = xs.slice(1, -1);
  const podXs = P ? Array.from({ length: 41 }, (_, i) => P.x0 + (P.x1 - P.x0) * i / 40) : [];
  const flXs = Array.from({ length: 61 }, (_, i) => FL.x0 + (FL.x1 - FL.x0) * i / 60);

  // ---- length
  const fronts = [[C.x1, 'nose', 'body']];
  const rears = [[C.x0, 'tail', 'body'], [REAR_STRUCTURE_END, 'crash structure', 'body'], [FL.x0, 'floor', 'floor']];
  if (FW) fronts.push([Math.max(...FW.pts.map(p => p[0])), 'front wing', 'fw']);
  if (RW) rears.push([Math.min(...RW.pts.map(p => p[0])), 'rear wing', 'rw']);
  if (P) { fronts.push([P.x1, 'sidepods', 'pods']); rears.push([P.x0, 'sidepods', 'pods']); }
  const fr = fronts.reduce((a, b) => (b[0] > a[0] ? b : a));
  const rr = rears.reduce((a, b) => (b[0] < a[0] ? b : a));
  {
    const overF = fr[0] - REGS.maxX, overR = REGS.minX - rr[0];
    const ok = overF <= 1e-6 && overR <= 1e-6;
    let detail = '';
    if (overF > 1e-6) detail = `The ${fr[1]} is ${fmtCm(overF)} past the front line.`;
    else if (overR > 1e-6) detail = `The ${rr[1]} is ${fmtCm(overR)} past the rear line.`;
    rule('length', 'Length', ok, `${fmtM(fr[0] - rr[0])} / ${fmtM(REGS.maxLength)}`, detail,
      { part: overF > 1e-6 ? fr[2] : rr[2], view: 'side', x: overF > 1e-6 ? REGS.maxX : REGS.minX, y: 0.4 });
  }

  // ---- width (half-widths)
  const halfs = [[Math.max(WHEEL_Y_F + WHEEL_W_F / 2, WHEEL_Y_R + WHEEL_W_R / 2), 'wheels', 'body'],
    [Math.max(...inner.map(C.wid)), 'body', 'body'], [Math.max(...flXs.map(FL.edge)), 'floor', 'floor']];
  if (FW) halfs.push([FW.span / 2, 'front wing', 'fw']);
  if (RW) halfs.push([RW.span / 2, 'rear wing', 'rw']);
  if (P) halfs.push([Math.max(...podXs.map(P.wid)), 'sidepods', 'pods']);
  const mirrorZ = MIRROR.z + 0.13;
  halfs.push([mirrorZ, 'mirrors', 'body']);
  const wr = halfs.reduce((a, b) => (b[0] > a[0] ? b : a));
  rule('width', 'Width', 2 * wr[0] <= REGS.maxWidth + 1e-6, `${fmtM(2 * wr[0])} / ${fmtM(REGS.maxWidth)}`,
    `The ${wr[1]} ${wr[1].endsWith('s') ? 'make' : 'makes'} the car ${fmtCm(2 * wr[0] - REGS.maxWidth)} too wide.`, { part: wr[2], view: 'top', x: 1.8, y: wr[0] });

  // ---- height (above the floor)
  let hx = 1.8, hy = -1;
  for (const x of xs) { const y = C.top(x); if (y > hy) { hy = y; hx = x; } }
  const highs = [[hy, 'body', hx, 'body'], [HALO.top + 0.02, 'halo', 2.3, 'body'],
    [DRIVER.helmet[1] + DRIVER.helmetR[1], 'helmet', DRIVER.helmet[0], 'body']];
  if (RW) { const p = RW.pts.reduce((a, b) => (b[1] > a[1] ? b : a)); highs.push([p[1], 'rear wing', p[0], 'rw']); }
  if (FW) { const p = FW.pts.reduce((a, b) => (b[1] > a[1] ? b : a)); highs.push([p[1], 'front wing', p[0], 'fw']); }
  if (P) { let px = P.x0, py = -1; for (const x of podXs) if (P.top(x) > py) { py = P.top(x); px = x; } highs.push([py, 'sidepods', px, 'pods']); }
  const hr = highs.reduce((a, b) => (b[0] > a[0] ? b : a));
  rule('height', 'Height', hr[0] <= REGS.maxHeight + 1e-6, `${fmtM(hr[0])} / ${fmtM(REGS.maxHeight)}`,
    `The ${hr[1]} is ${fmtCm(hr[0] - REGS.maxHeight)} above the height line.`, { part: hr[3], view: 'side', x: hr[2], y: REGS.maxHeight });

  // ---- ride height: lowest point of the car above the ground
  const lows = [[FL.x0, 0, 'floor', 'floor'], [FL.x1, 0, 'floor', 'floor']];
  for (const x of xs) lows.push([x, C.bot(x), 'body', 'body']);
  if (FW) for (const p of FW.pts) lows.push([p[0], p[1] - 0.006, 'front wing', 'fw']);
  if (RW && RW.beam) lows.push([RW.beam.le[0], RW.beam.le[1], 'beam wing', 'rw']);
  if (P) for (const x of podXs) lows.push([x, P.bot(x), 'sidepods', 'pods']);
  let low = null;
  for (const [x, y, what, part] of lows) {
    const Y = F.toWorld(x, y)[1];
    if (!low || Y < low.Y) low = { Y, x, y, what, part };
  }
  rule('ride', 'Ride height', low.Y >= REGS.minRideHeight - 1e-6, `${Math.round(low.Y * 1000)} mm / min ${Math.round(REGS.minRideHeight * 1000)}`,
    `The ${low.what} is only ${Math.round(low.Y * 1000)} mm above the ground.`, { part: low.part, view: 'side', x: low.x, y: low.y });

  // ---- wheels: body, sidepods, floor and front wing stay clear of the wheels
  {
    let bad = null;
    const gap = REGS.wheelGap;
    for (const [xa, wy, ww, nm] of [[WHEELBASE, WHEEL_Y_F, WHEEL_W_F, 'front'], [0, WHEEL_Y_R, WHEEL_W_R, 'rear']]) {
      const zin = wy - ww / 2 - gap, xa0 = xa - TYRE_R - gap, xa1 = xa + TYRE_R + gap;
      const hit = (fn, xsL, what, part) => {
        if (bad) return;
        for (const x of xsL) if (x >= xa0 && x <= xa1 && fn(x) > zin) { bad = { detail: `The ${what} ${what.endsWith('s') ? 'hit' : 'hits'} the ${nm} wheels.`, x, z: fn(x), part }; return; }
      };
      hit(C.wid, inner, 'body', 'body');
      if (P) hit(P.wid, podXs, 'sidepods', 'pods');
      hit(FL.edge, flXs, 'floor', 'floor');
    }
    if (!bad && FW) {
      // front wing side outline (endplate + tip section) against the front tyre, in the ground frame
      const ctr = [WHEELBASE, TYRE_R];
      const pts = FW.plate.map(p => F.toWorld(p[0], p[1]));
      let dmin = Infinity;
      for (let i = 0; i < pts.length; i++) dmin = Math.min(dmin, segDist(ctr, pts[i], pts[(i + 1) % pts.length]));
      for (const e of FW.els) {
        const z = Math.min(FW.tip, WHEEL_Y_F + WHEEL_W_F / 2);
        if (FW.tip > WHEEL_Y_F - WHEEL_W_F / 2) dmin = Math.min(dmin, segDist(ctr, F.toWorld(...FW.map(e.le, z)), F.toWorld(...FW.map(e.te, z))));
      }
      if (dmin < TYRE_R + 0.01) bad = { detail: 'The front wing hits the front wheels.', x: FW.tipLE[0] - 0.3, z: FW.tip, part: 'fw' };
    }
    rule('wheels', 'Wheels clear', !bad, bad ? 'blocked' : 'clear', bad ? bad.detail : '',
      bad ? { part: bad.part, view: 'top', x: bad.x, y: bad.z } : null);
  }

  // ---- cockpit: the driver fits
  {
    let detail = '', mark = null;
    const cx0 = COCKPIT.xs[0], cx1 = COCKPIT.xs[COCKPIT.xs.length - 1];
    if (C.x0 > ROLLHOOP.x0 - 0.3 || C.x1 < HALO.foot[0] + 0.15) {
      detail = C.x0 > ROLLHOOP.x0 - 0.3 ? 'The body must reach back past the roll hoop.' : 'The body must reach forward past the halo.';
      mark = { part: 'body', view: 'side', x: C.x0 > ROLLHOOP.x0 - 0.3 ? ROLLHOOP.x0 : HALO.foot[0], y: 0.5 };
    }
    for (let x = cx0 + 0.05; !detail && x <= cx1 - 0.05 + 1e-6; x += 0.025) {
      const y = C.top(x);
      if (y < COCKPIT.topMin) { detail = `The cockpit is too low for the driver (needs ${fmtM(COCKPIT.topMin)}).`; mark = { part: 'body', view: 'side', x, y }; }
      else if (y > COCKPIT.topMax) { detail = `The cockpit is too high, the driver can't see out (max ${fmtM(COCKPIT.topMax)}).`; mark = { part: 'body', view: 'side', x, y }; }
    }
    for (let x = cx0; !detail && x <= cx1 + 1e-6; x += 0.02) {
      if (C.wid(x) < cockpitHalfWidth(x)) { detail = 'The body is too narrow for the cockpit.'; mark = { part: 'body', view: 'top', x, y: C.wid(x) }; }
      else if (C.bot(x) > COCKPIT.floor - 0.05) { detail = 'The underside is too high under the cockpit.'; mark = { part: 'body', view: 'side', x, y: C.bot(x) }; }
    }
    for (let x = ROLLHOOP.x0; !detail && x <= ROLLHOOP.x1 + 1e-6; x += 0.02) {
      if (C.top(x) < ROLLHOOP.top) { detail = `The airbox must reach up over the roll hoop (${fmtM(ROLLHOOP.top)}).`; mark = { part: 'body', view: 'side', x, y: C.top(x) }; }
    }
    if (!detail && C.top(HALO.back[0]) < HALO.back[1] - 0.01) { detail = "The cockpit sides must reach the halo's back legs."; mark = { part: 'body', view: 'side', x: HALO.back[0], y: C.top(HALO.back[0]) }; }
    if (!detail && C.top(HALO.foot[0]) < HALO.foot[1] - 0.006) { detail = 'The nose must reach up to the halo pillar.'; mark = { part: 'body', view: 'side', x: HALO.foot[0], y: C.top(HALO.foot[0]) }; }
    rule('cockpit', 'Driver fits', !detail, detail ? 'no' : 'yes', detail, mark);
  }

  // ---- parts attached to the car
  {
    let detail = '', mark = null;
    for (const x of SUSP_F.xs) {
      if (detail) break;
      if (x > C.x1 || C.wid(x) < SUSP_F.hw || C.bot(x) > SUSP_F.low || C.top(x) < SUSP_F.high) {
        detail = 'The nose must cover the front suspension mounts.'; mark = { part: 'body', view: 'side', x, y: (SUSP_F.low + SUSP_F.high) / 2 };
      }
    }
    if (!detail && FW) {
      const m = FW.els[0], px = m.le[0] - 0.12;
      if (C.x1 < px + 0.02) { detail = `The nose must reach the front wing pylons (x ${fmtM(px + 0.02)}).`; mark = { part: 'fw', view: 'side', x: px, y: m.le[1] + 0.1 }; }
      else if (C.bot(px) < m.le[1] + 0.02) { detail = 'The front wing must sit below the nose.'; mark = { part: 'fw', view: 'side', x: px, y: m.le[1] }; }
    }
    if (!detail && RW) {
      const m = RW.els[0], px = m.le[0] - WING.rwPylonX;
      if (px < REAR_STRUCTURE_END + 0.05 || px > 0.4) { detail = 'The rear wing pylon must land on the gearbox: move the wing forward or back.'; mark = { part: 'rw', view: 'side', x: px, y: m.le[1] }; }
      else if (Math.min(m.le[1], m.te[1]) < REAR_STRUCTURE_TOP + 0.04) { detail = 'The rear wing must sit above the gearbox.'; mark = { part: 'rw', view: 'side', x: px, y: m.le[1] }; }
    }
    if (!detail && P) {
      if (P.x0 < C.x0 || P.x1 > C.x1) { detail = 'The sidepods must stay alongside the body.'; mark = { part: 'pods', view: 'side', x: P.x0 < C.x0 ? P.x0 : P.x1, y: 0.3 }; }
      else {
        for (const x of podXs) {
          if (P.top(x) < P.bot(x) + 0.04) { detail = 'The sidepods are too thin somewhere: keep the top line above the underside.'; mark = { part: 'pods', view: 'side', x, y: P.top(x) }; break; }
        }
      }
    }
    rule('mounts', 'Parts attached', !detail, detail ? 'no' : 'yes', detail, mark);
  }

  // ---- wings: number of elements and span
  {
    let detail = '', mark = null;
    for (const [W, nm, part, maxSpan, [nMin, nMax]] of [[FW, 'front', 'fw', REGS.fwSpan, REGS.fwEls], [RW, 'rear', 'rw', REGS.rwSpan, REGS.rwEls]]) {
      if (!W || detail) continue;
      if (W.els.length < nMin || W.els.length > nMax) { detail = `The ${nm} wing may have ${nMin} to ${nMax} elements.`; mark = { part, view: 'side', x: W.rootLE[0], y: W.rootLE[1] }; }
      else if (W.span > maxSpan + 1e-6) { detail = `The ${nm} wing is ${fmtCm(W.span - maxSpan)} too wide (max ${fmtM(maxSpan)}).`; mark = { part, view: 'plan', x: W.tipLE[0], y: W.tip }; }
      else if (W.thin < 0.04) { detail = `The ${nm} wing gets too thin seen from above: keep the front line ahead of the back line.`; mark = { part, view: 'plan', x: W.tipLE[0], y: W.tip }; }
      else if (W.els.some(e => e.chord < 0.04)) { detail = `A ${nm} wing element is too short (min 4 cm).`; mark = { part, view: 'side', x: W.rootLE[0], y: W.rootLE[1] }; }
    }
    if (FW || RW) {
      const val = [FW ? `F ${FW.els.length}` : null, RW ? `R ${RW.els.length}${RW.beam ? '+1' : ''}` : null].filter(Boolean).join(', ');
      rule('wings', 'Wing elements', !detail, val, detail, mark);
    }
  }

  // ---- weight (ballast tops it up, so this is always met)
  const mass = massOf(spec, C);
  rule('weight', 'Weight', mass.total >= REGS.minWeight - 1e-6, `${Math.round(mass.total)} kg / min ${REGS.minWeight}`, '', null);

  const ext = { front: fr, rear: rr, half: wr, high: hr, low };
  return { legal: rules.every(r => r.ok), rules, ext, mass };
}
