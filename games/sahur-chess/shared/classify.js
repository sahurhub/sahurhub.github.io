// Move ratings ("labels"), accuracy and estimated performance, from engine evaluations.
// Pure functions, shared by the browser and the server, covered by tests/classify.test.js.
//
// Based on the change in WIN CHANCE (not raw centipawns), from the mover's point of view:
//   loss = win chance with the best move - win chance after the move played
//   Best 0 | Excellent <= 2 | Good <= 5 | Inaccuracy <= 10 | Mistake <= 20 | Blunder > 20 (percentage points)
// Special labels: Book, Forced, Miss, Great, Brilliant (see classifyMove).
import { Chess } from './chess.js';
import { winFor } from './evalutil.js';

export const T = {
  best: 0.25,        // "loss" this small still counts as Best (engine noise between depths)
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
  missGift: 10,      // the opponent's previous move must have lost at least this much
  onlyMoveGap: 15,   // Great: the second-best move loses at least this much
  punishGap: 8,      // Great: after an opponent mistake, the next-best move is this much worse
  brilliantMaxLoss: 1.5,
  brilliantMinAfter: 50,  // sound: still at least equal after the sacrifice
  brilliantMaxBefore: 92, // not when already completely winning
};

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export function lossLabel(loss) {
  if (loss <= T.best) return 'best';
  if (loss <= T.excellent) return 'excellent';
  if (loss <= T.good) return 'good';
  if (loss <= T.inaccuracy) return 'inaccuracy';
  if (loss <= T.mistake) return 'mistake';
  return 'blunder';
}

// Lichess-style accuracy for one move from the win-chance drop (0..100).
export function moveAccuracy(loss) {
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * Math.max(0, loss)) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

// Static exchange: best material the side to move wins by capturing on `square` (0 if nothing).
export function see(chess, square, depth = 0) {
  const target = chess.get(square);
  if (!target || depth > 12) return 0;
  const attackers = chess.attackers(square, chess.turn())
    .map((sq) => ({ sq, p: chess.get(sq) }))
    .sort((a, b) => VAL[a.p.type] - VAL[b.p.type]);
  for (const a of attackers) {
    let mv = null;
    try { mv = chess.move({ from: a.sq, to: square, promotion: 'q' }); } catch { mv = null; }
    if (!mv) continue;
    const gain = VAL[target.type] - see(chess, square, depth + 1);
    chess.undo();
    return Math.max(0, gain);
  }
  return 0;
}

// After `move`, is one of the mover's pieces (knight or better) left to be won? Returns the square or null.
export function findSacrifice(fenAfter, move) {
  const chess = new Chess(fenAfter);
  const mover = move.color;
  const gotBack = move.captured ? VAL[move.captured] : 0;
  let best = null; let bestNet = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== mover || p.type === 'p' || p.type === 'k') continue;
      const gain = see(chess, p.square);
      const net = gain - gotBack;
      if (gain >= 2 && net >= 2 && net > bestNet) { bestNet = net; best = p.square; }
    }
  }
  return best;
}

// One move. ctx: { fenBefore, fenAfter, move, evBefore, evAfter, prev, isBook, ply }
export function classifyMove(ctx) {
  const { fenBefore, fenAfter, move, evBefore, evAfter, prev, isBook, ply } = ctx;
  const color = move.color;
  const bestLine = evBefore.lines[0];
  const secondLine = evBefore.lines[1] || null;
  const bestMove = bestLine ? bestLine.move : null;
  const isBest = !!bestMove && bestMove === move.lan;
  const winAfter = winFor(evAfter.lines[0], color);
  // The engine's own top move never "loses" anything: scores from two separate searches can disagree
  // (different depth), so for the best move we trust the position after it.
  const winBefore = isBest ? winAfter : Math.max(winFor(bestLine, color), winAfter);
  const loss = Math.max(0, winBefore - winAfter);
  const winSecond = secondLine ? winFor(secondLine, color) : null;
  const gap = winSecond === null ? null : winBefore - winSecond;
  const legal = new Chess(fenBefore).moves().length;
  const out = { label: null, loss, accuracy: moveAccuracy(loss), winBefore, winAfter, bestMove, isBest, gap, color };

  if (legal === 1) { out.label = 'forced'; return out; }
  if (isBook && ply <= 40 && isBook(fenAfter) && loss < T.good) { out.label = 'book'; return out; }

  let label = isBest ? 'best' : lossLabel(loss);

  // Miss: the opponent just made a real mistake and this move gives most of that gift back.
  if (prev && prev.loss >= T.missGift && loss >= T.good) {
    const myWinBeforeGift = 100 - prev.winBefore;
    const keptHalf = winAfter >= myWinBeforeGift + prev.loss * 0.5;
    const muchWorse = winAfter < myWinBeforeGift - 10;
    if (!keptHalf && !muchWorse) { out.label = 'miss'; out.missed = true; return out; }
  }

  if (label === 'best' || (loss <= 1 && label === 'excellent')) {
    // Brilliant: a sound sacrifice of at least a minor piece, best or near best, not already winning.
    // Exception: a sacrifice that is the only way to force mate (the next-best move doesn't mate).
    const mates = (l) => !!l && l.mate !== null && l.mate !== undefined && (color === 'w' ? l.mate > 0 : l.mate < 0);
    const onlyMate = isBest && mates(bestLine) && !mates(secondLine);
    if (loss <= T.brilliantMaxLoss && (winBefore <= T.brilliantMaxBefore || onlyMate) && winAfter >= T.brilliantMinAfter && !move.promotion) {
      const sq = findSacrifice(fenAfter, move);
      if (sq) { out.label = 'brilliant'; out.sacrifice = sq; return out; }
    }
    // Great: the only good move, or the move that punishes the opponent's mistake.
    const obviousRecapture = !!(move.captured && prev && prev.captureSquare === move.to);
    if (gap !== null && !obviousRecapture) {
      const onlyMove = gap >= T.onlyMoveGap && winBefore >= 15 && winBefore <= 95;
      const punish = prev && prev.loss >= T.missGift && gap >= T.punishGap && winBefore <= 97;
      if (onlyMove || punish) { out.label = 'great'; out.onlyMove = onlyMove; return out; }
    }
  }
  out.label = label;
  return out;
}

