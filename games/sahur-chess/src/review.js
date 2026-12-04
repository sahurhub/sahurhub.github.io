// Game Review (accuracy, move labels, eval graph, explanations, retry) and the Analysis board.
import { Chess, validateFen } from '../shared/chess.js';
import { GameModel, START_FEN } from '../shared/model.js';
import { classifyGame } from '../shared/classify.js';
import { winFor, winWhite, scoreText } from '../shared/evalutil.js';
import { GameController } from './controller.js';
import { explain, uciToSan, pvToSan } from './explain.js';
import { LABELS, LABEL_ORDER, labelIcon } from './labels.js';
import * as Openings from './openings.js';
import * as History from './history.js';
import * as Sound from './sound.js';
import * as S from './settings.js';
import { botById } from './bots.js';
import { avatarSvg, letterAvatar } from './avatars.js';
import { sanEl } from './gameview.js';
import { h, ICONS, modal, closeModal, toast } from './ui.js';

const BEST_ARROW = 'rgba(80, 190, 105, .85)';
const PLAYED_ARROW = 'rgba(230, 120, 60, .75)';
const REVIEW_DEPTH = 14;
const REVIEW_MOVETIME = 650;

// ---------- eval graph ----------
function evalGraph(wins, marks, current, onPick) {
  const W = 300; const H = 70;
  const n = Math.max(1, wins.length - 1);
  const pts = wins.map((w, i) => `${(i / n) * W},${H - (w / 100) * H}`);
  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="graph-svg">`;
  svg += `<rect width="${W}" height="${H}" fill="#3a3449"/>`;
  svg += `<polygon points="0,${H} ${pts.join(' ')} ${W},${H}" fill="#efebe3"/>`;
  svg += `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#8b84a0" stroke-width=".6" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`;
  for (const m of marks) {
    const x = (m.ply / n) * W; const y = H - (wins[m.ply] / 100) * H;
    svg += `<circle cx="${x}" cy="${y}" r="2.6" fill="${LABELS[m.label].color}" stroke="#fff" stroke-width=".6" vector-effect="non-scaling-stroke"/>`;
  }
  if (current !== null) svg += `<line x1="${(current / n) * W}" y1="0" x2="${(current / n) * W}" y2="${H}" stroke="#f4b740" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  svg += '</svg>';
  const el = h('div', { class: 'graph', html: svg, title: 'Click to jump to a move' });
  el.addEventListener('click', (e) => {
    const r = el.getBoundingClientRect();
    const ply = Math.round(((e.clientX - r.left) / r.width) * n);
    onPick(Math.max(0, Math.min(n, ply)));
  });
  return el;
}

function playersFromRecord(rec, headers) {
  const side = (c) => {
    const p = rec ? rec[c === 'w' ? 'white' : 'black'] : null;
    const name = (p && p.name) || headers[c === 'w' ? 'White' : 'Black'] || (c === 'w' ? 'White' : 'Black');
    const bot = p && p.bot ? botById(p.bot) : null;
    const rating = (p && p.rating) || headers[c === 'w' ? 'WhiteElo' : 'BlackElo'] || null;
    return { name, rating, avatar: bot ? avatarSvg(bot.avatar) : letterAvatar(name) };
  };
  return { w: side('w'), b: side('b') };
}

// ---------------------------------------------------------------------------
export class ReviewController extends GameController {
  constructor(container, { model, players, record = null, orientation = 'white', headers = {} }) {
    super(container, { model, orientation, engine: true, evalBar: true });
    this.record = record;
    this.headers = headers;
    this.results = null;
    this.evals = [];
    this.retry = null;
    this.viewPly = 0;
    this.view.setPlayers(players);
    this.view.board.root.classList.add('review');
    this.panel = h('div', { class: 'review-panel' });
    this.view.extraEl.append(this.panel);
    this.view.setSideHead(h('div', { class: 'row', style: { flexWrap: 'nowrap', width: '100%' } },
      h('img', { src: 'assets/logo.svg', width: 40, height: 40, alt: '', style: { borderRadius: '10px' } }),
      h('div', {}, h('b', {}, 'Game Review'), h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Sahur Coach'))));
    this.view.setActions([
      h('button', { class: 'btn small', onclick: () => exportModal(this.model, this.headers), html: ICONS.download + '<span>PGN</span>' }),
      h('button', { class: 'btn small', onclick: () => { sessionStorage.setItem('sahurchess.import', this.model.pgn(this.headers)); location.hash = '#/analysis?from=review&ply=' + this.viewPly; }, html: ICONS.search + '<span>Analyse</span>' }),
    ]);
    this.render({ animate: false });
    this.runAnalysis();
  }

  userColor() { return this.retry ? this.retry.color : null; }
  shownLabels() { return this.labels; }
  nav(a) {
    if (this.retry && a !== 'flip') this.retry = null;
    super.nav(a);
  }
  playerNames() { return { w: this.view.players.w.name, b: this.view.players.b.name }; }

  async runAnalysis() {
    const n = this.model.ply;
    if (!n) { this.panel.append(h('p', { class: 'muted' }, 'This game has no moves to review.')); return; }
    const prog = h('div', { class: 'progress' }, h('div', { class: 'bar' }, h('div', { class: 'fill' })), h('div', { class: 'muted', style: { fontSize: '13px' } }, 'Analysing...'));
    this.panel.append(prog);
    await Openings.load();
    const t0 = performance.now();
    const saved = this.record && this.record.review && this.record.review.evals;
    if (saved && saved.length === n + 1) {
      // reviewed before in this browser: same results, no waiting
      this.evals = History.unpackEvals(saved);
      this.evals.forEach((e, i) => { if (!this.analyzer.get(this.model.fens[i])) this.analyzer.cache.set(this.model.fens[i], e); });
    }
    for (let i = 0; i <= n; i++) {
      if (this.dead) return;
      if (this.evals[i]) continue;
      const fen = this.model.fens[i];
      const cached = this.analyzer.get(fen);
      this.evals[i] = cached && cached.depth >= 12 ? cached : await this.analyzer.ensure(fen, REVIEW_DEPTH, { movetime: REVIEW_MOVETIME });
      prog.querySelector('.fill').style.width = ((i + 1) / (n + 1)) * 100 + '%';
      prog.lastChild.textContent = `Analysing move ${Math.ceil(i / 2) || 1} of ${Math.ceil(n / 2)}...`;
    }
    if (this.dead) return;
    this.results = classifyGame(this.model, this.evals, { isBook: (f) => Openings.lookup(f).book });
    this.results.moves.forEach((r, i) => { if (r) this.labels[i + 1] = r.label; });
    this.wins = this.evals.map((e) => winWhite(e.lines[0]));
    console.info('review done in', Math.round(performance.now() - t0), 'ms');
    if (this.record && this.record.id) {
      History.updateGame(this.record.id, { review: { accuracy: this.results.accuracy, performance: this.results.performance, evals: History.packEvals(this.evals) } });
    }
    this.render({ animate: false });
  }

  render(opts) {
    super.render(opts);
    if (this.results) this.renderPanel();
  }

  updateMarks(pop) {
    super.updateMarks(pop);
    if (!this.results || this.retry) return;
    const r = this.results.moves[this.viewPly - 1];
    const m = this.model.moves[this.viewPly - 1];
    if (!r || !m) { this.board.setAutoShapes([]); return; }
    const showBest = r.bestMove && r.bestMove !== m.lan && !['book', 'forced', 'best', 'brilliant', 'great'].includes(r.label);
    this.board.setAutoShapes(showBest ? [{ from: r.bestMove.slice(0, 2), to: r.bestMove.slice(2, 4), color: BEST_ARROW }] : []);
  }

  renderPanel() {
    const p = this.panel;
    p.innerHTML = '';
    const marks = [];
    this.results.moves.forEach((r, i) => { if (r && ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(r.label)) marks.push({ ply: i + 1, label: r.label }); });
    p.append(evalGraph(this.wins, marks, this.viewPly, (ply) => { this.exitRetry(); this.nav(ply); }));
    this.view.side.classList.toggle('summary-mode', this.viewPly === 0);
    if (this.viewPly === 0) p.append(this.summaryEl());
    else p.append(this.coachEl());
    this.view.scrollToCurrent();
  }

  summaryEl() {
    const R = this.results;
    const pl = this.view.players;
    const card = (c) => h('div', { class: 'acc-card' },
      h('div', { class: 'av', html: pl[c].avatar }), h('div', { class: 'nm' }, pl[c].name),
      h('div', { class: 'acc ' + c }, R.accuracy[c] === null ? '-' : R.accuracy[c].toFixed(1)),
      h('div', { class: 'faint', style: { fontSize: '11px' } }, 'Accuracy'));
    const table = h('div', { class: 'counts' });
    for (const k of LABEL_ORDER) {
      const a = R.counts.w[k] || 0; const b = R.counts.b[k] || 0;
      if (k === 'forced' && !a && !b) continue;
      table.append(h('div', { class: 'ct-row' },
        h('span', { class: 'n', style: { color: a ? LABELS[k].color : '' } }, a),
        h('span', { class: 'lbl' }, h('span', { class: 'lab', html: labelIcon(k) }), LABELS[k].name),
        h('span', { class: 'n', style: { color: b ? LABELS[k].color : '' } }, b)));
    }
    return h('div', { class: 'summary' },
      h('div', { class: 'acc-cards' }, card('w'), card('b')),
      table,
      h('div', { class: 'ct-row perf' }, h('span', { class: 'n' }, R.performance.w ?? '-'), h('span', { class: 'lbl' }, 'Game rating (estimate)'), h('span', { class: 'n' }, R.performance.b ?? '-')),
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: () => this.nav(1), html: ICONS.play + '<span>Start review</span>' }));
  }

  coachEl() {
    const i = this.viewPly;
    const r = this.results.moves[i - 1];
    const m = this.model.moves[i - 1];
    if (!r) return h('div');
    const opening = Openings.lookup(this.model.fens[i]).name;
    const text = explain({ r, m, fenBefore: this.model.fens[i - 1], fenAfter: this.model.fens[i], evBefore: this.evals[i - 1], evAfter: this.evals[i], opening: opening ? opening.slice(opening.indexOf(' ') + 1) : null });
    const box = h('div', { class: 'coach' },
      h('div', { class: 'coach-head' }, h('span', { class: 'lab', html: labelIcon(r.label) }),
        h('b', { style: { color: LABELS[r.label].color } }, LABELS[r.label].name), h('span', { class: 'grow' }),
        h('span', { class: 'tag' }, scoreText(this.evals[i].lines[0]))),
      h('p', {}, text));
    if (this.retry) {
      box.append(this.retryEl());
      return box;
    }
    const best = this.evals[i - 1].lines[0];
    if (best && best.pv && best.pv.length && r.bestMove !== m.lan) {
      const sans = pvToSan(this.model.fens[i - 1], best.pv, 6);
      if (sans.length) box.append(h('div', { class: 'pv' }, h('span', { class: 'faint' }, 'Best line: '), sans.join(' ')));
    }
    const btns = h('div', { class: 'row', style: { marginTop: '8px' } });
    if (['mistake', 'blunder', 'miss'].includes(r.label)) {
      btns.append(h('button', { class: 'btn small primary', onclick: () => this.startRetry(i), html: ICONS.retry + '<span>Retry</span>' }));
    }
    const nextBad = this.results.moves.findIndex((x, k) => k >= i && x && ['mistake', 'blunder', 'miss'].includes(x.label) && x.color === m.color);
    if (nextBad >= 0) btns.append(h('button', { class: 'btn small', onclick: () => this.nav(nextBad + 1) }, 'Next mistake'));
    btns.append(h('button', { class: 'btn small ghost', onclick: () => this.nav(0) }, 'Summary'));
    box.append(btns);
    return box;
  }

  // ----- retry a mistake -----
  startRetry(ply) {
    const m = this.model.moves[ply - 1];
    this.retry = { ply, color: m.color, fen: this.model.fens[ply - 1], state: 'try' };
    this.viewPly = ply - 1;
    this.board.setPosition(this.retry.fen, { animate: false, lastMove: ply > 1 ? [this.model.moves[ply - 2].from, this.model.moves[ply - 2].to] : null });
    this.board.setAutoShapes([]);
    this.board.setMarks([]);
    this.board.setOrientation(m.color === 'w' ? 'white' : 'black');
    this.board.setInteractive({ movable: m.color, dests: legalDests(this.retry.fen) });
    this.viewPly = ply; // the coach panel keeps describing the move being retried
    this.renderPanel();
  }
  exitRetry() {
    if (!this.retry) return;
    const ply = this.retry.ply;
    this.retry = null;
    this.viewPly = ply;
    this.render({ animate: false });
  }
  retryEl() {
    const st = this.retry.state;
    const wrap = h('div', { class: 'retry' });
    if (st === 'try') wrap.append(h('p', { class: 'muted' }, 'Find a better move for ' + (this.retry.color === 'w' ? 'White' : 'Black') + '.'));
    if (st === 'checking') wrap.append(h('p', { class: 'muted' }, 'Checking...'));
    if (st === 'right') wrap.append(h('p', { style: { color: 'var(--good)', fontWeight: 700 } }, this.retry.msg));
    if (st === 'wrong') wrap.append(h('p', { style: { color: '#ffb2ad', fontWeight: 700 } }, this.retry.msg));
    const row = h('div', { class: 'row' });
    if (st === 'wrong' || st === 'right') row.append(h('button', { class: 'btn small', onclick: () => this.startRetry(this.retry.ply), html: ICONS.retry + '<span>Try again</span>' }));
    if (st !== 'right') row.append(h('button', { class: 'btn small', onclick: () => this.showAnswer() }, 'Show answer'));
    row.append(h('button', { class: 'btn small ghost', onclick: () => this.exitRetry() }, 'Back to review'));
    wrap.append(row);
    return wrap;
  }
  showAnswer() {
    const r = this.results.moves[this.retry.ply - 1];
    if (!r.bestMove) return;
    this.board.setPosition(this.retry.fen, { animate: false });
    this.board.setAutoShapes([{ from: r.bestMove.slice(0, 2), to: r.bestMove.slice(2, 4), color: BEST_ARROW }]);
    this.retry.state = 'wrong';
    this.retry.msg = `The best move was ${uciToSan(this.retry.fen, r.bestMove)}.`;
    this.renderPanel();
  }
  onBoardMove(from, to, promo) {
    if (!this.retry || this.retry.state !== 'try') return false;
    const c = new Chess(this.retry.fen);
    let mv = null;
    try { mv = c.move({ from, to, promotion: promo }); } catch { mv = null; }
    if (!mv) { Sound.play('illegal'); return false; }
    Sound.forMove(mv, { inCheck: c.inCheck() });
    const fenAfter = c.fen();
    this.board.setPosition(fenAfter, { lastMove: [from, to], animate: false });
    this.board.setInteractive({ movable: null });
    this.retry.state = 'checking';
    this.renderPanel();
    this.checkRetry(mv, fenAfter);
    return true;
  }
  async checkRetry(mv, fenAfter) {
    const ply = this.retry.ply;
    const r = this.results.moves[ply - 1];
    const played = this.model.moves[ply - 1];
    let ok = false;
    if (mv.lan === r.bestMove) ok = true;
    else {
      const e = await this.analyzer.ensure(fenAfter, 12);
      if (!this.retry || this.retry.ply !== ply) return;
      const loss = r.winBefore - winFor(e.lines[0], mv.color);
      ok = loss <= 2 && mv.lan !== played.lan;
    }
    if (!this.retry) return;
    this.retry.state = ok ? 'right' : 'wrong';
    this.retry.msg = ok ? `Well found! ${mv.san} works.` : (mv.lan === played.lan ? 'That\'s the move from the game. Try something else.' : `${mv.san} isn't it. Try again.`);
    Sound.play(ok ? 'correct' : 'illegal');
    this.renderPanel();
  }
}

