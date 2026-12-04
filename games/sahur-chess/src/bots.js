// The bots: who they are, and how they choose moves.
//
// Bots under ~1350 use a "human mistake" model: Stockfish scores every legal move with a short search,
// then the bot judges each move the way a weak player would - it often misses threats from far away
// and quiet tactics, grabs material without checking, and has a personal style. The chance of seeing a
// threat (vision), random lapses and noise are set per bot, so mistakes are believable, not random.
// Bots from 1400 up use Stockfish's own Elo limit (it can't go below ~1320), plus an opening repertoire.
import { Chess } from '../shared/chess.js';
import { PIECE_VALUE } from '../shared/evalutil.js';
import * as Openings from './openings.js';

export const BOTS = [
  {
    id: 'pip', name: 'Pip', rating: 250, tagline: 'Just learned how the horse moves',
    bio: 'Pip loves bringing the queen out on move two and forgets pieces can be taken.',
    avatar: { bg: '#5cc8b5', skin: '#f6d2ad', hair: 'spiky', hairColor: '#e8742c', eyes: 'dot', mouth: 'grin', freckles: true, shirt: '#2e6f8f' },
    model: 'human', depth: 4, vision: 0.06, lapse: 0.42, noise: 240, greed: 0.8, style: 'queen', book: 0,
    lines: { hi: ['Hi! I know all the moves now. Mostly.', 'Let\'s play! My queen is my best friend.'], win: ['I won?! Wait till I tell everyone!'], lose: ['Good game! How did you do that?'], draw: ['A draw! That\'s like half a win!'] },
  },
  {
    id: 'mabel', name: 'Mabel', rating: 400, tagline: 'Pushes pawns, pours tea',
    bio: 'Mabel plays for fun and moves her pawns forward like a little army. Captures? Sometimes.',
    avatar: { bg: '#d9a0c9', skin: '#f1cfb6', hair: 'bun', hairColor: '#d8d4dc', glasses: '#6b5a7a', mouth: 'smile', shirt: '#7e5aa8' },
    model: 'human', depth: 4, vision: 0.16, lapse: 0.34, noise: 200, greed: 0.55, style: 'pawns', book: 2,
    lines: { hi: ['Hello dear, shall we have a little game?'], win: ['Oh my! My pawns did it again.'], lose: ['Lovely game, dear. You played very well.'], draw: ['A draw. How polite of us both.'] },
  },
  {
    id: 'ozzie', name: 'Ozzie', rating: 550, tagline: 'All attack, no defence',
    bio: 'Ozzie charges at your king with everything and hopes for the best.',
    avatar: { bg: '#f08c5a', skin: '#c98c5e', hair: 'curly', hairColor: '#2b1d17', eyes: 'dot', mouth: 'grin', acc: 'headband', shirt: '#2f2b3a' },
    model: 'human', depth: 5, vision: 0.26, lapse: 0.27, noise: 165, greed: 0.55, style: 'attack', book: 2,
    lines: { hi: ['Charge! Your king had better hide.'], win: ['ATTACK WINS AGAIN!'], lose: ['Next time I attack even harder.'], draw: ['Huh. Nobody got mated.'] },
  },
  {
    id: 'juniper', name: 'Juniper', rating: 700, tagline: 'Careful and calm',
    bio: 'Juniper rescues pieces in danger and likes to trade when things get scary.',
    avatar: { bg: '#7fb069', skin: '#f3d6bd', hair: 'long', hairColor: '#7a4b2a', eyes: 'sleepy', mouth: 'smile', acc: 'scarf', shirt: '#355e3b' },
    model: 'human', depth: 6, vision: 0.4, lapse: 0.2, noise: 125, greed: 0.3, style: 'careful', book: 4,
    lines: { hi: ['Hi. Let\'s take it slow.'], win: ['Slow and steady.'], lose: ['Well played. I was too careful.'], draw: ['Peaceful. I like it.'] },
  },
  {
    id: 'rocco', name: 'Rocco', rating: 850, tagline: 'Never misses a check',
    bio: 'If Rocco can give check, Rocco gives check. Even when it is not a good idea.',
    avatar: { bg: '#6d8ce0', skin: '#e8b98f', hair: 'cap', hairColor: '#d6453d', eyes: 'dot', mouth: 'smirk', brows: true, shirt: '#24324f' },
    model: 'human', depth: 6, vision: 0.5, lapse: 0.16, noise: 100, greed: 0.4, style: 'checks', book: 4,
    lines: { hi: ['Check is my favourite word. Ready?'], win: ['Check, check, checkmate!'], lose: ['Too many checks, not enough mate.'], draw: ['Draw? I wanted more checks.'] },
  },
  {
    id: 'hazel', name: 'Hazel', rating: 1000, tagline: 'Castles early, plays solid',
    bio: 'Hazel follows the rules: develop, castle, don\'t hang pieces. Mostly sticks to them.',
    avatar: { bg: '#e2b04a', skin: '#f2c9a0', hair: 'bob', hairColor: '#9a3d24', glasses: '#3b2f2f', mouth: 'smile', shirt: '#6b4226' },
    model: 'human', depth: 7, vision: 0.62, lapse: 0.11, noise: 76, greed: 0.25, style: 'solid', book: 6,
    lines: { hi: ['Good luck! Remember to castle.'], win: ['Solid chess pays off.'], lose: ['Nicely done. I need to sharpen up.'], draw: ['A fair result.'] },
  },
  {
    id: 'dex', name: 'Dex', rating: 1200, tagline: 'Hunts for tactics',
    bio: 'Dex looks for forks and pins everywhere, and sometimes sees ghosts.',
    avatar: { bg: '#8f7cf0', skin: '#a8714a', hair: 'short', hairColor: '#1d1a22', eyes: 'dot', mouth: 'smirk', acc: 'headphones', shirt: '#2b2738' },
    model: 'human', depth: 8, vision: 0.74, lapse: 0.07, noise: 55, greed: 0.2, style: 'tactics', book: 8,
    lines: { hi: ['Let\'s see who spots the fork first.'], win: ['Tactics, tactics, tactics.'], lose: ['You out-calculated me. Respect.'], draw: ['Balanced. For now.'] },
  },
  {
    id: 'priya', name: 'Priya', rating: 1400, tagline: 'Slow squeeze, closed centre',
    bio: 'Priya plays quiet, positional chess and waits for you to over-push.',
    avatar: { bg: '#3fa79a', skin: '#b67a52', hair: 'long', hairColor: '#191419', eyes: 'happy', mouth: 'smile', acc: 'earrings', shirt: '#1f4f4a' },
    model: 'sf', elo: 1400, movetime: 600, book: 10,
    repertoire: /Queen's Gambit Declined|Caro-Kann|London|English|Slav|Réti|Catalan|Colle/,
    lines: { hi: ['Hello. Let\'s have a thoughtful game.'], win: ['Patience wins.'], lose: ['Well played. You broke through.'], draw: ['A solid draw.'] },
  },
  {
    id: 'viktor', name: 'Viktor', rating: 1600, tagline: 'Gambits only',
    bio: 'Viktor throws pawns at you in the opening and dares you to take them.',
    avatar: { bg: '#b0605c', skin: '#efc9a4', hair: 'slick', hairColor: '#2a1c1a', eyes: 'dot', mouth: 'smirk', mustache: true, brows: true, acc: 'bow', shirt: '#1d1b26' },
    model: 'sf', elo: 1600, movetime: 700, book: 12,
    repertoire: /Gambit/,
    lines: { hi: ['Care for a pawn? It is free. Probably.'], win: ['The gambit always pays.'], lose: ['You took my pawns and survived. Bravo.'], draw: ['A draw. How unadventurous.'] },
  },
  {
    id: 'nadia', name: 'Nadia', rating: 1800, tagline: 'All-round club player',
    bio: 'Nadia plays the main lines well and punishes loose moves.',
    avatar: { bg: '#5b8ad6', skin: '#f0cfae', hair: 'bun', hairColor: '#3b2a20', eyes: 'dot', mouth: 'flat', brows: true, shirt: '#28406a' },
    model: 'sf', elo: 1800, movetime: 800, book: 12,
    repertoire: /Ruy Lopez|Italian|Queen's Gambit|Sicilian|French|Nimzo|Queen's Indian/,
    lines: { hi: ['Good luck. Play well.'], win: ['Good game.'], lose: ['Strong play. Well deserved.'], draw: ['Fair enough.'] },
  },
  {
    id: 'kenji', name: 'Kenji', rating: 2000, tagline: 'Endgame grinder',
    bio: 'Kenji happily trades into endgames and squeezes every half-point out of them.',
    avatar: { bg: '#4f5d75', skin: '#eac9a1', hair: 'short', hairColor: '#121014', glasses: '#c9c9d6', mouth: 'flat', shirt: '#1c2230' },
    model: 'sf', elo: 2000, movetime: 900, book: 14,
    repertoire: /Exchange|Berlin|Petrov|Russian Game|Four Knights|Symmetrical|Scotch/,
    lines: { hi: ['Shall we see who knows their endgames?'], win: ['The endgame decides.'], lose: ['Excellent technique.'], draw: ['A fair split.'] },
  },
  {
    id: 'selene', name: 'Selene', rating: 2300, tagline: 'Sharp attacking master',
    bio: 'Selene goes for sharp openings and sacrifices when she smells mate.',
    avatar: { bg: '#2b2440', skin: '#f3d9c4', hair: 'silver', hairColor: '#d9d6e8', eyes: 'happy', mouth: 'smirk', acc: 'star', shirt: '#4b3b7a' },
    model: 'sf', elo: 2300, movetime: 1000, book: 14,
    repertoire: /Sicilian|King's Indian|Dragon|Najdorf|Attack|Grünfeld|Benoni|Dutch/,
    lines: { hi: ['Let\'s make this exciting.'], win: ['The attack crashes through.'], lose: ['Impressive defence.'], draw: ['Sharp, but level.'] },
  },
  {
    id: 'atlas', name: 'Atlas', rating: 2600, tagline: 'Calm calculating machine',
    bio: 'Atlas is a friendly robot that rarely makes a mistake.',
    avatar: { robot: true, bg: '#2f4a7a', body: '#7fa6e6', eye: '#9ff3ff', shirt: '#22344f' },
    model: 'sf', elo: 2600, movetime: 1200, book: 16, repertoire: null,
    lines: { hi: ['GREETINGS. CALCULATING GOOD LUCK.'], win: ['GAME COMPLETE. WELL PLAYED, HUMAN.'], lose: ['ERROR. YOU HAVE DEFEATED ATLAS.'], draw: ['BALANCE ACHIEVED.'] },
  },
  {
    id: 'omega', name: 'Omega', rating: 3000, tagline: 'Full engine strength',
    bio: 'Omega plays at the engine\'s full strength. Beating it would be legendary.',
    avatar: { robot: true, bg: '#141220', body: '#3b3650', eye: '#f4b740', crown: true, shirt: '#0c0b14' },
    model: 'sf', elo: null, movetime: 1500, book: 16, repertoire: null,
    lines: { hi: ['I have seen every opening. Choose yours.'], win: ['As calculated.'], lose: ['Remarkable. This will be remembered.'], draw: ['A draw against Omega. Well held.'] },
  },
];

