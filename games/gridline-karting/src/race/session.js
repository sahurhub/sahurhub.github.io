// Gridline Karting - one session on a track: Race (grid start with lights), Time Trial (rolling start,
// ghost), Free Practice (from the pit box), a Championship round, or an online race.
// Physics runs at a fixed 120 steps a second; karts are drawn between steps (interpolated).
import * as THREE from 'three';
import { Emitter, clamp, rng, lerp } from '../core/util.js';
import { settings } from '../core/settings.js';
import { quality } from '../core/quality.js';
import { Track } from '../track/track.js';
import { CollisionWorld, pullFromBody, pushToBody, placeBody, GROUPS } from '../physics/world.js';
import { KartPhysics, ASSISTS } from '../physics/kart-physics.js';
import { compoundGrip, COMPOUND_NAMES, SURFACES } from '../physics/surfaces.js';
import { KARTS } from '../karts/kart-defs.js';
import { KartVisual } from '../karts/kart-visual.js';
import { computeRacingLine } from './racing-line.js';
import { AIDriver } from './ai.js';
import { LapTimer } from './timing.js';
import { Weather } from './weather.js';
import { GhostRecorder, GhostPlayer, loadGhost, saveGhost } from './ghost.js';
import { Cameras } from '../render/cameras.js';
import { Effects } from '../render/effects.js';
import { COLOURS } from '../shared/rules.js';

const DT = 1 / 120;
const AI_NAMES = ['Ruby Vance', 'Theo Marsh', 'Isla Penrose', 'Kai Doyle', 'Mira Holt', 'Felix Ward', 'Sana Brook', 'Leo Carver', 'Nina Shaw', 'Otis Grey', 'Ava Lund', 'Jude Fenn'];

export class Session extends Emitter {
  /**
   * cfg: { mode: 'race'|'timetrial'|'practice'|'champ'|'online', track, kart, laps, aiCount, ai, weather,
   *        colour, number, name, seed, grid: [...] (online), net (online helper), champ (standings) }
   */
  constructor(app, cfg) {
    super();
    this.app = app;
    this.cfg = { laps: 5, aiCount: 7, ai: 'medium', weather: 'dry', colour: 0, number: 7, name: 'You', seed: (Math.random() * 1e9) | 0, ...cfg };
    this.karts = [];
    this.phase = 'loading';
    this.t = 0;              // ms since the start (GO)
    this.clock = 0;          // seconds since the session began
    this.acc = 0;
    this.alpha = 0;
    this.messages = [];
    this.results = null;
    this.leaderFinishedAt = null;
    this.paused = false;
  }

  get player() { return this.karts.find((k) => k.isPlayer); }
  get isRace() { return ['race', 'champ', 'online'].includes(this.cfg.mode); }

  async load(onProgress = () => {}) {
    const app = this.app, cfg = this.cfg;
    this.scene = new THREE.Scene();
    this.track = await Track.load(cfg.track, app.renderer, (f) => onProgress(f * 0.72));
    this.track.applyTo(this.scene, app.renderer);
    this.geom = this.track.geom;
    this.layout = this.track.layout;
    this.cw = new CollisionWorld();
    this.track.addColliders(this.cw);
    this.indoorTrack = this.layout.kind === 'indoor';
    // lights for the karts (the track itself is baked)
    const env = this.track.env;
    this.sun = new THREE.DirectionalLight(0xfff3e2, this.indoorTrack ? 0.0 : (env.sunIntensity || 3.2));
    this.sun.castShadow = quality.p.shadows;
    this.sun.shadow.mapSize.set(quality.p.shadowSize || 1024, quality.p.shadowSize || 1024);
    const sc = this.sun.shadow.camera; sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 80;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight(0xe8f0ff, this.indoorTrack ? 1.6 : 0.0);   // indoor key light from above
    this.fill.position.set(0.3, 1, 0.2);
    this.scene.add(this.fill, this.fill.target);
    // racing line for the AI (per kart type)
    this.line = computeRacingLine(this.geom, cfg.kart);
    this.weather = new Weather(this.geom.layout.kind === 'indoor' ? 'dry' : cfg.weather, cfg.seed, (cfg.laps || 5) * 50000);
    this.effects = new Effects(this.scene, this.geom);
    this.cameras = new Cameras(this, app.renderer);
    // entrants
    await this.makeKarts((f) => onProgress(0.72 + f * 0.26));
    // parked rental karts (indoor track)
    for (const p of this.layout.parked || []) {
      const v = await KartVisual.create('indoor', (Math.random() * 8) | 0, 1 + ((Math.random() * 60) | 0), { lodDistances: [8, 20] });
      v.update(0, { x: p[0], y: p[1], z: p[2], yaw: p[3], steer: 0 }, new THREE.Vector3(), false);
      this.scene.add(v.group);
      (this.parked || (this.parked = [])).push(v);
    }
    this.setupStart();
    onProgress(1);
  }

