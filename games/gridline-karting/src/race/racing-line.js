// Gridline Karting - racing line and speed profile for the AI.
// The line is the track centre pushed sideways to make the path as smooth as possible (a classic
// "minimum curvature" relaxation), kept inside the track edges with a margin. The speed profile is the
// fastest the kart can take each point (side grip), then limited by how hard it can accelerate out of
// corners (forward pass) and brake into them (backward pass).
const G = 9.81;

export const AI_KART = {
  outdoor: { aLat: 1.34, a0: 5.4, vmax: 28.6, brake: 7.2 },
  indoor: { aLat: 1.2, a0: 4.6, vmax: 16.9, brake: 8.6 },
  hybrid: { aLat: 1.27, a0: 4.3, vmax: 22.3, brake: 7.8 },
};

export function computeRacingLine(geom, kartId, opts = {}) {
  const P = geom.main, n = P.n;
  const margin = opts.margin || 1.0;
  const e = new Float32Array(n);
  const lo = new Float32Array(n), hi = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    hi[i] = Math.max(0, geom.WL[i] - margin);
    lo[i] = -Math.max(0, geom.WR[i] - margin);
  }
  const NX = new Float32Array(n), NZ = new Float32Array(n);
  for (let i = 0; i < n; i++) { NX[i] = P.TZ[i]; NZ[i] = -P.TX[i]; }
  const px = (i) => P.X[i] + NX[i] * e[i];
  const pz = (i) => P.Z[i] + NZ[i] * e[i];
  const iters = opts.iterations || 260;
  const span = 3;
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      const a = (i - span + n) % n, b = (i + span) % n;
      const mx = (px(a) + px(b)) / 2, mz = (pz(a) + pz(b)) / 2;
      const target = (mx - P.X[i]) * NX[i] + (mz - P.Z[i]) * NZ[i];
      let v = e[i] + (target - e[i]) * 0.55;
      if (v > hi[i]) v = hi[i];
      if (v < lo[i]) v = lo[i];
      e[i] = v;
    }
  }
  // curvature of the line from three points 4 samples apart
  const k = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 4 + n) % n, b = (i + 4) % n;
    const ax = px(a), az = pz(a), bx = px(i), bz = pz(i), cx = px(b), cz = pz(b);
    const d1 = Math.hypot(bx - ax, bz - az), d2 = Math.hypot(cx - bx, cz - bz), d3 = Math.hypot(cx - ax, cz - az);
    const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    k[i] = d1 * d2 * d3 > 1e-6 ? (2 * cross) / (d1 * d2 * d3) : 0;
  }
  const spec = AI_KART[kartId] || AI_KART.outdoor;
  const aLat = spec.aLat * G * (opts.gripScale || 1);
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(spec.vmax, Math.sqrt(aLat / Math.max(Math.abs(k[i]), 1e-4)));
  const ds = (i) => Math.hypot(px((i + 1) % n) - px(i), pz((i + 1) % n) - pz(i));
  // two loops round so the start of the lap is right too
  for (let rep = 0; rep < 2; rep++) {
    for (let q = 0; q < n; q++) {           // forward: acceleration
      const i = q, j = (q + 1) % n;
      const latUse = Math.min(1, (v[i] * v[i] * Math.abs(k[i])) / aLat);
      const acc = spec.a0 * (1 - (v[i] / spec.vmax) ** 2) * Math.sqrt(Math.max(0.05, 1 - latUse * latUse));
      v[j] = Math.min(v[j], Math.sqrt(v[i] * v[i] + 2 * acc * ds(i)));
    }
    for (let q = n - 1; q >= 0; q--) {      // backward: braking
      const i = q, j = (q + 1) % n;
      const latUse = Math.min(1, (v[j] * v[j] * Math.abs(k[j])) / aLat);
      const dec = spec.brake * Math.sqrt(Math.max(0.1, 1 - latUse * latUse)) * (opts.brakeScale || 1);
      v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * dec * ds(i)));
    }
  }
  return { e, k, v, n, lo, hi, px, pz };
}