export function botById(id) { return BOTS.find((b) => b.id === id) || null; }

export function botLine(bot, kind) {
  const list = (bot.lines && bot.lines[kind]) || [];
  return list.length ? list[Math.floor(Math.random() * list.length)] : '';
}

// ---------- move choice ----------
function gauss() {
  let u = 0; let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const file = (sq) => sq.charCodeAt(0) - 97;
const rank = (sq) => sq.charCodeAt(1) - 49;
const sqDist = (a, b) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));

// Score from the bot's point of view in centipawns (mates become big numbers).
function botCp(line, sign) {
  if (!line) return null;
  if (line.mate !== null && line.mate !== undefined) {
    const m = line.mate * sign;
    return m > 0 ? 3000 - m * 50 : -3000 - m * 50;
  }
  return (line.cp || 0) * sign;
}

// How easy is the opponent's punishing reply to notice? 1 = anyone sees it, 0 = very hard.
function threatObviousness(chess, move, reply, line, sign) {
  if (!reply) return 0.6;
  let o;
  try {
    const after = new Chess(move.after);
    const from = reply.slice(0, 2); const to = reply.slice(2, 4);
    const attacker = after.get(from);
    const victim = after.get(to);
    if (victim && attacker) {
      const d = sqDist(from, to);
      if (attacker.type === 'p') o = 0.85;
      else if (attacker.type === 'k') o = 0.8;
      else if (attacker.type === 'n') o = 0.55;
      else o = d <= 2 ? 0.72 : d === 3 ? 0.5 : 0.3;
    } else {
      const r = after.move({ from, to, promotion: reply[4] || 'q' });
      o = r && r.san.includes('+') ? 0.45 : 0.2;
    }
  } catch { o = 0.4; }
  if (line && line.mate !== null && line.mate !== undefined && line.mate * sign < 0) o = Math.min(o, 0.4);
  return o;
}