  async makeKarts(onProgress) {
    const cfg = this.cfg;
    const def = KARTS[cfg.kart];
    const list = [];
    if (cfg.mode === 'online') {
      for (const e of cfg.grid) list.push(e);
    } else {
      list.push({ id: 'me', name: cfg.name || 'You', colour: cfg.colour, number: cfg.number, player: true });
      if (this.isRace) {
        const r = rng(cfg.seed + 7);
        const names = AI_NAMES.slice().sort(() => r() - 0.5);
        let col = 0;
        for (let i = 0; i < cfg.aiCount; i++) {
          if (col === cfg.colour) col++;
          list.push({ id: 'ai' + i, name: names[i], colour: col % COLOURS.length, number: 10 + ((i * 7 + 3) % 80), ai: true });
          col++;
        }
      }
    }
    // grid order: the player starts at the back half in single races; championship by standings
    if (this.isRace && cfg.mode !== 'online') {
      const me = list.shift();
      const order = cfg.champOrder ? cfg.champOrder.map((id) => list.find((x) => x.id === id)).filter(Boolean) : list;
      const rest = list.filter((x) => !order.includes(x));
      const all = order.concat(rest);
      const slot = cfg.champOrder ? (cfg.champOrder.indexOf('me') >= 0 ? cfg.champOrder.indexOf('me') : all.length) : Math.min(all.length, Math.max(0, all.length - 2));
      all.splice(slot, 0, me);
      list.length = 0; list.push(...all);
    }
    const rnd = rng(cfg.seed + 99);
    let done = 0;
    for (let gi = 0; gi < list.length; gi++) {
      const e = list[gi];
      const visual = await KartVisual.create(cfg.kart, e.colour, e.number);
      this.scene.add(visual.group);
      const k = {
        id: e.id, name: e.name, colour: e.colour, number: e.number, slot: gi,
        isPlayer: !!e.player, isAI: !!e.ai, isRemote: !!e.remote, aiHost: !!e.ai && cfg.mode === 'online',
        visual, hint: { main: -1, pit: -1 }, q: {}, wq: [{}, {}, {}, {}],
        timer: new LapTimer(this.geom, this.layout.sectors), finished: false, finishTime: null, laps: 0,
        compound: cfg.weather === 'wet' && def.compounds.wet && this.layout.kind !== 'indoor' ? def.compounds.wet : def.compounds.dry,
        servicing: 0, serviced: false, pitStops: 0,
        off: false, ghostT: 0, prev: { x: 0, y: 0, z: 0, yaw: 0 }, cur: { x: 0, y: 0, z: 0, yaw: 0 },
        impact: 0, rumble: 0, slide: 0, surface: 'asphalt', inPit: false, limiter: false,
      };
      if (!k.isRemote) {
        k.phys = new KartPhysics(def);
        k.phys.assist = k.isPlayer ? ASSISTS[settings.get('assist')] || ASSISTS.low : ASSISTS.ai;
        const b = this.cw.addKart(def, 0, 0, 0, 0);
        k.body = b.body; k.col = b.col;
        if (k.isAI) k.ai = new AIDriver(k, this.line, this.geom, cfg.ai, rnd);
      } else {
        const b = this.cw.addRemote(def);
        k.body = b.body; k.col = b.col;
        k.net = e.net;
      }
      if (k.isPlayer) { visual.enableDash(); this.cameras.follow(k); }
      this.karts.push(k);
      onProgress(++done / list.length);
    }
    // Time Trial ghost
    if (cfg.mode === 'timetrial') {
      this.ghostRec = new GhostRecorder();
      const g = loadGhost(cfg.track, cfg.kart);
      if (g) {
        this.ghost = new GhostPlayer(g);
        this.ghostVisual = await KartVisual.create(cfg.kart, (cfg.colour + 4) % 8, 0);
        this.ghostVisual.setGhost(true, 0.32);
        this.scene.add(this.ghostVisual.group);
        this.player.timer.bestTrace = g.trace || null;
        this.player.timer.bestLap = g.ms;
      }
    }
  }