function legalDests(fen) {
  const dests = new Map();
  for (const m of new Chess(fen).moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  return dests;
}

// ---------------------------------------------------------------------------
export class AnalysisController extends GameController {
  constructor(container, { model, headers = {}, startPly = null }) {
    super(container, { model, orientation: 'white', engine: true, evalBar: true, multipv: 3 });
    this.headers = headers;
    this.isAnalysisBoard = true;
    this.analyzer.multipv = 3;
    this.analyzer.focusDepth = S.focusDepth(true);
    this.view.setPlayers({ w: { name: headers.White || 'White', avatar: letterAvatar(headers.White || 'W') }, b: { name: headers.Black || 'Black', avatar: letterAvatar(headers.Black || 'B') } });
    this.linesEl = h('div', { class: 'engine-lines' });
    this.view.extraEl.append(this.linesEl);
    this.view.setSideHead(h('div', { class: 'row', style: { width: '100%' } }, h('b', { class: 'grow' }, 'Analysis board')));
    this.view.setActions([
      h('button', { class: 'btn small', onclick: () => importModal(), html: ICONS.upload + '<span>Import</span>' }),
      h('button', { class: 'btn small', onclick: () => exportModal(this.model, this.headers, this.model.fens[this.viewPly]), html: ICONS.download + '<span>Export</span>' }),
      h('button', { class: 'btn small primary', onclick: () => this.review(), html: ICONS.chart + '<span>Review</span>' }),
      h('button', { class: 'btn small ghost', onclick: () => { sessionStorage.removeItem('sahurchess.import'); location.hash = '#/analysis?n=' + Date.now(); } }, 'Clear'),
    ]);
    if (startPly !== null) this.viewPly = Math.max(0, Math.min(this.model.ply, startPly));
    this.render({ animate: false });
  }
  userColor() { return 'both'; }
  updateInteractive() {
    this.board.setInteractive({ movable: 'both', dests: legalDests(this.model.fens[this.viewPly]) });
  }
  onBoardMove(from, to, promo, o) {
    // playing a move from an earlier position replaces the moves after it
    while (this.model.ply > this.viewPly) this.model.undo();
    this.model.result = null;
    this.model.reason = null;
    this.labels.length = this.model.ply + 1;
    return super.onBoardMove(from, to, promo, o);
  }
  gameOver() { /* analysis never "ends" */ this.ended = false; }
  onEngineInfo(entry, fen) {
    this.linesEl.innerHTML = '';
    for (const l of entry.lines.slice(0, 3)) {
      if (!l || l.terminal || !l.pv) continue;
      const sans = pvToSan(fen, l.pv, 10);
      const row = h('div', { class: 'eline', onclick: () => { const m = this.model.fens[this.viewPly] === fen && l.pv[0]; if (m) this.onBoardMove(m.slice(0, 2), m.slice(2, 4), m[4], {}); } },
        h('span', { class: 'ev' + (winWhite(l) >= 50 ? ' w' : ' b') }, scoreText(l)), h('span', { class: 'mvs' }, sans.join(' ')));
      this.linesEl.append(row);
    }
    if (entry.depth) this.linesEl.append(h('div', { class: 'faint', style: { fontSize: '11px', padding: '2px 10px' } }, 'Depth ' + entry.depth));
  }
  review() {
    if (!this.model.ply) { toast('Play or import some moves first.'); return; }
    sessionStorage.setItem('sahurchess.import', this.model.pgn(this.headers));
    location.hash = '#/review/import?n=' + Date.now();
  }
}

// ---------------------------------------------------------------------------
function exportModal(model, headers, fen = model.fen) {
  const pgn = model.pgn(headers);
  const area = h('textarea', { rows: 8, readonly: true }, pgn);
  const fenIn = h('input', { type: 'text', readonly: true, value: fen });
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Could not copy'); } };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }));
    a.download = 'sahur-chess-' + new Date().toISOString().slice(0, 10) + '.pgn';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  modal(h('div', {}, h('h2', {}, 'Export'),
    h('div', { class: 'opt-label' }, 'PGN'), area,
    h('div', { class: 'row', style: { margin: '8px 0 14px' } }, h('button', { class: 'btn small', onclick: () => copy(pgn), html: ICONS.copy + '<span>Copy PGN</span>' }), h('button', { class: 'btn small', onclick: download, html: ICONS.download + '<span>Download .pgn</span>' })),
    h('div', { class: 'opt-label' }, 'FEN (current position)'), fenIn,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => copy(fen), html: ICONS.copy + '<span>Copy FEN</span>' }))));
}