// How easy is it to notice that this move is good?
function opportunityObviousness(move) {
  if (move.san.includes('#')) return 0.75;
  if (move.captured) {
    const d = sqDist(move.from, move.to);
    let q;
    if (move.piece === 'p') q = 0.85;
    else if (move.piece === 'k') q = 0.75;
    else if (move.piece === 'n') q = 0.6;
    else q = d <= 2 ? 0.75 : d === 3 ? 0.55 : 0.4;
    if (move.captured === 'q') q += 0.1;
    return Math.min(1, q);
  }
  if (move.promotion) return 0.8;
  if (move.san.includes('+')) return 0.5;
  return 0.18;
}

function styleBonus(style, move, chess, ply) {
  let b = 0;
  const us = move.color;
  const enemyKing = (() => {
    const t = chess.findPiece({ type: 'k', color: us === 'w' ? 'b' : 'w' });
    return t && t[0];
  })();
  const check = move.san.includes('+') || move.san.includes('#');
  const forward = us === 'w' ? rank(move.to) - rank(move.from) : rank(move.from) - rank(move.to);
  switch (style) {
    case 'queen':
      if (move.piece === 'q' && ply < 16) b += 90;
      if (move.piece === 'q' && move.captured) b += 40;
      if (move.piece === 'p' && 'abgh'.includes(move.to[0])) b += 35;
      break;
    case 'pawns':
      if (move.piece === 'p') b += 60;
      if (move.piece === 'p' && move.captured) b += 30;
      break;
    case 'attack':
      if (enemyKing) b += 15 * Math.max(0, Math.min(3, sqDist(move.from, enemyKing) - sqDist(move.to, enemyKing)));
      if (check) b += 50;
      if (forward < 0 && move.piece !== 'k') b -= 30;
      break;
    case 'careful': {
      const attacked = chess.isAttacked(move.from, us === 'w' ? 'b' : 'w');
      if (attacked && move.piece !== 'p' && move.piece !== 'k') b += 60;
      if (move.captured && PIECE_VALUE[move.captured] === PIECE_VALUE[move.piece]) b += 25;
      if (check) b -= 10;
      break;
    }
    case 'checks':
      if (check) b += 130;
      break;
    case 'solid':
      if (move.flags.includes('k') || move.flags.includes('q')) b += 120;
      if ((move.piece === 'n' || move.piece === 'b') && ply < 20 && (move.from[1] === '1' || move.from[1] === '8')) b += 45;
      if (move.piece === 'k' && !(move.flags.includes('k') || move.flags.includes('q')) && ply < 50) b -= 60;
      break;
    case 'tactics':
      if (move.captured) b += 25;
      if (check) b += 35;
      if (move.promotion) b += 50;
      break;
    default:
  }
  return b;
}

