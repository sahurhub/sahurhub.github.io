// Online play: finding a game, invite links, the live game screen (player or spectator), finished games,
// profiles and the leaderboard. The server referees every move and keeps the clocks; this page only shows them.
// Rated games never run the engine while they are being played.
import { h, ICONS, modal, closeModal, toast, confirmBox, timeAgo } from './ui.js';
import { net, api, signedIn } from './net.js';
import { signInModal } from './account.js';
import { GameController } from './controller.js';
import { GameModel } from '../shared/model.js';
import { TCS, TC_BY_ID, POOL_NAMES } from '../shared/tc.js';
import * as Sound from './sound.js';
import * as History from './history.js';
import { letterAvatar } from './avatars.js';
import { GameChat } from './chat.js';

const other = (c) => (c === 'w' ? 'b' : 'w');
const tcLabel = (id) => { const t = TC_BY_ID[id]; return t ? `${t.id} ${t.kind}` : id || 'No clock'; };

function inviteUrl(id) {
  const q = new URLSearchParams(location.search);
  q.delete('as'); q.delete('mute');
  const qs = q.toString();
  return location.origin + location.pathname + (qs ? '?' + qs : '') + '#/g/' + id;
}

function card(...kids) { return h('div', { class: 'card online-card' }, ...kids); }
function spinner() { return h('div', { class: 'spin' }); }

// Watch every page-level handler and drop them together.
class Subs {
  constructor() { this.list = []; }
  on(t, fn) { this.list.push(net.on(t, fn)); }
  off() { this.list.forEach((f) => f()); this.list = []; }
}

// ---------------------------------------------------------------------------------------------
// #/online?tc=5+0&rated=1   (or friend=1 for the invite form)
export function onlinePage(app, parts, q) {
  const page = h('div', { class: 'page narrow' });
  app.append(page);
  // A hand-typed '+' in the link arrives as a space, so put it back.
  const tcq = (q.get('tc') || '').replace(' ', '+');
  if (q.get('friend') === '1') return inviteForm(page, tcq);
  const tc = TC_BY_ID[tcq] || TC_BY_ID['10+0'];
  const rated = q.get('rated') === '1';
  if (rated && !signedIn()) {
    page.append(card(
      h('h2', {}, 'Rated games need a Hub CLP account'),
      h('p', { class: 'muted' }, 'Rated games change your rating, so the server needs to know who you are. You can sign in with your Hub CLP account, or play a casual game as a guest.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => signInModal() }, 'Sign in'),
        h('button', { class: 'btn', onclick: () => { location.hash = `#/online?tc=${encodeURIComponent(tc.id)}&rated=0`; } }, 'Play casual as a guest'))));
    const unsub = net.on('welcome', () => { if (signedIn()) { location.hash = `#/online?tc=${encodeURIComponent(tc.id)}&rated=1&n=${Date.now()}`; } });
    return { destroy: unsub };
  }

  const subs = new Subs();
  let started = false;
  const t0 = performance.now();
  const timeEl = h('span', {}, '0:00');
  const stats = h('div', { class: 'faint', style: { fontSize: '13px' } }, '');
  const status = h('div', { class: 'muted' }, 'Connecting to the server...');
  page.append(card(
    h('div', { class: 'seek-head' }, spinner(), h('div', {}, h('h2', {}, 'Finding an opponent'), status)),
    h('div', { class: 'seek-info' },
      h('div', {}, h('div', { class: 'opt-label' }, 'Time'), h('b', {}, tcLabel(tc.id))),
      h('div', {}, h('div', { class: 'opt-label' }, 'Game'), h('b', {}, rated ? 'Rated' : 'Casual')),
      h('div', {}, h('div', { class: 'opt-label' }, 'Waiting'), h('b', {}, timeEl))),
    stats,
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: () => { location.hash = '#/'; } }, 'Cancel'))));
  const paintStats = () => {
    const l = net.lobby;
    if (!l) return;
    const n = (l.seeking[tc.id + (rated ? 'r' : 'c')] || 0);
    stats.textContent = `${l.online} online · ${l.playing} game${l.playing === 1 ? '' : 's'} being played${n > 1 ? ` · ${n - 1} other${n > 2 ? 's' : ''} looking for ${tc.id}` : ''}`;
  };
  const seek = () => net.send({ t: 'seek', tc: tc.id, rated });
  subs.on('welcome', (m) => { if (m.active) { location.hash = '#/g/' + m.active; return; } seek(); });
  subs.on('seeking', () => { status.textContent = 'Looking for someone near your rating. The range widens the longer you wait.'; });
  subs.on('start', (m) => { started = true; location.hash = '#/g/' + m.game.id; });
  subs.on('lobby', paintStats);
  subs.on('error', (m) => {
    if (m.code === 'signin') signInModal(m.msg);
    else toast(m.msg);
  });
  subs.on('status', (s) => { if (s.status !== 'open') status.textContent = 'Connecting to the server...'; });
  const timer = setInterval(() => {
    const s = Math.floor((performance.now() - t0) / 1000);
    timeEl.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }, 500);
  if (net.me) { if (net.me.active) location.hash = '#/g/' + net.me.active; else seek(); } else net.ready();
  paintStats();
  return { destroy() { clearInterval(timer); subs.off(); if (!started) net.send({ t: 'unseek' }); } };
}

