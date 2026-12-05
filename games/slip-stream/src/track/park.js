// SLIP STREAM - "Slip Stream Park", the parkland circuit (stage 5). About 3.4 km, anticlockwise.
// Plain JavaScript (no three.js), so the server can use the same layout, track limits and walls in stage 6.
//
// The lap: a long main straight past the pits and grandstands, a hard stop for Turn 1, the fast Esses, Turn 4 onto
// the back straight with a flat-out kink, a slow hairpin, Turn 8, the fast Long right, a slow chicane, Turn 12 and the
// Last corner back onto the main straight. Pits on the right of the main straight (entry after the Last corner,
// exit before Turn 1), main grandstands opposite.
import { closeLoop } from './layout.js';

export const PARK = {
  id: 'park', name: 'Slip Stream Park',
  halfWidth: 6,          // track width 12 m
  kerb: 1,               // kerb width (kerbs count as track)
  sfLine: 380,           // start / finish line, metres from the start of the main straight
  grid: 362,
  stands: [300, 470],    // main grandstands on the left of the main straight
  pit: {
    entry: 50, a: 170, b: 630, exit: 760,   // entry road starts, pit wall from a to b, exit road joins the track
    wall: 3,             // pit wall front face, metres right of the track edge
    lane0: 3.6, lane1: 18,                  // pit lane from the back of the pit wall to the garages
    garages: [300, 564], box: 556,          // garage row; your pit box
    limit: 80 / 3.6,     // pit lane speed limit (m/s)
  },
};

function segments(main, south) {
  return [
    ['S', main, 'Main straight'],
    ['L', 34, 90, 'Turn 1'],
    ['S', 120, ''],
    ['L', 170, 45, 'The Esses'], ['R', 170, 45, 'The Esses'],
    ['S', 90, ''],
    ['L', 55, 90, 'Turn 4'],
    ['S', 170, 'Back straight'],
    ['L', 900, 12, 'The Kink'], ['R', 900, 12, 'The Kink'],
    ['S', 120, 'Back straight'],
    ['L', 18, 180, 'Hairpin'],
    ['S', 80, ''],
    ['R', 42, 90, 'Turn 8'],
    ['S', 80, ''],
    ['R', 150, 90, 'Long right'],
    ['S', 120, ''],
    ['R', 24, 40, 'Chicane'], ['S', 18, 'Chicane'], ['L', 24, 40, 'Chicane'],
    ['S', 100, ''],
    ['L', 65, 90, 'Turn 12'],
    ['S', south, ''],
    ['L', 95, 90, 'Last corner'],
  ];
}

export function parkLayout() {
  const w = closeLoop(segments);
  const find = (name) => w.parts.filter(p => p.name === name);
  const t1 = find('Turn 1')[0], t4 = find('Turn 4')[0], hp = find('Hairpin')[0], lr = find('Long right')[0];
  const ch = find('Chicane');
  return {
    ...w, id: PARK.id, name: PARK.name, def: PARK,
    zones: { trap: [PARK.sfLine, t1.s0], hairpin: [hp.s0, hp.s1 + 10], sweeper: [lr.s0, lr.s1 + 10] },
    zoneNames: { trap: 'Top', hairpin: 'Hairpin', sweeper: 'Long right' },
    sectors: [PARK.sfLine, t4.s1 + 20, ch[0].s0 - 160],
  };
}

