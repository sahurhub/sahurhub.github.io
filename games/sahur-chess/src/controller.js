// Game controllers: shared behaviour (navigation, rendering, eval bar, live labels, result screen),
// plus the bot game and the pass-and-play game.
import { GameModel, REASON_TEXT } from '../shared/model.js';
import { GameView } from './gameview.js';
import { Engine } from './engine.js';
import { Analyzer } from './analysis.js';
import * as Openings from './openings.js';
import * as Sound from './sound.js';
import * as S from './settings.js';
import * as Bots from './bots.js';
import * as History from './history.js';
import { avatarSvg, letterAvatar } from './avatars.js';
import { labelIcon } from './labels.js';
import { classifyGame } from '../shared/classify.js';
import { h, ICONS, modal, closeModal, confirmBox, toast } from './ui.js';
import { net, signedIn, cachedMe } from './net.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const LIVE_DEPTH = 12;

export class LocalClock {
  constructor(baseMs, incMs) {
    this.t = { w: baseMs, b: baseMs };
    this.inc = incMs;
    this.running = null;
    this.since = 0;
  }
  now(c) { return this.t[c] - (this.running === c ? performance.now() - this.since : 0); }
  start(c) { this.stop(); this.running = c; this.since = performance.now(); }
  stop() { if (this.running) { this.t[this.running] = this.now(this.running); this.running = null; } }
  moved(c) { this.stop(); this.t[c] += this.inc; this.start(c === 'w' ? 'b' : 'w'); }
}

export class GameController {
  constructor(container, { model, orientation = 'white', engine = true, evalBar = true, labels = true } = {}) {
    this.model = model || new GameModel();
    this.viewPly = this.model.ply;
    this.labels = [];
    this.engineAllowed = engine;
    this.liveLabels = engine && labels;
    this.ended = false;
    this.premove = null;
    this.timers = [];
    this.view = new GameView(container, {
      orientation,
      evalBar: engine && evalBar && S.get('showEvalBar'),
      onNav: (a) => this.nav(a),
    });
    this.board = this.view.board;
    this.board.opts.onMove = (f, t, p, o) => this.onBoardMove(f, t, p, o);
    this.board.opts.onPremove = (f, t, p) => { this.premove = { from: f, to: t, promo: p }; };
    this.board.opts.onPremoveCancel = () => { this.premove = null; };
    if (engine) {
      this.anaEngine = new Engine();
      this.analyzer = new Analyzer(this.anaEngine, { focusDepth: S.focusDepth(), multipv: 2 });
    }
    this._unsubS = S.onChange((k) => {
      if (k === 'showEvalBar') { this.view.setEvalVisible(this.engineAllowed && S.get('showEvalBar')); this.updateEval(); }
      if (k === 'figurines' || k === 'liveLabels') this.render({ animate: false });
      if (k === 'lightEngine' && this.analyzer) { this.analyzer.focusDepth = S.focusDepth(!!this.isAnalysisBoard); this.updateEval(); }
    });
    Openings.load().then(() => { if (!this.dead) this.updateOpening(); });
  }

  destroy() {
    this.dead = true;
    this.timers.forEach((t) => clearInterval(t));
    if (this._unsubS) this._unsubS();
    if (this.analyzer) this.analyzer.destroy();
    if (this.anaEngine) this.anaEngine.terminate();
    this.view.destroy();
  }

  // ----- overridable -----
  userColor() { return null; }   // 'w' | 'b' | 'both' | null
  allowPremove() { return false; }
  onMoved() {}
  playerNames() { return { w: 'White', b: 'Black' }; }

  // ----- navigation / drawing -----
  nav(a) {
    if (a === 'flip') { this.view.flip(); this.updateMarks(); return; }
    let p = this.viewPly;
    if (a === 'first') p = 0;
    else if (a === 'prev') p -= 1;
    else if (a === 'next') p += 1;
    else if (a === 'last') p = this.model.ply;
    else if (typeof a === 'number') p = a;
    p = Math.max(0, Math.min(this.model.ply, p));
    if (p === this.viewPly) return;
    const step = p - this.viewPly;
    this.viewPly = p;
    if (step === 1) { const m = this.model.moves[p - 1]; Sound.forMove(m, { inCheck: m.check }); }
    this.render({ animate: Math.abs(step) === 1 });
  }

