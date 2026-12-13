// Sahur Chess - app start, page routing and the simple screens (home, bots, settings, credits, games list).
import * as S from './settings.js';
import * as Sound from './sound.js';
import { h, ICONS, modal, closeModal, toast, timeAgo, iconSvg, swapIcons, reducedMotion } from './ui.js';
import { ICON_SETS } from './iconsets.js';
import { Board } from './board.js';
import { BOTS, botById } from './bots.js';
import { avatarSvg } from './avatars.js';
import { BotGame, LocalGame } from './controller.js';
import * as History from './history.js';
import * as Openings from './openings.js';
import { TCS } from '../shared/tc.js';
import './account.js';
import { initPublicChat } from './chat.js';

S.apply();
const app = document.getElementById('app');
let current = null; // { destroy() }
// The public chat box: on the menu pages, not on pages with a board (it would cover the side panel).
const publicChat = initPublicChat();
const BOARD_PAGES = ['play', 'analysis', 'review', 'g'];

// ---------- top bar ----------
const soundBtn = document.getElementById('btn-sound');
function paintSound() { soundBtn.innerHTML = S.get('sound') ? ICONS.soundOn : ICONS.soundOff; }
soundBtn.addEventListener('click', () => { S.set('sound', !S.get('sound')); paintSound(); if (S.get('sound')) { Sound.unlock(); Sound.play('move'); } });
paintSound();
const gearBtn = document.getElementById('btn-settings');
gearBtn.innerHTML = ICONS.gear;
gearBtn.addEventListener('click', openSettings);

// Nav: an icon before each word, and a pill that slides to the page you are on (like Hub CLP's tab bar).
const nav = document.getElementById('nav');
const NAV_ICONS = { home: 'swords', bots: 'robot', analysis: 'analysis', history: 'history', leaderboard: 'trophy' };
nav.querySelectorAll('a').forEach((a) => { a.innerHTML = ICONS[NAV_ICONS[a.dataset.nav]] + '<span>' + a.textContent + '</span>'; });
const navInd = h('span', { class: 'nav-ind', 'aria-hidden': 'true' });
nav.prepend(navInd);
function placeNavInd(instant = false) {
  const on = nav.querySelector('a.on');
  if (!on) { navInd.style.opacity = '0'; return; }
  if (instant) navInd.classList.add('instant');
  navInd.style.opacity = '1';
  navInd.style.width = on.offsetWidth + 'px';
  navInd.style.transform = 'translateX(' + on.offsetLeft + 'px)';
  if (instant) requestAnimationFrame(() => requestAnimationFrame(() => navInd.classList.remove('instant')));
}
window.addEventListener('resize', () => placeNavInd(true));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => placeNavInd(true));

// Changing the icon style redraws every icon already on the screen.
S.onChange((k) => { if (k === 'iconSet') { swapIcons(document); requestAnimationFrame(() => placeNavInd(true)); } });

// Each new page fades and rises in; its cards follow one after another.
let pageInTimer = 0;
function playPageIn() {
  if (reducedMotion()) return;
  clearTimeout(pageInTimer);
  app.classList.remove('page-in');
  void app.offsetWidth; // restart the animation
  app.classList.add('page-in');
  // Then take the class away again, so parts of the page that are redrawn later don't rise in again.
  pageInTimer = setTimeout(() => app.classList.remove('page-in'), 1000);
}
let firstRoute = true;

// ---------- routing ----------
const ROUTES = {
  '': homePage,
  bots: botsPage,
  play: playPage,
  analysis: (p, q) => lazyPage('./review.js', 'analysisPage', p, q),
  review: (p, q) => lazyPage('./review.js', 'reviewPage', p, q),
  history: historyPage,
  leaderboard: (p, q) => lazyPage('./online.js', 'leaderboardPage', p, q),
  online: (p, q) => lazyPage('./online.js', 'onlinePage', p, q),
  g: (p, q) => lazyPage('./online.js', 'gamePage', p, q),
  u: (p, q) => lazyPage('./online.js', 'profilePage', p, q),
};

async function lazyPage(file, fn, parts, query) {
  try {
    const mod = await import(file);
    if (!mod[fn]) throw new Error('missing ' + fn);
    return mod[fn](app, parts, query);
  } catch (e) {
    console.warn(e);
    app.append(h('div', { class: 'page' }, h('h1', {}, 'Not ready yet'), h('p', { class: 'muted' }, 'This part of Sahur Chess is still being built.')));
    return null;
  }
}

