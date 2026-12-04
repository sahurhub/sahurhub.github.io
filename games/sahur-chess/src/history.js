// Finished games saved in this browser (bot, pass-and-play and imported games).
// Signed-in online games are also saved on the server.
const KEY = 'sahurchess.games';
const MAX = 150;
const KEEP_EVALS = 40; // saved engine results (so a review opens instantly and the same every time) for the newest games only

export function listGames() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function getGame(id) { return listGames().find((g) => g.id === id) || null; }

function write(list) {
  list.forEach((g, i) => { if (i >= KEEP_EVALS && g.review && g.review.evals) delete g.review.evals; });
  for (let tries = 0; tries < 4; tries++) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { /* storage full: drop the oldest saved engine results and retry */ }
    const withEvals = list.filter((g) => g.review && g.review.evals);
    if (!withEvals.length) break;
    withEvals.slice(-Math.ceil(withEvals.length / 2)).forEach((g) => delete g.review.evals);
  }
  return false;
}

export function saveGame(rec) {
  const list = listGames().filter((g) => g.id !== rec.id);
  list.unshift(rec);
  while (list.length > MAX) list.pop();
  write(list);
  return rec;
}
export function updateGame(id, patch) {
  const list = listGames();
  const g = list.find((x) => x.id === id);
  if (!g) return null;
  Object.assign(g, patch);
  write(list);
  return g;
}
export function deleteGame(id) {
  write(listGames().filter((g) => g.id !== id));
}
export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Engine results in a compact form for storage: per position the top two lines (move, cp, mate, first moves of the line).
export function packEvals(evals) {
  return evals.map((e) => (e.terminal
    ? { t: e.lines[0].terminal }
    : { d: e.depth, l: e.lines.slice(0, 2).map((l) => [l.move, l.cp, l.mate, (l.pv || []).slice(0, 8).join(' ')]) }));
}
export function unpackEvals(packed) {
  return packed.map((p) => (p.t
    ? { depth: 99, terminal: true, lines: [{ terminal: p.t, cp: null, mate: null, pv: [], move: null, depth: 99 }] }
    : { depth: p.d, lines: p.l.map(([move, cp, mate, pv]) => ({ move, cp, mate, pv: pv ? pv.split(' ') : [], depth: p.d })) }));
}
