// SLIP STREAM - the drawing board. Every part has its own drawing (docs/PLAN-2026-CAR.md): pick a part (setPart)
// and the board shows that part's views and lines; the rest of the car is drawn faintly behind for reference.
// - Body, Sidepods, Floor: side view on top, top view below (one half, mirrored), lined up (same x), nose on the
//   LEFT (like the wind tunnel, where the air flows left to right).
// - Front wing, Rear wing: side view of the wing's middle section on the left (each element is a curved line:
//   trailing edge, middle, leading edge; plus the endplate outline), and the wing seen from above on the right
//   (nose up; the leading and trailing edge lines from the middle out to the tip).
// Drag a point to move it, click a line to add a point, right-click or double-click a point (or Delete) to remove
// it. Drag a wing element's line to move the whole element. Snaps to a grid and to key lines (hold Shift for free
// movement). Scroll to zoom, drag empty space to pan.
import { bodyCurves, podCurves, floorCurves, wingGeo, frame, cockpitHalfWidth, curveFn } from '../car/spec.js';
import { WHEELBASE, TYRE_R, WHEEL_W_F, WHEEL_W_R, WHEEL_Y_F, WHEEL_Y_R, REGS, WING, REAR_STRUCTURE, COCKPIT, DRIVER,
  ROLLHOOP, HALO, MIRROR, SUSP_F, DRAW_LIMITS } from '../car/regs.js';

const C = {
  bg: '#0c1420', grid: 'rgba(120,170,255,0.06)', gridMajor: 'rgba(120,170,255,0.14)', text: 'rgba(200,215,235,0.75)',
  dim: 'rgba(200,215,235,0.45)', line: '#6fdcff', lineHot: '#ffffff', handle: '#ffffff', handleRing: '#22b8e8',
  part: 'rgba(150,162,180,0.13)', partLine: 'rgba(170,182,200,0.45)', wheel: '#1b1e24', wheelLine: '#5b6372',
  limit: 'rgba(255,190,70,0.55)', bad: '#ff4d4d', zone: 'rgba(255,90,90,0.13)', zoneLine: 'rgba(255,90,90,0.45)',
  ground: 'rgba(120,130,145,0.35)', guide: 'rgba(255,230,120,0.85)', ok: 'rgba(80,220,140,0.5)',
  active: 'rgba(111,220,255,0.18)',
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const GAP = DRAW_LIMITS.gap;

export const PART_NAMES = { body: 'Body', pods: 'Sidepods', fw: 'Front wing', rw: 'Rear wing', floor: 'Floor' };
const VIEW_LABEL = { side: 'SIDE VIEW', top: 'TOP VIEW', plan: 'FROM ABOVE' };
const VIEW_NOTE = { side: 'nose this way', top: 'one half, mirrored to make the other', plan: 'nose up, the right half is drawn' };

// ------------------------------------------------------------------------------------------------ the lines

// Every editable line: which part and view it belongs to, how to read it from a design as board points [u, v]
// (side: [x, y], top: [x, half-width], plan: [z, x]) and write it back, how points may move.
// kind: 'fn' (points in order along u, click to add), 'el' (a wing element: exactly 3 points, drag the line to move
// it), 'poly' (a closed outline: endplate).
function linesFor(part, spec, G) {
  const L = [];
  const fn = (id, view, path, opts = {}) => L.push({ id, part, view, kind: 'fn', path, min: 3, insert: true, ...opts });
  if (part === 'body') {
    const grp = ['top', 'bottom', 'width'];
    fn('top', 'side', 'top', { group: grp, label: 'top line', other: 'bottom', above: true });
    fn('bottom', 'side', 'bottom', { group: grp, label: 'underside', other: 'top', above: false, lo: 0 });
    fn('width', 'top', 'width', { group: grp, label: 'top view', lo: DRAW_LIMITS.wMin, hi: DRAW_LIMITS.wMax });
  } else if (part === 'pods' && spec.pods.on) {
    const grp = ['pods.top', 'pods.bottom', 'pods.width'];
    fn('pods.top', 'side', 'pods.top', { group: grp, label: 'sidepod top', other: 'pods.bottom', above: true, hi: 0.95 });
    fn('pods.bottom', 'side', 'pods.bottom', { group: grp, label: 'sidepod underside', other: 'pods.top', above: false, lo: 0 });
    fn('pods.width', 'top', 'pods.width', { group: grp, label: 'sidepod edge', lo: 0.05, hi: 1.0 });
  } else if (part === 'floor') {
    const grp = ['floor.under', 'floor.edge'];
    fn('floor.under', 'side', 'floor.under', { group: grp, label: 'tunnel roof', lo: 0, hi: 0.45 });
    fn('floor.edge', 'top', 'floor.edge', { group: grp, label: 'floor edge', lo: 0.05, hi: 0.95 });
  } else if ((part === 'fw' || part === 'rw') && spec[part].on) {
    const W = G.wing(part);
    spec[part].els.forEach((e, i) => L.push({ id: `${part}.els.${i}`, part, view: 'side', kind: 'el', path: `${part}.els.${i}`,
      label: i === 0 ? 'main element' : `flap ${i}` }));
    if (part === 'rw' && spec.rw.beam) L.push({ id: 'rw.beam', part, view: 'side', kind: 'el', path: 'rw.beam', label: 'beam wing' });
    L.push({ id: `${part}.plate`, part, view: 'side', kind: 'poly', path: `${part}.plate`, label: 'endplate',
      base: () => W.tipLE });
    const grp = [`${part}.le`, `${part}.te`];
    fn(`${part}.le`, 'plan', `${part}.le`, { group: grp, min: 2, lockFirst: true, label: 'leading edge', off: () => W.rootLE[0] });
    fn(`${part}.te`, 'plan', `${part}.te`, { group: grp, min: 2, lockFirst: true, label: 'trailing edge', off: () => W.rootTE[0] });
  }
  return L;
}

const getP = (spec, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), spec);
// board points of a line
function readLine(spec, def) {
  const pts = getP(spec, def.path);
  if (def.kind === 'poly') { const b = def.base(); return pts.map(([dx, dy]) => [b[0] + dx, b[1] + dy]); }
  if (def.off) { const o = def.off(); return pts.map(([z, d]) => [z, o + d]); }
  return pts.map(p => [p[0], p[1]]);
}
function writePoint(spec, def, i, [u, v]) {
  const pts = getP(spec, def.path);
  const r4 = (x) => Math.round(x * 10000) / 10000;
  u = r4(u); v = r4(v);
  if (def.kind === 'poly') { const b = def.base(); pts[i] = [clamp(u - b[0], -1.2, 1.2), clamp(v - b[1], -1.2, 1.2)]; return; }
  if (def.off) { pts[i] = [u, clamp(v - def.off(), -0.9, 0.9)]; return; }
  pts[i] = [u, v];
}

// ------------------------------------------------------------------------------------------------ the board