  /** Put every kart where it starts. */
  setupStart() {
    const L = this.layout, cfg = this.cfg;
    const grid = L.start.grid;
    if (this.isRace) {
      this.karts.forEach((k, i) => {
        const g = grid[i % grid.length];
        this.placeKart(k, g[0], g[1], g[2], g[3]);
      });
      this.phase = 'countdown';
      this.countdown = { t: 0, lightsOutAt: 6 + 0.3 + rng(cfg.seed + 3)() * 1.4, lights: 0 };
      if (cfg.startAt) this.countdown.serverStart = cfg.startAt;
    } else if (cfg.mode === 'timetrial') {
      const P = this.geom.main;
      const s = this.geom.startS - 110;
      const p = P.at(s, this.line.e[P.indexAt(s)] || 0);
      const k = this.player;
      this.placeKart(k, p.x, p.y, p.z, p.yaw);
      const v0 = this.line.v[P.indexAt(s)] * 0.75;
      k.phys.vx = Math.sin(p.yaw) * v0; k.phys.vz = Math.cos(p.yaw) * v0;
      k.phys.omega = v0 / k.phys.def.rR;
      pushToBody(k.phys, k.body);
      this.phase = 'run';
      this.flash('Time Trial - cross the line to start your lap', 3);
    } else {
      // practice: from the pit box if the track has a pit lane, otherwise the grid
      const k = this.player;
      const box = L.pit && L.pit.boxes[0];
      if (box) this.placeKart(k, box[0], box[1], box[2], box[3]);
      else { const g = grid[0]; this.placeKart(k, g[0], g[1], g[2], g[3]); }
      this.phase = 'run';
      this.flash('Free Practice - no time limit. Esc for the menu.', 3);
    }
    for (const k of this.karts) {
      const q = this.geom.query(k.cur.x, k.cur.z, k.cur.y, k.hint, k.q);
      k.timer.place(q.s);
    }
    this.track.setStartLights(0);
  }

  placeKart(k, x, y, z, yaw) {
    if (k.phys) { k.phys.reset(x, y, z, yaw); placeBody(k.body, x, y, z, yaw); }
    else k.body.setNextKinematicTranslation({ x, y, z });
    k.prev = { x, y, z, yaw }; k.cur = { x, y, z, yaw };
    k.hint.main = -1; k.hint.pit = -1;
  }

  /** Put a kart back on the track (R), facing the right way, see-through for 2 s. */
  resetKart(k) {
    if (!k.phys) return;
    const q = this.geom.query(k.phys.x, k.phys.z, k.cur.y, null, {});
    const P = this.geom.main;
    let s = q.s - 4;
    if (k.inPit && this.geom.pit) {
      const pr = this.geom.pit.nearest(k.phys.x, k.phys.z);
      const p = this.geom.pit.at(pr.s, 0);
      this.placeKart(k, p.x, p.y, p.z, p.yaw);
    } else {
      const p = P.at(s, clamp(this.line.e[P.indexAt(s)], -1.5, 1.5));
      this.placeKart(k, p.x, p.y, p.z, p.yaw);
    }
    k.ghostT = 2.0;
    k.col.setCollisionGroups(GROUPS.kartGhost);
    k.visual.setGhost(true, 0.5);
    if (k.isPlayer) this.emit('reset');
  }

  flash(text, secs = 2.5, kind = '') { this.messages.push({ text, t: secs, kind }); this.emit('message', text, kind); }

  // ------------------------------------------------------------------ frame
  update(frameDt) {
    if (this.paused || this.phase === 'loading') return;
    const input = this.testInput || this.app.input.state;
    this.acc += Math.min(frameDt, 0.1);
    let n = 0;
    while (this.acc >= DT && n < 10) { this.step(DT, input); this.acc -= DT; n++; }
    if (n === 10) this.acc = 0;
    this.alpha = this.acc / DT;
    this.clock += frameDt;
    this.updateVisuals(frameDt);
    for (const m of this.messages) m.t -= frameDt;
    this.messages = this.messages.filter((m) => m.t > 0);
  }

