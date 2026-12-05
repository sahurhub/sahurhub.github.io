// SLIP STREAM - the paint board: paint the livery on the car's side view and top view (nose on the LEFT).
// The side picture is projected through the car onto both sides; the top picture covers the whole top.
// Tools: brush, eraser, line (stripes), box, circle, fill, number / text. Paint shows on the 3D car as you go.
import { bodyCurves, podCurves, wingGeo } from '../car/spec.js';
import { WHEELBASE, TYRE_R, COCKPIT } from '../car/regs.js';
import { LIVERY } from '../car/paint.js';
import { frame } from '../car/spec.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class PaintBoard {
  // livery: Livery. get(): the spec. commit(): the paint changed (one undo step). info(text).
  constructor(canvas, { livery, get, commit, info }) {
    this.cv = canvas; this.g = canvas.getContext('2d');
    this.lv = livery; this.get = get; this.commit = commit; this.info = info || (() => {});
    this.tool = 'brush'; this.color = '#ffffff'; this.size = 0.08; this.mirror = true;
    this.text = '27'; this.textH = 0.28; this.outline = true;
    this.selDecal = null; this.op = null; this.mouse = null; this.dirty = true;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('pointercancel', e => this.up(e));
    canvas.addEventListener('pointerleave', () => { this.mouse = null; this.redraw(); });
    canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.resize();
    const tick = () => { if (this.dirty && !this.cv.hidden) { this.dirty = false; this.draw(); } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  redraw() { this.dirty = true; }

  resize() {
    const r = this.cv.parentElement.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height; this.dpr = dpr;
    this.cv.width = Math.round(this.W * dpr); this.cv.height = Math.round(this.H * dpr);
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.fit();
  }
  fit() {
    const lab = 22, sideH = 1.12, topH = 2 * LIVERY.TOP_W + 0.06, xr = 6.4;
    const k = Math.max(20, Math.min((this.W - 24) / xr, (this.H - 2 * lab - 10) / (sideH + topH)));
    const extra = Math.max(0, this.H - 2 * lab - 10 - (sideH + topH) * k);
    this.k = k; this.xc = 1.8;
    this.split = lab + sideH * k + 5 + extra / 2;
    this.oyS = lab + extra / 4 + 1.06 * k;
    this.oyT = this.split + lab + extra / 4 + (LIVERY.TOP_W + 0.03) * k;
    this.redraw();
  }
  sx(x) { return this.W / 2 + (this.xc - x) * this.k; }
  wx(px) { return this.xc - (px - this.W / 2) / this.k; }
  sy(view, v) { return (view === 'side' ? this.oyS : this.oyT) - v * this.k; }
  wy(view, py) { return ((view === 'side' ? this.oyS : this.oyT) - py) / this.k; }
  viewAt(py) { return py < this.split ? 'side' : 'top'; }
  pos(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  wheel(e) {
    e.preventDefault();
    const [px, py] = this.pos(e), view = this.viewAt(py);
    const k2 = clamp(this.k * Math.exp(-e.deltaY * 0.0015), 40, 2500);
    const wx = this.wx(px), wv = this.wy(view, py);
    this.k = k2;
    this.xc = wx + (px - this.W / 2) / k2;
    if (view === 'side') this.oyS = py + wv * k2; else this.oyT = py + wv * k2;
    this.redraw();
  }

  // ---- painting on a layer
  ctx(view, erase = false) {
    const g = this.lv.layer[view].getContext('2d');
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    g.fillStyle = g.strokeStyle = this.color;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.lineWidth = Math.max(1, this.size * this.lv.ppm);
    return g;
  }
  // run fn(g, map) once, or twice (mirrored across the centre line) on the top view
  each(view, fn) {
    const sets = [(x, v) => this.lv.px(view, x, v)];
    if (view === 'top' && this.mirror) sets.push((x, v) => this.lv.px(view, x, -v));
    for (const map of sets) fn(map);
  }
  stroke(view, a, b, erase) {
    this.each(view, (map) => {
      const g = this.ctx(view, erase);
      const p = map(...a), q = map(...b);
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
      g.globalCompositeOperation = 'source-over';
    });
    this.lv.painted[view] = true;
  }
  shape(view, kind, a, b) {
    this.each(view, (map) => {
      const g = this.ctx(view);
      const p = map(...a), q = map(...b);
      g.beginPath();
      if (kind === 'line') { g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
      else if (kind === 'rect') { g.fillRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); }
      else { g.ellipse((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.abs(q[0] - p[0]) / 2, Math.abs(q[1] - p[1]) / 2, 0, 0, Math.PI * 2); g.fill(); }
    });
    this.lv.painted[view] = true;
  }
  fill(view, x, v) {
    const mask = this.fillMask(view);
    let any = false;
    this.each(view, (map) => {
      const [u, w] = map(x, v).map(Math.floor);
      if (floodFill(this.lv.layer[view], u, w, this.color, mask)) any = true;
    });
    if (any) this.lv.painted[view] = true;
    return any;
  }
  // where the car is in a layer's pixels (Fill stays inside the car)
  fillMask(view) {
    const L = this.lv.layer[view];
    const m = document.createElement('canvas');
    m.width = L.width; m.height = L.height;
    const g = m.getContext('2d');
    g.beginPath();
    for (const pts of this.silhouettes(this.get())[view]) {
      pts.forEach(([x, v], i) => { const [u, w] = this.lv.px(view, x, v); if (i) g.lineTo(u, w); else g.moveTo(u, w); });
      g.closePath();
    }
    g.fillStyle = '#fff'; g.fill('nonzero');
    g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.stroke();
    return g.getImageData(0, 0, m.width, m.height).data;
  }

  // ---- decals
  hitDecal(view, x, v) {
    for (let i = this.lv.decals.length - 1; i >= 0; i--) {
      const d = this.lv.decals[i];
      if (d.view !== view) continue;
      const [w, h] = this.lv.decalSize(d);
      if (Math.abs(x - d.x) < w / 2 + 0.03 && Math.abs(v - d.v) < h / 2 + 0.03) return d;
    }
    return null;
  }
  deleteDecal(d) {
    this.lv.decals = this.lv.decals.filter(o => o !== d);
    if (this.selDecal === d) this.selDecal = null;
    this.lv.compose(); this.commit(); this.redraw();
  }

  // ---- pointer
  down(e) {
    const [px, py] = this.pos(e);
    this.cv.setPointerCapture(e.pointerId);
    const view = this.viewAt(py), x = this.wx(px), v = this.wy(view, py);
    if (e.button === 1 || e.button === 2) { this.op = { kind: 'pan', view, start: [px, py], xc: this.xc, oyS: this.oyS, oyT: this.oyT }; return; }
    if (e.button !== 0) return;
    const t = this.tool;
    if (t === 'text') {
      const hit = this.hitDecal(view, x, v);
      if (hit) { this.selDecal = hit; this.op = { kind: 'decal', d: hit, off: [hit.x - x, hit.v - v], moved: false }; }
      else if (this.text.trim()) {
        const d = { view, text: this.text.trim().slice(0, 12), x, v, h: this.textH, color: this.color, outline: this.outline };
        this.lv.decals.push(d);
        this.selDecal = d;
        this.lv.compose(); this.commit();
      }
      if (this.onDecals) this.onDecals();
      this.redraw();
      return;
    }
    if (t === 'fill') {
      if (this.fill(view, x, v)) { this.lv.compose(); this.commit(); }
      else this.info('Fill: click on the car (inside its outline) to fill that area.');
      this.redraw();
      return;
    }
    if (t === 'brush' || t === 'eraser') {
      this.op = { kind: 'stroke', view, last: [x, v], erase: t === 'eraser' };
      this.stroke(view, [x, v], [x + 1e-4, v], t === 'eraser');
      this.lv.compose();
      this.redraw();
      return;
    }
    this.op = { kind: 'shape', view, a: [x, v], b: [x, v], shape: t };
  }
  move(e) {
    const [px, py] = this.pos(e);
    this.mouse = [px, py];
    const op = this.op;
    if (op && op.kind === 'pan') {
      this.xc = op.xc - (px - op.start[0]) / this.k;
      if (op.view === 'side') this.oyS = op.oyS + (py - op.start[1]); else this.oyT = op.oyT + (py - op.start[1]);
    } else if (op && op.kind === 'stroke') {
      const p = [this.wx(px), this.wy(op.view, py)];
      this.stroke(op.view, op.last, p, op.erase);
      op.last = p;
      this.lv.compose();
    } else if (op && op.kind === 'shape') {
      let b = [this.wx(px), this.wy(op.view, py)];
      if (e.shiftKey && op.shape === 'line') {   // Shift: straight along or across the car
        if (Math.abs(b[0] - op.a[0]) > Math.abs(b[1] - op.a[1])) b[1] = op.a[1]; else b[0] = op.a[0];
      }
      op.b = b;
    } else if (op && op.kind === 'decal') {
      op.d.x = this.wx(px) + op.off[0];
      op.d.v = this.wy(op.d.view, py) + op.off[1];
      op.moved = true;
      this.lv.compose();
    } else {
      const view = this.viewAt(py);
      const tips = { brush: 'Brush: drag to paint', eraser: 'Eraser: drag to rub out paint', line: 'Stripe: drag a line (Shift: straight)',
        rect: 'Box: drag to paint a box', ellipse: 'Circle: drag to paint a circle', fill: 'Fill: click an area to fill it',
        text: 'Number / text: click to place it, drag to move it' };
      this.info(tips[this.tool] + (view === 'top' && this.mirror && this.tool !== 'text' ? '  (mirrored on both halves)' : '') + '   Right-drag moves the board, scroll zooms.');
    }
    this.redraw();
  }
  up() {
    const op = this.op;
    this.op = null;
    if (!op) return;
    if (op.kind === 'stroke') this.commit();
    else if (op.kind === 'shape') {
      if (Math.hypot(op.b[0] - op.a[0], op.b[1] - op.a[1]) > 0.01) { this.shape(op.view, op.shape, op.a, op.b); this.lv.compose(); this.commit(); }
    } else if (op.kind === 'decal' && op.moved) this.commit();
    this.redraw();
  }

  // ---- drawing
  silhouettes(spec) {
    const c = bodyCurves(spec), N = 120;
    const side = [], top = [], bot = [], wid = [];
    for (let i = 0; i <= N; i++) { const x = c.x0 + (c.x1 - c.x0) * i / N; side.push([x, c.top(x)]); bot.push([x, c.bot(x)]); wid.push([x, c.wid(x)]); }
    const S = [[...side, ...bot.reverse()]];
    const T = [[...wid, ...wid.slice().reverse().map(([x, w]) => [x, -w])]];
    if (spec.pods.on) {
      // the sidepods are painted too (their own drawing)
      const p = podCurves(spec), M = 60, top = [], under = [], half = [];
      for (let i = 0; i <= M; i++) { const x = p.x0 + (p.x1 - p.x0) * i / M; top.push([x, p.top(x)]); under.push([x, p.bot(x)]); half.push([x, p.wid(x)]); }
      S.push([...top, ...under.reverse()]);
      T.push([...half, ...half.slice().reverse().map(([x, w]) => [x, -w])]);
    }
    return { side: S, top: T, curves: c };
  }
  tracePath(view, polys) {
    const g = this.g;
    g.beginPath();
    for (const pts of polys) {
      pts.forEach(([x, v], i) => (i ? g.lineTo : g.moveTo).call(g, this.sx(x), this.sy(view, v)));
      g.closePath();
    }
  }
  draw() {
    const g = this.g, spec = this.get();
    if (!spec || !this.W) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#3a404b';   // mid grey, so both dark and light cars stand out
    g.fillRect(0, 0, this.W, this.H);
    const sil = this.silhouettes(spec);
    for (const view of ['side', 'top']) {
      g.save();
      g.beginPath();
      if (view === 'side') g.rect(0, 0, this.W, this.split); else g.rect(0, this.split, this.W, this.H - this.split);
      g.clip();
      this.drawView(view, spec, sil);
      g.restore();
    }
    g.strokeStyle = 'rgba(120,170,255,0.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, this.split + 0.5); g.lineTo(this.W, this.split + 0.5); g.stroke();
    g.font = '600 11px system-ui, sans-serif'; g.fillStyle = 'rgba(200,215,235,0.75)';
    g.fillText('SIDE VIEW (both sides)', 10, 15);
    g.fillText('TOP VIEW', 10, this.split + 15);
    g.font = '11px system-ui, sans-serif'; g.fillStyle = 'rgba(200,215,235,0.45)';
    g.fillText('numbers and text read the right way on both sides', 160, 15);
    g.fillText(this.mirror ? 'painting both halves (mirror on)' : 'mirror off', 80, this.split + 15);
  }
  drawView(view, spec, sil) {
    const g = this.g, k = this.k, polys = sil[view];
    // the car in its base colour, with the paint on top (faint outside the car, where it will not show)
    this.tracePath(view, polys);
    g.fillStyle = spec.color; g.fill('nonzero');
    const img = view === 'side' ? this.lv.out.side : this.lv.out.top;
    const left = this.sx(LIVERY.X1), top = this.sy(view, view === 'side' ? LIVERY.SIDE_H : LIVERY.TOP_W);
    const w = (LIVERY.X1 - LIVERY.X0) * k, h = (view === 'side' ? LIVERY.SIDE_H : 2 * LIVERY.TOP_W) * k;
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 0.22; g.drawImage(img, left, top, w, h); g.globalAlpha = 1;
    g.save(); this.tracePath(view, polys); g.clip('nonzero'); g.drawImage(img, left, top, w, h); g.restore();
    g.strokeStyle = 'rgba(111,220,255,0.7)'; g.lineWidth = 1.5;
    this.tracePath(view, polys); g.stroke();
    g.strokeStyle = 'rgba(120,170,255,0.18)'; g.setLineDash([4, 4]);
    g.strokeRect(left, top, w, h); g.setLineDash([]);
    if (view === 'side') {
      // wheels and wings drawn over the paint so the player sees what covers it
      const F = frame(spec);
      for (const xa of [0, WHEELBASE]) {
        const c = F.toDraw(xa, TYRE_R);
        g.beginPath(); g.arc(this.sx(c[0]), this.sy(view, c[1]), TYRE_R * k, 0, Math.PI * 2);
        g.fillStyle = 'rgba(20,22,27,0.55)'; g.fill(); g.strokeStyle = 'rgba(140,150,165,0.6)'; g.lineWidth = 1; g.stroke();
      }
      for (const wn of ['fw', 'rw']) {
        if (!spec[wn].on) continue;
        const L = wingGeo(spec, wn);
        g.beginPath();
        L.plate.forEach(([x, v], i) => (i ? g.lineTo : g.moveTo).call(g, this.sx(x), this.sy(view, v)));
        g.closePath(); g.fillStyle = 'rgba(30,33,40,0.5)'; g.fill(); g.strokeStyle = 'rgba(170,182,200,0.5)'; g.stroke();
      }
    } else {
      // the cockpit opening is not painted
      const pts = COCKPIT.xs.map((x, i) => [x, COCKPIT.hw[i] * 0.85]);
      g.beginPath();
      [...pts, ...pts.slice().reverse().map(([x, v]) => [x, -v])].forEach(([x, v], i) => (i ? g.lineTo : g.moveTo).call(g, this.sx(x), this.sy(view, v)));
      g.closePath(); g.fillStyle = 'rgba(8,8,10,0.9)'; g.fill();
      g.strokeStyle = 'rgba(200,215,235,0.3)'; g.setLineDash([10, 4, 2, 4]);
      g.beginPath(); g.moveTo(this.sx(LIVERY.X1), this.sy(view, 0)); g.lineTo(this.sx(LIVERY.X0), this.sy(view, 0)); g.stroke(); g.setLineDash([]);
    }
    // shape being dragged
    const op = this.op;
    if (op && op.kind === 'shape' && op.view === view) {
      const [ax, av] = op.a, [bx, bv] = op.b;
      g.fillStyle = g.strokeStyle = this.color; g.globalAlpha = 0.75;
      g.lineWidth = this.size * k; g.lineCap = 'round';
      const mirrors = view === 'top' && this.mirror ? [1, -1] : [1];
      for (const m of mirrors) {
        const A = [this.sx(ax), this.sy(view, av * m)], B = [this.sx(bx), this.sy(view, bv * m)];
        g.beginPath();
        if (op.shape === 'line') { g.moveTo(...A); g.lineTo(...B); g.stroke(); }
        else if (op.shape === 'rect') g.fillRect(Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1]));
        else { g.ellipse((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, Math.abs(B[0] - A[0]) / 2, Math.abs(B[1] - A[1]) / 2, 0, 0, Math.PI * 2); g.fill(); }
      }
      g.globalAlpha = 1;
    }
    // selected decal
    const d = this.selDecal;
    if (d && d.view === view && this.tool === 'text') {
      const [w, h] = this.lv.decalSize(d);
      g.strokeStyle = '#22b8e8'; g.setLineDash([4, 3]); g.lineWidth = 1.5;
      g.strokeRect(this.sx(d.x + w / 2 + 0.02), this.sy(view, d.v + h / 2 + 0.02), (w + 0.04) * k, (h + 0.04) * k);
      g.setLineDash([]);
    }
    // brush outline under the pointer
    if (this.mouse && this.viewAt(this.mouse[1]) === view && (this.tool === 'brush' || this.tool === 'eraser' || this.tool === 'line')) {
      g.beginPath(); g.arc(this.mouse[0], this.mouse[1], Math.max(2, this.size * k / 2), 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.stroke();
    }
  }
}

// fill the area of similar colour around (x, y) on a canvas, only where mask (same size, RGBA) is set.
// Returns true if anything was filled.
function floodFill(canvas, x, y, hex, mask) {
  const W = canvas.width, H = canvas.height;
  if (x < 0 || y < 0 || x >= W || y >= H) return false;
  const g = canvas.getContext('2d');
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const n = parseInt(hex.slice(1), 16), R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255;
  const i0 = (y * W + x) * 4, r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2], a0 = d[i0 + 3];
  if (mask && mask[i0 + 3] === 0) return false;
  if (a0 === 255 && r0 === R && g0 === G && b0 === B) return false;
  const same = (i) => {
    if (mask && mask[i + 3] === 0) return false;
    const da = Math.abs(d[i + 3] - a0);
    if (a0 < 16) return d[i + 3] < 128;
    return da < 64 && Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) < 90;
  };
  const seen = new Uint8Array(W * H), stack = [x, y];
  while (stack.length) {
    const py = stack.pop(), px = stack.pop();
    let lx = px;
    while (lx > 0 && !seen[py * W + lx - 1] && same((py * W + lx - 1) * 4)) lx--;
    let rx = px;
    while (rx < W - 1 && !seen[py * W + rx + 1] && same((py * W + rx + 1) * 4)) rx++;
    for (let i = lx; i <= rx; i++) {
      const p = py * W + i;
      if (seen[p]) continue;
      seen[p] = 1;
      const o = p * 4;
      d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = 255;
      if (py > 0 && !seen[p - W] && same((p - W) * 4)) stack.push(i, py - 1);
      if (py < H - 1 && !seen[p + W] && same((p + W) * 4)) stack.push(i, py + 1);
    }
  }
  g.putImageData(img, 0, 0);
  return true;
}
