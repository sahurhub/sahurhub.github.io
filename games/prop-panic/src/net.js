// PROP PANIC - the connection to the server, and who you are.
// Signed-in players use their SahurHub Chat account: on sahurhub.github.io this page shares the chat's sign-in through the
// browser's storage. Everyone else plays as a guest.
// The addresses below can only be changed from a page on this PC (localhost), so a link can never send a sign-in elsewhere.
const KEYS = { device: 'sahurhub.chat.device', session: 'sahurhub.chat.session', guest: 'proppanic.guest' };
export const params = new URLSearchParams(location.search);
export const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const dev = (k) => (local ? params.get(k) : null);

const CHAT_URL = dev('chat') || (local ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io');
const SERVER_URL = dev('server') || (local ? 'ws://localhost:10023' : 'wss://proppanic-79-72-86-205.nip.io');

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private window */ } },
};

const hex64 = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); };
function code(key) { let d = store.get(key); if (!d || !/^[a-f0-9]{64}$/.test(d)) { d = hex64(); store.set(key, d); } return d; }

// ?as=Name on localhost = a test account (only the test server accepts it). ?guest=1 = a new guest for this tab.
let tabGuest = dev('guest') ? hex64() : null;
let refused = false;                       // the server did not accept the sign-in: be a guest here, but never delete it (the chat decides that)
function session() {
  if (dev('as')) return { token: 'dev:' + dev('as'), device: 'dev' };
  if (tabGuest || refused) return null;
  const token = store.get(KEYS.session);
  return token ? { token, device: code(KEYS.device) } : null;
}
export const signedIn = () => !!session();

async function chatPost(path, body) {
  let res;
  try { res = await fetch(CHAT_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Could not reach SahurHub. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || 'Could not reach SahurHub. Try again in a moment.');
  return data;
}
export async function account(kind, name, password) { const d = await chatPost(kind === 'new' ? '/api/signup' : '/api/login', { name, password, device: code(KEYS.device) }); store.set(KEYS.session, d.token); refused = false; }
export function signOut() { store.del(KEYS.session); }

export class Net {
  constructor() { this.on = () => {}; this.status = 'off'; this.lag = 0; this.tries = 0; this.me = null; }

  connect() {
    clearTimeout(this.retry);
    this.status = 'connecting'; this.on({ t: 'net', status: this.status });
    if (local && params.has('local')) { this.startLocal(); return; }
    let ws;
    try { ws = new WebSocket(SERVER_URL); } catch { this.again(); return; }
    this.ws = ws;
    ws.onopen = () => { const s = session(); ws.send(JSON.stringify(s ? { t: 'hello', token: s.token, device: s.device } : { t: 'hello', guest: tabGuest || code(KEYS.guest) })); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.got(m); };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null; clearInterval(this.pinger);
      const was = this.status; this.status = 'off'; this.me = null;
      this.on({ t: 'net', status: 'off', was, code: e.code });
      if (e.code === 4001) { refused = true; this.connect(); return; }         // the sign-in was not accepted: come back as a guest
      if (e.code === 4002) return;                                           // opened in another tab
      this.again();
    };
  }

  got(m) {
    if (m.t === 'welcome') {
      this.me = m; this.status = 'on'; this.tries = 0;
      clearInterval(this.pinger); this.pinger = setInterval(() => this.ping(), 2000); this.ping();
      this.on({ t: 'net', status: 'on' });
    } else if (m.t === 'pong') { const r = performance.now() - m.c; this.lag = this.lag ? Math.min(r, this.lag * 0.8 + r * 0.2) : r; return; }
    this.on(m);
  }

  ping() { this.send({ t: 'ping', c: performance.now() }); }
  again() { this.tries++; clearTimeout(this.retry); this.retry = setTimeout(() => this.connect(), Math.min(10000, 500 * 2 ** Math.min(this.tries, 5)) + Math.random() * 300); }
  reconnect() { const w = this.ws; this.ws = null; if (w) { w.onclose = null; try { w.close(); } catch { /* closed */ } } this.me = null; clearInterval(this.pinger); this.connect(); }
  send(m) { if (this.hub) { this.hub(m); return true; } if (this.ws && this.ws.readyState === 1 && this.status === 'on') { this.ws.send(JSON.stringify(m)); return true; } return false; }

  // ?local on localhost: the whole match runs inside this page, for quick tests without a server.
  async startLocal() {
    const { LocalHub } = await import('/tools/local-hub.js');
    const hub = new LocalHub((m) => this.got(m), +params.get('lag') || 0);
    this.hub = (m) => hub.receive(m);
    window.hub = hub;
    this.got({ t: 'welcome', name: params.get('as') || 'You', guest: false });
  }
}
