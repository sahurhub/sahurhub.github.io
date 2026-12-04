// Time controls, shared by the browser and the server.
// base in seconds, inc = seconds added after each move.
export const TCS = [
  { id: '1+0', base: 60, inc: 0, kind: 'Bullet' }, { id: '2+1', base: 120, inc: 1, kind: 'Bullet' },
  { id: '3+0', base: 180, inc: 0, kind: 'Blitz' }, { id: '3+2', base: 180, inc: 2, kind: 'Blitz' },
  { id: '5+0', base: 300, inc: 0, kind: 'Blitz' }, { id: '5+3', base: 300, inc: 3, kind: 'Blitz' },
  { id: '10+0', base: 600, inc: 0, kind: 'Rapid' }, { id: '15+10', base: 900, inc: 10, kind: 'Rapid' },
  { id: '30+0', base: 1800, inc: 0, kind: 'Rapid' },
];

export const TC_BY_ID = Object.fromEntries(TCS.map((t) => [t.id, t]));

// Rating pool from the expected game length (base + 40 moves of increment), same split as the list above.
export function poolFor(tc) {
  const est = tc.base + 40 * tc.inc;
  if (est < 180) return 'bullet';
  if (est < 480) return 'blitz';
  return 'rapid';
}

export const POOL_NAMES = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', bot: 'Bots' };
