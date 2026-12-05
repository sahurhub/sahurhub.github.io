// SLIP STREAM - the track screen: drive your design round Slip Stream Park (stage 5) with keyboard, gamepad, mouse or
// wheel, let the test driver drive it, or watch two designs side by side (Compare). The car's grip, drag and
// downforce come from the wind tunnel numbers (physics/setup.js); the physics runs at a fixed 120 steps a second.
// Laps, sectors, track limits, the pit lane, the walls, and a ghost of your best lap. Opened from the garage; it
// borrows the garage's renderer, design, paint and sliders, like the wind tunnel.
import * as THREE from 'three';
import { loadGLB } from '../assets.js';
import { assembleCar } from '../car/assemble.js';
import { bodyPaintMaterial } from '../car/paint.js';
import { sanitize, templateSpec, TEMPLATE_NAMES } from '../car/spec.js';
import { TYRE_R, TYRE_W_F, TYRE_W_R, WHEELBASE } from '../car/regs.js';
import { carSetup } from '../physics/setup.js';
import { CarPhysics, slipstream, STEP, CHASSIS, ENGINE, GRAV } from '../physics/car.js';
import { TestDriver } from '../physics/bot.js';
import { Walls } from '../physics/walls.js';
import { pitZone } from '../track/park.js';
import { buildCircuit, GFX } from './circuit.js';
import { LapRecorder, saveGhost, loadGhost, clearGhost, ghostPose, lapDelta } from './ghost.js';
import { Controls, PadSetup } from './controls.js';
import { QKEY, qualityPick, qualityFor } from '../quality.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v) => Math.round(v).toLocaleString('en-GB');
const D2R = Math.PI / 180;
const AKEY = 'slipstream.assists';
const CAMS = [['chase', 'Chase'], ['cockpit', 'Cockpit'], ['tv', 'TV']];
const MODES = [['drive', 'Drive'], ['test', 'Test driver'], ['compare', 'Compare']];

// lap time as 1:23.456 (or 23.456)
export function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '-:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(3);
}

export class DriveScreen {
  static async create(garage, ui) {
    const root = await loadGLB('scenery.glb');
    return new DriveScreen(garage, root, ui);
  }