// The "play a friend" form: make an invite link.
function inviteForm(page, tcId) {
  let tc = TC_BY_ID[tcId] ? tcId : '10+0';
  let rated = false;
  let color = 'random';
  const subs = new Subs();
  const body = h('div');
  const segOf = (opts, val, set) => {
    const s = h('div', { class: 'seg' });
    for (const [v, label] of opts) s.append(h('button', { class: v === val ? 'on' : '', onclick: () => { set(v); paint(); } }, label));
    return s;
  };
  const paint = () => {
    body.innerHTML = '';
    const grid = h('div', { class: 'tc-grid' });
    for (const t of TCS) grid.append(h('button', { class: 'tc-btn' + (t.id === tc ? ' on' : ''), onclick: () => { tc = t.id; paint(); } }, t.id, h('small', {}, t.kind)));
    body.append(
      h('h2', {}, 'Play a friend'),
      h('p', { class: 'muted' }, 'Make a private game, then send the link to your friend. The game starts when they open it.'),
      h('div', { class: 'opt-label' }, 'Time'), grid,
      h('div', { class: 'row', style: { marginTop: '12px', gap: '18px' } },
        h('div', {}, h('div', { class: 'opt-label' }, 'Game'), segOf([[false, 'Casual'], [true, 'Rated']], rated, (v) => { rated = v; })),
        h('div', {}, h('div', { class: 'opt-label' }, 'You play'), segOf([['w', 'White'], ['random', 'Random'], ['b', 'Black']], color, (v) => { color = v; }))),
      rated && !signedIn() ? h('p', { class: 'faint', style: { fontSize: '13px' } }, 'Rated invites need a Hub CLP account: you will be asked to sign in.') : '',
      h('div', { class: 'foot' }, h('button', { class: 'btn primary big', onclick: create, html: ICONS.link + '<span>Create invite link</span>' })));
  };
  const create = () => {
    if (rated && !signedIn()) { signInModal('Sign in to make a rated invite.'); return; }
    net.send({ t: 'challenge', tc, rated, color });
  };
  subs.on('challenge', (m) => { if (m.mine) location.hash = '#/g/' + m.id; });
  subs.on('error', (m) => { if (m.code === 'signin') signInModal(m.msg); else toast(m.msg); });
  subs.on('welcome', () => paint());
  paint();
  page.append(card(body));
  net.ready();
  return { destroy() { subs.off(); } };
}

// ---------------------------------------------------------------------------------------------
// #/g/<id>: a live game (playing or watching), an invite waiting to be accepted, or a finished game.
export function gamePage(app, parts) {
  const id = (parts[1] || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const holder = h('div');
  app.append(holder);
  const subs = new Subs();
  let ctrl = null;
  const show = (el) => { if (ctrl) { ctrl.destroy(); ctrl = null; } holder.innerHTML = ''; holder.append(h('div', { class: 'page narrow' }, el)); };
  const onState = (game) => {
    if (ctrl && ctrl.gid === game.id && ctrl instanceof OnlineGame) { ctrl.applyState(game); return; }
    if (ctrl) ctrl.destroy();
    holder.innerHTML = '';
    ctrl = new OnlineGame(holder, game);
    window.SahurChessDebug = { current: ctrl };
  };
  subs.on('state', (m) => { if (m.game.id === id) onState(m.game); });
  subs.on('start', (m) => { if (m.game.id === id) onState(m.game); else location.hash = '#/g/' + m.game.id; });
  subs.on('challenge', (m) => { if (m.id === id && !ctrl) show(challengeCard(m)); });
  subs.on('challengeGone', (m) => {
    if (m.id !== id || ctrl) return;
    const why = m.why === 'expired' ? 'This invite link has expired.' : m.why === 'left' ? 'The player who made this invite has left.' : 'This invite was cancelled.';
    show(card(h('h2', {}, 'Invite closed'), h('p', { class: 'muted' }, why), h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: () => { location.hash = '#/'; } }, 'Back to Play'))));
  });
  subs.on('notfound', (m) => { if (m.id === id && !(ctrl instanceof OnlineGame)) showArchived(); });
  subs.on('welcome', () => net.send({ t: 'watch', id }));
  subs.on('error', (m) => { if (!ctrl || (m.id && m.id !== id)) { if (m.code === 'signin') signInModal(m.msg); else if (!m.id || m.id === id) toast(m.msg); } });

  async function showArchived() {
    let g;
    try { g = await api('/api/game?id=' + id); } catch {
      show(card(h('h2', {}, 'Game not found'), h('p', { class: 'muted' }, 'This game or invite does not exist, or it ended without being saved (games between two guests are not kept).'),
        h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: () => { location.hash = '#/'; } }, 'Back to Play'))));
      return;
    }
    if (ctrl) ctrl.destroy();
    holder.innerHTML = '';
    ctrl = new FinishedGame(holder, g);
  }

  show(card(h('div', { class: 'seek-head' }, spinner(), h('div', {}, h('h2', {}, 'Opening the game...'), h('div', { class: 'muted' }, 'Connecting to the server.')))));
  if (net.me) net.send({ t: 'watch', id }); else net.ready();
  return { destroy() { subs.off(); if (ctrl) ctrl.destroy(); net.send({ t: 'unwatch', id }); } };
}

