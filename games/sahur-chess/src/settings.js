// Player settings, saved in this browser (localStorage "sahurchess.settings").

export const BOARD_THEMES = {
  ember:  { name: 'Ember',  light: '#f1e4cc', dark: '#b9805a' },
  dusk:   { name: 'Dusk',   light: '#e9e2f4', dark: '#8a78bb' },
  ocean:  { name: 'Ocean',  light: '#dfe9ef', dark: '#6b90ae' },
  walnut: { name: 'Walnut', light: '#efd9b6', dark: '#a87b55' },
  slate:  { name: 'Slate',  light: '#d6d9df', dark: '#78818f' },
  rose:   { name: 'Rose',   light: '#f5e3e1', dark: '#c48882' },
  night:  { name: 'Night',  light: '#a9a5ba', dark: '#565068' },
  sand:   { name: 'Sand',   light: '#f3ebd8', dark: '#c9ae7d' },
};

// Piece sets, all from the Lichess project (lichess-org/lila, public/piece), files unchanged. Most allow any use; the
// CC BY-NC-SA / CC BY-NC ones are for non-commercial use only (the user agreed to them on 2026-12-04: SahurHub is free).
// New ones: tools\get-pieces.ps1 downloads them, tools\check-pieces.ps1 checks them and copies them to pieces/.
// ext: file type when it is not svg. The order here is the order in Settings (best-known modern sets first).
const NC = 'CC BY-NC-SA 4.0';
export const PIECE_SETS = {
  cburnett:   { name: 'Classic', author: 'Colin M.L. Burnett', licence: 'GPLv2+' },
  staunty:    { name: 'Staunty', author: 'sadsnake1', licence: NC },
  maestro:    { name: 'Maestro', author: 'sadsnake1', licence: NC },
  california: { name: 'California', author: 'Jerry S.', licence: NC },
  cardinal:   { name: 'Cardinal', author: 'sadsnake1', licence: NC },
  tatiana:    { name: 'Tatiana', author: 'sadsnake1', licence: NC },
  gioco:      { name: 'Gioco', author: 'sadsnake1', licence: NC },
  merida:     { name: 'Merida', author: 'Armando Hernandez Marroquin', licence: 'GPLv2+' },
  chessnut:   { name: 'Chessnut', author: 'Alexis Luengas', licence: 'Apache 2.0' },
  fantasy:    { name: 'Fantasy', author: 'Maurizio Monge', licence: 'MIT' },
  celtic:     { name: 'Celtic', author: 'Maurizio Monge', licence: 'MIT' },
  spatial:    { name: 'Spatial', author: 'Maurizio Monge', licence: 'MIT' },
  papercut:   { name: 'Papercut', author: 'Nikolay Anzarov', licence: 'CC BY 4.0' },
  fresca:     { name: 'Fresca', author: 'sadsnake1', licence: NC },
  dubrovny:   { name: 'Dubrovny', author: 'sadsnake1', licence: NC },
  icpieces:   { name: 'IC Pieces', author: 'sadsnake1', licence: NC },
  caliente:   { name: 'Caliente', author: 'avi', licence: NC },
  cooke:      { name: 'Cooke', author: 'fejfar', licence: NC },
  monarchy:   { name: 'Monarchy', author: 'slither77', licence: NC, ext: 'webp' },
  chessboart: { name: 'ChessboArt', author: 'Michał Fudalej / ChessboArt', licence: NC },
  'minimal-warmth': { name: 'Warmth', author: 'blunder_reign', licence: NC },
  firi:       { name: 'Firi', author: 'James Faure', licence: 'CC BY 4.0' },
  totoy:      { name: 'Totoy', author: 'Kosal Sen', licence: 'CC BY 4.0' },
  rhosgfx:    { name: 'Rhos', author: 'RhosGFX', licence: 'CC0 1.0' },
  mpchess:    { name: 'MPChess', author: 'Maxime Chupin', licence: 'GPLv3+' },
  pirouetti:  { name: 'Pirouetti', author: 'pirouetti', licence: 'AGPLv3+' },
  anarcandy:  { name: 'Anarcandy', author: 'caderek', licence: NC },
  horsey:     { name: 'Horsey', author: 'cham and michael1241', licence: NC },
  pixel:      { name: 'Pixel', author: 'therealqtpi', licence: 'AGPLv3+' },
  xkcd:       { name: 'xkcd', author: 'Randall Munroe', licence: 'CC BY-NC 2.5' },
  letter:     { name: 'Letter', author: 'usolando', licence: 'AGPLv3+' },
  shapes:     { name: 'Shapes', author: 'flugsio', licence: 'CC BY-SA 4.0' },
  'kiwen-suwi': { name: 'Kiwen-suwi', author: 'neverRare', licence: 'CC BY 4.0' },
};

