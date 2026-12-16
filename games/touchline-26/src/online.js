// TOUCHLINE 26 - online play, built the same way as Turbo Town: Hub CLP Chat sign-in,
// parties with a code (the leader picks the stadium, the pitch and the clubs), public
// matchmaking, a public chat and a party chat (src/chat.js).
// The server runs every match with this game's own code. This file draws what the server
// sends, moves your own player straight away (so it feels instant) and sends what you do.
const NET_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const NET_Q = new URLSearchParams(location.search);
// ?server= and ?as= (test accounts) only work on this computer: on the real site a link must
// never be able to send a player's sign-in to another server.
const SERVER = {
 url: (NET_LOCAL && NET_Q.get('server')) || (NET_LOCAL ? 'http://localhost:10029' : 'https://touchline-79-72-86-205.nip.io'),
 chatUrl: NET_LOCAL ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io',
};
const CHAT_STORE = { device: 'sahurhub.chat.device', session: 'sahurhub.chat.session' };
const netStore = {
 get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
 set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};
function chatDevice() {
 let d = netStore.get(CHAT_STORE.device);
 if (!d || !/^[a-f0-9]{64}$/.test(d)) {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  d = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  netStore.set(CHAT_STORE.device, d);
 }
 return d;
}
function chatSession() {
 const test = NET_Q.get('as');
 if (NET_LOCAL && test) return { token: 'dev:' + test, device: 'dev' }; // test accounts (test server only)
 const token = netStore.get(CHAT_STORE.session);
 return token ? { token, device: chatDevice() } : null;
}
async function chatPost(path, body) {
 const res = await fetch(SERVER.chatUrl + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
 const data = await res.json().catch(() => ({}));
 if (!res.ok || data.error) throw new Error(data.error || 'Could not reach Hub CLP Chat. Try again in a moment.');
 return data;
}
async function chatLogin(name, password) { const d = await chatPost('/api/login', { name, password, device: chatDevice() }); netStore.set(CHAT_STORE.session, d.token); return d; }
async function chatSignup(name, password) { const d = await chatPost('/api/signup', { name, password, device: chatDevice() }); netStore.set(CHAT_STORE.session, d.token); return d; }

// The connection to the Touchline server (the same as Turbo Town's).
class Net {
 constructor(url) {
  this.url = url.replace(/^http/, 'ws') + '/ws';
  this.handlers = new Map(); this.pending = new Map(); this.rid = 1; this.offset = 0; this.rtt = 100; this.status = 'offline'; this.wantOpen = false;
 }
 on(t, fn) { if (!this.handlers.has(t)) this.handlers.set(t, []); this.handlers.get(t).push(fn); }
 emit(t, m) { for (const fn of [...(this.handlers.get(t) || [])]) fn(m); }
 setStatus(s, detail) { this.status = s; this.emit('status', { status: s, detail }); }
 // resolves with the welcome message, rejects if the sign-in is refused
 connect(session) {
  this.session = session; this.wantOpen = true;
  return new Promise((resolve, reject) => { this.firstResolve = resolve; this.firstReject = reject; this.open(); });
 }
 open() {
  if (this.ws) { try { this.ws.close(); } catch (e) { /* */ } }
  this.setStatus('connecting');
  let ws;
  try { ws = new WebSocket(this.url); } catch (e) { this.retry(); return; }
  this.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: this.session.token, device: this.session.device, v: 1 }));
  ws.onmessage = (ev) => {
   let m;
   try { m = JSON.parse(ev.data); } catch (e) { return; }
   if (m.t === 'welcome') {
    this.me = m.me; this.offset = m.serverTime - Date.now(); this.tries = 0; this.setStatus('online'); this.syncClock();
    if (this.firstResolve) { this.firstResolve(m); this.firstResolve = this.firstReject = null; }
   } else if (m.t === 'helloFail') {
    this.wantOpen = false; this.setStatus('signedout', m.reason);
    if (this.firstReject) { this.firstReject(new Error(m.reason)); this.firstResolve = this.firstReject = null; }
   } else if (m.t === 'res') {
    const p = this.pending.get(m.rid);
    if (p) { this.pending.delete(m.rid); clearTimeout(p.timer); if (m.ok) p.resolve(m.data); else p.reject(new Error(m.error || 'The server said no.')); }
   } else if (m.t === 'pong') {
    const now = Date.now(), rtt = now - m.c;
    if (rtt < this.rtt * 1.5 || this.pongs < 3) { this.rtt = this.rtt * 0.7 + rtt * 0.3; this.offset = m.s + rtt / 2 - now; }
    this.pongs = (this.pongs || 0) + 1;
   }
   this.emit(m.t, m);
  };
  ws.onclose = () => {
   for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Lost the connection to the server.')); }
   this.pending.clear();
   if (this.wantOpen) this.retry(); else this.setStatus('offline');
  };
  ws.onerror = () => {};
 }
 retry() {
  this.setStatus('reconnecting');
  this.tries = (this.tries || 0) + 1;
  if (this.firstReject && this.tries > 3) { this.firstReject(new Error('Could not reach the Touchline server. Check your internet and try again.')); this.firstResolve = this.firstReject = null; this.wantOpen = false; return; }
  clearTimeout(this.retryTimer);
  this.retryTimer = setTimeout(() => { if (this.wantOpen) this.open(); }, Math.min(8000, 600 * this.tries));
 }
 syncClock() {
  this.pongs = 0;
  for (let i = 0; i < 5; i++) setTimeout(() => this.send('ping', { c: Date.now() }), i * 250);
  clearInterval(this.pingTimer);
  this.pingTimer = setInterval(() => this.send('ping', { c: Date.now() }), 10000);
 }
 serverNow() { return Date.now() + this.offset; }
 send(t, data = {}) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t, ...data })); }
 request(t, data = {}, timeout = 10000) {
  return new Promise((resolve, reject) => {
   if (!this.ws || this.ws.readyState !== 1) { reject(new Error('Not connected to the server right now.')); return; }
   const rid = this.rid++;
   const timer = setTimeout(() => { this.pending.delete(rid); reject(new Error('The server took too long to answer.')); }, timeout);
   this.pending.set(rid, { resolve, reject, timer });
   this.ws.send(JSON.stringify({ t, rid, ...data }));
  });
 }
 close() { this.wantOpen = false; clearInterval(this.pingTimer); clearTimeout(this.retryTimer); if (this.ws) this.ws.close(); }
}

