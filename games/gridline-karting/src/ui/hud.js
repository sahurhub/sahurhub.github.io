// Gridline Karting - the in-race HUD: speed and revs, lap and position, lap times with the live delta and
// sector splits, a minimap, a running order board, start lights, track-limit warnings, pit info, FPS.
import { el } from './ui.js';
import { fmtTime, fmtDelta, clamp } from '../core/util.js';
import { settings } from '../core/settings.js';
import { COLOURS } from '../shared/rules.js';
import { COMPOUND_NAMES } from '../physics/surfaces.js';

export class Hud {
  constructor(root) {
    this.root = root;
    this.t = 0;
    this.offT = 0;
  }

  build(session) {
    this.s = session;
    const r = this.root;
    r.innerHTML = '';
    const race = session.isRace;
    this.posBox = el('div.hbox', {}, el('div.lbl', { text: race ? 'Position' : 'Session' }), this.pos = el('div.big', { text: '-' }));
    this.lapBox = el('div.hbox', {}, el('div.lbl', { text: 'Lap' }), this.lap = el('div.big', { text: '-' }));
    this.board = el('div.hbox.board');
    r.append(el('div.hud-tl', {}, el('div.row', { style: { alignItems: 'stretch' } }, this.posBox, this.lapBox), race ? this.board : null));
    this.cur = el('div.tm', { text: '--' }); this.last = el('div.tm', { text: '--' }); this.best = el('div.tm.best', { text: '--' });
    this.delta = el('div.delta'); this.sect = el('div.sectors', {}, el('i'), el('i'), el('i'));
    r.append(el('div.hud-tr', {},
      el('div.hbox', {}, el('div.lbl', { text: 'Current' }), this.cur, this.delta, this.sect),
      el('div.hbox', {}, el('div.row', { style: { justifyContent: 'flex-end', gap: '18px' } },
        el('div', {}, el('div.lbl', { text: 'Last' }), this.last), el('div', {}, el('div.lbl', { text: 'Best' }), this.best)))));
    this.speed = el('div.speedo'); this.rev = el('i'); this.tyre = el('div.gear');
    r.append(el('div.hud-br', {}, el('div.hbox', {}, this.speed, el('div.revbar', {}, this.rev), this.tyre)));
    this.map = el('canvas#minimap', { width: 380, height: 380 });
    r.append(el('div.hud-bl', {}, el('div.hbox', { style: { padding: '6px' } }, this.map)));
    this.flag = el('div.flag', { hidden: true });
    this.lights = el('div.lights', { hidden: true }, el('i'), el('i'), el('i'), el('i'), el('i'));
    this.pit = el('div.pitinfo.hbox', { hidden: true });
    this.fps = el('div.fps', { hidden: true });
    r.append(this.flag, this.lights, this.pit, this.fps);
    this.prepMap();
    session.on('sector', (ev) => this.onSector(ev));
    session.on('lap', () => { this.sectorState = []; });
    this.sectorState = [];
  }