function challengeCard(ch) {
  const colorText = ch.color === 'random' ? 'Random colours' : ((ch.color === 'w') === ch.mine ? 'You play White' : 'You play Black');
  const info = h('div', { class: 'seek-info' },
    h('div', {}, h('div', { class: 'opt-label' }, 'Time'), h('b', {}, tcLabel(ch.tc))),
    h('div', {}, h('div', { class: 'opt-label' }, 'Game'), h('b', {}, ch.rated ? 'Rated' : 'Casual')),
    h('div', {}, h('div', { class: 'opt-label' }, 'Colour'), h('b', {}, colorText)));
  if (ch.mine) {
    const url = inviteUrl(ch.id);
    const box = h('input', { class: 'link-box', readonly: true, value: url, onclick: (e) => e.target.select() });
    const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied. Send it to your friend.'); } catch { box.select(); toast('Press Ctrl+C to copy the link.'); } };
    return card(
      h('div', { class: 'seek-head' }, spinner(), h('div', {}, h('h2', {}, 'Waiting for your friend'), h('div', { class: 'muted' }, 'Send them this link. The game starts as soon as they open it and accept.'))),
      h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, box, h('button', { class: 'btn primary', onclick: copy, html: ICONS.copy + '<span>Copy</span>' })),
      info,
      h('p', { class: 'faint', style: { fontSize: '13px' } }, 'Keep this page open. The link stops working if you leave for more than a few minutes.'),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: () => { net.send({ t: 'cancel', id: ch.id }); location.hash = '#/'; } }, 'Cancel invite')));
  }
  const accept = () => {
    if (ch.rated && !signedIn()) { signInModal('This is a rated game: sign in with your Hub CLP account to accept.'); return; }
    net.send({ t: 'accept', id: ch.id });
  };
  return card(
    h('div', { class: 'row', style: { flexWrap: 'nowrap', gap: '14px' } },
      h('div', { class: 'big-av', html: letterAvatar(ch.by) }),
      h('div', {}, h('h2', { style: { margin: 0 } }, `${ch.by} invites you to play`), h('div', { class: 'muted' }, ch.rating ? `Rating ${ch.rating}${ch.prov ? '?' : ''}` : 'Guest player'))),
    info,
    h('div', { class: 'foot' },
      h('button', { class: 'btn', onclick: () => { location.hash = '#/'; } }, 'No thanks'),
      h('button', { class: 'btn primary big', onclick: accept, html: ICONS.play + '<span>Accept and play</span>' })));
}

// ---------------------------------------------------------------------------------------------
// A live online game. Moves go to the server; the board shows them at once and the server's answer confirms them.
class OnlineGame extends GameController {
  constructor(container, game) {
    const model = new GameModel();
    for (const u of game.moves) model.move(u);
    const you = game.you;
    // Engine (live move ratings) only in casual games, and only for the players. Never in rated games.
    super(container, { model, orientation: you === 'b' ? 'black' : 'white', engine: !game.rated && !!you && game.status === 'playing', evalBar: false, labels: true });
    this.gid = game.id;
    this.g = game;
    this.you = you;
    this.drawOffer = game.drawOffer || null;
    this.rematchOffer = game.rematchOffer || null;
    this.gone = { ...game.gone };
    this.goneAt = { w: game.gone.w ? performance.now() : null, b: game.gone.b ? performance.now() : null };
    this.claimIn = 60000;
    this.diff = game.diff || null;
    this.lowWarned = false;
    this.connLost = false;
    this.clockState(game);
    this.setPlayersFrom(game);
    this.subs = new Subs();
    const mine = (m) => m.id === this.gid;
    this.subs.on('move', (m) => { if (mine(m)) this.onSrvMove(m); });
    this.subs.on('end', (m) => { if (mine(m)) this.onSrvEnd(m); });
    this.subs.on('draw', (m) => { if (mine(m)) this.onDraw(m); });
    this.subs.on('gone', (m) => { if (mine(m)) this.onGone(m); });
    this.subs.on('rematch', (m) => { if (mine(m)) this.onRematch(m); });
    this.subs.on('error', (m) => { if (!m.id || mine(m)) toast(m.msg); });
    this.subs.on('status', (s) => { this.connLost = s.status !== 'open'; this.paintMsg(); });
    // the chat with your opponent (players only: spectators don't see it)
    if (you && this.view.setChat) {
      this.chat = new GameChat(game);
      this.view.setChat(this.chat.root);
    }
    this.timers.push(setInterval(() => this.tick(), 100));
    if (game.status === 'ended') {
      this.srvEnded = true;
      this.ended = true;
      if (game.reason === 'abort') model.finish(null, 'abort'); else model.finish(game.result, game.reason);
    } else if (you && model.ply === 0) Sound.play('start');
    this.setHead();
    this.setActions();
    this.render({ animate: false });
    this.paintMsg();
  }

  destroy() { this.subs.off(); if (this.chat) this.chat.destroy(); super.destroy(); }

  userColor() { return this.g.status === 'playing' && this.you ? this.you : null; }
  allowPremove() { return true; }
  playerNames() { return { w: this.g.white.display || this.g.white.name, b: this.g.black.display || this.g.black.name }; }
  // The result popup speaks to the player ("You won!"), even though the game is no longer being played.
  resultTitle() {
    const r = this.model.result;
    if (!this.you || !r || r === '1/2-1/2') return super.resultTitle();
    const winner = r === '1-0' ? 'w' : 'b';
    return winner === this.you ? 'You won!' : this.playerNames()[winner] + ' won';
  }

