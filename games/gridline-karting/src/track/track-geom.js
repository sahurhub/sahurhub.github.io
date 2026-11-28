// Gridline Karting - track geometry: centre line, widths, kerbs, run-off, pit lane, indoor zones.
// Answers "what is under this wheel?", "how far round the lap is this kart?" and "where is the
// track at distance s?". Works from layout.json (written by the Blender track builder) or from the
// test world. Coordinates are game space: x/z ground, y up.
import { clamp } from '../core/util.js';

export class Path {
  /** pts: [[x, y, z, ...], ...] about 1 m apart. */
  constructor(pts, closed) {
    const n = pts.length;
    this.n = n; this.closed = closed;
    this.X = new Float32Array(n); this.Y = new Float32Array(n); this.Z = new Float32Array(n);
    this.S = new Float32Array(n + 1);
    this.TX = new Float32Array(n); this.TZ = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.X[i] = pts[i][0]; this.Y[i] = pts[i][1]; this.Z[i] = pts[i][2]; }
    let s = 0;
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const dx = this.X[j] - this.X[i], dz = this.Z[j] - this.Z[i];
      const l = Math.hypot(dx, dz) || 1e-6;
      this.TX[i] = dx / l; this.TZ[i] = dz / l;
      this.S[i] = s; s += l;
    }
    if (!closed) { this.TX[n - 1] = this.TX[n - 2]; this.TZ[n - 1] = this.TZ[n - 2]; this.S[n - 1] = s; }
    this.S[n] = s;
    this.length = s;
    this.segs = segs;
    this._r = { i: 0, t: 0, s: 0, d: 0, y: 0, dist: 1e9 };
  }

  /** Nearest point on segment i. Writes into out if closer than out.dist. */
  _seg(i, x, z, y, out, yTol) {
    const n = this.n, j = (i + 1) % n;
    const ax = this.X[i], az = this.Z[i];
    const dx = this.X[j] - ax, dz = this.Z[j] - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const yy = this.Y[i] + (this.Y[j] - this.Y[i]) * t;
    if (y !== null && Math.abs(yy - y) > yTol) return;
    const qx = ax + dx * t, qz = az + dz * t;
    const ex = x - qx, ez = z - qz;
    const dist = Math.hypot(ex, ez);
    if (dist < out.dist) {
      out.dist = dist; out.i = i; out.t = t; out.y = yy;
      out.s = this.S[i] + (this.S[i + 1] - this.S[i]) * t;
      // left normal of the segment = (tz, -tx)
      out.d = ex * this.TZ[i] - ez * this.TX[i];
    }
  }

  /** Nearest point. hint = last segment index (searches nearby first), y = height filter (crossovers). */
  nearest(x, z, y = null, hint = -1, out = this._r, window = 40) {
    out.dist = 1e9; out.i = -1;
    const yTol = 1.8;
    if (hint >= 0) {
      for (let k = -window; k <= window; k++) {
        let i = hint + k;
        if (this.closed) i = ((i % this.segs) + this.segs) % this.segs; else if (i < 0 || i >= this.segs) continue;
        this._seg(i, x, z, y, out, yTol);
      }
      if (out.i >= 0 && out.dist < 30) return out;
      out.dist = 1e9; out.i = -1;
    }
    for (let i = 0; i < this.segs; i++) this._seg(i, x, z, y, out, yTol);
    if (out.i < 0 && y !== null) for (let i = 0; i < this.segs; i++) this._seg(i, x, z, null, out, yTol);
    return out;
  }

  /** Point at distance s (wraps on closed paths), offset d to the left. */
  at(s, d = 0, out = {}) {
    const L = this.length;
    if (this.closed) { s %= L; if (s < 0) s += L; } else s = clamp(s, 0, L);
    // binary search on S
    let lo = 0, hi = this.segs - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.S[mid] <= s) lo = mid; else hi = mid - 1; }
    const i = lo, j = (i + 1) % this.n;
    const seg = this.S[i + 1] - this.S[i] || 1;
    const t = clamp((s - this.S[i]) / seg, 0, 1);
    const tx = this.TX[i], tz = this.TZ[i];
    out.x = this.X[i] + (this.X[j] - this.X[i]) * t + tz * d;
    out.z = this.Z[i] + (this.Z[j] - this.Z[i]) * t - tx * d;
    out.y = this.Y[i] + (this.Y[j] - this.Y[i]) * t;
    out.yaw = Math.atan2(tx, tz);
    out.i = i;
    return out;
  }

  /** Index of the sample nearest to distance s. */
  indexAt(s) { return this.at(s).i; }
}

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export class TrackGeom {
  constructor(layout) {
    this.layout = layout;
    const c = layout.center;
    this.main = new Path(c, true);
    const n = this.main.n;
    this.WL = new Float32Array(n); this.WR = new Float32Array(n);
    this.SF = new Uint8Array(n);
    this.surfNames = layout.surfaces || ['asphalt'];
    for (let i = 0; i < n; i++) { this.WL[i] = c[i][3]; this.WR[i] = c[i][4]; this.SF[i] = c[i][5] || 0; }
    // kerbs and run-off per sample and side (0 = left, 1 = right)
    this.kerbW = [new Float32Array(n), new Float32Array(n)];
    this.runType = [new Uint8Array(n), new Uint8Array(n)];
    this.runW = [new Float32Array(n), new Float32Array(n)];
    this.runNames = ['none', 'grass', 'gravel', 'concrete', 'asphalt', 'resin'];
    const rid = (t) => Math.max(0, this.runNames.indexOf(t));
    const each = (i0, i1, fn) => { if (i1 < i0) i1 += n; for (let k = i0; k <= i1; k++) fn(k % n); };
    for (const k of layout.kerbs || []) each(k.i0, k.i1, (i) => { this.kerbW[k.side > 0 ? 0 : 1][i] = k.w; });
    for (const r of layout.runoff || []) each(r.i0, r.i1, (i) => { const sd = r.side > 0 ? 0 : 1; this.runType[sd][i] = rid(r.type); this.runW[sd][i] = r.w; });
    this.ground = layout.ground || 'grass';
    this.pit = layout.pit ? new Path(layout.pit.pts, false) : null;
    if (this.pit) {
      this.pitW = new Float32Array(this.pit.n);
      for (let i = 0; i < this.pit.n; i++) this.pitW[i] = layout.pit.pts[i][3] || 3;
      // main-track distance for each pit lane sample (so a kart in the pits still has a lap position)
      this.pitS = new Float32Array(this.pit.n);
      const tmp = { i: 0, t: 0, s: 0, d: 0, y: 0, dist: 0 };
      for (let i = 0; i < this.pit.n; i++) { this.main.nearest(this.pit.X[i], this.pit.Z[i], null, -1, tmp); this.pitS[i] = tmp.s; }
    }
    this.indoor = layout.indoor || [];
    this.length = this.main.length;
    this.startS = this.main.S[layout.start ? layout.start.i : 0];
    this._a = { i: 0, t: 0, s: 0, d: 0, y: 0, dist: 0 };
    this._b = { i: 0, t: 0, s: 0, d: 0, y: 0, dist: 0 };
  }

  isIndoor(x, z) {
    for (const p of this.indoor) if (pointInPoly(x, z, p)) return true;
    return false;
  }

  /** Lap distance measured from the start line (0 .. length). */
  lapS(s) { let v = s - this.startS; if (v < 0) v += this.length; return v; }

  /**
   * What is at (x, z) near height y? hint = { main: idx, pit: idx } (updated in place).
   * Returns { surface, y, onTrack, offTrack, inPit, s, d, i }.
   */
  query(x, z, y, hint, out) {
    const a = this.main.nearest(x, z, y, hint ? hint.main : -1, this._a);
    if (hint) hint.main = a.i;
    const i = a.i, sd = a.d >= 0 ? 0 : 1;
    const half = sd === 0 ? this.WL[i] : this.WR[i];
    const ad = Math.abs(a.d);
    out.s = a.s; out.d = a.d; out.i = i; out.inPit = false; out.y = a.y;
    out.edge = ad - half;                 // > 0 = past the track edge
    if (ad <= half) { out.surface = this.surfNames[this.SF[i]] || 'asphalt'; out.onTrack = true; return out; }
    out.onTrack = false;
    const kw = this.kerbW[sd][i];
    if (kw > 0 && ad <= half + kw) { out.surface = 'kerb'; out.onTrack = true; return out; }
    if (this.pit) {
      const b = this.pit.nearest(x, z, y, hint ? hint.pit : -1, this._b, 30);
      if (hint) hint.pit = b.i;
      if (b.i >= 0 && Math.abs(b.d) <= this.pitW[b.i] / 2 + 0.3) {
        out.surface = 'pitlane'; out.inPit = true; out.onTrack = true; out.y = b.y;
        out.pitI = b.i; out.pitS = b.s; out.s = this.pitS[b.i];
        return out;
      }
    }
    const rt = this.runType[sd][i];
    if (rt > 0 && ad <= half + kw + this.runW[sd][i]) { out.surface = this.runNames[rt]; }
    else out.surface = this.ground;
    // off the ribbon the ground is flat at the track's base height
    out.y = this.layout.groundY !== undefined && out.edge > 1.5 ? this.layout.groundY : a.y;
    return out;
  }
}