async function route() {
  if (current && current.destroy) { try { current.destroy(); } catch (e) { console.warn(e); } }
  current = null;
  closeModal(); // a popup from the last page (a game result, say) never carries over
  app.innerHTML = '';
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const query = new URLSearchParams(qs || '');
  const page = ROUTES[parts[0] || ''] || homePage;
  document.querySelectorAll('#nav a').forEach((a) => {
    const n = a.dataset.nav;
    const on = (n === 'home' && (!parts[0] || parts[0] === 'online')) || n === parts[0] || (n === 'bots' && parts[0] === 'play' && parts[1] === 'bot');
    a.classList.toggle('on', on);
  });
  placeNavInd(firstRoute);
  firstRoute = false;
  publicChat.setPage(!BOARD_PAGES.includes(parts[0]));
  window.scrollTo(0, 0);
  current = (await page(parts, query)) || null;
  playPageIn();
  window.SahurChessDebug = { current };
}
window.addEventListener('hashchange', route);

// ---------- home ----------
function homePage() {
  const boardEl = h('div', { class: 'home-board' });
  let tc = localStorage.getItem('sahurchess.tc') || '10+0';
  let rated = localStorage.getItem('sahurchess.rated') !== '0';
  const grid = h('div', { class: 'tc-grid' });
  const paintTc = () => {
    grid.innerHTML = '';
    for (const t of TCS) {
      grid.append(h('button', { class: 'tc-btn' + (t.id === tc ? ' on' : ''), onclick: () => { tc = t.id; localStorage.setItem('sahurchess.tc', tc); paintTc(); } }, t.id, h('small', {}, t.kind)));
    }
  };
  paintTc();
  const seg = h('div', { class: 'seg' });
  const paintSeg = () => {
    seg.innerHTML = '';
    for (const [val, label] of [[true, 'Rated'], [false, 'Casual']]) {
      seg.append(h('button', { class: rated === val ? 'on' : '', onclick: () => { rated = val; localStorage.setItem('sahurchess.rated', val ? '1' : '0'); paintSeg(); } }, label));
    }
  };
  paintSeg();
  const mode = (icon, title, sub, onclick) => h('button', { class: 'mode-btn', onclick }, h('div', { class: 'mi', html: ICONS[icon] }), h('div', {}, h('b', {}, title), h('span', {}, sub)));
  const page = h('div', { class: 'page' },
    h('div', { class: 'home' },
      h('div', { class: 'home-hero' }, boardEl),
      h('div', { class: 'home-hero' },
        h('div', { class: 'card play-card' },
          h('h2', {}, 'Play online'),
          grid,
          h('div', { class: 'row', style: { marginTop: '12px' } }, seg, h('div', { class: 'grow' }),
            h('button', { class: 'btn primary big', onclick: () => { location.hash = `#/online?tc=${encodeURIComponent(tc)}&rated=${rated ? 1 : 0}`; }, html: ICONS.globe + '<span>Find a game</span>' }))),
        h('div', { class: 'mode-list' },
          mode('robot', 'Play a bot', '14 bots from 250 to 3000, each with their own style', () => { location.hash = '#/bots'; }),
          mode('link', 'Play a friend', 'Make a private game and send the invite link', () => { location.hash = '#/online?friend=1&tc=' + encodeURIComponent(tc); }),
          mode('users', 'Pass and play', 'Two players on this device', () => { location.hash = '#/play/local'; }),
          mode('search', 'Analysis board', 'Explore any position with the engine, import a PGN', () => { location.hash = '#/analysis'; }),
          mode('chart', 'Your games', 'Review past games and see your accuracy', () => { location.hash = '#/history'; })))));
  app.append(page);
  const b = new Board(boardEl, { fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5' });
  b.setPosition('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5', { lastMove: ['b8', 'c6'], animate: false });
  b.root.style.setProperty('--board-size', '480px');
  b.setAutoShapes([{ from: 'f3', to: 'g5', color: 'rgba(244, 170, 40, .8)' }]);
  return { destroy() { b.destroy(); } };
}

// ---------- bots ----------
function botsPage() {
  let sel = botById(localStorage.getItem('sahurchess.bot')) || BOTS[0];
  let color = localStorage.getItem('sahurchess.botColor') || 'w';
  let tc = localStorage.getItem('sahurchess.botTc') || 'none';
  let hints = localStorage.getItem('sahurchess.botHints') === '1';
  let takebacks = localStorage.getItem('sahurchess.botTb') === '1';
  const side = h('div', { class: 'card bot-side' });
  const gridWrap = h('div');
  const tiers = [['Beginner', 0, 700], ['Intermediate', 701, 1400], ['Advanced', 1401, 2000], ['Master', 2001, 9999]];
  const paintGrid = () => {
    gridWrap.innerHTML = '';
    for (const [name, lo, hi] of tiers) {
      gridWrap.append(h('div', { class: 'bot-tier' }, name));
      const g = h('div', { class: 'bot-grid' });
      for (const b of BOTS.filter((x) => x.rating >= lo && x.rating <= hi)) {
        g.append(h('button', { class: 'bot-card' + (b === sel ? ' on' : ''), onclick: () => { sel = b; localStorage.setItem('sahurchess.bot', b.id); paintGrid(); paintSide(); } },
          h('div', { class: 'av', html: avatarSvg(b.avatar) }), h('b', {}, b.name), h('span', { class: 'rt' }, b.rating)));
      }
      gridWrap.append(g);
    }
  };
  const segOf = (opts, val, set) => {
    const s = h('div', { class: 'seg' });
    for (const [v, label] of opts) s.append(h('button', { class: v === val ? 'on' : '', onclick: () => { set(v); paintSide(); } }, label));
    return s;
  };
  const paintSide = () => {
    side.innerHTML = '';
    side.append(
      h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('div', { class: 'big-av', html: avatarSvg(sel.avatar) }),
        h('div', {}, h('h2', { style: { margin: '0 0 2px' } }, sel.name), h('div', { class: 'muted', style: { fontWeight: 700 } }, `Rating ${sel.rating}`), h('div', { class: 'faint', style: { fontSize: '13px' } }, sel.tagline))),
      h('div', { class: 'bio' }, sel.bio),
      h('div', {}, h('div', { class: 'opt-label' }, 'Play as'), segOf([['w', 'White'], ['random', 'Random'], ['b', 'Black']], color, (v) => { color = v; localStorage.setItem('sahurchess.botColor', v); })),
      h('div', {}, h('div', { class: 'opt-label' }, 'Clock'), segOf([['none', 'None'], ['3+2', '3+2'], ['5+0', '5+0'], ['10+0', '10+0'], ['15+10', '15+10']], tc, (v) => { tc = v; localStorage.setItem('sahurchess.botTc', v); })),
      h('div', {}, h('div', { class: 'opt-label' }, 'Help'),
        h('label', { class: 'check-row' }, h('input', { type: 'checkbox', checked: hints, onchange: (e) => { hints = e.target.checked; localStorage.setItem('sahurchess.botHints', hints ? '1' : '0'); } }), 'Allow hints'),
        h('label', { class: 'check-row' }, h('input', { type: 'checkbox', checked: takebacks, onchange: (e) => { takebacks = e.target.checked; localStorage.setItem('sahurchess.botTb', takebacks ? '1' : '0'); } }), 'Allow takebacks'),
        h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Games where you use hints or takebacks don\'t change your bot rating.')),
      h('button', { class: 'btn primary big', onclick: () => {
        const q = new URLSearchParams({ bot: sel.id, color, tc, hints: hints ? 1 : 0, tb: takebacks ? 1 : 0 });
        location.hash = '#/play/bot?' + q;
      }, html: ICONS.play + `<span>Play ${sel.name}</span>` }));
  };
  paintGrid();
  paintSide();
  app.append(h('div', { class: 'page' }, h('h1', {}, 'Play a bot'), h('div', { class: 'bot-layout' }, gridWrap, side)));
  Openings.load();
  return null;
}

