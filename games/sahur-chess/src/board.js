// The chess board: drawing, drag or click to move, legal-move dots, highlights, premoves,
// right-click arrows and squares, promotion picker, move-label badges and engine arrows.
import * as S from './settings.js';

const FILES = 'abcdefgh';

export function parseFen(fen) {
  const map = new Map();
  const rows = fen.split(' ')[0].split('/');
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') { f += +ch; continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      map.set(FILES[f] + (8 - r), color + ch.toUpperCase());
      f++;
    }
  }
  return map;
}

function sqXY(sq, orient) {
  const f = sq.charCodeAt(0) - 97;
  const r = sq.charCodeAt(1) - 49;
  return orient === 'white' ? [f, 7 - r] : [7 - f, r];
}
function xySq(x, y, orient) {
  return orient === 'white' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
}
function dist(a, b) {
  return Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a.charCodeAt(1) - b.charCodeAt(1)));
}
const pct = (n) => (n * 100) + '%';

const SHAPE_COLORS = {
  y: 'rgba(244, 170, 40, .86)',
  g: 'rgba(80, 190, 105, .86)',
  b: 'rgba(80, 135, 235, .86)',
  r: 'rgba(230, 70, 60, .86)',
};

export class Board {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.orientation = opts.orientation || 'white';
    this.position = new Map();
    this.pieces = new Map(); // square -> { el, code }
    this.turn = 'w';
    this.movable = null;     // 'w' | 'b' | 'both' | null
    this.dests = new Map();  // legal moves for the side to move: square -> [squares]
    this.premoveOn = false;
    this.premove = null;     // { from, to, promo }
    this.lastMove = null;
    this.check = null;
    this.selected = null;
    this.userShapes = [];    // { from, to, color } (to === from means a square highlight)
    this.autoShapes = [];    // engine/review arrows: { from, to, color, width }
    this.marks = [];         // { sq, svg, pop }
    this.hintSq = null;
    this._drag = null;
    this._right = null;
    this._promo = null;