  setPlayersFrom(g) {
    const pl = (p) => ({ name: p.display || p.name, rating: p.rating ? `${p.rating}${p.prov ? '?' : ''}` : (p.guest ? 'guest' : null), avatar: letterAvatar(p.display || p.name) });
    this.view.setPlayers({ w: pl(g.white), b: pl(g.black) });
  }

  setHead() {
    const g = this.g;
    const what = `${g.rated ? 'Rated' : 'Casual'} · ${tcLabel(g.tc.id)}`;
    const who = this.you ? '' : 'You are watching';
    this.watchEl = h('span', { class: 'faint', style: { fontSize: '12px' } }, g.watchers ? `${g.watchers} watching` : '');
    this.view.setSideHead(h('div', { class: 'row', style: { width: '100%' } },
      h('div', { class: 'grow' }, h('b', {}, what), who ? h('div', { class: 'faint', style: { fontSize: '12px' } }, who) : null), this.watchEl));
  }

  // ----- clocks: the server's numbers, counted down here between messages -----
  clockState(m) {
    this.srv = { w: m.clocks.w, b: m.clocks.b };
    this.running = m.running;
    this.first = m.first ?? null;
    this.recvAt = performance.now();
  }
  clockNow(c) { return Math.max(0, this.srv[c] - (this.running === c ? performance.now() - this.recvAt : 0)); }
  tick() {
    if (this.dead) return;
    this.view.setClocks({ show: true, w: this.clockNow('w'), b: this.clockNow('b'), running: this.g.status === 'playing' ? this.running : null });
    if (this.you && this.running === this.you && !this.lowWarned && this.clockNow(this.you) < 10000 && this.g.tc.base >= 60) { this.lowWarned = true; Sound.play('lowtime'); }
    this.paintMsg();
  }

  // ----- the message strip: first-move countdown, draw offers, opponent gone, connection lost -----
  claimLeft(c) { return Math.max(0, this.claimIn - (performance.now() - (this.goneAt[c] || performance.now()))); }
  firstLeft() { return Math.max(0, (this.first || 0) - (performance.now() - this.recvAt)); }
  msgKey() {
    const g = this.g;
    const opp = this.you ? other(this.you) : null;
    if (this.connLost) return 'conn';
    if (g.status === 'ended') return this.model.reason === 'abort' ? 'aborted' : 'none';
    if (opp && this.gone[opp]) return this.claimLeft(opp) <= 0 ? 'claim' : 'gone';
    if (this.drawOffer && opp && this.drawOffer === opp) return 'drawin';
    if (this.drawOffer && this.drawOffer === this.you) return 'drawout';
    if (this.first !== null && this.model.ply < 2) return 'first' + this.model.turn();
    return 'none';
  }
  // Rebuilds the strip only when what it says changes; countdowns just update their number.
  paintMsg(force = false) {
    const key = this.msgKey();
    if (force || key !== this._msgKey) {
      this._msgKey = key;
      const send =(o) => () => net.send({ ...o, id: this.gid });
      this.countEl = (key === 'gone' || key.startsWith('first')) ? h('b', {}, '') : null;
      const line = (...k) => h('div', { class: 'msg-line' }, ...k);
      const turn = this.model.turn();
      const els = {
        conn: () => line(spinner(), 'Connection lost. Reconnecting...'),
        aborted: () => line('Game aborted. Nobody\'s rating changed.'),
        claim: () => line(h('span', { class: 'grow' }, 'Your opponent left the game.'), h('button', { class: 'btn small primary', onclick: send({ t: 'claim' }) }, 'Claim the win')),
        gone: () => line('Your opponent left. If they don\'t come back you can claim the win in ', this.countEl, ' s.'),
        drawin: () => line(h('span', { class: 'grow' }, 'Your opponent offers a draw.'),
          h('button', { class: 'btn small', onclick: send({ t: 'draw', action: 'decline' }) }, 'Decline'),
          h('button', { class: 'btn small primary', onclick: send({ t: 'draw', action: 'accept' }) }, 'Accept')),
        drawout: () => line(h('span', { class: 'faint' }, 'Draw offered. Waiting for your opponent.')),
      };
      let el = els[key] ? els[key]() : null;
      if (key.startsWith('first')) el = line(`${this.you === turn ? 'You have' : (turn === 'w' ? 'White has' : 'Black has')} `, this.countEl, ' s to make the first move.');
      this.view.showMessage(el);
    }
    if (this.countEl) {
      const ms = key === 'gone' ? this.claimLeft(other(this.you)) : this.firstLeft();
      this.countEl.textContent = Math.ceil(ms / 1000);
    }
  }

  // ----- moves -----
  onBoardMove(from, to, promo, o = {}) {
    if (this.g.status !== 'playing' || !this.you || this.model.turn() !== this.you) return false;
    if (this.viewPly !== this.model.ply) { this.nav('last'); return false; }
    const m = this.model.move({ from, to, promotion: promo });
    if (!m) { Sound.play('illegal'); return false; }
    net.send({ t: 'move', id: this.gid, uci: m.lan, ply: this.model.ply - 1 });
    // stop my clock on screen straight away; the server's reply has the exact numbers
    this.srv = { w: this.clockNow('w'), b: this.clockNow('b') };
    this.recvAt = performance.now();
    this.running = this.model.ply >= 3 ? other(this.you) : null;
    if (this.drawOffer && this.drawOffer !== this.you) this.drawOffer = null;
    this.afterMove(m, o);
    this.paintMsg();
    this.setActions();
    return true;
  }