export function importModal() {
  const area = h('textarea', { rows: 9, placeholder: 'Paste a PGN or a FEN here' });
  const file = h('input', { type: 'file', accept: '.pgn,.txt', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (f && f.size < 500000) area.value = await f.text(); } });
  const load = () => {
    const text = area.value.trim();
    if (!text) return;
    if (text.length > 400000) { toast('That is too long.'); return; }
    const fenCheck = validateFen(text);
    if (fenCheck.ok) {
      sessionStorage.setItem('sahurchess.import', JSON.stringify({ fen: text }));
    } else {
      try { GameModel.fromPgn(text); } catch { toast('Could not read that PGN or FEN.'); return; }
      sessionStorage.setItem('sahurchess.import', text);
    }
    closeModal();
    location.hash = '#/analysis?from=import&n=' + Date.now();
  };
  modal(h('div', {}, h('h2', {}, 'Import a game'), area, file,
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: () => file.click(), html: ICONS.upload + '<span>Open file</span>' }), h('button', { class: 'btn primary', onclick: load }, 'Load'))));
}

function readImport() {
  const raw = sessionStorage.getItem('sahurchess.import');
  if (!raw) return null;
  try {
    if (raw.startsWith('{')) {
      const o = JSON.parse(raw);
      return { game: new GameModel(o.fen), headers: {} };
    }
    return GameModel.fromPgn(raw);
  } catch { return null; }
}