  prepMap() {
    const L = this.s.layout, C = L.center;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of C) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
    const pad = 22, size = 380;
    const sc = (size - pad * 2) / Math.max(x1 - x0, z1 - z0);
    const ox = (size - (x1 - x0) * sc) / 2, oz = (size - (z1 - z0) * sc) / 2;
    // north up on screen = -z
    this.mp = (x, z) => [ox + (x - x0) * sc, size - (oz + (z - z0) * sc)];
    const bg = document.createElement('canvas'); bg.width = bg.height = size;
    const g = bg.getContext('2d');
    g.lineJoin = g.lineCap = 'round';
    const path = (pts, w, col) => { g.beginPath(); pts.forEach((p, i) => { const [a, b] = this.mp(p[0], p[2]); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
    if (L.pit) path(L.pit.pts, 5, 'rgba(255,255,255,0.18)');
    path(C.concat([C[0]]), 13, 'rgba(255,255,255,0.18)');
    path(C.concat([C[0]]), 8, 'rgba(235,240,245,0.85)');
    // raised parts (bridge) drawn on top, darker edge
    const up = C.filter((p) => p[1] > 0.3);
    if (up.length) path(up, 9, 'rgba(200,240,49,0.9)');
    const s = C[L.start.i];
    const [sx, sy] = this.mp(s[0], s[2]);
    g.fillStyle = '#c8f031'; g.fillRect(sx - 5, sy - 5, 10, 10);
    this.mapBg = bg;
  }

  onSector(ev) {
    // colour: purple = best ever (this session), green = personal best this lap, amber = slower
    this.sectorState[ev.index] = ev.best ? 'pb' : 'slow';
  }

  update(dt) {
    const s = this.s;
    if (!s) return;
    this.t -= dt;
    const me = s.player;
    if (!me) return;
    // lights (every frame for crispness)
    const showLights = s.phase === 'countdown';
    this.lights.hidden = !showLights;
    if (showLights) [...this.lights.children].forEach((i, k) => i.classList.toggle('on', k < s.countdown.lights));
    if (this.t > 0) return;
    this.t = 1 / 15;
    const kp = me.phys;
    const units = settings.get('units');
    const spd = kp ? kp.speed : 0;
    const shown = units === 'mph' ? spd * 2.23694 : spd * 3.6;
    this.speed.innerHTML = `${Math.round(shown)}<small>${units === 'mph' ? 'mph' : 'km/h'}</small>`;
    if (kp) {
      const eng = kp.def.engine;
      const f = eng.kind === 'electric' ? clamp(kp.u / eng.vmax, 0, 1) : clamp((kp.rpm - eng.idle) / (eng.limiter - eng.idle), 0, 1);
      this.rev.style.width = Math.round(f * 100) + '%';
      this.tyre.textContent = (COMPOUND_NAMES[me.compound] || '') + (me.limiter ? '  |  PIT LIMITER' : '') + (s.weather.wetness > 0.15 ? '  |  ' + s.weather.label : '');
    }
    const cfg = s.cfg;
    const n = s.karts.length;
    if (s.isRace) {
      this.pos.innerHTML = `${me.pos || '-'}<small>/${n}</small>`;
      const lapNo = Math.min(cfg.laps, (me.timer.lapsDone || 0) + (me.timer.lapStart !== null ? 1 : 0));
      this.lap.innerHTML = `${Math.max(1, lapNo)}<small>/${cfg.laps}</small>`;
      this.updateBoard();
    } else {
      this.pos.innerHTML = cfg.mode === 'timetrial' ? 'TIME TRIAL' : 'PRACTICE';
      this.pos.style.fontSize = '26px';
      this.lap.innerHTML = `${(me.timer.lapsDone || 0) + (me.timer.lapStart !== null ? 1 : 0)}`;
    }
    const cur = me.timer.current(s.t);
    this.cur.textContent = cur === null ? (cfg.mode === 'timetrial' ? 'Out lap' : '--') : fmtTime(cur, 1);
    this.last.textContent = me.timer.lastLap ? fmtTime(me.timer.lastLap) : '--';
    this.best.textContent = me.timer.bestLap ? fmtTime(me.timer.bestLap) : '--';
    const d = me.timer.delta;
    if (d !== null && d !== undefined && cur !== null && me.timer.bestTrace) {
      this.delta.textContent = fmtDelta(d);
      this.delta.className = 'delta ' + (d > 0 ? 'up' : 'down');
    } else { this.delta.textContent = ''; }
    [...this.sect.children].forEach((i, k) => { i.className = this.sectorState[k] || ''; });
    if (!me.timer.valid && cur !== null) { this.cur.textContent += '  (invalid)'; }
    // flags
    if (me.off && s.phase !== 'countdown') this.offT += 1 / 15; else this.offT = Math.max(0, this.offT - 1 / 15);
    const msg = me.off && kp && kp.speed > 3 ? 'Track limits' : (me.servicing > 0 ? null : null);
    this.flag.hidden = !msg; if (msg) { this.flag.textContent = msg; this.flag.className = 'flag warn'; }
    // pit info
    if (me.servicing > 0) { this.pit.hidden = false; this.pit.textContent = 'Changing tyres... ' + me.servicing.toFixed(1) + ' s'; }
    else if (me.limiter) { this.pit.hidden = false; this.pit.textContent = 'Pit limiter on - stop in a pit box to change tyres'; }
    else this.pit.hidden = true;
    // fps
    const showFps = settings.get('fpsCounter') || s.app.flags.fps;
    this.fps.hidden = !showFps;
    if (showFps) this.fps.textContent = Math.round(s.app.fpsMon.fps) + ' fps';
    // dash screen inside the kart
    if (me.visual && me.visual.dashCanvas) {
      me.visual.drawDash(0.13, {
        speed: shown, units: units === 'mph' ? 'mph' : 'km/h', rev: kp ? (kp.def.engine.kind === 'electric' ? kp.u / kp.def.engine.vmax : (kp.rpm - kp.def.engine.idle) / (kp.def.engine.limiter - kp.def.engine.idle)) : 0,
        lap: s.isRace ? `LAP ${Math.max(1, Math.min(cfg.laps, me.timer.lapsDone + 1))}/${cfg.laps}` : `LAP ${me.timer.lapsDone + 1}`,
        time: cur === null ? '--' : fmtTime(cur, 1), pos: s.isRace ? `P${me.pos || '-'}` : '',
        deltaColour: d === null || d === undefined ? '#e8f6ff' : d > 0 ? '#ff6a5c' : '#5cff9a',
      });
    }
    this.drawMap();
  }

  updateBoard() {
    const s = this.s, ord = s.order || s.karts;
    const me = s.player;
    const lead = ord[0];
    const rows = [];
    for (const k of ord.slice(0, 8)) {
      let gap = '';
      if (k !== lead && lead && lead.timer.progress !== null && k.timer.progress !== null) {
        const dist = lead.timer.progress - k.timer.progress;
        const sp = Math.max(6, k.phys ? k.phys.speed : 12);
        gap = dist > s.geom.length ? '+' + Math.floor(dist / s.geom.length) + 'L' : '+' + (dist / sp).toFixed(1);
      }
      rows.push(`<div class="${k === me ? 'me' : ''}"><span style="width:18px">${k.pos}</span><span class="dot" style="background:${COLOURS[k.colour % 8].body}"></span>${k.name}${k.inPit ? ' (pit)' : ''}<span class="gap">${k.finished ? 'FIN' : gap}</span></div>`);
    }
    this.board.innerHTML = rows.join('');
  }

  drawMap() {
    const s = this.s, c = this.map, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.mapBg, 0, 0);
    const me = s.player;
    for (const k of s.karts) {
      const p = k.visual.group.position;
      const [x, y] = this.mp(p.x, p.z);
      g.beginPath(); g.arc(x, y, k === me ? 9 : 7, 0, Math.PI * 2);
      g.fillStyle = COLOURS[k.colour % 8].body; g.fill();
      g.lineWidth = k === me ? 3 : 2; g.strokeStyle = k === me ? '#fff' : '#111'; g.stroke();
    }
    if (s.ghostVisual && s.ghostVisual.group.visible) {
      const p = s.ghostVisual.group.position; const [x, y] = this.mp(p.x, p.z);
      g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2; g.stroke();
    }
  }

  clear() { this.root.innerHTML = ''; this.s = null; }
}
