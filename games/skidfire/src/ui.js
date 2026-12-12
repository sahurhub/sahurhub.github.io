// SKIDFIRE - menus: the start screen, playing online or on this computer, parties, the pause screen, settings, controls and credits.
import { DEFAULTS, crosshair } from './settings.js';
import { CREDITS, OWN } from './credits.js';
import { MODE_LIST } from '../shared/modes/list.js';
import { scoreTable } from './hud.js';

const COLOURS = [['#7dffb0', 'Green'], ['#ffffff', 'White'], ['#5ee7ff', 'Blue'], ['#ffe14d', 'Yellow'], ['#ff7ad9', 'Pink'], ['#ff5a3c', 'Red']];
const CONTROLS = [['W A S D', 'Move'], ['Mouse', 'Look'], ['1', 'Main weapon'], ['2', 'Pistol'], ['3', 'Knife'], ['B', 'Pick your weapons'], ['Left click', 'Fire, or slash with the knife'], ['Right click', 'Scope (sniper rifle), or stab with the knife'], ['C while running', 'Slide'], ['C while slow', 'Crouch'], ['Space', 'Jump, or cut a slide short'], ['Shift', 'Walk quietly'], ['R', 'Reload'], ['F', 'Look at your weapon'], ['E', 'Plant or defuse the bomb (Bomb Defusal)'], ['Tab (hold)', 'Scores'], ['Enter', 'Chat to everybody in the match (online). On the main menu: write in the menu chat'], ['Y', 'Chat to your party (online)'], ['Tab (while chatting)', 'Switch between everybody and your party'], ['Esc', 'Pause, or close the chat']];
const LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
const WHY = [['words', 'Bad words'], ['spam', 'Spam'], ['cheat', 'Cheating'], ['name', 'Bad name'], ['other', 'Something else']];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TITLES = { settings: 'Settings', controls: 'Controls', credits: 'Credits', party: 'Party', players: 'Players' };