const INTERP_MS = 100;  // other players are drawn this far behind, so their movement is smooth
const INPUT_MS = 33;    // your position and sticks go to the server 30 times a second
const SIZE_NAMES = ['Full pitch · 11 v 11', 'Medium pitch · 7 v 7', 'Small pitch · 5 v 5'];
const r2 = (v) => Math.round((v || 0) * 100) / 100, r3 = (v) => Math.round((v || 0) * 1000) / 1000;

class OnlineClient {
 constructor() {
  this.net = null; this.me = null; this.admin = false; this.party = null; this.g = null; this.snaps = []; this.signMode = 'signup';
  this.idle = { x: 0, y: 0, strength: 0, moving: false, sprint: false, close: false, skill: false };
 }
 connected() { return !!this.net && this.net.status === 'online'; }
 mine() { return this.party && this.party.members.find((m) => m.uid === this.me.uid); }
 isLeader() { return !!this.party && !this.party.public && this.party.leader === this.me.uid; }

 // ---------------------------------------------------------------- connecting

 // Main menu > Online
 async open() {
  if (this.connected()) { this.party ? this.lobby() : this.hub(); return; }
  const session = chatSession();
  if (!session) { this.signIn(); return; }
  this.waitScreen('Connecting to the Touchline server...');
  try { await this.connect(session); this.party ? this.lobby() : this.hub(); }
  catch (e) { this.failScreen(e.message); }
 }

