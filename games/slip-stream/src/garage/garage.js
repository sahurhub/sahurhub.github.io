// SLIP STREAM - the garage screen: draw the car (board.js), see it in 3D, set up the parts, check the rules, save.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { assembleCar } from '../car/assemble.js';
import { bodyPaintMaterial, setLivery } from '../car/paint.js';
import { Livery } from '../car/livery.js';
import { PaintBoard } from './paintboard.js';
import { sanitize, templateSpec, TEMPLATE_NAMES, checkRules, getPath, setPath, wingAngle, setWingAngle, addFlap, removeFlap,
  setBeam } from '../car/spec.js';
import { RANGES, REGS, WHEELBASE } from '../car/regs.js';
import { contactShadow } from '../assets.js';
import { Board, PART_NAMES } from './board.js';
import { loadStore, saveStore, newId, MAX_SLOTS } from './store.js';
import { AeroService } from '../aero/service.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const deg = v => v.toFixed(1) + '°';
const pct = v => Math.round(v * 100) + '%';
const cm = v => Math.round(v * 100) + ' cm';
const mm = v => Math.round(v * 1000) + ' mm';
const met = v => v.toFixed(2) + ' m';

// Panel items: { key, label, fmt } reads and writes spec[key] (range from RANGES), or { label, fmt, range, get, set } for
// values worked out from the drawing (a wing's angle). Switches (on): a spec path, or { get, set }.
const angleItem = (which) => ({ label: 'Angle', fmt: deg, range: which === 'fw' ? [-4, 20, 0.5] : [-6, 22, 0.5],
  get: (s) => wingAngle(s, which), set: (s, v) => setWingAngle(s, which, v) });
const BEAM = { get: (s) => !!s.rw.beam, set: (s, v) => setBeam(s, v) };

// what the Draw tab shows for each part (the board shows that part's drawing)
const PART_UI = {
  body: { title: 'Body', items: [{ key: 'round', label: 'Roundness', fmt: v => (v < 2.4 ? 'oval ' : v > 3.6 ? 'boxy ' : '') + v.toFixed(1) }],
    note: 'Side view: the top line and the underside. Top view: the width (one half, mirrored). The square points are the nose and the tail: drag them to make the car longer or shorter. Roundness: how round the body is across (low = oval, high = boxy).' },
  pods: { title: 'Sidepods', on: 'pods.on', items: [],
    note: 'Side view: the top of the sidepod and the undercut below it. Top view: how far out it reaches. The front end is the cooling inlet. A deep undercut sends air to the back of the floor; bigger sidepods weigh more and add drag.' },
  fw: { title: 'Front wing', on: 'fw.on', items: [angleItem('fw')], flaps: 'fw',
    note: 'Side view: the middle of the wing, every element a curved line (back, middle, front). Top view: the front and back edges from the middle out to the tip, which set the span and the sweep. More angle and curve: more grip at the front, more drag. 2026 rules: 2 to 4 elements, up to 1.80 m wide. On the straights the flaps open to cut drag.' },
  rw: { title: 'Rear wing', on: 'rw.on', items: [angleItem('rw')], flaps: 'rw', beam: true,
    note: '2026 rules: 2 or 3 elements, up to 1.15 m wide. On the straights the flap opens to cut drag. Too much angle and the wing stalls. The beam wing is the small wing low down behind the gearbox: it helps the diffuser.' },
  floor: { title: 'Floor', items: [],
    note: 'Side view: the underside of the floor (the roof of its tunnels). Low in the middle (the throat) and rising at the back (the diffuser) sucks the car to the ground. Too steep and the air breaks away. Top view: the edge of the floor.' },
};
// quick controls for the wind tunnel and the test track (the drawing itself stays in the garage)
const PARTS_UI = [
  { title: 'Front wing', on: 'fw.on', items: [angleItem('fw')], note: 'Turns the whole front wing. More angle: more grip at the front, more drag.' },
  { title: 'Rear wing', on: 'rw.on', items: [angleItem('rw')], beam: true, note: 'Too much angle and the wing stalls.' },
  { title: 'Sidepods', on: 'pods.on', items: [] },
];
const SETUP_UI = [
  { title: 'Ride height', items: [{ key: 'rideF', label: 'Front', fmt: mm }, { key: 'rideR', label: 'Rear', fmt: mm }],
    note: 'Lower is faster (more ground effect) until the floor hits the track. Rear higher than front is called rake.' },
  { title: 'Ballast', items: [{ key: 'ballastX', label: 'Position', fmt: met }],
    note: `Ballast tops the car up to the ${REGS.minWeight} kg minimum. Move it forward or back to change the balance.` },
];
// camera spots (the garage room is x -8.2..5.3, z -5.7..5.7, open to the pit lane at +x)
const CAMS = { q: [6.4, 1.9, -4.6], side: [1.8, 0.8, -3.9], front: [9.4, 1.1, 0.01], rear: [-5.8, 1.4, 0.01], top: [1.8, 9.6, 0.01] };

