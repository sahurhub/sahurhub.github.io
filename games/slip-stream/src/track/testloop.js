// SLIP STREAM - the stage 4 test track ("Test loop"), about 2.4 km, laid out from straights and arcs so the corner
// sizes are exact. Plain JavaScript: world X, Y (X = three.js x, Y = -three.js z), metres, anticlockwise.
// One long straight (top speed, slipstream), a slow hairpin at its end (braking), a medium right-hander, a fast
// sweeper (downforce), a medium left, a chicane and a medium corner back onto the straight.
const D2R = Math.PI / 180;

export const LOOP = { halfWidth: 6, kerb: 1, sfLine: 150, grid: 132 };

// segments: ['S', length, name] or ['L' | 'R', radius, degrees, name]. Main straight and south straight lengths are
// worked out so the loop closes.
function segments(main, south) {
  return [
    ['S', main, 'Main straight'],
    ['L', 18, 180, 'Hairpin'],
    ['S', 450, 'Back straight'],
    ['R', 60, 90, 'Turn 2'],
    ['S', 230, ''],
    ['L', 100, 90, 'Fast sweeper'],
    ['S', 150, ''],
    ['L', 45, 90, 'Turn 4'],
    ['S', south, ''],
    ['R', 25, 35, 'Chicane'],
    ['S', 20, 'Chicane'],
    ['L', 25, 35, 'Chicane'],
    ['S', 60, ''],
    ['L', 90, 90, 'Last corner'],
  ];
}

function walk(segs, step = 1) {
  let x = 0, y = 0, h = 0, s = 0;
  const pts = [[0, 0]], parts = [];
  for (const seg of segs) {
    const s0 = s;
    if (seg[0] === 'S') {
      const L = seg[1], n = Math.max(1, Math.round(L / step));
      for (let k = 1; k <= n; k++) pts.push([x + Math.cos(h) * L * k / n, y + Math.sin(h) * L * k / n]);
      x += Math.cos(h) * L; y += Math.sin(h) * L; s += L;
      parts.push({ kind: 'S', name: seg[2], s0, s1: s });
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
      parts.push({ kind: seg[0], name: seg[3], R, s0, s1: s, cx, cy });
    }
  }
  return { pts, parts, end: [x, y], length: s };
}

export function testLoopLayout() {
  const first = walk(segments(0, 0));
  const main = -first.end[0], south = first.end[1];
  const w = walk(segments(main, south));
  w.pts[w.pts.length - 1] = [0, 0];
  const find = (name) => w.parts.filter(p => p.name === name);
  const hp = find('Hairpin')[0], sw = find('Fast sweeper')[0], t4 = find('Turn 4')[0];
  return {
    ...w, main,
    // where the timing screen measures things (distance along the loop)
    zones: {
      trap: [0, main],                         // top speed on the main straight
      hairpin: [hp.s0, hp.s1 + 10],            // slowest point of the hairpin
      sweeper: [sw.s0, sw.s1],                 // slowest point of the fast sweeper
    },
    sectors: [LOOP.sfLine, find('Back straight')[0].s1, t4.s1],   // sector starts
  };
}
