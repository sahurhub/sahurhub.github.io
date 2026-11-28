// Gridline Karting - online: sign-in, room list, room lobby (players, chat, the leader's settings, kick),
// racing in a room (positions sent 20 times a second, the room leader runs the AI karts), results,
// and the leaderboards. Owners (@joe, @xyz) can kick anyone, close rooms and remove leaderboard times.
import { Net, chatSession, chatLogin, chatSignup } from './net.js';
import { el, $, toast, seg, field, esc } from '../ui/ui.js';
import { settings } from '../core/settings.js';
import { fmtTime, clamp, lerp } from '../core/util.js';
import { packState, unpackState, STATE_BYTES, FLAG, LIMITS } from '../shared/protocol.js';
import { TRACK_IDS, KART_IDS, canRace, kartsFor, LAP_OPTIONS, COLOURS } from '../shared/rules.js';
import { KARTS } from '../karts/kart-defs.js';
import { KartPhysics, ASSISTS } from '../physics/kart-physics.js';
import { AIDriver } from '../race/ai.js';
import { TRACK_INFO } from '../ui/menus.js';
import { rng } from '../core/util.js';

const INTERP_MS = 120;

export class Online {
  constructor(app) {
    this.app = app;
    this.net = new Net();
    this.room = null;
    this.buf = new Map();      // slot -> [{t, state}]
    this.sendT = 0;
    this.view = new DataView(new ArrayBuffer(STATE_BYTES));
    this.chatLog = [];
    this.net.on('room', (m) => this.onRoom(m.room));
    this.net.on('chat', (m) => this.onChat(m));
    this.net.on('kicked', (m) => { toast(m.reason || 'You were removed from the room.', 'warn', 4); this.room = null; this.endRace(); this.showRooms(); });
    this.net.on('load', (m) => this.onLoad(m));
    this.net.on('go', (m) => this.onGo(m));
    this.net.on('results', (m) => this.onResults(m));
    this.net.on('toast', (m) => toast(m.text, m.kind || ''));
    this.net.on('replaced', () => toast('You opened the game in another tab.', 'warn', 4));
    this.net.on('state', (v) => this.onState(v));
    this.net.on('disconnect', () => { if (this.room) toast('Lost the connection to the game server.', 'warn', 4); this.room = null; });
  }

  get me() { return this.net.me; }

  /** Quietly connect at start if already signed in (for the account name and leaderboard laps). */
  restore() {
    if (!chatSession()) return;
    this.net.connect().then((me) => { this.app.account = me; if (this.app.menus.current === 'main') this.app.menus.show('main'); }).catch(() => {});
  }

  async ensure() {
    if (this.net.online) return this.me;
    const me = await this.net.connect();
    this.app.account = me;
    return me;
  }

  // ------------------------------------------------------------------ screens
  open() {
    if (!chatSession()) { this.showSignin(); return; }
    this.app.menus.show('loading', { title: 'Connecting' });
    this.ensure().then(() => this.showRooms()).catch((e) => { if (e.signin) this.showSignin(e.message); else { toast(e.message, 'warn', 4); this.app.menus.show('main'); } });
  }

  screen(title, back, ...kids) {
    const m = this.app.menus;
    m.clear(); document.body.classList.add('in-menu');
    m.current = 'online';
    const s = el('div.screen.full', {}, m.top(title, back), ...kids);
    m.root.append(s);
    return s;
  }

  showSignin(msg) {
    const name = el('input.text', { placeholder: 'Username', autocomplete: 'username' });
    const pass = el('input.text', { placeholder: 'Password', type: 'password', autocomplete: 'current-password' });
    const err = el('p', { style: { color: '#ff8a7d' }, text: msg || '' });
    const go = async (signup) => {
      err.textContent = '';
      try {
        if (signup) await chatSignup(name.value.trim(), pass.value); else await chatLogin(name.value.trim(), pass.value);
        pass.value = '';
        this.open();
      } catch (e) { err.textContent = e.message; }
    };
    this.screen('Sign in', () => this.app.menus.show('main'),
      el('div.panel', { style: { maxWidth: '440px' } },
        el('p.muted', { text: 'Online rooms and leaderboards use your SahurHub Chat account. Signing in here signs you in to the chat too.' }),
        name, el('div', { style: { height: '8px' } }), pass, err,
        el('div.row', {}, this.app.menus.button('Sign in', '', () => go(false), '.primary'), this.app.menus.button('Create an account', '', () => go(true)))));
  }