// ---------- play (bot / local) ----------
function parseTc(s) {
  if (!s || s === 'none') return null;
  const [m, inc] = s.split('+').map(Number);
  if (!(m > 0)) return null;
  return { base: m * 60, inc: inc || 0 };
}

function playPage(parts, q) {
  if (parts[1] === 'bot') {
    const bot = botById(q.get('bot')) || BOTS[0];
    const color = ['w', 'b', 'random'].includes(q.get('color')) ? q.get('color') : 'w';
    return new BotGame(app, { bot, color, tc: parseTc(q.get('tc')), hints: q.get('hints') === '1', takebacks: q.get('tb') === '1' });
  }
  if (parts[1] === 'local') {
    return new LocalGame(app, { tc: parseTc(q.get('tc')), autoFlip: q.get('flip') === '1' });
  }
  location.hash = '#/';
  return null;
}

// ---------- games list ----------
function historyPage() {
  const list = History.listGames();
  const rows = h('div', { style: { display: 'grid', gap: '8px' } });
  if (!list.length) rows.append(h('p', { class: 'muted' }, 'No games yet. Finished games on this device show up here.'));
  for (const g of list) {
    const res = g.result === '1-0' ? '1-0' : g.result === '0-1' ? '0-1' : '½-½';
    const uc = g.userColor;
    let outcome = '';
    if (uc === 'w' || uc === 'b') outcome = g.result === '1/2-1/2' ? 'Draw' : ((g.result === '1-0') === (uc === 'w') ? 'Won' : 'Lost');
    const acc = g.review && g.review.accuracy ? ` · accuracy ${g.review.accuracy.w ?? '-'} / ${g.review.accuracy.b ?? '-'}` : '';
    rows.append(h('div', { class: 'card row', style: { padding: '12px 14px' } },
      h('div', { class: 'grow' },
        h('div', { style: { fontWeight: 700 } }, `${g.white.name}${g.white.rating ? ' (' + g.white.rating + ')' : ''} vs ${g.black.name}${g.black.rating ? ' (' + g.black.rating + ')' : ''}`),
        h('div', { class: 'muted', style: { fontSize: '13px' } }, `${res} ${outcome ? '· ' + outcome : ''} · ${g.mode === 'bot' ? 'Bot game' : g.mode === 'local' ? 'Pass and play' : g.mode === 'online' ? 'Online' : 'Imported'} · ${timeAgo(g.t)}${acc}`)),
      h('button', { class: 'btn small primary', onclick: () => { location.hash = '#/review/' + g.id; }, html: ICONS.chart + '<span>Review</span>' })));
  }
  app.append(h('div', { class: 'page', style: { maxWidth: '820px' } },
    h('div', { class: 'row' }, h('h1', { class: 'grow' }, 'Your games'), h('button', { class: 'btn small', onclick: () => { location.hash = '#/analysis?import=1'; }, html: ICONS.upload + '<span>Import PGN</span>' })),
    rows));
  return null;
}

