// SKIDFIRE - the connection to the server, and who you are.
// Signed-in players use their SahurHub Chat account: on sahurhub.github.io this page shares the chat's sign-in through the
// browser's storage. Everyone else plays as a guest.
// The addresses below can only be changed from a page on this PC (localhost), so a link can never send a sign-in elsewhere.
const KEYS = { device: 'sahurhub.chat.device', session: 'sahurhub.chat.session', guest: 'skidfire.guest' };
export const params = new URLSearchParams(location.search);
export const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const dev = (k) => (local ? params.get(k) : null);

const SERVER_URL = dev('server') || (local ? 'ws://localhost:10025' : 'wss://skidfire-79-72-86-205.nip.io');

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private window */ } },
};

const hex64 = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); };
function code(key) { let d = store.get(key); if (!d || !/^[a-f0-9]{64}$/.test(d)) { d = hex64(); store.set(key, d); } return d; }

// ?as=Name on localhost = a test account (only the test server accepts it). ?guest=1 = a new guest for this tab.
const tabGuest = dev('guest') ? hex64() : null;
let refused = false;                       // the server did not accept the sign-in: be a guest here, but never delete it (the chat decides that)
function session() {
  if (dev('as')) return { token: 'dev:' + dev('as'), device: 'dev' };
  if (tabGuest || refused) return null;
  const token = store.get(KEYS.session);
  return token ? { token, device: code(KEYS.device) } : null;
}

export class Net {
  constructor() { this.on = () => {}; this.status = 'off'; this.lag = 0; this.tries = 0; this.me = null; this.extra = {}; }

  connect() {
    clearTimeout(this.retry);
    if (this.ws) return;
    this.status = 'connecting'; this.on({ t: 'net', status: this.status });
    let ws;
    try { ws = new WebSocket(SERVER_URL); } catch { this.again(); return; }
    this.ws = ws;
    ws.onopen = () => { const s = session(); ws.send(JSON.stringify({ t: 'hello', ...(s ? { token: s.token, device: s.device } : { guest: tabGuest || code(KEYS.guest) }), ...this.extra })); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.got(m); };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null; clearInterval(this.pinger);
      const was = this.status; this.status = 'off'; this.me = null;
      this.on({ t: 'net', status: 'off', was, code: e.code });
      if (e.code === 4001 || e.code === 4004) { refused = true; this.on({ t: 'note', msg: e.code === 4001 ? 'Your SahurHub sign-in has run out, so you are playing as a guest. Sign in to SahurHub Chat again to use your name.' : 'SahurHub sign-in is not working right now, so you are playing as a guest.' }); this.connect(); return; }      // come back as a guest
      if (e.code === 4002 || e.code === 4003) return;                         // opened in another tab, or banned
      this.again();
    };
  }

  got(m) {
    if (m.t === 'welcome') {
      this.me = m; this.status = 'on'; this.tries = 0;
      clearInterval(this.pinger); this.pinger = setInterval(() => this.ping(), 2000); this.ping();
      this.on({ t: 'net', status: 'on' });
    } else if (m.t === 'pong') { const r = performance.now() - m.c; this.lag = this.lag ? Math.min(r, this.lag * 0.8 + r * 0.2) : r; this.send({ t: 'lag', ms: this.lag }); return; }
    this.on(m);
  }

  ping() { this.send({ t: 'ping', c: performance.now() }); }
  again() { this.tries++; clearTimeout(this.retry); this.retry = setTimeout(() => this.connect(), Math.min(10000, 500 * 2 ** Math.min(this.tries, 5)) + Math.random() * 300); }
  send(m) { if (this.ws && this.ws.readyState === 1 && this.status === 'on') { this.ws.send(JSON.stringify(m)); return true; } return false; }
  get signedIn() { return !!session(); }
}
