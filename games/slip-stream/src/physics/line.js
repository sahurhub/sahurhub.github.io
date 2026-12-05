// SLIP STREAM - a closed line round a track (the centre line), sampled every ds metres: positions, headings and
// curvature, the nearest point to a car, and the point at a distance. Plain JavaScript (world X, Y; see car.js).
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Line {
  // pts: [[X, Y], ...] round the loop (the last point may repeat the first)
  constructor(pts, ds = 2) {
    const P = pts.slice();
    const d = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d(P[0], P[P.length - 1]) < 1e-6) P.pop();
    P.push(P[0]);
    let total = 0;
    const cum = [0];
    for (let i = 1; i < P.length; i++) { total += d(P[i - 1], P[i]); cum.push(total); }
    const n = Math.max(8, Math.round(total / ds));
    this.n = n; this.ds = total / n; this.length = total;
    this.X = new Float64Array(n); this.Y = new Float64Array(n);
    this.h = new Float64Array(n); this.kappa = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
      this.X[i] = P[j][0] + (P[j + 1][0] - P[j][0]) * t;
      this.Y[i] = P[j][1] + (P[j + 1][1] - P[j][1]) * t;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      this.h[i] = Math.atan2(this.Y[b] - this.Y[a], this.X[b] - this.X[a]);
    }
    // curvature (1 / radius, + = turning left), smoothed over about 12 m so corners have a short lead in
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) raw[i] = wrap(this.h[(i + 1) % n] - this.h[(i - 1 + n) % n]) / (2 * this.ds);
    const w = Math.max(1, Math.round(6 / this.ds));
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -w; k <= w; k++) sum += raw[(i + k + n) % n];
      this.kappa[i] = sum / (2 * w + 1);
    }
  }

  idx(s) { return ((Math.floor(s / this.ds) % this.n) + this.n) % this.n; }
  wrapS(s) { return ((s % this.length) + this.length) % this.length; }

  // point at distance s: { X, Y, h (heading), k (curvature) }
  at(s) {
    s = this.wrapS(s);
    const f = s / this.ds, i = Math.floor(f) % this.n, j = (i + 1) % this.n, t = f - Math.floor(f);
    return {
      X: this.X[i] + (this.X[j] - this.X[i]) * t, Y: this.Y[i] + (this.Y[j] - this.Y[i]) * t,
      h: this.h[i] + wrap(this.h[j] - this.h[i]) * t, k: this.kappa[i] + (this.kappa[j] - this.kappa[i]) * t,
    };
  }

  // nearest point to (X, Y): { i, s, off (+ = left of the line), h }. hint: the last index (searches near it).
  nearest(X, Y, hint = -1) {
    const n = this.n;
    let best = -1, bd = Infinity;
    const test = (i) => { const dx = this.X[i] - X, dy = this.Y[i] - Y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = i; } };
    if (hint >= 0) { for (let k = -40; k <= 80; k++) test((hint + k + n) % n); }
    if (hint < 0 || bd > 900) { for (let i = 0; i < n; i++) test(i); }
    // project onto the segment before or after the best sample
    let res = null;
    for (const [a, b] of [[(best - 1 + n) % n, best], [best, (best + 1) % n]]) {
      const ex = this.X[b] - this.X[a], ey = this.Y[b] - this.Y[a], L2 = ex * ex + ey * ey;
      const t = Math.min(1, Math.max(0, ((X - this.X[a]) * ex + (Y - this.Y[a]) * ey) / L2));
      const px = this.X[a] + ex * t, py = this.Y[a] + ey * t, dd = (X - px) ** 2 + (Y - py) ** 2;
      if (!res || dd < res.dd) {
        const L = Math.sqrt(L2);
        res = { dd, i: best, s: this.wrapS((a + t) * this.ds), off: (ex * (Y - this.Y[a]) - ey * (X - this.X[a])) / L, h: Math.atan2(ey, ex) };
      }
    }
    return res;
  }
}