  render({ animate = true, popMark = false } = {}) {
    if (this.dead) return;
    const i = this.viewPly;
    const fen = this.model.fens[i];
    const m = this.model.moves[i - 1];
    this.board.setPosition(fen, { lastMove: m ? [m.from, m.to] : null, check: this.model.checkSquareAt(i), animate });
    this.view.setCaptured(fen, this.model.startFen);
    this.view.setMoves(this.model.moves, { labels: this.shownLabels(), current: i, result: this.model.result });
    this.board.root.classList.toggle('view-past', i !== this.model.ply);
    this.updateInteractive();
    this.updateMarks(popMark);
    this.updateEval();
    this.updateOpening();
  }

  updateInteractive() {
    const live = this.viewPly === this.model.ply && !this.model.over() && !this.ended;
    const uc = this.userColor();
    if (!live || !uc) { this.board.setInteractive({ movable: null }); return; }
    const turn = this.model.turn();
    const mine = uc === 'both' || uc === turn;
    this.board.setInteractive({ movable: uc, dests: mine ? this.model.legalDests() : new Map(), premove: uc !== 'both' && this.allowPremove() });
  }

  shownLabels() { return this.liveLabels && S.get('liveLabels') ? this.labels : []; }

  updateMarks(pop = false) {
    const lab = this.shownLabels()[this.viewPly];
    const m = this.model.moves[this.viewPly - 1];
    this.board.setMarks(lab && m ? [{ sq: m.to, svg: labelIcon(lab), pop }] : []);
  }

  updateEval() {
    if (!this.analyzer || !this.view.evalShown) { if (this.analyzer) this.analyzer.clearFocus(); return; }
    const fen = this.model.fens[this.viewPly];
    this.analyzer.focus(fen, (entry, f) => {
      if (this.dead || f !== this.model.fens[this.viewPly]) return;
      this.view.setEval(entry.lines[0]);
      this.onEngineInfo && this.onEngineInfo(entry, f);
    });
  }

  updateOpening() {
    if (!Openings.isReady()) return;
    this.view.setOpening(Openings.nameForFens(this.model.fens.slice(0, this.viewPly + 1)));
  }

  // ----- moves -----
  onBoardMove(from, to, promo, { drag } = {}) {
    if (this.viewPly !== this.model.ply) { this.nav('last'); return false; }
    const m = this.model.move({ from, to, promotion: promo });
    if (!m) { Sound.play('illegal'); return false; }
    this.afterMove(m, { drag });
    return true;
  }

  afterMove(m, { drag = false, premove = false } = {}) {
    this.viewPly = this.model.ply;
    Sound.forMove(m, { inCheck: m.check, premove });
    const rr = this.model.ruleResult();
    if (rr) this.model.finish(rr.result, rr.reason);
    this.board.setAutoShapes([]);
    this.board.setHint(null);
    this.render({ animate: !drag });
    this.requestLabels();
    this.onMoved(m);
    if (this.model.over()) this.gameOver();
  }

  // Live move labels: analyse each position at a fixed depth, then classify the moves in order.
  requestLabels() {
    if (!this.liveLabels || !this.analyzer) return;
    const model = this.model;
    const upto = model.ply;
    const run = async () => {
      for (let i = 0; i <= upto; i++) await this.analyzer.ensure(model.fens[i], LIVE_DEPTH);
      if (this.dead || this.model !== model) return;
      const evals = model.fens.slice(0, upto + 1).map((f) => this.analyzer.get(f));
      if (evals.some((e) => !e)) return;
      const res = classifyGame(model, evals, { upto, isBook: (f) => Openings.lookup(f).book });
      let changed = false;
      res.moves.forEach((r, idx) => { if (r && this.labels[idx + 1] !== r.label) { this.labels[idx + 1] = r.label; changed = true; } });
      if (changed && !this.dead) {
        this.view.setMoves(this.model.moves, { labels: this.shownLabels(), current: this.viewPly, result: this.model.result });
        this.updateMarks(this.viewPly === upto);
      }
    };
    this._labelChain = (this._labelChain || Promise.resolve()).then(run).catch((e) => console.warn('labels', e));
  }

