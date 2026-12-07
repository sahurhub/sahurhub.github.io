// PROP PANIC - the numbers that decide how a match plays. Used by the browser and the server.
export const VERSION = 1;

export const RULES = {
  maxPlayers: 16,
  publicFill: 8,          // public matches are filled with bots up to this many players
  playersPerSeeker: 4,    // 1 seeker for every 4 players, at least 1
  waitPublic: 10,         // seconds before the first round of a public match
  hideTime: 30,
  seekTime: 300,
  endTime: 12,            // results
  panicTime: 60,          // the last minute: hiders panic faster

  // seekers
  nerve: 100,
  nerveWrong: 12,         // hitting a real object costs this much
  nerveBack: 1.5,         // comes back per second
  nerveAfter: 50,         // what you start again with after a backfire
  nerveRight: 25,         // hitting a hider gives this much back
  jellyTime: 10,          // seconds stuck in jelly when nerve runs out
  jellyMore: 4,           // each time in the same round takes this much longer
  fireSteps: 20,          // movement steps (1/60 s) between shots
  range: 45,

  // hiders
  copyRange: 3.4,         // how close you must be to an object to turn into it
  boostTime: 2.2,         // a hider who is hit runs faster for this long
  caughtTime: 3,          // seconds between being caught and coming back as a seeker
  panicBase: 1 / 80,      // how fast panic fills per second with nobody near
  panicNear: 1 / 16,      // extra when a seeker is right next to you
  panicRange: 7,
  panicLate: 2.4,         // times faster in the last minute
  whistleWait: 4,         // seconds between whistles
  hearing: 26,            // how far away squeaks and whistles can be heard

  // points (this match only, nothing is saved)
  ptsCatch: 20, ptsHit: 3, ptsSurvive: 30, ptsTen: 2, ptsWhistle: 5,
};

export const MOVE = {
  dt: 1 / 60,
  gravity: 19,
  jump: 6.5,
  step: 0.36,             // how high you can step up without jumping
  accel: 46,
  airAccel: 16,
  fidget: { r: 0.34, h: 1.42, eye: 1.18, speed: 4.9 },
  propSpeed: 4.5,
  boost: 1.4,
};

// key bits in an input step
export const K = { F: 1, B: 2, L: 4, R: 8, JUMP: 16, FIRE: 32 };

// flags on a character in a snapshot
export const FL = { SEEKER: 1, JELLY: 2, BLIND: 4, GROUND: 8, BOOST: 16 };

export const PLAYER_COLOURS = ['#70d6ff', '#ff8fab', '#ffd32a', '#7bed9f', '#c8a2ff', '#ff9f43', '#5ee0d0', '#ff6b6b', '#a3e635', '#8fa8ff', '#ffb3e6', '#e0a366', '#4cd964', '#f78fb3', '#63cdda', '#f5cd79'];

export function seekerCount(n, wanted = 0) {
  const auto = Math.max(1, Math.floor(n / RULES.playersPerSeeker));
  return Math.max(1, Math.min(n - 1, wanted || auto));
}

// Body shape of a player: their own round shape, or the object they have turned into.
export function bodyOf(prop) {
  if (!prop) return MOVE.fidget;
  const b = prop.bounds, w = Math.min(b[3] - b[0], b[5] - b[2]);
  const h = Math.max(0.16, b[4]);
  return { r: Math.max(0.1, Math.min(0.5, w / 2 * 0.94)), h, eye: h * 0.8, speed: MOVE.propSpeed };
}
