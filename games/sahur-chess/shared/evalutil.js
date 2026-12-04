// Engine score helpers shared by the browser and the server.
// Scores are kept from WHITE's point of view: cp (centipawns) or mate (moves to mate, + = White mates).

// Win chance (0..100) for White from a centipawn score. Same curve Lichess publishes for its accuracy model.
export function winFromCp(cp) {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

// Win chance for White from a score object { cp, mate, terminal }.
// terminal: 'w' or 'b' = that side is checkmated, 'draw' = stalemate / dead position.
export function winWhite(s) {
  if (!s) return 50;
  if (s.terminal === 'w') return 0;
  if (s.terminal === 'b') return 100;
  if (s.terminal === 'draw') return 50;
  if (s.mate !== null && s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  return winFromCp(s.cp || 0);
}

export function winFor(s, color) {
  const w = winWhite(s);
  return color === 'w' ? w : 100 - w;
}

// Short text like "+1.3", "-0.4", "M3", "-M2", "1-0".
export function scoreText(s) {
  if (!s) return '0.0';
  if (s.terminal === 'w') return '0-1';
  if (s.terminal === 'b') return '1-0';
  if (s.terminal === 'draw') return '½-½';
  if (s.mate !== null && s.mate !== undefined) return (s.mate > 0 ? 'M' : '-M') + Math.abs(s.mate);
  const v = (s.cp || 0) / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}

// A single comparable number (White POV) for sorting / graphs; mates become large values.
export function scoreNumber(s) {
  if (!s) return 0;
  if (s.terminal === 'w') return -10000;
  if (s.terminal === 'b') return 10000;
  if (s.terminal === 'draw') return 0;
  if (s.mate !== null && s.mate !== undefined) return s.mate > 0 ? 10000 - s.mate * 10 : -10000 - s.mate * 10;
  return s.cp || 0;
}

export const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
