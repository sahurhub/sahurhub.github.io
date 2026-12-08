// SKIDFIRE - menus: the start screen, the pause screen, settings, controls and credits.
import { DEFAULTS, crosshair } from './settings.js';
import { CREDITS, OWN } from './credits.js';

const COLOURS = [['#7dffb0', 'Green'], ['#ffffff', 'White'], ['#5ee7ff', 'Blue'], ['#ffe14d', 'Yellow'], ['#ff7ad9', 'Pink'], ['#ff5a3c', 'Red']];
const CONTROLS = [['W A S D', 'Move'], ['Mouse', 'Look'], ['1', 'Rifle'], ['2 or 3', 'Knife'], ['Left click', 'Fire, or slash with the knife'], ['Right click', 'Stab with the knife: slower, much harder'], ['C while running', 'Slide'], ['C while slow', 'Crouch'], ['Space', 'Jump, or cut a slide short'], ['Shift', 'Walk quietly'], ['R', 'Reload'], ['F', 'Look at your weapon'], ['Esc', 'Pause']];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(el, set, act, sfx) {
    this.el = el; this.set = set; this.act = act; this.sfx = sfx; this.mode = 'menu'; this.panel = null;
    el.innerHTML = `
      <main class="menu" id="menu">
        <header><h1 class="logo">Skid<b>fire</b></h1><p class="rule">Slide to go faster. Moving never spoils your aim.</p></header>
        <nav id="nav"></nav>
        <p class="note" id="note"></p>
      </main>
      <aside class="panel" id="panel" hidden><div class="head"><h2 id="ptitle"></h2><button class="x" data-do="close">Close</button></div><div class="body" id="pbody"></div></aside>
      <button class="again" id="again" hidden><b>Click to play</b><span>Your mouse will steer the view. Esc lets go of it.</span></button>`;
    this.$ = (id) => el.querySelector('#' + id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do],#again'); if (!b) return;
      sfx.wake(); sfx.play('ui');
      const d = b.id === 'again' ? 'play' : b.dataset.do;
      if (d === 'close') this.open(null); else if (['settings', 'controls', 'credits'].includes(d)) this.open(this.panel === d ? null : d);
      else if (d === 'reset') { Object.assign(this.set, DEFAULTS, { cross: { ...DEFAULTS.cross } }); this.act.changed(); this.open('settings'); }
      else act[d]();
    });
    el.addEventListener('input', (e) => this.edit(e.target));
    el.addEventListener('change', (e) => this.edit(e.target, true));
  }

  // what: 'menu', 'pause', 'again' (the browser wants one more click) or null (playing)
  show(what) {
    this.mode = what; this.$('menu').hidden = what !== 'menu' && what !== 'pause'; this.$('again').hidden = what !== 'again';
    this.el.classList.toggle('paused', what === 'pause'); if (!what || what === 'again') { this.open(null); return; }
    const b = (d, t, c = '') => `<button data-do="${d}" class="${c}">${t}</button>`;
    this.$('nav').innerHTML = (what === 'pause' ? b('play', 'Carry on', 'go') + b('restart', 'Start again') : b('play', 'Practice', 'go')) + b('settings', 'Settings') + b('controls', 'Controls') + b('credits', 'Credits') + (what === 'pause' ? b('leave', 'Leave') : '');
    this.marks();
  }
  note(t) { this.$('note').textContent = t; }
  marks() { for (const b of this.$('nav').querySelectorAll('button')) b.classList.toggle('on', b.dataset.do === this.panel); }

  open(p) {
    this.panel = p; this.$('panel').hidden = !p; this.marks(); if (!p) return;
    this.$('ptitle').textContent = p[0].toUpperCase() + p.slice(1);
    this.$('pbody').innerHTML = this[p](); this.$('pbody').scrollTop = 0;
    if (p === 'settings') this.preview();
  }

  controls() { return `<dl class="keys">${CONTROLS.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join('')}</dl><h3>Chaining slides</h3><p>Every well-timed slide adds about 10% speed, up to 150%. The thin line under the speed meter shows how much of the slide is left. When it turns white, press C again before it runs out.</p><p>You can also slide, jump, and slide again as you land. Sliding downhill lasts longer.</p><h3>Aim</h3><p>Standing, running, crouching and sliding are all equally accurate. Holding fire makes the rifle climb: pull the mouse down to keep it on target.</p><h3>Knife</h3><p>A stab in the back always knocks somebody over. From the front it takes two stabs or three slashes.</p>`; }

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
      ${tick('tips', 'Things to try', s.tips)}${tick('numbers', 'Damage numbers', s.numbers)}${tick('fps', 'Frames per second', s.fps)}
      <button class="plain" data-do="reset">Put everything back</button>`;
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