// Everything placed round the track, as plain data: kerbs, gravel, run-off, barriers, grandstands, boards, TV
// cameras, and per line sample the track limits and the walls. The 3D track (drive/circuit.js) draws exactly this,
// and the physics uses the same walls, so what you see is what you hit.
// Sides: left = true is the left of the direction of travel (the inside, on this anticlockwise track).
export function trackPlan(layout, line) {
  const D = layout.def, hw = D.halfWidth, L = line.length, P = D.pit;
  const plan = { kerbs: [], gravel: [], runoff: [], barriers: [], stands: [], brakeBoards: [], adBoards: [], tv: [] };
  // a range along the loop, split in two where it runs past the start of the main straight
  const range = (s0, s1, fn) => {
    if (s1 - s0 >= L) { fn(0, L); return; }
    let a = ((s0 % L) + L) % L, b = a + (s1 - s0);
    if (b <= L) fn(a, b); else { fn(a, L); fn(0, b - L); }
  };
  const corners = layout.parts.filter(p => p.kind !== 'S');
  const outside = [];   // [left, s0, s1, offset]: barriers pushed back on the outside of corners
  for (const c of corners) {
    if (c.R > 400) continue;                          // the kink: flat out, nothing needed
    const inLeft = c.kind === 'L', slow = c.R < 70, mid = (c.s0 + c.s1) / 2;
    const apex = c.R >= 140 ? [Math.max(c.s0, mid - 45), Math.min(c.s1, mid + 45)] : [c.s0 - 4, c.s1 + 4];
    range(apex[0], apex[1], (a, b) => plan.kerbs.push({ left: inLeft, s0: a, s1: b }));
    range(c.s0 - 14, c.s0 + 4, (a, b) => plan.kerbs.push({ left: !inLeft, s0: a, s1: b }));     // turn-in kerb
    range(c.s1 - 10, c.s1 + 16, (a, b) => plan.kerbs.push({ left: !inLeft, s0: a, s1: b }));    // exit kerb
    if (slow) {
      range(c.s0 - 10, c.s1 + 28, (a, b) => plan.gravel.push({ left: !inLeft, s0: a, s1: b, o0: hw + 1, o1: hw + 13 }));
      range(c.s0 + 2, c.s1 + 18, (a, b) => plan.barriers.push({ left: !inLeft, s0: a, s1: b, off: hw + 12.8, kind: 'tyre_wall' }));
      outside.push([!inLeft, c.s0 - 30, c.s1 + 50, hw + 14]);
    } else {
      range(c.s0 - 6, c.s1 + 30, (a, b) => plan.runoff.push({ left: !inLeft, s0: a, s1: b, o0: hw + 1, o1: hw + 5 }));
      outside.push([!inLeft, c.s0 - 30, c.s1 + 50, hw + 10]);
    }
  }

  // armco on both sides all round: further back on the outside of corners, none on the inside of tight corners
  // (it would fold over itself), the pit building on the right and the main grandstands on the left instead
  const inStands = (s) => s > D.stands[0] - 26 && s < D.stands[1] + 26;
  const inPits = (s) => s > P.entry - 30 && s < P.exit + 40;
  for (const left of [true, false]) {
    let runStart = null, runOff = null;
    const flush = (end) => { if (runStart !== null && end - runStart >= 4) plan.barriers.push({ left, s0: runStart, s1: end, off: runOff, kind: 'armco' }); runStart = null; };
    for (let s = 0; s < L; s += 4) {
      let off = hw + 8;
      const k = line.kappa[line.idx(s)];
      const inside = (left && k > 0) || (!left && k < 0);
      const radius = Math.abs(k) > 1e-4 ? 1 / Math.abs(k) : 1e9;
      for (const ob of outside) {
        const ds = ((s - ob[1]) % L + L) % L;
        if (ob[0] === left && ds <= ob[2] - ob[1]) off = Math.max(off, ob[3]);
      }
      let skip = inside && radius < off + 12;
      if (left && inStands(s)) skip = true;
      if (!left && inPits(s)) skip = true;
      if (skip) flush(s);
      else if (runStart === null) { runStart = s; runOff = off; }
      else if (Math.abs(off - runOff) > 0.5) { flush(s); runStart = s; runOff = off; }
    }
    flush(L);
  }
  // main grandstands: a concrete wall with a catch fence in front of them
  plan.barriers.push({ left: true, s0: D.stands[0] - 26, s1: D.stands[1] + 26, off: hw + 4, kind: 'concrete', fence: true });
  for (let s = D.stands[0]; s + 12 <= D.stands[1] + 1e-6; s += 12.5) plan.stands.push({ left: true, s, off: hw + 9 });
  // the pit building: the outer wall follows the entry road out to the garages and the exit road back in
  const pitOuter = [[P.entry - 30, hw + 8], [P.a - 10, hw + P.lane1 + 1], [P.b + 10, hw + P.lane1 + 1], [P.exit + 40, hw + 8]];
  plan.barriers.push({ left: false, s0: pitOuter[0][0], s1: pitOuter[3][0], knots: pitOuter, kind: 'concrete' });
  plan.pitWall = { s0: P.a, s1: P.b, off: hw + P.wall, depth: 0.6 };

  // other grandstands: round the outside of the hairpin, the chicane and the last corner
  const byName = (n) => corners.find(c => c.name === n);
  const hp = byName('Hairpin'), ch = byName('Chicane'), lc = byName('Last corner'), t1 = byName('Turn 1');
  const hpMid = (hp.s0 + hp.s1) / 2;
  for (let k = -1; k <= 2; k++) plan.stands.push({ left: false, s: hpMid - 8 + k * 9, off: hw + 18 });
  for (let k = 0; k < 4; k++) plan.stands.push({ left: true, s: ch.s0 - 30 + k * 12.5, off: hw + 18 });
  for (let k = 0; k < 3; k++) plan.stands.push({ left: false, s: (lc.s0 + lc.s1) / 2 - 20 + k * 14, off: hw + 16 });

  // brake boards on the outside before the big stops
  for (const [c, left] of [[t1, false], [hp, false], [ch, true]]) {
    for (const d of [300, 200, 100]) {
      if (!left && inPits(c.s0 - d)) continue;      // not on the pit exit road
      plan.brakeBoards.push({ left, s: c.s0 - d, n: d, off: hw + 2.5 });
    }
  }
  // advert boards in front of the armco along the straights, in groups of three
  let ad = 0;
  for (const p of layout.parts.filter(p => p.kind === 'S' && p.s1 - p.s0 > 140)) {
    for (let s = p.s0 + 60; s < p.s1 - 60; s += 230) {
      const left = (ad % 2) === 0;
      if ((left && inStands(s)) || (!left && inPits(s)) || (left && inStands(s + 20))) { ad++; continue; }
      for (let k = 0; k < 3; k++) plan.adBoards.push({ left, s: s + k * 6.2, off: hw + 7.4, n: (ad * 3 + k) % 6 });
      ad++;
    }
  }

  // TV cameras: on the outside of every corner, and along the long straights
  for (const c of corners) {
    if (c.R > 400) continue;
    const mid = (c.s0 + c.s1) / 2, left = c.kind !== 'L', off = (left ? 1 : -1) * (c.R < 70 ? hw + 22 : hw + 16);
    plan.tv.push({ s: c.s0 - 45, at: mid, off, h: c.R < 70 ? 8 : 6 });
  }
  for (const p of layout.parts.filter(p => p.kind === 'S' && p.s1 - p.s0 > 200)) {
    for (let s = p.s0 + 120; s < p.s1 - 80; s += 240) plan.tv.push({ s: s - 100, at: s, off: hw + 15, h: 5 });
  }
  plan.tv.forEach(t => { t.s = ((t.s % L) + L) % L; });
  plan.tv.sort((a, b) => a.s - b.s);

  // per line sample: track limits (the outer edge of the kerb where there is one, else the edge of the track)
  // and the walls (the face of the nearest barrier; Infinity = none)
  const n = line.n, ds = line.ds;
  plan.limL = new Float32Array(n).fill(hw); plan.limR = new Float32Array(n).fill(hw);
  plan.wallL = new Float32Array(n).fill(Infinity); plan.wallR = new Float32Array(n).fill(Infinity);
  for (const k of plan.kerbs) {
    const arr = k.left ? plan.limL : plan.limR;
    for (let i = Math.floor(k.s0 / ds); i <= Math.ceil(k.s1 / ds); i++) arr[(i + n) % n] = hw + D.kerb;
  }
  for (const b of plan.barriers) {
    const arr = b.left ? plan.wallL : plan.wallR;
    for (let i = Math.ceil(b.s0 / ds); i <= Math.floor(b.s1 / ds); i++) {
      const off = barrierOffset(b, i * ds);
      if (off < arr[i % n]) arr[i % n] = off;
    }
  }
  return plan;
}

// the offset of a barrier at a distance along the loop (fixed, or along its knots)
export function barrierOffset(b, s) {
  if (!b.knots) return b.off;
  const K = b.knots;
  if (s <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (s <= K[i][0]) { const t = (s - K[i - 1][0]) / (K[i][0] - K[i - 1][0]); return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * t; }
  }
  return K[K.length - 1][1];
}

// Is a point (distance s along the loop, offset off, + = left) in the pit lane? lane: behind the pit wall (the
// speed limit applies); area: anywhere from the entry road to the exit road (a lap that goes in here ends).
export function pitZone(def, s, off) {
  const P = def.pit, hw = def.halfWidth;
  return {
    lane: s > P.a - 4 && s < P.b + 4 && off < -(hw + P.wall + 0.3),
    area: s > P.entry && s < P.exit && off < -(hw + 1.5),
  };
}