  // ----- end of game -----
  gameOver() {
    if (this.ended) return;
    this.ended = true;
    this.premove = null;
    this.board.clearPremove();
    this.updateInteractive();
    this.onEnded && this.onEnded();
    const rec = this.saveRecord ? this.saveRecord() : null;
    this.lastRecord = rec;
    Sound.play(this.didUserWin() ? 'win' : 'end');
    this.timers.push(setTimeout(() => { if (!this.dead) this.showResult(rec); }, 700));
  }

  didUserWin() {
    const uc = this.userColor();
    if (uc !== 'w' && uc !== 'b') return false;
    return (this.model.result === '1-0' && uc === 'w') || (this.model.result === '0-1' && uc === 'b');
  }

  resultTitle() {
    const r = this.model.result;
    const uc = this.userColor();
    if (r === '1/2-1/2') return 'Draw';
    const winner = r === '1-0' ? 'w' : 'b';
    if (uc === 'w' || uc === 'b') return winner === uc ? 'You won!' : (this.playerNames()[winner] + ' won');
    return (winner === 'w' ? 'White' : 'Black') + ' won';
  }

  resultButtons() { return []; }

  showResult(rec) {
    const r = this.model.result;
    const names = this.playerNames();
    const avatars = this.view.players;
    const p = (c) => {
      const win = (r === '1-0' && c === 'w') || (r === '0-1' && c === 'b');
      return h('div', { class: 'p' + (win ? ' win' : '') }, h('div', { class: 'av', html: (avatars[c] && avatars[c].avatar) || letterAvatar(names[c]) }), h('span', {}, names[c]), this.ratingChangeEl ? this.ratingChangeEl(c) : null);
    };
    const score = r === '1-0' ? '1 - 0' : r === '0-1' ? '0 - 1' : '½ - ½';
    const content = h('div', {},
      h('div', { class: 'result-head' }, h('div', { class: 'big' }, this.resultTitle()), h('div', { class: 'why' }, REASON_TEXT[this.model.reason] || '')),
      h('div', { class: 'result-players' }, p('w'), h('div', { class: 'score' }, score), p('b')),
      h('div', { class: 'foot', style: { justifyContent: 'center' } }, ...this.resultButtons(rec)));
    modal(content);
  }
}

// ---------------------------------------------------------------------------
export class BotGame extends GameController {
  constructor(container, { bot, color = 'w', tc = null, hints = false, takebacks = false }) {
    const uc = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    super(container, { orientation: uc === 'w' ? 'white' : 'black', engine: true });
    this.bot = bot;
    this.uc = uc;
    this.botColor = uc === 'w' ? 'b' : 'w';
    this.opts = { color, tc, hints, takebacks };
    this.assisted = false;
    this.id = History.newId();
    this.botEngine = new Engine();
    this.token = 0;
    this.clock = tc ? new LocalClock(tc.base * 1000, tc.inc * 1000) : null;

    this.paintPlayers();
    // The account and bot rating arrive from the chess server a moment after a fresh page load.
    this.offWelcome = net.on('welcome', () => { if (!this.ended) this.paintPlayers(); });
    if (signedIn()) net.ready();
    this.bubble = h('div', { class: 'bubble' }, Bots.botLine(bot, 'hi'));
    this.view.setSideHead(h('div', { class: 'row', style: { flexWrap: 'nowrap', width: '100%' } }, h('div', { class: 'av', html: avatarSvg(bot.avatar) }), this.bubble));
    this.setActions();
    if (this.clock) this.startClockLoop();
    this.render({ animate: false });
    Sound.play('start');
    if (this.botColor === 'w') this.botTurn();
  }

  destroy() { this.token++; if (this.offWelcome) this.offWelcome(); this.botEngine.terminate(); super.destroy(); }

  // Signed in: show your SahurHub name and bot rating, the way the other side shows the bot's.
  paintPlayers() {
    const acct = signedIn() ? ((net.me && net.me.me) || cachedMe()) : null;
    this.myName = acct && !acct.guest ? (acct.display || acct.name) : 'You';
    const br = acct && acct.ratings && acct.ratings.bot;
    const me = { name: this.myName, rating: br && br.games ? `${br.rating}${br.prov ? '?' : ''}` : null, avatar: letterAvatar(this.myName) };
    const them = { name: this.bot.name, rating: this.bot.rating, avatar: avatarSvg(this.bot.avatar) };
    this.view.setPlayers({ [this.uc]: me, [this.botColor]: them });
  }
  userColor() { return this.uc; }
  allowPremove() { return true; }
  playerNames() { return { [this.uc]: this.myName, [this.botColor]: this.bot.name }; }
  say(text) { if (text) this.bubble.textContent = text; }