  onSrvMove(m) {
    this.clockState(m);
    this.drawOffer = m.drawOffer;
    const last = this.model.moves[m.ply - 1];
    if (m.ply === this.model.ply && last && last.lan === m.uci) { this.paintMsg(); return; } // our own move, confirmed
    if (m.ply === this.model.ply + 1) {
      const mv = this.model.move(m.uci);
      if (!mv) { this.resync(); return; }
      this.afterMove(mv);
      if (this.premove && this.model.turn() === this.you && !this.model.over()) this.tryPremove();
      this.paintMsg();
      this.setActions();
      return;
    }
    this.resync();
  }

  tryPremove() {
    const p = this.premove;
    this.premove = null;
    this.board.setPremove(null);
    if (!p || this.viewPly !== this.model.ply) return;
    this.onBoardMove(p.from, p.to, p.promo, { premove: true });
  }

  resync() { net.send({ t: 'state', id: this.gid }); }

  // A full state from the server (after reconnecting, or when we got out of step).
  applyState(game) {
    const before = this.model.uciList().join(' ');
    this.g = game;
    this.you = game.you;
    if (before !== game.moves.join(' ')) {
      const model = new GameModel();
      for (const u of game.moves) model.move(u);
      this.model = model;
      this.labels = [];
      this.viewPly = model.ply;
      this.premove = null;
      this.board.clearPremove();
      this.requestLabels();
    }
    this.clockState(game);
    this.drawOffer = game.drawOffer || null;
    this.rematchOffer = game.rematchOffer || null;
    for (const c of ['w', 'b']) { if (game.gone[c] && !this.gone[c]) this.goneAt[c] = performance.now(); this.gone[c] = game.gone[c]; }
    if (this.watchEl) this.watchEl.textContent = game.watchers ? `${game.watchers} watching` : '';
    if (this.chat && game.chat) this.chat.setLines(game.chat);
    if (game.status === 'ended' && !this.srvEnded) { this.onSrvEnd({ result: game.result, reason: game.reason, diff: game.diff, clocks: game.clocks, running: null, first: null }); return; }
    this.setActions();
    this.render({ animate: false });
    this.paintMsg(true);
  }

  // ----- end of game: the server decides -----
  gameOver() { if (this.srvEnded) super.gameOver(); }

  onSrvEnd(m) {
    if (this.srvEnded) return;
    this.srvEnded = true;
    this.g.status = 'ended';
    this.diff = m.diff || null;
    if (this.chat) this.chat.ended();
    if (m.clocks) this.clockState({ ...m, running: null });
    this.running = null;
    this.drawOffer = null;
    if (m.reason === 'abort') {
      this.model.finish(null, 'abort');
      this.ended = true;
      this.premove = null;
      this.board.clearPremove();
      this.updateInteractive();
      this.setActions();
      this.paintMsg(true);
      Sound.play('end');
      return;
    }
    this.model.finish(m.result, m.reason);
    this.paintMsg(true);
    this.render({ animate: false });
    super.gameOver();
  }

  onEnded() { this.setActions(); }