// Whole game (or the first `upto` moves). evals[i] = analysis of model.fens[i] ({ lines: [...] }).
export function classifyGame(model, evals, { upto = model.moves.length, isBook = null } = {}) {
  const moves = [];
  for (let i = 0; i < upto; i++) {
    const m = model.moves[i];
    const evBefore = evals[i]; const evAfter = evals[i + 1];
    if (!evBefore || !evAfter || !evBefore.lines.length || !evAfter.lines.length) { moves.push(null); continue; }
    const prev = moves[i - 1] || null;
    const r = classifyMove({
      fenBefore: model.fens[i], fenAfter: model.fens[i + 1], move: m, evBefore, evAfter, prev, isBook, ply: i + 1,
    });
    r.captureSquare = m.captured ? m.to : null;
    moves.push(r);
  }
  return { moves, ...summarise(moves, evals, upto) };
}

function stdDev(xs) {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / xs.length);
}

// Accuracy per player (Lichess method: volatility-weighted mean + harmonic mean), label counts, performance.
export function summarise(moves, evals, upto) {
  const wins = [];
  for (let i = 0; i <= upto; i++) wins.push(evals[i] && evals[i].lines.length ? winFor(evals[i].lines[0], 'w') : 50);
  const n = upto;
  const windowSize = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const windows = [];
  const first = wins.slice(0, windowSize);
  for (let i = 0; i < Math.min(windowSize, wins.length) - 2; i++) windows.push(first);
  for (let i = 0; i + windowSize <= wins.length; i++) windows.push(wins.slice(i, i + windowSize));
  const weights = windows.map((w) => Math.max(0.5, Math.min(12, stdDev(w))));
  const acc = {}; const counts = {}; const perf = {};
  for (const c of ['w', 'b']) {
    let ws = 0; let wsum = 0; let hs = 0; let cnt = 0;
    counts[c] = {};
    moves.forEach((r, i) => {
      if (!r || r.color !== c) return;
      counts[c][r.label] = (counts[c][r.label] || 0) + 1;
      const w = weights[i] !== undefined ? weights[i] : 1;
      ws += r.accuracy * w; wsum += w;
      hs += 1 / Math.max(r.accuracy, 0.5); cnt++;
    });
    if (!cnt) { acc[c] = null; perf[c] = null; continue; }
    const weighted = ws / wsum;
    const harmonic = cnt / hs;
    acc[c] = Math.round(((weighted + harmonic) / 2) * 10) / 10;
    perf[c] = estimatePerformance(acc[c], cnt);
  }
  return { accuracy: acc, counts, performance: perf };
}

// Rough "this game was played like a ___-rated player" from accuracy. Short games are pulled to the middle.
const PERF_TABLE = [[0, 100], [40, 250], [50, 450], [60, 700], [70, 1000], [75, 1200], [80, 1450], [85, 1750], [90, 2100], [94, 2450], [97, 2800], [100, 3150]];
export function estimatePerformance(accuracy, moveCount = 40) {
  let r = PERF_TABLE[PERF_TABLE.length - 1][1];
  for (let i = 1; i < PERF_TABLE.length; i++) {
    const [a1, r1] = PERF_TABLE[i];
    if (accuracy <= a1) {
      const [a0, r0] = PERF_TABLE[i - 1];
      r = r0 + ((accuracy - a0) / (a1 - a0)) * (r1 - r0);
      break;
    }
  }
  const trust = Math.min(1, moveCount / 20);
  r = 1200 + (r - 1200) * trust;
  return Math.round(r / 25) * 25;
}