  setActions() {
    const btn = (icon, text, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn, html: ICONS[icon] + `<span>${text}</span>` });
    if (this.ended) {
      this.view.setActions([
        btn('chart', 'Game review', () => this.openReview(), 'primary'),
        btn('retry', 'Rematch', () => this.rematch()),
        btn('robot', 'New bot', () => { location.hash = '#/bots'; }),
      ]);
      return;
    }
    this.view.setActions([
      this.opts.hints ? btn('bulb', 'Hint', () => this.hint()) : null,
      this.opts.takebacks ? btn('undo', 'Takeback', () => this.takeback()) : null,
      btn('flag', 'Resign', () => this.resign(), 'danger'),
    ]);
  }

  startClockLoop() {
    let warned = false;
    const tick = () => {
      if (this.dead || !this.clock) return;
      const c = this.clock;
      this.view.setClocks({ show: true, w: c.now('w'), b: c.now('b'), running: c.running });
      if (!this.ended && c.running) {
        if (c.now(c.running) <= 0) this.flag(c.running);
        else if (c.running === this.uc && c.now(this.uc) < 10000 && !warned) { warned = true; Sound.play('lowtime'); }
      }
    };
    tick();
    this.timers.push(setInterval(tick, 100));
  }

  flag(color) {
    if (this.ended) return;
    this.clock.t[color] = 0;
    this.clock.stop();
    const other = color === 'w' ? 'b' : 'w';
    if (this.model.canMate(other)) this.model.finish(other === 'w' ? '1-0' : '0-1', 'timeout');
    else this.model.finish('1/2-1/2', 'timeoutvsmaterial');
    this.render({ animate: false });
    this.gameOver();
  }

  onMoved(m) {
    if (this.clock && !this.model.over()) {
      if (this.model.ply >= 2 || this.clock.running) this.clock.moved(m.color);
      else this.clock.start(m.color === 'w' ? 'b' : 'w');
    }
    this.hintStage = 0;
    if (this.model.over()) return;
    if (this.model.turn() === this.botColor) this.botTurn();
    else if (this.premove) this.tryPremove();
  }

  onEnded() {
    this.token++;
    this.botEngine.stop();
    this.view.setThinking(null);
    if (this.clock) this.clock.stop();
    const r = this.model.result;
    const botWon = (r === '1-0' && this.botColor === 'w') || (r === '0-1' && this.botColor === 'b');
    this.say(Bots.botLine(this.bot, r === '1/2-1/2' ? 'draw' : botWon ? 'win' : 'lose'));
    this.setActions();
  }

  async botTurn() {
    const tok = ++this.token;
    const fen = this.model.fen;
    const ply = this.model.ply;
    this.view.setThinking(this.botColor);
    const timeLeft = this.clock ? this.clock.now(this.botColor) : null;
    const t0 = performance.now();
    const think = Bots.thinkTime(this.bot, ply, timeLeft);
    let uci = null;
    try { uci = await Bots.chooseMove(this.bot, fen, this.model.uciList(), this.botEngine, { timeLeftMs: timeLeft }); } catch (e) { console.warn('bot', e); }
    const wait = think - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    if (tok !== this.token || this.dead || this.ended || this.model.fen !== fen) return;
    this.view.setThinking(null);
    let m = uci ? this.model.move(uci) : null;
    if (!m) { // engine trouble: fall back to any legal move so the game goes on
      const legal = this.model.chess.moves({ verbose: true });
      if (!legal.length) return;
      m = this.model.move(legal[Math.floor(Math.random() * legal.length)].lan);
    }
    this.afterMove(m);
  }

  tryPremove() {
    const p = this.premove;
    this.premove = null;
    this.board.setPremove(null);
    if (!p || this.viewPly !== this.model.ply) return;
    const m = this.model.move({ from: p.from, to: p.to, promotion: p.promo });
    if (m) this.afterMove(m, { premove: true });
  }

  async hint() {
    if (this.ended || this.model.turn() !== this.uc) { toast('Hints work on your turn.'); return; }
    if (this.viewPly !== this.model.ply) this.nav('last');
    this.assisted = true;
    const fen = this.model.fen;
    if (this.hintStage === 1 && this.hintMove) {
      this.board.setAutoShapes([{ from: this.hintMove.slice(0, 2), to: this.hintMove.slice(2, 4), color: 'rgba(80, 190, 105, .85)' }]);
      this.hintStage = 2;
      return;
    }
    const e = await this.analyzer.ensure(fen, 14);
    if (this.dead || this.model.fen !== fen || !e.lines[0] || !e.lines[0].move) return;
    this.hintMove = e.lines[0].move;
    this.hintStage = 1;
    this.board.setHint(this.hintMove.slice(0, 2));
    toast('Hint: move this piece. Press Hint again to see where.');
  }

  takeback() {
    if (this.ended || !this.model.ply) return;
    this.token++;
    this.botEngine.stop();
    this.view.setThinking(null);
    this.premove = null;
    this.board.clearPremove();
    while (this.model.ply > 0) {
      const m = this.model.undo();
      if (m.color === this.uc) break;
    }
    this.labels.length = this.model.ply + 1;
    this.assisted = true;
    this.viewPly = this.model.ply;
    if (this.clock) this.clock.start(this.model.turn());
    this.render({ animate: false });
    if (this.model.turn() === this.botColor) this.botTurn();
  }

  async resign() {
    if (this.ended) return;
    if (!(await confirmBox('Resign?', `Give the game to ${this.bot.name}?`, 'Resign'))) return;
    if (this.ended) return;
    this.model.finish(this.uc === 'w' ? '0-1' : '1-0', 'resign');
    this.render({ animate: false });
    this.gameOver();
  }

  // Signed-in players: send the finished game to the server for the bot rating (no hints or takebacks used).
  submitBotRating() {
    if (!signedIn() || this.assisted || !this.model.result) return;
    const o = this.opts;
    const off = net.on('botgame', (m) => {
      if (m.localId !== this.id) return;
      off();
      if (!m.ok) return;
      this.botDiff = m;
      const el = document.querySelector('.result-players .rdiff-slot');
      if (el) el.replaceWith(this.ratingChangeEl(this.uc));
      else toast(`Bot rating ${m.rating}${m.prov ? '?' : ''} (${m.diff > 0 ? '+' : ''}${m.diff})`);
    });
    net.send({ t: 'botgame', localId: this.id, bot: this.bot.id, color: this.uc, tc: o.tc ? `${o.tc.base / 60}+${o.tc.inc}` : null, moves: this.model.uciList(), result: this.model.result, reason: this.model.reason, assisted: this.assisted });
  }

  ratingChangeEl(c) {
    if (c !== this.uc) return null;
    const d = this.botDiff;
    if (!d) return h('span', { class: 'rdiff-slot' });
    return h('span', { class: 'rdiff ' + (d.diff > 0 ? 'up' : d.diff < 0 ? 'down' : '') }, `${d.rating}${d.prov ? '?' : ''} (${d.diff > 0 ? '+' : ''}${d.diff})`);
  }

  saveRecord() {
    this.submitBotRating();
    const names = this.playerNames();
    return History.saveGame({
      id: this.id, t: Date.now(), mode: 'bot', botId: this.bot.id,
      white: { name: names.w, rating: this.botColor === 'w' ? this.bot.rating : null, bot: this.botColor === 'w' ? this.bot.id : null },
      black: { name: names.b, rating: this.botColor === 'b' ? this.bot.rating : null, bot: this.botColor === 'b' ? this.bot.id : null },
      userColor: this.uc, result: this.model.result, reason: this.model.reason, assisted: this.assisted,
      tc: this.opts.tc, pgn: this.model.pgn({ White: names.w, Black: names.b, Event: `Sahur Chess vs ${this.bot.name}` }),
    });
  }

  resultButtons(rec) {
    return [
      h('button', { class: 'btn primary', onclick: () => { closeModal(); this.openReview(); }, html: ICONS.chart + '<span>Game review</span>' }),
      h('button', { class: 'btn', onclick: () => { closeModal(); this.rematch(); }, html: ICONS.retry + '<span>Rematch</span>' }),
      h('button', { class: 'btn', onclick: () => { closeModal(); location.hash = '#/bots'; } }, 'New bot'),
    ];
  }

  openReview() { location.hash = '#/review/' + this.id; }

  rematch() {
    const o = this.opts;
    const color = o.color === 'random' ? 'random' : (this.uc === 'w' ? 'b' : 'w');
    const q = new URLSearchParams({ bot: this.bot.id, color, tc: o.tc ? `${o.tc.base / 60}+${o.tc.inc}` : 'none', hints: o.hints ? 1 : 0, tb: o.takebacks ? 1 : 0, n: Date.now() });
    location.hash = '#/play/bot?' + q;
  }
}

