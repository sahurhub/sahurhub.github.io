// Connection to the game. Two kinds with the same interface:
//   OnlineNet - WebSocket to the Node server (online, shared world, server saves your progress)
//   LocalNet  - runs the same rules (shared/sim.js) inside the browser (offline / solo, saves in the browser)
// Both: send(msg), poll() -> messages received since the last poll, close(), and .status.
import { Sim } from '../shared/sim.js';
import { PAY } from '../shared/data.js';

// ---- SahurHub accounts ------------------------------------------------------------------------
// Online play uses the SahurHub Chat account. The game shares the chat's sign-in through the
// browser's storage on sahurhub.github.io, so signing in to one signs you in to both.
const KEYS = { device: 'sahurhub.chat.device', session: 'sahurhub.chat.session' };
const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const params = new URLSearchParams(location.search);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
// ?chat= and ?server= only work on localhost, so a link can never send a SahurHub sign-in to another server.
export const CHAT_URL = (local && params.get('chat')) || (local ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io');

export function chatDevice() {
  let d = store.get(KEYS.device);
  if (!d || !/^[a-f0-9]{64}$/.test(d)) {
    const b = new Uint8Array(32); crypto.getRandomValues(b);
    d = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    store.set(KEYS.device, d);
  }
  return d;
}
// The current sign-in, or null. On localhost, ?as=Name uses a test account (test server only).
export function chatSession() {
  if (local && params.get('as')) return { token: 'dev:' + params.get('as'), device: 'dev' };
  const token = store.get(KEYS.session);
  return token ? { token, device: chatDevice() } : null;
}
async function chatPost(path, body) {
  let res;
  try { res = await fetch(CHAT_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Could not reach SahurHub. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || 'Could not reach SahurHub. Try again in a moment.');
  return data;
}
export async function chatLogin(name, password) { const d = await chatPost('/api/login', { name, password, device: chatDevice() }); store.set(KEYS.session, d.token); return d; }
export async function chatSignup(name, password) { const d = await chatPost('/api/signup', { name, password, device: chatDevice() }); store.set(KEYS.session, d.token); return d; }

export class OnlineNet {
  constructor(url) {
    this.url = url; this.queue = []; this.status = 'connecting'; this.closeReason = '';
    this.ws = new WebSocket(url);
    this.ws.onopen = () => { this.status = 'open'; this.onOpen?.(); };
    this.ws.onmessage = (e) => { try { this.queue.push(JSON.parse(e.data)); } catch { /* ignore bad data */ } };
    this.ws.onclose = (e) => { this.status = 'closed'; this.closeReason = e.reason || ''; this.onClose?.(e); };
    this.ws.onerror = () => {};
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  poll() { const q = this.queue; this.queue = []; return q; }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

const SAVE_KEY = 'pizzaplace.offline.v1';

export class LocalNet {
  constructor({ name, dev = false, nosave = false }) {
    this.queue = []; this.status = 'open'; this.nosave = nosave;
    this.sim = new Sim({
      send: (id, m) => this.queue.push(m),
      broadcast: (m) => this.queue.push(m),
      save: (p) => this.save(p),
      dev,
    });
    let profile = null;
    if (!nosave) { try { profile = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { profile = null; } }
    if (!profile || typeof profile !== 'object') profile = { money: PAY.startMoney };
    profile.name = name || profile.name || 'Player';
    this.profile = profile;
    this.sim.addPlayer(1, profile);
    this.last = performance.now();
    // the sim ticks 20 times a second, even when the tab is in the background
    this.timer = setInterval(() => this.tick(), 50);
  }
  tick() {
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    if (dt < 0.02) return;   // called from both the timer and the frame loop
    this.last = now;
    dt = Math.min(dt, 1);
    while (dt > 0) { const s = Math.min(dt, 0.1); this.sim.update(s); dt -= s; }
  }
  save(p) {
    if (this.nosave) return;
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ } }, 300);
  }
  send(m) { this.sim.handle(1, m); }
  poll() { const q = this.queue; this.queue = []; return q; }
  close() { clearInterval(this.timer); this.save(this.profile); this.status = 'closed'; }
}

// Where the online server lives. Test copy through an SSH tunnel when the page is on localhost.
export function defaultServer() {
  const q = local && params.get('server');
  if (q) return q;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') return 'ws://localhost:10017';
  return 'wss://pizzaplace-79-72-86-205.nip.io';
}