export class Board {
  // get(): the current spec. change(spec, final): a new spec (final = end of a drag / click, worth an undo step).
  // info(text): a short line about what is under the pointer.
  constructor(canvas, { get, change, info }) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.get = get; this.change = change; this.info = info || (() => {});
    this.snap = true;
    this.check = null;
    this.part = 'body';
    this.sel = null; this.hover = null; this.drag = null; this.guides = [];
    this.shift = false;
    this.W = 0; this.H = 0;
    this.views = {};
    this.dirty = true;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement);
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('pointercancel', e => this.up(e));
    canvas.addEventListener('pointerleave', () => { if (!this.drag) { this.hover = null; this.mouse = null; this.redraw(); } });
    canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('dblclick', e => this.dbl(e));
    this.resize();
    const tick = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  redraw() { this.dirty = true; }
  setCheck(result) { this.check = result; this.redraw(); }
  setPart(part) {
    if (!PART_NAMES[part]) return;
    this.part = part; this.sel = null; this.hover = null; this.drag = null;
    this.fit();
  }

  // geometry of the current design, worked out once per design
  geo(spec = this.get()) {
    if (this._gs !== spec) {
      this._gs = spec;
      const wings = {};
      this._g = {
        C: bodyCurves(spec), F: frame(spec), P: spec.pods.on ? podCurves(spec) : null, FL: floorCurves(spec),
        wing: (w) => wings[w] || (wings[w] = wingGeo(spec, w)),
      };
      this._lines = null;
    }
    return this._g;
  }
  lines(spec = this.get()) {
    const G = this.geo(spec);
    if (!this._lines || this._linesPart !== this.part) { this._lines = linesFor(this.part, spec, G); this._linesPart = this.part; }
    return this._lines;
  }
  lineById(id) { return this.lines().find(l => l.id === id); }

  resize() {
    const r = this.cv.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(50, r.width); this.H = Math.max(50, r.height);
    this.cv.width = Math.round(this.W * dpr); this.cv.height = Math.round(this.H * dpr);
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.dpr = dpr;
    this.fit();
  }

  // ---- layout and the view cameras: px = ox + dir * u * k, py = oy + vdir * v * k
  wingPart() { return this.part === 'fw' || this.part === 'rw'; }
  fit() {
    // T: the strip at the top where the part buttons sit (garage.js puts them there)
    const T = this.T = 38, lab = 22, W = this.W, H = Math.max(60, this.H - T);
    if (!this.wingPart()) {
      const sideH = 1.22, topH = 1.14, xr = 6.4;
      const k = Math.max(20, Math.min((W - 24) / xr, (H - 2 * lab - 10) / (sideH + topH)));
      const extra = Math.max(0, H - 2 * lab - 10 - (sideH + topH) * k);
      const split = T + lab + sideH * k + 5 + extra / 2;
      const cam = { k, ox: W / 2 + 1.8 * k };
      this.views = {
        side: { id: 'side', rect: [0, T, W, split - T], cam, dir: -1, vdir: -1, oy: T + lab + extra / 4 + 1.07 * k },
        top: { id: 'top', rect: [0, split, W, this.H - split], cam, dir: -1, vdir: 1, oy: split + lab + extra / 4 + 0.07 * k },
      };
    } else {
      const front = this.part === 'fw';
      const sw = Math.round(W * 0.56);
      // side view framed on the wing (all its sections, endplate, beam wing), the wing from above with the wheels
      const spec = this.get(), Wg = spec && spec[this.part].on ? wingGeo(spec, this.part) : null;
      let sx0 = front ? 4.0 : -0.85, sx1 = front ? 4.85 : 0.0, sy0 = front ? -0.04 : 0.3, sy1 = front ? 0.32 : 1.0;
      if (Wg) {
        const xs = Wg.pts.map(p => p[0]), ys = Wg.pts.map(p => p[1]);
        sx0 = Math.min(...xs) - 0.1; sx1 = Math.max(...xs) + 0.1; sy0 = Math.min(...ys) - 0.05; sy1 = Math.max(...ys) + 0.07;
      }
      const ks = Math.max(30, Math.min((sw - 30) / (sx1 - sx0), (H - lab - 26) / (sy1 - sy0)));
      const camS = { k: ks, ox: sw / 2 + ((sx0 + sx1) / 2) * ks };
      const wheelOut = front ? WHEEL_Y_F + WHEEL_W_F / 2 : WHEEL_Y_R + WHEEL_W_R / 2;
      const pz = Math.max(wheelOut, Wg ? Wg.tip : 0) + 0.08;
      const px0 = front ? 3.55 : sx0 - 0.05, px1 = front ? sx1 + 0.05 : 0.5;
      const kp = Math.max(30, Math.min((W - sw - 30) / (2 * pz), (H - lab - 26) / (px1 - px0)));
      const camP = { k: kp, ox: sw + (W - sw) / 2 };
      this.views = {
        side: { id: 'side', rect: [0, T, sw, H], cam: camS, dir: -1, vdir: -1, oy: T + lab + 6 + sy1 * ks + (H - lab - 26 - (sy1 - sy0) * ks) / 2 },
        plan: { id: 'plan', rect: [sw, T, W - sw, H], cam: camP, dir: 1, vdir: -1, oy: T + lab + 6 + px1 * kp + (H - lab - 26 - (px1 - px0) * kp) / 2 },
      };
    }
    this.redraw();
  }
  px(V, u) { return V.cam.ox + V.dir * u * V.cam.k; }
  py(V, v) { return V.oy + V.vdir * v * V.cam.k; }
  pu(V, px) { return (px - V.cam.ox) / (V.dir * V.cam.k); }
  pv(V, py) { return (py - V.oy) / (V.vdir * V.cam.k); }
  viewAt(px, py) {
    for (const V of Object.values(this.views)) {
      const [x, y, w, h] = V.rect;
      if (px >= x && px < x + w && py >= y && py < y + h) return V;
    }
    return Object.values(this.views)[0];
  }
  pos(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  // ---- snapping
  gridStep(V) {
    for (const s of [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]) if (s * V.cam.k >= 13) return s;
    return 1;
  }
  keyLines(V, spec) {
    const G = this.geo(spec), F = G.F;
    if (V.id === 'plan') {
      const W = G.wing(this.part), front = this.part === 'fw';
      return { us: [0, (front ? REGS.fwSpan : REGS.rwSpan) / 2 - WING.plateT / 2, ...(front ? [WHEEL_Y_F - WHEEL_W_F / 2] : [])],
        vs: [W.rootLE[0], W.rootTE[0]] };
    }
    const us = [0, WHEELBASE, REGS.minX, REGS.maxX, COCKPIT.xs[0], COCKPIT.xs[COCKPIT.xs.length - 1]];
    let vs;
    if (V.id === 'side') {
      const rear = F.toDraw(0, TYRE_R)[1], front = F.toDraw(WHEELBASE, TYRE_R)[1];
      vs = [0, REGS.maxHeight, COCKPIT.topMin, COCKPIT.topMax, ROLLHOOP.top, rear, front, rear + TYRE_R, front + TYRE_R];
    } else {
      vs = [WHEEL_Y_F - WHEEL_W_F / 2 - REGS.wheelGap, WHEEL_Y_R - WHEEL_W_R / 2 - REGS.wheelGap, REGS.maxWidth / 2];
    }
    return { us, vs };
  }
  snapPoint(V, u, v, spec, free) {
    this.guides = [];
    if (!this.snap || free) return [u, v];
    const tol = 7 / V.cam.k, g = this.gridStep(V) / 2;
    const { us, vs } = this.keyLines(V, spec);
    const near = (val, list) => { let b = null; for (const c of list) if (Math.abs(c - val) <= tol && (b === null || Math.abs(c - val) < Math.abs(b - val))) b = c; return b; };
    const ku = near(u, us), kv = near(v, vs);
    if (ku !== null) this.guides.push({ view: V.id, axis: 'u', v: ku });
    if (kv !== null) this.guides.push({ view: V.id, axis: 'v', v: kv });
    return [ku !== null ? ku : Math.round(u / g) * g, kv !== null ? kv : Math.round(v / g) * g];
  }

  // ---- hit tests (current part only)
  hitHandle(px, py) {
    const V = this.viewAt(px, py), spec = this.get();
    let best = null;
    for (const def of this.lines(spec)) {
      if (def.view !== V.id) continue;
      readLine(spec, def).forEach((p, i) => {
        if (def.lockFirst && i === 0) return;
        const d = Math.hypot(this.px(V, p[0]) - px, this.py(V, p[1]) - py);
        if (d < 11 && (!best || d < best.d)) best = { view: V.id, line: def.id, i, d };
      });
    }
    return best;
  }
  hitLine(px, py) {
    const V = this.viewAt(px, py), spec = this.get();
    const u = this.pu(V, px);
    let best = null;
    for (const def of this.lines(spec)) {
      if (def.view !== V.id) continue;
      const pts = readLine(spec, def);
      if (def.kind === 'fn') {
        if (u <= pts[0][0] + 0.01 || u >= pts[pts.length - 1][0] - 0.01) continue;
        const v = curveFn(pts)(u);
        const d = Math.abs(this.py(V, v) - py);
        if (d < 9 && (!best || d < best.d)) best = { view: V.id, line: def.id, u, v, d };
      } else {
        // distance to the polyline (closed for outlines)
        const n = pts.length, segs = def.kind === 'poly' ? n : n - 1;
        for (let k = 0; k < segs; k++) {
          const a = pts[k], b = pts[(k + 1) % n];
          const ax = this.px(V, a[0]), ay = this.py(V, a[1]), bx = this.px(V, b[0]), by = this.py(V, b[1]);
          const L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = L2 > 0 ? clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L2, 0, 1) : 0;
          const d = Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
          if (d < 8 && (!best || d < best.d)) best = { view: V.id, line: def.id, seg: k, u: this.pu(V, ax + t * (bx - ax)), v: this.pv(V, ay + t * (by - ay)), d };
        }
      }
    }
    return best;
  }

  // ---- editing (board points)
  clone(spec) { return JSON.parse(JSON.stringify(spec)); }
  // move point i of a line to (u, v), keeping everything in order and the shape valid
  movePoint(spec, def, i, u, v) {
    const pts = readLine(spec, def), n = pts.length;
    if (def.kind === 'fn') {
      if (def.lockFirst && i === 0) return;
      const group = (def.group || [def.id]).map(id => this.lineById(id)).filter(Boolean);
      const lim = def.view === 'plan' ? [0.1, 1.0] : [DRAW_LIMITS.x0, DRAW_LIMITS.x1];
      if (i === 0) {
        u = clamp(u, lim[0], Math.min(...group.map(l => readLine(spec, l)[1][0])) - GAP);
        for (const l of group) { const q = readLine(spec, l); writePoint(spec, l, 0, [u, q[0][1]]); }
      } else if (i === n - 1) {
        u = clamp(u, Math.max(...group.map(l => { const q = readLine(spec, l); return q[q.length - 2][0]; })) + GAP, lim[1]);
        for (const l of group) { const q = readLine(spec, l); writePoint(spec, l, q.length - 1, [u, q[q.length - 1][1]]); }
      } else {
        u = clamp(u, pts[i - 1][0] + GAP, pts[i + 1][0] - GAP);
      }
      if (def.lo !== undefined) v = Math.max(def.lo, v);
      if (def.hi !== undefined) v = Math.min(def.hi, v);
      if (def.other) {
        const o = readLine(spec, this.lineById(def.other));
        const ov = i === 0 ? o[0][1] : i === n - 1 ? o[o.length - 1][1] : curveFn(o)(u);
        const m = (i === 0 || i === n - 1) ? 0.005 : 0.02;
        v = def.above ? clamp(v, ov + m, DRAW_LIMITS.yMax) : clamp(v, def.lo ?? 0, Math.max(def.lo ?? 0, ov - m));
      }
      if (def.view === 'top') v = clamp(v, DRAW_LIMITS.wMin, DRAW_LIMITS.wMax);
      writePoint(spec, def, i, [u, v]);
    } else if (def.kind === 'el') {
      if (i === 0) u = Math.min(u, pts[1][0] - 0.01);
      else if (i === 2) u = Math.max(u, pts[1][0] + 0.01);
      else u = clamp(u, pts[0][0] + 0.01, pts[2][0] - 0.01);
      writePoint(spec, def, i, [clamp(u, DRAW_LIMITS.x0, DRAW_LIMITS.x1), clamp(v, -0.05, DRAW_LIMITS.yMax)]);
    } else {
      writePoint(spec, def, i, [u, v]);
    }
  }
  // move a whole wing element (or endplate) by du, dv from where the drag started
  moveWhole(spec, def, start, du, dv) {
    start.forEach((p, i) => writePoint(spec, def, i, [p[0] + du, p[1] + dv]));
  }
  insertPoint(spec, def, hit) {
    const raw = getP(spec, def.path);
    if (raw.length >= 30) return -1;
    if (def.kind === 'fn') {
      const pts = readLine(spec, def);
      const i = pts.findIndex(p => p[0] > hit.u);
      if (i <= 0 || hit.u - pts[i - 1][0] < GAP || pts[i][0] - hit.u < GAP) return -1;
      raw.splice(i, 0, [0, 0]);
      writePoint(spec, def, i, [hit.u, hit.v]);
      return i;
    }
    if (def.kind === 'poly' && raw.length < 16) {
      raw.splice(hit.seg + 1, 0, [0, 0]);
      writePoint(spec, def, hit.seg + 1, [hit.u, hit.v]);
      return hit.seg + 1;
    }
    return -1;
  }
  removePoint(lineId, i) {
    const spec = this.clone(this.get());
    this._gs = null;
    const def = linesFor(this.part, spec, this.geoFor(spec)).find(l => l.id === lineId);
    if (!def) return;
    const raw = getP(spec, def.path);
    if (def.kind === 'el') { this.info('Wing elements always have 3 points: drag them instead. Use the panel to add or remove a flap.'); return; }
    if (def.kind === 'fn' && (i === 0 || i === raw.length - 1)) { this.info('The end points cannot be removed (drag them instead).'); return; }
    if (raw.length <= (def.kind === 'poly' ? 3 : def.min)) { this.info(`This line needs at least ${def.kind === 'poly' ? 3 : def.min} points.`); return; }
    raw.splice(i, 1);
    this.sel = null;
    this.change(spec, true);
    this.redraw();
  }
  geoFor(spec) {
    const wings = {};
    return { C: bodyCurves(spec), F: frame(spec), P: spec.pods.on ? podCurves(spec) : null, FL: floorCurves(spec),
      wing: (w) => wings[w] || (wings[w] = wingGeo(spec, w)) };
  }
  // lines of a working copy (their read/write use the copy's own wing geometry)
  linesOf(spec) { return linesFor(this.part, spec, this.geoFor(spec)); }
  deleteSelected() { if (this.sel) this.removePoint(this.sel.line, this.sel.i); }
  // arrow keys: move the selected point by one step on screen
  nudgeKey(key, st) {
    if (!this.sel) return false;
    const V = this.views[this.sel.view];
    if (!V) return false;
    const dirs = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    const d = dirs[key];
    if (!d) return false;
    const spec = this.clone(this.get());
    const def = this.linesOf(spec).find(l => l.id === this.sel.line);
    if (!def) return false;
    const p = readLine(spec, def)[this.sel.i];
    this.movePoint(spec, def, this.sel.i, p[0] + d[0] * st * V.dir, p[1] + d[1] * st * V.vdir);
    this.change(spec, true);
    this.redraw();
    return true;
  }

  // ---- pointer
  down(e) {
    const [px, py] = this.pos(e);
    this.cv.setPointerCapture(e.pointerId);
    this.shift = e.shiftKey;
    const V = this.viewAt(px, py);
    const h = this.hitHandle(px, py);
    if (e.button === 1 || (e.button === 2 && !h)) { this.startPan(px, py, V); return; }
    if (e.button === 2 && h) { this.removePoint(h.line, h.i); return; }
    if (e.button !== 0) return;
    const spec = this.get();
    if (h) {
      this.sel = { line: h.line, i: h.i, view: V.id };
      this.drag = { kind: 'point', view: V.id, line: h.line, i: h.i, moved: false, start: [px, py], work: this.clone(spec) };
      this.redraw();
      return;
    }
    const near = this.hitLine(px, py);
    if (near) {
      const def = this.lineById(near.line);
      if (def.kind === 'el' || (def.kind === 'poly' && e.altKey)) {
        this.sel = null;
        this.drag = { kind: 'whole', view: V.id, line: def.id, start: [px, py], from: readLine(spec, def), moved: false, work: this.clone(spec) };
        this.redraw();
        return;
      }
      const work = this.clone(spec);
      const wdef = this.linesOf(work).find(l => l.id === def.id);
      const [su, sv] = def.kind === 'fn' ? [this.snapPoint(V, near.u, near.v, spec, e.shiftKey)[0], near.v] : [near.u, near.v];
      const i = this.insertPoint(work, wdef, { ...near, u: su, v: sv });
      if (i < 0) { this.info('Too close to another point.'); this.startPan(px, py, V); return; }
      this.sel = { line: def.id, i, view: V.id };
      this.drag = { kind: 'point', view: V.id, line: def.id, i, moved: true, start: [px, py], work, added: true };
      this.change(work, false);
      this.redraw();
      return;
    }
    this.startPan(px, py, V);
  }
  startPan(px, py, V) {
    this.drag = { kind: 'pan', view: V.id, start: [px, py], ox: V.cam.ox, oy: V.oy };
    this.cv.style.cursor = 'grabbing';
  }
  move(e) {
    const [px, py] = this.pos(e);
    this.mouse = [px, py];
    this.shift = e.shiftKey;
    const d = this.drag;
    if (d && d.kind === 'pan') {
      const V = this.views[d.view];
      V.cam.ox = d.ox + (px - d.start[0]);
      V.oy = d.oy + (py - d.start[1]);
      this.redraw();
      return;
    }
    if (d && (d.kind === 'point' || d.kind === 'whole')) {
      if (!d.moved && Math.hypot(px - d.start[0], py - d.start[1]) < 3) return;
      d.moved = true;
      const V = this.views[d.view];
      const work = this.clone(this.get());
      const def = this.linesOf(work).find(l => l.id === d.line);
      if (d.kind === 'point') {
        const [u, v] = this.snapPoint(V, this.pu(V, px), this.pv(V, py), work, e.shiftKey);
        this.movePoint(work, def, d.i, u, v);
        const p = readLine(work, def)[d.i];
        this.info(this.describe(def, p));
      } else {
        const du = this.pu(V, px) - this.pu(V, d.start[0]), dv = this.pv(V, py) - this.pv(V, d.start[1]);
        const g = this.snap && !e.shiftKey ? this.gridStep(V) / 2 : 0;
        this.moveWhole(work, def, d.from, g ? Math.round(du / g) * g : du, g ? Math.round(dv / g) * g : dv);
        this.info(`Moving the ${def.label}`);
      }
      d.work = work;
      this.change(work, false);
      this.redraw();
      return;
    }
    // hover
    const h = this.hitHandle(px, py);
    const l = h ? null : this.hitLine(px, py);
    this.hover = h || l;
    const def = this.hover ? this.lineById(this.hover.line) : null;
    this.cv.style.cursor = h ? 'grab' : (l ? (def.kind === 'el' ? 'move' : 'copy') : 'crosshair');
    if (h) this.info(this.describe(def, readLine(this.get(), def)[h.i]) + '  -  drag to move' + (def.kind === 'el' ? '' : ', right-click to remove'));
    else if (l) this.info(def.kind === 'el' ? `Drag to move the whole ${def.label}; drag its points to change its angle and curve` : `Click to add a point to the ${def.label}`);
    else this.info(this.hint(this.viewAt(px, py)));
    this.redraw();
  }
  hint(V) {
    const p = this.part;
    if (p === 'fw' || p === 'rw') {
      if (!this.get()[p].on) return 'This wing is switched off (switch it on in the panel).';
      return V.id === 'side' ? 'The wing\'s middle section: each element is trailing edge - middle - leading edge. The middle point sets the curve.'
        : 'Seen from above: the front and back edges from the middle out to the tip. The end point sets the width.';
    }
    if (p === 'pods' && !this.get().pods.on) return 'The sidepods are switched off (switch them on in the panel).';
    if (p === 'floor') return V.id === 'side' ? 'Floor underside: the height of the tunnel roof. It rises at the back (diffuser) and at the front (inlet).'
      : 'Floor edge from above (one half, mirrored).';
    return V.id === 'side' ? 'Side view: click near a line to add a point, drag empty space to move the board'
      : 'Top view (one half, mirrored): click near the line to add a point';
  }
  up() {
    const d = this.drag;
    this.drag = null;
    this.guides = [];
    this.cv.style.cursor = 'crosshair';
    if (d && (d.kind === 'point' || d.kind === 'whole') && (d.moved || d.added)) this.change(d.work, true);
    this.redraw();
  }
  dbl(e) {
    const [px, py] = this.pos(e);
    const h = this.hitHandle(px, py);
    if (h) this.removePoint(h.line, h.i);
  }
  wheel(e) {
    e.preventDefault();
    const [px, py] = this.pos(e);
    const V = this.viewAt(px, py);
    const f = Math.exp(-e.deltaY * 0.0015);
    const k2 = clamp(V.cam.k * f, 30, 4000);
    const u = this.pu(V, px), v = this.pv(V, py);
    // views sharing a camera (side + top) keep their own vertical position
    const others = Object.values(this.views).filter(o => o !== V && o.cam === V.cam).map(o => ({ o, v: this.pv(o, o.rect[1] + o.rect[3] / 2) }));
    V.cam.k = k2;
    V.cam.ox = px - V.dir * u * k2;
    V.oy = py - V.vdir * v * k2;
    for (const { o, v: ov } of others) o.oy = o.rect[1] + o.rect[3] / 2 - o.vdir * ov * k2;
    this.redraw();
  }
  describe(def, p) {
    if (def.view === 'plan') return `${def.label}: ${(p[0] * 100).toFixed(0)} cm from the middle (span ${(p[0] * 200).toFixed(0)} cm), x ${p[1].toFixed(2)} m`;
    if (def.view === 'top') return `x ${p[0].toFixed(2)} m   half-width ${(p[1] * 100).toFixed(0)} cm (full ${(p[1] * 200).toFixed(0)} cm)`;
    return `${def.label}: x ${p[0].toFixed(2)} m   ${(p[1] * 100).toFixed(1)} cm above the floor`;
  }

  // ---- drawing
  draw() {
    const g = this.g, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, this.W, this.H);
    const spec = this.get();
    if (!spec) return;
    const G = this.geo(spec);
    const bad = new Set(this.check ? this.check.rules.filter(r => !r.ok).map(r => r.id) : []);
    for (const V of Object.values(this.views)) {
      const [x, y, w, h] = V.rect;
      g.save();
      g.beginPath(); g.rect(x, y, w, h); g.clip();
      this.drawGrid(V);
      if (V.id === 'side') this.drawSide(V, spec, G, bad);
      else if (V.id === 'top') this.drawTop(V, spec, G, bad);
      else this.drawPlan(V, spec, G, bad);
      this.drawEditable(V, spec);
      this.drawMarks(V);
      g.restore();
      // labels
      g.font = '600 11px system-ui, sans-serif';
      g.fillStyle = C.text;
      g.fillText(VIEW_LABEL[V.id], x + 10, y + 15);
      const lw = g.measureText(VIEW_LABEL[V.id]).width;
      g.font = '11px system-ui, sans-serif';
      g.fillStyle = C.dim;
      g.fillText(`${PART_NAMES[this.part]}: ${VIEW_NOTE[V.id]}`, x + 18 + lw, y + 15);
    }
    // the strip for the part buttons, and the dividers
    g.fillStyle = '#0a111b';
    g.fillRect(0, 0, this.W, this.T);
    g.strokeStyle = 'rgba(120,170,255,0.25)';
    g.lineWidth = 1;
    for (const V of Object.values(this.views)) {
      const [x, y] = V.rect;
      g.beginPath();
      if (y > 0) { g.moveTo(0, y + 0.5); g.lineTo(this.W, y + 0.5); }
      if (x > 0) { g.moveTo(x + 0.5, this.T); g.lineTo(x + 0.5, this.H); }
      g.stroke();
    }
    // snap state
    if (this.W > 820) {
      const V0 = Object.values(this.views)[0];
      const snapTxt = this.snap ? (this.shift ? 'snap off while Shift is held' : 'snap on (hold Shift for free)') : 'snap off';
      g.textAlign = 'right';
      g.fillStyle = C.dim;
      g.font = '11px system-ui, sans-serif';
      g.fillText(snapTxt + `   grid ${+(this.gridStep(V0) * 100).toFixed(1)} cm`, this.W - 10, this.T / 2 + 4);
      g.textAlign = 'left';
    }
  }

  drawGrid(V) {
    const g = this.g, step = this.gridStep(V), major = step * 5;
    const [x, y, w, h] = V.rect;
    const ua = Math.min(this.pu(V, x), this.pu(V, x + w)), ub = Math.max(this.pu(V, x), this.pu(V, x + w));
    const va = Math.min(this.pv(V, y), this.pv(V, y + h)), vb = Math.max(this.pv(V, y), this.pv(V, y + h));
    for (const [s, col] of [[step, C.grid], [major, C.gridMajor]]) {
      g.strokeStyle = col; g.lineWidth = 1;
      g.beginPath();
      for (let u = Math.ceil(ua / s) * s; u <= ub; u += s) { const X = Math.round(this.px(V, u)) + 0.5; g.moveTo(X, y); g.lineTo(X, y + h); }
      for (let v = Math.ceil(va / s) * s; v <= vb; v += s) { const Y = Math.round(this.py(V, v)) + 0.5; g.moveTo(x, Y); g.lineTo(x + w, Y); }
      g.stroke();
    }
    g.fillStyle = C.dim; g.font = '10px system-ui, sans-serif'; g.textAlign = 'center';
    const ls = major >= 0.5 ? major : major >= 0.1 ? major * 2 : 0.1;
    for (let u = Math.ceil(ua / ls) * ls; u <= ub; u += ls) g.fillText(`${+u.toFixed(2)} m`, this.px(V, u), y + h - 4);
    g.textAlign = 'left';
  }

  poly(V, pts, fill, stroke, width = 1, dash = null) {
    const g = this.g;
    g.beginPath();
    pts.forEach(([u, v], i) => (i ? g.lineTo : g.moveTo).call(g, this.px(V, u), this.py(V, v)));
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; if (dash) g.setLineDash(dash); g.stroke(); if (dash) g.setLineDash([]); }
  }
  path(V, pts, stroke, width = 1, dash = null) {
    const g = this.g;
    g.beginPath();
    pts.forEach(([u, v], i) => (i ? g.lineTo : g.moveTo).call(g, this.px(V, u), this.py(V, v)));
    g.strokeStyle = stroke; g.lineWidth = width;
    if (dash) g.setLineDash(dash);
    g.stroke();
    if (dash) g.setLineDash([]);
  }
  vline(V, u, stroke, dash, label) {
    const g = this.g, X = Math.round(this.px(V, u)) + 0.5, [, y, , h] = V.rect;
    g.strokeStyle = stroke; g.lineWidth = 1; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(X, y + 20); g.lineTo(X, y + h); g.stroke(); g.setLineDash([]);
    if (label) { g.fillStyle = stroke; g.font = '10px system-ui, sans-serif'; g.fillText(label, X + 4, y + h - 20); }
  }
  hline(V, v, stroke, dash, label, u0 = -10, u1 = 10) {
    const g = this.g, Y = Math.round(this.py(V, v)) + 0.5, [x, , w] = V.rect;
    const a = clamp(Math.min(this.px(V, u0), this.px(V, u1)), x, x + w), b = clamp(Math.max(this.px(V, u0), this.px(V, u1)), x, x + w);
    g.strokeStyle = stroke; g.lineWidth = 1; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(a, Y); g.lineTo(b, Y); g.stroke(); g.setLineDash([]);
    if (label) { g.fillStyle = stroke; g.font = '10px system-ui, sans-serif'; g.fillText(label, a + 4, Y - 4); }
  }
  sample(fn, a, b, n = 100) { const out = []; for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n; out.push([x, fn(x)]); } return out; }

  // the whole car in the side view (faint), the current part highlighted
  drawSide(V, spec, G, bad) {
    const g = this.g, { C: cur, F, P, FL } = G, part = this.part, k = V.cam.k;
    const [rx, ry, rw, rh] = V.rect;
    // ground (moves with ride height and rake)
    const gA = F.toDraw(-3, 0), gB = F.toDraw(8, 0);
    g.fillStyle = 'rgba(70,80,95,0.25)';
    g.beginPath(); g.moveTo(this.px(V, gA[0]), this.py(V, gA[1])); g.lineTo(this.px(V, gB[0]), this.py(V, gB[1]));
    g.lineTo(this.px(V, gB[0]), ry + rh); g.lineTo(this.px(V, gA[0]), ry + rh); g.closePath(); g.fill();
    this.path(V, [gA, gB], C.ground, 1.5);
    // regulation lines
    this.vline(V, REGS.minX, bad.has('length') ? C.bad : C.limit, [6, 4], 'rear limit');
    this.vline(V, REGS.maxX, bad.has('length') ? C.bad : C.limit, [6, 4], 'front limit');
    this.hline(V, REGS.maxHeight, bad.has('height') ? C.bad : C.limit, [6, 4], `max height ${REGS.maxHeight.toFixed(2)} m`, REGS.minX, REGS.maxX);
    this.hline(V, 0, 'rgba(111,220,255,0.35)', [2, 3], 'floor (reference plane)', REGS.minX, REGS.maxX);
    if (part === 'body') {
      // cockpit band: where the top line must be for the driver; roll hoop height
      const x0 = COCKPIT.xs[0] + 0.05, x1 = COCKPIT.xs[COCKPIT.xs.length - 1] - 0.05, cb = bad.has('cockpit');
      g.fillStyle = cb ? 'rgba(255,77,77,0.16)' : 'rgba(80,220,140,0.08)';
      const X0 = this.px(V, x1), X1 = this.px(V, x0);
      g.fillRect(X0, this.py(V, COCKPIT.topMax), X1 - X0, (COCKPIT.topMax - COCKPIT.topMin) * k);
      g.strokeStyle = cb ? C.bad : C.ok; g.setLineDash([3, 3]); g.lineWidth = 1;
      g.strokeRect(X0, this.py(V, COCKPIT.topMax), X1 - X0, (COCKPIT.topMax - COCKPIT.topMin) * k);
      this.path(V, [[ROLLHOOP.x0, ROLLHOOP.top], [ROLLHOOP.x1, ROLLHOOP.top]], cb ? C.bad : C.ok, 2);
      g.setLineDash([]);
      g.fillStyle = C.dim; g.font = '10px system-ui, sans-serif';
      g.fillText('roll hoop', this.px(V, ROLLHOOP.x1) + 4, this.py(V, ROLLHOOP.top) - 4);
      // front suspension mounts the nose must cover
      for (const x of SUSP_F.xs) this.path(V, [[x, SUSP_F.low], [x, SUSP_F.high]], bad.has('mounts') ? C.bad : C.ok, 2, [2, 2]);
    }
    // wheels
    for (const xa of [0, WHEELBASE]) {
      const c = F.toDraw(xa, TYRE_R);
      g.beginPath(); g.arc(this.px(V, c[0]), this.py(V, c[1]), TYRE_R * k, 0, Math.PI * 2);
      g.fillStyle = C.wheel; g.fill(); g.strokeStyle = bad.has('wheels') ? C.bad : C.wheelLine; g.lineWidth = 1.5; g.stroke();
      g.beginPath(); g.arc(this.px(V, c[0]), this.py(V, c[1]), 0.23 * k, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(140,150,165,0.5)'; g.lineWidth = 1; g.stroke();
    }
    const fill = (on) => (on ? C.active : C.part), stroke = (on) => (on ? 'rgba(111,220,255,0.7)' : C.partLine);
    // floor: the plank and the tunnel roof
    {
      const on = part === 'floor';
      const roof = this.sample(FL.under, FL.x0, FL.x1, 80);
      this.poly(V, [[FL.x0, 0], [FL.x1, 0], ...roof.slice().reverse().map(([x, y]) => [x, y + 0.014])], fill(on), stroke(on));
    }
    this.poly(V, [...REAR_STRUCTURE.map(r => [r[0], r[2]]), ...REAR_STRUCTURE.slice().reverse().map(r => [r[0], r[1]])], C.part, C.partLine);
    // sidepods
    if (P) {
      const on = part === 'pods';
      const top = this.sample(P.top, P.x0, P.x1, 60), bot = this.sample(P.bot, P.x0, P.x1, 60);
      this.poly(V, [...top, ...bot.reverse()], on ? 'rgba(111,220,255,0.12)' : C.part, stroke(on));
    }
    // body
    {
      const on = part === 'body';
      const top = this.sample(cur.top, cur.x0, cur.x1, 160), bot = this.sample(cur.bot, cur.x0, cur.x1, 160);
      this.poly(V, [...top, ...bot.slice().reverse()], hexA(spec.color, on ? 0.42 : 0.18), on ? null : C.partLine);
      const pts = [];
      for (let x = COCKPIT.xs[0]; x <= COCKPIT.xs[COCKPIT.xs.length - 1] + 1e-6; x += 0.02) pts.push([x, cur.top(x)]);
      this.path(V, pts, 'rgba(0,0,0,0.85)', 4);
      if (on) { this.path(V, [top[0], bot[0]], C.line, 2.2); this.path(V, [top[160], bot[160]], C.line, 2.2); }
    }
    // sidepods again on top of the body when they are the part being drawn
    if (P && part === 'pods') {
      const top = this.sample(P.top, P.x0, P.x1, 60), bot = this.sample(P.bot, P.x0, P.x1, 60);
      this.poly(V, [...top, ...bot.slice().reverse()], 'rgba(111,220,255,0.10)', null);
      this.path(V, [top[0], bot[0]], C.line, 2); this.path(V, [top[60], bot[60]], 'rgba(111,220,255,0.5)', 2);
    }
    // halo, helmet, mirror
    this.path(V, HALO.side, 'rgba(190,198,210,0.7)', Math.max(2, 0.04 * k));
    g.beginPath();
    g.ellipse(this.px(V, DRIVER.helmet[0]), this.py(V, DRIVER.helmet[1]), DRIVER.helmetR[0] * k, DRIVER.helmetR[1] * k, 0, 0, Math.PI * 2);
    g.fillStyle = hexA(spec.helmet, 0.45); g.fill(); g.strokeStyle = C.partLine; g.lineWidth = 1; g.stroke();
    this.poly(V, [[MIRROR.x - 0.11, MIRROR.y + 0.02], [MIRROR.x + 0.21, MIRROR.y + 0.02], [MIRROR.x + 0.21, MIRROR.y + 0.14], [MIRROR.x - 0.11, MIRROR.y + 0.14]], C.part, C.partLine);
    // wings (middle sections; the tip section faint)
    for (const which of ['fw', 'rw']) {
      if (!spec[which].on) continue;
      const W = G.wing(which), on = part === which;
      this.poly(V, W.plate, on ? 'rgba(111,220,255,0.10)' : C.part, on ? null : C.partLine);
      if (on) for (const e of W.els) this.path(V, [W.map(e.le, W.tip), W.map(e.mid, W.tip), W.map(e.te, W.tip)], 'rgba(200,208,220,0.35)', Math.max(1.5, 0.02 * k), [4, 3]);
      const list = W.beam ? [...W.els, W.beam] : W.els;
      if (!on) for (const e of list) this.path(V, [e.le, e.mid, e.te], 'rgba(200,208,220,0.8)', Math.max(2, 0.018 * k));
      if (which === 'fw') {
        const m = W.els[0], px = m.le[0] - 0.12, y1 = cur.bot(Math.min(px, cur.x1)) + 0.02;
        if (px < cur.x1 && y1 > m.le[1] + 0.02) this.path(V, [[px, m.le[1] + 0.015], [px, y1]], C.partLine, 3);
      } else {
        const m = W.els[0], px = m.le[0] - WING.rwPylonX;
        this.path(V, [[px, Math.min(m.le[1], m.te[1])], [px, 0.39]], C.partLine, 3);
      }
    }
    void rx; void rw;
  }

  drawTop(V, spec, G, bad) {
    const g = this.g, { C: cur, P, FL } = G, part = this.part, k = V.cam.k;
    this.hline(V, 0, 'rgba(200,215,235,0.35)', [10, 4, 2, 4], 'centre line', REGS.minX - 0.3, REGS.maxX + 0.3);
    this.vline(V, REGS.minX, bad.has('length') ? C.bad : C.limit, [6, 4]);
    this.vline(V, REGS.maxX, bad.has('length') ? C.bad : C.limit, [6, 4]);
    this.hline(V, REGS.maxWidth / 2, bad.has('width') ? C.bad : C.limit, [6, 4], `max width ${REGS.maxWidth.toFixed(2)} m`, REGS.minX, REGS.maxX);
    // wheels and the zones around them the parts must stay out of
    for (const [xa, wy, tw] of [[0, WHEEL_Y_R, WHEEL_W_R], [WHEELBASE, WHEEL_Y_F, WHEEL_W_F]]) {
      const gp = REGS.wheelGap, zin = wy - tw / 2 - gp;
      const zx0 = this.px(V, xa + TYRE_R + gp), zx1 = this.px(V, xa - TYRE_R - gp);
      g.fillStyle = bad.has('wheels') ? 'rgba(255,77,77,0.28)' : C.zone;
      g.fillRect(zx0, this.py(V, zin), zx1 - zx0, (REGS.maxWidth / 2 + 0.02 - zin) * k);
      g.strokeStyle = bad.has('wheels') ? C.bad : C.zoneLine; g.setLineDash([4, 3]); g.lineWidth = 1;
      g.strokeRect(zx0, this.py(V, zin), zx1 - zx0, (REGS.maxWidth / 2 + 0.02 - zin) * k);
      g.setLineDash([]);
      this.poly(V, [[xa - TYRE_R, wy - tw / 2], [xa + TYRE_R, wy - tw / 2], [xa + TYRE_R, wy + tw / 2], [xa - TYRE_R, wy + tw / 2]], C.wheel, C.wheelLine, 1.5);
    }
    const stroke = (on) => (on ? 'rgba(111,220,255,0.7)' : C.partLine);
    // floor
    {
      const on = part === 'floor', e = this.sample(FL.edge, FL.x0, FL.x1, 80);
      this.poly(V, [[FL.x0, 0], ...e, [FL.x1, 0]], on ? C.active : C.part, stroke(on));
    }
    this.poly(V, [[REAR_STRUCTURE[0][0], 0], [REAR_STRUCTURE[0][0], 0.153], [-0.4, 0.12], [REAR_STRUCTURE[REAR_STRUCTURE.length - 1][0], 0.08], [REAR_STRUCTURE[REAR_STRUCTURE.length - 1][0], 0]], C.part, C.partLine);
    // wings seen from above
    for (const which of ['fw', 'rw']) {
      if (!spec[which].on) continue;
      const W = G.wing(which);
      const n = 16, le = [], te = [];
      for (let i = 0; i <= n; i++) { const z = W.tip * i / n, a = W.at(z); le.push([a.xl, z]); te.push([a.xl - a.c, z]); }
      this.poly(V, [...le, ...te.reverse()], C.part, C.partLine);
      const xs = W.plate.map(p => p[0]);
      this.poly(V, [[Math.max(...xs), W.tip - 0.006], [Math.min(...xs), W.tip - 0.006], [Math.min(...xs), W.tip + 0.006], [Math.max(...xs), W.tip + 0.006]], C.part, C.partLine);
    }
    // sidepods
    if (P) {
      const on = part === 'pods', e = this.sample(P.wid, P.x0, P.x1, 60);
      this.poly(V, [[P.x0, 0], ...e, [P.x1, 0]], on ? 'rgba(111,220,255,0.12)' : C.part, stroke(on));
    }
    // body half
    {
      const on = part === 'body', half = this.sample(cur.wid, cur.x0, cur.x1, 160);
      this.poly(V, [[cur.x0, 0], ...half, [cur.x1, 0]], hexA(spec.color, on ? 0.42 : 0.18), on ? null : C.partLine);
      if (on) {
        const pts = COCKPIT.xs.map((x, i) => [x, COCKPIT.hw[i]]);
        this.path(V, [[COCKPIT.xs[0], 0], ...pts, [COCKPIT.xs[COCKPIT.xs.length - 1], 0]], bad.has('cockpit') ? C.bad : 'rgba(0,0,0,0.75)', 2, [4, 3]);
        this.path(V, [[SUSP_F.xs[0], SUSP_F.hw], [SUSP_F.xs[1], SUSP_F.hw]], bad.has('mounts') ? C.bad : C.ok, 2, [2, 2]);
      }
    }
    if (P && part === 'pods') {
      const e = this.sample(P.wid, P.x0, P.x1, 60);
      this.poly(V, [[P.x0, 0], ...e, [P.x1, 0]], 'rgba(111,220,255,0.10)', null);
    }
    // helmet and mirrors
    g.beginPath();
    g.ellipse(this.px(V, DRIVER.helmet[0]), this.py(V, 0), DRIVER.helmetR[0] * k, DRIVER.helmetR[2] * k, 0, 0, Math.PI * 2);
    g.fillStyle = hexA(spec.helmet, 0.45); g.fill(); g.strokeStyle = C.partLine; g.stroke();
    this.poly(V, [[MIRROR.x - 0.11, MIRROR.z - 0.02], [MIRROR.x + 0.21, MIRROR.z - 0.02], [MIRROR.x + 0.21, MIRROR.z + 0.13], [MIRROR.x - 0.11, MIRROR.z + 0.13]], C.part, C.partLine);
  }

  // a wing seen from above, nose up: u = z (span), v = x
  drawPlan(V, spec, G, bad) {
    const g = this.g, part = this.part, front = part === 'fw', k = V.cam.k;
    const W = spec[part].on ? G.wing(part) : null;
    const maxSpan = front ? REGS.fwSpan : REGS.rwSpan;
    this.vline(V, 0, 'rgba(200,215,235,0.35)', [10, 4, 2, 4]);
    const wb = bad.has('wings') || bad.has('width');
    for (const s of [-1, 1]) this.vline(V, s * maxSpan / 2, wb ? C.bad : C.limit, [6, 4], s > 0 ? `max span ${maxSpan.toFixed(2)} m` : null);
    // nose / gearbox and wheels for reference
    const cur = G.C;
    if (front) {
      const xs = [], n = 30, x0 = Math.max(cur.x0, 3.3);
      for (let i = 0; i <= n; i++) { const x = x0 + (cur.x1 - x0) * i / n; xs.push([cur.wid(x), x]); }
      this.poly(V, [...xs, ...xs.slice().reverse().map(([z, x]) => [-z, x])], hexA(spec.color, 0.18), C.partLine);
      for (const s of [-1, 1]) {
        const z0 = s * (WHEEL_Y_F - WHEEL_W_F / 2), z1 = s * (WHEEL_Y_F + WHEEL_W_F / 2);
        this.poly(V, [[z0, WHEELBASE - TYRE_R], [z1, WHEELBASE - TYRE_R], [z1, WHEELBASE + TYRE_R], [z0, WHEELBASE + TYRE_R]], C.wheel, bad.has('wheels') ? C.bad : C.wheelLine, 1.5);
      }
    } else {
      this.poly(V, [[-0.153, 0.42], [0.153, 0.42], [0.08, -0.66], [-0.08, -0.66]], C.part, C.partLine);
      for (const s of [-1, 1]) {
        const z0 = s * (WHEEL_Y_R - WHEEL_W_R / 2), z1 = s * (WHEEL_Y_R + WHEEL_W_R / 2);
        this.poly(V, [[z0, -TYRE_R], [z1, -TYRE_R], [z1, TYRE_R], [z0, TYRE_R]], C.wheel, C.wheelLine, 1.5);
      }
    }
    if (!W) return;
    // the wing: outline, each element across the span, endplates, beam wing
    const n = 24, le = [], te = [];
    for (let i = -n; i <= n; i++) { const z = W.tip * i / n, a = W.at(Math.abs(z)); le.push([z, a.xl]); te.push([z, a.xl - a.c]); }
    this.poly(V, [...le, ...te.slice().reverse()], C.active, null);
    for (const e of W.els) {
      const a = [], b = [];
      for (let i = -n; i <= n; i++) { const z = W.tip * i / n; a.push([z, W.map(e.le, Math.abs(z))[0]]); b.push([z, W.map(e.te, Math.abs(z))[0]]); }
      this.poly(V, [...a, ...b.reverse()], 'rgba(200,208,220,0.12)', 'rgba(200,208,220,0.45)');
    }
    const pxs = W.plate.map(p => p[0]);
    for (const s of [-1, 1]) {
      const z = s * W.tip;
      this.poly(V, [[z - WING.plateT / 2, Math.min(...pxs)], [z + WING.plateT / 2, Math.min(...pxs)], [z + WING.plateT / 2, Math.max(...pxs)], [z - WING.plateT / 2, Math.max(...pxs)]], hexA(spec.color2, 0.8), C.partLine);
    }
    if (W.beam) this.poly(V, [[-WING.beamSpan / 2, W.beam.le[0]], [WING.beamSpan / 2, W.beam.le[0]], [WING.beamSpan / 2, W.beam.te[0]], [-WING.beamSpan / 2, W.beam.te[0]]], 'rgba(200,208,220,0.1)', 'rgba(200,208,220,0.45)', 1, [3, 3]);
    // the mirrored half of the drawn lines (faint)
    this.path(V, le.slice(0, n + 1), 'rgba(111,220,255,0.35)', 1.5);
    this.path(V, te.slice(0, n + 1), 'rgba(111,220,255,0.35)', 1.5);
    g.fillStyle = C.dim; g.font = '10px system-ui, sans-serif';
    g.fillText(`span ${(W.span * 100).toFixed(0)} cm   area ${W.S.toFixed(2)} m²   sweep ${W.sweep.toFixed(0)}°`, V.rect[0] + 10, V.rect[1] + V.rect[3] - 18);
    void k;
  }

  // the current part's lines and handles
  drawEditable(V, spec) {
    const g = this.g;
    for (const def of this.lines(spec)) {
      if (def.view !== V.id) continue;
      const pts = readLine(spec, def);
      const hot = (this.hover && this.hover.line === def.id) || (this.drag && this.drag.line === def.id);
      const col = hot ? C.lineHot : C.line;
      if (def.kind === 'fn') {
        const f = curveFn(pts), a = pts[0][0], b = pts[pts.length - 1][0];
        let line = this.sample(f, a, b, 120);
        if (def.view === 'top') line = [[a, 0], ...line, [b, 0]];
        this.path(V, line, col, 2.2);
      } else if (def.kind === 'el') {
        const e = { te: pts[0], mid: pts[1], le: pts[2], chord: Math.hypot(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1]) };
        const sec = elementOutline(e);
        this.poly(V, sec, hot ? 'rgba(111,220,255,0.35)' : 'rgba(111,220,255,0.18)', col, 1.6);
        this.path(V, [pts[2], pts[1], pts[0]], 'rgba(255,255,255,0.35)', 1, [2, 2]);
        const selEl = this.sel && this.sel.line === def.id;
        if (hot || selEl) {
          // its name and angle, above it
          const ang = Math.atan2(pts[0][1] - pts[2][1], pts[2][0] - pts[0][0]) * 180 / Math.PI;
          const txt = `${def.label}  ${ang.toFixed(1)}°  chord ${(e.chord * 100).toFixed(0)} cm`;
          g.font = '600 11px system-ui, sans-serif';
          const X = this.px(V, (pts[0][0] + pts[2][0]) / 2) - g.measureText(txt).width / 2, Y = this.py(V, Math.max(pts[0][1], pts[1][1], pts[2][1])) - 14;
          g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(X - 5, Y - 12, g.measureText(txt).width + 10, 17);
          g.fillStyle = '#fff'; g.fillText(txt, X, Y);
        }
      } else {
        this.poly(V, pts, null, col, 2);
      }
      pts.forEach((p, i) => {
        if (def.lockFirst && i === 0) return;
        const X = this.px(V, p[0]), Y = this.py(V, p[1]);
        const sel = this.sel && this.sel.line === def.id && this.sel.i === i;
        const hov = this.hover && this.hover.line === def.id && this.hover.i === i;
        const end = def.kind === 'fn' && (i === 0 || i === pts.length - 1);
        g.beginPath();
        if (end) g.rect(X - 5, Y - 5, 10, 10); else g.arc(X, Y, sel || hov ? 6 : (def.kind === 'el' && i === 1 ? 3.5 : 4.5), 0, Math.PI * 2);
        g.fillStyle = sel ? C.handleRing : C.handle;
        g.fill();
        g.lineWidth = 2; g.strokeStyle = sel ? '#ffffff' : C.handleRing; g.stroke();
      });
    }
    // a point being added: show where
    if (this.hover && this.hover.u !== undefined && this.hover.view === V.id && !this.drag) {
      const def = this.lineById(this.hover.line);
      if (def && def.kind !== 'el') {
        const X = this.px(V, this.hover.u), Y = this.py(V, this.hover.v);
        g.beginPath(); g.arc(X, Y, 5, 0, Math.PI * 2);
        g.strokeStyle = C.lineHot; g.setLineDash([2, 2]); g.lineWidth = 1.5; g.stroke(); g.setLineDash([]);
        g.fillStyle = C.lineHot; g.font = '600 12px system-ui, sans-serif'; g.fillText('+', X + 7, Y - 6);
      }
    }
    // the dragged point's numbers
    if (this.drag && this.drag.kind === 'point' && this.drag.view === V.id && this.drag.work) {
      const def = this.linesOf(this.drag.work).find(l => l.id === this.drag.line);
      const p = def && readLine(this.drag.work, def)[this.drag.i];
      if (p) {
        const X = this.px(V, p[0]), Y = this.py(V, p[1]);
        const txt = V.id === 'top' ? `${(p[1] * 200).toFixed(0)} cm wide` : V.id === 'plan' ? `${(p[0] * 200).toFixed(0)} cm span` : `${(p[1] * 100).toFixed(1)} cm`;
        g.font = '600 11px system-ui, sans-serif';
        const w = g.measureText(txt).width + 10;
        g.fillStyle = 'rgba(0,0,0,0.7)'; g.fillRect(X + 10, Y - 26, w, 18);
        g.fillStyle = '#fff'; g.fillText(txt, X + 15, Y - 13);
      }
    }
    for (const gd of this.guides) {
      if (gd.view !== V.id) continue;
      if (gd.axis === 'u') this.vline(V, gd.v, C.guide, [2, 2]);
      else this.hline(V, gd.v, C.guide, [2, 2], null, -10, 10);
    }
  }

  drawMarks(V) {
    if (!this.check) return;
    const g = this.g;
    const t = performance.now() / 1000;
    let any = false;
    const wing = this.wingPart();
    for (const r of this.check.rules) {
      if (r.ok || !r.mark) continue;
      // marks are { view: side | top | plan, x, y }; top and plan marks are both (x, half-width), so they swap over
      let mv = r.mark.view;
      if (wing && mv === 'top') mv = 'plan';
      if (!wing && mv === 'plan') mv = 'top';
      if (mv !== V.id) continue;
      // a wing's own views only show that wing's problems (the rest of the car is out of sight)
      if (wing && r.mark.part && r.mark.part !== this.part) continue;
      any = true;
      const X = this.px(V, mv === 'plan' ? r.mark.y : r.mark.x), Y = this.py(V, mv === 'plan' ? r.mark.x : r.mark.y);
      g.beginPath(); g.arc(X, Y, 10 + 2 * Math.sin(t * 5), 0, Math.PI * 2);
      g.strokeStyle = C.bad; g.lineWidth = 2.5; g.stroke();
      g.font = '600 11px system-ui, sans-serif';
      const w = g.measureText(r.name).width + 10;
      g.fillStyle = 'rgba(120,10,10,0.85)'; g.fillRect(X + 13, Y - 22, w, 17);
      g.fillStyle = '#fff'; g.fillText(r.name, X + 18, Y - 10);
    }
    if (any) this.redraw();   // keep the ring pulsing
  }
}

// outline of a wing element for the board (thin airfoil around the curve through le, mid, te)
function elementOutline(e, n = 10, thick = 0.11) {
  const { te, mid, le } = e;
  const c = [2 * mid[0] - (le[0] + te[0]) / 2, 2 * mid[1] - (le[1] + te[1]) / 2];
  const at = (t) => [(1 - t) * (1 - t) * le[0] + 2 * (1 - t) * t * c[0] + t * t * te[0], (1 - t) * (1 - t) * le[1] + 2 * (1 - t) * t * c[1] + t * t * te[1]];
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const t = 0.5 - 0.5 * Math.cos(Math.PI * i / n), p = at(t), q = at(Math.min(1, t + 0.01)), r = at(Math.max(0, t - 0.01));
    let dx = q[0] - r[0], dy = q[1] - r[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const h = 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4) * e.chord;
    up.push([p[0] + dy * h, p[1] - dx * h]); lo.push([p[0] - dy * h, p[1] + dx * h]);
  }
  return [...up, ...lo.reverse()];
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export { cockpitHalfWidth };