// ---------------------------------------------------------------------------
export class LocalGame extends GameController {
  constructor(container, { tc = null, autoFlip = false } = {}) {
    super(container, { orientation: 'white', engine: true });
    this.id = History.newId();
    this.autoFlip = autoFlip;
    this.tc = tc;
    this.clock = tc ? new LocalClock(tc.base * 1000, tc.inc * 1000) : null;
    this.view.setPlayers({ w: { name: 'White', avatar: letterAvatar('W') }, b: { name: 'Black', avatar: letterAvatar('B') } });
    this.view.setSideHead(h('div', { class: 'muted' }, 'Pass and play: take turns on this device.'));
    this.setActions();
    if (this.clock) BotGame.prototype.startClockLoop.call(this);
    this.render({ animate: false });
    Sound.play('start');
  }
  userColor() { return 'both'; }
  playerNames() { return { w: 'White', b: 'Black' }; }

  flag(color) { BotGame.prototype.flag.call(this, color); }

  setActions() {
    const btn = (icon, text, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn, html: ICONS[icon] + `<span>${text}</span>` });
    if (this.ended) {
      this.view.setActions([
        btn('chart', 'Game review', () => { location.hash = '#/review/' + this.id; }, 'primary'),
        btn('plus', 'New game', () => { location.hash = '#/play/local?n=' + Date.now(); }),
      ]);
      return;
    }
    this.view.setActions([
      btn('undo', 'Undo', () => this.undo()),
      btn('half', 'Draw', () => this.drawAgreed()),
      btn('flag', 'Resign', () => this.resign(), 'danger'),
    ]);
  }

  onMoved(m) {
    if (this.clock && !this.model.over()) {
      if (this.model.ply >= 2 || this.clock.running) this.clock.moved(m.color);
      else this.clock.start(m.color === 'w' ? 'b' : 'w');
    }
    if (this.autoFlip && !this.model.over()) {
      this.timers.push(setTimeout(() => { if (!this.dead) this.view.setOrientation(this.model.turn() === 'w' ? 'white' : 'black'); }, 350));
    }
  }
  onEnded() { if (this.clock) this.clock.stop(); this.setActions(); }

  undo() {
    if (this.ended || !this.model.ply) return;
    this.model.undo();
    this.labels.length = this.model.ply + 1;
    this.viewPly = this.model.ply;
    if (this.clock) this.clock.start(this.model.turn());
    this.render({ animate: false });
  }
  async drawAgreed() {
    if (this.ended) return;
    if (!(await confirmBox('Draw?', 'Do both players agree to a draw?', 'Agree draw'))) return;
    this.model.finish('1/2-1/2', 'agreement');
    this.render({ animate: false });
    this.gameOver();
  }
  async resign() {
    if (this.ended) return;
    const side = this.model.turn() === 'w' ? 'White' : 'Black';
    if (!(await confirmBox('Resign?', `${side} resigns?`, 'Resign'))) return;
    this.model.finish(this.model.turn() === 'w' ? '0-1' : '1-0', 'resign');
    this.render({ animate: false });
    this.gameOver();
  }
  saveRecord() {
    return History.saveGame({
      id: this.id, t: Date.now(), mode: 'local',
      white: { name: 'White' }, black: { name: 'Black' }, userColor: null,
      result: this.model.result, reason: this.model.reason, tc: this.tc,
      pgn: this.model.pgn({ White: 'White', Black: 'Black', Event: 'Sahur Chess pass and play' }),
    });
  }
  resultButtons() {
    return [
      h('button', { class: 'btn primary', onclick: () => { closeModal(); location.hash = '#/review/' + this.id; }, html: ICONS.chart + '<span>Game review</span>' }),
      h('button', { class: 'btn', onclick: () => { closeModal(); location.hash = '#/play/local?n=' + Date.now(); } }, 'New game'),
    ];
  }
}