    root.classList.add('cb');
    root.innerHTML = '';
    const layer = (cls) => { const d = document.createElement('div'); d.className = 'cb-layer ' + cls; root.append(d); return d; };
    this.bgEl = document.createElement('div'); this.bgEl.className = 'cb-bg'; root.append(this.bgEl);
    this.hlEl = layer('cb-hl');
    this.coordEl = layer('cb-coords');
    this.piecesEl = layer('cb-pieces');
    this.dotsEl = layer('cb-dots');
    this.hoverEl = document.createElement('div'); this.hoverEl.className = 'cb-sq hover'; this.hoverEl.style.display = 'none';
    this.dotsEl.append(this.hoverEl);
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'cb-arrows');
    this.svg.setAttribute('viewBox', '0 0 800 800');
    root.append(this.svg);
    this.marksEl = layer('cb-marks');

    this._onDown = (e) => this._down(e);
    this._onMove = (e) => this._move(e);
    this._onUp = (e) => this._up(e);
    root.addEventListener('pointerdown', this._onDown);
    root.addEventListener('pointermove', this._onMove);
    root.addEventListener('pointerup', this._onUp);
    root.addEventListener('pointercancel', this._onUp);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    this._unsub = S.onChange((k) => {
      if (k === 'pieces') this._repaintPieces();
      if (k === 'showCoords') this._drawCoords();
      if (k === 'showDots') this._drawDots();
    });
    this._drawCoords();
    if (opts.fen) this.setPosition(opts.fen, { animate: false });
  }

  destroy() {
    this._unsub && this._unsub();
    this.root.removeEventListener('pointerdown', this._onDown);
    this.root.innerHTML = '';
  }

  // ---------- public API ----------
  setPosition(fen, { lastMove = null, check = null, animate = true } = {}) {
    const next = parseFen(fen);
    this.turn = fen.split(' ')[1] || 'w';
    this.lastMove = lastMove;
    this.check = check;
    this._applyPieces(next, animate && S.animMs() > 0);
    this.position = next;
    if (this.selected && !next.has(this.selected)) this.selected = null;
    this._drawHL();
    this._drawDots();
  }

  setInteractive({ movable = null, dests = new Map(), premove = false } = {}) {
    this.movable = movable;
    if (!movable && this._cursor) { this._cursor = ''; this.root.style.cursor = ''; }
    this.dests = dests || new Map();
    this.premoveOn = premove && S.get('premoves');
    if (this.selected) {
      const code = this.position.get(this.selected);
      if (!code || !this._canPick(code)) this.selected = null;
    }
    this._drawHL();
    this._drawDots();
  }

  setOrientation(o) {
    if (o === this.orientation) return;
    this.orientation = o;
    for (const [sq, p] of this.pieces) { p.el.classList.add('noanim'); this._place(p.el, sq); }
    void this.root.offsetWidth;
    for (const p of this.pieces.values()) p.el.classList.remove('noanim');
    this._drawCoords();
    this._drawHL();
    this._drawDots();
    this._drawShapes();
    this._drawMarks();
  }
  flip() { this.setOrientation(this.orientation === 'white' ? 'black' : 'white'); }

  setPremove(p) { this.premove = p; this._drawHL(); }
  clearPremove() {
    if (!this.premove) return;
    this.premove = null;
    this._drawHL();
    this.opts.onPremoveCancel && this.opts.onPremoveCancel();
  }

  setAutoShapes(shapes) { this.autoShapes = shapes || []; this._drawShapes(); }
  clearUserShapes() { if (this.userShapes.length) { this.userShapes = []; this._drawShapes(); this._drawHL(); } }
  setMarks(marks) { this.marks = marks || []; this._drawMarks(); }
  setHint(sq) { this.hintSq = sq; this._drawHL(); }
  select(sq) { this._select(sq); }

  // ---------- pieces ----------
  _place(el, sq) {
    const [x, y] = sqXY(sq, this.orientation);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }
  _newPiece(code, sq) {
    const el = document.createElement('div');
    el.className = 'cb-piece noanim';
    el.style.backgroundImage = `url("${S.pieceUrl(code)}")`;
    this._place(el, sq);
    this.piecesEl.append(el);
    requestAnimationFrame(() => el.classList.remove('noanim'));
    return el;
  }
  _repaintPieces() {
    for (const p of this.pieces.values()) p.el.style.backgroundImage = `url("${S.pieceUrl(p.code)}")`;
  }
  _applyPieces(next, animate) {
    const keep = new Map();
    const spare = [];
    for (const [sq, p] of this.pieces) {
      if (next.get(sq) === p.code && !(this._drag && this._drag.sq === sq && this._drag.moved)) keep.set(sq, p);
      else spare.push([sq, p]);
    }
    const missing = [];
    for (const [sq, code] of next) if (!keep.has(sq)) missing.push([sq, code]);
    for (const [sq, code] of missing) {
      let best = -1; let bestD = 99;
      spare.forEach(([osq, p], i) => {
        if (p && p.code === code) { const d = dist(osq, sq); if (d < bestD) { bestD = d; best = i; } }
      });
      if (best >= 0) {
        const p = spare[best][1];
        spare[best][1] = null;
        p.el.classList.remove('drag');
        if (!animate) p.el.classList.add('noanim');
        this._place(p.el, sq);
        if (!animate) requestAnimationFrame(() => p.el.classList.remove('noanim'));
        keep.set(sq, p);
      } else {
        keep.set(sq, { el: this._newPiece(code, sq), code });
      }
    }
    for (const [, p] of spare) {
      if (!p) continue;
      if (animate) { p.el.classList.add('fade'); setTimeout(() => p.el.remove(), 200); } else p.el.remove();
    }
    this.pieces = keep;
  }

  // ---------- drawing ----------
  _sqStyle(sq) {
    const [x, y] = sqXY(sq, this.orientation);
    return `left:${pct(x / 8)};top:${pct(y / 8)}`;
  }
  _drawCoords() {
    const show = S.get('showCoords');
    let html = '';
    if (show) {
      for (let y = 0; y < 8; y++) {
        const sq = xySq(0, y, this.orientation);
        const light = (0 + y) % 2 === 0;
        html += `<div class="cb-sq" style="left:0;top:${pct(y / 8)}"><span class="cb-coord rank ${light ? 'on-light' : 'on-dark'}">${sq[1]}</span></div>`;
      }
      for (let x = 0; x < 8; x++) {
        const sq = xySq(x, 7, this.orientation);
        const light = (x + 7) % 2 === 0;
        html += `<div class="cb-sq" style="left:${pct(x / 8)};top:${pct(7 / 8)}"><span class="cb-coord file ${light ? 'on-light' : 'on-dark'}">${sq[0]}</span></div>`;
      }
    }
    this.coordEl.innerHTML = html;
  }
  _drawHL() {
    let html = '';
    const add = (sq, cls) => { html += `<div class="cb-sq ${cls}" style="${this._sqStyle(sq)}"></div>`; };
    if (this.lastMove) { add(this.lastMove[0], 'last'); add(this.lastMove[1], 'last'); }
    if (this.premove) { add(this.premove.from, 'pre'); add(this.premove.to, 'pre'); }
    if (this.selected) add(this.selected, 'sel');
    if (this.check) add(this.check, 'check');
    for (const s of this.userShapes) if (s.from === s.to) add(s.from, 'user ' + s.color);
    if (this.hintSq) add(this.hintSq, 'hint');
    this.hlEl.innerHTML = html;
  }
  _drawDots() {
    const keepHover = this.hoverEl;
    this.dotsEl.innerHTML = '';
    this.dotsEl.append(keepHover);
    if (!this.selected || !S.get('showDots')) return;
    const code = this.position.get(this.selected);
    if (!code) return;
    const pre = code[0] !== this.turn;
    const frag = document.createDocumentFragment();
    for (const to of this._destsFor(this.selected)) {
      const d = document.createElement('div');
      const occupied = this.position.has(to);
      d.className = 'cb-dot' + (occupied ? ' cap' : '') + (pre ? ' pre' : '');
      d.setAttribute('style', this._sqStyle(to));
      frag.append(d);
    }
    this.dotsEl.append(frag);
  }
  _arrowSvg(from, to, color, width = 1, opacity = 1) {
    const [x1, y1] = sqXY(from, this.orientation);
    const [x2, y2] = sqXY(to, this.orientation);
    const c1 = [x1 * 100 + 50, y1 * 100 + 50];
    const c2 = [x2 * 100 + 50, y2 * 100 + 50];
    const w = 16 * width; const hw = 40 * width; const hl = 36 * width;
    const dx = x2 - x1; const dy = y2 - y1;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    let corner = null;
    if (knight) corner = Math.abs(dx) > Math.abs(dy) ? [c2[0], c1[1]] : [c1[0], c2[1]];
    const from2 = corner || c1;
    let ux = c2[0] - from2[0]; let uy = c2[1] - from2[1];
    const len = Math.hypot(ux, uy) || 1; ux /= len; uy /= len;
    const nx = -uy; const ny = ux;
    const tip = [c2[0] - ux * 8, c2[1] - uy * 8];
    const base = [tip[0] - ux * hl, tip[1] - uy * hl];
    let start = c1;
    { // start a little off the centre so the piece stays visible
      const sx = (corner ? corner[0] : c2[0]) - c1[0]; const sy = (corner ? corner[1] : c2[1]) - c1[1];
      const sl = Math.hypot(sx, sy) || 1;
      start = [c1[0] + (sx / sl) * 22, c1[1] + (sy / sl) * 22];
    }
    const head = `<polygon points="${tip[0]},${tip[1]} ${base[0] + nx * hw / 2},${base[1] + ny * hw / 2} ${base[0] - nx * hw / 2},${base[1] - ny * hw / 2}" fill="${color}" opacity="${opacity}"/>`;
    const pts = corner ? `${start[0]},${start[1]} ${corner[0]},${corner[1]} ${base[0]},${base[1]}` : `${start[0]},${start[1]} ${base[0]},${base[1]}`;
    const shaft = `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="miter" stroke-linecap="butt" opacity="${opacity}"/>`;
    return shaft + head;
  }
  _drawShapes() {
    let html = '';
    for (const s of this.autoShapes) if (s.from !== s.to) html += this._arrowSvg(s.from, s.to, s.color || SHAPE_COLORS.g, s.width || 1, s.opacity || 0.9);
    for (const s of this.userShapes) if (s.from !== s.to) html += this._arrowSvg(s.from, s.to, SHAPE_COLORS[s.color] || SHAPE_COLORS.y);
    if (this._right && this._right.cur && this._right.cur !== this._right.sq) {
      html += this._arrowSvg(this._right.sq, this._right.cur, SHAPE_COLORS[this._right.color], 1, 0.6);
    }
    this.svg.innerHTML = html;
  }
  _drawMarks() {
    let html = '';
    for (const m of this.marks) {
      html += `<div class="cb-mark" style="${this._sqStyle(m.sq)}"><div class="lab${m.pop ? ' pop' : ''}">${m.svg}</div></div>`;
    }
    this.marksEl.innerHTML = html;
    this.marks.forEach((m) => { m.pop = false; });
  }

  // ---------- interaction ----------
  _sqAt(e) {
    const r = this.root.getBoundingClientRect();
    const x = Math.min(7, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * 8)));
    const y = Math.min(7, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * 8)));
    return xySq(x, y, this.orientation);
  }
  _canPick(code) {
    if (!this.movable) return false;
    const c = code[0];
    if (this.movable === 'both') return c === this.turn;
    if (c !== this.movable) return false;
    return c === this.turn || this.premoveOn;
  }
  _destsFor(from) {
    const code = this.position.get(from);
    if (!code) return [];
    if (code[0] === this.turn) return this.dests.get(from) || [];
    if (this.premoveOn && this.movable === code[0]) return premoveDests(this.position, from, code);
    return [];
  }
  _select(sq) {
    this.selected = sq;
    this._drawHL();
    this._drawDots();
  }
  _down(e) {
    if (this._promo) return;
    const sq = this._sqAt(e);
    if (e.button === 2) {
      e.preventDefault();
      if (this.premove) this.clearPremove();
      if (this.selected) this._select(null);
      const color = e.shiftKey ? 'g' : (e.ctrlKey || e.metaKey) ? 'b' : e.altKey ? 'r' : 'y';
      this._right = { sq, cur: sq, color };
      try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      return;
    }
    if (e.button !== 0) return;
    if (this.userShapes.length) { this.userShapes = []; this._drawShapes(); this._drawHL(); }
    const code = this.position.get(sq);
    if (this.selected && sq !== this.selected && this._destsFor(this.selected).includes(sq)) {
      this._attempt(this.selected, sq, false);
      return;
    }
    if (code && this._canPick(code)) {
      const wasSelected = this.selected === sq;
      this._select(sq);
      const p = this.pieces.get(sq);
      this._drag = { sq, x0: e.clientX, y0: e.clientY, el: p && p.el, moved: false, wasSelected, id: e.pointerId };
      this.root.classList.add('grabbing');
      try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      return;
    }
    if (this.premove && !code) this.clearPremove();
    this._select(null);
  }
  _move(e) {
    if (this._right) {
      const sq = this._sqAt(e);
      if (sq !== this._right.cur) { this._right.cur = sq; this._drawShapes(); }
      return;
    }
    const d = this._drag;
    if (!d) { this._hoverCursor(e); return; }
    if (!d.el) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
      d.moved = true;
      d.el.classList.add('drag');
    }
    const r = this.root.getBoundingClientRect();
    const size = r.width / 8;
    d.el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`;
    const sq = this._sqAt(e);
    if (sq !== d.hover) {
      d.hover = sq;
      this.hoverEl.setAttribute('style', this._sqStyle(sq));
      this.hoverEl.style.display = this._destsFor(d.sq).includes(sq) ? '' : 'none';
    }
  }
  _up(e) {
    if (this._right) {
      const r = this._right;
      this._right = null;
      const end = this._sqAt(e);
      const i = this.userShapes.findIndex((s) => s.from === r.sq && s.to === end);
      if (i >= 0) this.userShapes.splice(i, 1);
      else this.userShapes.push({ from: r.sq, to: end, color: r.color });
      this._drawShapes();
      this._drawHL();
      return;
    }
    const d = this._drag;
    if (!d) return;
    this._drag = null;
    this.root.classList.remove('grabbing');
    this.hoverEl.style.display = 'none';
    if (d.moved) {
      const to = this._sqAt(e);
      if (to !== d.sq && this._destsFor(d.sq).includes(to)) {
        this._attempt(d.sq, to, true);
      } else {
        this._snapBack(d.sq, d.el);
      }
    } else if (d.wasSelected) {
      this._select(null);
    }
  }
  // Open hand over pieces you can pick up, pointing hand over squares the selected piece can go to.
  _hoverCursor(e) {
    let cur = '';
    if (this.movable && !this._promo && e.pointerType !== 'touch') {
      const sq = this._sqAt(e);
      const code = this.position.get(sq);
      if (code && this._canPick(code)) cur = 'grab';
      else if (this.selected && this._destsFor(this.selected).includes(sq)) cur = 'pointer';
    }
    if (this._cursor !== cur) { this._cursor = cur; this.root.style.cursor = cur; }
  }
  _snapBack(sq, el) {
    if (!el) return;
    el.classList.remove('drag');
    el.classList.add('noanim');
    this._place(el, sq);
    requestAnimationFrame(() => el.classList.remove('noanim'));
  }
  async _attempt(from, to, viaDrag) {
    const code = this.position.get(from);
    if (!code) return;
    const isPremove = this.movable !== 'both' && code[0] !== this.turn;
    let promo;
    const lastRank = code[0] === 'w' ? '8' : '1';
    if (code[1] === 'P' && to[1] === lastRank) {
      if (isPremove || S.get('autoQueen')) promo = 'q';
      else {
        const p = this.pieces.get(from);
        if (viaDrag && p) { p.el.classList.remove('drag'); p.el.classList.add('noanim'); this._place(p.el, to); }
        promo = await this.choosePromotion(to, code[0]);
        if (!promo) { if (p) this._snapBack(from, p.el); this._select(null); return; }
      }
    }
    this._select(null);
    if (isPremove) {
      const p = this.pieces.get(from);
      if (viaDrag && p) this._snapBack(from, p.el);
      this.setPremove({ from, to, promo });
      this.opts.onPremove && this.opts.onPremove(from, to, promo);
      return;
    }
    const ok = this.opts.onMove ? this.opts.onMove(from, to, promo, { drag: viaDrag }) : false;
    if (ok === false) {
      const p = this.pieces.get(from);
      if (p) this._snapBack(from, p.el);
    }
  }

  choosePromotion(sq, color) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'cb-promo';
      const [x, y] = sqXY(sq, this.orientation);
      const down = y === 0;
      ['Q', 'N', 'R', 'B'].forEach((p, i) => {
        const o = document.createElement('div');
        o.className = 'opt';
        o.style.left = pct(x / 8);
        o.style.top = pct((down ? y + i : y - i) / 8);
        o.style.backgroundImage = `url("${S.pieceUrl(color + p)}")`;
        o.title = { Q: 'Queen', N: 'Knight', R: 'Rook', B: 'Bishop' }[p];
        o.addEventListener('pointerdown', (e) => { e.stopPropagation(); finish(p.toLowerCase()); });
        wrap.append(o);
      });
      wrap.addEventListener('pointerdown', (e) => { e.stopPropagation(); finish(null); });
      const finish = (v) => { wrap.remove(); this._promo = null; resolve(v); };
      this._promo = wrap;
      this.root.append(wrap);
    });
  }
}

// Squares a piece could move to later (for premoves): own pieces block, enemy pieces don't.
export function premoveDests(position, from, code) {
  const color = code[0]; const type = code[1];
  const f = from.charCodeAt(0) - 97; const r = from.charCodeAt(1) - 49;
  const out = [];
  const at = (ff, rr) => position.get(FILES[ff] + (rr + 1));
  const ok = (ff, rr) => ff >= 0 && ff < 8 && rr >= 0 && rr < 8;
  const push = (ff, rr) => { if (ok(ff, rr)) { const p = at(ff, rr); if (!p || p[0] !== color) out.push(FILES[ff] + (rr + 1)); } };
  if (type === 'P') {
    const dir = color === 'w' ? 1 : -1;
    if (ok(f, r + dir) && !(at(f, r + dir) && at(f, r + dir)[0] === color)) out.push(FILES[f] + (r + dir + 1));
    const start = color === 'w' ? 1 : 6;
    if (r === start && !(at(f, r + 2 * dir) && at(f, r + 2 * dir)[0] === color)) out.push(FILES[f] + (r + 2 * dir + 1));
    push(f - 1, r + dir); push(f + 1, r + dir);
  } else if (type === 'N') {
    [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]].forEach(([a, b]) => push(f + a, r + b));
  } else if (type === 'K') {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) push(f + a, r + b);
    const home = color === 'w' ? 0 : 7;
    if (f === 4 && r === home) {
      if (at(7, home) === color + 'R') out.push('g' + (home + 1));
      if (at(0, home) === color + 'R') out.push('c' + (home + 1));
    }
  } else {
    const dirs = [];
    if (type === 'B' || type === 'Q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    if (type === 'R' || type === 'Q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
    for (const [a, b] of dirs) {
      let ff = f + a; let rr = r + b;
      while (ok(ff, rr)) {
        const p = at(ff, rr);
        if (p && p[0] === color) break;
        out.push(FILES[ff] + (rr + 1));
        ff += a; rr += b;
      }
    }
  }
  return out;
}