  step(dt, input) {
    const geom = this.geom, cfg = this.cfg;
    // ---- start lights
    if (this.phase === 'countdown') {
      const c = this.countdown;
      if (c.serverStart && this.app.net) {
        const left = (c.serverStart - this.app.net.serverNow()) / 1000;   // seconds to lights out
        c.t = c.lightsOutAt - left;
      } else c.t += dt;
      const lights = clamp(Math.floor(c.t), 0, 5);
      if (lights !== c.lights) { c.lights = lights; this.track.setStartLights(lights); this.emit('light', lights); }
      if (c.t >= c.lightsOutAt) {
        this.phase = 'race'; this.t = 0;
        this.track.setStartLights(0);
        this.emit('go');
        this.flash('GO!', 1.2, 'go');
      }
    } else if (this.phase === 'race' || this.phase === 'run' || this.phase === 'finished') {
      this.t += dt * 1000;
    }
    const racing = this.phase !== 'countdown';
    // ---- weather
    this.weather.update(dt, this.t);
    for (const e of this.weather.takeEvents()) {
      if (e === 'rain') { this.flash('Rain is falling: wets are faster on a wet track. Pit for tyres!', 4, 'warn'); this.planPits(); }
      if (e === 'stop') { this.flash('The rain has stopped. The track will dry.', 3); this.planPits(); }
    }
    const wet = this.weather.wetness;
    this.track.setWetness(wet);
    const L = this.layout;
    // ---- drive every local kart
    for (const k of this.karts) {
      if (!k.phys) continue;
      const kp = k.phys;
      let inp;
      if (k.isPlayer && !k.autopilot) {
        inp = this.playerInput || (this.playerInput = {});
        inp.throttle = input.throttle; inp.brake = input.brake; inp.steer = input.steer; inp.handbrake = input.handbrake;
        inp.steerAngle = undefined;
        if (k.finished && this.phase === 'finished' && cfg.mode !== 'practice') { inp.throttle = Math.min(inp.throttle, 0.4); }
      } else if (k.ai) {
        const box = L.pit ? L.pit.boxes[k.slot % L.pit.boxes.length] : null;
        inp = k.ai.drive(dt, { karts: this.karts, gripFactor: this.gripFactor(k, wet), phase: this.phase === 'countdown' ? 'grid' : (this.phase === 'finished' ? 'race' : this.phase), pitLimit: kp.def.pitLimit, box: box ? { x: box[0], z: box[2] } : null });
        if (inp.reset) this.resetKart(k);
        if (k.finished && this.phase !== 'race') inp.throttle *= 0.5;
      } else continue;
      inp.hold = !racing || k.servicing > 0;
      // pit lane speed limiter (automatic)
      k.limiter = false;
      if (k.inPit && L.pit) {
        const pi = k.q.pitI;
        const [a, b] = L.pit.limiter;
        if (pi !== undefined && pi >= Math.min(a, b) && pi <= Math.max(a, b)) {
          k.limiter = true;
          const over = kp.u - kp.def.pitLimit;
          if (over > 0) { inp.throttle = 0; inp.brake = Math.max(inp.brake || 0, clamp(over * 0.4, 0, 0.7)); }
          else inp.throttle = Math.min(inp.throttle, clamp(-over * 0.5, 0, 1));
        }
      }
      // wheel surfaces
      for (let w = 0; w < 4; w++) {
        const p = kp.wheelWorld(w, this._wp || (this._wp = {}));
        const q = geom.query(p.x, p.z, k.cur.y, k.hint, k.wq[w]);
        const indoor = this.indoorTrack || (geom.indoor.length && geom.isIndoor(p.x, p.z));
        kp.setWheelSurface(w, q.surface, indoor ? 0 : wet);
      }
      kp.compound = k.compound;
      k.input = inp;
      kp.step(dt, inp);
      pushToBody(kp, k.body);
      k.pushed = { vx: kp.vx, vz: kp.vz };
    }
    // other players (moved by the network)
    for (const k of this.karts) if (k.isRemote && this.app.online) this.app.online.applyRemote(k, this);
    this.cw.step();
    // ---- after the step
    for (const k of this.karts) {
      if (!k.phys) continue;
      const kp = k.phys;
      pullFromBody(kp, k.body);
      const q = geom.query(kp.x, kp.z, k.cur.y, k.hint, k.q);
      kp.y = q.y;
      k.body.setTranslation({ x: kp.x, y: q.y, z: kp.z }, false);
      k.prev.x = k.cur.x; k.prev.y = k.cur.y; k.prev.z = k.cur.z; k.prev.yaw = k.cur.yaw;
      k.cur.x = kp.x; k.cur.y = q.y; k.cur.z = kp.z; k.cur.yaw = kp.yaw;
      k.inPit = !!q.inPit;
      // impacts (how much the contact changed the velocity we asked for)
      const dvx = kp.vx - k.pushed.vx, dvz = kp.vz - k.pushed.vz;
      const dv = Math.hypot(dvx, dvz);
      if (dv > 1.2) { k.impact = Math.max(k.impact, dv); if (k.isPlayer) this.emit('impact', dv); }
      k.impact *= 0.9;
      // surfaces under the kart, track limits
      let offCount = 0, rumble = 0, slide = 0;
      for (let w = 0; w < 4; w++) {
        const s = k.wq[w].surface;
        if (!k.wq[w].onTrack) offCount++;
        rumble = Math.max(rumble, (SURFACES[s] || SURFACES.asphalt).rumble * Math.min(1, kp.speed / 8));
        slide = Math.max(slide, kp.w[w].skid);
      }
      k.rumble = rumble; k.slide = slide;
      k.surface = k.wq[2].surface;
      const wasOff = k.off;
      k.off = offCount === 4;
      if (k.isPlayer && k.off && !wasOff && racing) this.emit('offtrack');
      if (k.ghostT > 0) {
        k.ghostT -= dt;
        if (k.ghostT <= 0) { k.col.setCollisionGroups(GROUPS.kart); k.visual.setGhost(false); }
      }
      // pit service
      this.pitService(k, dt);
      // timing
      if (racing && !k.finished) {
        k.timer.update(q.s, this.t, k.off);
        for (const ev of k.timer.takeEvents()) this.onTimingEvent(k, ev);
      } else if (racing && k.finished) {
        k.timer.update(q.s, this.t, k.off); k.timer.takeEvents();
      }
      if (k.isPlayer && this.ghostRec && k.timer.lapStart !== null) this.ghostRec.record(this.t - k.timer.lapStart, { x: kp.x, y: q.y, z: kp.z, yaw: kp.yaw, steer: kp.steer });
    }
    if (this.app.online) this.app.online.afterStep(this, dt);
    // ---- race order and finish
    if (this.isRace) this.updateOrder();
  }

