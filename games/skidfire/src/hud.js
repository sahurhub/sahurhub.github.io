// SKIDFIRE - what you see on top of the picture while playing. Only touches the page when something really changed.
import * as THREE from 'three';
import { MOVE as M } from '../shared/config.js';
import { WEAPONS } from '../shared/weapons.js';
import { slideGain } from '../shared/move.js';
import { crosshair } from './settings.js';
import { TIPS } from '../shared/modes/practice.js';

const S = M.slide, V = new THREE.Vector3(), POPS = 10, ARCS = 4, FEED = 6, TAGS = 8, DEG = Math.PI / 180;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const place = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const clock = (s) => { s = Math.ceil(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
// small drawings for the kill feed
export const ICON = {
  rifle: '<svg class="w" width="52" height="16" viewBox="0 0 52 16" aria-label="rifle"><path d="M1 5.5h5.5l1.5-1.5h23l1-1.4h3.4V4H51v2.2H35.6V8l-3.4 1.3v5.2h-4.6l-1.4-4.4h-3.6l-2 4.4h-4.3l1.1-4.4H9.4L6 13.4H1.2z"/></svg>',
  halberd: '<svg class="w" width="54" height="16" viewBox="0 0 54 16" aria-label="Halberd"><path d="M1 5h6l1-1.6h24l1-1.4h4V4h16v2.6H37v1.9l-4 1.3v4.7h-5l-1.4-4.2h-3.4l-2 4.2h-4.5l1.2-4.4H9.6L6 13.6H1z"/></svg>',
  wasp: '<svg class="w" width="40" height="16" viewBox="0 0 40 16" aria-label="Wasp"><path d="M1 4h2v3.4h5.4V3.6h19.4l1-1.2h2V4H38v2.2h-7.2V8h-5.6v6.6h-4L20.4 8h-3l-2.2 4.6h-4L12.8 8H3v3.2H1z"/></svg>',
  breaker: '<svg class="w" width="56" height="16" viewBox="0 0 56 16" aria-label="Breaker"><path d="M1 6.6 12.4 4.6h13.4V3.4H55v2H40.4v.9h-3.4v-.9h-7v.9H26.2v2l-2.6 1.4v4.6h-4.4l-.6-4.6h-4L5 12.8H1z"/></svg>',
  longreach: '<svg class="w" width="60" height="16" viewBox="0 0 60 16" aria-label="Longreach"><path d="M1 6 14 4.4h8.4V1.4h13.4v3h3.6V4H59v1.6H40v2H24.4l-2 1.4v4.8H18l-.8-4.8h-5L5 12.6H1z"/></svg>',
  pip: '<svg class="w" width="26" height="16" viewBox="0 0 26 16" aria-label="Pip"><path d="M2 2.4h21.6v4.4H10.2L8.4 8.2l.8 6.6H4.4L5.6 7 2 6.6z"/></svg>',
  mallet: '<svg class="w" width="30" height="16" viewBox="0 0 30 16" aria-label="Mallet"><path d="M3 3h4l1 1.2h20v3H16.4v2.4h-4.6L10 14.6H4.6L6.2 8 3 6.6z"/></svg>',
  knife: '<svg class="w" width="34" height="16" viewBox="0 0 34 16" aria-label="knife"><path d="M1 9.6 17 4.4h4.4v7.2H17zM21.4 5.4h9.8a2 2 0 0 1 2 2v1.2a2 2 0 0 1-2 2h-9.8z"/></svg>',
  head: '<svg class="hs" width="16" height="16" viewBox="0 0 16 16" aria-label="headshot"><circle cx="8" cy="8" r="5.6"/><circle cx="8" cy="8" r="1.7"/></svg>',
  bomb: '<svg class="w" width="28" height="16" viewBox="0 0 28 16" aria-label="the bomb"><path d="M2 6h20v8H2zM5 3h3v3H5zM10 3h3v3h-3zM22 8h2l3-5 1 .6-3 5.4h-3z"/></svg>',
  fell: '<svg class="w" width="20" height="16" viewBox="0 0 20 16" aria-label="fell"><path d="M3 2h4v7h3l-5 6-5-6h3zM12 13h7v2h-7z"/></svg>',
};

// Everybody's scores as a table, for Tab and for the end. In team modes each team has a line of its own above its players.
export function scoreTable(match, me) {
  const t = match.table(), mode = match.mode, row = (q, i) => `<tr class="${q === me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${q.colour}"></i>${esc(q.name)}${q.bot ? '<small>BOT</small>' : ''}</td><td>${q.kills}</td><td>${q.deaths}</td></tr>`;
  let body;
  if (mode.teams) {
    const order = me.team === 1 ? [1, 0] : [0, 1];
    body = order.map((k) => { const m = t.filter((q) => q.team === k); return `<tr class="team"><td></td><td><i style="background:${mode.teams[k].colour}"></i>${mode.teams[k].name}</td><td>${mode.score[k]}</td><td></td></tr>` + m.map(row).join(''); }).join('');
  } else body = t.map(row).join('');
  return `<table><thead><tr><th></th><th>Name</th><th>Kills</th><th>Deaths</th></tr></thead><tbody>${body}</tbody></table>`;
}

export class Hud {
  constructor(el) {
    this.el = el;
    el.innerHTML = `
      <div class="red" id="h-red"></div>
      <div class="scope" id="h-scope" hidden><i></i><i></i></div>
      <div id="h-tags">${'<b class="tag"></b>'.repeat(TAGS)}</div>
      <div class="cross" id="h-cross"></div>
      <div class="mark" id="h-mark"><i></i><i></i><i></i><i></i></div>
      <div class="arcs" id="h-arcs">${'<i class="arc"></i>'.repeat(ARCS)}</div>
      <div class="guard" id="h-guard" hidden>Protected <b id="h-gtime"></b><span>Firing ends it</span></div>
      <div id="h-pops">${'<b class="pop"></b>'.repeat(POPS)}</div>
      <section class="tips" id="h-tips"><h2>Things to try</h2><ol>${TIPS.map(([id, t]) => `<li data-id="${id}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5 6.5 12.5 13.5 4"/></svg><span>${t}</span></li>`).join('')}</ol></section>
      <section class="stats" id="h-stats"><div><b id="h-acc">0%</b>hits</div><div><b id="h-heads">0</b>heads</div><div><b id="h-down">0</b>down</div><div><b id="h-top">0%</b>top speed</div></section>
      <div class="clock" id="h-clockbox" hidden><b id="h-clock">10:00</b><span id="h-place"></span><em id="h-sides"></em></div>
      <div class="banner" id="h-banner"><b id="h-bhead"></b><span id="h-bline"></span></div>
      <div class="use" id="h-use" hidden><span id="h-uname"></span><div class="bar"><i id="h-ubar"></i></div></div>
      <div class="cash" id="h-cashbox" hidden><b id="h-cash">$800</b><span id="h-buy"></span></div>
      <div class="bombtag" id="h-bombtag" hidden>${ICON.bomb}<span>You have the bomb: hold E on site A or B</span></div>
      <ol class="feed" id="h-feed"></ol>
      <div class="got" id="h-got"></div>
      <div class="got next" id="h-next"></div>
      <div class="watching" id="h-watch" hidden>Watching <b id="h-wname"></b><span>Click for somebody else</span></div>
      <div class="dead" id="h-dead" hidden><b id="h-dby"></b><span id="h-dhow"></span><em id="h-dback"></em></div>
      <section class="board" id="h-board" hidden><header><b id="h-bname">Free-for-all</b><span id="h-bsub"></span></header><div id="h-rows"></div><p>Tab: scores</p></section>
      <div class="health" id="h-hpbox"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 2h6v5h5v6h-5v5H7v-5H2V7h5z"/></svg><b id="h-hp">100</b></div>
      <div class="speed" id="h-speed">
        <div class="num"><b id="h-pct">0</b><small>%</small><em id="h-chain"></em></div>
        <div class="track"><i id="h-bar"></i><u style="left:${100 / S.cap}%"></u></div>
        <div class="time"><i id="h-time"></i></div>
      </div>
      <div class="ammo"><ul id="h-slots"></ul><span id="h-gun"></span><div id="h-bullets"><b id="h-mag">30</b><small id="h-res">90</small></div></div>
      <div class="fps" id="h-fps"></div>`;
    this.$ = {}; for (const e of el.querySelectorAll('[id]')) this.$[e.id.slice(2)] = e;
    this.popList = [...el.querySelectorAll('.pop')].map((e) => ({ e, t: 9 })); this.pi = 0; this.was = {};
    this.arcs = [...el.querySelectorAll('.arc')].map((e) => ({ e, t: 9, x: 0, z: 0 })); this.ai = 0;
    this.tags = [...el.querySelectorAll('.tag')].map((e) => ({ e, on: false, name: '' }));
    this.redT = 0; this.gotT = 9; this.bannerT = 0;
  }
  // a big message in the top part of the screen (Bomb Defusal: the round, who won it)
  banner(head, line, secs = 3) { this.$.bhead.textContent = head; this.$.bline.textContent = line || ''; this.bannerT = secs; this.$.banner.className = 'banner on'; }
  text(k, v) { if (this.was[k] !== v) { this.was[k] = v; this.$[k].textContent = v; } }
  flag(k, c, on) { const w = k + c; on = !!on; if (this.was[w] !== on) { this.was[w] = on; this.$[k].classList.toggle(c, on); } }
  show(k, on) { on = !!on; if (this.was['show' + k] !== on) { this.was['show' + k] = on; this.$[k].hidden = !on; } }
  wide(k, v) { v = Math.round(Math.max(0, Math.min(1, v)) * 300) / 300; const w = k + '%'; if (this.was[w] !== v) { this.was[w] = v; this.$[k].style.transform = `scaleX(${v})`; } }

  apply(set) { this.set = set; this.$.cross.innerHTML = crosshair(set.cross); this.$.fps.hidden = !set.fps; this.tipsOn = set.tips; if (this.kind) this.show('tips', this.kind === 'practice' && set.tips); }
  // what you carry, and the keys for it
  slots(l) {
    const keys = {}; l.slots.forEach((id, i) => { if (id) (keys[id] = keys[id] || []).push(i + 1); });          // Bomb Defusal: slot 1 is empty until you buy a main weapon
    this.$.slots.innerHTML = Object.entries(keys).map(([id, k]) => `<li data-id="${id}">${WEAPONS[id].name}${k.map((n) => `<b>${n}</b>`).join('')}</li>`).join(''); this.was.now = null;
  }

  start(match, me) {
    const mode = match.mode, practice = mode.id === 'practice';
    this.kind = mode.id; this.match = match; this.me = me;
    this.el.hidden = false; this.popList.forEach((p) => { p.t = 9; p.e.style.opacity = 0; }); this.arcs.forEach((a) => { a.t = 9; a.e.style.opacity = 0; });
    this.show('tips', practice && this.tipsOn !== false); this.show('stats', practice); this.show('clockbox', !practice); this.show('board', false); this.show('dead', false);
    this.$.feed.innerHTML = ''; this.$.got.textContent = ''; this.gotT = 9; this.nextT = 9; this.$.next.className = 'got next'; this.show('watch', false); this.el.classList.remove('watching-now'); this.was.watching = false; this.redT = 0; this.$.red.style.opacity = 0;
    if (practice) { for (const li of this.$.tips.querySelectorAll('li')) li.classList.toggle('ok', mode.done.has(li.dataset.id)); this.next(); }
    this.$.bsub.textContent = match.map.name; this.$.bname.textContent = mode.name; this.was.board = null;
    for (const t of this.tags) { t.on = false; t.e.style.opacity = 0; }
    const bomb = mode.id === 'bomb'; this.show('cashbox', bomb); this.show('use', false); this.show('bombtag', false); this.text('sides', ''); this.flag('clockbox', 'bomb', false);
    this.bannerT = 0; this.$.banner.className = 'banner';
  }
  next() { let n = null; for (const li of this.$.tips.querySelectorAll('li')) { if (!n && !li.classList.contains('ok')) n = li; } for (const li of this.$.tips.querySelectorAll('li')) li.classList.toggle('now', li === n); this.$.tips.classList.toggle('all', !n); }
  tipDone(id) { const li = this.$.tips.querySelector(`[data-id="${id}"]`); if (li) li.classList.add('ok'); this.next(); }

  // I hit something. r: { damage, down, guarded }
  hit(part, r, at) {
    const m = this.$.mark; m.className = 'mark'; void m.offsetWidth; m.className = 'mark go' + (r.guarded ? ' safe' : r.down ? ' down' : part === 'head' ? ' head' : '');
    if (!this.set.numbers || r.guarded) return;
    const p = this.popList[this.pi++ % POPS]; p.t = 0; p.x = at[0]; p.y = at[1] + 0.12; p.z = at[2]; p.dx = (Math.random() - 0.3) * 26; p.e.textContent = r.damage; p.e.className = 'pop' + (part === 'head' ? ' head' : '') + (r.down ? ' down' : '');
  }
  // I was hit from 'from' (a point)
  hurt(from, damage, hp) { const a = this.arcs[this.ai++ % ARCS]; a.t = 0; a.x = from[0]; a.z = from[2]; a.k = Math.min(1, 0.45 + damage / 60); this.redT = Math.min(1, this.redT + 0.35 + damage / 120); void hp; }
  // one line in the kill feed. e: { by, who, weapon, head, back, me: 'by' | 'who' | '', self }
  feed(e) {
    const li = document.createElement('li'); li.className = e.me ? 'me-' + e.me : '';
    const what = e.self && !e.weapon ? ICON.fell : (ICON[e.weapon] || ICON.rifle) + (e.head ? ICON.head : '') + (e.back ? '<small>from behind</small>' : '');
    li.innerHTML = (e.self ? '' : `<b>${esc(e.by)}</b>`) + what + `<b>${esc(e.who)}</b>`;
    this.$.feed.prepend(li); li.t = performance.now();
    while (this.$.feed.children.length > FEED) this.$.feed.lastChild.remove();
  }
  got(name, head) { this.$.got.textContent = (head ? 'Headshot: ' : 'You got ') + name; this.gotT = 0; this.$.got.className = 'got on'; }
  // a short message under that one (Gun Game: the next gun; One Shot: a bullet back)
  say(text) { this.$.next.textContent = text; this.nextT = 0; this.$.next.className = 'got next on'; }
  dead(by, weapon, head, back, left, wait) {
    this.show('dead', true);
    this.$.dby.textContent = by ? `${by} got you` : weapon === 'bomb' ? 'The bomb got you' : 'You fell';
    this.$.dhow.textContent = by ? [WEAPONS[weapon] ? WEAPONS[weapon].name : '', head ? 'headshot' : '', back ? 'from behind' : '', `${by} had ${Math.max(0, Math.round(left))} health left`].filter(Boolean).join('  ·  ') : '';
    this.deadWait = wait;
  }
  alive() { this.show('dead', false); this.redT = 0; }

  // o: { p, ws, v, mode, cam, load, match, me, board, alive }
  frame(dt, o) {
    const { p, ws, v, mode, cam, load, match, me } = o;
    if (this.was.load !== load || this.was.slotList !== load.slots) { this.was.load = load; this.was.slotList = load.slots; this.slots(load); }      // (buying swaps the slot list)
    if (this.was.now !== ws.id) { this.was.now = ws.id; for (const li of this.$.slots.children) li.classList.toggle('on', li.dataset.id === ws.id); this.$.bullets.hidden = !!WEAPONS[ws.id].melee; }
    const W = WEAPONS[ws.id], pct = o.alive ? Math.round(v * 100) : 0;
    this.text('pct', pct); this.flag('speed', 'hot', pct > 101); this.flag('speed', 'max', pct >= 147); this.wide('bar', o.alive ? v / S.cap : 0);
    // the thin line: how much of the slide is left, then how long you have to start the next one without losing speed
    const keep = !p.slide && p.boost > 0 && p.keep > 0;
    this.wide('time', !o.alive ? 0 : p.slide > 0 ? p.slide / S.time : keep ? p.keep / S.keep : 0); this.flag('time', 'keep', keep);
    this.text('chain', o.alive && p.slides > 1 && p.boost > 0 ? `${p.slides} slides${slideGain(p.boost) < 0.004 ? ', full speed' : ''}` : '');
    this.text('mag', ws.mag); this.text('res', ws.reserve); this.text('gun', ws.reload > 0 ? (W.shells ? 'Loading' : 'Reloading') : ''); this.flag('mag', 'low', ws.mag <= W.mag * 0.2);
    this.text('hp', Math.max(0, Math.round(me.hp))); this.flag('hpbox', 'low', me.hp > 0 && me.hp <= 30);
    this.show('scope', o.alive && o.zoomed); this.flag('cross', 'gone', !o.alive || o.zoomed);
    this.nameTags(o.people || [], cam);
    // spawn protection
    this.show('guard', o.alive && me.guard > 0); if (me.guard > 0) this.text('gtime', me.guard.toFixed(1));
    if (mode.id === 'practice') {
      const s = mode.stats;
      this.text('acc', (s.shots ? Math.round(s.hits / s.shots * 100) : 0) + '%'); this.text('heads', s.heads); this.text('down', s.down); this.text('top', Math.round(s.top * 100) + '%');
    } else {
      // the clock, and the line under it (my place, or the team scores)
      this.text('clock', clock(mode.left(match))); this.flag('clockbox', 'late', mode.left(match) <= 30);
      this.text('place', mode.line(match, me));
      this.show('board', o.board);
      if (o.board) this.board(match, me, mode.left(match));
      if (mode.id === 'bomb') this.bombFrame(match, me, o.alive);
    }
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.$.banner.className = 'banner';
    if (!o.alive && this.deadWait !== undefined) this.text('dback', me.wait > 0 ? `Back in ${me.wait.toFixed(1)}${mode.id === 'oneshot' ? `  ·  ${me.lives} ${me.lives === 1 ? 'life' : 'lives'} left` : ''}` : mode.id === 'oneshot' && me.lives === 0 ? 'You are out. Watching until the end' : mode.id === 'bomb' ? 'Out until the next round' : '');
    this.show('dead', !o.alive && !o.watched);
    this.show('watch', !!o.watched); if (o.watched) this.text('wname', o.watched);
    if (this.was.watching !== !!o.watched) { this.was.watching = !!o.watched; this.el.classList.toggle('watching-now', !!o.watched); }
    // where hits came from: an arc round the crosshair that keeps pointing there while you turn
    const yaw = cam.rotation.y;
    for (const a of this.arcs) {
      if (a.t > 1.3) { if (a.on) { a.on = 0; a.e.style.opacity = 0; } continue; }
      a.t += dt; a.on = 1;
      const rel = Math.atan2(-(a.x - p.x), -(a.z - p.z)) - yaw;
      a.e.style.opacity = (a.t < 0.9 ? 1 : (1.3 - a.t) / 0.4) * a.k; a.e.style.transform = `rotate(${-rel / DEG}deg)`;
    }
    this.redT = Math.max(0, this.redT - dt * 0.9);
    const red = Math.max(this.redT, o.alive && me.hp <= 30 ? 0.35 + 0.1 * Math.sin(performance.now() * 0.006) : 0);
    if (Math.abs((this.was.red ?? -1) - red) > 0.01) { this.was.red = red; this.$.red.style.opacity = red.toFixed(2); }
    if (this.gotT < 2) { this.gotT += dt; if (this.gotT >= 1.6) this.$.got.className = 'got'; }
    if (this.nextT < 2.5) { this.nextT += dt; if (this.nextT >= 2.1) this.$.next.className = 'got next'; }
    // old lines leave the kill feed after 7 seconds
    const now = performance.now(); for (const li of [...this.$.feed.children]) if (now - li.t > 7000 && !li.classList.contains('out')) { li.classList.add('out'); setTimeout(() => li.remove(), 400); }
    for (const q of this.popList) {
      if (q.t > 0.75) { if (q.on) { q.on = 0; q.e.style.opacity = 0; } continue; }
      q.t += dt; V.set(q.x, q.y, q.z).project(cam); q.on = 1;
      if (V.z > 1) { q.e.style.opacity = 0; continue; }
      const k = q.t / 0.75; q.e.style.opacity = k < 0.6 ? 1 : (1 - k) / 0.4;
      q.e.style.transform = `translate(${(V.x * 0.5 + 0.5) * innerWidth + 16 + q.dx * k}px,${(0.5 - V.y * 0.5) * innerHeight - 18 - 46 * (1 - (1 - k) ** 2)}px)`;
    }
  }

  // Bomb Defusal: money, buying time, how many are still standing, planting and defusing
  bombFrame(match, me, alive) {
    const B = match.mode, b = B.bomb, st = B.standing(match), t = Math.max(0, me.team), bt = B.buyTime();
    this.text('cash', '$' + (me.money || 0)); this.text('buy', bt > 0 && B.canBuy(match, me) ? `B to buy  ·  ${Math.ceil(bt)}` : '');
    this.text('sides', `${st[t]} v ${st[1 - t]}`); this.flag('clockbox', 'bomb', b.state === 'planted');
    const a = me.act; this.show('use', !!a && alive);
    if (a) { this.text('uname', a.kind === 'plant' ? 'Planting the bomb' : me.kit ? 'Defusing, with a kit' : 'Defusing'); this.wide('ubar', a.t / a.need); }
    this.show('bombtag', alive && b.state === 'carried' && b.carrier === me.id);
  }

  // the scores, while Tab is held
  board(match, me, left) {
    const key = match.players.map((q) => `${q.id}:${q.kills}:${q.deaths}`).join(',') + '|' + Math.ceil(left) + '|' + (match.mode.score || '');
    if (this.was.board === key) return; this.was.board = key;
    this.$.bsub.textContent = `${match.map.name}  ·  ${clock(left)} left`;
    this.$.rows.innerHTML = scoreTable(match, me);
  }

  // teammates' names over their heads (seen through walls, so you know where your team is)
  nameTags(people, cam) {
    let n = 0;
    for (const d of people) {
      if (!d.mate || !d.alive || n >= TAGS) continue;
      V.set(d.x, d.y + d.h + 0.32, d.z).project(cam);
      if (V.z > 1 || Math.abs(V.x) > 1.1 || Math.abs(V.y) > 1.1) continue;
      const t = this.tags[n++];
      if (t.name !== d.name) { t.name = d.name; t.e.textContent = d.name; }
      if (!t.on) { t.on = true; t.e.style.opacity = 1; }
      t.e.style.transform = `translate(${Math.round((V.x * 0.5 + 0.5) * innerWidth)}px,${Math.round((0.5 - V.y * 0.5) * innerHeight)}px) translate(-50%,-100%)`;
    }
    for (; n < TAGS; n++) { const t = this.tags[n]; if (t.on) { t.on = false; t.e.style.opacity = 0; } }
  }
}