export class UI {
  // net: what main.js knows about the server (status, name, counts, party). It changes it and calls refresh().
  constructor(el, set, act, sfx, net) {
    this.el = el; this.set = set; this.act = act; this.sfx = sfx; this.net = net; this.mode = 'menu'; this.panel = null; this.where = 'online'; this.reporting = null;
    el.innerHTML = `
      <main class="menu" id="menu">
        <header><h1 class="logo">Skid<b>fire</b></h1><p class="rule">Slide to go faster. Moving never spoils your aim.</p></header>
        <nav id="nav" class="nav-main"></nav>
        <section class="play" id="play" hidden></section>
        <p class="note" id="note"></p>
      </main>
      <aside class="panel" id="panel" hidden><div class="head"><h2 id="ptitle"></h2><button class="x" data-do="close">Close</button></div><div class="body" id="pbody"></div></aside>
      <section class="end" id="end" hidden></section>
      <button class="again" id="again" hidden><b>Click to play</b><span>Your mouse will steer the view. Esc lets go of it.</span></button>`;
    this.$ = (id) => el.querySelector('#' + id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do],#again'); if (!b) return;
      sfx.wake(); sfx.play('ui');
      const d = b.id === 'again' ? 'play' : b.dataset.do, v = b.dataset.v;
      if (d === 'close') this.open(null);
      else if (TITLES[d]) this.open(this.panel === d ? null : d);
      else if (d === 'reset') { Object.assign(this.set, DEFAULTS, { cross: { ...DEFAULTS.cross } }); this.act.changed(); this.open('settings'); }
      else if (d === 'level') { this.set.level = v; for (const x of b.parentNode.children) x.classList.toggle('on', x === b); this.act.changed(); }
      else if (d === 'modes') { this.open(null); this.page('modes'); }
      else if (d === 'back') this.page('main');
      else if (d === 'where') { this.where = v; this.page('modes'); }
      else if (d === 'mode') act.start(v);
      else if (d === 'quick') act.quick(v);
      else if (d === 'room') act.room(v);
      else if (d === 'joincode') act.code(this.$('code').value);
      else if (d === 'partymake') act.party('create');
      else if (d === 'partyjoin') act.party('join', this.$('pcode').value);
      else if (d === 'partyleave') act.party('leave');
      else if (d === 'partykick') act.party('kick', null, v);
      else if (d === 'copy') this.copy(v, b);
      else if (d === 'mute') { act.mute(v, b.dataset.n, true); this.open('players'); }
      else if (d === 'unmute') { act.mute(v, b.dataset.n, false); this.open(this.panel === 'settings' ? 'settings' : 'players'); }
      else if (d === 'report') { this.reporting = this.reporting === v ? null : v; this.open('players'); }
      else if (d === 'why') { act.report(this.reporting, v); this.reporting = null; this.open('players'); }
      else act[d]?.();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.target.id === 'code') { e.preventDefault(); act.code(e.target.value); } else if (e.target.id === 'pcode') { e.preventDefault(); act.party('join', e.target.value); }
    });
    el.addEventListener('input', (e) => { if (e.target.id === 'code' || e.target.id === 'pcode') { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); return; } this.edit(e.target); });
    el.addEventListener('change', (e) => this.edit(e.target, true));
  }

  // what: 'menu', 'pause', 'again' (the browser wants one more click), 'end' (the results) or null (playing)
  show(what) {
    this.mode = what; this.$('menu').hidden = what !== 'menu' && what !== 'pause'; this.$('again').hidden = what !== 'again'; this.$('end').hidden = what !== 'end';
    this.el.classList.toggle('paused', what === 'pause' || what === 'end'); if (!what || what === 'again' || what === 'end') { this.open(null); return; }
    this.nav();
    this.page('main');
    if (what === 'pause' && this.online) this.note(this.roomLine()); else if (what === 'menu') this.note('');
  }
  nav() {
    const b = (d, t, c = '') => `<button data-do="${d}" class="${c}">${t}</button>`, what = this.mode, n = this.net, unread = n.unread ? ` <small class="badge">${n.unread}</small>` : '';
    if (what === 'pause') this.$('nav').innerHTML = b('play', 'Carry on', 'go') + (this.online ? b('players', 'Players') : b('restart', 'Start again')) + b('settings', 'Settings') + b('controls', 'Controls') + b('leave', this.online ? 'Leave match' : 'Leave');
    else this.$('nav').innerHTML = b('modes', 'Play', 'go') + b('party', 'Party' + unread) + b('settings', 'Settings') + b('controls', 'Controls') + b('credits', 'Credits');
    this.marks();
  }
  get online() { return !!this.act.online?.(); }
  roomLine() { return this.act.roomInfo?.() || ''; }

  // the left side of the menu: 'main' (the buttons) or 'modes' (pick a mode)
  page(p) {
    if (p === 'modes' && this.mode !== 'menu') p = 'main';
    this.pageNow = p;
    this.$('nav').hidden = p !== 'main'; this.$('play').hidden = p !== 'modes'; this.el.classList.toggle('picking', p === 'modes');
    if (p === 'modes') { const f = document.activeElement && document.activeElement.id === 'code', v = f ? this.$('code').value : ''; this.$('play').innerHTML = this.modes(); if (f) { this.$('code').value = v; this.$('code').focus(); } }
    this.marks();
  }
  modes() {
    const n = this.net, on = this.where === 'online';
    const tabs = `<div class="pick where" role="group" aria-label="Where to play"><button data-do="where" data-v="online" class="${on ? 'on' : ''}">Online</button><button data-do="where" data-v="offline" class="${on ? '' : 'on'}">On this computer</button></div>`;
    if (!on) {
      const lv = `<div class="botlevel"><span>Bots</span><div class="pick" role="group" aria-label="How good the bots are">${LEVELS.map(([v, t]) => `<button data-do="level" data-v="${v}" class="${this.set.level === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
      return `<h2>Play</h2>${tabs}<ul class="modes">${MODE_LIST.map((m) => `<li><button data-do="mode" data-v="${m.id}"><b>${esc(m.name)}</b><span>${esc(m.text)}</span></button></li>`).join('')}</ul>
        ${lv}<button class="plain back" data-do="back">Back</button>`;
    }
    const st = n.status === 'on' ? `Online as <b>${esc(n.name)}</b>${n.guest ? ' (guest: sign in to Hub CLP Chat to use your name)' : ''}  ·  ${n.n || 1} playing` : n.status === 'connecting' ? (n.tries > 1 ? 'The Skidfire server is not answering. Trying again. You can still play on this computer.' : 'Connecting to the Skidfire server') : 'Not connected to the Skidfire server.';
    const ok = n.status === 'on', lead = !n.party || n.party.you === n.party.members.find((m) => m.leader)?.key;
    const list = MODE_LIST.filter((m) => !m.offline).map((m) => `<li class="two"><button data-do="quick" data-v="${m.id}" ${ok ? '' : 'disabled'}><b>${esc(m.name)}${n.modes && n.modes[m.id] ? `<small>${n.modes[m.id]} playing</small>` : ''}</b><span>${esc(m.text)}</span></button><button class="roomb" data-do="room" data-v="${m.id}" ${ok ? '' : 'disabled'} title="Make a room only people with its code can join">Room</button></li>`).join('');
    const party = n.party ? `<br>${lead ? `You lead a party of ${n.party.members.length}: everybody in it comes with you, on your team.` : 'Your party leader picks the match. You join it together.'}` : '';
    return `<h2>Play</h2>${tabs}<p class="netline ${ok ? 'ok' : ''}">${st}${party}</p>
      <ul class="modes">${list}</ul>
      <div class="joinrow"><span>Room code</span><input id="code" maxlength="5" placeholder="ABCDE" autocomplete="off" spellcheck="false" aria-label="Room code" ${ok ? '' : 'disabled'}><button class="plain" data-do="joincode" ${ok ? '' : 'disabled'}>Join</button><button class="plain" data-do="back">Back</button></div>`;
  }
  // the results of a match: what the mode says about it (who won), and everybody's scores
  results(match, me, map, again = true) {
    const r = match.mode.result(match, me), online = match.online;
    this.$('end').innerHTML = `<h2>${esc(r.head)}</h2><p class="sub">${esc(map)}  ·  ${esc(r.sub)}</p>
      ${scoreTable(match, me)}
      ${online ? '<p class="nextin" id="nextin"></p>' : ''}
      <div class="row2">${again && !online ? '<button data-do="restart" class="go">Play again</button>' : ''}<button data-do="leave">${online ? 'Leave' : 'Menu'}</button></div>`;
  }
  nextIn(s) { const e = this.$('nextin'); if (e) e.textContent = s > 0.5 ? `The next match starts in ${Math.ceil(s)} s` : 'The next match is starting'; }
  note(t) { this.$('note').textContent = t; }
  marks() { for (const b of this.$('nav').querySelectorAll('button')) if (TITLES[b.dataset.do]) b.classList.toggle('on', b.dataset.do === this.panel); }
  // something about the server changed: draw what shows it again
  refresh() {
    if (this.mode === 'menu') { this.nav(); if (this.pageNow === 'modes') this.page('modes'); }
    if (this.panel === 'party' || this.panel === 'players') this.open(this.panel);
  }

  open(p) {
    this.panel = p; this.$('panel').hidden = !p; this.marks();
    if (!p) { this.act.panel?.(null); return; }
    this.$('ptitle').textContent = TITLES[p];
    const keep = this.$('pbody').scrollTop, again = this.shown === p; this.shown = p;
    this.$('pbody').innerHTML = this[p](); this.$('pbody').scrollTop = again ? keep : 0;
    if (p === 'settings') this.preview();
    this.act.panel?.(p, this.$('pchat'));
  }

  // ---------------------------------------------------------------- online: parties and players
  party() {
    const n = this.net, P = n.party;
    if (n.status !== 'on') return `<p>Parties need the Skidfire server, and this page is not connected to it right now${n.status === 'connecting' ? ' (trying again)' : ''}.</p>`;
    if (!P) return `<p>Make a party and send its code to your friends, so you can play together: up to 5 people. The party stays together between matches and is on the same team in team modes.</p>
      <button class="plain wide" data-do="partymake">Make a party</button>
      <h3>Join a party</h3><div class="joinrow"><input id="pcode" maxlength="5" placeholder="ABCDE" autocomplete="off" spellcheck="false" aria-label="Party code"><button class="plain" data-do="partyjoin">Join</button></div>`;
    const lead = P.members.find((m) => m.leader), me = P.you, iLead = lead && lead.key === me;
    return `<div class="pcode"><span>Party code</span><b>${esc(P.code)}</b><button class="plain" data-do="copy" data-v="${esc(P.code)}">Copy</button></div>
      <p class="small">Send the code to your friends. ${P.members.length} of 5 in the party. ${iLead ? 'You lead it: when you start a match, everybody comes with you.' : `${esc(lead ? lead.name : 'The leader')} leads it and picks the match.`}</p>
      <ul class="people">${P.members.map((m) => `<li><b>${esc(m.name)}${m.key === me ? ' (you)' : ''}</b>${m.leader ? '<small>Leader</small>' : ''}<span>${esc(m.where)}</span>${iLead && m.key !== me ? `<button class="plain" data-do="partykick" data-v="${esc(m.key)}">Remove</button>` : ''}</li>`).join('')}</ul>
      <h3>Party chat</h3><div id="pchat" class="pchat"></div>
      <button class="plain" data-do="partyleave">Leave the party</button>`;
  }
  players() {
    const m = this.act.match?.(), me = m && m.me;
    if (!m || !m.online) return '<p>This list is for online matches.</p>';
    const people = m.players.filter((q) => !q.bot), bots = m.players.length - people.length;
    const row = (q) => {
      const muted = this.act.muted?.(q.key), self = q === me;
      const btns = self ? '' : `<button class="plain" data-do="${muted ? 'unmute' : 'mute'}" data-v="${esc(q.key)}" data-n="${esc(q.name)}">${muted ? 'Unmute' : 'Mute'}</button><button class="plain" data-do="report" data-v="${esc(q.key)}">Report</button>`;
      const why = this.reporting === q.key ? `<div class="why"><span>Why are you reporting ${esc(q.name)}?</span>${WHY.map(([v, t]) => `<button class="plain" data-do="why" data-v="${v}">${t}</button>`).join('')}</div>` : '';
      return `<li><i style="background:${q.colour}"></i><b>${esc(q.name)}${self ? ' (you)' : ''}</b>${q.party && me.party === q.party && !self ? '<small>Party</small>' : ''}<span>${q.ping ? q.ping + ' ms' : ''}</span>${btns}${why}</li>`;
    };
    return `<p class="small">${people.length} ${people.length === 1 ? 'person' : 'people'} and ${bots} bot${bots === 1 ? '' : 's'} in this match. Muting hides someone's chat on this computer. A report goes to the Hub CLP admins with what they said last.</p>
      <ul class="people">${people.map(row).join('')}</ul>`;
  }
  copy(text, b) { navigator.clipboard?.writeText(text).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Select it'; }); }

  // ---------------------------------------------------------------- panels
  controls() { return `<dl class="keys">${CONTROLS.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join('')}</dl><h3>Chaining slides</h3><p>Every well-timed slide adds about 10% speed, up to 150%. The thin line under the speed meter shows how much of the slide is left. When it turns white, press C again before it runs out.</p><p>You can also slide, jump, and slide again as you land. Sliding downhill lasts longer.</p><h3>Aim</h3><p>Standing, running, crouching and sliding are all equally accurate. Holding fire makes the rifle climb: pull the mouse down to keep it on target.</p><h3>Knife</h3><p>A stab in the back always knocks somebody over. From the front it takes two stabs or three slashes.</p><h3>Weapons</h3><p>Press B to pick your main weapon and pistol. Everything is free. The change happens at once while you are protected after coming in, otherwise the next time you come in.</p>
      <h3>Online</h3><p>Quick play puts you in a match with other people; bots fill the empty places and step aside when somebody comes in. Room makes a match only people with its code can join. A party (up to 5) joins matches together and stays together between them. In a match, chat with Enter (everybody in it) or Y (your party). Esc closes the chat.</p><p>On the main menu, the chat on the right is for everybody online who is in the menu too (Tab switches to your party). Click a name there to mute or report that person.</p>
      <h3>Free-for-all</h3><p>Everybody against everybody for 10 minutes. Most kills wins. You come back 2 seconds after you go down, and nobody can hurt you for 3 seconds, until you fire. A kill gives you a magazine of spare bullets for that gun.</p>
      <h3>Team Deathmatch</h3><p>Five against five. First team to 75 kills, or the most after 10 minutes. Bullets go through your teammates. Their names show above their heads.</p>
      <h3>Gun Game</h3><p>Everybody starts with the same gun. Every kill swaps it for the next one: 14 guns, then the knife. The first knife kill on the last step wins.</p>
      <h3>One Shot</h3><p>A pistol with one bullet, and the knife. Any hit knocks anybody over, and each kill gives you a bullet back. You have 3 lives. The last one still in wins. When you are out, click to watch somebody else.</p>
      <h3>Bomb Defusal</h3><p>Five against five on Dry Dock. Attackers plant the bomb at site A or B (hold E), defenders stop them or defuse it (hold E, faster with a kit). Nobody comes back until the next round. Buy weapons at the start of each round with B. First to 13 rounds wins, sides swap after 12, 12 all is a draw.</p>`; }

  credits() { return `<p>${OWN}</p>` + CREDITS.map((g) => `<h3>${esc(g.title)}</h3><ul class="credits">${g.list.map((c) => `<li><a href="${c.link}" target="_blank" rel="noopener">${esc(c.name)}</a><span>${esc(c.by)}</span><a class="lic" href="${c.licence[1]}" target="_blank" rel="noopener">${esc(c.licence[0])}</a></li>`).join('')}</ul>`).join(''); }

  settings() {
    const s = this.set, c = s.cross;
    const slide = (k, name, min, max, st, v, unit = '') => `<label class="row"><span>${name}</span><input type="range" data-set="${k}" min="${min}" max="${max}" step="${st}" value="${v}"><output>${v}${unit}</output></label>`;
    const tick = (k, name, v) => `<label class="row tick"><span>${name}</span><input type="checkbox" data-set="${k}" ${v ? 'checked' : ''}></label>`;
    return `<h3>Mouse and view</h3>
      <label class="row"><span>Sensitivity</span><input type="range" data-set="sens" min="0.1" max="6" step="0.05" value="${s.sens}"><input type="number" data-set="sens" min="0.05" max="12" step="0.01" value="${s.sens}" aria-label="Sensitivity"></label>
      ${slide('fov', 'Field of view', 80, 115, 1, s.fov)}
      <h3>Sound</h3>${slide('volume', 'Volume', 0, 100, 1, s.volume)}
      <h3>Graphics</h3>
      <div class="row"><span>Quality</span><div class="pick" role="group" aria-label="Graphics quality">${[['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([v, t]) => `<button data-do="quality${v}" class="${s.quality === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <p class="small" id="qnote">${this.qnote()}</p>
      <h3>Crosshair</h3>
      <div class="cross-set"><div class="try" id="try"></div><div>
        <div class="row"><span>Colour</span><div class="swatch">${COLOURS.map(([v, t]) => `<button data-do="colour" data-v="${v}" style="--c:${v}" class="${c.colour === v ? 'on' : ''}" aria-label="${t}" title="${t}"></button>`).join('')}</div></div>
        ${slide('cross.size', 'Length', 1, 16, 1, c.size)}${slide('cross.gap', 'Gap', 0, 14, 1, c.gap)}${slide('cross.thick', 'Thickness', 1, 5, 1, c.thick)}
      </div></div>
      ${tick('cross.dot', 'Dot in the middle', c.dot)}${tick('cross.outline', 'Dark outline', c.outline)}
      <h3>On screen</h3>
      ${tick('tips', 'Things to try', s.tips)}${tick('numbers', 'Damage numbers', s.numbers)}${tick('fps', 'Frames per second', s.fps)}${tick('chat', 'Chat (online)', s.chat)}
      ${this.mutedList()}
      <button class="plain" data-do="reset">Put everything back</button>`;
  }
  mutedList() {
    const l = this.act.mutedList?.() || [];
    return l.length ? `<div class="mutedlist"><span>Muted in chat (click to unmute)</span>${l.map(([k, n]) => `<button class="plain" data-do="unmute" data-v="${esc(k)}" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '';
  }
  qnote() { return { auto: 'Lowers the sharpness by itself when this computer gets slow.', low: 'For slow computers. Reload the page once to get all of it.', medium: 'Normal sharpness.', high: 'Full sharpness. Best with a graphics card.' }[this.set.quality]; }
  preview() { const t = this.$('try'); if (t) t.innerHTML = crosshair(this.set.cross); }
  quality(q) { this.set.quality = q; this.act.changed(); for (const b of this.el.querySelectorAll('.pick button')) b.classList.toggle('on', b.dataset.do === 'quality' + q); this.$('qnote').textContent = this.qnote(); }

  edit(t, done) {
    const k = t.dataset && t.dataset.set; if (!k) return;
    const box = t.type === 'checkbox'; let v = box ? t.checked : parseFloat(t.value);
    if (!box) { if (!Number.isFinite(v)) { if (done) t.value = this.set[k]; return; } const c = Math.min(+t.max, Math.max(+t.min, v)); if (c !== v && t.type === 'number' && !done) return; v = c; if (done && t.type === 'number') t.value = v; }
    const [a, b] = k.split('.'); if (b) this.set[a][b] = v; else this.set[a] = v;
    const row = t.closest('.row'), o = row.querySelector('output'); if (o) o.textContent = v;
    for (const e of row.querySelectorAll('input')) if (e !== t) e.value = v;
    this.act.changed(); this.preview();
    if (done && k === 'volume') this.sfx.play('hit');
  }
}