// Where each licence can be read (linked from Credits).
export const LICENCE_URLS = {
  'GPLv2+': 'https://www.gnu.org/licenses/gpl-2.0.txt',
  'GPLv3+': 'https://www.gnu.org/licenses/gpl-3.0.txt',
  'AGPLv3+': 'https://www.gnu.org/licenses/agpl-3.0.txt',
  'Apache 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'MIT': 'https://github.com/maurimo/chess-art/blob/main/LICENSE',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC BY-NC-SA 4.0': 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  'CC BY-NC 2.5': 'https://creativecommons.org/licenses/by-nc/2.5/',
};

const DEFAULTS = {
  board: 'ember',
  pieces: 'cburnett',
  sound: true,
  volume: 0.7,
  showDots: true,
  showCoords: true,
  premoves: true,
  autoQueen: false,
  animSpeed: 'normal', // off | fast | normal | slow
  showEvalBar: true,    // bot, local and analysis games only (never in rated games)
  liveLabels: true,     // move labels during bot/casual/local games
  figurines: true,
  iconSet: 'lucide',    // lucide | phosphor | tabler (see iconsets.js)
  // Chromebooks and other slower computers: the eval bar thinks less deeply during games, so the
  // board stays smooth while a bot is thinking. On by default when the computer has 4 or fewer cores.
  lightEngine: (navigator.hardwareConcurrency || 4) <= 4,
};

// How deep the eval bar / engine lines go on the shown position.
export function focusDepth(analysisBoard = false) {
  if (analysisBoard) return current.lightEngine ? 18 : 22;
  return current.lightEngine ? 14 : 18;
}

const KEY = 'sahurchess.settings';
let current = { ...DEFAULTS };
try { Object.assign(current, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* ignore */ }
if (!BOARD_THEMES[current.board]) current.board = DEFAULTS.board;
if (!PIECE_SETS[current.pieces]) current.pieces = DEFAULTS.pieces;
if (!['lucide', 'phosphor', 'tabler'].includes(current.iconSet)) current.iconSet = DEFAULTS.iconSet;
if (new URLSearchParams(location.search).has('mute')) current.sound = false;

const listeners = new Set();

export function get(k) { return current[k]; }
export function all() { return { ...current }; }
export function set(k, v) {
  current[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
  apply();
  listeners.forEach((fn) => fn(k, v));
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function pieceUrl(code, set = current.pieces) {
  // code like "wK" or "bP"
  return `pieces/${set}/${code}.${PIECE_SETS[set]?.ext || 'svg'}`;
}

export function animMs() {
  return { off: 0, fast: 90, normal: 160, slow: 260 }[current.animSpeed] ?? 160;
}

export function apply() {
  const t = BOARD_THEMES[current.board];
  const r = document.documentElement.style;
  r.setProperty('--sq-light', t.light);
  r.setProperty('--sq-dark', t.dark);
  r.setProperty('--coord-on-light', t.dark);
  r.setProperty('--coord-on-dark', t.light);
  r.setProperty('--anim', animMs() + 'ms');
}
