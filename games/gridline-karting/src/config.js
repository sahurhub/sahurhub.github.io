// Gridline Karting - configuration and URL flags.
const q = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

export const VERSION = '1.0.0';
export const GAME_NAME = 'Gridline Karting';

export const FLAGS = {
  mute: q.has('mute'),                     // no sound at all (always used for tests)
  test: LOCAL && q.has('test'),            // the test harness may drive the game (this PC only)
  fps: q.has('fps'),                       // show the FPS counter even if it is off in Settings
  quality: q.get('quality'),               // low | medium | high (does not change saved settings)
  testWorld: LOCAL && q.has('testworld'),  // flat physics test world
  track: LOCAL ? q.get('track') : null,    // tests: jump straight onto this track
  kart: LOCAL ? q.get('kart') : null,      // tests: this kart type
  as: LOCAL ? q.get('as') : null,          // test account name (test server only)
  dev: LOCAL,
};

// Game server. On this PC the game talks to the TEST copy through an SSH tunnel
// (ssh -N -L 10015:127.0.0.1:10015 -L 10002:127.0.0.1:10002 ...). ?server= only works on localhost,
// so a link can never send a chat sign-in anywhere else.
export const SERVER = {
  url: (FLAGS.dev && q.get('server')) || (FLAGS.dev ? 'http://localhost:10015' : 'https://karting-79-72-86-205.nip.io'),
  chatUrl: FLAGS.dev ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io',
};

export const BASE = new URL('../', import.meta.url).href; // the game folder (client/)
export const asset = (p) => BASE + 'assets/' + p;