// ---------- settings ----------
let showAllPieces = false;
function openSettings() {
  const body = h('div');
  const paint = () => {
    body.innerHTML = '';
    const themes = h('div', { class: 'theme-grid' });
    for (const [id, t] of Object.entries(S.BOARD_THEMES)) {
      themes.append(h('button', { class: 'theme-sw' + (S.get('board') === id ? ' on' : ''), onclick: () => { S.set('board', id); paint(); } },
        h('div', { class: 'mini' }, ...[t.light, t.dark, t.dark, t.light].map((c) => h('div', { style: { background: c } }))), h('span', {}, t.name)));
    }
    // 16 piece sets: show the first two rows, and all of them after "Show all" (or when the chosen set is further down).
    const pieces = h('div', { class: 'piece-grid' });
    const pieceIds = Object.keys(S.PIECE_SETS);
    const FIRST_PIECES = 10;
    const allPieces = showAllPieces || pieceIds.indexOf(S.get('pieces')) >= FIRST_PIECES;
    for (const id of allPieces ? pieceIds : pieceIds.slice(0, FIRST_PIECES)) {
      const p = S.PIECE_SETS[id];
      pieces.append(h('button', { class: 'piece-sw' + (S.get('pieces') === id ? ' on' : ''), title: `${p.name} by ${p.author}`, onclick: () => { S.set('pieces', id); paint(); } },
        h('div', { class: 'imgs' }, h('img', { src: S.pieceUrl('wN', id), alt: '' }), h('img', { src: S.pieceUrl('bQ', id), alt: '' })), h('span', {}, p.name)));
    }
    const morePieces = h('button', { class: 'btn small ghost more-sets', onclick: () => { showAllPieces = !allPieces; paint(); } },
      allPieces ? 'Show fewer' : `Show all ${pieceIds.length} sets`);
    const icons = h('div', { class: 'icon-grid' });
    for (const set of Object.values(ICON_SETS)) {
      icons.append(h('button', { class: 'icon-sw' + (S.get('iconSet') === set.id ? ' on' : ''), onclick: () => { S.set('iconSet', set.id); paint(); } },
        h('div', { class: 'imgs', html: ['swords', 'robot', 'chart', 'trophy', 'gear'].map((n) => iconSvg(n, set.id)).join('') }), h('span', {}, set.name)));
    }
    const toggle = (key, label, note) => h('label', { class: 'check-row' },
      h('input', { type: 'checkbox', checked: !!S.get(key), onchange: (e) => S.set(key, e.target.checked) }), h('span', {}, label, note ? h('span', { class: 'faint', style: { fontSize: '12px', display: 'block' } }, note) : null));
    const anim = h('div', { class: 'seg' });
    for (const [v, l] of [['off', 'Off'], ['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']]) anim.append(h('button', { class: S.get('animSpeed') === v ? 'on' : '', onclick: () => { S.set('animSpeed', v); paint(); } }, l));
    body.append(
      h('h2', {}, 'Settings'),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Board'), themes),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Pieces'), pieces, morePieces),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Icons'), icons),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Moving'),
        toggle('showDots', 'Show legal moves'), toggle('premoves', 'Allow premoves'), toggle('autoQueen', 'Always promote to a queen'),
        h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'muted' }, 'Animation'), anim)),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Display'),
        toggle('showCoords', 'Show coordinates'), toggle('figurines', 'Piece symbols in the move list'),
        toggle('showEvalBar', 'Eval bar', 'Bot, pass-and-play and analysis games. Never shown during rated games.'),
        toggle('liveLabels', 'Move ratings while playing', 'Bot, casual and pass-and-play games. Rated games show them after the game.'),
        toggle('lightEngine', 'Light engine', 'For Chromebooks and slower computers: the eval bar thinks less deeply, so the board stays smooth. Move ratings and reviews are not affected.')),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Chat'),
        toggle('publicChat', 'Public chat box', 'The chat with everyone on Sahur Chess, at the bottom right of the menu pages. T opens it.'),
        toggle('gameChat', 'Chat in online games', 'Talk to your opponent. Off: you see none of their messages.')),
      h('div', { class: 'set-group' }, h('div', { class: 'opt-label' }, 'Sound'), toggle('sound', 'Sounds on'),
        h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: S.get('volume'), style: { width: '100%', accentColor: 'var(--accent)' }, oninput: (e) => S.set('volume', +e.target.value), onchange: () => Sound.play('move') })),
      h('div', { class: 'foot', style: { justifyContent: 'space-between' } }, h('button', { class: 'btn small ghost', onclick: openCredits }, 'Credits and licences')));
    paintSound();
  };
  paint();
  modal(body);
}