  ratingChangeEl(c) {
    if (!this.diff || this.diff[c] === null || this.diff[c] === undefined) return null;
    const d = this.diff[c];
    return h('span', { class: 'rdiff ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') }, `${c === 'w' ? this.diff.wr : this.diff.br} (${d > 0 ? '+' : ''}${d})`);
  }

  onDraw(m) {
    this.drawOffer = m.by;
    if (this.you && m.declined && m.declined !== this.you) toast('Your draw offer was declined.');
    if (this.you && m.by && m.by !== this.you) Sound.play('notify');
    this.paintMsg();
    this.setActions();
  }

  onGone(m) {
    this.gone[m.color] = m.gone;
    this.goneAt[m.color] = m.gone ? performance.now() : null;
    if (m.claimIn) this.claimIn = m.claimIn;
    if (this.g.status === 'ended' && m.gone && this.you && m.color !== this.you) toast('Your opponent left.');
    this.paintMsg(true);
    this.setActions();
  }

  onRematch(m) {
    if (m.next) { location.hash = '#/g/' + m.next; return; }
    this.rematchOffer = m.by;
    if (this.you && m.declined && m.declined !== this.you) toast('Rematch declined.');
    if (this.you && m.by && m.by !== this.you) { Sound.play('notify'); toast('Your opponent wants a rematch.'); }
    this.setActions();
    this.paintRmBtn();
  }

  // The Rematch button in the result popup says what a click will do.
  paintRmBtn() {
    if (!this.rmBtn || !this.you) return;
    const opp = other(this.you);
    const label = this.rematchOffer === opp ? 'Accept rematch' : this.rematchOffer === this.you ? 'Rematch offered' : 'Rematch';
    this.rmBtn.innerHTML = ICONS.retry + '<span>' + label + '</span>';
    this.rmBtn.className = 'btn' + (this.rematchOffer === opp ? ' primary' : '');
    this.rmBtn.disabled = this.rematchOffer === this.you;
  }

  // ----- buttons -----
  setActions() {
    const btn = (icon, text, fn, cls = '') => h('button', { class: 'btn small ' + cls, onclick: fn, html: (icon ? ICONS[icon] : '') + `<span>${text}</span>` });
    const g = this.g;
    if (!this.you) {
      this.view.setActions(g.status === 'ended' && this.model.reason !== 'abort' ? [btn('chart', 'Game review', () => this.openReview(), 'primary')] : []);
      return;
    }
    if (g.status === 'playing') {
      if (this.model.ply < 2) { this.view.setActions([btn('close', 'Abort', () => net.send({ t: 'abort', id: this.gid }))]); return; }
      const opp = other(this.you);
      this.view.setActions([
        this.drawOffer === opp
          ? btn('half', 'Accept draw', () => net.send({ t: 'draw', id: this.gid, action: 'accept' }), 'primary')
          : btn('half', this.drawOffer === this.you ? 'Draw offered' : 'Offer draw', () => net.send({ t: 'draw', id: this.gid, action: 'offer' })),
        btn('flag', 'Resign', () => this.resign(), 'danger'),
      ]);
      return;
    }
    const opp = other(this.you);
    const out = [];
    if (this.model.reason !== 'abort') out.push(btn('chart', 'Game review', () => this.openReview(), 'primary'));
    if (this.model.reason !== 'abort' && !g.next) {
      if (this.rematchOffer === opp) out.push(btn('retry', 'Accept rematch', () => net.send({ t: 'rematch', id: this.gid, action: 'accept' }), 'primary'));
      else if (this.rematchOffer === this.you) out.push(btn('retry', 'Rematch offered', () => {}, 'ghost'));
      else if (!this.gone[opp]) out.push(btn('retry', 'Rematch', () => net.send({ t: 'rematch', id: this.gid, action: 'offer' })));
    }
    out.push(btn('plus', 'New game', () => { location.hash = `#/online?tc=${encodeURIComponent(g.tc.id)}&rated=${g.rated ? 1 : 0}&n=${Date.now()}`; }));
    this.view.setActions(out);
  }

  resultButtons() {
    const out = [h('button', { class: 'btn primary', onclick: () => { closeModal(); this.openReview(); }, html: ICONS.chart + '<span>Game review</span>' })];
    if (this.you) {
      this.rmBtn = h('button', { class: 'btn', onclick: () => { closeModal(); net.send({ t: 'rematch', id: this.gid, action: this.rematchOffer === other(this.you) ? 'accept' : 'offer' }); }, html: ICONS.retry + '<span>Rematch</span>' });
      this.paintRmBtn();
      out.push(this.rmBtn);
      out.push(h('button', { class: 'btn', onclick: () => { closeModal(); location.hash = `#/online?tc=${encodeURIComponent(this.g.tc.id)}&rated=${this.g.rated ? 1 : 0}&n=${Date.now()}`; } }, 'New game'));
    }
    return out;
  }

  async resign() {
    if (this.g.status !== 'playing') return;
    const opp = this.g[other(this.you) === 'w' ? 'white' : 'black'];
    if (!(await confirmBox('Resign?', `Give the game to ${opp.display || opp.name}?`, 'Resign'))) return;
    net.send({ t: 'resign', id: this.gid });
  }

  pgnHeaders() {
    const g = this.g;
    return {
      Event: g.rated ? `Rated ${g.pool} game` : 'Casual game', Site: 'Sahur Chess', White: g.white.name, Black: g.black.name,
      WhiteElo: g.white.rating || undefined, BlackElo: g.black.rating || undefined, TimeControl: `${g.tc.base}+${g.tc.inc}`,
    };
  }

  saveRecord() {
    if (!this.you) return null;
    const g = this.g;
    return History.saveGame({
      id: this.gid, t: Date.now(), mode: 'online', rated: g.rated,
      white: { name: g.white.display || g.white.name, rating: g.white.rating }, black: { name: g.black.display || g.black.name, rating: g.black.rating },
      userColor: this.you, result: this.model.result, reason: this.model.reason, tc: { base: g.tc.base, inc: g.tc.inc },
      pgn: this.model.pgn(this.pgnHeaders()),
    });
  }

  openReview() {
    if (this.you && History.getGame(this.gid)) { location.hash = '#/review/' + this.gid; return; }
    sessionStorage.setItem('sahurchess.import', this.model.pgn(this.pgnHeaders()));
    location.hash = '#/review/import?n=' + Date.now();
  }
}

// A finished game loaded from the server (link to an old game, or from a profile).
class FinishedGame extends GameController {
  constructor(container, g) {
    const model = new GameModel();
    for (const u of g.moves) model.move(u);
    model.finish(g.result, g.reason);
    super(container, { model, orientation: 'white', engine: false });
    this.gd = g;
    this.ended = true;
    const pl = (p) => ({ name: p.name, rating: p.rating || null, avatar: letterAvatar(p.name) });
    this.view.setPlayers({ w: pl(g.white), b: pl(g.black) });
    const what = g.kind === 'bot' ? 'Bot game' : `${g.rated ? 'Rated' : 'Casual'} · ${tcLabel(g.tc)}`;
    this.view.setSideHead(h('div', {}, h('b', {}, what), h('div', { class: 'faint', style: { fontSize: '12px' } }, `Played ${timeAgo(g.ended)}`)));
    this.view.setActions([
      h('button', { class: 'btn small primary', onclick: () => { sessionStorage.setItem('sahurchess.import', g.pgn); location.hash = '#/review/import?n=' + Date.now(); }, html: ICONS.chart + '<span>Game review</span>' }),
      h('button', { class: 'btn small', onclick: () => { sessionStorage.setItem('sahurchess.import', g.pgn); location.hash = '#/analysis?from=import&n=' + Date.now(); }, html: ICONS.search + '<span>Analyse</span>' }),
    ]);
    this.render({ animate: false });
  }
}