  gripFactor(k, wet) {
    const dry = compoundGrip(k.compound, this.indoorTrack ? 'resin' : 'asphalt', 0);
    const now = compoundGrip(k.compound, this.indoorTrack ? 'resin' : 'asphalt', this.indoorTrack ? 0 : wet);
    return now / dry * (compoundGrip(k.compound, 'asphalt', 0) / compoundGrip(KARTS[this.cfg.kart].compounds.dry, 'asphalt', 0));
  }

  /** After the weather changes, AI karts with the wrong tyres plan a stop. */
  planPits() {
    const def = KARTS[this.cfg.kart];
    if (!def.compounds.wet || !this.layout.pit) return;
    const wantWet = this.weather.target > 0.2;
    for (const k of this.karts) {
      if (!k.ai) continue;
      const hasWet = k.compound === def.compounds.wet;
      if (wantWet !== hasWet) k.ai.pitPlan = true;
    }
  }

  pitService(k, dt) {
    const L = this.layout;
    if (!L.pit || !k.inPit) { if (!k.inPit) k.serviced = false; return; }
    const def = k.phys.def;
    if (k.servicing > 0) {
      k.servicing -= dt;
      if (k.servicing <= 0) {
        k.servicing = 0;
        k.serviced = true;
        k.pitStops++;
        const wantWet = this.weather.wetness > 0.35 || this.weather.target > 0.2;
        const next = def.compounds.wet && wantWet ? def.compounds.wet : def.compounds.dry;
        k.compound = next;
        if (k.isPlayer) this.flash('Fresh ' + COMPOUND_NAMES[next] + ' fitted - go!', 2.5, 'good');
      }
      return;
    }
    if (k.serviced || Math.abs(k.phys.u) > 0.6) return;
    const boxes = L.pit.boxes;
    const mine = boxes[k.slot % boxes.length];
    const candidates = k.isPlayer ? boxes : [mine];
    for (const b of candidates) {
      if (Math.hypot(b[0] - k.phys.x, b[2] - k.phys.z) < 2.4) {
        if (!def.compounds.wet) { if (k.isPlayer && !k.toldNoTyres) { k.toldNoTyres = true; this.flash('Indoor karts have one type of tyre: nothing to change here.', 3); } return; }
        k.servicing = 4.2 + Math.random() * 0.8;
        if (k.isPlayer) this.flash('Tyre change...', 4);
        return;
      }
    }
  }