// One line per licence: "MIT: Fantasy, Celtic, Spatial by Maurizio Monge", the licence name linking to its text.
function pieceCredits() {
  const byLicence = new Map();
  for (const ps of Object.values(S.PIECE_SETS)) {
    if (!byLicence.has(ps.licence)) byLicence.set(ps.licence, new Map());
    const byAuthor = byLicence.get(ps.licence);
    if (!byAuthor.has(ps.author)) byAuthor.set(ps.author, []);
    byAuthor.get(ps.author).push(ps.name);
  }
  const list = h('ul', { class: 'piece-credits' });
  for (const [lic, byAuthor] of byLicence) {
    list.append(h('li', {}, h('a', { href: S.LICENCE_URLS[lic], target: '_blank', rel: 'noopener' }, lic), ': ',
      [...byAuthor].map(([author, names]) => `${names.join(', ')} by ${author}`).join(' · ')));
  }
  return list;
}

function openCredits() {
  const p = (b, rest) => h('p', {}, h('b', {}, b), ' ', rest);
  modal(h('div', { class: 'credits' },
    h('h2', {}, 'Credits'),
    h('p', {}, 'Sahur Chess, its logo, colours and sounds were made for Hub CLP.'),
    p('Stockfish 19', ['by the Stockfish developers, GPL-3. Browser build stockfish.js by Nathan Rugg. ', h('a', { href: 'vendor/stockfish/COPYING.txt', target: '_blank' }, 'Licence'), ' · ', h('a', { href: 'https://github.com/nmrugg/stockfish.js', target: '_blank', rel: 'noopener' }, 'Source')]),
    p('chess.js', ['by Jeff Hlywa, BSD-2. ', h('a', { href: 'shared/chess.js.LICENSE.txt', target: '_blank' }, 'Licence')]),
    p('Pieces', 'from the Lichess project, files unchanged.'),
    pieceCredits(),
    p('Opening names', 'lichess-org/chess-openings, CC0 public domain.'),
    p('Icons', ['Lucide by Lucide Icons and Contributors, ISC (some icons from Feather by Cole Bemis, MIT) · Phosphor by Phosphor Icons, MIT · Tabler by Pawel Kuna, MIT. Licences: ',
      h('a', { href: 'vendor/icons/LICENSE-lucide.txt', target: '_blank' }, 'Lucide'), ' · ', h('a', { href: 'vendor/icons/LICENSE-phosphor.txt', target: '_blank' }, 'Phosphor'), ' · ', h('a', { href: 'vendor/icons/LICENSE-tabler.txt', target: '_blank' }, 'Tabler')]),
    p('Font', 'Inter by Rasmus Andersson, SIL Open Font License 1.1 (loaded from jsDelivr, the same file Hub CLP uses).'),
    p('Ratings', 'Glicko-2 by Mark Glickman. Accuracy formula published by Lichess.')));
}

route();
