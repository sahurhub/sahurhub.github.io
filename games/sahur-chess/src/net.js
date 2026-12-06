// Connection to the Sahur Chess server + SahurHub accounts.
// Online play uses the SahurHub Chat account. On sahurhub.github.io the game shares the chat's sign-in through
// the browser's storage, so signing in to one signs you in to both. Without an account you play as a guest.
const KEYS = { device: 'sahurhub.chat.device', session: 'sahurhub.chat.session', guest: 'sahurchess.guest', me: 'sahurchess.me' };
const params = new URLSearchParams(location.search);
const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

// ?chat= and ?server= only work on localhost, so a link can never send a SahurHub sign-in to another server.
export const CHAT_URL = (local && params.get('chat')) || (local ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io');
// The test copy runs on port 10019 and is reached from a local preview through an SSH tunnel.
export const SERVER_URL = (local && params.get('server')) || (local ? 'ws://localhost:10019' : 'wss://sahurchess-79-72-86-205.nip.io');
export const API_URL = SERVER_URL.replace(/^ws/, 'http');

const randomHex = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); };

export function chatDevice() {
  let d = store.get(KEYS.device);
  if (!d || !/^[a-f0-9]{64}$/.test(d)) { d = randomHex(); store.set(KEYS.device, d); }
  return d;
}
function guestCode() {
  let g = store.get(KEYS.guest);
  if (!g || !/^[a-f0-9]{64}$/.test(g)) { g = randomHex(); store.set(KEYS.guest, g); }
  return g;
}
// The current SahurHub sign-in, or null. On localhost, ?as=Name uses a test account (test server only).
export function chatSession() {
  if (local && params.get('as')) return { token: 'dev:' + params.get('as'), device: 'dev' };
  const token = store.get(KEYS.session);
  return token ? { token, device: chatDevice() } : null;
}
export const signedIn = () => !!chatSession();

async function chatPost(path, body) {
  let res;
  try { res = await fetch(CHAT_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Could not reach SahurHub. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || 'Could not reach SahurHub. Try again in a moment.');
  return data;
}
export async function chatLogin(name, password) {
  const d = await chatPost('/api/login', { name, password, device: chatDevice() });
  store.set(KEYS.session, d.token);
  net.reconnect();
  return d;
}
export async function chatSignup(name, password) {
  const d = await chatPost('/api/signup', { name, password, device: chatDevice() });
  store.set(KEYS.session, d.token);
  net.reconnect();
  return d;
}
export function signOut() {
  store.del(KEYS.session);
  store.del(KEYS.me);
  net.reconnect();
}

// Last known "me" (name and ratings), so the top bar can show it before the server answers.
export function cachedMe() { try { return JSON.parse(store.get(KEYS.me)); } catch { return null; } }

// Read-only web API (profiles, leaderboard, finished games).
export async function api(path) {
  let res;
  try { res = await fetch(API_URL + path); } catch { throw new Error('Could not reach the Sahur Chess server.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---------------------------------------------------------------------------------------------
// One WebSocket for the whole app, opened when a page first needs it, reconnecting on its own.
class Net {
  constructor() {
    this.ws = null;
    this.status = 'idle';   // idle | connecting | open | closed
    this.me = null;
    this.handlers = new Map(); // type -> Set(fn)
    this.queue = [];
    this.lag = 0;
    this.tries = 0;
    this.lobby = null;
    this._ready = null;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }
  emit(type, msg) {
    for (const fn of [...(this.handlers.get(type) || [])]) { try { fn(msg); } catch (e) { console.warn('net handler', type, e); } }
    for (const fn of [...(this.handlers.get('*') || [])]) { try { fn(msg); } catch (e) { console.warn(e); } }
  }

  // Resolves with the welcome message once signed in (as a player or a guest).
  ready() {
    if (this.status === 'open' && this.me) return Promise.resolve(this.me);
    if (!this._ready) this._ready = new Promise((res) => { this._resolve = res; });
    if (this.status === 'idle' || this.status === 'closed') this.connect();
    return this._ready;
  }

  connect() {
    clearTimeout(this.retryT);
    this.status = 'connecting';
    this.emit('status', { t: 'status', status: this.status });
    let ws;
    try { ws = new WebSocket(SERVER_URL); } catch { this.scheduleRetry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      const s = chatSession();
      ws.send(JSON.stringify(s ? { t: 'hello', token: s.token, device: s.device } : { t: 'hello', guest: guestCode() }));
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'welcome') {
        this.me = m;
        this.status = 'open';
        this.tries = 0;
        store.set(KEYS.me, JSON.stringify(m.me));
        const q = this.queue; this.queue = [];
        q.forEach((x) => this.send(x));
        this.startPing();
        if (this._resolve) { this._resolve(m); this._resolve = null; this._ready = null; }
        this.emit('status', { t: 'status', status: this.status });
      }
      if (m.t === 'pong') { this.lag = Math.max(0, Math.round(performance.now() - m.c)); return; }
      if (m.t === 'lobby') this.lobby = m;
      if (m.t === 'botgame' && m.ok && this.me && this.me.me && this.me.me.ratings) {
        // Keep the remembered account up to date, so the new bot rating shows straight away.
        const r = this.me.me.ratings;
        r.bot = { ...(r.bot || {}), rating: m.rating, prov: m.prov, games: ((r.bot && r.bot.games) || 0) + 1 };
        store.set(KEYS.me, JSON.stringify(this.me.me));
      }
      if (m.t === 'error' && m.code === 'auth') { store.del(KEYS.session); store.del(KEYS.me); this.emit('signedout', m); }
      this.emit(m.t, m);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.status = 'closed';
      this.me = null;
      clearInterval(this.pingT);
      this.emit('status', { t: 'status', status: this.status, code: e.code });
      if (e.code === 4001) { this.connect(); return; } // sign-in ran out: straight back in as a guest
      this.scheduleRetry();
    };
    ws.onerror = () => {};
  }

  scheduleRetry() {
    this.tries++;
    const wait = Math.min(15000, 600 * 2 ** Math.min(this.tries, 5)) + Math.random() * 400;
    this.retryT = setTimeout(() => this.connect(), wait);
  }

  reconnect() {
    if (this.status === 'idle') return; // nothing open yet: the next page that needs it connects
    const old = this.ws;
    this.ws = null;
    if (old) { old.onclose = null; try { old.close(); } catch { /* closed */ } }
    this.me = null;
    this.connect();
  }

  startPing() {
    clearInterval(this.pingT);
    const ping = () => this.send({ t: 'ping', c: performance.now(), lag: this.lag });
    ping();
    this.pingT = setInterval(ping, 5000);
  }

  // Messages sent while not connected wait for the next connection (only the latest few).
  send(msg) {
    if (this.ws && this.ws.readyState === 1 && this.me) { this.ws.send(JSON.stringify(msg)); return true; }
    if (msg.t !== 'ping') { this.queue.push(msg); if (this.queue.length > 20) this.queue.shift(); }
    if (this.status === 'idle') this.connect();
    return false;
  }
}

export const net = new Net();
