// SKIDFIRE - what you see on top of the picture while playing. Only touches the page when something really changed.
import * as THREE from 'three';
import { MOVE as M } from '../shared/config.js';
import { WEAPONS } from '../shared/weapons.js';
import { slideGain } from '../shared/move.js';
import { crosshair } from './settings.js';
import { TIPS } from './practice.js';

const S = M.slide, V = new THREE.Vector3(), POPS = 10;

export class Hud {
  constructor(el) {
    this.el = el;
    el.innerHTML = `
      <div class="cross" id="h-cross"></div>
      <div class="mark" id="h-mark"><i></i><i></i><i></i><i></i></div>
      <div id="h-pops">${'<b class="pop"></b>'.repeat(POPS)}</div>
      <section class="tips" id="h-tips"><h2>Things to try</h2><ol>${TIPS.map(([id, t]) => `<li data-id="${id}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5 6.5 12.5 13.5 4"/></svg><span>${t}</span></li>`).join('')}</ol></section>
      <section class="stats" id="h-stats"><div><b id="h-acc">0%</b>hits</div><div><b id="h-heads">0</b>heads</div><div><b id="h-down">0</b>down</div><div><b id="h-top">0%</b>top speed</div></section>
      <div class="health"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 2h6v5h5v6h-5v5H7v-5H2V7h5z"/></svg><b id="h-hp">100</b></div>
      <div class="speed" id="h-speed">
        <div class="num"><b id="h-pct">0</b><small>%</small><em id="h-chain"></em></div>
        <div class="track"><i id="h-bar"></i><u style="left:${100 / S.cap}%"></u></div>
        <div class="time"><i id="h-time"></i></div>
      </div>
      <div class="ammo"><ul id="h-slots"></ul><span id="h-gun"></span><div id="h-bullets"><b id="h-mag">30</b><small id="h-res">90</small></div></div>
      <div class="fps" id="h-fps"></div>`;
    this.$ = {}; for (const e of el.querySelectorAll('[id]')) this.$[e.id.slice(2)] = e;
    this.popList = [...el.querySelectorAll('.pop')].map((e) => ({ e, t: 9 })); this.pi = 0; this.was = {};
  }
  text(k, v) { if (this.was[k] !== v) { this.was[k] = v; this.$[k].textContent = v; } }
  flag(k, c, on) { const w = k + c; on = !!on; if (this.was[w] !== on) { this.was[w] = on; this.$[k].classList.toggle(c, on); } }
  wide(k, v) { v = Math.round(Math.max(0, Math.min(1, v)) * 300) / 300; const w = k + '%'; if (this.was[w] !== v) { this.was[w] = v; this.$[k].style.transform = `scaleX(${v})`; } }

  apply(set) { this.set = set; this.$.cross.innerHTML = crosshair(set.cross); this.$.fps.hidden = !set.fps; this.$.tips.hidden = !set.tips; }
  // what you carry, and the keys for it
  slots(l) {
    const keys = {}; l.slots.forEach((id, i) => { (keys[id] = keys[id] || []).push(i + 1); });
    this.$.slots.innerHTML = Object.entries(keys).map(([id, k]) => `<li data-id="${id}">${WEAPONS[id].name}${k.map((n) => `<b>${n}</b>`).join('')}</li>`).join(''); this.was.now = null;
  }
  start(mode) { this.el.hidden = false; this.popList.forEach((p) => { p.t = 9; p.e.style.opacity = 0; }); for (const li of this.$.tips.querySelectorAll('li')) { li.classList.toggle('ok', mode.done.has(li.dataset.id)); } this.next(); }
  next() { let n = null; for (const li of this.$.tips.querySelectorAll('li')) { if (!n && !li.classList.contains('ok')) n = li; } for (const li of this.$.tips.querySelectorAll('li')) li.classList.toggle('now', li === n); this.$.tips.classList.toggle('all', !n); }
  tipDone(id) { const li = this.$.tips.querySelector(`[data-id="${id}"]`); if (li) li.classList.add('ok'); this.next(); }

  hit(part, r, at) {
    const m = this.$.mark; m.className = 'mark'; void m.offsetWidth; m.className = 'mark go' + (r.down ? ' down' : part === 'head' ? ' head' : '');
    if (!this.set.numbers) return;
    const p = this.popList[this.pi++ % POPS]; p.t = 0; p.x = at[0]; p.y = at[1] + 0.12; p.z = at[2]; p.dx = (Math.random() - 0.3) * 26; p.e.textContent = r.damage; p.e.className = 'pop' + (part === 'head' ? ' head' : '') + (r.down ? ' down' : '');
  }

  frame(dt, p, ws, v, mode, cam, load) {
    if (this.was.load !== load) { this.was.load = load; this.slots(load); }
    if (this.was.now !== ws.id) { this.was.now = ws.id; for (const li of this.$.slots.children) li.classList.toggle('on', li.dataset.id === ws.id); this.$.bullets.hidden = !!WEAPONS[ws.id].melee; }
    const W = WEAPONS[ws.id], s = mode.stats, pct = Math.round(v * 100);
    this.text('pct', pct); this.flag('speed', 'hot', pct > 101); this.flag('speed', 'max', pct >= 147); this.wide('bar', v / S.cap);
    // the thin line: how much of the slide is left, then how long you have to start the next one without losing speed
    const keep = !p.slide && p.boost > 0 && p.keep > 0;
    this.wide('time', p.slide > 0 ? p.slide / S.time : keep ? p.keep / S.keep : 0); this.flag('time', 'keep', keep);
    this.text('chain', p.slides > 1 && p.boost > 0 ? `${p.slides} slides${slideGain(p.boost) < 0.004 ? ', full speed' : ''}` : '');
    this.text('mag', ws.mag); this.text('res', ws.reserve); this.text('gun', ws.reload > 0 ? 'Reloading' : ''); this.flag('mag', 'low', ws.mag <= W.mag * 0.2);
    this.text('acc', (s.shots ? Math.round(s.hits / s.shots * 100) : 0) + '%'); this.text('heads', s.heads); this.text('down', s.down); this.text('top', Math.round(s.top * 100) + '%');
    for (const q of this.popList) {
      if (q.t > 0.75) { if (q.on) { q.on = 0; q.e.style.opacity = 0; } continue; }
      q.t += dt; V.set(q.x, q.y, q.z).project(cam); q.on = 1;
      if (V.z > 1) { q.e.style.opacity = 0; continue; }
      const k = q.t / 0.75; q.e.style.opacity = k < 0.6 ? 1 : (1 - k) / 0.4;
      q.e.style.transform = `translate(${(V.x * 0.5 + 0.5) * innerWidth + 16 + q.dx * k}px,${(0.5 - V.y * 0.5) * innerHeight - 18 - 46 * (1 - (1 - k) ** 2)}px)`;
    }
  }
}
