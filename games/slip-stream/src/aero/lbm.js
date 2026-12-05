// SLIP STREAM - the reference wind tunnel run: a 2D Lattice Boltzmann fluid solver (D2Q9, BGK collisions with a
// Smagorinsky eddy viscosity) in plain JavaScript. It measures the forces on the car's side outline.
// Only + - * / and Math.sqrt, always in the same order, in 64-bit numbers: the same grid gives exactly the same
// numbers in every browser and on the server. The GPU version in tunnel/flow.js is the same method, for the picture.
//
// Boundaries: air comes in on the left at speed u0 (column 0), leaves on the right at the free-stream pressure,
// the bottom is a rolling road moving with the air, the top lets the air slide along it.
// Forces: momentum exchange on every link between an air cell and a solid cell.
//
// Directions: 0 rest, 1 +x, 2 +y, 3 -x, 4 -y, 5 (+x,+y), 6 (-x,+y), 7 (-x,-y), 8 (+x,-y).
export const EX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
export const EY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
export const WQ = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
export const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
export const REFL = [0, 1, 4, 3, 2, 8, 7, 6, 5];   // the same direction with y turned round

export function feq(q, rho, ux, uy) {
  const eu = EX[q] * ux + EY[q] * uy;
  return WQ[q] * rho * (1 + 3 * eu + 4.5 * eu * eu - 1.5 * (ux * ux + uy * uy));
}

const W0 = 4 / 9, W1 = 1 / 9, W5 = 1 / 36;

