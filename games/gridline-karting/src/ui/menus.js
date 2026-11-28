// Gridline Karting - menu screens (solo flow, settings, controls, credits, pause, results, championship).
import { el, $, $$, seg, field, slider, toast, esc } from './ui.js';
import { settings } from '../core/settings.js';
import { quality, PRESETS } from '../core/quality.js';
import { fmtTime, fmtDelta } from '../core/util.js';
import { KARTS, KART_LIST } from '../karts/kart-defs.js';
import { TRACK_IDS, canRace, kartsFor, LAP_OPTIONS, COLOURS, POINTS } from '../shared/rules.js';
import { loadJSON } from '../core/assets.js';
import { asset } from '../config.js';
import { VIEWS } from '../render/cameras.js';

export const TRACK_INFO = {
  outdoor: { name: 'Kestrel Park Circuit', kind: 'Outdoor', blurb: 'A technical 900 m club circuit: long start straight, fast sweeper, chicane, hairpin and a long final corner. Gravel traps, tyre walls, rain possible.' },
  indoor: { name: 'Ironworks Arena', kind: 'Indoor', blurb: 'A tight figure of eight inside an old warehouse. Polished resin, foam barriers, and a bridge where the track crosses over itself.' },
  hybrid: { name: 'Harbour Hall', kind: 'Indoor + outdoor', blurb: 'Starts on resin inside the hall, then out through a roller door into the harbour yard and back in. Grip, light and weather change at the doors.' },
};
const MODES = {
  race: { name: 'Race', blurb: 'Grid start with lights against AI drivers. Pick the laps, how many karts and how good they are.' },
  timetrial: { name: 'Time Trial', blurb: 'Rolling start, just you and the clock. Beat your ghost, see your sector times, set leaderboard laps.' },
  practice: { name: 'Free Practice', blurb: 'No time limit and no opponents. Start in the pits, learn the track, try the tyres.' },
  champ: { name: 'Championship', blurb: 'Every track your kart can race, back to back against the same drivers. Points for the top eight.' },
};

const CREDITS = [
  ['Racing Kart 125cc (low poly)', 'shouganai22', 'CC BY 4.0', 'https://sketchfab.com/3d-models/556de8fb71fc4f6c96a2786d3b6552c0', 'Base of all three karts (changed: wheels split, recoloured, photo and badge removed, new parts)'],
  ['Racer Girl', 'better_peter', 'CC BY 4.0', 'https://sketchfab.com/3d-models/c64ba6f76a804c7f99563bfcef225f06', 'The drivers (posed seated, recoloured)'],
  ['Asphalt Track, Asphalt Pit Lane', 'Dimitrios Savva', 'CC0', 'https://polyhaven.com/a/asphalt_track', 'Track surfaces'],
  ['Leafy Grass', 'Charlotte Baglioni', 'CC0', 'https://polyhaven.com/a/leafy_grass', 'Grass'],
  ['Gravel Stones', 'Amal Kumar', 'CC0', 'https://polyhaven.com/a/gravel_stones', 'Gravel traps'],
  ['Smooth Concrete Floor', 'Dimitrios Savva', 'CC0', 'https://polyhaven.com/a/smooth_concrete_floor', 'Resin floors'],
  ['Concrete Floor Worn 02', 'Dimitrios Savva', 'CC0', 'https://polyhaven.com/a/concrete_floor_worn_02', 'Concrete, kerbs'],
  ['Corrugated Iron 02', 'Jenelle van Heerden, Sergej Majboroda', 'CC0', 'https://polyhaven.com/a/corrugated_iron_02', 'Buildings, containers'],
  ['Red Brick', 'Rob Tuytel', 'CC0', 'https://polyhaven.com/a/red_brick', 'Garages'],
  ['Kloofendal 38d Partly Cloudy (Pure Sky)', 'Greg Zaal, Jarod Guest', 'CC0', 'https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky', 'Outdoor sky'],
  ['Empty Warehouse 01', 'Sergej Majboroda', 'CC0', 'https://polyhaven.com/a/empty_warehouse_01', 'Indoor reflections'],
  ['Barlow, Barlow Condensed', 'Jeremy Tribby', 'SIL OFL 1.1', 'https://fonts.google.com/specimen/Barlow', 'Fonts'],
  ['three.js, Rapier, meshoptimizer', 'their authors', 'MIT / Apache 2.0', 'https://threejs.org', 'Libraries'],
];

