// Gridline Karting - game rules shared by the game and the server.
export const KART_IDS = ['outdoor', 'indoor', 'hybrid'];
export const TRACK_IDS = ['outdoor', 'indoor', 'hybrid'];

// "Home tracks, same kart only" (the user's choice): which karts may race where.
export const KART_TRACKS = {
  outdoor: ['outdoor', 'hybrid'],
  indoor: ['indoor', 'hybrid'],
  hybrid: ['outdoor', 'indoor', 'hybrid'],
};
export const canRace = (kart, track) => !!(KART_TRACKS[kart] && KART_TRACKS[kart].includes(track));
export const kartsFor = (track) => KART_IDS.filter((k) => canRace(k, track));

export const MAX_KARTS = 8;
export const LAP_OPTIONS = [1, 2, 3, 5, 8, 10, 15];
export const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const WEATHER = ['dry', 'wet', 'changing'];
export const AI_LEVELS = ['easy', 'medium', 'hard'];

// Laps faster than this are refused by the leaderboard (kart/track; about 20% under what the Hard
// AI manages: measured 2026-11-27 outdoor/outdoor 46.9 s, indoor/indoor 22.5 s, hybrid/hybrid 27.2 s).
export const MIN_LAP_MS = {
  'outdoor/outdoor': 36000, 'outdoor/hybrid': 19000,
  'indoor/indoor': 17000, 'indoor/hybrid': 21000,
  'hybrid/outdoor': 39000, 'hybrid/indoor': 17000, 'hybrid/hybrid': 20000,
};

// Kart colours (body panels) and suit colours, one per grid slot.
export const COLOURS = [
  { name: 'Lime', body: '#b8e62a', suit: '#1b1f24' },
  { name: 'Blue', body: '#1f6fe0', suit: '#e9eef5' },
  { name: 'Red', body: '#d8262c', suit: '#f2f2f2' },
  { name: 'Orange', body: '#ff7a1a', suit: '#20242a' },
  { name: 'White', body: '#f1f3f5', suit: '#c8202a' },
  { name: 'Purple', body: '#7b3fe0', suit: '#f4c21f' },
  { name: 'Teal', body: '#0fb5a6', suit: '#202428' },
  { name: 'Black', body: '#25282d', suit: '#ff6a1a' },
];
