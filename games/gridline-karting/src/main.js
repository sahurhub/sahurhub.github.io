// Gridline Karting - the app: boots the renderer and physics, runs the menus (with a 3D showroom behind
// them), starts and ends sessions, the championship, best laps, leaderboards and online play.
import * as THREE from 'three';
import { FLAGS, GAME_NAME } from './config.js';
import { settings } from './core/settings.js';
import { Input } from './core/input.js';
import { quality, FpsMonitor } from './core/quality.js';
import { store, rng } from './core/util.js';
import { loadHDR } from './core/assets.js';
import { initRapier } from './physics/world.js';
import { ASSISTS } from './physics/kart-physics.js';
import { Renderer } from './render/renderer.js';
import { KartVisual } from './karts/kart-visual.js';
import { Session } from './race/session.js';
import { AudioEngine } from './audio/audio.js';
import { Hud } from './ui/hud.js';
import { Menus, TRACK_INFO } from './ui/menus.js';
import { toast } from './ui/ui.js';
import { KART_TRACKS, POINTS, MIN_LAP_MS } from './shared/rules.js';

/** Best laps kept in this browser (and sent to the leaderboard when signed in). */
class Records {
  constructor(app) { this.app = app; this.data = store.get('gridline.records', {}); }
  key(track, kart) { return track + '/' + kart; }
  best(track, kart) { const r = this.data[this.key(track, kart)]; return r ? r.ms : null; }
  lap(track, kart, ev, mode) {
    if (!ev.valid) return;
    const k = this.key(track, kart);
    const old = this.data[k];
    if (!old || ev.ms < old.ms) {
      this.data[k] = { ms: ev.ms, at: Date.now(), mode };
      store.set('gridline.records', this.data);
      if (old) toast('New personal best!', 'good');
    }
    if (ev.ms >= (MIN_LAP_MS[kart + '/' + track] || 0) && this.app.online) this.app.online.submitLap(track, kart, ev.ms, mode);
  }
}

/** The rotating kart behind the menus. */
class Showroom {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
    this.camera.position.set(-1.2, 1.35, 4.6);
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.35, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.62, 96), new THREE.MeshBasicMaterial({ color: 0xc8f031 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; this.scene.add(ring);
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 4); this.scene.add(key);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    floor.receiveShadow = true;
    this.scene.background = new THREE.Color(0x101215);
    this.type = null; this.colour = -1;
    loadHDR('env/outdoor_sky.hdr').then((t) => { this.scene.environment = app.renderer.envFrom(t); this.scene.environmentIntensity = 0.7; }).catch(() => {});
  }
  async setKart(type, colour) {
    if (type === this.type && colour === this.colour) return;
    this.type = type; this.colour = colour;
    const v = await KartVisual.create(type, colour, 7, { lodDistances: [50, 100] });
    if (this.type !== type || this.colour !== colour) { v.dispose(); return; }
    if (this.kart) this.kart.dispose();
    this.kart = v;
    this.pivot.add(v.group);
  }
  render(dt) {
    const r = this.app.renderer;
    this.camera.aspect = r.w / r.h; this.camera.updateProjectionMatrix();
    // keep the kart on the right-hand side, clear of the menu
    this.camera.setViewOffset(r.w, r.h, -r.w * 0.18, 0, r.w, r.h);
    this.pivot.rotation.y += dt * 0.35;
    const cur = this.app.menus && this.app.menus.current;
    this.pivot.visible = cur === 'main' || cur === 'kart';
    if (this.kart) this.kart.update(dt, { x: 0, y: 0, z: 0, yaw: 0, steer: Math.sin(performance.now() / 1400) * 0.25, spinF: 0, spinR: 0 }, this.camera.position, true);
    this.camera.lookAt(0, 0.35, 0);
    r.r.render(this.scene, this.camera);
  }
}