 connect(session) {
  if (this.net) this.net.close();
  const net = this.net = new Net(SERVER.url);
  net.on('party', (m) => this.onParty(m.party));
  net.on('partyGone', (m) => this.onGone(m.reason));
  net.on('chat', (m) => chatBox && chatBox.addParty(m));
  net.on('toast', (m) => this.toast(m.text));
  net.on('announce', (m) => this.toast('Announcement from ' + m.by + ': ' + m.text, 7));
  net.on('matchLoad', (m) => this.load(m));
  net.on('matchHumans', (m) => this.setHumans(m.humans, false));
  net.on('s', (m) => this.snap(m));
  net.on('matchEnd', (m) => this.end(m));
  net.on('lobby', () => this.backToLobby());
  net.on('status', (m) => {
   if (m.status === 'reconnecting') this.toast('Lost the connection. Reconnecting...', 3);
   if (m.status === 'online' && this.wasLost) this.toast('Connected again.', 2);
   this.wasLost = m.status === 'reconnecting';
   if (m.status === 'signedout') { this.party = null; this.leaveMatchView(); this.signIn(m.detail); }
  });
  return net.connect(session).then((w) => {
   this.me = w.me; this.admin = !!w.admin;
   if (chatBox) chatBox.remove();
   chatBox = new ChatBox(net, this.me);
   chatBox.admin = this.admin;
   return w;
  });
 }

 // where the chat box goes right now (src/chat.js asks every frame)
 chatWanted() {
  if (!this.connected()) return 'hidden';
  if (game && game.net && (mode === 'play' || mode === 'replay')) return 'match';
  return String(current).startsWith('Online') ? 'menu' : 'hidden';
 }

 // ---------------------------------------------------------------- screens

 waitScreen(text) { screen('Online', 'Play online', 'menu', `<div class="sheet"><p>${htmlSafe(text)}</p></div>`); }
 failScreen(text) { screen('Online', 'Play online', 'menu', `<div class="sheet"><h3>Could not go online</h3><p>${htmlSafe(text)}</p></div><div class="actions">${btn('Back', 'menu')}${btn('Try again', 'on:retry', 'primary')}</div>`); }