  constructor(garage, root, ui) {
    this.g = garage;
    this.renderer = garage.renderer;
    this.isOpen = false;
    this.qPick = qualityPick();
    this.qName = qualityFor(this.qPick);
    this.track = buildCircuit(root, this.qName);
    this.scene = this.track.scene;
    this.line = this.track.line;
    this.layout = this.track.layout;
    this.def = this.layout.def;
    this.plan = this.track.plan;
    this.walls = new Walls(this.line, this.plan);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 4000);
    this.ghostOn = localStorage.getItem('slipstream.ghostOn') !== '0';
    this.slow = 0;
    this.camName = localStorage.getItem('slipstream.driveCam') || 'chase';
    this.mode = garage.startMode || 'drive';
    this.cars = [];
    this.follow = 0;
    this.paused = false;
    this.assist = { auto: true, tc: true, abs: true, steer: true };
    try { Object.assign(this.assist, JSON.parse(localStorage.getItem(AKEY) || '{}')); } catch (e) { /* defaults */ }
    this.slipOn = true;
    this.compareKeys = ['this', 'tpl:downforce'];
    this.paceKey = 'tpl:balanced';
    this.buildDom();
    this.view = $('driveView');
    this.controls = new Controls(this.view);
    this.controls.onKey = (e) => this.key(e);
    this.buildSparks();
    this.buildUI(ui);
    new ResizeObserver(() => { if (this.isOpen) this.resize(); }).observe(this.view);
    this.acc = 0;
    this.hudT = 0;
    window.SS_DRIVE = this;   // for tests: SS_DRIVE.advance(seconds), SS_DRIVE.state()
  }

  // ------------------------------------------------------------------ open / close
  open() {
    this.isOpen = true;
    $('stage').hidden = true; $('side').hidden = true;
    $('drive').hidden = false; $('driveSide').hidden = false;
    $('crumb').textContent = this.layout.name;
    const b = $('trackBtn');
    b.textContent = 'Back to garage'; b.title = 'Back to the garage'; b.classList.add('on');
    $('tunnelBtn').disabled = true;
    this.view.prepend(this.renderer.domElement);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyQuality(this.qName);
    this.g.controls.enabled = false;
    this.controls.active = true;
    this.resize();
    this.last = performance.now();
    this.fpsN = 0; this.fpsT = this.last; this.openT = this.last;
    this.setMode(this.mode, true);
    this.showPause(false);
  }
  close() {
    this.isOpen = false;
    this.controls.active = false;
    this.paused = false;
    $('drive').hidden = true; $('driveSide').hidden = true;
    $('stage').hidden = false; $('side').hidden = false;
    $('crumb').textContent = 'Garage';
    const b = $('trackBtn');
    b.textContent = 'Go on track'; b.title = 'Drive the car on the track'; b.classList.remove('on');
    $('tunnelBtn').disabled = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    $('view3d').prepend(this.renderer.domElement);
    this.g.controls.enabled = true;
    this.g.needBuild = true;
    this.g.resize3d();
    this.g.board.resize(); this.g.paintBoard.resize();
  }

  resize() {
    const r = this.view.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // small windows (a Chromebook, a split screen): smaller readouts
    this.view.classList.toggle('compact', w < 1000);
    this.view.classList.toggle('tiny', w < 720);
  }

  // graphics quality: resolution, shadows, trees and how far you can see (never how the car drives)
  applyQuality(name) {
    this.qName = GFX[name] ? name : 'high';
    const q = this.track.setQuality(this.qName);
    this.renderer.setPixelRatio(q.pixel < 1 ? q.pixel : Math.min(window.devicePixelRatio || 1, q.pixel));
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.camera.far = q.fog[1] + 300;
    this.camera.updateProjectionMatrix();
    for (const c of this.cars) if (c.mesh) c.mesh.traverse(o => { if (o.isMesh) o.castShadow = q.shadows && !c.ghost; });
    if (this.isOpen) this.resize();
  }
  setQualityPick(pick) {
    this.qPick = pick;
    localStorage.setItem(QKEY, pick);
    this.slow = 0;
    this.applyQuality(qualityFor(pick));
  }

  // ------------------------------------------------------------------ cars
  // a design to drive: key 'this' (the garage's design), 'slot:<id>' or 'tpl:<name>'
  specFor(key) {
    if (key === 'this') return this.g.spec;
    if (key.startsWith('slot:')) { const s = this.g.store.slots.find(x => x.id === key.slice(5)); return s ? sanitize(s.spec) : this.g.spec; }
    return sanitize(templateSpec(key.slice(4)));
  }
  nameFor(key) {
    if (key === 'this') return this.g.spec.name;
    return this.specFor(key).name;
  }
  // wait for the wind tunnel to have measured this design (a few seconds for a new body shape)
  measure(spec) {
    const svc = this.g.aero;
    return new Promise((res) => {
      let off = null;
      const check = () => { const r = svc.simFor(spec); if (r) { if (off) off(); res(r); return true; } return false; };
      if (check()) return;
      off = svc.onUpdate(() => { if (!check()) { const st = svc.status(spec); this.flash(`Measuring ${spec.name} in the wind tunnel ${Math.round((st.progress || 0) * 100)}%`); if (!svc.job) svc.request(spec, 0); } });
      svc.request(spec, 0);
    });
  }

  // one car on the track. opts: { key, bot, ghost, color, margin }
  async makeCar(opts) {
    const spec = opts.key === 'this' ? this.g.spec : this.specFor(opts.key);
    const sim = await this.measure(spec);
    const setup = carSetup(spec, sim);
    const phys = new CarPhysics(setup);
    const c = { key: opts.key, name: spec.name, spec, setup, phys, ghost: !!opts.ghost, color: opts.color || spec.color,
      bot: opts.bot ? new TestDriver(this.line, setup, { margin: opts.margin || 0.93 }) : null, mine: opts.key === 'this' };
    this.applyAssists(c);
    this.buildMesh(c);
    this.resetTiming(c);
    return c;
  }
  applyAssists(c) {
    const p = c.phys;
    if (c.bot) { p.auto = true; p.tc = true; p.abs = true; return; }
    p.auto = this.assist.auto; p.tc = this.assist.tc; p.abs = this.assist.abs;
  }
  buildMesh(c) {
    const old = c.mesh;
    let paint;
    if (c.mine) { this.g.paint.color.set(c.spec.color); paint = this.g.paint; }
    else paint = c.paint || (c.paint = bodyPaintMaterial(c.spec.color));
    let mesh;
    try { mesh = assembleCar(this.g.lib, c.spec, { paint }); } catch (e) { console.error(e); return; }
    c.ghostMats = [];
    mesh.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = !c.ghost;
      if (c.ghost) {
        const fix = (m) => { const g = m.clone(); g.transparent = true; g.opacity = 0.42; g.depthWrite = false; c.ghostMats.push(g); return g; };
        o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
      }
    });
    c.mesh = mesh;
    this.scene.add(mesh);
    if (old) this.disposeMesh(old, c.oldGhostMats);
    c.oldGhostMats = c.ghostMats;
  }
  disposeMesh(mesh, ghostMats) {
    this.scene.remove(mesh);
    mesh.userData.dispose();
    if (ghostMats) for (const m of ghostMats) m.dispose();
  }
  removeCars() {
    for (const c of this.cars) {
      if (c.mesh) this.disposeMesh(c.mesh, c.ghostMats);
      if (c.paint && !c.mine) c.paint.dispose();
    }
    this.cars = [];
  }
  resetTiming(c) {
    c.lap = { start: null, sec: [], invalid: false, top: 0, hairpin: 999, sweeper: 999 };
    c.last = null; c.best = null; c.laps = [];
    c.s = null; c.dist = 0; c.lapN = 0; c.sectorBest = [null, null, null];
    c.toggles = []; c.wasStalled = false;
    c.rec = c.bot ? null : new LapRecorder();
    c.hitV = 0;
  }
  // put a car on the line at distance s (rolling at its planned speed when it has a test driver), side metres to
  // the left of the centre line (negative = right)
  place(c, s, speed = 0, side = 0) {
    const P = this.line.at(s);
    const X = P.X - Math.sin(P.h) * side, Y = P.Y + Math.cos(P.h) * side;
    if (c.bot && speed === 'plan') speed = c.bot.planAt(s);
    if (speed === 'plan') speed = 0;
    c.phys.reset(X, Y, P.h, speed);
    c.prev = null;
    c.s = s; c.hint = -1;
    c.wallSt = { hint: -1, pitSide: -side > this.def.halfWidth + this.def.pit.wall + 0.3 };
    if (c.bot) c.bot.i = -1;
    c.lap.start = null;
    if (c.rec) c.rec.reset(null);
  }
  // your car in front of your garage, facing down the pit lane
  toPits(c) {
    const P = this.def.pit;
    this.place(c, P.box, 0, -(this.def.halfWidth + 14));
    c.inPitLane = true;
  }

  // ------------------------------------------------------------------ modes
  async setMode(mode, fresh = false) {
    if (this.busy) return;
    this.busy = true;
    this.mode = mode;
    for (const b of this.modeBtns) b.classList.toggle('on', b.dataset.mode === mode);
    this.compareBox.hidden = mode !== 'compare';
    this.paceBox.hidden = mode !== 'drive';
    this.removeCars();
    this.removeGhost();
    this.pace = null;
    this.spark.life.fill(0);
    const start = this.def.sfLine - 260;
    try {
      if (mode === 'drive') {
        const me = await this.makeCar({ key: 'this' });
        this.cars = [me];
        this.toPits(me);
        this.loadBest();
        if (this.paceOn) await this.addPace();
      } else if (mode === 'test') {
        const me = await this.makeCar({ key: 'this', bot: true });
        this.cars = [me];
        this.place(me, start, 'plan');
      } else {
        const [a, b] = this.compareKeys;
        const A = await this.makeCar({ key: a, bot: true });
        const B = await this.makeCar({ key: b, bot: true, ghost: true });
        this.cars = [A, B];
        this.place(A, start, 'plan');
        this.place(B, start, 'plan');
      }
    } catch (e) {
      console.error(e);
      this.flash('Could not start: ' + (e && e.message || e), 6);
    }
    this.follow = 0;
    this.camInit = true;
    this.acc = 0;
    this.busy = false;
    this.showCamBtns();
    this.describeMode();
  }
  describeMode() {
    const t = {
      drive: 'You drive, starting in your pit box (80 km/h in the pit lane). The first lap is an out lap; timing starts at the line. Arrow keys or WASD, a gamepad, the mouse (switch it on in the menu) or a wheel. Esc for the menu.',
      test: 'The test driver drives your car as fast as it can manage, lap after lap. Change the wings or ride height on the right and watch the lap times.',
      compare: 'Two test drivers on the same track at the same time, each in a different car. The see-through car can\'t be hit.',
    };
    this.modeNote.textContent = t[this.mode];
  }
  async addPace() {
    const me = this.cars.find(c => !c.bot);
    if (!me) return;
    const P = await this.makeCar({ key: this.paceKey, bot: true, ghost: true, margin: 0.9 });
    const s = this.line.wrapS((me.s || this.def.sfLine) + 60);
    this.place(P, s, Math.max(me.phys.V, 0) > 5 ? Math.max(me.phys.V, P.bot.planAt(s) * 0.8) : 0);
    if (me.phys.V < 5) this.place(P, s, 'plan');
    P.pace = true;
    this.cars.push(P);
    this.pace = P;
  }
  removePace() {
    if (!this.pace) return;
    const P = this.pace;
    if (P.mesh) this.disposeMesh(P.mesh, P.ghostMats);
    if (P.paint) P.paint.dispose();
    this.cars = this.cars.filter(c => c !== P);
    this.pace = null;
  }

  // ------------------------------------------------------------------ your best lap and its ghost
  slotId() { return this.g.store.current || 'none'; }
  loadBest() {
    this.bestLap = loadGhost(this.def.id, this.slotId());
    this.buildGhost();
  }
  buildGhost() {
    this.removeGhost();
    if (!this.bestLap || !this.ghostOn || this.mode !== 'drive') return;
    this.ghostCar = { spec: this.g.spec, ghost: true, mine: false, color: '#9fd8ff' };
    this.buildMesh(this.ghostCar);
    if (this.ghostCar.mesh) this.ghostCar.mesh.visible = false;
  }
  removeGhost() {
    const G = this.ghostCar;
    if (!G) return;
    if (G.mesh) this.disposeMesh(G.mesh, G.ghostMats);
    if (G.paint) G.paint.dispose();
    this.ghostCar = null;
  }
  toggleGhost() {
    this.ghostOn = !this.ghostOn;
    localStorage.setItem('slipstream.ghostOn', this.ghostOn ? '1' : '0');
    this.buildGhost();
    this.flash(this.ghostOn ? (this.bestLap ? 'Ghost on: race your best lap' : 'Ghost on: it appears once you have a lap that counts') : 'Ghost off');
  }
  // a lap that counted: keep it if it is your best ever with this design
  lapDone(c, rec) {
    if (!c.mine || c.bot || rec.invalid || !c.rec) return false;
    if (this.bestLap && this.bestLap.time <= rec.time) return false;
    const lap = c.rec.finish(rec.time, rec.sec);
    this.bestLap = lap;
    const ok = saveGhost(this.def.id, this.slotId(), lap);
    if (this.isOpen) this.flash(`New personal best ${fmtTime(rec.time)}${ok ? '' : ' (could not save it: the browser storage is full)'}`, 4);
    if (!this.ghostCar) this.buildGhost();
    return true;
  }
  poseGhost(a) {
    const G = this.ghostCar, me = this.cars[0];
    if (!G || !G.mesh) return;
    let pose = null;
    if (me && !me.bot && me.lap.start !== null && this.bestLap) pose = ghostPose(this.bestLap, me.phys.time - STEP * (1 - a) - me.lap.start, this.ghostPose || (this.ghostPose = {}));
    // fade the ghost out as it gets close to your car, so it never fills the screen (cockpit view especially)
    const op = pose ? 0.42 * clamp((Math.hypot(pose.X - me.phys.X, pose.Y - me.phys.Y) - 3) / 9, 0, 1) : 0;
    G.mesh.visible = op > 0.01;
    if (!G.mesh.visible) return;
    if (G.op !== op) { for (const mt of G.ghostMats) mt.opacity = op; G.op = op; }
    const m = G.mesh, b = this.cars[0].setup.b;
    m.position.set(pose.X - b * Math.cos(pose.psi), 0, -(pose.Y - b * Math.sin(pose.psi)));
    m.rotation.y = pose.psi;
    const sp = m.userData.sprung;
    sp.position.y = pose.hR;
    sp.rotation.z = Math.asin(clamp((pose.hF - pose.hR) / WHEELBASE, -0.2, 0.2));
    for (const w of m.userData.wheels) {
      if (w.front) w.g.rotation.y = pose.delta;
      w.g.rotation.z -= pose.u * (this.lastDt || 0) / TYRE_R;
    }
  }

  // the design changed (a slider here, undo, or the garage)
  specChanged() {
    if (!this.isOpen) return;
    clearTimeout(this.specT);
    this.specT = setTimeout(() => this.applySpec(), 120);
  }
  applySpec() {
    const spec = this.g.spec, sim = this.g.aero.simFor(spec);
    for (const c of this.cars) {
      if (!c.mine) continue;
      c.spec = spec; c.name = spec.name;
      if (sim) {
        c.setup = carSetup(spec, sim);
        c.phys.setSetup(c.setup);
        if (c.bot) c.bot.setSetup(c.setup);
      }
      this.buildMesh(c);
    }
    this.updatePanel(true);
  }

  // ------------------------------------------------------------------ keys
  key(e) {
    if (!$('dialog').hidden) return false;
    if (e.code === 'Escape') { this.showPause(!this.paused); return true; }
    if (e.repeat) return false;
    if (e.code === 'KeyC') { this.nextCam(); return true; }
    if (e.code === 'KeyR' && !this.paused) { this.resetCar(); return true; }
    if (e.code === 'KeyV' && this.cars.length > 1) { this.follow = (this.follow + 1) % this.cars.length; this.camInit = true; this.showCamBtns(); return true; }
    if (e.code === 'KeyH') { this.togglePanel(); return true; }
    if (e.code === 'KeyP' && this.mode === 'drive') { this.togglePace(); return true; }
    if (e.code === 'KeyG' && this.mode === 'drive') { this.toggleGhost(); return true; }
    if (e.code === 'KeyB' && this.mode === 'drive' && !this.paused) { this.backToPits(); return true; }
    return false;
  }
  backToPits() {
    const me = this.cars.find(c => !c.bot);
    if (!me) return;
    this.toPits(me);
    this.camInit = true;
    this.flash('Back in your pit box');
  }
  nextCam() {
    const i = CAMS.findIndex(c => c[0] === this.camName);
    this.setCam(CAMS[(i + 1) % CAMS.length][0]);
  }
  setCam(name) {
    this.camName = name;
    localStorage.setItem('slipstream.driveCam', name);
    this.camInit = true;
    this.showCamBtns();
  }
  resetCar() {
    const c = this.cars[this.follow] || this.cars[0];
    if (!c) return;
    const n = this.line.nearest(c.phys.X, c.phys.Y, c.hint);
    const keepLap = c.lap.start;
    this.place(c, n.s, c.bot ? 'plan' : 0);
    c.lap.start = keepLap;
    c.lap.invalid = true;
    this.flash('Car reset: this lap does not count');
  }
  togglePanel() {
    const app = $('app');
    app.classList.toggle('drivewide');
    $('driveSide').hidden = app.classList.contains('drivewide') || !this.isOpen;
    this.resize();
  }
  async togglePace() {
    if (this.busy) return;
    this.paceOn = !this.paceOn;
    this.paceBtn.classList.toggle('on', this.paceOn);
    this.paceBtn.textContent = this.paceOn ? 'Pace car on' : 'Pace car off';
    if (this.paceOn) { this.busy = true; await this.addPace(); this.busy = false; } else this.removePace();
  }

  // ------------------------------------------------------------------ every frame
  frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.busy && !this.paused) this.simulate(dt);
    this.render(dt);
    this.fpsN++;
    if (now - this.fpsT > 1000) {
      const i = this.renderer.info.render;
      this.fps = Math.round(this.fpsN * 1000 / (now - this.fpsT));
      $('dStats').textContent = `${this.fps} fps  |  ${GFX[this.qName].label}${this.qPick === 'auto' ? ' (auto)' : ''}  |  ${i.calls} draw calls`;
      this.fpsN = 0; this.fpsT = now;
      // Auto quality: step down when the computer can't keep up for a few seconds (not in the first seconds,
      // while the graphics are still being prepared, and not while paused or in a hidden tab)
      if (this.qPick === 'auto' && !this.paused && !this.busy && now - this.openT > 6000 && document.visibilityState === 'visible' && this.fps > 3 && this.fps < 40) {
        if (++this.slow >= 4) {
          this.slow = 0;
          const down = { high: 'medium', medium: 'low' }[this.qName];
          if (down) { this.applyQuality(down); this.flash(`Graphics turned down to ${GFX[down].label} to keep it smooth`, 3); }
        }
      } else this.slow = 0;
    }
  }

  // run the physics for dt seconds of real time in fixed steps
  simulate(dt) {
    const inp = this.testInput || this.controls.read(dt);
    this.inp = inp;
    this.acc = Math.min(this.acc + dt, 0.25);
    let first = true;
    while (this.acc >= STEP) {
      this.stepAll(inp, first);
      first = false;
      this.acc -= STEP;
    }
  }
  // tests and screenshots: run this many seconds of the physics straight away (no drawing in between)
  advance(seconds) {
    const n = Math.round(seconds / STEP);
    const inp = this.testInput || this.controls.read(STEP);
    for (let i = 0; i < n; i++) this.stepAll(inp, i === 0);
    this.acc = 0;
    this.render(STEP);
    return this.state();
  }

  stepAll(inp, first) {
    for (const c of this.cars) {
      const p = c.phys;
      c.prev = c.prev || {};
      Object.assign(c.prev, { X: p.X, Y: p.Y, psi: p.psi, hR: p.hR, hF: p.hF });
      let u;
      if (c.bot) u = c.bot.drive(p);
      else {
        let steer;
        if (inp.raw) steer = inp.steer * CHASSIS.lock;
        else {
          steer = inp.steer * p.usefulLock(p.V);
          if (this.assist.steer) steer = p.steerHelp(steer);
        }
        u = { steer, throttle: inp.throttle, brake: inp.brake, up: first && inp.up, down: first && inp.down };
        // pit lane speed limit: the limiter holds the car at 80 km/h (and slows it down if it comes in faster)
        if (c.inPitLane) {
          const lim = this.def.pit.limit;
          if (p.V > lim + 0.3) { u.throttle = 0; u.brake = Math.max(u.brake, clamp((p.V - lim) * 0.12, 0.05, 0.8)); }
          else u.throttle = Math.min(u.throttle, clamp((lim - p.V) * 0.6, 0, 1));
          c.limiter = true;
        } else c.limiter = false;
      }
      // slipstream from the other cars (not between the two cars of a comparison: that would not be fair)
      u.slip = this.slipOn && this.mode !== 'compare' ? slipstream(p, this.cars.filter(o => o !== c).map(o => o.phys)) : 0;
      p.step(u);
      // the barriers (see-through cars too, so they stay on the track)
      const hit = this.walls.collide(p, c.wallSt || (c.wallSt = { hint: -1, pitSide: false }));
      if (hit > 0.5) {
        c.hitV = Math.max(c.hitV, hit);
        if (!c.ghost && hit > 2) {
          const cs = Math.cos(p.psi), sn = Math.sin(p.psi);
          for (let k = 0; k < Math.min(12, 2 + hit); k++) this.emitSpark(p.X + cs * (Math.random() - 0.3) * 4, p.Y + sn * (Math.random() - 0.3) * 4, p, cs, sn);
        }
        if (hit > 6 && c === this.cars[this.follow] && !c.bot && p.time - (c.hitT || -9) > 2) this.flash('Into the wall');
        c.hitT = p.time;
      }
      c.u = u;
      this.timing(c);
      if (c.rec && c.lap.start !== null) c.rec.add(p, c.dist);
    }
  }

  // laps, sectors, speed traps, track limits and the porpoising detector for one car (every physics step)
  timing(c) {
    const p = c.phys, L = this.line.length;
    const n = this.line.nearest(p.X, p.Y, c.hint);
    c.hint = n.i;
    const prevS = c.s === null ? n.s : c.s;
    let ds = n.s - prevS;
    if (ds < -L / 2) ds += L;
    if (ds > L / 2) ds -= L;
    c.dist += ds;
    c.s = n.s; c.off = n.off;
    const crossed = (mark) => prevS < mark && n.s >= mark && n.s - mark < 60;
    const tAt = (mark) => p.time - (n.s - mark) / Math.max(p.V, 1);
    const lap = c.lap;
    const Z = this.layout.zones;
    if (lap.start !== null) {
      if (n.s < Z.trap[1]) lap.top = Math.max(lap.top, p.V * 3.6);
      if (n.s > Z.hairpin[0] && n.s < Z.hairpin[1]) lap.hairpin = Math.min(lap.hairpin, p.V * 3.6);
      if (n.s > Z.sweeper[0] && n.s < Z.sweeper[1]) lap.sweeper = Math.min(lap.sweeper, p.V * 3.6);
    }
    // sectors 2 and 3
    const secs = this.layout.sectors;
    for (let k = 1; k < 3; k++) {
      if (crossed(secs[k]) && lap.start !== null && lap.sec.length === k - 1) lap.sec.push(tAt(secs[k]) - lap.start);
    }
    // the pit lane: the speed limit applies behind the pit wall; driving in from the entry road ends a lap
    const pz = pitZone(this.def, n.s, n.off);
    c.inPitLane = pz.lane;
    const mineShown = c === this.cars[this.follow] && !c.bot && this.isOpen;
    if (pz.area && !c.bot && lap.start !== null) {
      lap.start = null;
      if (c.rec) c.rec.reset(null);
      if (mineShown) this.flash('Into the pit lane: this lap ends here', 3);
    }
    const sf = this.def.sfLine;
    if (crossed(sf) && !(pz.area && !c.bot)) {
      const t = tAt(sf);
      if (lap.start !== null) {
        const time = t - lap.start;
        const rec = { time, invalid: lap.invalid || !this.g.check.legal && c.mine, top: lap.top, hairpin: lap.hairpin, sweeper: lap.sweeper,
          sec: [...lap.sec, time] };
        c.last = rec;
        c.laps.unshift(rec);
        if (c.laps.length > 8) c.laps.pop();
        if (!rec.invalid && (!c.best || time < c.best.time)) c.best = rec;
        c.lapN++;
        const pb = this.lapDone(c, rec);
        if (this.isOpen && c === this.cars[this.follow] && !pb) this.flash(`Lap ${fmtTime(time)}${rec.invalid ? ' (does not count)' : c.best === rec ? ' (best today)' : ''}`, 3);
      }
      c.lap = { start: t, sec: [], invalid: false, top: 0, hairpin: 999, sweeper: 999 };
      if (c.rec) c.rec.reset(t, c.dist - (n.s - sf));
    }
    // track limits: all four tyres completely past the kerb (or past the track edge where there is no kerb).
    // Players only: the test driver's laps are measurements, and it sometimes runs a little wide in the hairpin.
    lap.maxOff = Math.max(lap.maxOff || 0, Math.abs(n.off));
    const hw = this.def.halfWidth;
    if (!c.bot && lap.start !== null && !lap.invalid && Math.abs(n.off) > hw - 1) {
      let out = 0;
      for (let i = 0; i < 4; i++) {
        const [x, y] = p.wheelPos(i);
        const w = this.line.nearest(x, y, n.i), k = this.line.idx(w.s);
        const lim = w.off > 0 ? this.plan.limL[k] : this.plan.limR[k];
        if (Math.abs(w.off) - (i < 2 ? TYRE_W_F : TYRE_W_R) / 2 > lim) out++;
      }
      if (out === 4) { lap.invalid = true; if (mineShown) this.flash('Track limits: this lap does not count', 3); }
    }
    // porpoising: the floor stalling and coming back again and again
    if (p.stalled !== c.wasStalled) { c.toggles.push(p.time); c.wasStalled = p.stalled; }
    while (c.toggles.length && c.toggles[0] < p.time - 1.5) c.toggles.shift();
  }

  // ------------------------------------------------------------------ drawing
  render(dt) {
    const a = clamp(this.acc / STEP, 0, 1);
    this.lastDt = dt;
    for (const c of this.cars) { this.poseCar(c, a, dt); c.hitV = (c.hitV || 0) * Math.exp(-dt * 6); }
    this.poseGhost(a);
    this.updateSparks(dt);
    this.updateCamera(dt);
    const f = this.cars[this.follow];
    if (f && f.mesh) this.track.follow(f.mesh.position.x, f.mesh.position.z);
    this.track.update(this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    this.hudT += dt;
    this.updateHud();
    if (this.hudT > 0.25) { this.hudT = 0; this.updatePanel(); }
  }

  poseCar(c, a, dt) {
    const p = c.phys, m = c.mesh;
    if (!m) return;
    const q = c.prev || p;
    const lerp = (x, y) => x + (y - x) * a;
    const X = lerp(q.X, p.X), Y = lerp(q.Y, p.Y), psi = lerp(q.psi, p.psi);
    const hR = lerp(q.hR, p.hR), hF = lerp(q.hF, p.hF);
    const b = c.setup.b;
    m.position.set(X - b * Math.cos(psi), 0, -(Y - b * Math.sin(psi)));
    m.rotation.y = psi;
    const sp = m.userData.sprung;
    sp.position.y = hR;
    sp.rotation.z = Math.asin(clamp((hF - hR) / WHEELBASE, -0.2, 0.2));
    const roll = clamp(-p.ayF * 0.0009, -0.02, 0.02);   // a little body roll, for the eye only
    sp.rotation.x = roll;
    for (const w of m.userData.wheels) {
      if (w.front) w.g.rotation.y = p.delta;
      w.g.rotation.z -= p.u * dt / TYRE_R;
    }
    // sparks from the plank or wing skid touching the ground
    if (p.contact > 0 && !c.ghost) {
      const cs = Math.cos(p.psi), sn = Math.sin(p.psi);
      const rx = p.X - b * cs, ry = p.Y - b * sn;
      c.setup.contacts.forEach((ct, i) => {
        const f = p.contactF[i];
        if (f <= 0) return;
        const n = Math.min(6, 1 + Math.floor(f / 1500));
        for (let k = 0; k < n; k++) this.emitSpark(rx + cs * ct.x, ry + sn * ct.x, p, cs, sn);
      });
    }
  }

  updateCamera(dt) {
    const f = this.cars[this.follow];
    if (!f || !f.mesh) return;
    const cam = this.camera, p = f.phys, m = f.mesh;
    if (this.camName === 'cockpit') {
      m.updateMatrixWorld(true);
      const sp = m.userData.sprung;
      // just in front of the driver's visor, under the halo (drawing frame)
      const eye = new THREE.Vector3(1.80, 0.70, 0).applyMatrix4(sp.matrixWorld);
      const ahead = new THREE.Vector3(14, 0.62, 0).applyMatrix4(sp.matrixWorld);
      cam.position.copy(eye);
      cam.up.set(0, 1, 0);
      cam.lookAt(ahead);
      cam.fov = 72;
    } else if (this.camName === 'tv') {
      const cams = this.track.tvCams;
      let pick = cams[cams.length - 1];
      for (const tc of cams) if (tc.s <= f.s) pick = tc;
      if (pick.s > f.s + 200) pick = cams[cams.length - 1];
      const tgt = new THREE.Vector3(m.position.x, 0.6, m.position.z);
      if (this.camInit || this.tvPick !== pick) { this.tvTgt = tgt.clone(); this.tvPick = pick; }
      this.tvTgt.lerp(tgt, 1 - Math.exp(-dt * 10));
      cam.position.copy(pick.pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tvTgt);
      const d = pick.pos.distanceTo(this.tvTgt);
      cam.fov = clamp(2 * Math.atan(6.5 / d) / D2R, 6, 60);
    } else {
      // chase: behind and above, following the direction of travel with a little lag
      const head = p.V > 2 ? Math.atan2(p.u * Math.sin(p.psi) + p.v * Math.cos(p.psi), p.u * Math.cos(p.psi) - p.v * Math.sin(p.psi)) : p.psi;
      const want = p.u < -0.5 ? p.psi : head;
      if (this.camInit || this.chaseYaw === undefined) this.chaseYaw = want;
      let dy = want - this.chaseYaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      this.chaseYaw += dy * (1 - Math.exp(-dt * 5));
      const fx = Math.cos(this.chaseYaw), fz = -Math.sin(this.chaseYaw);
      const cgX = m.position.x + Math.cos(p.psi) * 1.8, cgZ = m.position.z - Math.sin(p.psi) * 1.8;
      const back = 7.4 + p.V * 0.012, up = 2.25;
      const pos = new THREE.Vector3(cgX - fx * back, up, cgZ - fz * back);
      // bouncing (porpoising) and bottoming shake the camera a little
      const shake = clamp(Math.abs(p.vzF) * 0.004 + (p.contact > 0 ? 0.01 : 0), 0, 0.03) + clamp((f.hitV || 0) * 0.02, 0, 0.25);
      pos.y += (Math.random() - 0.5) * shake;
      pos.x += (Math.random() - 0.5) * shake * 0.6;
      cam.position.copy(pos);   // fixed distance behind (the turning lag comes from chaseYaw)
      cam.up.set(0, 1, 0);
      cam.lookAt(cgX + fx * 3, 0.75, cgZ + fz * 3);
      cam.fov = 58 + clamp(p.V * 3.6 / 300, 0, 1) * 9;
    }
    cam.updateProjectionMatrix();
    this.camInit = false;
  }

  // ------------------------------------------------------------------ sparks
  buildSparks() {
    const N = 600;
    this.spark = { N, pos: new Float32Array(N * 3), vel: new Float32Array(N * 3), life: new Float32Array(N), next: 0 };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.spark.pos, 3));
    g.setAttribute('life', new THREE.BufferAttribute(this.spark.life, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float life; varying float vL;
        void main() { vL = life; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = life > 0.0 ? (20.0 * (0.5 + life)) / -mv.z * 10.0 : 0.0; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vL;
        void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25 || vL <= 0.0) discard;
          vec3 c = mix(vec3(1.0, 0.28, 0.02), vec3(1.0, 0.72, 0.25), clamp(vL * 1.6, 0.0, 1.0));
          gl_FragColor = vec4(c * 1.25, (1.0 - r * 4.0) * clamp(vL * 3.0, 0.0, 1.0)); }`,
    });
    this.sparkPts = new THREE.Points(g, mat);
    this.sparkPts.frustumCulled = false;
    this.scene.add(this.sparkPts);
  }
  emitSpark(X, Y, p, cs, sn) {
    const S = this.spark, i = S.next;
    S.next = (S.next + 1) % S.N;
    S.pos[i * 3] = X; S.pos[i * 3 + 1] = 0.03; S.pos[i * 3 + 2] = -Y;
    const vx = p.u * cs - p.v * sn, vy = p.u * sn + p.v * cs;
    const k = 0.55 + Math.random() * 0.3;
    S.vel[i * 3] = vx * k + (Math.random() - 0.5) * 4;
    S.vel[i * 3 + 1] = 0.8 + Math.random() * 2.2;
    S.vel[i * 3 + 2] = -(vy * k) + (Math.random() - 0.5) * 4;
    S.life[i] = 0.35 + Math.random() * 0.3;
  }
  updateSparks(dt) {
    const S = this.spark;
    let any = false;
    for (let i = 0; i < S.N; i++) {
      if (S.life[i] <= 0) continue;
      any = true;
      S.life[i] -= dt;
      S.vel[i * 3 + 1] -= GRAV * dt;
      for (let j = 0; j < 3; j++) S.pos[i * 3 + j] += S.vel[i * 3 + j] * dt;
      if (S.pos[i * 3 + 1] < 0.01) { S.pos[i * 3 + 1] = 0.01; S.vel[i * 3 + 1] *= -0.35; }
    }
    if (any || this.sparkWas) {
      this.sparkPts.geometry.attributes.position.needsUpdate = true;
      this.sparkPts.geometry.attributes.life.needsUpdate = true;
    }
    this.sparkWas = any;
  }

  // ------------------------------------------------------------------ screen
  buildDom() {
    const v = $('driveView');
    v.innerHTML = `
      <div id="dTiming" class="dbox dtiming"></div>
      <div id="dBoard" class="dbox dboard" hidden></div>
      <div id="dCams" class="cam"></div>
      <div id="dMsg" class="dmsg"></div>
      <div id="dWarn" class="dwarn"></div>
      <div id="dAero" class="dbox daero"></div>
      <div id="dDash" class="ddash">
        <div class="rpm"><i></i><span class="lights"><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b></span></div>
        <div class="main"><div class="pedal thr"><i></i></div><div class="spd"><b>0</b><span>km/h</span></div>
          <div class="gear"><b>N</b><span>auto</span></div><div class="pedal brk"><i></i></div></div>
        <div class="steerbar"><i></i></div>
      </div>
      <div id="dTyres" class="dbox dtyres"><div class="tyres"><i></i><i></i><i></i><i></i></div><div class="gm"><i></i></div><small>tyre grip used</small></div>
      <div id="dMap" class="dbox dmap"></div>
      <div id="dPause" class="dpause" hidden></div>
      <div id="dStats" class="stats"></div>`;
    this.buildMap();
    this.dash = {
      rpm: v.querySelector('.rpm i'), lights: [...v.querySelectorAll('.lights b')], spd: v.querySelector('.spd b'),
      gear: v.querySelector('.gear b'), gmode: v.querySelector('.gear span'), thr: v.querySelector('.thr i'), brk: v.querySelector('.brk i'),
      steer: v.querySelector('.steerbar i'), tyres: [...v.querySelectorAll('.tyres i')], g: v.querySelector('.gm i'),
    };
  }

  // the small track map (top right): the track, the pit lane, the start line and a dot for each car
  buildMap() {
    const T = this.track, pts = T.mapPts;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 40;
    this.mapBox = [x0 - pad, -(y1 + pad), x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    const d = (list, close) => 'M' + list.map(([x, y]) => `${x.toFixed(0)} ${(-y).toFixed(0)}`).join(' L') + (close ? ' Z' : '');
    const sf = this.line.at(this.def.sfLine), hx = Math.sin(sf.h) * 22, hy = Math.cos(sf.h) * 22;
    $('dMap').innerHTML = `<svg viewBox="${this.mapBox.join(' ')}" preserveAspectRatio="xMidYMid meet">
      <path d="${d(T.pitPts)}" class="pit"/><path d="${d(pts, true)}" class="trk"/>
      <line x1="${(sf.X - hx).toFixed(0)}" y1="${(-(sf.Y + hy)).toFixed(0)}" x2="${(sf.X + hx).toFixed(0)}" y2="${(-(sf.Y - hy)).toFixed(0)}" class="sf"/>
      <g class="dots"></g></svg>`;
    this.mapDots = $('dMap').querySelector('.dots');
    this.mapDotN = -1;
  }
  updateMap() {
    const list = this.cars.map((c, i) => ({ X: c.phys.X, Y: c.phys.Y, cls: i === this.follow ? 'me' : c.ghost ? 'gh' : 'other' }));
    const G = this.ghostCar;
    if (G && G.mesh && G.mesh.visible && this.ghostPose) list.push({ X: this.ghostPose.X, Y: this.ghostPose.Y, cls: 'gh' });
    if (list.length !== this.mapDotN) {
      this.mapDots.innerHTML = list.map(() => '<circle r="26"/>').join('');
      this.mapDotN = list.length;
    }
    const dots = this.mapDots.children;
    list.forEach((o, i) => {
      dots[i].setAttribute('cx', o.X.toFixed(0)); dots[i].setAttribute('cy', (-o.Y).toFixed(0));
      dots[i].setAttribute('class', o.cls);
    });
    // your own dot on top
    const me = [...dots].find(d => d.getAttribute('class') === 'me');
    if (me && me !== this.mapDots.lastChild) this.mapDots.appendChild(me);
  }

  showCamBtns() {
    const box = $('dCams');
    box.innerHTML = '';
    for (const [k, label] of CAMS) {
      const b = el('button', k === this.camName ? 'on' : '', label);
      b.title = 'Camera (C)';
      b.onclick = () => this.setCam(k);
      box.appendChild(b);
    }
    if (this.cars.length > 1) {
      const f = this.cars[this.follow];
      const b = el('button', null, 'Watching: ' + esc(f ? f.name : ''));
      b.title = 'Switch car (V)';
      b.onclick = () => { this.follow = (this.follow + 1) % this.cars.length; this.camInit = true; this.showCamBtns(); };
      box.appendChild(b);
    }
    const m = el('button', null, 'Menu');
    m.title = 'Menu (Esc)';
    m.onclick = () => this.showPause(true);
    box.appendChild(m);
  }

  flash(text, secs = 2.5) {
    const m = $('dMsg');
    if (!m) return;
    m.textContent = text;
    m.classList.add('on');
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => m.classList.remove('on'), secs * 1000);
  }

  // fast readouts, every frame
  updateHud() {
    const f = this.cars[this.follow];
    if (!f) return;
    const p = f.phys, D = this.dash, u = f.u || {};
    const kmh = Math.abs(p.u) * 3.6;
    D.spd.textContent = Math.round(kmh);
    D.gear.textContent = p.gear < 0 ? 'R' : p.gear;
    D.gmode.textContent = p.auto ? 'auto' : 'manual';
    const r = clamp((p.rpm - 4000) / (ENGINE.max - 4000), 0, 1);
    D.rpm.style.width = (r * 100).toFixed(1) + '%';
    const lit = clamp(Math.round((p.rpm - 10400) / (ENGINE.upshift - 10400) * 9), 0, 9);
    D.lights.forEach((l, i) => { l.className = i < lit ? (i < 3 ? 'g' : i < 6 ? 'r' : 'b') : ''; });
    D.thr.style.height = (clamp(p.thr || 0, 0, 1) * 100).toFixed(0) + '%';
    D.brk.style.height = (clamp(p.brk || 0, 0, 1) * 100).toFixed(0) + '%';
    D.steer.style.left = (50 - clamp((u.steer || 0) / CHASSIS.lock, -1, 1) * 50).toFixed(1) + '%';
    const col = (x) => (x < 0.7 ? '#3ddc84' : x < 0.95 ? '#ffbe46' : '#ff4d4d');
    D.tyres.forEach((t, i) => { const x = p.use[i]; t.style.background = col(x); t.style.opacity = 0.35 + 0.65 * clamp(x, 0, 1); });
    D.g.style.transform = `translate(${(-clamp(p.ayF / (4 * GRAV), -1, 1) * 26).toFixed(1)}px, ${(clamp(p.axF / (4 * GRAV), -1, 1) * 26).toFixed(1)}px)`;

    // warnings: bottoming, porpoising, stalled floor, tow
    let warn = '';
    if (f.limiter) warn = '<b class="good">PIT LANE</b> speed limiter on: 80 km/h';
    else if (p.contact > 0) warn = '<b class="bad">BOTTOMING</b> the floor is hitting the track';
    else if (f.toggles.length >= 4) warn = '<b class="bad">PORPOISING</b> the floor stalls and grips again: the car bounces';
    else if (p.stalled) warn = '<b class="warn">FLOOR STALLED</b> too low: the air under the floor has broken away';
    else if ((u.slip || 0) > 0.03) warn = `<b class="good">SLIPSTREAM</b> ${Math.round(u.slip * 100)}% less drag`;
    else if ((p.open || 0) > 0.5) warn = '<b class="good">STRAIGHT MODE</b> wing flaps open: less drag (they close when you brake or turn)';
    if (warn !== this.lastWarn) { $('dWarn').innerHTML = warn; $('dWarn').classList.toggle('on', !!warn); this.lastWarn = warn; }

    // timing box
    const lap = f.lap, now = lap.start !== null ? p.time - lap.start : null;
    const d = (t, ref) => (ref && t !== undefined ? `<em class="${t <= ref ? 'good' : 'bad'}">${t <= ref ? '-' : '+'}${Math.abs(t - ref).toFixed(2)}</em>` : '');
    let secHtml = '';
    for (let k = 0; k < 3; k++) {
      const t = lap.sec[k] !== undefined ? lap.sec[k] - (k ? lap.sec[k - 1] : 0) : null;
      const bt = f.best ? f.best.sec[k] - (k ? f.best.sec[k - 1] : 0) : null;
      secHtml += `<span class="sec ${t === null ? '' : bt === null || t <= bt ? 'g' : 'y'}">S${k + 1} ${t === null ? '' : t.toFixed(2)}</span>`;
    }
    // live time against your personal best, at the same point of the lap
    let live = '';
    const pb = !f.bot && f.mine ? this.bestLap : null;
    if (pb && now !== null && f.rec && f.rec.t0 !== null) {
      const dl = lapDelta(pb, f.dist - f.rec.d0, now);
      if (dl !== null) live = `<div class="delta ${dl <= 0 ? 'good' : 'bad'}">${dl <= 0 ? '-' : '+'}${Math.abs(dl).toFixed(2)}<small>vs your best</small></div>`;
    }
    const where = f.limiter ? 'pit lane' : f.inPitLane ? 'pit lane' : 'out lap';
    $('dTiming').innerHTML = `<label>${f.bot ? 'Test driver' : 'Lap'} ${f.lapN + 1}${lap.invalid ? ' <span class="inv">DOES NOT COUNT</span>' : ''}</label>
      <b>${now === null ? where : fmtTime(now)}</b>${live}
      <div class="secs">${secHtml}</div>
      <div class="lr"><span>Last</span><span>${f.last ? fmtTime(f.last.time) + (f.last.invalid ? ' x' : '') : '-'}</span></div>
      <div class="lr"><span>Best today</span><span>${f.best ? fmtTime(f.best.time) : '-'}</span></div>
      ${pb ? `<div class="lr"><span>Personal best</span><span>${fmtTime(pb.time)}</span></div>` : ''}
      ${f.best && f.last && !f.last.invalid ? `<div class="lr"><span>Last vs best</span>${f.last === f.best ? '<em class="good">best today</em>' : d(f.last.time, f.best.time)}</div>` : ''}`;
    this.updateMap();

    // live aero
    const kg = p.down / GRAV, fr = p.down > 1 ? p.downF / p.down : f.setup.aero.front;
    const maxKg = Math.max(400, 0.5 * 1.225 * (f.setup.aero.ClA || 1) * 92 * 92 / GRAV);
    const mm = (h) => Math.round(h * 1000);
    $('dAero').innerHTML = `<label>Live aero</label>
      <div class="ar"><span>Downforce</span><b>${num(kg)} kg</b></div><div class="bar"><i style="width:${clamp(kg / maxKg * 100, 0, 100).toFixed(0)}%"></i></div>
      <div class="ar"><span>Drag</span><b>${num(p.drag)} N</b></div>
      <div class="ar"><span>Balance</span><b>${Math.round(fr * 100)}% front</b></div>
      <div class="ar"><span>Ride height</span><b>${mm(p.hF)} / ${mm(p.hR)} mm</b></div>
      <div class="ar"><span>Floor</span><b class="${p.contact > 0 ? 'bad' : p.stalled ? 'warn' : 'good'}">${p.contact > 0 ? 'touching' : p.stalled ? 'stalled' : Math.round(p.flow * 100) + '% working'}</b></div>`;

    // compare board
    const board = $('dBoard');
    board.hidden = this.cars.length < 2;
    if (this.cars.length >= 2) {
      const [A, B] = this.cars;
      const gapM = B.dist - A.dist, ahead = gapM >= 0 ? B : A;
      const gapS = Math.abs(gapM) / Math.max(10, (ahead === A ? A : B).phys.V);
      const row = (c, i) => `<tr><td><i class="dot" style="background:${c.color}"></i>${esc(c.name)}${c.ghost ? ' <span class="dim">(see-through)</span>' : ''}${c.pace ? ' <span class="dim">(pace car)</span>' : ''}</td>
        <td>${Math.round(c.phys.V * 3.6)}</td><td>${c.last ? fmtTime(c.last.time) : '-'}</td><td>${c.best ? fmtTime(c.best.time) : '-'}</td>
        <td>${c.last ? Math.round(c.last.top) : '-'}</td><td>${c.last ? Math.round(c.last.sweeper) : '-'}</td><td>${c.last ? Math.round(c.last.hairpin) : '-'}</td></tr>`;
      board.innerHTML = `<table><tr><th></th><th>km/h</th><th>Last lap</th><th>Best</th><th>Top</th><th>${this.layout.zoneNames.sweeper}</th><th>${this.layout.zoneNames.hairpin}</th></tr>
        ${this.cars.map(row).join('')}</table>
        <div class="gap">${esc(ahead.name)} is ahead by ${Math.round(Math.abs(gapM))} m (${gapS.toFixed(2)} s)</div>`;
    }
  }

  // slower readouts in the side panel
  updatePanel() {
    const f = this.cars[this.follow];
    if (!f || !this.liveBox) return;
    const p = f.phys, S = f.setup, A = S.aero;
    const at = (kmh) => { const v = kmh / 3.6, st = S.steadyAt(v), q = 0.5 * 1.225 * v * v; return { kg: st.cla * q / GRAV, drag: st.cda * q, h: st.h, stall: st.stall }; };
    const r150 = at(150), r250 = at(250);
    const stallNote = r250.stall ? `<div class="warnBox"><p>${r250.stall === 1 ? 'At 250 km/h the floor is pushed so low that it stalls and stays stalled.' : 'At 250 km/h the floor is pushed down until it stalls, then bounces back: the car will porpoise.'} Raise the ride height to stop it.</p></div>` : '';
    this.liveBox.innerHTML = `<h4>${esc(f.name)} <span class="dim">from the wind tunnel</span></h4>
      <table class="mass parts"><tr><th></th><th>150 km/h</th><th>250 km/h</th></tr>
      <tr><td>Downforce</td><td>${num(r150.kg)} kg</td><td>${num(r250.kg)} kg</td></tr>
      <tr><td>Drag</td><td>${num(r150.drag)} N</td><td>${num(r250.drag)} N</td></tr>
      <tr><td>Floor height</td><td>${Math.round(r150.h * 1000)} mm</td><td>${Math.round(r250.h * 1000)} mm</td></tr></table>
      <div class="note">Cd ${A.Cd.toFixed(2)}, Cl ${A.Cl.toFixed(2)}, ${Math.round(A.front * 100)}% front, ${Math.round(S.m)} kg. The floor stalls below ${Math.round(CHASSIS.stall.on * 1000)} mm.</div>${stallNote}`;
    // last laps
    const ZN = this.layout.zoneNames;
    let t = '<h4>Laps</h4>';
    if (!f.laps.length) t += '<div class="note">No laps yet. A lap starts at the line by the main grandstands. Leaving the pits, the first lap is an out lap.</div>';
    else {
      t += `<table class="mass parts laps"><tr><th></th><th>Time</th><th>Top</th><th>${ZN.sweeper}</th><th>${ZN.hairpin}</th></tr>`;
      f.laps.forEach((l, i) => { t += `<tr class="${l.invalid ? 'inv' : f.best === l ? 'best' : ''}"><td>${f.lapN - i}</td><td>${fmtTime(l.time)}${l.invalid ? ' x' : ''}</td><td>${Math.round(l.top)}</td><td>${Math.round(l.sweeper)}</td><td>${Math.round(l.hairpin)}</td></tr>`; });
      t += `</table><div class="note">Speeds in km/h: top speed on the main straight, slowest point in the ${ZN.sweeper} and the ${ZN.hairpin}. x = did not count.</div>`;
    }
    if (this.mode === 'drive' && f.mine) {
      t += this.bestLap ? `<div class="note">Personal best with this design: <b>${fmtTime(this.bestLap.time)}</b>${this.ghostOn ? ', raced by the see-through ghost car (G turns it off).' : ' (ghost off: G).'}</div>`
        : '<div class="note">No personal best with this design yet. Your best lap that counts is kept, and a see-through ghost car replays it.</div>';
    }
    this.lapsBox.innerHTML = t;
    if (this.mode === 'drive' && this.controls.hasUnknownWheel() && !this.wheelHinted) {
      this.wheelHinted = true;
      this.flash('A wheel is connected: open the menu (Esc) and pick Wheel and pedals to set it up', 6);
    }
  }

  // ------------------------------------------------------------------ side panel
  buildUI(ui) {
    const side = $('driveUI');
    const mg = el('div', 'group');
    const nC = this.layout.parts.filter(p => p.kind !== 'S' && p.R < 400).length;
    mg.appendChild(el('h4', null, `${esc(this.layout.name)} <span class="dim">${(this.line.length / 1000).toFixed(2)} km, ${nC} corners</span>`));
    const mr = el('div', 'btnRow modes');
    this.modeBtns = [];
    for (const [k, label] of MODES) {
      const b = el('button', null, label);
      b.dataset.mode = k;
      b.onclick = () => this.setMode(k);
      this.modeBtns.push(b);
      mr.appendChild(b);
    }
    mg.appendChild(mr);
    this.modeNote = el('div', 'note');
    mg.appendChild(this.modeNote);

    // compare: which two cars
    this.compareBox = el('div', 'cmp');
    const pickRow = (i, label) => {
      const row = el('div', 'row2');
      const sel = el('select', 'qsel');
      row.append(el('span', null, label), sel);
      sel.onchange = () => { this.compareKeys[i] = sel.value; };
      return { row, sel };
    };
    this.cmpSel = [pickRow(0, 'Car A'), pickRow(1, 'Car B (see-through)')];
    for (const s of this.cmpSel) this.compareBox.appendChild(s.row);
    const go = el('button', 'on', 'Start the comparison');
    go.onclick = () => this.setMode('compare');
    const br = el('div', 'btnRow'); br.appendChild(go);
    this.compareBox.appendChild(br);
    this.compareBox.appendChild(el('div', 'note', 'Both cars start together, on the same line, driven the same way. Only the cars are different.'));
    mg.appendChild(this.compareBox);

    // drive: pace car for the slipstream
    this.paceBox = el('div', 'cmp');
    const pr = el('div', 'row2');
    this.paceSel = el('select', 'qsel');
    this.paceSel.onchange = () => { this.paceKey = this.paceSel.value; if (this.paceOn) { this.removePace(); this.addPace(); } };
    pr.append(el('span', null, 'Pace car'), this.paceSel);
    this.paceBox.appendChild(pr);
    this.paceBtn = el('button', null, 'Pace car off');
    this.paceBtn.title = 'Pace car (P)';
    this.paceBtn.onclick = () => this.togglePace();
    const pb = el('div', 'btnRow'); pb.appendChild(this.paceBtn);
    this.paceBox.appendChild(pb);
    this.paceBox.appendChild(el('div', 'note', 'A test driver drives ahead of you, a bit slower than flat out. Tuck in behind it on the straight to feel the slipstream (it cuts your drag by up to about 30%).'));
    mg.appendChild(this.paceBox);
    side.appendChild(mg);

    this.liveBox = el('div', 'group');
    side.appendChild(this.liveBox);
    this.lapsBox = el('div', 'group');
    side.appendChild(this.lapsBox);

    const adj = el('div');
    adj.appendChild(el('div', 'subhead', 'Adjust the car'));
    for (const g of ui.parts) adj.appendChild(this.g.group(g));
    for (const g of ui.setup) adj.appendChild(this.g.group(g));
    side.appendChild(adj);
    side.appendChild(el('div', 'note pad', 'Changes work straight away, even at full speed. Body shape changes are made in the garage.'));
    const help = el('div', 'help');
    help.innerHTML = `<h4>Keys</h4>
      <p><b>Arrows</b> or <b>WASD</b>: drive. <b>Space</b>: brake too.</p>
      <p><b>Shift / E</b> gear up, <b>Ctrl / Q</b> gear down (manual gears, set in the menu).</p>
      <p>Stopped: hold the brake to go into reverse (automatic gears).</p>
      <p><b>C</b> camera, <b>R</b> reset the car onto the track, <b>B</b> back to your pit box, <b>G</b> ghost of your best lap, <b>P</b> pace car, <b>V</b> switch car, <b>H</b> hide this panel, <b>Esc</b> menu.</p>
      <p>Gamepad: left stick steers, right trigger throttle, left trigger brake, bumpers change gear.</p>`;
    side.appendChild(help);
    this.fillPickers();
  }
  fillPickers() {
    const opts = [['this', 'This design (' + this.g.spec.name + ')']];
    for (const s of this.g.store.slots) if (s.id !== this.g.store.current) opts.push(['slot:' + s.id, s.spec.name]);
    for (const [k, name] of Object.entries(TEMPLATE_NAMES)) opts.push(['tpl:' + k, 'Template: ' + name]);
    const fill = (sel, val) => {
      sel.innerHTML = '';
      for (const [k, label] of opts) { const o = el('option', null, esc(label)); o.value = k; sel.appendChild(o); }
      sel.value = opts.some(o => o[0] === val) ? val : opts[0][0];
      return sel.value;
    };
    this.compareKeys = this.cmpSel.map((s, i) => fill(s.sel, this.compareKeys[i]));
    this.paceKey = fill(this.paceSel, this.paceKey);
  }

  // ------------------------------------------------------------------ menu
  showPause(on) {
    this.paused = on;
    const box = $('dPause');
    box.hidden = !on;
    if (!on) { this.last = performance.now(); return; }
    this.fillPickers();
    const A = this.assist, C = this.controls.settings;
    const sw = (key, label, note, val) => `<div class="prow"><div><b>${label}</b><small>${note}</small></div><button class="switch ${val ? 'on' : ''}" data-k="${key}"></button></div>`;
    box.innerHTML = `<div class="pcard">
      <h2>Paused</h2>
      <div class="btnRow"><button class="on resume">Resume (Esc)</button><button class="reset">Reset the car (R)</button>${this.mode === 'drive' ? '<button class="pits">Back to the pits (B)</button>' : ''}<button class="garage">Back to the garage</button></div>
      <h4>Graphics</h4>
      <div class="prow"><div><b>Graphics quality</b><small>Lower is smoother on a Chromebook: fewer trees, shorter view, no shadows on Low. It never changes how the car drives. Auto turns it down by itself if the picture gets jerky.</small></div>
        <select class="qsel gq">${[['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([k, n]) => `<option value="${k}" ${k === this.qPick ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <p class="note">Now drawing: <b>${GFX[this.qName].label}</b>${this.qPick === 'auto' ? ' (picked by Auto)' : ''}.</p>
      ${this.mode === 'drive' ? `<h4>Your best lap</h4>
      ${sw('ghost', 'Ghost car', 'A see-through car replays your best lap with this design, so you can race it. The time against it shows under the lap time.', this.ghostOn)}
      <div class="prow"><div><b>Personal best</b><small>${this.bestLap ? fmtTime(this.bestLap.time) + ' with this design, saved in this browser.' : 'None yet with this design.'}</small></div>${this.bestLap ? '<button class="clearpb">Forget it</button>' : ''}</div>` : ''}
      <h4>Driving help</h4>
      ${sw('auto', 'Automatic gears', 'Off: change gear yourself (Shift / Ctrl, paddles).', A.auto)}
      ${sw('tc', 'Traction help', 'Stops the rear wheels spinning when you press the throttle.', A.tc)}
      ${sw('abs', 'Braking help', 'Stops the wheels locking and the car spinning under braking.', A.abs)}
      ${sw('steer', 'Steering help', 'Keys, mouse and gamepad: never more lock than the tyres can use. Not used with a wheel.', A.steer)}
      <h4>Controls</h4>
      ${sw('mouse', 'Mouse steering', 'Move the mouse left and right across the picture to steer. Left button throttle, right button brake.', C.mouse)}
      <div class="prow"><div><b>Wheel and pedals</b><small>Learn which axis is which on your wheel or gamepad. Rotation ${C.wheelRange}&deg; (as set in your wheel software), full lock at ${C.wheelLock}&deg;.</small></div><button class="pads">Set up</button></div>
      <div class="prow"><div><b>Wheel rotation</b><small>Set this to the rotation in your wheel's own software (Logitech G HUB: 900 by default).</small></div>
        <select class="qsel rng">${[180, 270, 360, 540, 720, 900, 1080].map(v => `<option ${v === C.wheelRange ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="prow"><div><b>Turn for full lock</b><small>How far you turn the wheel for full steering lock. Racing cars: about 360.</small></div>
        <select class="qsel lck">${[180, 270, 360, 450, 540].map(v => `<option ${v === C.wheelLock ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="padHost"></div>
      <p class="note">Now using: <b>${this.controls.device}</b>. Force feedback for your wheel comes later.</p>
    </div>`;
    const q = (c) => box.querySelector(c);
    q('.resume').onclick = () => this.showPause(false);
    q('.reset').onclick = () => { this.showPause(false); this.resetCar(); };
    q('.garage').onclick = () => { this.showPause(false); this.g.toggleDrive(); };
    if (q('.pits')) q('.pits').onclick = () => { this.showPause(false); this.backToPits(); };
    q('.gq').onchange = (e) => { this.setQualityPick(e.target.value); this.showPause(true); };
    if (q('.clearpb')) q('.clearpb').onclick = () => {
      clearGhost(this.def.id, this.slotId());
      this.bestLap = null;
      this.removeGhost();
      this.showPause(true);
    };
    for (const b of box.querySelectorAll('.switch')) {
      b.onclick = () => {
        const k = b.dataset.k;
        if (k === 'mouse') { C.mouse = !C.mouse; this.controls.saveSettings(); b.classList.toggle('on', C.mouse); return; }
        if (k === 'ghost') { this.toggleGhost(); b.classList.toggle('on', this.ghostOn); return; }
        A[k] = !A[k];
        localStorage.setItem(AKEY, JSON.stringify(A));
        b.classList.toggle('on', A[k]);
        for (const c of this.cars) this.applyAssists(c);
      };
    }
    q('.rng').onchange = (e) => { C.wheelRange = +e.target.value; this.controls.saveSettings(); };
    q('.lck').onchange = (e) => { C.wheelLock = +e.target.value; this.controls.saveSettings(); };
    q('.pads').onclick = () => {
      const host = q('.padHost');
      host.classList.add('open');
      this.padSetup = new PadSetup(this.controls, host, (ok) => {
        this.padSetup = null;
        host.classList.remove('open');
        host.innerHTML = ok ? '<p class="note good">Saved. Your wheel or gamepad is ready.</p>' : '';
      });
    };
  }

  // ------------------------------------------------------------------ for tests
  state() {
    return this.cars.map(c => ({ name: c.name, kmh: +(c.phys.V * 3.6).toFixed(1), gear: c.phys.gear, s: Math.round(c.s), off: +(c.off || 0).toFixed(2),
      lapN: c.lapN, last: c.last && +c.last.time.toFixed(3), best: c.best && +c.best.time.toFixed(3), hF: +(c.phys.hF * 1000).toFixed(1),
      hR: +(c.phys.hR * 1000).toFixed(1), stalled: c.phys.stalled, contact: Math.round(c.phys.contact),
      pit: !!c.inPitLane, invalid: c.lap.invalid, lapOn: c.lap.start !== null, hit: +(c.hitV || 0).toFixed(1) }));
  }
}
