// A game: start position, moves, positions after every move, and how it ended.
// Used in the browser (bot, local, analysis, review) and on the server (online games).
import { Chess, DEFAULT_POSITION } from './chess.js';

export const START_FEN = DEFAULT_POSITION;

export class GameModel {
  constructor(startFen = START_FEN) {
    this.startFen = startFen;
    this.chess = new Chess(startFen);
    this.moves = []; // { san, lan, from, to, piece, color, captured, promotion, flags, fen, check }
    this.fens = [this.chess.fen()];
    this.result = null; // '1-0' | '0-1' | '1/2-1/2'
    this.reason = null; // 'checkmate', 'resign', 'timeout', 'stalemate', 'repetition', 'fifty', 'material', 'agreement', 'abandon', 'abort'
  }

  get ply() { return this.moves.length; }
  get fen() { return this.fens[this.fens.length - 1]; }
  turn() { return this.chess.turn(); }
  over() { return !!this.result; }

  legalDests() {
    const dests = new Map();
    if (this.result) return dests;
    for (const m of this.chess.moves({ verbose: true })) {
      if (!dests.has(m.from)) dests.set(m.from, []);
      const list = dests.get(m.from);
      if (!list.includes(m.to)) list.push(m.to);
    }
    return dests;
  }

  // move: "e2e4" / "e7e8q" / {from,to,promotion} / SAN. Returns the stored move or null if illegal.
  move(mv) {
    if (this.result) return null;
    let r;
    try {
      if (typeof mv === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(mv)) r = this.chess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] });
      else r = this.chess.move(mv);
    } catch { return null; }
    if (!r) return null;
    const m = {
      san: r.san, lan: r.lan, from: r.from, to: r.to, piece: r.piece, color: r.color,
      captured: r.captured || null, promotion: r.promotion || null, flags: r.flags,
      fen: r.after, check: this.chess.inCheck(),
    };
    this.moves.push(m);
    this.fens.push(r.after);
    return m;
  }

  undo() {
    if (!this.moves.length) return null;
    this.chess.undo();
    this.fens.pop();
    this.result = null;
    this.reason = null;
    return this.moves.pop();
  }

  // Ends by the rules of chess (not time / resign). Returns { result, reason } or null.
  ruleResult() {
    const c = this.chess;
    if (c.isCheckmate()) return { result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
    if (c.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
    if (c.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'material' };
    if (c.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
    if (c.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty' };
    return null;
  }

  finish(result, reason) { this.result = result; this.reason = reason; }

  // Does `color` have enough material to ever checkmate? (used when the other side runs out of time)
  canMate(color) {
    let minors = 0;
    for (const row of this.chess.board()) for (const p of row) {
      if (!p || p.color !== color) continue;
      if (p.type === 'p' || p.type === 'r' || p.type === 'q') return true;
      if (p.type === 'n' || p.type === 'b') minors++;
    }
    return minors >= 2;
  }

  uciList(upto = this.moves.length) { return this.moves.slice(0, upto).map((m) => m.lan); }

  // King square of the side to move if it is in check, at ply i.
  checkSquareAt(i) {
    const m = this.moves[i - 1];
    if (!m || !m.check) return null;
    return kingSquare(this.fens[i], this.fens[i].split(' ')[1]);
  }

  pgn(headers = {}) {
    const c = new Chess(this.startFen);
    const h = { Event: 'Sahur Chess game', Site: 'sahurhub.github.io', Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), ...headers };
    if (this.startFen !== START_FEN) { h.SetUp = '1'; h.FEN = this.startFen; }
    h.Result = this.result || '*';
    for (const [k, v] of Object.entries(h)) if (v !== undefined && v !== null) c.setHeader(k, String(v));
    for (const m of this.moves) c.move(m.lan.length === 5 ? { from: m.from, to: m.to, promotion: m.lan[4] } : { from: m.from, to: m.to });
    let text = c.pgn();
    if (!/ (1-0|0-1|1\/2-1\/2|\*)\s*$/.test(text)) text += ' ' + h.Result;
    return text;
  }

  static fromPgn(text) {
    const c = new Chess();
    c.loadPgn(text);
    const headers = c.getHeaders();
    const start = headers.FEN || START_FEN;
    const g = new GameModel(start);
    for (const m of c.history({ verbose: true })) g.move(m.lan);
    const res = headers.Result;
    if (res && res !== '*') g.finish(res, g.ruleResult() ? g.ruleResult().reason : 'other');
    return { game: g, headers };
  }
}

export function kingSquare(fen, color) {
  const rows = fen.split(' ')[0].split('/');
  const target = color === 'w' ? 'K' : 'k';
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') { f += +ch; continue; }
      if (ch === target) return 'abcdefgh'[f] + (8 - r);
      f++;
    }
  }
  return null;
}

// Material on the board for a FEN: counts per piece, captured lists and the point difference.
const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
function countPieces(fen) {
  const cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of fen.split(' ')[0]) {
    const l = ch.toLowerCase();
    if (!VAL[l]) continue;
    cnt[ch === l ? 'b' : 'w'][l]++;
  }
  return cnt;
}

// Captured pieces and material difference. startFen: games from a set-up position count only what went
// missing since that position (otherwise every piece absent from a full set would show as captured).
export function materialInfo(fen, startFen = null) {
  const cnt = countPieces(fen);
  const base = startFen && startFen !== START_FEN ? countPieces(startFen) : { w: START_COUNT, b: START_COUNT };
  const points = (c) => Object.entries(cnt[c]).reduce((s, [p, n]) => s + VAL[p] * n, 0);
  // pieces each side has captured (= missing from the other side), ignoring promotions
  const captured = { w: [], b: [] };
  for (const p of ['q', 'r', 'b', 'n', 'p']) {
    for (let i = 0; i < Math.max(0, base.b[p] - cnt.b[p]); i++) captured.w.push('b' + p.toUpperCase());
    for (let i = 0; i < Math.max(0, base.w[p] - cnt.w[p]); i++) captured.b.push('w' + p.toUpperCase());
  }
  return { captured, diff: points('w') - points('b') };
}

export const REASON_TEXT = {
  checkmate: 'by checkmate',
  resign: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  repetition: 'by repetition',
  fifty: 'by the 50-move rule',
  material: 'by insufficient material',
  timeoutvsmaterial: 'timeout vs insufficient material',
  agreement: 'by agreement',
  abandon: 'by abandonment',
  abort: 'game aborted',
  other: '',
};