async function humanMove(bot, fen, engine) {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 1) return legal[0].lan;
  const sign = chess.turn() === 'w' ? 1 : -1;
  const res = await engine.search(fen, { depth: bot.depth, multipv: Math.min(legal.length, 60), options: { UCI_LimitStrength: false } });
  const byMove = new Map(res.lines.map((l) => [l.move, l]));
  const scores = legal.map((m) => botCp(byMove.get(m.lan), sign));
  const known = scores.filter((x) => x !== null).sort((a, b) => b - a);
  if (!known.length) return legal[Math.floor(Math.random() * legal.length)].lan;
  const worst = known[known.length - 1];
  const ref = known[Math.min(known.length - 1, Math.floor(known.length * 0.25))]; // a "typical decent move"
  const lapse = Math.random() < bot.lapse;
  const vision = lapse ? bot.vision * 0.3 : bot.vision;
  const ply = (+fen.split(' ')[5] - 1) * 2 + (chess.turn() === 'b' ? 1 : 0);
  let best = null; let bestScore = -Infinity;
  legal.forEach((m, i) => {
    const line = byMove.get(m.lan);
    const cp = scores[i] === null ? worst - 100 : scores[i];
    const d = Math.max(-900, Math.min(900, cp - ref));
    let perceived;
    if (d < 0) {
      const o = threatObviousness(chess, m, line && line.pv[1], line, sign);
      perceived = ref + d * (vision + (1 - vision) * o);
    } else {
      const q = opportunityObviousness(m);
      perceived = ref + d * (vision + (1 - vision) * q);
    }
    let bonus = styleBonus(bot.style, m, chess, ply);
    if (m.captured) bonus += bot.greed * PIECE_VALUE[m.captured] * 60;
    const total = perceived + bonus + gauss() * bot.noise;
    if (total > bestScore) { bestScore = total; best = m; }
  });
  return best.lan;
}

