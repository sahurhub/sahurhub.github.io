// Short plain-English explanations for reviewed moves, built from the engine lines.
import { Chess } from '../shared/chess.js';
import { LABELS } from './labels.js';

const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function uciToSan(fen, uci) {
  if (!uci) return null;
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m ? m.san : null;
  } catch { return null; }
}

// SAN list for a PV (stops at the first illegal move).
export function pvToSan(fen, pv, max = 8) {
  const out = [];
  try {
    const c = new Chess(fen);
    for (const u of pv.slice(0, max)) {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (!m) break;
      out.push(m.san);
    }
  } catch { /* stop */ }
  return out;
}

function material(fen) {
  const s = { w: 0, b: 0 };
  for (const ch of fen.split(' ')[0]) {
    const l = ch.toLowerCase();
    if (VAL[l] === undefined) continue;
    s[ch === l ? 'b' : 'w'] += VAL[l];
  }
  return s;
}

// Follow a line and report the material swing for `color` (positive = color wins material),
// and which pieces were lost/won along the way.
function followLine(fen, pv, color, plies = 6) {
  const start = material(fen);
  const c = new Chess(fen);
  const lost = []; const won = [];
  let i = 0;
  for (const u of pv.slice(0, plies + 2)) {
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    if (!m) break;
    if (m.captured) (m.color === color ? won : lost).push(m.captured);
    i++;
    // stop once the line is quiet after enough moves
    if (i >= plies && !m.captured && !m.san.includes('+')) break;
  }
  const end = material(c.fen());
  const other = color === 'w' ? 'b' : 'w';
  const swing = (end[color] - end[other]) - (start[color] - start[other]);
  return { swing, lost, won };
}

function whatAmount(swing, pieces) {
  const v = Math.abs(swing);
  const biggest = pieces.slice().sort((a, b) => VAL[b] - VAL[a])[0];
  if (v >= 8 && biggest === 'q') return 'the queen';
  if (v >= 4 && biggest === 'r') return 'a rook';
  if (v >= 2 && v < 3) return 'the exchange';
  if (v >= 3 && (biggest === 'n' || biggest === 'b')) return 'a ' + NAME[biggest];
  if (v >= 3) return v + ' points of material';
  if (v >= 1) return v === 1 ? 'a pawn' : v + ' pawns';
  return null;
}

function evalWords(win) {
  if (win >= 90) return 'winning';
  if (win >= 70) return 'clearly better';
  if (win >= 58) return 'a bit better';
  if (win > 42) return 'about equal';
  if (win > 30) return 'a bit worse';
  if (win > 10) return 'clearly worse';
  return 'losing';
}

function mateIn(line, color) {
  if (!line || line.mate === null || line.mate === undefined) return null;
  const m = color === 'w' ? line.mate : -line.mate;
  return m;
}

// r: classification result; m: the move; fenBefore/fenAfter; evBefore/evAfter: engine entries; opening: name.
export function explain({ r, m, fenBefore, fenAfter, evBefore, evAfter, opening }) {
  const san = m.san;
  const color = m.color;
  const best = evBefore.lines[0];
  const bestSan = uciToSan(fenBefore, r.bestMove);
  const reply = evAfter.lines[0];
  const replySan = reply && reply.pv && reply.pv[0] ? uciToSan(fenAfter, reply.pv[0]) : null;
  const L = LABELS[r.label] ? LABELS[r.label].name : '';
  const parts = [];

  if (san.includes('#')) return `${san} is checkmate!`;

  switch (r.label) {
    case 'book':
      return opening ? `${san} is a book move. This is the ${opening}.` : `${san} is a well-known opening move.`;
    case 'forced':
      return `${san} was the only legal move.`;
    case 'brilliant': {
      const p = new Chess(fenAfter).get(r.sacrifice);
      return `${san} is brilliant! It offers your ${p ? NAME[p.type] : 'piece'} on ${r.sacrifice}, and the engine says the sacrifice works.`;
    }
    case 'great':
      return r.onlyMove ? `${san} is a great find: it's the only move that keeps your position together.` : `${san} is great: it punishes your opponent's mistake.`;
    default:
  }

  const good = ['best', 'excellent', 'good'].includes(r.label);
  if (good) {
    const gain = best && best.pv ? followLine(fenBefore, best.pv, color) : null;
    const mate = mateIn(best, color);
    if (r.label === 'best') parts.push(`${san} is the best move.`);
    else if (r.label === 'excellent') parts.push(`${san} is an excellent move.`);
    else parts.push(`${san} is good, but ${bestSan || 'another move'} was a little stronger.`);
    if (mate && mate > 0 && r.label === 'best') parts.push(`It leads to checkmate in ${mate}.`);
    else if (gain && gain.swing >= 1 && m.captured) parts.push(`It wins ${whatAmount(gain.swing, gain.won)}.`);
    return parts.join(' ');
  }

  // inaccuracy / mistake / blunder / miss
  const mateAgainst = mateIn(reply, color);
  if (r.label === 'miss') {
    const g = best && best.pv ? followLine(fenBefore, best.pv, color) : null;
    const mate = mateIn(best, color);
    if (mate && mate > 0) parts.push(`You missed checkmate in ${mate}, starting with ${bestSan}.`);
    else if (g && g.swing >= 1) parts.push(`Your opponent's last move was a mistake. ${bestSan} would have punished it, winning ${whatAmount(g.swing, g.won)}.`);
    else parts.push(`Your opponent's last move was a mistake, and ${bestSan} would have taken advantage of it.`);
    return parts.join(' ');
  }

  parts.push(`${san} is ${r.label === 'inaccuracy' ? 'an inaccuracy' : 'a ' + L.toLowerCase()}.`);
  if (mateAgainst !== null && mateAgainst < 0) {
    parts.push(`It allows checkmate in ${-mateAgainst}${replySan ? `, starting with ${replySan}` : ''}.`);
  } else {
    const after = reply && reply.pv ? followLine(fenAfter, reply.pv, color) : null;
    const before = best && best.pv ? followLine(fenBefore, best.pv, color) : null;
    if (after && after.swing <= -1) {
      const replyMove = reply.pv[0];
      const hungMoved = replyMove && replyMove.slice(2, 4) === m.to;
      const what = whatAmount(after.swing, after.lost);
      if (hungMoved && what) parts.push(`It leaves your ${NAME[m.promotion || m.piece]} on ${m.to} to be taken${replySan ? ` (${replySan})` : ''}, losing ${what}.`);
      else if (what) parts.push(`After ${replySan || 'the best reply'} you lose ${what}.`);
    } else if (before && before.swing >= 1) {
      const what = whatAmount(before.swing, before.won);
      if (what && bestSan) parts.push(`${bestSan} would have won ${what}.`);
    } else {
      parts.push(`Your position goes from ${evalWords(r.winBefore)} to ${evalWords(r.winAfter)}.`);
    }
  }
  const mateBest = mateIn(best, color);
  if (bestSan && mateBest && mateBest > 0) parts.push(`You had checkmate in ${mateBest} with ${bestSan}.`);
  else if (bestSan && !parts.some((p) => p.includes(bestSan))) parts.push(`Best was ${bestSan}.`);
  return parts.join(' ');
}
