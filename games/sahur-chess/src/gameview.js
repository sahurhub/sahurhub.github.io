// The game screen layout: player bars with clocks and captured pieces, the board with the eval bar,
// and the side panel (opening name, move list, navigation, actions).
import { Board } from './board.js';
import * as S from './settings.js';
import { h, ICONS, fmtClock } from './ui.js';
import { materialInfo } from '../shared/model.js';
import { scoreText, winWhite } from '../shared/evalutil.js';
import { labelIcon } from './labels.js';

const FIG = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞' };

// A move in the list: optional piece symbol + the rest of the SAN, kept together.
export function sanEl(san, fig = S.get('figurines')) {
  const el = h('span', { class: 'san' });
  if (fig && FIG[san[0]]) {
    el.append(h('span', { class: 'fig' }, FIG[san[0]] + '︎'), san.slice(1));
  } else el.append(san);
  return el;
}

export class GameView {
  constructor(container, { orientation = 'white', evalBar = true, onNav } = {}) {
    this.container = container;
    this.onNav = onNav || (() => {});
    this.evalShown = evalBar;
    this.players = {};
    this.clockEls = {};

    const boardEl = h('div');
    this.evalEl = h('div', { class: 'evalbar' + (evalBar ? '' : ' hidden') },
      h('div', { class: 'fill', style: { height: '50%' } }),
      h('div', { class: 'num bottom' }, '0.0'));
    this.topBar = this._playerBar('top');
    this.bottomBar = this._playerBar('bottom');
    this.boardRow = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'nowrap', alignItems: 'stretch' } }, this.evalEl, h('div', { class: 'board-wrap', style: { width: 'var(--board-size)' } }, boardEl));
    const left = h('div', { class: 'board-col' }, this.topBar.el, this.boardRow, this.bottomBar.el);

    this.sideHead = h('div', { class: 'side-head', style: { display: 'none' } });
    this.openingEl = h('div', { class: 'opening' }, h('span', { class: 'faint' }, 'Starting position'));
    this.movesEl = h('div', { class: 'moves', role: 'list' });
    this.msgEl = h('div', { class: 'game-msg' });
    const navBtn = (icon, act, title) => h('button', { class: 'btn small', title, 'aria-label': title, html: ICONS[icon], onclick: () => this.onNav(act) });
    this.navEl = h('div', { class: 'side-nav' },
      navBtn('first', 'first', 'First move'), navBtn('prev', 'prev', 'Previous move'),
      navBtn('next', 'next', 'Next move'), navBtn('last', 'last', 'Latest move'),
      navBtn('flip', 'flip', 'Flip board'));
    this.actionsEl = h('div', { class: 'side-actions' });
    this.extraEl = h('div', { class: 'side-extra' });
    this.chatEl = h('div', { class: 'side-chat' }); // the players' chat in online games (chat.js)
    this.side = h('aside', { class: 'side' }, this.sideHead, this.openingEl, this.extraEl, this.movesEl, this.msgEl, this.navEl, this.actionsEl, this.chatEl);

    this.root = h('div', { class: 'game' }, left, this.side);
    container.append(this.root);
    this.board = new Board(boardEl, { orientation });
    this._applyOrientationToBars();

    this._onResize = () => this.layout();
    window.addEventListener('resize', this._onResize);
    this._onKey = (e) => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); this.onNav('prev'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.onNav('next'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.onNav('first'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.onNav('last'); }
      else if (e.key === 'f' && !e.ctrlKey && !e.metaKey) this.onNav('flip');
    };
    document.addEventListener('keydown', this._onKey);
    this.layout();
  }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('keydown', this._onKey);
    this.board.destroy();
    this.root.remove();
  }

  layout() {
    const narrow = window.innerWidth <= 860;
    const evalW = this.evalShown ? (narrow ? 22 : 30) : 0;
    let size;
    if (narrow) {
      size = Math.min(window.innerWidth - 12 - evalW, 760);
    } else {
      const availH = window.innerHeight - 56 - 28 - 2 * 44 - 16;
      const availW = window.innerWidth - 380 - 20 - 32 - evalW;
      size = Math.max(280, Math.min(availH, availW, 920));
    }
    size = Math.floor(size / 8) * 8;
    this.root.style.setProperty('--board-size', size + 'px');
    this.board.root.style.setProperty('--board-size', size + 'px');
    this.evalEl.style.height = size + 'px';
    this.evalEl.style.display = this.evalShown ? '' : 'none';
    const pad = this.evalShown ? evalW + 'px' : '0';
    this.topBar.el.style.paddingLeft = pad;
    this.bottomBar.el.style.paddingLeft = pad;
    this.root.querySelector('.board-col').style.width = (size + evalW) + 'px';
    if (!narrow) this.side.style.setProperty('--side-h', (size + 2 * 44 + 16) + 'px');
  }

  // ---------- players ----------
  _playerBar(pos) {
    const av = h('div', { class: 'av' });
    const name = h('div', { class: 'name' });
    const caps = h('div', { class: 'caps' });
    const status = h('span', { class: 'thinking', style: { display: 'none' } }, 'thinking');
    const clock = h('div', { class: 'clock hidden' }, '0:00');
    const el = h('div', { class: 'player ' + pos }, av, h('div', { class: 'who' }, h('div', { class: 'row', style: { gap: '8px', flexWrap: 'nowrap' } }, name, status), caps), clock);
    return { el, av, name, caps, status, clock };
  }

  // players: { w: { name, rating, avatar(svg string), title }, b: {...} }
  setPlayers(players) {
    this.players = players;
    this._fillBars();
  }
  _barFor(color) {
    const bottomColor = this.board.orientation === 'white' ? 'w' : 'b';
    return color === bottomColor ? this.bottomBar : this.topBar;
  }
  _applyOrientationToBars() { this._fillBars(); }
  _fillBars() {
    for (const c of ['w', 'b']) {
      const p = this.players[c];
      const bar = this._barFor(c);
      bar.color = c;
      if (!p) continue;
      bar.av.innerHTML = p.avatar || '';
      bar.name.innerHTML = '';
      bar.name.append(p.name || (c === 'w' ? 'White' : 'Black'));
      if (p.rating) bar.name.append(h('span', { class: 'rt' }, `(${p.rating})`));
    }
    if (this._lastFen) this.setCaptured(this._lastFen);
    if (this._clocks) this.setClocks(this._clocks);
  }
  flip() {
    this.board.flip();
    this.evalEl.classList.toggle('flipped', this.board.orientation === 'black');
    this._fillBars();
    if (this._lastEval !== undefined) this.setEval(this._lastEval);
  }
  setOrientation(o) {
    this.board.setOrientation(o);
    this.evalEl.classList.toggle('flipped', o === 'black');
    this._fillBars();
  }

  setThinking(color) {
    for (const bar of [this.topBar, this.bottomBar]) bar.status.style.display = bar.color === color ? '' : 'none';
  }

  setCaptured(fen, startFen = this._startFen) {
    this._lastFen = fen;
    this._startFen = startFen;
    const info = materialInfo(fen, startFen);
    for (const c of ['w', 'b']) {
      const bar = this._barFor(c);
      bar.caps.innerHTML = '';
      let prev = null;
      for (const code of info.captured[c]) {
        if (prev && prev !== code[1]) bar.caps.append(h('span', { class: 'gap' }));
        bar.caps.append(h('img', { src: S.pieceUrl(code), alt: '' }));
        prev = code[1];
      }
      const adv = c === 'w' ? info.diff : -info.diff;
      if (adv > 0) bar.caps.append(h('span', { class: 'adv' }, '+' + adv));
    }
  }

  // clocks: { w: ms, b: ms, running: 'w'|'b'|null, show: true, low: ms threshold }
  setClocks(clocks) {
    this._clocks = clocks;
    for (const c of ['w', 'b']) {
      const el = this._barFor(c).clock;
      el.classList.toggle('hidden', !clocks.show);
      if (!clocks.show) continue;
      el.textContent = fmtClock(clocks[c]);
      el.classList.toggle('run', clocks.running === c);
      el.classList.toggle('low', clocks[c] < (clocks.low || 20000));
    }
  }

  // ---------- side panel ----------
  setSideHead(content) {
    this.sideHead.innerHTML = '';
    if (content) { this.sideHead.append(content); this.sideHead.style.display = ''; }
    else this.sideHead.style.display = 'none';
  }
  setOpening(full) {
    this.openingEl.innerHTML = '';
    if (!full) { this.openingEl.append(h('span', { class: 'faint' }, 'Starting position')); return; }
    const i = full.indexOf(' ');
    this.openingEl.append(h('span', { class: 'tag' }, full.slice(0, i)), h('b', {}, full.slice(i + 1)));
  }
  setActions(buttons) {
    this.actionsEl.innerHTML = '';
    buttons.filter(Boolean).forEach((b) => this.actionsEl.append(b));
  }
  setChat(content) {
    this.chatEl.innerHTML = '';
    if (content) this.chatEl.append(content);
  }
  showMessage(content) {
    this.msgEl.innerHTML = '';
    if (!content) { this.msgEl.classList.remove('show'); return; }
    this.msgEl.append(content);
    this.msgEl.classList.add('show');
  }

  // moves: model.moves; labels: array indexed by ply (1-based) of label keys; current: ply shown
  setMoves(moves, { labels = [], current = moves.length, result = null } = {}) {
    const el = this.movesEl;
    el.innerHTML = '';
    const fig = S.get('figurines');
    let row = null;
    moves.forEach((m, i) => {
      const ply = i + 1;
      if (m.color === 'w' || !row) {
        const num = Math.floor(i / 2) + 1;
        row = h('div', { class: 'mrow', role: 'listitem' }, h('span', { class: 'mn' }, num + '.'));
        if (m.color === 'b') row.append(h('span', { class: 'mv', style: { cursor: 'default' } }, '...'));
        el.append(row);
      }
      const cell = h('span', { class: 'mv' + (ply === current ? ' on' : ''), 'data-ply': ply, onclick: () => this.onNav(ply) });
      if (labels[ply]) cell.append(h('span', { class: 'lab', html: labelIcon(labels[ply]), title: labels[ply] }));
      cell.append(sanEl(m.san, fig));
      row.append(cell);
    });
    if (result) el.append(h('div', { class: 'result' }, result.replace('1/2-1/2', '½-½')));
    this.scrollToCurrent(current === moves.length);
  }
  // Keep the shown move in view in the move list (call again after the panel layout changes).
  scrollToCurrent(atEnd = false) {
    const el = this.movesEl;
    if (!el.clientHeight) return;
    const on = el.querySelector('.mv.on');
    if (on) {
      const top = on.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
    } else if (atEnd) el.scrollTop = el.scrollHeight;
  }

  // ---------- eval bar ----------
  setEvalVisible(on) {
    this.evalShown = on;
    this.evalEl.classList.toggle('hidden', !on);
    this.layout();
  }
  setEval(score) {
    this._lastEval = score;
    const fill = this.evalEl.querySelector('.fill');
    const num = this.evalEl.querySelector('.num');
    if (!score) { fill.style.height = '50%'; num.textContent = ''; return; }
    const w = winWhite(score);
    fill.style.height = w + '%';
    const flipped = this.board.orientation === 'black';
    this.evalEl.classList.toggle('flipped', flipped);
    const whiteAhead = w >= 50;
    num.textContent = scoreText(score).replace('+', '');
    // number sits on the side that is ahead
    const bottomIsWhite = !flipped;
    const atBottom = whiteAhead === bottomIsWhite;
    num.className = 'num ' + (atBottom ? 'bottom' : 'top');
    num.style.color = whiteAhead ? '#2a2533' : '#f2efe8';
  }
}