export class Garage {
  constructor({ lib, room, env }) {
    this.lib = lib;
    this.store = loadStore();
    if (!this.store.slots.length) this.addSlot(templateSpec('balanced'), false);
    if (!this.slot()) this.store.current = this.store.slots[0].id;
    this.spec = sanitize(this.slot().spec);
    this.resetHistory();
    this.paint = bodyPaintMaterial(this.spec.color);
    this.livery = new Livery();
    setLivery(this.paint, this.livery.tex);   // blank pictures are see-through, so it can stay on
    this.ctrls = []; this.switches = []; this.counters = [];
    // wind tunnel measurements run in the background whenever the side outline changes
    this.aero = new AeroService();
    this.aero.onUpdate(() => this.showRules());
    this.setup3d(room, env);
    const info = (t) => { $('boardInfo').textContent = t; };
    this.board = new Board($('board'), { get: () => this.spec, change: (s, final) => this.onChange(s, final), info });
    this.paintBoard = new PaintBoard($('paintBoard'), { livery: this.livery, get: () => this.spec, commit: () => this.commitPaint(), info });
    this.livery.onload = () => { this.paintBoard.redraw(); this.showDecals(); };
    this.buildUI();
    this.refresh();
    this.bindKeys();
  }

  // ------------------------------------------------------------------ designs
  slot() { return this.store.slots.find(s => s.id === this.store.current); }
  addSlot(spec, switchTo = true) {
    const id = newId();
    this.store.slots.push({ id, t: Date.now(), spec: sanitize(spec) });
    this.store.current = id;
    saveStore(this.store);
    if (switchTo) this.load(id);
    return id;
  }
  load(id) {
    this.store.current = id;
    saveStore(this.store);
    this.spec = sanitize(this.slot().spec);
    this.resetHistory();
    this.board.sel = null;
    this.board.fit();
    this.refresh();
  }
  save() {
    const s = this.slot();
    if (!s) return;
    s.spec = clone(this.spec);
    s.t = Date.now();
    const ok = saveStore(this.store);
    const tag = $('saved');
    tag.textContent = ok ? 'Saved' : 'Not saved: browser storage is full';
    tag.style.opacity = 1;
    clearTimeout(this.savedT);
    if (ok) this.savedT = setTimeout(() => { tag.style.opacity = 0; }, 1400);
  }
  uniqueName(base) {
    const names = new Set(this.store.slots.map(s => s.spec.name));
    if (!names.has(base)) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
  }

  // ------------------------------------------------------------------ history
  resetHistory() { this.hist = [JSON.stringify(this.spec)]; this.hi = 0; this.updateUndo(); }
  commit() {
    const j = JSON.stringify(this.spec);
    if (j === this.hist[this.hi]) return;
    this.hist = this.hist.slice(0, this.hi + 1);
    this.hist.push(j);
    if (this.hist.length > 150) this.hist.shift();
    this.hi = this.hist.length - 1;
    this.save();
    this.updateUndo();
  }
  undo() { if (this.hi > 0) { this.hi--; this.spec = JSON.parse(this.hist[this.hi]); this.save(); this.refresh(); } }
  redo() { if (this.hi < this.hist.length - 1) { this.hi++; this.spec = JSON.parse(this.hist[this.hi]); this.save(); this.refresh(); } }
  updateUndo() {
    if (!$('undoBtn')) return;
    $('undoBtn').disabled = this.hi <= 0;
    $('redoBtn').disabled = this.hi >= this.hist.length - 1;
  }

  // ------------------------------------------------------------------ changes
  onChange(spec, final) {
    this.spec = spec;
    this.needBuild = true;
    this.check = checkRules(spec);
    this.board.setCheck(this.check);
    this.aero.request(spec);
    this.showRules();
    this.showMass();
    if (this.tunnel) this.tunnel.specChanged();
    if (this.drive) this.drive.specChanged();
    if (final) this.commit();
  }
  refresh() {
    const b = this.board;
    if (b.sel && !(getPath(this.spec, b.sel.line) || [])[b.sel.i]) b.sel = null;
    if (JSON.stringify(this.spec.livery || null) !== this.livery.key) {
      this.paintBoard.selDecal = null;
      this.livery.load(this.spec.livery);
    }
    this.onChange(this.spec, false);
    this.syncUI();
    this.updateUndo();
    b.redraw();
    this.paintBoard.redraw();
  }
  commitPaint() {
    const s = clone(this.spec);
    s.livery = this.livery.serialize();
    this.livery.key = JSON.stringify(s.livery || null);
    this.onChange(s, true);
    this.showDecals();
  }
  set(key, value, final) {
    const s = clone(this.spec);
    setPath(s, key, value);
    this.onChange(s, final);
  }
  // change a copy of the design with fn(copy) and keep it (one undo step)
  edit(fn, final = true) {
    const s = clone(this.spec);
    if (fn(s) === false) return;
    this.onChange(s, final);
    if (final) this.syncUI();   // not while a slider is being dragged
  }