class App {
  constructor() {
    this.flags = FLAGS;
    this.renderer = new Renderer(document.getElementById('view'));
    this.input = new Input();
    this.audio = new AudioEngine();
    this.hud = new Hud(document.getElementById('hud'));
    this.fpsMon = new FpsMonitor();
    this.records = new Records(this);
    this.session = null;
    this.account = null;
    this.online = null;
    this.last = performance.now();
    this.fpsMon.on('fallback', (msg) => toast(msg));
    addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    addEventListener('keydown', () => this.audio.unlock(), { capture: true });
    this.input.on('press', (name) => this.onPress(name));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.session && !this.session.paused && this.session.cfg.mode !== 'online') this.pause(); });
  }

  async boot() {
    await initRapier();
    this.menus = new Menus(this);
    this.showroom = new Showroom(this);
    this.showroom.setKart(settings.get('last.kart') || 'outdoor', settings.get('last.colour') || 0);
    this.input.mouseLookTarget = this.renderer.canvas;
    const { Online } = await import('./net/online.js');
    this.online = new Online(this);
    this.online.restore();
    requestAnimationFrame((t) => this.frame(t));
    if (FLAGS.test && FLAGS.track) {
      this.startSolo({ mode: new URLSearchParams(location.search).get('mode') || 'practice', track: FLAGS.track, kart: FLAGS.kart || KART_TRACKS.hybrid.includes(FLAGS.track) && 'hybrid' || 'outdoor', colour: 0 });
    } else this.menus.show('main');
    window.__gk = this;
  }

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    try {
      this.input.poll(dt);
      this.fpsMon.tick(dt);
      if (this.session && this.session.phase !== 'loading') {
        this.session.update(dt);
        this.session.render();
        this.hud.update(dt);
        this.audio.update(dt);
        const s = this.session;
        if (s.results && !this.resultsShown) this.showResults();
      } else if (this.showroom && !this.loading) {
        this.showroom.render(dt);
      }
    } catch (e) {
      // keep the game running; report each different error once
      const msg = String(e && e.message);
      if (msg !== this.lastError) { this.lastError = msg; console.error(e); }
    }
  }

  onPress(name) {
    const s = this.session;
    if (name === 'pause') {
      if (this.online && this.online.chatOpen) return;
      if (s && s.phase !== 'loading' && !this.resultsShown) { if (s.paused) this.resume(); else this.pause(); }
      return;
    }
    if (!s || s.paused || this.resultsShown) return;
    if (name === 'camera') toast(s.cameras.cycle(), '', 1.2);
    if (name === 'reset' && s.player && s.phase !== 'countdown') s.resetKart(s.player);
    if (name === 'mirror') { settings.set('mirror', !settings.get('mirror')); toast('Mirror ' + (settings.get('mirror') ? 'on' : 'off'), '', 1); }
    if (name === 'fps') settings.set('fpsCounter', !settings.get('fpsCounter'));
    if (name === 'chat' && this.online) this.online.openChat();
  }

  applyAssist() { const s = this.session; if (s && s.player && s.player.phys) s.player.phys.assist = ASSISTS[settings.get('assist')] || ASSISTS.low; }

  // ------------------------------------------------------------------ sessions
  async startSolo(cfg) {
    const r = settings.get('race');
    this.soloCfg = cfg;
    await this.runSession({
      mode: cfg.mode, track: cfg.track, kart: cfg.kart, colour: cfg.colour, number: 7,
      laps: cfg.laps || r.laps, aiCount: cfg.mode === 'race' || cfg.mode === 'champ' ? r.aiCount : 0, ai: r.ai,
      weather: cfg.track === 'indoor' ? 'dry' : r.weather, name: this.account ? this.account.display || this.account.name : 'You',
      seed: cfg.seed, champOrder: cfg.champOrder,
    });
  }

  async runSession(cfg) {
    this.endCurrent();
    this.loading = true;
    this.resultsShown = false;
    this.menus.show('loading', { title: TRACK_INFO[cfg.track] ? TRACK_INFO[cfg.track].name : 'Loading' });
    const s = new Session(this, cfg);
    this.session = s;
    try {
      await s.load((f) => this.menus.setProgress(f, f < 0.72 ? 'Loading the track...' : 'Getting the karts ready...'));
    } catch (e) {
      console.error(e);
      this.session = null; this.loading = false;
      toast('Could not load: ' + e.message, 'warn', 5);
      this.menus.show('main');
      return null;
    }
    if (this.session !== s) { s.dispose(); return null; }
    this.loading = false;
    this.menus.hide();
    document.getElementById('hud').hidden = false;
    this.hud.build(s);
    this.applyAssist();
    s.on('message', (text, kind) => toast(text, kind, kind === 'go' ? 1.0 : 2.8));
    s.on('impact', (dv) => s.cameras.kick(Math.min(1, dv / 8)));
    this.audio.startSession(s);
    if (this.online) this.online.sessionStarted(s);
    return s;
  }

  endCurrent() {
    if (this.session) { this.audio.stopSession(); this.session.dispose(); this.session = null; }
    this.hud.clear();
    document.getElementById('hud').hidden = true;
    document.body.classList.remove('view-cockpit');
  }

  pause() {
    const s = this.session; if (!s) return;
    if (s.cfg.mode !== 'online') s.paused = true;
    this.menus.show('pause');
    this.input.enabled = s.cfg.mode === 'online' ? false : true;
  }
  resume() { const s = this.session; if (!s) return; s.paused = false; this.input.enabled = true; this.menus.hide(); }

  restart() {
    if (this.champ && this.session && this.session.cfg.mode === 'champ') { this.champRace(); return; }
    if (this.soloCfg) this.startSolo(this.soloCfg);
  }

  endSession() { const s = this.session; if (s) { s.endNow(); this.showResults(); } }

  quitToMenu() {
    if (this.online && this.session && this.session.cfg.mode === 'online') this.online.leaveRace();
    this.endCurrent();
    this.champ = null;
    this.input.enabled = true;
    this.menus.show('main');
  }

  showResults() {
    const s = this.session;
    this.resultsShown = true;
    s.paused = s.cfg.mode !== 'online';
    const d = { results: s.results, timetrial: s.cfg.mode === 'timetrial', champ: s.cfg.mode === 'champ', online: s.cfg.mode === 'online', points: s.cfg.mode === 'champ' };
    if (d.champ) this.champScore(s.results);
    if (!s.isRace && s.results[0]) s.results[0].lapList = s.player.timer.laps;
    const best = s.player && s.player.timer.bestLap;
    if (best && !s.isRace) d.note = 'Your best ever here with the ' + s.player.phys.def.name + ': ' + (this.records.best(s.cfg.track, s.cfg.kart) ? (this.records.best(s.cfg.track, s.cfg.kart) / 1000).toFixed(3) + ' s' : '-');
    this.menus.show('results', d);
  }

  // ------------------------------------------------------------------ championship
  startChampionship(kart, colour) {
    const tracks = KART_TRACKS[kart].slice();
    const seed = (Math.random() * 1e9) | 0;
    this.champ = { kart, colour, tracks, round: 0, seed, table: new Map() };
    this.champRace();
  }

  async champRace() {
    const c = this.champ;
    const order = c.round === 0 ? null : [...c.table.values()].sort((a, b) => a.points - b.points).map((r) => r.id);   // leaders start at the back
    this.soloCfg = null;
    const s = await this.runSession({
      mode: 'champ', track: c.tracks[c.round], kart: c.kart, colour: c.colour, number: 7, laps: [3, 5, 8].includes(settings.get('race.laps')) ? settings.get('race.laps') : 5,
      aiCount: settings.get('race.aiCount'), ai: settings.get('race.ai'), weather: c.tracks[c.round] === 'indoor' ? 'dry' : settings.get('race.weather'),
      seed: c.seed, champOrder: order, name: this.account ? this.account.display || this.account.name : 'You',
    });
    return s;
  }

  champScore(results) {
    const c = this.champ;
    if (!c || c.scored === c.round) return;
    c.scored = c.round;
    for (const r of results) {
      const row = c.table.get(r.id) || { id: r.id, name: r.name, colour: r.colour, points: 0, results: [] };
      row.points += POINTS[r.pos - 1] || 0;
      row.results.push(r.pos);
      c.table.set(r.id, row);
    }
  }

  champNext() {
    const c = this.champ;
    c.round++;
    const table = [...c.table.values()].sort((a, b) => b.points - a.points || a.results[a.results.length - 1] - b.results[b.results.length - 1]);
    this.endCurrent();
    this.menus.show('standings', { table, round: c.round, total: c.tracks.length, next: c.tracks[c.round] });
  }

  // ------------------------------------------------------------------ online and leaderboards (net/online.js)
  openOnline() { this.online.open(); }
  openLeaderboards() { this.online.openBoards(); }
  onMenu(name) { if (name === 'main' && this.showroom) this.showroom.setKart(settings.get('last.kart') || 'outdoor', settings.get('last.colour') || 0); }
}

const app = new App();
app.boot().catch((e) => {
  console.error(e);
  document.getElementById('ui').innerHTML = '<div class="screen center"><h1>' + GAME_NAME + ' could not start</h1><p class="muted">' + String(e.message || e) + '</p></div>';
});