 signIn(message = '') {
  const login = this.signMode === 'login';
  screen('Online', 'Play online', 'menu', `<div class="cols"><div class="sheet">
   <div class="row">${btn("I'm new", 'on:new', login ? 'minor' : 'primary')}${btn('I already have an account', 'on:have', login ? 'primary' : 'minor')}</div><br>
   <h3>${login ? 'Welcome back! Sign in' : 'Make your account'}</h3>
   <p>Online play uses your Hub CLP Chat account (the same one as the chat).</p>
   ${input('Name', 'oname', '')}${input('Password', 'opass', '', 'password')}
   <div class="line"><p id="omsg">${htmlSafe(message)}</p>${btn(login ? 'Sign in' : 'Make account', 'on:signin', 'primary')}</div>
   <p><small>Names are 3 to 20 letters, numbers or underscores. Passwords need at least 6 characters.</small></p></div>
   <div class="sheet"><h3>Online</h3><p>Play with friends in a party, or with anyone in a public match. Small groups play 5 v 5 on a small pitch, more players 7 v 7, big parties the full 11 v 11. The keepers and any empty places are computer players.</p><p>There is a public chat for everyone and a party chat for your party.</p></div></div>`);
  const pass = $('opass'), name = $('oname');
  pass.maxLength = 100;
  pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.act('signin'); });
  name.focus();
 }

 async doSignIn() {
  const name = ($('oname') || {}).value || '', pass = ($('opass') || {}).value || '';
  this.note('One moment...');
  try {
   if (this.signMode === 'login') await chatLogin(name.trim(), pass); else await chatSignup(name.trim(), pass);
   this.note('Connecting...');
   await this.connect(chatSession());
   this.hub();
  } catch (e) { this.note(e.message); }
 }

 hub() {
  screen('Online', 'Play online', 'menu', `<div class="cols three">
   <div class="sheet"><h3>Play with friends</h3><p>Make a party and share its code. Up to 20 players, and you pick the stadium and the pitch.</p>
    <div class="row">${btn('Create party', 'on:create', 'primary')}</div><br>
    <h3>Got a code?</h3><div class="row"><input id="ocode" maxlength="6" placeholder="ABC123" autocomplete="off" style="max-width:9rem;min-width:0;text-transform:uppercase">${btn('Join', 'on:join', 'minor')}</div></div>
   <div class="sheet"><h3>Public match</h3><p>Play people from anywhere. A match starts 30 seconds after a second player arrives, or straight away with 12.</p><div class="row">${btn('Find a match', 'on:queue', 'primary')}</div></div>
   <div class="sheet"><h3>How it works</h3><p>Few players: 5 v 5 on a small pitch. More: 7 v 7. Big parties: the full 11 v 11. You always play outfield; the keepers and empty places are computer players.</p><p>Press T to chat with everyone, / to talk to your party.</p></div></div>
   <div class="line"><p id="omsg"></p><p>Signed in as <em>${htmlSafe(this.me.name)}</em></p></div>`);
  const code = $('ocode');
  code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.act('join'); });
 }

 lobby() {
  const p = this.party;
  if (!p) { this.hub(); return; }
  const me = this.mine(), leader = this.isLeader(), s = p.settings;
  const club = (id) => clubs[id] ? clubs[id].name : '?';
  const team = (side) => {
   const list = p.members.filter((m) => m.side === side);
   return `<div class="sheet"><div class="label">${side ? 'Away' : 'Home'} &nbsp; · &nbsp; ${list.length} ${list.length === 1 ? 'player' : 'players'}</div><h3>${htmlSafe(club(side ? s.away : s.home))}</h3>
    ${list.map((m) => `<div class="key"><span>${htmlSafe(m.name)}${m.uid === p.leader ? ' &nbsp;<em>Leader</em>' : ''}${m.uid === this.me.uid ? ' &nbsp;(you)' : ''}</span><span>${p.state === 'playing' ? (m.inMatch ? 'Playing' : 'Waiting') : m.ready ? '<em>Ready</em>' : 'Not ready'}</span></div>`).join('') || '<p>Nobody yet. Computer players fill the places.</p>'}</div>`;
  };
  const pick = (label, key, list, value) => leader
   ? `<label class="pick"><span>${label}</span><select data-oset="${key}">${list.map(([v, n]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${htmlSafe(n)}</option>`).join('')}</select></label>`
   : `<div class="key"><span>${label}</span>${htmlSafe((list.find(([v]) => String(v) === String(value)) || [0, '?'])[1])}</div>`;
  const sizes = [['auto', 'Auto (now ' + SIZE_NAMES[p.size].split('· ')[1] + ')'], ...SIZE_NAMES.map((n, i) => [i, n])];
  const clubList = clubs.map((c) => [c.id, c.name]);
  const title = p.public ? 'Public match' : 'Party ' + p.code;
  const status = p.public
   ? (p.startsAt ? `Starts in <em id="ocount">${Math.max(0, Math.ceil((p.startsAt - this.net.serverNow()) / 1000))}</em> seconds` : 'Waiting for another player...')
   : p.state === 'playing' ? 'A match is on. You join it when a place is free.' : leader ? 'Pick the stadium and the pitch, then start the match.' : 'Waiting for the party leader to start.';
  screen('Online party', title, 'on:leaveAsk', `<div class="cols">${team(0)}${team(1)}</div>
   <div class="sheet grid2">${pick('Stadium', 'venue', fields.map((f, i) => [i, f]), s.venue)}${pick('Pitch', 'size', sizes, s.size)}
   ${pick('Home club', 'home', clubList, s.home)}${pick('Away club', 'away', clubList, s.away)}
   ${pick('Match length', 'minutes', [2, 4, 6, 10].map((n) => [n, n + ' minutes']), s.minutes)}${pick('Time of day', 'time', [[0, 'Night'], [1, 'Day'], [2, 'Sunset']], s.time)}</div>
   <div class="line"><p>${status} &nbsp; · &nbsp; Press / to talk to your party, T for everyone.</p><div class="actions">
    ${p.code ? btn('Copy code', 'on:copy') : ''}${!p.public && p.state === 'lobby' ? btn('Change team', 'on:side') : ''}
    ${p.state === 'lobby' ? btn(me && me.ready ? 'Not ready' : 'Ready', 'on:ready') : ''}${btn('Leave', 'on:leaveAsk')}
    ${leader && p.state === 'lobby' ? btn('Start match &nbsp; →', 'on:start', 'primary') : ''}</div></div><p id="omsg"></p>`);
  clearInterval(this.countTimer);
  if (p.public && p.startsAt) this.countTimer = setInterval(() => {
   const el = $('ocount');
   if (!el || !this.party) { clearInterval(this.countTimer); return; }
   el.textContent = Math.max(0, Math.ceil((this.party.startsAt - this.net.serverNow()) / 1000));
  }, 250);
 }

 note(text) { const el = $('omsg'); if (el) el.textContent = text; }

 toast(text, sec = 2.6) {
  let el = $('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(this.toastTimer);
  this.toastTimer = setTimeout(() => el.classList.remove('on'), sec * 1000);
 }

 // buttons on the online screens: data-do="on:<what>"
 act(what) {
  const fail = (e) => this.toast(e.message);
  switch (what) {
   case 'new': this.signMode = 'signup'; this.signIn(); break;
   case 'have': this.signMode = 'login'; this.signIn(); break;
   case 'signin': this.doSignIn(); break;
   case 'retry': this.open(); break;
   case 'create': this.ask(() => this.net.request('partyCreate')); break;
   case 'join': {
    const code = (($('ocode') || {}).value || '').trim();
    if (!code) { this.note('Type the party code first.'); return; }
    this.ask(() => this.net.request('partyJoin', { code }));
    break;
   }
   case 'queue': this.ask(() => this.net.request('queue')); break;
   case 'lobby': this.lobby(); break;
   case 'ready': this.net.request('partyReady', { ready: !(this.mine() || {}).ready }).catch(fail); break;
   case 'side': this.net.request('partySide', { side: (this.mine() || {}).side ? 0 : 1 }).catch(fail); break;
   case 'start': this.net.request('partyStart').catch((e) => this.note(e.message)); break;
   case 'back': this.net.request('partyBack').catch(fail); break;
   case 'copy': {
    const code = this.party && this.party.code;
    if (code) (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(() => this.toast('Code copied!')).catch(() => this.toast('Code: ' + code, 5));
    break;
   }
   case 'leaveAsk': {
    const inMatch = !!(game && game.net) && mode === 'pause', cancel = inMatch ? 'pause' : mode === 'results' && this.ended ? 'on:results' : 'on:lobby';
    const pub = this.party && this.party.public;
    screen(inMatch ? 'Online match' : 'Online party', pub ? 'Leave this match?' : 'Leave the party?', cancel,
     `<p>${inMatch ? 'A computer player takes your place in the match.' : pub ? 'You can find another public match from the Online menu.' : 'You can join again with the code while the party is open.'}</p><div class="actions">${btn('Cancel', cancel)}${btn('Leave', 'on:leave', 'primary')}</div>`);
    break;
   }
   case 'results': this.results(); break;
   case 'leave': this.leave(); break;
   default: break;
  }
 }

 async ask(fn) {
  this.note('One moment...');
  try { await fn(); this.note(''); if (this.party && !(game && game.net)) this.lobby(); }
  catch (e) { this.note(e.message); }
 }

 // a party setting changed (leader only): the select boxes have data-oset
 setting(key, value) {
  const v = key === 'size' && value === 'auto' ? 'auto' : Number(value);
  this.net.request('partySettings', { [key]: v }).catch((e) => { this.toast(e.message); this.lobby(); });
 }

 async leave() {
  this.leaveMatchView();
  try { await this.net.request('partyLeave'); } catch (e) { /* gone anyway */ }
  this.party = null;
  if (chatBox) chatBox.setParty(null);
  this.hub();
 }

 // ---------------------------------------------------------------- party updates

 onParty(p) {
  const was = this.party;
  this.party = p;
  if (chatBox && (!was || !!was.public !== !!p.public)) chatBox.setParty(p);
  if (current === 'Online party' && mode !== 'results' && !(game && game.net)) this.lobby();
  if (mode === 'results' && this.ended) this.results();
 }

 onGone(reason) {
  this.party = null;
  if (chatBox) chatBox.setParty(null);
  this.leaveMatchView();
  if (String(current).startsWith('Online') || mode !== 'menu') this.hub();
  this.toast(reason, 5);
 }

 // ---------------------------------------------------------------- the match

 load(m) {
  // the match uses the party's clubs and stadium; your own choices come back afterwards
  if (!this.saved) this.saved = { home: cfg.home, away: cfg.away, kit: cfg.kit, ak: cfg.ak, venue: cfg.venue, time: cfg.time, weather: cfg.weather };
  Object.assign(cfg, { home: m.home, away: m.away, kit: m.kit, ak: m.ak, venue: m.venue, time: m.time, weather: 0 });
  // (set up for a kick-off like the server's, so the ball exists; the first update puts everyone right)
  const g = new Match('Online', 'Free play', { online: true, size: m.size, minutes: m.minutes, forms: m.forms, styles: m.styles });
  g.net = this; g.locked = true; g.clk = 0; g.minute = function () { return this.clk / 60; };
  g.state = 'set'; g.label = 'Kick-off';
  for (const p of g.players) p.aiName = p.name;
  this.g = game = g;
  this.snaps = []; this.latest = null; this.acc = 0; this.sendAt = 0; this.capAt = 0; this.ended = null; this.skipped = false; this.sk = null;
  this.setHumans(m.humans, true);
  const me = m.you ? g.teams[m.you.side][m.you.i] : g.teams[0][g.n - 1];
  g.me = me; me.ctl = controls; me.mine = true;
  clearInterval(this.countTimer);
  castGame(); alignView(me); resize();
  mode = 'play'; current = ''; ui.innerHTML = ''; unfit(); hud.hidden = false; resetInput(); pointer(); prevTick = performance.now(); audio.start();
  hudCache = {};
  this.net.send('loaded');
 }

 // who is a person in this match (their names go on the shirts)
 setHumans(list, first) {
  const g = this.g;
  if (!g) return;
  const now = new Set();
  for (const h of list) {
   const p = g.teams[h.side] && g.teams[h.side][h.i];
   if (!p) continue;
   now.add(p);
   p.human = true;
   if (p.name !== h.name) { p.name = h.name; if (!first && p.body) remake(p); }
  }
  for (const p of g.players) if (p.human && !now.has(p)) { p.human = false; if (p.name !== p.aiName) { p.name = p.aiName; if (p.body) remake(p); } }
 }

 // an update from the server (20 a second)
 snap(s) {
  const g = this.g;
  if (!g || this.ended) return;
  this.snaps.push(s);
  if (this.snaps.length > 30) this.snaps.shift();
  this.latest = s;
  for (const f of s.fx || []) { const fn = audio[f[0]]; if (typeof fn === 'function') fn.apply(audio, f.slice(1)); }
  // what does not need smoothing comes from the newest update
  const all = g.all, at = (i) => (i >= 0 ? all[i] : null);
  g.state = s.st; g.wait = s.w; g.half = s.h; g.clk = s.clk; g.score = s.sc; g.label = s.lab;
  g.kicker = at(s.k); g.owner = at(s.o); g.hand = at(s.hd); g.scorer = at(s.sr);
  if (s.nt) { g.notice = s.nt; g.until = g.T + s.nu; }
  else if (this.noteUntil > g.T) { g.notice = this.noteText; g.until = this.noteUntil; } // a message just for you
  else g.until = 0;
  if (s.stats) g.stats = s.stats;
  if (s.goals) g.goals = s.goals;
  g.shootout = !!s.pens; if (s.pens) g.pens = s.pens;
  if (s.rep) {
   if (!g.rep || g.rep.at !== s.rep.at) g.rep = { kind: s.rep.k, at: s.rep.at, end: s.rep.end, spot: s.rep.spot, segs: replayShots(s.rep.k, s.rep.rm), t: s.rep.t };
   else if (abs(g.rep.t - s.rep.t) > 0.35) g.rep.t = s.rep.t;
  } else g.rep = null;
  if (!['celebrate', 'replay'].includes(s.st)) this.skipped = false;
  this.sk = s.sk || null;
  // your own player: the server's timers (kicking, falling, sliding...), but your position
  // stays yours unless the server moved you (a restart)
  const me = g.me, r = s.p[all.indexOf(me)];
  if (r) {
   this.flags(me, r);
   if (r[14] !== me.tp) {
    me.tp = r[14]; me.x = r[0]; me.z = r[1]; me.a = r[2]; me.vx = me.vz = 0;
    if (g.state === 'set' && g.kicker === me) { aimYaw = me.a; tilt = 0; }
   }
  }
 }

 flags(p, r) {
  p.anim = r[5]; p.slide = r[6]; p.fall = r[7]; p.dive = r[8]; p.diveDir = r[9]; p.jump = r[10]; p.call = r[11]; p.celeb = r[12]; p.ct = r[13];
  const f = r[15];
  p.low = !!(f & 1); p.cheer = !!(f & 2); p.out = !!(f & 4); p.wind = f & 8 ? {} : null; p.skill = f & 16 ? 0.3 : 0; p.card = r[16];
 }

 // every animation frame (app.js): smooth everyone else, move you, send what you do
 frame(dt) {
  const g = this.g;
  if (!g || game !== g || this.ended || !this.snaps.length) return;
  const now = this.net.serverNow() - INTERP_MS, list = this.snaps;
  let A = list[0], B = list[0];
  for (let i = list.length - 1; i >= 0; i--) if (list[i].at <= now) { A = list[i]; B = list[i + 1] || A; break; }
  const k = B === A ? 0 : clamp((now - A.at) / (B.at - A.at), 0, 1);
  g.T = A.T + (B.T - A.T) * k;
  const me = g.me;
  g.all.forEach((p, i) => {
   if (p === me) return;
   const a = A.p[i], b = B.p[i];
   if (!a || !b) return;
   p.x = mix(a[0], b[0], k); p.z = mix(a[1], b[1], k); p.a = a[2] + angle(b[2] - a[2]) * k; p.vx = mix(a[3], b[3], k); p.vz = mix(a[4], b[4], k);
   this.flags(p, b); p.ct = mix(a[13], b[13], k);
   const sp = hypot(p.vx, p.vz); p.phase += dt * min(sp * 3.32, 7.8 + sp * 0.87);
  });
  // the ball: smoothed like the players, but kept at your feet while you dribble
  const ball = g.ball, ba = A.b, bb = B.b;
  if (g.owner === me && !g.hand && g.state === 'live') {
   const f = 1 - exp(-dt * 16);
   ball.x = mix(ball.x, me.x + sin(me.a) * 0.62, f); ball.z = mix(ball.z, me.z + cos(me.a) * 0.62, f); ball.y = BR; ball.vx = me.vx; ball.vz = me.vz; ball.vy = 0;
  } else {
   ball.x = mix(ba[0], bb[0], k); ball.y = mix(ba[1], bb[1], k); ball.z = mix(ba[2], bb[2], k); ball.vx = bb[3]; ball.vy = bb[4]; ball.vz = bb[5]; ball.spin = bb[6];
  }
  // your own player moves here, straight away, with the same steps as the server
  me.ctl = mode === 'play' && !chatTyping() ? controls : this.idle;
  this.acc = min(this.acc + dt, 0.25);
  while (this.acc >= H) { g.move(me, H); this.acc -= H; }
  if (g.rep) g.rep.t += dt;
  const t = performance.now();
  // history for the replays, 30 times a second
  if (['live', 'set', 'goal', 'stop'].includes(g.state) && t - this.capAt >= 33) { this.capAt = t; g.capture(); }
  // where you are and what you press, 30 times a second
  if (t - this.sendAt >= INPUT_MS) {
   this.sendAt = t;
   const c = me.ctl;
   this.net.send('in', { x: r3(me.x), z: r3(me.z), vx: r2(me.vx), vz: r2(me.vz), a: r3(me.a), tp: me.tp, c: [r2(c.x), r2(c.y), r2(c.strength), c.sprint ? 1 : 0, c.close ? 1 : 0, c.skill ? 1 : 0], aim: r3(aimYaw) });
  }
 }

 // you pressed a kick, tackle, skill or call (app.js). The server decides; a slide, a skill
 // move or a raised hand start here straight away so they feel instant.
 action(kind, power = 0.35) {
  const g = this.g, me = g && g.me;
  if (!g || kind === 'switch' || kind === 'reset') return;
  if (g.state === 'set' && g.label === 'Kick-off' && g.kicker === me && !['pass', 'through', 'cross', 'request'].includes(kind)) {
   if (kind === 'shoot') this.say('Pass to a team-mate to kick off', 1.4);
   return;
  }
  if (kind === 'request') { me.call = 1.6; this.say('Calling for a pass', 1); }
  else if (kind === 'slide' && g.state === 'live' && !me.slide && !me.fall) { me.slide = 1; me.vx = sin(aimYaw) * 7; me.vz = cos(aimYaw) * 7; }
  else if (kind === 'skill' && g.owner === me && !(me.skill > 0)) {
   const c = controls, back = c.y < -0.3, a = aimYaw + (back ? PI : (c.x || 1) * 1.24);
   me.skill = 0.49; me.vx = sin(a) * 3.7; me.vz = cos(a) * 3.7;
  }
  this.net.send('act', { k: kind, pw: r2(power), aim: r3(aimYaw) });
 }

 // a message only you see (the server's messages are for everyone)
 say(text, sec) {
  const g = this.g;
  this.noteText = text; this.noteUntil = g.T + sec;
  g.notice = text; g.until = this.noteUntil;
 }

 celebrateMe(n) {
  const g = this.g, me = g && g.me;
  if (!g || g.scorer !== me || me.celeb || !celebs[n]) return;
  me.celeb = n; me.ct = 0;
  if (n === 1) { me.vx = sin(me.a) * 7.2; me.vz = cos(me.a) * 7.2; }
  this.net.send('celeb', { k: n });
 }

 // skipping a celebration or replay needs everyone playing to press Space
 skipAsk() { if (this.skipped) return; this.skipped = true; this.net.send('skip'); }
 skipText() {
  const s = this.sk, votes = s ? ` (${s[0]}/${s[1]})` : '';
  return this.skipped ? 'Waiting for the others to skip' + votes : 'Space to skip' + (s ? votes : ' (everyone has to)');
 }

 end(m) {
  const g = this.g;
  if (!g) return;
  this.ended = m;
  g.score = m.score; g.stats = m.stats; g.goals = m.goals; g.state = 'done';
  this.results();
 }

 results() {
  const m = this.ended, g = this.g;
  if (!m || !g) return;
  const side = g.me.side, title = m.winner < 0 ? 'Draw' : m.winner === side ? 'Victory' : 'Defeat', p = this.party;
  mode = 'results'; release();
  const wait = !p ? '' : p.closing ? 'The party leader left, so the party closes after the results.' : p.public ? 'Back to the lobby in a few seconds...' : this.isLeader() ? '' : 'Waiting for the party leader...';
  screen('Online results', title, 'on:leaveAsk', `${statsHTML(g)}<div class="line"><p>${m.goals.slice(-6).map(([s, n, t]) => htmlSafe(n) + ' ' + Math.floor(t) + '′').join(' &nbsp; · &nbsp; ') || 'No goals'}</p>
   <div class="actions"><p>${wait}</p>${btn('Leave party', 'on:leaveAsk')}${this.isLeader() && !p.closing ? btn('Back to lobby &nbsp; →', 'on:back', 'primary') : ''}</div></div>`);
 }

 backToLobby() {
  this.leaveMatchView();
  this.lobby();
 }

 // stop showing the match: your own clubs and stadium come back
 leaveMatchView() {
  if (!this.g) return;
  if (game === this.g) game = null;
  this.g = null; this.ended = null; this.snaps = [];
  if (this.saved) { Object.assign(cfg, this.saved); this.saved = null; }
  release();
  mode = 'menu';
  titleScene();
 }
}

const online = new OnlineClient();
// Online, Escape opens this menu: the match carries on behind it.
function onlineMenu() {
 mode = 'pause'; release();
 screen('Online match', 'Match menu', 'resume', `${statsHTML(game)}<p>The match carries on while this menu is open.</p><div class="actions">${btn('Leave match', 'on:leaveAsk')}${btn('Settings', 'settings')}${btn('Controls', 'help')}${btn('Resume &nbsp; →', 'resume', 'primary')}</div>`);
}
// The party's clubs and stadium are only borrowed for an online match: never save them as
// your own settings.
{
 const saveOwn = save;
 save = function (key, val) { if (key === 'cfg' && online.saved) val = { ...val, ...online.saved }; return saveOwn(key, val); };
}