export class Menus {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('ui');
    this.pick = { ...settings.get('last') };
    this.stack = [];
    this.layouts = {};
  }

  clear() { this.root.innerHTML = ''; }
  hide() { this.clear(); document.body.classList.remove('in-menu'); }

  show(name, data) {
    this.clear();
    document.body.classList.add('in-menu');
    const fn = this['scr_' + name];
    if (!fn) return;
    this.current = name;
    const s = fn.call(this, data);
    if (s) this.root.append(s);
    this.app.onMenu && this.app.onMenu(name);
    const first = this.root.querySelector('.btn.primary, .btn');
    if (first && !('ontouchstart' in window)) first.focus({ preventScroll: true });
  }

  top(title, back) {
    return el('div.top', {}, back ? el('button.back', { text: 'Back', on: { click: back } }) : null, el('h1', { text: title }));
  }

  button(label, hint, onClick, cls = '') {
    return el('button.btn' + cls, { type: 'button', on: { click: () => { this.app.audio.menuClick(); onClick(); } } }, el('span', { text: label }), hint ? el('span.hint', { text: hint }) : null);
  }

  // ------------------------------------------------------------------ main
  scr_main() {
    const signed = this.app.account;
    return el('div.screen', {},
      el('div.logo', { html: 'GRID<span>LINE</span><br>KARTING<small>REALISTIC GO-KART RACING</small>' }),
      el('div.menu', {},
        this.button('Play', 'Race, Time Trial, Practice, Championship', () => this.show('mode'), '.primary'),
        this.button('Online', signed ? 'Signed in as @' + signed.name : 'Race friends in rooms', () => this.app.openOnline()),
        this.button('Leaderboards', 'Best laps', () => this.app.openLeaderboards()),
        this.button('Settings', '', () => this.show('settings', { back: 'main' })),
        this.button('Controls', '', () => this.show('controls', { back: 'main' })),
        this.button('Credits', '', () => this.show('credits')),
      ),
      el('div.grow'),
      el('div.muted', { text: 'Keyboard: W / S throttle and brake, A / D steer, C camera, R reset, Esc pause. Gamepads work too.' }),
    );
  }

  scr_mode() {
    const cards = el('div.cards');
    for (const [id, m] of Object.entries(MODES)) {
      cards.append(el('div.card' + (this.pick.mode === id ? '.sel' : ''), { on: { click: () => { this.pick.mode = id; this.show(id === 'champ' ? 'kart' : 'track'); } } },
        el('h3', { text: m.name }), el('p', { text: m.blurb })));
    }
    return el('div.screen', {}, this.top('Choose a mode', () => this.show('main')), cards);
  }

  async trackPreview(id, box) {
    const img = new Image();
    img.onload = () => { box.style.backgroundImage = `url(${img.src})`; };
    img.onerror = async () => {
      try {
        const L = this.layouts[id] || (this.layouts[id] = await loadJSON(`tracks/${id}/layout.json`));
        const c = el('canvas', { width: 460, height: 260 }); box.append(c);
        const g = c.getContext('2d');
        const C = L.center;
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const p of C) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
        const sc = Math.min(400 / (x1 - x0), 220 / (z1 - z0));
        const mp = (x, z) => [230 + (x - (x0 + x1) / 2) * sc, 130 - (z - (z0 + z1) / 2) * sc];
        g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = '#3a4048';
        g.beginPath(); C.forEach((p, i) => { const [a, b] = mp(p[0], p[2]); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.stroke();
        g.lineWidth = 4; g.strokeStyle = '#c8f031'; g.stroke();
      } catch (e) { /* no preview */ }
    };
    img.src = asset(`tracks/${id}/preview.jpg`);
  }

  scr_track() {
    const cards = el('div.cards');
    for (const id of TRACK_IDS) {
      const t = TRACK_INFO[id];
      const pv = el('div.preview');
      this.trackPreview(id, pv);
      const karts = kartsFor(id).map((k) => KARTS[k].name).join(', ');
      cards.append(el('div.card' + (this.pick.track === id ? '.sel' : ''), { on: { click: () => { this.pick.track = id; if (!canRace(this.pick.kart, id)) this.pick.kart = kartsFor(id)[0]; this.show('kart'); } } },
        pv, el('span.tag', { text: t.kind }), el('h3', { text: t.name }), el('p', { text: t.blurb }), el('p', { html: '<b>Karts:</b> ' + esc(karts) })));
    }
    return el('div.screen', {}, this.top('Choose a track', () => this.show('mode')), cards);
  }

  scr_kart() {
    const champ = this.pick.mode === 'champ';
    const list = el('div.cards', { style: { gridTemplateColumns: 'repeat(3, minmax(160px, 1fr))', maxWidth: '640px' } });
    const info = el('div.panel', { style: { maxWidth: '640px', marginTop: '14px' } });
    const draw = () => {
      list.innerHTML = '';
      for (const k of KART_LIST) {
        const ok = champ || canRace(k.id, this.pick.track);
        const c = el('div.card' + (this.pick.kart === k.id ? '.sel' : '') + (ok ? '' : '.off'), { on: { click: () => { if (!ok) { toast(k.name + ' cannot race at ' + TRACK_INFO[this.pick.track].name + ' (home tracks only).'); return; } this.pick.kart = k.id; this.app.showroom.setKart(k.id, this.pick.colour); draw(); } } },
          el('h3', { text: k.name }), el('p', { text: k.kind }));
        list.append(c);
      }
      const k = KARTS[this.pick.kart];
      const st = (label, v, txt) => el('div.stat', {}, el('span.muted', { text: label }), el('div.bar', {}, el('i', { style: { width: Math.round(v * 100) + '%' } })), el('span', { text: txt }));
      info.innerHTML = '';
      info.append(
        el('p', { text: k.blurb, style: { marginTop: 0 } }),
        st('Top speed', k.stats.top / 105, k.stats.top + ' km/h'),
        st('Acceleration', k.stats.accel, ''),
        st('Grip', k.stats.grip, ''),
        st('Weight', k.stats.weight / 220, k.stats.weight + ' kg'),
        el('p.muted', { text: 'Races at: ' + (champ ? 'every track it can race' : kartsFor(this.pick.track).includes(k.id) ? '' : '') + ['outdoor', 'indoor', 'hybrid'].filter((t) => canRace(k.id, t)).map((t) => TRACK_INFO[t].name).join(', ') }),
      );
      const sw = el('div.swatches');
      COLOURS.forEach((c, i) => sw.append(el('div.sw' + (i === this.pick.colour ? '.sel' : ''), { style: { background: c.body }, title: c.name, on: { click: () => { this.pick.colour = i; this.app.showroom.setKart(this.pick.kart, i); draw(); } } })));
      info.append(el('div.row', {}, el('span.muted', { text: 'Colour' }), sw));
    };
    this.app.showroom.setKart(this.pick.kart, this.pick.colour);
    draw();
    return el('div.screen', {}, this.top('Choose your kart', () => this.show(champ ? 'mode' : 'track')), list, info,
      el('div.row', { style: { marginTop: '16px' } }, this.button('Next', '', () => this.show('setup'), '.primary')));
  }

  scr_setup() {
    const p = this.pick, mode = p.mode;
    const r = settings.get('race');
    const box = el('div.panel', { style: { maxWidth: '640px' } });
    const indoor = mode !== 'champ' && p.track === 'indoor';
    if (mode === 'race') {
      box.append(field('Laps', seg(LAP_OPTIONS.map((n) => [n, String(n)]), r.laps, (v) => settings.set('race.laps', v))));
    }
    if (mode === 'race' || mode === 'champ') {
      box.append(field('Opponents', slider(0, 7, 1, r.aiCount, (v) => v + (v === 1 ? ' kart' : ' karts'), (v) => settings.set('race.aiCount', v))));
      box.append(field('AI skill', seg([['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], r.ai, (v) => settings.set('race.ai', v))));
    }
    if (mode === 'champ') box.append(field('Laps per race', seg([[3, '3'], [5, '5'], [8, '8']], [3, 5, 8].includes(r.laps) ? r.laps : 5, (v) => settings.set('race.laps', v))));
    if (!indoor) box.append(field('Weather', seg([['dry', 'Dry'], ['wet', 'Wet'], ['changing', 'Changing']], r.weather, (v) => settings.set('race.weather', v))));
    box.append(field('Driving assist', seg([['off', 'Off'], ['low', 'Low'], ['high', 'High']], settings.get('assist'), (v) => settings.set('assist', v))));
    box.append(field('Rubber-banding', seg([[false, 'Off'], [true, 'On']], settings.get('rubberBand'), (v) => settings.set('rubberBand', v))));
    const title = mode === 'champ' ? 'Championship - ' + KARTS[p.kart].name : MODES[mode].name + ' - ' + TRACK_INFO[p.track].name;
    return el('div.screen', {}, this.top(title, () => this.show('kart')), box,
      el('div.row', { style: { marginTop: '16px' } }, this.button('Start', '', () => {
        settings.set('last', { ...p });
        if (mode === 'champ') this.app.startChampionship(p.kart, p.colour);
        else this.app.startSolo({ mode, track: p.track, kart: p.kart, colour: p.colour });
      }, '.primary')));
  }

  // ------------------------------------------------------------------ loading / pause / results
  scr_loading(d) {
    this.loadBar = el('i');
    this.loadText = el('div.muted', { text: 'Loading...' });
    const tips = ['Tip: a kart has no differential. Turn in smoothly and let the inside rear wheel lift.', 'Tip: R puts you back on the track if you spin into the grass.', 'Tip: C changes the camera. Cockpit view shows a live lap timer on the steering wheel.', 'Tip: when it rains, stop in a pit box for wet tyres.', 'Tip: hold Q to look behind you.', 'Tip: Settings > Driving changes the assist level (Off is for experts).'];
    return el('div.screen.center', {}, el('div.loading', {},
      el('h1', { text: d && d.title || 'Loading' }), el('div.progress', {}, this.loadBar), this.loadText,
      el('p.muted', { text: tips[Math.floor(Math.random() * tips.length)] })));
  }
  setProgress(f, text) { if (this.loadBar) this.loadBar.style.width = Math.round(f * 100) + '%'; if (text && this.loadText) this.loadText.textContent = text; }

  scr_pause() {
    const s = this.app.session;
    const online = s && s.cfg.mode === 'online';
    const race = s && s.isRace;
    return el('div.screen.center', {}, el('div.menu', { style: { marginTop: 0 } },
      el('h1', { text: 'Paused', style: { marginBottom: '8px' } }),
      this.button('Resume', 'Esc', () => this.app.resume(), '.primary'),
      online ? null : this.button('Restart', '', () => this.app.restart()),
      this.button('Camera: ' + VIEWS[s ? s.cameras.view : 1], 'C', () => { if (s) s.cameras.cycle(); this.show('pause'); }),
      this.button('Settings', '', () => this.show('settings', { back: 'pause' })),
      this.button('Controls', '', () => this.show('controls', { back: 'pause' })),
      !race && s ? this.button('End session and see times', '', () => this.app.endSession()) : null,
      this.button(online ? 'Leave the race' : 'Quit to menu', '', () => this.app.quitToMenu(), '.danger'),
    ));
  }

  scr_results(d) {
    const s = this.app.session;
    const res = d.results;
    const wrap = el('div.panel.scroll', { style: { maxWidth: '860px', maxHeight: '62vh' } });
    if (d.timetrial || (s && !s.isRace)) {
      const laps = (res[0] && res[0].lapList) || [];
      const t = el('table.res', {}, el('tr', {}, el('th', { text: 'Lap' }), el('th', { text: 'Time' }), el('th', { text: 'Sectors' }), el('th', { text: '' })));
      laps.forEach((l, i) => t.append(el('tr' + (l.ms === res[0].best ? '.me' : ''), {}, el('td', { text: String(i + 1) }), el('td.num', { text: fmtTime(l.ms) }), el('td', { text: (l.sectors || []).map((x) => fmtTime(x, 2)).join('  /  ') }), el('td.muted', { text: l.valid ? '' : 'invalid (track limits)' }))));
      wrap.append(el('h2', { text: 'Best lap: ' + (res[0].best ? fmtTime(res[0].best) : '-') }), t);
    } else {
      const t = el('table.res', {}, el('tr', {}, el('th', { text: 'Pos' }), el('th', { text: 'Driver' }), el('th', { text: 'Time / gap' }), el('th', { text: 'Best lap' }), el('th', { text: 'Stops' }), d.points ? el('th', { text: 'Points' }) : null));
      for (const r of res) {
        const gap = r.dnf ? 'Did not finish' : r.pos === 1 ? (r.time != null ? fmtTime(r.time) : '') : typeof r.gap === 'string' ? '+' + r.gap : r.gap != null ? '+' + (r.gap / 1000).toFixed(3) : (r.time == null ? 'Running' : '');
        t.append(el('tr' + (r.isPlayer ? '.me' : ''), {}, el('td.num', { text: String(r.pos) }),
          el('td', { html: `<span class="dot" style="background:${COLOURS[r.colour % 8].body}"></span>${esc(r.name)}` }),
          el('td.num', { text: gap }), el('td.num', { text: r.best ? fmtTime(r.best) : '-' }), el('td', { text: String(r.stops || 0) }),
          d.points ? el('td.num', { text: '+' + (POINTS[r.pos - 1] || 0) }) : null));
      }
      wrap.append(t);
    }
    const btns = el('div.row', { style: { marginTop: '16px' } });
    if (d.champ) btns.append(this.button('Standings', '', () => this.app.champNext(), '.primary'));
    else if (d.online) btns.append(this.button('Back to the room', '', () => this.app.online.backToRoom(), '.primary'));
    else {
      btns.append(this.button('Race again', '', () => this.app.restart(), '.primary'));
      btns.append(this.button('Menu', '', () => this.app.quitToMenu()));
    }
    const me = res.find((r) => r.isPlayer);
    const title = d.timetrial || !s || !s.isRace ? 'Session over' : me ? (me.pos === 1 ? 'You won!' : 'You finished P' + me.pos) : 'Results';
    return el('div.screen.full', {}, el('h1', { text: title, style: { marginBottom: '12px' } }), wrap, btns, d.note ? el('p.muted', { text: d.note }) : null);
  }

  scr_standings(d) {
    const t = el('table.res', {}, el('tr', {}, el('th', { text: 'Pos' }), el('th', { text: 'Driver' }), el('th', { text: 'Points' }), el('th', { text: 'Races' })));
    d.table.forEach((r, i) => t.append(el('tr' + (r.id === 'me' ? '.me' : ''), {}, el('td.num', { text: String(i + 1) }), el('td', { html: `<span class="dot" style="background:${COLOURS[r.colour % 8].body}"></span>${esc(r.name)}` }), el('td.num', { text: String(r.points) }), el('td', { text: r.results.map((p) => 'P' + p).join(' ') }))));
    const done = d.round >= d.total;
    return el('div.screen.full', {}, el('h1', { text: done ? 'Championship final standings' : `Championship - after round ${d.round} of ${d.total}` }),
      el('div.panel.scroll', { style: { maxWidth: '720px', marginTop: '12px', maxHeight: '60vh' } }, t),
      el('div.row', { style: { marginTop: '16px' } }, done ? this.button('Menu', '', () => this.app.quitToMenu(), '.primary')
        : this.button('Next race: ' + TRACK_INFO[d.next].name, '', () => this.app.champRace(), '.primary'), done ? null : this.button('Quit championship', '', () => this.app.quitToMenu())));
  }

  // ------------------------------------------------------------------ settings / controls / credits
  scr_settings(d) {
    const back = () => this.show(d && d.back || 'main');
    const tabs = el('div.tabs');
    const body = el('div.panel.scroll', { style: { maxWidth: '760px', maxHeight: '70vh' } });
    const pages = {
      Graphics: () => [
        field('Quality', seg([['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], settings.get('quality'), (v) => settings.set('quality', v))),
        el('p.muted', { text: 'Now using: ' + quality.name + (quality.detected ? ` (auto picked ${quality.detected.quality})` : '') + '. Anti-aliasing changes apply after a reload.' }),
        field('Render scale', slider(0, 1, 0.05, settings.get('renderScale'), (v) => v === 0 ? 'From preset' : Math.round(v * 100) + '%', (v) => settings.set('renderScale', v < 0.5 && v > 0 ? 0.5 : v))),
        field('Kart shadows', seg([[true, 'On'], [false, 'Off']], settings.get('shadows'), (v) => settings.set('shadows', v))),
        field('Rear-view mirror', seg([[true, 'On'], [false, 'Off']], settings.get('mirror'), (v) => settings.set('mirror', v))),
        field('Drop quality if slow', seg([[true, 'On'], [false, 'Off']], settings.get('autoFallback'), (v) => settings.set('autoFallback', v))),
        field('FPS counter', seg([[true, 'On'], [false, 'Off']], settings.get('fpsCounter'), (v) => settings.set('fpsCounter', v))),
      ],
      Camera: () => [
        field('Starting view', seg(VIEWS.map((v, i) => [i, v]), settings.get('camera.view'), (v) => settings.set('camera.view', v))),
        field('Chase field of view', slider(55, 95, 1, settings.get('camera.fov'), (v) => v + ' deg', (v) => settings.set('camera.fov', v))),
        field('Cockpit field of view', slider(60, 100, 1, settings.get('camera.cockpitFov'), (v) => v + ' deg', (v) => settings.set('camera.cockpitFov', v))),
        field('Chase distance', slider(0.7, 1.6, 0.05, settings.get('camera.distance'), (v) => Math.round(v * 100) + '%', (v) => settings.set('camera.distance', v))),
        field('Camera shake', seg([[true, 'On'], [false, 'Off']], settings.get('camera.shake'), (v) => settings.set('camera.shake', v))),
      ],
      Driving: () => [
        field('Assist', seg([['off', 'Off'], ['low', 'Low'], ['high', 'High']], settings.get('assist'), (v) => { settings.set('assist', v); this.app.applyAssist && this.app.applyAssist(); })),
        el('p.muted', { text: 'Low and High limit the steering to what the tyres can take, help you catch slides and stop wheelspin and lock-ups. Off is the raw kart.' }),
        field('Keyboard steering speed', slider(0.6, 1.6, 0.05, settings.get('steerSpeed'), (v) => Math.round(v * 100) + '%', (v) => settings.set('steerSpeed', v))),
        field('Handbrake (Space)', seg([[true, 'On'], [false, 'Off']], settings.get('handbrake'), (v) => settings.set('handbrake', v))),
        field('Racing wheel: turn for full lock', slider(1.2, 4.5, 0.1, settings.get('wheelRange'), (v) => Math.round(450 / v) + ' deg each way', (v) => settings.set('wheelRange', v))),
        field('Racing wheel: swap pedals', seg([[false, 'No'], [true, 'Yes']], settings.get('pedalsSwapped'), (v) => settings.set('pedalsSwapped', v))),
        field('Speed units', seg([['kmh', 'km/h'], ['mph', 'mph']], settings.get('units'), (v) => settings.set('units', v))),
        field('Rubber-banding', seg([[false, 'Off'], [true, 'On']], settings.get('rubberBand'), (v) => settings.set('rubberBand', v))),
      ],
      Audio: () => [
        ...['master', 'engine', 'effects', 'ambience', 'pa'].map((k) => field({ master: 'Master', engine: 'Engines', effects: 'Tyres and hits', ambience: 'Ambience and crowd', pa: 'Announcer' }[k], slider(0, 1, 0.05, settings.get('volume.' + k), (v) => Math.round(v * 100) + '%', (v) => settings.set('volume.' + k, v)))),
        field('Announcements', seg([[true, 'On'], [false, 'Off']], settings.get('pa'), (v) => settings.set('pa', v))),
      ],
    };
    let cur = this.settingsTab || 'Graphics';
    const render = () => {
      tabs.innerHTML = '';
      for (const name of Object.keys(pages)) tabs.append(el('button' + (name === cur ? '.on' : ''), { text: name, on: { click: () => { cur = name; this.settingsTab = name; render(); } } }));
      body.innerHTML = '';
      body.append(...pages[cur]());
    };
    render();
    return el('div.screen.full', {}, this.top('Settings', back), tabs, body,
      el('div.row', { style: { marginTop: '14px' } }, this.button('Reset all settings', '', () => { settings.reset(); toast('Settings reset'); this.show('settings', d); }, '.small.danger')));
  }

  scr_controls(d) {
    const k = (...keys) => el('span', {}, ...keys.map((x) => el('kbd', { text: x })));
    const rows = [
      ['Throttle', k('W', 'Up'), 'RT'], ['Brake (hold when stopped to roll back)', k('S', 'Down'), 'LT'], ['Steer', k('A', 'D', 'Left', 'Right'), 'Left stick'],
      ['Handbrake', k('Space'), 'A'], ['Reset to track', k('R'), 'Back / View'], ['Change camera', k('C'), 'Y'], ['Look behind', k('Q'), 'B'],
      ['Look around', el('span', { text: 'hold right mouse button' }), 'Right stick'], ['Pause', k('Esc', 'P'), 'Start / Menu'], ['Rear-view mirror on / off', k('M'), ''],
      ['FPS counter', k('F'), ''], ['Chat (online)', k('T', 'Enter'), ''],
    ];
    const g = el('div.keys');
    for (const [a, b, c] of rows) g.append(el('div.muted', { text: a }), el('div', {}, b, c ? el('span.muted', { text: '   Gamepad: ' + c }) : null));
    g.append(el('div.muted', { text: 'Racing wheels (Logitech, Thrustmaster, Fanatec)' }), el('div', { text: 'Wheel steers, pedals for throttle and brake. Y / right paddle camera, B look behind, X reset, A handbrake, Menu pause. Steering range and pedal swap are in Settings > Driving.' }));
    return el('div.screen.full', {}, this.top('Controls', () => this.show(d && d.back || 'main')), el('div.panel', { style: { maxWidth: '760px' } }, g));
  }

  scr_credits() {
    const t = el('table.res', {}, el('tr', {}, el('th', { text: 'Asset' }), el('th', { text: 'Author' }), el('th', { text: 'Licence' }), el('th', { text: 'Used for' })));
    for (const [a, b, c, link, use] of CREDITS) t.append(el('tr', {}, el('td', { html: `<a href="${esc(link)}" target="_blank" rel="noopener" style="color:#c8f031">${esc(a)}</a>` }), el('td', { text: b }), el('td', { text: c }), el('td.muted', { text: use })));
    return el('div.screen.full', {}, this.top('Credits', () => this.show('main')),
      el('p.muted', { text: 'Gridline Karting: tracks, buildings, kart variants, sounds and code made for this game. Thanks to these creators:' }),
      el('div.panel.scroll', { style: { maxWidth: '980px', maxHeight: '64vh' } }, t));
  }
}