// ---------- pages ----------
export function reviewPage(app, parts) {
  let model; let headers = {}; let rec = null;
  if (parts[1] === 'import') {
    const r = readImport();
    if (!r) { location.hash = '#/analysis'; return null; }
    model = r.game; headers = r.headers;
  } else {
    rec = History.getGame(parts[1]);
    if (!rec) {
      app.append(h('div', { class: 'page' }, h('h1', {}, 'Game not found'), h('p', { class: 'muted' }, 'This game is not saved on this device.'), h('a', { class: 'btn', href: '#/history' }, 'Your games')));
      return null;
    }
    const r = GameModel.fromPgn(rec.pgn);
    model = r.game; headers = r.headers;
  }
  const players = playersFromRecord(rec, headers);
  const orientation = rec && rec.userColor === 'b' ? 'black' : 'white';
  return new ReviewController(app, { model, players, record: rec, orientation, headers });
}

export function analysisPage(app, parts, q) {
  if (q.get('import') === '1') setTimeout(importModal, 50);
  let model = new GameModel(START_FEN); let headers = {};
  if (q.get('from')) {
    const r = readImport();
    if (r) { model = r.game; headers = r.headers; }
  }
  const ply = q.get('ply') !== null ? +q.get('ply') : null;
  return new AnalysisController(app, { model, headers, startPly: ply });
}