// grid: { mask, NX, NY, dx }  (mask from shape2d.rasterize)
// opts: { u0, nu, cs, steps, avgFrom, xs (car x of each column, m), onProgress(fraction) }
// Returns the mean forces over steps avgFrom..steps (lattice units, per unit span):
//   fx  drag on every solid part, fyUp  vertical force on the upper surfaces only (+ = lift),
//   mUp moment of fyUp about the rear axle (x = 0), rho  mean free-stream density, ok  false if it blew up.
export function simulate(grid, opts) {
  const { mask, NX, NY } = grid;
  const { u0, nu, cs = 0.14, steps, avgFrom, xs, onProgress } = opts;
  const N = NX * NY;
  const tau0 = 3 * nu + 0.5;
  const C18 = 18 * Math.SQRT2 * cs * cs;
  let f = new Float64Array(9 * N), g = new Float64Array(9 * N);
  const ux = new Float64Array(N), uy = new Float64Array(N);
  const fin = new Float64Array(9), fl = new Float64Array(9);
  for (let q = 0; q < 9; q++) fin[q] = feq(q, 1, u0, 0);
  // cells away from the walls and the car take the quick path (no checks)
  const fast = new Uint8Array(N);
  for (let j = 1; j < NY - 1; j++) {
    for (let i = 1; i < NX - 1; i++) {
      const k = j * NX + i;
      let solid = false;
      for (let q = 0; q < 9; q++) if (mask[k + EX[q] + EY[q] * NX] !== 0) solid = true;
      fast[k] = solid ? 0 : 1;
    }
  }
  for (let k = 0; k < N; k++) {
    const solid = mask[k] !== 0;
    for (let q = 0; q < 9; q++) f[q * N + k] = solid ? WQ[q] : fin[q];
    ux[k] = solid ? 0 : u0;
  }
  const N2 = 2 * N, N3 = 3 * N, N4 = 4 * N, N5 = 5 * N, N6 = 6 * N, N7 = 7 * N, N8 = 8 * N;
  // free-stream density probe: column 4, from a quarter to three quarters of the height
  const pj0 = Math.floor(NY / 4), pj1 = Math.floor(NY * 3 / 4), pi = 4;
  let rhoRef = 1;
  let sFx = 0, sFy = 0, sM = 0, sRho = 0, nAvg = 0, ok = true;
  for (let t = 0; t < steps; t++) {
    const meas = t >= avgFrom;
    let Fx = 0, Fy = 0, M = 0, rp = 0;
    for (let j = 0; j < NY; j++) {
      const row = j * NX;
      for (let i = 0; i < NX; i++) {
        const k = row + i;
        if (mask[k] !== 0) continue;
        let f0, f1, f2, f3, f4, f5, f6, f7, f8;
        if (fast[k] === 1) {
          f0 = f[k]; f1 = f[N + k - 1]; f2 = f[N2 + k - NX]; f3 = f[N3 + k + 1]; f4 = f[N4 + k + NX];
          f5 = f[N5 + k - NX - 1]; f6 = f[N6 + k - NX + 1]; f7 = f[N7 + k + NX + 1]; f8 = f[N8 + k + NX - 1];
        } else {
          for (let q = 0; q < 9; q++) {
            const si = i - EX[q], sj = j - EY[q];
            let v;
            if (si < 0) v = fin[q];
            else if (si >= NX) { const kl = row + NX - 2; v = feq(q, 1, ux[kl], uy[kl]); }
            else if (sj < 0) v = f[OPP[q] * N + k] + 6 * WQ[q] * EX[q] * u0;
            else if (sj >= NY) v = f[REFL[q] * N + row + si];
            else {
              const sk = sj * NX + si;
              if (mask[sk] !== 0) {
                const o = OPP[q];
                v = f[o * N + k];
                if (meas) {   // link from this air cell into the solid along direction o
                  const c = 2 * (v - WQ[o] * rhoRef);
                  Fx += c * EX[o];
                  if (EY[o] < 0) { const fy = c * EY[o]; Fy += fy; M += fy * xs[i]; }
                }
              } else v = f[q * N + sk];
            }
            fl[q] = v;
          }
          f0 = fl[0]; f1 = fl[1]; f2 = fl[2]; f3 = fl[3]; f4 = fl[4]; f5 = fl[5]; f6 = fl[6]; f7 = fl[7]; f8 = fl[8];
        }
        let rho = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
        let mx = f1 - f3 + f5 - f6 - f7 + f8, my = f2 - f4 + f5 + f6 - f7 - f8;
        if (!(rho > 0.3 && rho < 3)) { ok = false; rho = 1; mx = 0; my = 0; }
        const vx = mx / rho, vy = my / rho;
        const u2 = 1.5 * (vx * vx + vy * vy);
        const r1 = W1 * rho, r5 = W5 * rho;
        const a = vx + vy, b = vy - vx;
        const e0 = W0 * rho * (1 - u2);
        const e1 = r1 * (1 + 3 * vx + 4.5 * vx * vx - u2), e3 = r1 * (1 - 3 * vx + 4.5 * vx * vx - u2);
        const e2 = r1 * (1 + 3 * vy + 4.5 * vy * vy - u2), e4 = r1 * (1 - 3 * vy + 4.5 * vy * vy - u2);
        const e5 = r5 * (1 + 3 * a + 4.5 * a * a - u2), e7 = r5 * (1 - 3 * a + 4.5 * a * a - u2);
        const e6 = r5 * (1 + 3 * b + 4.5 * b * b - u2), e8 = r5 * (1 - 3 * b + 4.5 * b * b - u2);
        const d0 = f0 - e0, d1 = f1 - e1, d2 = f2 - e2, d3 = f3 - e3, d4 = f4 - e4;
        const d5 = f5 - e5, d6 = f6 - e6, d7 = f7 - e7, d8 = f8 - e8;
        const pxx = d1 + d3 + d5 + d6 + d7 + d8, pyy = d2 + d4 + d5 + d6 + d7 + d8, pxy = d5 - d6 + d7 - d8;
        const Q = Math.sqrt(pxx * pxx + pyy * pyy + 2 * pxy * pxy);
        const om = 1 / (0.5 * (tau0 + Math.sqrt(tau0 * tau0 + C18 * Q / rho)));
        g[k] = f0 - om * d0; g[N + k] = f1 - om * d1; g[N2 + k] = f2 - om * d2; g[N3 + k] = f3 - om * d3;
        g[N4 + k] = f4 - om * d4; g[N5 + k] = f5 - om * d5; g[N6 + k] = f6 - om * d6; g[N7 + k] = f7 - om * d7;
        g[N8 + k] = f8 - om * d8;
        ux[k] = vx; uy[k] = vy;
        if (i === pi && j >= pj0 && j < pj1) rp += rho;
      }
    }
    const tmp = f; f = g; g = tmp;
    rhoRef = rp / (pj1 - pj0);
    if (meas) { sFx += Fx; sFy += Fy; sM += M; sRho += rhoRef; nAvg++; }
    if (onProgress && (t % 100 === 99)) onProgress((t + 1) / steps);
  }
  // the link sums are already the force on the car (+x = with the air = drag, +y = up = lift)
  return { fx: sFx / nAvg, fyUp: sFy / nAvg, mUp: sM / nAvg, rho: sRho / nAvg, ok };
}