async function engineMove(bot, fen, engine, timeLeftMs) {
  let movetime = bot.movetime;
  if (timeLeftMs) movetime = Math.max(120, Math.min(movetime, timeLeftMs / 35));
  const options = bot.elo ? { UCI_LimitStrength: true, UCI_Elo: bot.elo } : { UCI_LimitStrength: false };
  const res = await engine.search(fen, { movetime, options });
  return res.bestmove;
}

function bookMove(bot, uciHistory) {
  if (!bot.book || uciHistory.length >= bot.book || !Openings.isReady()) return null;
  let cands = Openings.continuations(uciHistory, bot.repertoire || null);
  if (!cands.length && bot.repertoire && uciHistory.length < 6) cands = Openings.continuations(uciHistory, null);
  if (!cands.length) return null;
  const pick = Openings.pickWeighted(cands, bot.model === 'human' ? 1.6 : 1);
  return pick && pick.move;
}

// Chooses the bot's move (UCI string) for the position.
export async function chooseMove(bot, fen, uciHistory, engine, { timeLeftMs } = {}) {
  const chess = new Chess(fen);
  const book = bookMove(bot, uciHistory);
  if (book) {
    try { chess.move(book); return book; } catch { /* not legal here: ignore */ }
  }
  if (bot.model === 'human') return humanMove(bot, fen, engine);
  return engineMove(bot, fen, engine, timeLeftMs);
}

// How long the bot pretends to think (ms), so it feels like a person.
export function thinkTime(bot, ply, timeLeftMs) {
  let base = bot.model === 'human' ? 500 + Math.random() * 1100 : 250 + Math.random() * 700;
  if (ply < 6) base *= 0.5;
  if (timeLeftMs) base = Math.min(base, timeLeftMs / 40);
  return base;
}
