// SLIP STREAM - track layouts from straights and arcs, so every corner has an exact size. Plain JavaScript
// (no three.js), so the server can use the same layout to check laps. World X, Y in metres (X = three.js x,
// Y = -three.js z), heading 0 = +X, anticlockwise positive.
const D2R = Math.PI / 180;

// segments: ['S', length, name] or ['L' | 'R', radius, degrees, name]
export function walk(segs, step = 1) {
  let x = 0, y = 0, h = 0, s = 0;
  const pts = [[0, 0]], parts = [];
  for (const seg of segs) {
    const s0 = s;
    if (seg[0] === 'S') {
      const L = seg[1], n = Math.max(1, Math.round(L / step));
      for (let k = 1; k <= n; k++) pts.push([x + Math.cos(h) * L * k / n, y + Math.sin(h) * L * k / n]);
      x += Math.cos(h) * L; y += Math.sin(h) * L; s += L;
      parts.push({ kind: 'S', name: seg[2] || '', s0, s1: s, h0: h });
    } else {
      const dir = seg[0] === 'L' ? 1 : -1, R = seg[1], ang = seg[2] * D2R;
      const cx = x - Math.sin(h) * R * dir, cy = y + Math.cos(h) * R * dir;
      const f0 = Math.atan2(y - cy, x - cx), n = Math.max(2, Math.round(R * ang / step));
      for (let k = 1; k <= n; k++) {
        const f = f0 + dir * ang * k / n;
        pts.push([cx + R * Math.cos(f), cy + R * Math.sin(f)]);
      }
      const f = f0 + dir * ang;
      x = cx + R * Math.cos(f); y = cy + R * Math.sin(f); h += dir * ang; s += R * ang;
      parts.push({ kind: seg[0], name: seg[3] || '', R, deg: seg[2], s0, s1: s, cx, cy });
    }
  }
  return { pts, parts, end: [x, y], heading: h, length: s };
}

// A closed loop: segsFor(a, b) gives the segments with two free straights of length a and b (on different
// headings). Their lengths are solved so the loop ends where it started.
export function closeLoop(segsFor) {
  const e0 = walk(segsFor(0, 0), 50).end, ea = walk(segsFor(1, 0), 50).end, eb = walk(segsFor(0, 1), 50).end;
  const ax = ea[0] - e0[0], ay = ea[1] - e0[1], bx = eb[0] - e0[0], by = eb[1] - e0[1];
  const det = ax * by - ay * bx;
  const a = (-e0[0] * by + e0[1] * bx) / det, b = (-ax * e0[1] + ay * e0[0]) / det;
  const w = walk(segsFor(a, b));
  w.pts[w.pts.length - 1] = [0, 0];
  w.free = [a, b];
  return w;
}

// The closest two points of the loop that are not neighbours along it (m), for checking a layout does not run
// into itself. gap: how far along the loop two points must be apart to count.
export function closestApproach(pts, gap = 150, every = 4) {
  const P = pts.filter((_, i) => i % every === 0), n = P.length;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[n - 1];
  let best = { d: Infinity };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const along = Math.min(cum[j] - cum[i], L - (cum[j] - cum[i]));
    if (along < gap) continue;
    const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
    if (d < best.d) best = { d, si: cum[i], sj: cum[j] };
  }
  return best;
}