  async showRooms() {
    let data;
    try { data = await this.net.request('rooms'); } catch (e) { toast(e.message, 'warn'); this.app.menus.show('main'); return; }
    const list = el('div.panel.scroll', { style: { maxWidth: '760px', maxHeight: '48vh' } });
    if (!data.rooms.length) list.append(el('p.muted', { text: 'No rooms yet. Make one and send the name to your friends.' }));
    for (const r of data.rooms) {
      list.append(el('div.player', {},
        el('div.grow', { html: `<b>${esc(r.name)}</b><br><span class="muted">${esc(TRACK_INFO[r.track] ? TRACK_INFO[r.track].name : r.track)} - ${esc(KARTS[r.kart] ? KARTS[r.kart].name : r.kart)} - ${r.laps} laps - ${r.phase === 'lobby' ? 'waiting' : 'racing'}</span>` }),
        el('span.muted', { text: r.players + '/' + r.max }),
        this.app.menus.button('Join', '', () => this.join(r.id), '.small'),
        this.me && this.me.owner ? this.app.menus.button('Close', '', () => this.net.request('adminClose', { room: r.id }).then(() => this.showRooms()).catch((e) => toast(e.message)), '.small.danger') : null));
    }
    const name = el('input.text', { placeholder: 'Room name', maxlength: LIMITS.roomName, value: (this.me ? this.me.display || this.me.name : 'My') + "'s room" });
    this.screen('Online rooms', () => this.app.menus.show('main'),
      el('p.muted', { text: 'Signed in as @' + (this.me ? this.me.name : '?') + '. Up to 8 karts per room; the leader picks the track, kart, laps and weather.' }),
      list,
      el('div.panel', { style: { maxWidth: '760px', marginTop: '14px' } }, el('h2', { text: 'Make a room' }), el('div.row', { style: { marginTop: '8px' } }, el('div.grow', {}, name), this.app.menus.button('Create', '', () => this.create(name.value), '.primary'))),
      el('div.row', { style: { marginTop: '10px' } }, this.app.menus.button('Refresh', '', () => this.showRooms(), '.small')));
  }

  async create(name) {
    try { await this.net.request('create', { name: String(name || '').slice(0, LIMITS.roomName) }); } catch (e) { toast(e.message, 'warn'); }
  }
  async join(id) {
    try { await this.net.request('join', { room: id }); } catch (e) { toast(e.message, 'warn'); }
  }

  onRoom(room) {
    const wasLeader = this.room && this.me && this.room.leader === this.me.pid;
    this.room = room;
    const s = this.app.session;
    if (s && s.cfg.mode === 'online') {
      if (!wasLeader && room.leader === this.myPid()) this.adoptAI(s);
      return;
    }
    if (room.phase === 'lobby' || !s) this.showLobby();
  }

  myPid() { return this.room ? (this.room.members.find((m) => m.uid === this.me.uid) || {}).pid : null; }

