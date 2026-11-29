// Menus and pop-ups: job picker, settings, first-time tutorials, house menu, manager staff panel,
// controls help, and the vote cards on the right side.
import { JOBS, JOB_ORDER, TUTORIALS, HOUSE_PRICE, PAINT_PRICE, PAINTS, PAY, T, jobUi } from '../../shared/data.js';
import { HOUSES, HOUSE_BY_ID, SPOTS, houseDoor } from '../../shared/map.js';
import { esc } from './labels.js';
import { fmt } from './hud.js';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class Menus {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('modal');
    this.myVote = null;
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) return this.close();
      const b = e.target.closest('[data-a]');
      if (b && !b.disabled) { game.audio.play('click'); this.onAction(b.dataset.a, b.dataset.v, b); }
    });
    this.el.addEventListener('input', (e) => this.onInput(e));
    document.getElementById('sidecards').addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b) { game.audio.play('click'); this.onAction(b.dataset.a, b.dataset.v, b); }
    });
  }

  get open() { return !!this.kind; }

  show(kind, html, cls = '') {
    this.kind = kind;
    this.el.innerHTML = `<div class="modal ${cls}"><button class="x" data-a="close" aria-label="Close">x</button>${html}</div>`;
    this.el.classList.add('show');
  }
  close() {
    if (this.kind === 'tutorial' && this.tutorialJob) this.game.net.send({ t: 'seen', job: this.tutorialJob });
    this.kind = null; this.tutorialJob = null;
    this.el.classList.remove('show'); this.el.innerHTML = '';
  }
  refresh() { if (this.kind && this[this.kind] && ['jobs', 'house', 'staff'].includes(this.kind)) this[this.kind](); }

  // ---- job picker ----
  jobs() {
    const G = this.game, g = G.g, me = G.me;
    const counts = {};
    for (const p of G.roster.values()) if (p.job) counts[p.job] = (counts[p.job] || 0) + 1;
    const M = g?.mgr || {};
    const cards = JOB_ORDER.map((j) => {
      const J = JOBS[j], mine = me.job === j;
      let btn;
      if (j === 'manager') {
        if (M.id === G.myId) btn = `<button class="btn" data-a="stepdown">Step down</button>`;
        else if (M.id != null) btn = `<button class="btn" data-a="voteout" ${M.out ? 'disabled' : ''}>Vote to replace</button>`;
        else btn = `<button class="btn go" data-a="run">${M.vote ? 'Join the vote' : 'Run for manager'}</button>`;
      } else btn = mine ? `<button class="btn" disabled>Your job</button>` : `<button class="btn go" data-a="job" data-v="${j}">Work here</button>`;
      const who = j === 'manager' ? (M.id != null ? esc(G.roster.get(M.id)?.name || '?') : 'nobody') : `${counts[j] || 0} working${g?.npc?.[j] ? ' - a helper is covering' : ''}`;
      return `<div class="jobcard${mine ? ' mine' : ''}" style="--c:${jobUi(j)}"><div class="jc-top"><b>${J.name}</b><small>${who}</small></div><p>${J.desc}</p>${btn}</div>`;
    }).join('');
    this.show('jobs', `<h2>Pick a job</h2><p class="sub">Switch any time. You are paid every 3 minutes for the work you actually do.</p>
      <div class="jobgrid">${cards}</div>
      <div class="foot"><button class="btn" data-a="job" data-v="none" ${me.job ? '' : 'disabled'}>Take a break</button></div>`, 'wide');
  }

  // ---- tutorial ----
  tutorial(job) {
    const J = JOBS[job];
    this.tutorialJob = job;
    this.show('tutorial', `<div class="tut" style="--c:${jobUi(job)}"><div class="tut-badge">New job</div><h2>${J.name}</h2>
      <ol>${TUTORIALS[job].map((s) => `<li>${s}</li>`).join('')}</ol>
      <button class="btn go big" data-a="close">Got it!</button></div>`);
  }

  // ---- settings ----
  settings() {
    const S = this.game.settings;
    const q = (v, l) => `<button class="seg${S.quality === v ? ' sel' : ''}" data-a="quality" data-v="${v}">${l}</button>`;
    this.show('settings', `<h2>Settings</h2>
      <div class="set"><label>Graphics</label><div class="segs">${q('auto', 'Auto')}${q('low', 'Low')}${q('medium', 'Medium')}${q('high', 'High')}</div></div>
      <p class="small">Auto lowers the resolution if the game gets slow (good for Chromebooks). High adds shadows.</p>
      <div class="set"><label>View distance <b id="vdv">${S.view || 'auto'}</b></label><input type="range" min="0" max="300" step="10" value="${S.view || 0}" data-s="view"></div>
      <div class="set"><label>Master volume</label><input type="range" min="0" max="1" step="0.05" value="${S.volume}" data-s="volume"></div>
      <div class="set"><label>Effects volume</label><input type="range" min="0" max="1" step="0.05" value="${S.sfx}" data-s="sfx"></div>
      <div class="set"><label>Camera speed</label><input type="range" min="0.3" max="2.5" step="0.1" value="${S.sens}" data-s="sens"></div>
      <div class="set checks">
        <label><input type="checkbox" data-s="invertY" ${S.invertY ? 'checked' : ''}> Invert camera up/down</label>
        <label><input type="checkbox" data-s="names" ${S.names ? 'checked' : ''}> Name tags</label>
        <label><input type="checkbox" data-s="fps" ${S.fps ? 'checked' : ''}> Show FPS</label>
        <label><input type="checkbox" data-s="minimap" ${S.minimap ? 'checked' : ''}> Mini map</label>
      </div>
      <div class="foot"><button class="btn" data-a="help">Controls</button><button class="btn" data-a="leave">Leave game</button><button class="btn go" data-a="close">Done</button></div>`);
  }

  onInput(e) {
    const k = e.target.dataset.s;
    if (!k) return;
    const S = this.game.settings;
    S[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
    if (k === 'view') { document.getElementById('vdv').textContent = S.view || 'auto'; }
    this.game.applySettings(k);
  }

  help() {
    this.show('help', `<h2>Controls</h2>
      <div class="keys">
        <div><kbd>W A S D</kbd> walk / drive</div><div><kbd>Mouse drag</kbd> look around</div>
        <div><kbd>Wheel</kbd> zoom</div><div><kbd>Space</kbd> jump / handbrake</div>
        <div><kbd>Shift</kbd> run</div><div><kbd>E</kbd> use / get in or out</div>
        <div><kbd>Click</kbd> buttons, ovens, job boards</div><div><kbd>J</kbd> job menu</div>
        <div><kbd>H</kbd> house menu</div><div><kbd>B</kbd> build mode (at home)</div>
        <div><kbd>Enter</kbd> chat</div><div><kbd>Tab</kbd> player list</div>
        <div><kbd>M</kbd> mini map</div><div><kbd>Esc</kbd> settings / close</div>
      </div>
      <p class="small">Station shortcuts: number keys pick buttons, Enter confirms. Cooks take pizzas out with Z X C V.</p>
      <div class="foot"><button class="btn go" data-a="close">OK</button></div>`);
  }

  // ---- house ----
  house() {
    const G = this.game, me = G.me, H = me.house;
    const myHouse = me.plot ? HOUSE_BY_ID[me.plot] : null;
    const free = G.housesList.filter((h) => h[1] == null).map((h) => h[0]);
    let body;
    if (!H.owned) {
      body = `<p>Buy a house to decorate it with furniture. Your furniture is saved and comes with you to any free house on any server.</p>
        <div class="big-price">${fmt(HOUSE_PRICE)}</div>
        <button class="btn go big" data-a="buyhouse" ${me.money >= HOUSE_PRICE ? '' : 'disabled'}>${me.money >= HOUSE_PRICE ? 'Buy a house' : 'Keep working to afford it'}</button>
        <p class="small">Tip: walk up to any empty house and press E to buy that one.</p>`;
    } else if (!myHouse) {
      body = `<p>You own a house but have not moved in on this server yet. Pick a free one:</p>
        <div class="houses">${HOUSES.map((h) => `<button class="hbtn" data-a="claim" data-v="${h.id}" ${free.includes(h.id) ? '' : 'disabled'}>${h.id}</button>`).join('')}</div>`;
    } else {
      body = `<p>You live at <b>${myHouse.id}</b>. ${H.items.length} item${H.items.length === 1 ? '' : 's'} placed.</p>
        <div class="foot left"><button class="btn go" data-a="gohome">Go home</button><button class="btn" data-a="build">Build mode (B)</button><button class="btn" data-a="moveout">Move out</button></div>
        <h3>Wall paint (${fmt(PAINT_PRICE)})</h3>
        <div class="swatches">${PAINTS.map((c, i) => `<button class="sw${H.paint === i ? ' sel' : ''}" style="--c:${hex(c)}" data-a="paint" data-v="${i}"></button>`).join('')}</div>`;
    }
    this.show('house', `<h2>My house</h2>${body}`);
  }

  // ---- manager staff panel ----
  staff() {
    const G = this.game, M = G.g?.mgr;
    if (!M || M.id !== G.myId) return this.close();
    const left = Math.max(0, M.termEnd - G.simNow());
    const rows = [...G.roster.values()].filter((p) => p.id !== G.myId).map((p) => {
      const idle = p.job ? p.idle : 0;
      return `<div class="staffrow"><b>${esc(p.name)}</b><span class="jobchip" style="--c:${jobUi(p.job)}">${p.job ? JOBS[p.job].name : 'On break'}</span>
        <span>${p.tasks} tasks</span><span class="${idle >= T.idleBreak ? 'warn' : ''}">${p.job ? (idle >= 60 ? Math.floor(idle / 60) + 'm idle' : 'busy') : ''}</span>
        <span class="acts">${PAY.bonusAmounts.map((a) => `<button class="btn tiny" data-a="bonus" data-v="${p.id}:${a}" ${p.job && M.budget >= a ? '' : 'disabled'}>+$${a}</button>`).join('')}
        <button class="btn tiny warn" data-a="break" data-v="${p.id}" ${p.job && idle >= T.idleBreak ? '' : 'disabled'} title="Only for people idle ${T.idleBreak}s+">Send on break</button></span></div>`;
    }).join('') || '<p class="small">Nobody else is here yet.</p>';
    this.show('staff', `<h2>Staff</h2><p class="sub">Bonus budget <b>${fmt(M.budget)}</b> - term ends in ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}</p>
      <div class="stafflist">${rows}</div>
      <form class="announce" data-form="announce"><input maxlength="90" placeholder="Announcement to everyone..." id="annin"><button class="btn" data-a="announce">Announce</button></form>
      <div class="foot"><button class="btn warn" data-a="stepdown">Step down</button><button class="btn go" data-a="close">Close</button></div>`, 'wide');
    const f = this.el.querySelector('[data-form]');
    if (f) f.onsubmit = (e) => { e.preventDefault(); this.onAction('announce'); };
  }

  // ---- vote cards (right side, not blocking) ----
  votes(g) {
    const G = this.game, side = document.getElementById('sidecards'), M = g.mgr;
    let html = '';
    if (M.vote) {
      if (this.voteEnds !== M.vote.ends) { this.voteEnds = M.vote.ends; this.myVote = M.vote.cands.includes(G.myId) ? G.myId : null; }
      const left = Math.max(0, Math.ceil(M.vote.ends - G.simNow()));
      html += `<div class="scard vote"><b>Manager vote</b><small>${left}s left</small>
        ${M.vote.cands.map((c) => `<button class="vbtn${this.myVote === c ? ' sel' : ''}" data-a="ballot" data-v="${c}">${esc(G.roster.get(c)?.name || '?')}<span>${M.vote.tally[c] || 0}</span></button>`).join('')}
        ${M.vote.cands.includes(G.myId) ? '' : '<button class="vbtn ghost" data-a="run">I want to run too</button>'}</div>`;
    }
    if (M.out && M.id !== G.myId) {
      const left = Math.max(0, Math.ceil(M.out.ends - G.simNow()));
      html += `<div class="scard vote"><b>Replace ${esc(G.roster.get(M.id)?.name || 'the manager')}?</b><small>${left}s left - ${M.out.yes} yes / ${M.out.no} no</small>
        <div class="vrow"><button class="vbtn" data-a="outvote" data-v="1">Yes</button><button class="vbtn" data-a="outvote" data-v="0">No</button></div></div>`;
    }
    if (side._h !== html) { side.innerHTML = html; side._h = html; }
  }

  payCard(amount, tasks) {
    const side = document.getElementById('toasts');
    const d = document.createElement('div');
    d.className = 'paycard' + (amount ? '' : ' none');
    d.innerHTML = amount ? `<b>Payday!</b><span>+${fmt(amount)}</span><small>${tasks} task${tasks === 1 ? '' : 's'} done</small>` : `<b>Payday</b><span>$0</span><small>No work, no pay. Pick a job with J!</small>`;
    side.appendChild(d);
    setTimeout(() => d.classList.add('out'), 4200);
    setTimeout(() => d.remove(), 4700);
  }

  onAction(a, v) {
    const G = this.game, send = (m) => G.net.send(m);
    switch (a) {
      case 'close': this.close(); break;
      case 'job': send({ t: 'job', job: v === 'none' ? null : v }); this.close(); if (v !== 'none') G.goToJob(v); break;
      case 'run': send({ t: 'mgr', op: 'run' }); this.close(); break;
      case 'voteout': send({ t: 'mgr', op: 'out' }); this.close(); break;
      case 'stepdown': send({ t: 'mgr', op: 'stepDown' }); this.close(); break;
      case 'ballot': this.myVote = +v; send({ t: 'mgr', op: 'ballot', c: +v }); document.getElementById('sidecards')._h = ''; break;
      case 'outvote': send({ t: 'mgr', op: 'outBallot', yes: v === '1' }); break;
      case 'bonus': { const [to, amt] = v.split(':').map(Number); send({ t: 'mgr', op: 'bonus', to, amt }); setTimeout(() => this.refresh(), 300); break; }
      case 'break': send({ t: 'mgr', op: 'break', to: +v }); setTimeout(() => this.refresh(), 300); break;
      case 'announce': { const i = document.getElementById('annin'); if (i && i.value.trim()) { send({ t: 'mgr', op: 'announce', text: i.value.trim() }); i.value = ''; } break; }
      case 'quality': G.settings.quality = v; G.applySettings('quality'); this.settings(); break;
      case 'help': this.help(); break;
      case 'leave': location.reload(); break;
      case 'buyhouse': send({ t: 'house', op: 'buy' }); this.close(); break;
      case 'claim': send({ t: 'house', op: 'claim', id: v }); this.close(); break;
      case 'moveout': send({ t: 'house', op: 'leave' }); this.close(); break;
      case 'paint': send({ t: 'house', op: 'paint', c: +v }); setTimeout(() => this.refresh(), 300); break;
      case 'gohome': { const h = HOUSE_BY_ID[G.me.plot]; if (h) { const d = houseDoor(h); G.teleport(d.x, d.z, h.face + Math.PI); } this.close(); break; }
      case 'build': this.close(); G.build.toggle(); break;
    }
  }
}