  onTimingEvent(k, ev) {
    const cfg = this.cfg;
    if (ev.type === 'lap') {
      k.laps = ev.lap;
      if (k.isPlayer) {
        this.emit('lap', ev);
        if (cfg.mode === 'timetrial' && this.ghostRec) {
          if (ev.valid && ev.best) {
            saveGhost(cfg.track, cfg.kart, ev.ms, this.ghostRec.samples, k.timer.bestTrace);
            this.ghost = new GhostPlayer({ s: this.ghostRec.samples.slice(), ms: ev.ms });
            if (!this.ghostVisual) {
              KartVisual.create(cfg.kart, (cfg.colour + 4) % 8, 0).then((v) => { this.ghostVisual = v; v.setGhost(true, 0.32); this.scene.add(v.group); });
            }
          }
          this.ghostRec.reset();
        }
        this.app.records && this.app.records.lap(cfg.track, cfg.kart, ev, cfg.mode);
      }
      if (this.isRace && !k.finished) {
        if (k.laps >= cfg.laps || this.leaderFinishedAt !== null) this.finishKart(k);
        else if (k.laps === cfg.laps - 1 && k.isPlayer) this.flash('Final lap!', 2, 'warn');
      }
    }
    if (ev.type === 'sector' && k.isPlayer) this.emit('sector', ev);
  }

  finishKart(k) {
    k.finished = true;
    k.finishTime = this.t;
    if (this.leaderFinishedAt === null) { this.leaderFinishedAt = this.t; this.emit('chequered', k); }
    if (k.isPlayer) {
      this.emit('finish', k);
      this.phase = 'finished';
      this.finishClock = this.clock;
    }
  }

