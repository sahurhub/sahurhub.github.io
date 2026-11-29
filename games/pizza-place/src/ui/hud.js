// HUD: money + payday ring, current job, top buttons, player list (grouped by job), chat, toasts,
// the "press E" prompt, mini map, delivery list and touch controls. Plain DOM, original cartoon style.
import { JOBS, JOB_ORDER, T, jobUi } from '../../shared/data.js';
import { ROADS, HOUSES, BUILDING, ISLAND, SPOTS, houseDoor } from '../../shared/map.js';
import { esc } from './labels.js';

const $ = (sel, root = document) => root.querySelector(sel);
const fmt = (n) => '$' + Math.floor(n).toLocaleString('en-US');

export class Hud {
  constructor(game) {
    this.game = game;
    const root = this.root = $('#hud');
    root.hidden = false;
    root.innerHTML = `
      <div class="topbar">
        <div class="money pill" title="Your money. Payday comes every 3 minutes.">
          <span class="pay-ring"><span class="coin">$</span></span><b id="money">$0</b>
          <span class="pay-next" id="paynext"></span>
        </div>
        <button class="job-badge pill" id="jobbadge" title="Switch job (J)"><span class="dot"></span><span id="jobname">On break</span><small>J</small></button>
        <div class="tasks pill" id="tasks" title="Work done since the last payday">0 tasks</div>
      </div>
      <div class="topright">
        <button class="iconbtn" id="btn-staff" hidden title="Staff (manager)">Staff</button>
        <button class="iconbtn" id="btn-house" title="My house (H)">House</button>
        <button class="iconbtn" id="btn-help" title="Controls">?</button>
        <button class="iconbtn" id="btn-settings" title="Settings (Esc)">Settings</button>
      </div>
      <div class="playerlist" id="plist"></div>
      <div class="banner" id="banner" hidden></div>
      <div class="side-cards" id="sidecards"></div>
      <div class="chat" id="chat">
        <div class="chat-log" id="chatlog"></div>
        <form class="chat-form" id="chatform" hidden><input id="chatin" maxlength="120" autocomplete="off" placeholder="Say something... (Enter)"></form>
      </div>
      <div class="prompt" id="prompt" hidden></div>
      <div class="deliveries" id="deliv" hidden></div>
      <div class="stockmini" id="stockmini" hidden></div>
      <canvas class="minimap" id="minimap" width="200" height="200"></canvas>
      <div class="fps" id="fps" hidden></div>
      <div class="panel-area" id="panel"></div>
      <div class="touch" id="touch" hidden>
        <div class="joy" id="joy"><div class="knob" id="knob"></div></div>
        <button class="tbtn tjump" id="tjump">Jump</button>
        <button class="tbtn tuse" id="tuse">Use</button>
        <button class="tbtn tsprint" id="tsprint">Run</button>
        <button class="tbtn tchat" id="tchat">Chat</button>
      </div>`;
    this.el = {
      money: $('#money'), paynext: $('#paynext'), ring: $('.pay-ring'), jobname: $('#jobname'), badge: $('#jobbadge'), tasks: $('#tasks'),
      plist: $('#plist'), chatlog: $('#chatlog'), chatform: $('#chatform'), chatin: $('#chatin'), prompt: $('#prompt'), deliv: $('#deliv'),
      stock: $('#stockmini'), map: $('#minimap'), fps: $('#fps'), banner: $('#banner'), staff: $('#btn-staff'), side: $('#sidecards'),
    };
    $('#jobbadge').onclick = () => game.menus.jobs();
    $('#btn-house').onclick = () => game.menus.house();
    $('#btn-settings').onclick = () => game.menus.settings();
    $('#btn-help').onclick = () => game.menus.help();
    this.el.staff.onclick = () => game.menus.staff();
    this.el.chatform.onsubmit = (e) => {
      e.preventDefault();
      const t = this.el.chatin.value.trim();
      if (t) game.net.send({ t: 'chat', text: t });
      this.el.chatin.value = '';
      this.closeChat();
    };
    this.el.chatin.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeChat(); e.stopPropagation(); });
    // touch controls
    if (game.input.touch) {
      $('#touch').hidden = false;
      document.body.classList.add('is-touch');
      game.input.bindJoystick($('#joy'), $('#knob'));
      game.input.bindButton($('#tjump'), 'jump');
      game.input.bindButton($('#tuse'), 'use');
      const sp = $('#tsprint');
      sp.onclick = () => { game.input.touchButtons.sprint = !game.input.touchButtons.sprint; sp.classList.toggle('on', game.input.touchButtons.sprint); };
      $('#tchat').onclick = () => this.openChat();
    }
    this.mapBase = this.drawMapBase();
    this.chatLines = [];
    this.lastMap = 0;
  }

  // ---- chat ----
  openChat() { this.el.chatform.hidden = false; this.el.chatin.focus(); this.root.classList.add('chatting'); this.game.input.enabled = false; }
  closeChat() { this.el.chatform.hidden = true; this.el.chatin.blur(); this.root.classList.remove('chatting'); this.game.input.enabled = true; }
  get chatOpen() { return !this.el.chatform.hidden; }
  chat(m) {
    const div = document.createElement('div');
    div.className = 'line' + (m.sys ? ' sys' : '');
    if (m.sys) div.textContent = m.text;
    else {
      const col = m.job && m.job !== 'manager' ? jobUi(m.job) : '#ffd66b';
      div.innerHTML = `<b style="color:${col}">${esc(m.name)}:</b> ${esc(m.text)}`;
    }
    this.el.chatlog.appendChild(div);
    while (this.el.chatlog.children.length > 40) this.el.chatlog.firstChild.remove();
    this.el.chatlog.scrollTop = 1e6;
    div._t = performance.now();
  }

  // ---- toasts / banners ----
  toast(text, kind = 'info', ms = 2600) {
    const box = $('#toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
  }
  banner(html, ms = 6000) {
    const b = this.el.banner;
    b.innerHTML = html; b.hidden = false;
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => { b.hidden = true; }, ms);
  }

  // ---- per-frame / on-change updates ----
  setMe(me) {
    this.el.money.textContent = fmt(me.money);
    const J = me.job ? JOBS[me.job] : null;
    this.el.jobname.textContent = J ? J.name : 'On break';
    this.el.badge.style.setProperty('--job', jobUi(me.job));
    this.el.tasks.textContent = `${me.tasks} task${me.tasks === 1 ? '' : 's'}`;
  }

  tick(now, g) {
    if (!g) return;
    const left = Math.max(0, g.payAt - now);
    const frac = 1 - left / T.payEvery;
    this.el.ring.style.setProperty('--p', (frac * 360).toFixed(0) + 'deg');
    const m = Math.floor(left / 60), s = Math.floor(left % 60);
    this.el.paynext.textContent = `pay ${m}:${String(s).padStart(2, '0')}`;
  }

  roster(list, myId, mgrId) {
    const groups = {};
    for (const p of list) (groups[p.job || 'none'] ||= []).push(p);
    let html = '';
    for (const job of [...JOB_ORDER, 'none']) {
      const ps = groups[job];
      if (!ps && job !== 'manager') continue;
      const name = job === 'none' ? 'On break' : JOBS[job].name;
      const col = jobUi(job);
      html += `<div class="pl-group"><div class="pl-head" style="--c:${col}">${name}<span>${ps ? ps.length : 0}</span></div>`;
      for (const p of ps || []) {
        html += `<div class="pl-row${p.id === myId ? ' me' : ''}${p.away ? ' away' : ''}">${esc(p.name)}${p.away ? ' <i>away</i>' : ''}<span>${p.tasks || ''}</span></div>`;
      }
      if (!ps && job === 'manager') html += `<div class="pl-row empty">nobody yet</div>`;
      html += '</div>';
    }
    this.el.plist.innerHTML = html;
    this.el.staff.hidden = mgrId !== myId;
  }

  prompt(text) {
    const p = this.el.prompt;
    if (!text) { if (!p.hidden) p.hidden = true; return; }
    const key = this.game.input.touch ? '' : '<kbd>E</kbd> ';
    const html = key + esc(text);
    if (p._h !== html) { p.innerHTML = html; p._h = html; }
    p.hidden = false;
    const use = $('#tuse');
    if (use && use._t !== text) { use.textContent = text.length > 14 ? 'Use' : text; use._t = text; }
  }

  deliveries(list) {
    const d = this.el.deliv;
    if (!list || !list.length) { d.hidden = true; return; }
    d.hidden = false;
    const html = '<div class="dl-head">Deliveries</div>' + list.map((o) => `<div class="dl-row"><b>${o.house}</b><span>#${o.num}</span><em>${o.dist} m</em></div>`).join('');
    if (d._h !== html) { d.innerHTML = html; d._h = html; }
  }

  stock(g, show) {
    const s = this.el.stock;
    if (!show) { s.hidden = true; return; }
    s.hidden = false;
    const html = Object.entries(g.stock).map(([k, v]) => `<div class="sm ${v <= 0 ? 'out' : v < 8 ? 'low' : ''}"><span>${k}</span><b>${v}</b></div>`).join('');
    if (s._h !== html) { s.innerHTML = '<div class="sm-head">Stock</div>' + html; s._h = html; }
  }

  fps(text) { const f = this.el.fps; if (text == null) { f.hidden = true; return; } f.hidden = false; f.textContent = text; }

  // ---- mini map ----
  drawMapBase() {
    const c = document.createElement('canvas');
    c.width = c.height = 400;
    const g = c.getContext('2d');
    const sx = 400 / (ISLAND.maxX - ISLAND.minX), sz = 400 / (ISLAND.maxZ - ISLAND.minZ), s = Math.min(sx, sz);
    this.mapS = s; this.mapOx = 200 - ((ISLAND.minX + ISLAND.maxX) / 2) * s; this.mapOz = 200 - ((ISLAND.minZ + ISLAND.maxZ) / 2) * s;
    const X = (x) => this.mapOx + x * s, Z = (z) => this.mapOz + z * s;
    g.fillStyle = '#3f9fe0'; g.fillRect(0, 0, 400, 400);
    g.fillStyle = '#8fcf60'; g.fillRect(X(ISLAND.minX), Z(ISLAND.minZ), (ISLAND.maxX - ISLAND.minX) * s, (ISLAND.maxZ - ISLAND.minZ) * s);
    g.fillStyle = '#5b5e66';
    for (const [x0, z0, x1, z1] of ROADS) g.fillRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
    g.fillStyle = '#c8452f'; g.fillRect(X(BUILDING.minX), Z(BUILDING.minZ), 36 * s, 32 * s);
    g.fillStyle = '#8e9ba7'; g.fillRect(X(-20), Z(183), 40 * s, 20 * s);
    g.fillStyle = '#f2e6c8';
    g.font = '700 13px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const h of HOUSES) {
      g.fillStyle = '#f2e6c8'; g.fillRect(X(h.x) - 5, Z(h.z) - 5, 10, 10);
      g.fillStyle = '#2b2e3b'; g.fillText(h.id, X(h.x), Z(h.z) + 13);
    }
    return c;
  }

  minimap(px, pz, yaw, others, targets, now) {
    if (now - this.lastMap < 100) return;
    this.lastMap = now;
    const cv = this.el.map, g = cv.getContext('2d'), W = cv.width;
    const s = this.mapS, zoom = 2.2;
    g.save();
    g.clearRect(0, 0, W, W);
    g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); g.clip();
    g.translate(W / 2, W / 2); g.scale(zoom, zoom);
    g.translate(-(this.mapOx + px * s), -(this.mapOz + pz * s));
    g.drawImage(this.mapBase, 0, 0);
    for (const t of targets) {
      g.beginPath(); g.arc(this.mapOx + t.x * s, this.mapOz + t.z * s, 5, 0, Math.PI * 2);
      g.fillStyle = t.color || '#ffd23f'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#000'; g.stroke();
    }
    for (const o of others) { g.fillStyle = '#fff'; g.beginPath(); g.arc(this.mapOx + o.x * s, this.mapOz + o.z * s, 2.4, 0, Math.PI * 2); g.fill(); }
    g.restore();
    // player arrow in the middle
    g.save(); g.translate(W / 2, W / 2); g.rotate(-yaw + Math.PI);
    g.fillStyle = '#ff3b30'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    g.strokeStyle = '#3a2a1e'; g.lineWidth = 4; g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); g.stroke();
  }

  fadeChat(now) {
    if (this.chatOpen) { for (const l of this.el.chatlog.children) l.classList.remove('old'); return; }
    for (const l of this.el.chatlog.children) if (now - l._t > 14000) l.classList.add('old');
  }
}

export { fmt };