  showLobby() {
    const r = this.room;
    if (!r) return;
    const me = this.myPid();
    const leader = r.leader === me;
    const owner = this.me && this.me.owner;
    const players = el('div.panel', { style: { minWidth: '280px' } }, el('h2', { text: `Players ${r.members.length}/${r.max}` }));
    for (const m of r.members) {
      players.append(el('div.player', {},
        el('span.dot', { style: { background: COLOURS[m.colour % 8].body } }),
        el('div.grow', { html: `${esc(m.display || m.name)} <span class="muted">@${esc(m.name)}</span>` }),
        m.pid === r.leader ? el('span.badge', { text: 'Leader' }) : null,
        (leader || owner) && m.pid !== me ? this.app.menus.button('Kick', '', () => this.net.request('kick', { pid: m.pid }).catch((e) => toast(e.message)), '.small.danger') : null));
    }
    const st = r.settings;
    const box = el('div.panel', { style: { minWidth: '360px' } }, el('h2', { text: leader ? 'Race settings (you are the leader)' : 'Race settings' }));
    const set = (k, v) => this.net.request('settings', { [k]: v }).catch((e) => toast(e.message));
    if (leader) {
      box.append(field('Track', seg(TRACK_IDS.map((t) => [t, TRACK_INFO[t].name]), st.track, (v) => set('track', v))));
      box.append(field('Kart', seg(kartsFor(st.track).map((k) => [k, KARTS[k].name]), st.kart, (v) => set('kart', v))));
      box.append(field('Laps', seg(LAP_OPTIONS.map((n) => [n, String(n)]), st.laps, (v) => set('laps', v))));
      if (st.track !== 'indoor') box.append(field('Weather', seg([['dry', 'Dry'], ['wet', 'Wet'], ['changing', 'Changing']], st.weather, (v) => set('weather', v))));
      box.append(field('Fill with AI', seg([[true, 'On'], [false, 'Off']], st.aiFill, (v) => set('aiFill', v))));
      box.append(field('AI skill', seg([['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], st.ai, (v) => set('ai', v))));
    } else {
      box.append(el('p', { html: `<b>${esc(TRACK_INFO[st.track].name)}</b> with the <b>${esc(KARTS[st.kart].name)}</b><br>${st.laps} laps, weather ${st.weather}, AI fill ${st.aiFill ? 'on (' + st.ai + ')' : 'off'}` }), el('p.muted', { text: 'Waiting for the leader to start the race.' }));
    }
    box.append(el('div', { style: { marginTop: '10px' } }, el('span.muted', { text: 'Your colour  ' }), ...COLOURS.map((c, i) => el('span.sw' + ((r.members.find((m) => m.pid === me) || {}).colour === i ? '.sel' : ''), { style: { background: c.body, display: 'inline-block', marginRight: '6px', verticalAlign: 'middle' }, on: { click: () => this.net.request('colour', { colour: i }).catch((e) => toast(e.message)) } }))));
    const log = el('div.log');
    for (const c of this.chatLog.slice(-60)) log.append(this.chatLine(c));
    const input = el('input.text', { placeholder: 'Say something (Enter to send)', maxlength: LIMITS.chatLen });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { this.net.send({ t: 'chat', text: input.value.trim() }); input.value = ''; } e.stopPropagation(); });
    const chat = el('div.panel.chat', { style: { minWidth: '300px', height: '46vh' } }, el('h2', { text: 'Room chat' }), log, input);
    this.lobbyLog = log;
    this.screen(r.name, () => { this.net.request('leave').catch(() => {}); this.room = null; this.showRooms(); },
      el('div.row', { style: { alignItems: 'stretch', flexWrap: 'wrap' } }, players, box, chat),
      el('div.row', { style: { marginTop: '14px' } }, leader ? this.app.menus.button('Start the race', '', () => this.net.request('start').catch((e) => toast(e.message)), '.primary') : null,
        owner && !leader ? this.app.menus.button('Close this room (owner)', '', () => this.net.request('adminClose', { room: r.id }).catch((e) => toast(e.message)), '.small.danger') : null));
    log.scrollTop = log.scrollHeight;
  }

  chatLine(c) { return el('div', { html: `<b>${esc(c.from)}</b> ${esc(c.text)}` }); }

  onChat(m) {
    const c = { from: m.from, text: m.text };
    this.chatLog.push(c);
    if (this.chatLog.length > 200) this.chatLog.shift();
    if (this.lobbyLog && this.lobbyLog.isConnected) { this.lobbyLog.append(this.chatLine(c)); this.lobbyLog.scrollTop = this.lobbyLog.scrollHeight; }
    if (this.app.session && this.app.session.cfg.mode === 'online') toast(m.from + ': ' + m.text, '', 4);
  }

  /** T / Enter in a race: a small chat box. */
  openChat() {
    if (!this.room || this.chatOpen) return;
    this.chatOpen = true;
    this.app.input.enabled = false;
    const box = el('input.text', { placeholder: 'Message (Enter to send, Esc to close)', maxlength: LIMITS.chatLen, style: { position: 'fixed', left: '50%', bottom: '90px', transform: 'translateX(-50%)', width: '420px', zIndex: 10 } });
    document.body.append(box); box.focus();
    const close = () => { box.remove(); this.chatOpen = false; this.app.input.enabled = true; };
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { if (box.value.trim()) this.net.send({ t: 'chat', text: box.value.trim() }); close(); }
      if (e.key === 'Escape') close();
    });
    box.addEventListener('blur', close);
  }

  // ------------------------------------------------------------------ racing
  async onLoad(m) {
    // m: { track, kart, laps, weather, seed, ai, grid: [{ slot, pid, name, colour, number, ai }] , leader }
    this.race = m;
    this.buf.clear();
    const me = this.myPid();
    const leader = m.leader === me;
    const grid = m.grid.map((g) => ({
      id: 's' + g.slot, slot: g.slot, name: g.name, colour: g.colour, number: g.number,
      player: g.pid === me, ai: g.ai && leader, remote: !(g.pid === me) && !(g.ai && leader), aiRemote: g.ai && !leader,
    }));
    const s = await this.app.runSession({ mode: 'online', track: m.track, kart: m.kart, laps: m.laps, weather: m.weather, seed: m.seed, ai: m.ai, grid, colour: 0 });
    if (!s) { this.net.send({ t: 'loaded', failed: true }); return; }
    s.karts.forEach((k, i) => { k.netSlot = grid[i].slot; k.aiSlot = grid[i].ai || grid[i].aiRemote; });
    this.net.send({ t: 'loaded' });
    s.flash('Waiting for everyone to load...', 3);
  }

  sessionStarted(s) { this.app.net = s.cfg.mode === 'online' ? this.net : null; }

  onGo(m) {
    const s = this.app.session;
    if (!s || s.cfg.mode !== 'online' || !s.countdown) return;
    s.countdown.lightsOutAt = m.lightsSec;
    s.countdown.serverStart = m.lightsOut;
  }

  afterStep(s, dt) {
    if (s.cfg.mode !== 'online' || !this.net.online) return;
    // before the go signal the lights wait
    if (s.phase === 'countdown' && !s.countdown.serverStart) s.countdown.t = 0;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = 1 / LIMITS.sendHz;
    for (const k of s.karts) {
      if (!k.phys) continue;
      const kp = k.phys;
      const st = {
        flags: (k.inPit ? FLAG.PIT : 0) | (k.finished ? FLAG.FINISHED : 0) | (k.ghostT > 0 ? FLAG.GHOST : 0) | (k.servicing > 0 ? FLAG.SERVICING : 0),
        steer: kp.steer, x: kp.x, y: kp.y, z: kp.z, yaw: kp.yaw, vx: kp.vx, vz: kp.vz,
        progress: k.timer.progress || 0, finishMs: k.finished ? k.finishTime : null, rpm: kp.rpm, laps: k.laps, compound: k.compound,
      };
      packState(this.view, k.netSlot, st, 0);
      this.net.sendBin(this.view.buffer.slice(0));
      if (k.finished && !k.reportedFinish) { k.reportedFinish = true; this.net.send({ t: 'finish', slot: k.netSlot, ms: k.finishTime, best: k.timer.bestLap, laps: k.laps }); }
    }
  }

  onState(view) {
    const st = unpackState(view, {});
    let b = this.buf.get(st.slot);
    if (!b) { b = []; this.buf.set(st.slot, b); }
    b.push(st);
    if (b.length > 30) b.shift();
  }

  /** Move another player's kart (and its collider) to where the network says, slightly in the past. */
  applyRemote(k, s) {
    const b = this.buf.get(k.netSlot);
    if (!b || !b.length) return;
    const t = this.net.serverNow() - INTERP_MS;
    let a = b[0], c = b[b.length - 1];
    for (let i = 0; i < b.length - 1; i++) if (b[i].time <= t && b[i + 1].time >= t) { a = b[i]; c = b[i + 1]; break; }
    const f = c.time > a.time ? clamp((t - a.time) / (c.time - a.time), 0, 1.3) : 1;
    let dy = c.yaw - a.yaw; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    const ns = k.netState || (k.netState = { lift: [0, 0, 0, 0] });
    ns.x = lerp(a.x, c.x, f); ns.y = lerp(a.y, c.y, f); ns.z = lerp(a.z, c.z, f); ns.yaw = a.yaw + dy * f;
    ns.steer = c.steer; ns.speed = Math.hypot(c.vx, c.vz); ns.spinF = ns.speed / 0.146; ns.spinR = ns.speed / 0.155; ns.rpm = c.rpm;
    ns.ax = 0; ns.ay = 0;
    k.body.setNextKinematicTranslation({ x: ns.x, y: ns.y, z: ns.z });
    k.body.setNextKinematicRotation({ x: 0, y: Math.sin(ns.yaw / 2), z: 0, w: Math.cos(ns.yaw / 2) });
    k.timer.progress = c.progress;
    k.laps = c.laps;
    k.inPit = !!(c.flags & FLAG.PIT);
    k.compound = c.compound;
    k.cur.x = ns.x; k.cur.y = ns.y; k.cur.z = ns.z;
    s.geom.query(ns.x, ns.z, ns.y, k.hint, k.q);      // where it is across the track (for the AI)
    const ghost = !!(c.flags & FLAG.GHOST);
    if (ghost !== !!k.netGhost) { k.netGhost = ghost; k.visual.setGhost(ghost, 0.5); }
    if ((c.flags & FLAG.FINISHED) && !k.finished) { k.finished = true; k.finishTime = c.finishMs; if (s.leaderFinishedAt === null) s.leaderFinishedAt = s.t; }
  }

  /** The leader left: we run the AI karts from where they are now. */
  adoptAI(s) {
    const def = KARTS[s.cfg.kart];
    const r = rng(s.cfg.seed + 5);
    for (const k of s.karts) {
      if (!k.isRemote || !k.aiSlot || !k.netState) continue;
      s.cw.removeBody(k.body);
      const b = s.cw.addKart(def, k.netState.x, k.netState.y, k.netState.z, k.netState.yaw);
      k.body = b.body; k.col = b.col;
      k.phys = new KartPhysics(def); k.phys.assist = ASSISTS.ai;
      k.phys.reset(k.netState.x, k.netState.y, k.netState.z, k.netState.yaw);
      k.isRemote = false; k.isAI = true;
      k.ai = new AIDriver(k, s.line, s.geom, s.cfg.ai, r);
      k.prev = { ...k.cur, yaw: k.netState.yaw }; k.cur.yaw = k.netState.yaw;
    }
    toast('You are the room leader now (you run the AI karts).', '', 3);
  }

  onResults(m) {
    const s = this.app.session;
    if (!s || s.cfg.mode !== 'online') return;
    s.results = m.results.map((r) => ({ ...r, isPlayer: r.pid === this.myPid() }));
  }

  backToRoom() { this.endRace(); if (this.room) this.showLobby(); else this.showRooms(); }
  leaveRace() { this.net.request('leave').catch(() => {}); this.room = null; this.endRace(); }
  endRace() { if (this.app.session && this.app.session.cfg.mode === 'online') this.app.endCurrent(); this.app.net = null; this.race = null; }

  // ------------------------------------------------------------------ leaderboards
  submitLap(track, kart, ms, mode) {
    if (!this.net.online) return;
    this.net.request('lap', { track, kart, ms: Math.round(ms), mode }).then((r) => { if (r && r.rank && r.improved) toast('Leaderboard: you are #' + r.rank + ' with the ' + KARTS[kart].name, 'good', 3.5); }).catch(() => {});
  }

  async openBoards(track = settings.get('last.track') || 'outdoor', kart = null) {
    kart = kart && canRace(kart, track) ? kart : kartsFor(track)[0];
    const tabsT = el('div.tabs'), tabsK = el('div.tabs');
    for (const t of TRACK_IDS) tabsT.append(el('button' + (t === track ? '.on' : ''), { text: TRACK_INFO[t].name, on: { click: () => this.openBoards(t, kart) } }));
    for (const k of kartsFor(track)) tabsK.append(el('button' + (k === kart ? '.on' : ''), { text: KARTS[k].name, on: { click: () => this.openBoards(track, k) } }));
    const body = el('div.panel.scroll', { style: { maxWidth: '720px', maxHeight: '56vh' } }, el('p.muted', { text: 'Loading...' }));
    const local = this.app.records.best(track, kart);
    this.screen('Leaderboards', () => this.app.menus.show('main'), tabsT, tabsK,
      el('p', { html: 'Your best on this PC: <b>' + (local ? fmtTime(local) : '-') + '</b>' }), body);
    if (!chatSession()) { body.innerHTML = ''; body.append(el('p.muted', { text: 'Sign in (Online) to see and join the online leaderboards.' })); return; }
    try {
      await this.ensure();
      const d = await this.net.request('board', { track, kart });
      body.innerHTML = '';
      if (!d.rows.length) { body.append(el('p.muted', { text: 'No times yet. Set one in Time Trial or a race!' })); return; }
      const t = el('table.res', {}, el('tr', {}, el('th', { text: '#' }), el('th', { text: 'Driver' }), el('th', { text: 'Lap' }), el('th', { text: 'Date' }), this.me.owner ? el('th') : null));
      d.rows.forEach((r, i) => t.append(el('tr' + (r.uid === this.me.uid ? '.me' : ''), {}, el('td.num', { text: String(i + 1) }), el('td', { text: r.display || r.name }), el('td.num', { text: fmtTime(r.ms) }), el('td.muted', { text: new Date(r.at).toLocaleDateString() }),
        this.me.owner ? el('td', {}, this.app.menus.button('Remove', '', () => this.net.request('adminDeleteLap', { track, kart, uid: r.uid }).then(() => this.openBoards(track, kart)).catch((e) => toast(e.message)), '.small.danger')) : null)));
      body.append(t);
      if (d.mine && !d.rows.find((r) => r.uid === this.me.uid)) body.append(el('p', { text: `You: #${d.mine.rank} with ${fmtTime(d.mine.ms)}` }));
    } catch (e) { body.innerHTML = ''; body.append(el('p.muted', { text: e.message })); }
  }
}
