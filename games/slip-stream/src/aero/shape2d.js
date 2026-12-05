// SLIP STREAM - the car's side outline for the wind tunnel, and turning it into a grid of solid cells.
// Plain JavaScript (no three.js): the reference run (worker, and the server later) uses it too, so only + - * / and
// sqrt-style maths in a fixed order: the same design always gives the same grid.
//
// Tunnel frame: the car frame (x forward, y up, ground at y = 0, rear axle at x = 0). The air flows from the nose to
// the tail. Grid column 0 is at the inlet (in front of the nose), row 0 sits on the rolling road.
import { bodyCurves, frame, wingGeo, floorCurves } from '../car/spec.js';
import { DRIVER, REAR_STRUCTURE } from '../car/regs.js';

export const TUNNEL = { xUp: 7.0, len: 12.8, height: 3.2 };   // car x at the inlet, length and height of the air (m)
export const PART = { BODY: 1, FW: 2, RW: 3, FLOOR: 4 };

// The side outline in the ground frame: a list of { part, poly: [[x, y], ...] } (filled) or
// { part, seg: [[x, y], [x, y]], r } (a thick line, for thin parts like wing elements).
// standard: put the car at a fixed 40 mm ride height (the reference run measures the body shape only;
// ride height, wings, floor and diffuser are worked out by the aero model).
export function sideShapes(spec, { wings = true, diffuser = true, standard = false } = {}) {
  const s = standard ? { ...spec, rideF: 0.04, rideR: 0.04 } : spec;
  const F = frame(s), C = bodyCurves(s);
  const Wd = (x, y) => F.toWorld(x, y);
  const shapes = [];
  const { BODY, FW, RW, FLOOR: FL } = PART;

  // body: the top line from tail to nose, then the underside back to the tail
  const n = 160, top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const x = C.x0 + (C.x1 - C.x0) * i / n;
    const t = C.top(x);
    top.push(Wd(x, t));
    bot.push(Wd(x, Math.min(C.bot(x), t - 0.005)));
  }
  bot.reverse();
  shapes.push({ part: BODY, poly: top.concat(bot) });

  // fixed parts on the centre line: gearbox and rear crash structure, the driver's helmet
  const rs = REAR_STRUCTURE;
  shapes.push({ part: BODY, poly: rs.map(r => Wd(r[0], r[2])).concat(rs.slice().reverse().map(r => Wd(r[0], r[1]))) });
  const [hx, hy] = DRIVER.helmet, hr = DRIVER.helmetR[0], helmet = [];
  for (let k = 0; k < 20; k++) {
    const a = 2 * Math.PI * k / 20;
    helmet.push(Wd(hx + hr * Math.cos(a), hy + hr * Math.sin(a)));
  }
  shapes.push({ part: BODY, poly: helmet });

  // the floor: the plank from the diffuser's start to the front, the diffuser roof rising behind it
  const L = floorCurves(s);
  const T = 0.02;
  if (diffuser) {
    shapes.push({ part: FL, poly: [Wd(L.diff.kick, 0), Wd(L.x1, 0), Wd(L.x1, T), Wd(L.diff.kick, T)] });
    const m = 12;
    let prev = null;
    for (let i = 0; i <= m; i++) {
      const x = L.x0 + (L.diff.kick - L.x0) * i / m, p = Wd(x, L.under(x) - L.throat.h);
      if (prev) shapes.push({ part: FL, seg: [prev, p], r: 0.012 });
      prev = p;
    }
    // fill between the diffuser roof and the body above it
    const a = Math.max(L.x0, C.x0), b = Math.min(L.diff.kick, C.x1);
    if (b > a) {
      const up = [], dn = [];
      for (let i = 0; i <= 24; i++) {
        const x = a + (b - a) * i / 24, roof = L.under(x) - L.throat.h, by = C.bot(x);
        dn.push(Wd(x, Math.min(roof, by)));
        up.push(Wd(x, by));
      }
      shapes.push({ part: FL, poly: dn.concat(up.reverse()) });
    }
  } else {
    shapes.push({ part: FL, poly: [Wd(L.x0, 0), Wd(L.x1, 0), Wd(L.x1, T), Wd(L.x0, T)] });
  }

  // wings: each element of the middle section as two thick lines (leading edge - middle - trailing edge)
  if (wings) {
    for (const [key, part] of [['fw', FW], ['rw', RW]]) {
      if (!s[key].on) continue;
      const W = wingGeo(s, key);
      const list = W.beam ? [...W.els, W.beam] : W.els;
      for (const e of list) {
        const r = 0.055 * e.chord;
        shapes.push({ part, seg: [Wd(e.le[0], e.le[1]), Wd(e.mid[0], e.mid[1])], r });
        shapes.push({ part, seg: [Wd(e.mid[0], e.mid[1]), Wd(e.te[0], e.te[1])], r });
      }
    }
  }
  return shapes;
}

// Grid of NX x NY cells over the tunnel (cell size TUNNEL.len / NX, NY = TUNNEL.height / that).
// mask[j * NX + i] = 0 for air, else the PART number. Row 0 (on the road) is always air, so some air always passes
// under the car. Thin parts are always at least one cell thick.
export function rasterize(shapes, NX, NY) {
  const dx = TUNNEL.len / NX;
  const mask = new Uint8Array(NX * NY);
  const gx = (x) => (TUNNEL.xUp - x) / dx - 0.5;   // car x -> column (cell centres at whole numbers)
  const gy = (y) => y / dx - 0.5;
  for (const s of shapes) {
    if (s.poly) fillPoly(mask, NX, NY, s.poly.map(([x, y]) => [gx(x), gy(y)]), s.part);
    else thickSeg(mask, NX, NY, [gx(s.seg[0][0]), gy(s.seg[0][1])], [gx(s.seg[1][0]), gy(s.seg[1][1])],
      Math.max(s.r / dx, 0.55), s.part);
  }
  mask.fill(0, 0, NX);
  return { mask, NX, NY, dx };
}

function fillPoly(mask, NX, NY, P, part) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of P) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  const ja = Math.max(0, Math.ceil(y0)), jb = Math.min(NY - 1, Math.floor(y1));
  const xs = [];
  for (let j = ja; j <= jb; j++) {
    xs.length = 0;
    for (let k = 0, m = P.length - 1; k < P.length; m = k++) {
      const a = P[m], b = P[k];
      if ((a[1] <= j && b[1] > j) || (b[1] <= j && a[1] > j)) xs.push(a[0] + (j - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const ia = Math.max(0, Math.ceil(xs[k])), ib = Math.min(NX - 1, Math.floor(xs[k + 1]));
      for (let i = ia; i <= ib; i++) if (!mask[j * NX + i]) mask[j * NX + i] = part;
    }
  }
}

function thickSeg(mask, NX, NY, a, b, r, part) {
  const ia = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)), ib = Math.min(NX - 1, Math.ceil(Math.max(a[0], b[0]) + r));
  const ja = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)), jb = Math.min(NY - 1, Math.ceil(Math.max(a[1], b[1]) + r));
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, r2 = r * r;
  for (let j = ja; j <= jb; j++) {
    for (let i = ia; i <= ib; i++) {
      let t = L > 0 ? ((i - a[0]) * dx + (j - a[1]) * dy) / L : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = a[0] + t * dx - i, ey = a[1] + t * dy - j;
      if (ex * ex + ey * ey <= r2 && !mask[j * NX + i]) mask[j * NX + i] = part;
    }
  }
}