// ---------------------------------------------------------------------------------------------
// #/u/<name>
function ratingGraph(points) {
  if (points.length < 2) return h('p', { class: 'faint' }, points.length ? 'One rated game so far. The graph starts after the next one.' : 'No rated games here yet.');
  const W = 640; const H = 190; const P = { l: 44, r: 10, t: 12, b: 22 };
  const ys = points.map((p) => p[1]);
  let lo = Math.min(...ys); let hi = Math.max(...ys);
  if (hi - lo < 40) { lo -= 20; hi += 20; }
  const pad = (hi - lo) * 0.1; lo = Math.floor((lo - pad) / 10) * 10; hi = Math.ceil((hi + pad) / 10) * 10;
  const x = (i) => P.l + (i / (points.length - 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const area = `${line}L${x(points.length - 1).toFixed(1)},${H - P.b}L${P.l},${H - P.b}Z`;
  const grid = [lo, Math.round((lo + hi) / 2), hi].map((v) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const dots = points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[1])}" r="3"><title>${p[1]} · ${new Date(p[0]).toLocaleDateString()}</title></circle>`).join('');
  const first = new Date(points[0][0]).toLocaleDateString(); const lastD = new Date(points[points.length - 1][0]).toLocaleDateString();
  return h('div', { class: 'rgraph', html: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Rating over time">
    <defs><linearGradient id="rg-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${area}" fill="url(#rg-fill)"/><path d="${line}" class="ln"/>${dots}
    <text x="${P.l}" y="${H - 5}">${first}</text><text x="${W - P.r}" y="${H - 5}" text-anchor="end">${lastD}</text></svg>` });
}

function gameRowEl(g, me) {
  const myColor = g.white.name.toLowerCase() === (me || '').toLowerCase() && g.white.user ? 'w' : (g.black.user && g.black.name.toLowerCase() === (me || '').toLowerCase() ? 'b' : null);
  const opp = myColor === 'w' ? g.black : myColor === 'b' ? g.white : null;
  let outcome = g.result === '1/2-1/2' ? 'Draw' : '';
  if (myColor && g.result !== '1/2-1/2') outcome = (g.result === '1-0') === (myColor === 'w') ? 'Won' : 'Lost';
  const mine = myColor ? (myColor === 'w' ? g.white : g.black) : null;
  const diff = mine && mine.diff !== null && mine.diff !== undefined ? h('span', { class: 'rdiff ' + (mine.diff > 0 ? 'up' : mine.diff < 0 ? 'down' : '') }, `${mine.diff > 0 ? '+' : ''}${mine.diff}`) : null;
  return h('a', { class: 'grow-row', href: '#/g/' + g.id },
    h('span', { class: 'res ' + outcome.toLowerCase() }, outcome || (g.result === '1-0' ? '1-0' : '0-1')),
    h('span', { class: 'grow' }, opp ? `vs ${opp.name}${opp.rating ? ' (' + opp.rating + ')' : ''}` : `${g.white.name} vs ${g.black.name}`),
    diff,
    h('span', { class: 'faint' }, g.kind === 'bot' ? 'Bot' : `${g.rated ? 'Rated' : 'Casual'} ${g.tc || ''}`),
    h('span', { class: 'faint', style: { minWidth: '70px', textAlign: 'right' } }, timeAgo(g.ended)));
}

export async function profilePage(app, parts) {
  const name = decodeURIComponent(parts[1] || '').slice(0, 40);
  const page = h('div', { class: 'page', style: { maxWidth: '980px' } }, h('p', { class: 'muted' }, 'Loading...'));
  app.append(page);
  let p;
  try { p = await api('/api/profile?name=' + encodeURIComponent(name)); } catch (e) {
    page.innerHTML = '';
    page.append(h('h1', {}, name || 'Player'), h('p', { class: 'muted' }, e.message));
    return null;
  }
  page.innerHTML = '';
  const pools = ['bullet', 'blitz', 'rapid', 'bot'];
  let pool = pools.filter((x) => p.ratings[x].games).sort((a, b) => p.ratings[b].games - p.ratings[a].games)[0] || 'blitz';
  const graphWrap = h('div');
  const tabs = h('div', { class: 'seg' });
  const paintGraph = () => {
    tabs.innerHTML = '';
    for (const x of pools) tabs.append(h('button', { class: x === pool ? 'on' : '', onclick: () => { pool = x; paintGraph(); } }, POOL_NAMES[x]));
    graphWrap.innerHTML = '';
    graphWrap.append(ratingGraph(p.history[pool]));
  };
  paintGraph();
  const status = p.playing
    ? h('a', { class: 'pill live', href: '#/g/' + p.playing }, 'Playing now · watch')
    : h('span', { class: 'pill' + (p.online ? ' on' : '') }, p.online ? 'Online' : `Last seen ${timeAgo(p.seen)}`);
  page.append(
    h('div', { class: 'card profile-head' },
      h('div', { class: 'big-av', html: letterAvatar(p.display) }),
      h('div', { class: 'grow' }, h('h1', { style: { margin: 0 } }, p.display), h('div', { class: 'muted' }, `@${p.name} · joined ${timeAgo(p.created)}`)),
      status),
    h('div', { class: 'rating-cards' }, ...pools.map((x) => {
      const r = p.ratings[x];
      return h('button', { class: 'card rating-card' + (x === pool ? ' on' : ''), onclick: () => { pool = x; paintGraph(); } },
        h('div', { class: 'opt-label' }, POOL_NAMES[x]),
        h('div', { class: 'big' }, r.games ? `${r.rating}${r.prov ? '?' : ''}` : '-'),
        h('div', { class: 'faint', style: { fontSize: '12px' } }, r.games ? `${r.games} game${r.games === 1 ? '' : 's'} · ${r.w}W ${r.l}L ${r.d}D` : 'No games yet'));
    })),
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { class: 'grow', style: { margin: 0 } }, 'Rating'), tabs), graphWrap,
      h('p', { class: 'faint', style: { fontSize: '12px', margin: '6px 0 0' } }, 'A "?" means the rating is still provisional: it settles after more rated games.')),
    h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Recent games'),
      p.recent.length ? h('div', { class: 'game-rows' }, ...p.recent.map((g) => gameRowEl(g, p.name))) : h('p', { class: 'faint' }, 'No saved games yet.')));
  return null;
}

// ---------------------------------------------------------------------------------------------
// #/leaderboard
export function leaderboardPage(app, parts, q) {
  let pool = ['bullet', 'blitz', 'rapid', 'bot'].includes(q.get('pool')) ? q.get('pool') : 'blitz';
  const tabs = h('div', { class: 'seg' });
  const table = h('div');
  const live = h('div');
  const subs = new Subs();
  const paint = async () => {
    tabs.innerHTML = '';
    for (const x of ['bullet', 'blitz', 'rapid', 'bot']) tabs.append(h('button', { class: x === pool ? 'on' : '', onclick: () => { pool = x; paint(); } }, POOL_NAMES[x]));
    table.innerHTML = '';
    table.append(h('p', { class: 'muted' }, 'Loading...'));
    let rows;
    try { rows = (await api('/api/leaderboard?pool=' + pool)).rows; } catch (e) { table.innerHTML = ''; table.append(h('p', { class: 'muted' }, e.message)); return; }
    table.innerHTML = '';
    if (!rows.length) { table.append(h('p', { class: 'muted' }, pool === 'bot' ? 'Nobody has a bot rating yet. Beat a bot while signed in to get one.' : 'No rated games here yet. Play one to get on the board.')); return; }
    const t = h('div', { class: 'lb' }, h('div', { class: 'lb-row head' }, h('span', {}, '#'), h('span', {}, 'Player'), h('span', {}, 'Rating'), h('span', {}, 'Games'), h('span', {}, 'W / L / D')));
    rows.forEach((r, i) => t.append(h('a', { class: 'lb-row' + (i < 3 && !r.prov ? ' top' : '') + (r.prov ? ' prov' : ''), href: '#/u/' + encodeURIComponent(r.name) },
      h('span', { class: 'rank' }, i + 1), h('span', { class: 'nm' }, h('span', { class: 'av', html: letterAvatar(r.display) }), r.display), h('b', {}, r.rating + (r.prov ? '?' : '')), h('span', {}, r.games), h('span', { class: 'faint' }, `${r.w} / ${r.l} / ${r.d}`))));
    table.append(t);
    if (rows.some((r) => r.prov)) table.append(h('p', { class: 'faint', style: { fontSize: '12px', margin: '10px 0 0' } }, 'A "?" means the rating is still provisional: it settles after about 10 rated games. Settled ratings are listed first.'));
  };
  const paintLive = () => {
    live.innerHTML = '';
    const l = net.lobby;
    if (!l) return;
    live.append(h('div', { class: 'faint', style: { fontSize: '13px', marginBottom: '8px' } }, `${l.online} online · ${l.playing} game${l.playing === 1 ? '' : 's'} being played`));
    if (!l.games.length) { live.append(h('p', { class: 'faint' }, 'No games right now.')); return; }
    for (const g of l.games) {
      live.append(h('a', { class: 'grow-row', href: '#/g/' + g.id },
        h('span', { class: 'grow' }, `${g.white.name}${g.white.rating ? ' (' + g.white.rating + ')' : ''} vs ${g.black.name}${g.black.rating ? ' (' + g.black.rating + ')' : ''}`),
        h('span', { class: 'faint' }, `${g.rated ? 'Rated' : 'Casual'} ${g.tc}`), h('span', { class: 'pill live' }, 'Watch')));
    }
  };
  subs.on('lobby', paintLive);
  app.append(h('div', { class: 'page', style: { maxWidth: '980px' } },
    h('div', { class: 'row' }, h('h1', { class: 'grow' }, 'Leaderboard'), tabs),
    h('div', { class: 'lb-layout' }, h('div', { class: 'card' }, table), h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Live games'), live))));
  paint();
  paintLive();
  net.ready();
  return { destroy() { subs.off(); } };
}