  // pick the part to draw: the board shows its drawing, the Draw tab its options
  showPart(part) {
    if (!PART_UI[part]) part = 'body';
    this.part = part;
    this.board.setPart(part);
    for (const b of this.partBtns) b.classList.toggle('on', b.dataset.part === part);
    this.ctrls = this.ctrls.filter(c => c.scope !== 'part');
    this.switches = this.switches.filter(w => w.scope !== 'part');
    this.counters = this.counters.filter(c => c.scope !== 'part');
    const box = $('shapeUI');
    box.innerHTML = '';
    box.appendChild(this.group(PART_UI[part], 'part'));
    try { localStorage.setItem('slipstream.part', part); } catch (e) { /* fine */ }
    $('boardInfo').textContent = '';
    this.syncUI();
  }

  // ------------------------------------------------------------------ 3D view
  setup3d(room, env) {
    const wrap = $('view3d');
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    wrap.prepend(r.domElement);
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111214);
    scene.environment = env;
    scene.add(room);
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(3, 8, 2);
    scene.add(sun, new THREE.HemisphereLight(0xdfe8ff, 0x303034, 0.35));
    const sh = contactShadow();
    sh.position.x = 1.8;
    scene.add(sh);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
    const c = this.controls = new OrbitControls(this.camera, r.domElement);
    c.enableDamping = true;
    c.enablePan = false;
    c.target.set(1.8, 0.42, 0);
    c.minDistance = 2.2; c.maxDistance = 14;
    c.maxPolarAngle = Math.PI * 0.495;
    c.autoRotateSpeed = 1.2;
    c.addEventListener('start', () => { this.tween = null; });
    this.setCam('q', true);
    new ResizeObserver(() => this.resize3d()).observe(wrap);
    this.resize3d();
    this.fpsN = 0; this.fpsT = performance.now();
    r.setAnimationLoop(() => this.frame());
  }
  resize3d() {
    const r = $('view3d').getBoundingClientRect();
    this.renderer.setSize(Math.max(10, r.width), Math.max(10, r.height));
    this.camera.aspect = r.width / Math.max(1, r.height);
    // move the picture right so the regulations box (top left) does not cover the car
    const w = Math.max(10, r.width), h = Math.max(10, r.height), off = Math.round(Math.min(137, w * 0.13));
    this.camera.setViewOffset(w, h, -off, 0, w, h);
    this.camera.updateProjectionMatrix();
  }
  setCam(name, instant) {
    const p = new THREE.Vector3(...CAMS[name]);
    this.controls.target.set(1.8, 0.42, 0);
    if (instant) { this.camera.position.copy(p); this.controls.update(); return; }
    this.tween = { from: this.camera.position.clone(), to: p, t0: performance.now(), dur: 550 };
  }
  buildCar() {
    this.needBuild = false;
    const old = this.car;
    try {
      this.paint.color.set(this.spec.color);
      this.car = assembleCar(this.lib, this.spec, { paint: this.paint });
    } catch (e) { console.error(e); return; }
    this.scene.add(this.car);
    if (old) { this.scene.remove(old); old.userData.dispose(); }
  }
  frame() {
    if (this.tunnel && this.tunnel.isOpen) { this.tunnel.frame(); return; }
    if (this.drive && this.drive.isOpen) { this.drive.frame(); return; }
    if (this.needBuild) this.buildCar();
    if (this.tween) {
      const k = Math.min(1, (performance.now() - this.tween.t0) / this.tween.dur), e = k * k * (3 - 2 * k);
      this.camera.position.lerpVectors(this.tween.from, this.tween.to, e);
      if (k >= 1) this.tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.fpsN++;
    const now = performance.now();
    if (now - this.fpsT > 1000) {
      const i = this.renderer.info.render;
      $('stats3d').textContent = `${Math.round(this.fpsN * 1000 / (now - this.fpsT))} fps  |  ${i.calls} draw calls  |  ${(i.triangles / 1000).toFixed(1)}k triangles`;
      this.fpsN = 0; this.fpsT = now;
    }
  }

  // ------------------------------------------------------------------ panels
  buildUI() {
    // tabs
    for (const b of document.querySelectorAll('.tabs button')) {
      b.onclick = () => {
        for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
        for (const t of document.querySelectorAll('.tab')) t.hidden = t.dataset.tab !== b.dataset.tab;
        // the Paint tab swaps the drawing board for the paint board
        const painting = b.dataset.tab === 'paint';
        if (painting !== !$('paintBoard').hidden) {
          $('board').hidden = painting; $('paintBoard').hidden = !painting; $('snapBtn').hidden = painting;
          $('partBar').hidden = painting;
          if (painting) this.paintBoard.resize(); else this.board.resize();
          $('boardInfo').textContent = '';
        }
      };
    }
    // part buttons over the drawing board
    this.partBtns = [];
    Object.entries(PART_NAMES).forEach(([k, name], i) => {
      const b = el('button', null, `<kbd>${i + 1}</kbd>${esc(name)}`);
      b.dataset.part = k;
      b.onclick = () => this.showPart(k);
      $('partBar').appendChild(b);
      this.partBtns.push(b);
    });
    for (const g of SETUP_UI) $('setupUI').appendChild(this.group(g));
    this.rakeNote = el('div', 'note');
    $('setupUI').firstChild.appendChild(this.rakeNote);
    this.buildPaintTab();
    // camera buttons
    for (const b of document.querySelectorAll('#camBar [data-cam]')) b.onclick = () => this.setCam(b.dataset.cam);
    $('spinBtn').onclick = () => { this.controls.autoRotate = !this.controls.autoRotate; $('spinBtn').classList.toggle('on', this.controls.autoRotate); };
    // board buttons
    $('snapBtn').onclick = () => { this.board.snap = !this.board.snap; $('snapBtn').classList.toggle('on', this.board.snap); this.board.redraw(); };
    $('fitBtn').onclick = () => { this.board.fit(); this.paintBoard.fit(); };
    // undo / redo
    $('undoBtn').onclick = () => this.undo();
    $('redoBtn').onclick = () => this.redo();
    // design name and menu
    const nm = $('designName');
    nm.onchange = () => { this.set('name', nm.value.trim().slice(0, 24) || 'My car', true); this.syncUI(); };
    nm.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') nm.blur(); };
    $('designBtn').onclick = (e) => { e.stopPropagation(); this.toggleMenu(); };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menuWrap')) $('designMenu').hidden = true; });
    $('newBtn').onclick = () => this.newDialog();
    $('copyBtn').onclick = () => {
      if (this.store.slots.length >= MAX_SLOTS) return this.message('All 10 slots are used', 'Delete a design first to make room.');
      const s = clone(this.spec);
      s.name = this.uniqueName(s.name.slice(0, 19) + ' copy');
      this.addSlot(s);
    };
    $('delBtn').onclick = () => this.deleteDialog();
    $('tunnelBtn').onclick = () => this.toggleTunnel();
    $('trackBtn').onclick = () => this.toggleDrive();
    // splitter between the 3D view and the drawing board
    const sp = $('splitter'), stage = $('stage');
    const savedH = parseFloat(localStorage.getItem('slipstream.split') || '');
    if (savedH > 0) stage.style.setProperty('--h3d', savedH + 'px');
    sp.onpointerdown = (e) => {
      sp.setPointerCapture(e.pointerId);
      const top = stage.getBoundingClientRect().top, H = stage.getBoundingClientRect().height;
      sp.onpointermove = (ev) => {
        const h = Math.min(H - 180, Math.max(150, ev.clientY - top));
        stage.style.setProperty('--h3d', h + 'px');
        localStorage.setItem('slipstream.split', String(h));
      };
      sp.onpointerup = () => { sp.onpointermove = null; };
    };
    this.showPart(localStorage.getItem('slipstream.part') || 'body');
  }

  // a panel group: title (with an on/off switch), sliders, flap count, beam wing switch, note.
  // scope tags the controls so a group can be rebuilt (the Draw tab's part group).
  group(def, scope = null) {
    const g = el('div', 'group');
    const h = el('h4', null, esc(def.title));
    g.appendChild(h);
    const switchFor = (on) => (typeof on === 'string' ? { get: (s) => !!getPath(s, on), set: (s, v) => setPath(s, on, v) } : on);
    if (def.on) {
      const on = switchFor(def.on);
      const sw = el('button', 'switch');
      sw.title = 'Fit or remove this part';
      sw.onclick = () => { const v = !on.get(this.spec); this.edit(s => { on.set(s, v); }); };
      h.appendChild(sw);
      this.switches.push({ ...on, btn: sw, group: g, scope });
    }
    for (const it of def.items) {
      const row = el('div', 'slider');
      const lab = el('label', null, esc(it.label));
      const inp = el('input');
      const [lo, hi, st] = it.range || RANGES[it.key];
      Object.assign(inp, { type: 'range', min: lo, max: hi, step: st });
      const out = el('output');
      const get = it.get || ((s) => getPath(s, it.key)), set = it.set || ((s, v) => setPath(s, it.key, v));
      inp.oninput = () => { this.edit(s => { set(s, +inp.value); }, false); out.textContent = it.fmt(+inp.value); };
      inp.onchange = () => this.commit();
      row.append(lab, inp, out);
      g.appendChild(row);
      this.ctrls.push({ get, inp, out, fmt: it.fmt, scope });
    }
    if (def.flaps) {
      const w = def.flaps;
      const row = el('div', 'row2 dep');
      const cnt = el('span', 'count');
      const minus = el('button', null, '&minus;'), n = el('b'), plus = el('button', null, '+');
      minus.title = 'Remove the last flap'; plus.title = 'Add a flap behind the last one';
      minus.onclick = () => this.edit(s => removeFlap(s, w));
      plus.onclick = () => this.edit(s => addFlap(s, w));
      cnt.append(minus, n, plus);
      row.append(el('span', null, 'Elements (main + flaps)'), cnt);
      g.appendChild(row);
      this.counters.push({ which: w, n, minus, plus, scope });
    }
    if (def.beam) {
      const row = el('div', 'row2 dep');
      const sw = el('button', 'switch');
      sw.title = 'Fit or remove the beam wing';
      sw.onclick = () => { const v = !BEAM.get(this.spec); this.edit(s => { BEAM.set(s, v); }); };
      row.append(el('span', null, 'Beam wing'), sw);
      g.appendChild(row);
      this.switches.push({ ...BEAM, btn: sw, group: null, scope });
    }
    if (def.note) g.appendChild(el('div', 'note', esc(def.note)));
    return g;
  }

  buildPaintTab() {
    const p = $('paintUI');
    const g = el('div', 'group');
    g.appendChild(el('h4', null, 'Colours'));
    const grid = el('div', 'colours');
    this.colourInputs = [];
    for (const [key, label] of [['color', 'Body'], ['color2', 'Second colour (wing plates, wheels)'], ['helmet', 'Helmet']]) {
      const inp = el('input');
      inp.type = 'color';
      inp.oninput = () => this.set(key, inp.value, false);
      inp.onchange = () => this.commit();
      grid.append(el('span', null, esc(label)), inp);
      this.colourInputs.push({ key, inp });
    }
    g.appendChild(grid);
    p.appendChild(g);

    // livery tools
    const pb = this.paintBoard;
    const lv = el('div', 'group');
    lv.appendChild(el('h4', null, 'Livery'));
    const tools = el('div', 'tools');
    const toolBtns = [];
    for (const [k, label] of [['brush', 'Brush'], ['eraser', 'Eraser'], ['line', 'Stripe'], ['rect', 'Box'], ['ellipse', 'Circle'],
      ['fill', 'Fill'], ['text', 'Number']]) {
      const b = el('button', k === pb.tool ? 'on' : '', label);
      b.onclick = () => { pb.tool = k; for (const x of toolBtns) x.classList.toggle('on', x === b); numberBox.hidden = k !== 'text';
        sizeRow.hidden = k === 'fill' || k === 'text'; pb.redraw(); };
      toolBtns.push(b);
      tools.appendChild(b);
    }
    lv.appendChild(tools);
    // colour
    const sw = el('div', 'swatches');
    const swBtns = [];
    const pick = (c) => { pb.color = c; custom.value = c; for (const b of swBtns) b.classList.toggle('on', b.dataset.c === c); };
    for (const c of ['#ffffff', '#111317', '#c0281e', '#e8541e', '#ffd23f', '#3ddc84', '#14a06a', '#22b8e8', '#1a4fc4', '#7a3cd6',
      '#ff5fa2', '#8a9099', '#d9b26f']) {
      const b = el('button');
      b.style.background = c; b.dataset.c = c; b.title = c;
      b.onclick = () => pick(c);
      swBtns.push(b); sw.appendChild(b);
    }
    const custom = el('input');
    custom.type = 'color'; custom.title = 'Any colour';
    custom.oninput = () => pick(custom.value);
    sw.appendChild(custom);
    lv.appendChild(sw);
    pick('#ffffff');
    // brush size
    const sizeRow = el('div', 'slider');
    const sizeIn = el('input');
    Object.assign(sizeIn, { type: 'range', min: 0.02, max: 0.6, step: 0.01, value: pb.size });
    const sizeOut = el('output', null, cm(pb.size));
    sizeIn.oninput = () => { pb.size = +sizeIn.value; sizeOut.textContent = cm(pb.size); };
    sizeRow.append(el('label', null, 'Brush size'), sizeIn, sizeOut);
    lv.appendChild(sizeRow);
    // mirror
    const mr = el('div', 'row2');
    const msw = el('button', 'switch on');
    msw.onclick = () => { pb.mirror = !pb.mirror; msw.classList.toggle('on', pb.mirror); pb.redraw(); };
    mr.append(el('span', null, 'Paint both halves of the top view'), msw);
    lv.appendChild(mr);
    // numbers and text
    const numberBox = el('div');
    numberBox.hidden = true;
    const tin = el('input', 'textIn');
    Object.assign(tin, { maxLength: 12, value: pb.text, placeholder: 'Number or text' });
    tin.oninput = () => { pb.text = tin.value; };
    numberBox.append(el('div', 'note', 'Type a number or a short word, then click on the car to place it. Drag it to move it.'), tin);
    const hRow = el('div', 'slider');
    const hIn = el('input');
    Object.assign(hIn, { type: 'range', min: 0.08, max: 0.6, step: 0.01, value: pb.textH });
    const hOut = el('output', null, cm(pb.textH));
    hIn.oninput = () => {
      pb.textH = +hIn.value; hOut.textContent = cm(pb.textH);
      if (pb.selDecal) { pb.selDecal.h = pb.textH; this.livery.compose(); pb.redraw(); }
    };
    hIn.onchange = () => { if (pb.selDecal) this.commitPaint(); };
    hRow.append(el('label', null, 'Text height'), hIn, hOut);
    const oRow = el('div', 'row2');
    const osw = el('button', 'switch on');
    osw.onclick = () => { pb.outline = !pb.outline; osw.classList.toggle('on', pb.outline); };
    oRow.append(el('span', null, 'Black outline'), osw);
    this.decalList = el('div', 'decals');
    numberBox.append(hRow, oRow, this.decalList);
    lv.appendChild(numberBox);
    pb.onDecals = () => this.showDecals();
    // clear
    const br = el('div', 'btnRow');
    for (const [label, view] of [['Clear side', 'side'], ['Clear top', 'top'], ['Clear all', null]]) {
      const b = el('button', null, label);
      b.onclick = () => { this.livery.clear(view); pb.selDecal = null; this.livery.compose(); this.commitPaint(); pb.redraw(); };
      br.appendChild(b);
    }
    lv.appendChild(br);
    lv.appendChild(el('div', 'note', 'Paint shows on the 3D car as you go. The side view is painted on both sides of the car; numbers and text still read the right way round. Undo works here too.'));
    p.appendChild(lv);
  }

  showDecals() {
    const box = this.decalList;
    if (!box) return;
    box.innerHTML = '';
    for (const d of this.livery.decals) {
      const row = el('div');
      row.innerHTML = `<span><b style="color:${esc(d.color)}">${esc(d.text)}</b> on the ${d.view === 'top' ? 'top' : 'sides'}</span>`;
      const del = el('button', null, 'Remove');
      del.onclick = () => this.paintBoard.deleteDecal(d);
      row.appendChild(del);
      box.appendChild(row);
    }
  }

  syncUI() {
    const s = this.spec;
    for (const c of this.ctrls) { const v = c.get(s); c.inp.value = v; c.out.textContent = c.fmt(v); }
    for (const w of this.switches) { const on = w.get(s); w.btn.classList.toggle('on', on); if (w.group) w.group.classList.toggle('off', !on); }
    for (const c of this.counters) {
      const n = s[c.which].els.length, [lo, hi] = c.which === 'fw' ? REGS.fwEls : REGS.rwEls;
      c.n.textContent = n; c.minus.disabled = n <= lo; c.plus.disabled = n >= hi;
    }
    if (this.partBtns) for (const b of this.partBtns) b.classList.toggle('off', !!(s[b.dataset.part] && s[b.dataset.part].on === false));
    for (const c of this.colourInputs) c.inp.value = getPath(s, c.key);
    if (document.activeElement !== $('designName')) $('designName').value = s.name;
    $('slotCount').textContent = `${this.store.slots.length}/${MAX_SLOTS}`;
  }

  showRules() {
    const c = this.check;
    const box = $('regs');
    box.classList.toggle('bad', !c.legal);
    let html = `<h3><span>REGULATIONS</span><span style="color:${c.legal ? 'var(--good)' : 'var(--bad)'}">${c.legal ? 'ALL MET' : 'BROKEN'}</span></h3><ul>`;
    for (const r of c.rules) html += `<li class="${r.ok ? 'ok' : 'bad'}"><i></i><span>${esc(r.name)}</span><em>${esc(r.value)}</em></li>`;
    html += '</ul>';
    const why = c.rules.filter(r => !r.ok && r.detail);
    if (why.length) html += `<div class="why">${why.map(r => `<p>${esc(r.detail)}</p>`).join('')}</div>`;
    html += this.aeroLine();
    box.innerHTML = html;
    const lg = $('legal');
    lg.className = 'legal ' + (c.legal ? 'ok' : 'bad');
    lg.textContent = c.legal ? 'LEGAL' : 'NOT LEGAL';
    const tb = $('trackBtn'), driving = this.drive && this.drive.isOpen;
    if (!driving && !this.openingDrive) {
      const ready = this.aero && this.aero.aero(this.spec).ready;
      tb.disabled = !c.legal || !ready;
      tb.title = !c.legal ? 'Fix the red rules first: a car that breaks a rule cannot go on track'
        : !ready ? 'Wait for the wind tunnel to measure the car (a few seconds)' : 'Drive the car round Slip Stream Park';
    }
    if (this.rakeNote) {
      const rake = Math.atan2(this.spec.rideR - this.spec.rideF, WHEELBASE) * 180 / Math.PI;
      this.rakeNote.textContent = `Rake ${rake.toFixed(2)}° (${rake >= 0 ? 'nose down' : 'nose up'}). Lowest point: ${Math.round(c.ext.low.Y * 1000)} mm (${c.ext.low.what}).`;
    }
  }

  aeroLine() {
    if (!this.aero) return '';
    const a = this.aero.aero(this.spec);
    if (!a.ready) {
      const st = this.aero.status(this.spec);
      return `<div class="aero"><span>Wind tunnel</span><span>measuring${st.waiting ? '...' : ' ' + Math.round(st.progress * 100) + '%'}</span></div>`;
    }
    return `<div class="aero"><span>Wind tunnel</span><span>Cd <b>${a.Cd.toFixed(2)}</b> &nbsp;Cl <b>${a.Cl.toFixed(2)}</b> &nbsp;<b>${Math.round(a.front * 100)}%</b> front</span></div>`;
  }

  // ------------------------------------------------------------------ wind tunnel
  async toggleTunnel() {
    if (this.tunnel && this.tunnel.isOpen) { this.tunnel.close(); return; }
    if (!this.tunnel) {
      const b = $('tunnelBtn');
      b.disabled = true; b.textContent = 'Opening...';
      try {
        const { Tunnel } = await import('../tunnel/tunnel.js');
        this.tunnel = await Tunnel.create(this, { parts: PARTS_UI, setup: SETUP_UI.slice(0, 1) });
      } catch (e) {
        console.error(e);
        b.textContent = 'Wind tunnel';
        this.message('Could not open the wind tunnel', String(e && e.message || e));
        return;
      } finally { b.disabled = false; }
      this.syncUI();
    }
    $('designMenu').hidden = true;
    this.tunnel.open();
  }

  // ------------------------------------------------------------------ test track
  async toggleDrive() {
    if (this.drive && this.drive.isOpen) { this.drive.close(); this.showRules(); return; }
    if (this.tunnel && this.tunnel.isOpen) this.tunnel.close();
    if (!this.drive) {
      const b = $('trackBtn');
      b.disabled = true; b.textContent = 'Opening...';
      this.openingDrive = true;
      try {
        const { DriveScreen } = await import('../drive/drive.js');
        this.drive = await DriveScreen.create(this, { parts: PARTS_UI, setup: SETUP_UI.slice(0, 1) });
      } catch (e) {
        console.error(e);
        b.textContent = 'Go on track';
        this.message('Could not open the track', String(e && e.message || e));
        return;
      } finally { b.disabled = false; this.openingDrive = false; }
      this.syncUI();
    }
    $('designMenu').hidden = true;
    this.drive.open();
  }

  showMass() {
    const m = this.check.mass;
    let html = '<div class="group"><h4>Weight</h4><table class="mass">';
    for (const [name, kg] of m.items) html += `<tr><td>${esc(name)}</td><td>${Math.round(kg)} kg</td></tr>`;
    html += `<tr class="total"><td>Total (min ${REGS.minWeight})</td><td>${Math.round(m.total)} kg</td></tr></table>`;
    html += `<div class="note">Balance: <b>${Math.round(m.front * 100)}% front</b>, ${Math.round((1 - m.front) * 100)}% rear</div>`;
    html += `<div class="bal"><i style="width:${(m.front * 100).toFixed(1)}%"></i><b></b></div>`;
    if (m.ballast <= 0) html += '<div class="note">No ballast left: this car is heavier than the minimum.</div>';
    html += '</div>';
    $('massUI').innerHTML = html;
  }

  // ------------------------------------------------------------------ menus and dialogs
  toggleMenu() {
    const m = $('designMenu');
    if (!m.hidden) { m.hidden = true; return; }
    m.innerHTML = '';
    for (const s of this.store.slots) {
      const b = el('button', s.id === this.store.current ? 'cur' : '');
      const ago = this.ago(s.t);
      b.innerHTML = `<span><i class="dot" style="background:${esc(s.spec.color)}"></i>${esc(s.spec.name)}</span><span class="meta">${ago}</span>`;
      b.onclick = () => { m.hidden = true; if (s.id !== this.store.current) this.load(s.id); };
      m.appendChild(b);
    }
    m.appendChild(el('div', 'note', `&nbsp;${this.store.slots.length} of ${MAX_SLOTS} design slots used`));
    m.hidden = false;
  }
  ago(t) {
    const s = (Date.now() - (t || 0)) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' days ago';
  }
  dialog(html) {
    const back = $('dialog');
    back.querySelector('.dialog').innerHTML = html;
    back.hidden = false;
    back.onclick = (e) => { if (e.target === back) back.hidden = true; };
    return back.querySelector('.dialog');
  }
  closeDialog() { $('dialog').hidden = true; }
  message(title, text) {
    const d = this.dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="ok">OK</button></div>`);
    d.querySelector('.ok').onclick = () => this.closeDialog();
  }
  newDialog() {
    if (this.store.slots.length >= MAX_SLOTS) return this.message('All 10 slots are used', 'Delete a design first to make room for a new one.');
    const blurbs = { balanced: 'A bit of everything. A good place to start.', lowdrag: 'Small wings, slim body. Fast on the straights.',
      downforce: 'Big wings, more rake. Grips in the corners.' };
    let cards = '';
    for (const [k, name] of Object.entries(TEMPLATE_NAMES)) {
      const t = templateSpec(k);
      cards += `<button class="card" data-k="${k}"><span class="sw" style="background:${t.color}"></span><b>${esc(name)}</b><small>${esc(blurbs[k])}</small></button>`;
    }
    const d = this.dialog(`<h2>New design</h2><p>Every design starts from a legal template car. Reshape it however you like.</p>
      <div class="cards">${cards}</div><div class="row"><button class="cancel">Cancel</button></div>`);
    d.querySelector('.cancel').onclick = () => this.closeDialog();
    for (const b of d.querySelectorAll('.card')) {
      b.onclick = () => {
        const s = templateSpec(b.dataset.k);
        s.name = this.uniqueName(s.name);
        this.closeDialog();
        this.addSlot(s);
      };
    }
  }
  deleteDialog() {
    const d = this.dialog(`<h2>Delete "${esc(this.spec.name)}"?</h2><p>This design will be gone for good.</p>
      <div class="row"><button class="cancel">Keep it</button><button class="danger">Delete</button></div>`);
    d.querySelector('.cancel').onclick = () => this.closeDialog();
    d.querySelector('.danger').onclick = () => {
      this.closeDialog();
      this.store.slots = this.store.slots.filter(s => s.id !== this.store.current);
      if (!this.store.slots.length) { this.addSlot(templateSpec('balanced'), true); return; }
      this.load(this.store.slots[0].id);
    };
  }

  // ------------------------------------------------------------------ keys
  bindKeys() {
    addEventListener('keydown', (e) => {
      if (this.drive && this.drive.isOpen) return;   // the test track has its own keys (drive/controls.js)
      const t = e.target, tag = (t.tagName || '').toLowerCase();
      const typing = (tag === 'input' && t.type !== 'range' && t.type !== 'color') || tag === 'textarea';
      if (typing || !$('dialog').hidden) return;
      const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (tag === 'input' || ctrl) return;   // sliders keep their own arrow keys
      if (this.tunnel && this.tunnel.isOpen) { if (e.key === 'Escape') this.tunnel.close(); return; }
      const b = this.board, pb = this.paintBoard;
      if (!$('paintBoard').hidden) {   // painting
        if ((e.key === 'Delete' || e.key === 'Backspace') && pb.selDecal && pb.tool === 'text') { e.preventDefault(); pb.deleteDecal(pb.selDecal); }
        if (k === 'f') pb.fit();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (b.sel) { e.preventDefault(); b.deleteSelected(); } return; }
      if (e.key === 'Escape') { b.sel = null; b.redraw(); return; }
      if (k === 'f') { b.fit(); return; }
      const pk = Object.keys(PART_NAMES)[+e.key - 1];
      if (/^[1-5]$/.test(e.key) && pk) { this.showPart(pk); return; }
      if (b.nudgeKey(k, e.shiftKey ? 0.05 : 0.01)) e.preventDefault();
    });
  }
}