  updateOrder() {
    const ks = this.karts.slice();
    ks.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return (b.laps - a.laps) || (a.finishTime - b.finishTime);
      return (b.timer.progress || 0) - (a.timer.progress || 0);
    });
    ks.forEach((k, i) => { k.pos = i + 1; });
    this.order = ks;
    // everyone gets 45 s after the winner, then the results are final
    if (this.cfg.mode === 'online') return;      // the server decides when an online race is over
    if (this.leaderFinishedAt !== null && this.t - this.leaderFinishedAt > 45000 && !this.closed) {
      this.closed = true;
      for (const k of ks) if (!k.finished) { k.finished = true; k.finishTime = null; k.dnf = true; }
    }
    if (this.phase === 'finished' && !this.results && (this.clock - this.finishClock > 4 || ks.every((k) => k.finished))) this.makeResults();
  }

  makeResults() {
    const best = (k) => k.timer.bestLap;
    const ordered = this.order.slice();
    // karts still running are placed by where they are now
    this.results = ordered.map((k, i) => ({
      pos: i + 1, id: k.id, name: k.name, colour: k.colour, number: k.number, isPlayer: k.isPlayer,
      laps: k.laps, time: k.finishTime, best: best(k), gap: null, dnf: !!k.dnf, stops: k.pitStops,
    }));
    const win = this.results[0];
    for (const r of this.results) {
      if (r === win || r.time == null || win.time == null) continue;
      r.gap = r.laps < win.laps ? (win.laps - r.laps) + ' lap' + (win.laps - r.laps > 1 ? 's' : '') : r.time - win.time;
    }
    this.emit('results', this.results);
  }

  /** Give up / end the session now (Time Trial and Practice end from the pause menu). */
  endNow() {
    if (!this.results) {
      this.order = this.order || this.karts.slice();
      if (!this.isRace) { this.results = [{ pos: 1, id: 'me', name: this.player.name, isPlayer: true, laps: this.player.laps, best: this.player.timer.bestLap, lapList: this.player.timer.laps }]; this.emit('results', this.results); }
      else this.makeResults();
    }
  }

  // ------------------------------------------------------------------ drawing
  updateVisuals(dt) {
    const a = this.alpha;
    const camPos = this.cameras.camera.position;
    for (const k of this.karts) {
      let s;
      if (k.phys) {
        const kp = k.phys;
        let dy = k.cur.yaw - k.prev.yaw; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
        s = this._vs || (this._vs = {});
        s.x = lerp(k.prev.x, k.cur.x, a); s.y = lerp(k.prev.y, k.cur.y, a); s.z = lerp(k.prev.z, k.cur.z, a); s.yaw = k.prev.yaw + dy * a;
        s.steer = kp.steer; s.spinF = kp.w[0].spinRate; s.spinR = kp.omega; s.ax = kp.ax; s.ay = kp.ay; s.rumble = k.rumble;
        s.lift = this._lift || (this._lift = [0, 0, 0, 0]);
        for (let w = 0; w < 4; w++) s.lift[w] = kp.w[w].lift;
      } else {
        s = k.netState;
        if (!s) continue;
      }
      const near = k.isPlayer || (Math.hypot(s.x - camPos.x, s.z - camPos.z) < 14);
      k.visual.update(dt, s, camPos, near);
      if (k.phys) this.effects.kart(k, dt, this.weather.wetness, this.indoorTrack || (this.geom.indoor.length && this.geom.isIndoor(s.x, s.z)));
    }
    if (this.ghost && this.ghostVisual) {
      const p = this.player;
      const lapMs = p.timer.current(this.t);
      if (lapMs !== null) {
        const g = this.ghost.sample(lapMs, this._gs || (this._gs = {}));
        g.spinF = g.speed / 0.146; g.spinR = g.speed / 0.155;
        this.ghostVisual.group.visible = true;
        this.ghostVisual.update(dt, g, camPos, false);
      } else this.ghostVisual.group.visible = false;
    }
    // sun shadow follows the player
    const p = this.player || this.karts[0];
    if (p) {
      const pos = p.visual.group.position;
      const d = this.track.sunDir;
      this.sun.position.set(pos.x + d.x * 40, pos.y + d.y * 40, pos.z + d.z * 40);
      this.sun.target.position.copy(pos);
      this.fill.target.position.copy(pos);
      this.fill.position.set(pos.x + 3, pos.y + 12, pos.z + 2);
      // hybrid track: the sun fades out inside the hall
      if (this.geom.indoor.length && !this.indoorTrack) {
        const inside = this.geom.isIndoor(pos.x, pos.z) ? 1 : 0;
        this.indoorBlend = lerp(this.indoorBlend || 0, inside, 1 - Math.exp(-dt * 2.5));
        this.sun.intensity = (this.track.env.sunIntensity || 3.2) * (1 - this.indoorBlend * 0.9);
        this.fill.intensity = 1.4 * this.indoorBlend;
      }
    }
    this.effects.update(dt, this.cameras.camera, this.weather, this.player);
    this.track.update(camPos);
    this.cameras.update(dt);
  }

  render() {
    const r = this.app.renderer;
    r.speedBlur = this.player ? clamp((this.player.phys ? this.player.phys.speed : 0) / 30, 0, 1) * 0.55 : 0;
    r.render(this.scene, this.cameras.camera);
    if (this.cameras.mirrorOn()) {
      const w = Math.round(r.w * 0.26), h = Math.round(w * 0.22);
      this.cameras.renderMirror(r, Math.round((r.w - w) / 2), r.h - h - 12, w, h);
    }
  }

  dispose() {
    for (const k of this.karts) k.visual.dispose();
    if (this.ghostVisual) this.ghostVisual.dispose();
    this.effects.dispose();
    this.track.dispose();
    this.cw.dispose();
    this.scene.clear();
  }
}
