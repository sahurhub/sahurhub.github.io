// SLIP STREAM - the wind tunnel screen: the car side-on in the tunnel room, the live airflow around it (flow.js),
// and the measured numbers (aero/model.js through the garage's AeroService). Opened from the garage; it borrows the
// garage's renderer, design, paint and sliders, so undo and saving work the same here.
import * as THREE from 'three';
import { Flow, QUALITY } from './flow.js';
import { sideShapes, rasterize, TUNNEL } from '../aero/shape2d.js';
import { atSpeed, topSpeed } from '../aero/model.js';
import { assembleCar } from '../car/assemble.js';
import { loadGLB, loadEnv } from '../assets.js';
import { TYRE_R } from '../car/regs.js';
import { QKEY, autoQuality } from '../quality.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (v) => Math.round(v).toLocaleString('en-GB');
const MODES = [['Smoke', 0], ['Pressure', 1], ['Speed', 2], ['Smoke + pressure', 3]];
const VIEW = { w: 9.6, cx: 1.3, ground: 0.2 };   // metres across, centre x, where the floor sits (share of the height)

export class Tunnel {
  static async create(garage, ui) {
    const [room, env] = await Promise.all([loadGLB('tunnel.glb'), loadEnv('env_tunnel.jpg')]);
    return new Tunnel(garage, room, env, ui);
  }

  constructor(garage, room, env, ui) {
    this.g = garage;
    this.renderer = garage.renderer;
    this.isOpen = false;
    this.kmh = +(localStorage.getItem('slipstream.wind') || 250);
    this.mode = +(localStorage.getItem('slipstream.tunnelMode') || 3);
    this.qPick = localStorage.getItem(QKEY) || 'auto';

    // scene: the baked room, the car, the airflow picture
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111214);
    scene.environment = env;
    scene.add(room);
    const sun = new THREE.DirectionalLight(0xffffff, 1.1);
    sun.position.set(2, 8, -4);
    scene.add(sun, new THREE.HemisphereLight(0xdfe8ff, 0x303034, 0.4));
    this.belts = [];
    room.traverse(o => { if (o.isMesh && o.userData.ss_scroll) this.belts.push(o.material); });
    this.camera = new THREE.OrthographicCamera(-5, 5, 3, -3, 0.1, 100);

    this.flow = new Flow(this.renderer, this.qPick === 'auto' ? autoQuality() : this.qPick);
    this.flow.setWind(this.kmh);
    this.flow.setMode(this.mode);
    scene.add(this.flow.plane);

    this.buildUI(ui);
    this.view = $('tunnelView');
    new ResizeObserver(() => { if (this.isOpen) this.resize(); }).observe(this.view);
    this.bindPointer();
    garage.aero.onUpdate(() => { if (this.isOpen) this.showNumbers(); });
    this.needBuild = true;
    this.needMask = true;
  }

  // ------------------------------------------------------------------ open / close
  open() {
    this.isOpen = true;
    $('stage').hidden = true; $('side').hidden = true;
    $('tunnel').hidden = false; $('tunnelSide').hidden = false;
    $('crumb').textContent = 'Wind tunnel';
    const b = $('tunnelBtn');
    b.textContent = 'Back to garage'; b.title = 'Back to the garage (Esc)'; b.classList.add('on');
    this.view.prepend(this.renderer.domElement);
    this.g.controls.enabled = false;
    this.needBuild = true; this.needMask = true;
    this.last = performance.now();
    this.fpsN = 0; this.fpsT = this.last; this.slow = 0;
    this.resize();
    this.syncWind();
    this.showNumbers();
    this.g.aero.request(this.g.spec, 0);
  }
  close() {
    this.isOpen = false;
    this.flow.setWand(0, 0, false);
    $('tunnel').hidden = true; $('tunnelSide').hidden = true;
    $('stage').hidden = false; $('side').hidden = false;
    $('crumb').textContent = 'Garage';
    const b = $('tunnelBtn');
    b.textContent = 'Wind tunnel'; b.title = 'Test the car in the wind tunnel'; b.classList.remove('on');
    $('view3d').prepend(this.renderer.domElement);
    this.g.controls.enabled = true;
    this.g.needBuild = true;
    this.g.resize3d();
    this.g.board.resize(); this.g.paintBoard.resize();
  }

  // the design changed (a slider here, undo, or the garage)
  specChanged() {
    this.needBuild = true;
    this.needMask = true;
    if (this.isOpen) this.showNumbers();
  }

  resize() {
    const r = this.view.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    this.renderer.setSize(w, h);
    const aspect = w / h;
    const W = Math.max(VIEW.w, 3.7 * aspect), H = W / aspect;
    const c = this.camera;
    c.left = -W / 2; c.right = W / 2; c.top = H / 2; c.bottom = -H / 2;
    const cy = (0.5 - VIEW.ground) * H;
    c.position.set(VIEW.cx, cy, -20);
    c.lookAt(VIEW.cx, cy, 0);
    c.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ every frame
  buildCar() {
    this.needBuild = false;
    const old = this.car;
    try {
      this.g.paint.color.set(this.g.spec.color);
      this.car = assembleCar(this.g.lib, this.g.spec, { paint: this.g.paint });
    } catch (e) { console.error(e); return; }
    this.scene.add(this.car);
    if (old) { this.scene.remove(old); old.userData.dispose(); }
  }
  updateMask() {
    this.needMask = false;
    const grid = rasterize(sideShapes(this.g.spec), this.flow.NX, this.flow.NY);
    this.flow.setMask(grid.mask);
  }
  // how fast the air moves on screen (m/s): slow motion, so the smoke can be followed
  visSpeed() { return 2.4 * Math.max(30, this.kmh) / 250; }

  frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.needBuild) this.buildCar();
    if (this.needMask) this.updateMask();
    this.flow.update(dt, this.visSpeed());
    const v = this.visSpeed();
    for (const m of this.belts) if (m.map) m.map.offset.x += v * dt / 2;
    if (this.car) for (const w of this.car.userData.wheels) w.g.rotation.z -= v * dt / TYRE_R;
    this.renderer.render(this.scene, this.camera);
    // frame rate, and Auto quality stepping down if the computer struggles
    this.fpsN++;
    if (now - this.fpsT > 1000) {
      const fps = Math.round(this.fpsN * 1000 / (now - this.fpsT));
      this.fpsN = 0; this.fpsT = now;
      const q = QUALITY[this.flow.quality];
      $('tStats').textContent = `${fps} fps  |  air grid ${q.NX} x ${q.NY} (${q.label}${this.qPick === 'auto' ? ', auto' : ''})`;
      if (this.qPick === 'auto' && document.visibilityState === 'visible' && fps > 3 && fps < 40) {
        if (++this.slow >= 3) {
          this.slow = 0;
          const down = { high: 'medium', medium: 'low' }[this.flow.quality];
          if (down) this.setQuality(down);
        }
      } else this.slow = 0;
    }
  }

  setQuality(name) {
    this.flow.setQuality(name);
    this.needMask = true;
  }

  // ------------------------------------------------------------------ smoke wand
  bindPointer() {
    const cv = this.renderer.domElement, p = new THREE.Vector3();
    const at = (e) => {
      const r = cv.getBoundingClientRect();
      p.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1, 0).unproject(this.camera);
      return [(TUNNEL.xUp - p.x) / TUNNEL.len, p.y / TUNNEL.height];
    };
    cv.addEventListener('pointerdown', (e) => {
      if (!this.isOpen || e.button !== 0) return;
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
      this.flow.setWand(...at(e), true);
      $('tHint').classList.add('used');
    });
    cv.addEventListener('pointermove', (e) => { if (this.isOpen && this.flow.wand.z > 0) this.flow.setWand(...at(e), true); });
    const up = () => this.flow.setWand(0, 0, false);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------------ panel
  buildUI(ui) {
    // view buttons
    const modes = $('tModes');
    this.modeBtns = [];
    for (const [label, m] of MODES) {
      const b = el('button', m === this.mode ? 'on' : '', label);
      b.onclick = () => {
        this.mode = m; this.flow.setMode(m);
        localStorage.setItem('slipstream.tunnelMode', String(m));
        for (const x of this.modeBtns) x.classList.toggle('on', x === b);
        this.showKey();
      };
      this.modeBtns.push(b);
      modes.appendChild(b);
    }
    this.showKey();

    const side = $('tunnelUI');
    // wind
    const wg = el('div', 'group');
    wg.appendChild(el('h4', null, 'Wind'));
    const row = el('div', 'slider');
    const inp = el('input');
    Object.assign(inp, { type: 'range', min: 50, max: 350, step: 10, value: this.kmh });
    const out = el('output', null, this.kmh + ' km/h');
    inp.oninput = () => {
      this.kmh = +inp.value; out.textContent = this.kmh + ' km/h';
      this.flow.setWind(this.kmh);
      localStorage.setItem('slipstream.wind', String(this.kmh));
      this.showNumbers();
    };
    row.append(el('label', null, 'Wind speed'), inp, out);
    wg.appendChild(row);
    this.windIn = inp; this.windOut = out;
    wg.appendChild(el('div', 'note', 'Faster wind: more downforce and more drag (both grow with speed squared). The numbers Cd and Cl stay the same.'));
    // quality and smoke
    const qr = el('div', 'row2');
    const sel = el('select', 'qsel');
    for (const [k, label] of [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]) {
      const o = el('option', null, label); o.value = k; sel.appendChild(o);
    }
    sel.value = this.qPick;
    sel.onchange = () => {
      this.qPick = sel.value;
      localStorage.setItem(QKEY, this.qPick);
      this.setQuality(this.qPick === 'auto' ? autoQuality() : this.qPick);
    };
    qr.append(el('span', null, 'Airflow quality'), sel);
    wg.appendChild(qr);
    wg.appendChild(el('div', 'note', 'Lower quality runs faster on a Chromebook. It only changes the picture, never the numbers.'));
    const cb = el('button', null, 'Clear smoke');
    cb.onclick = () => this.flow.clearSmoke();
    const br = el('div', 'btnRow');
    br.appendChild(cb);
    wg.appendChild(br);
    side.appendChild(wg);

    // what each part does
    this.breakBox = el('div', 'group');
    side.appendChild(this.breakBox);

    // the parts and setup sliders (the garage's own, so undo and saving work)
    const adj = el('div');
    adj.appendChild(el('div', 'subhead', 'Adjust the car'));
    for (const g of ui.parts) adj.appendChild(this.g.group(g));
    for (const g of ui.setup) adj.appendChild(this.g.group(g));
    side.appendChild(adj);
    side.appendChild(el('div', 'note pad', 'Changing the body shape (in the garage) needs a new measurement: it takes a few seconds and runs by itself. Wings, sidepods, floor and ride height update straight away.'));
  }

  syncWind() { this.windIn.value = this.kmh; this.windOut.textContent = this.kmh + ' km/h'; }

  showKey() {
    const k = $('tKey');
    if (this.mode === 0) k.innerHTML = '<b>Smoke</b><span>The smoke lines show where the air goes.</span>';
    else if (this.mode === 2) k.innerHTML = '<b>Air speed</b><i class="grad spd"></i><span class="ends"><span>still</span><span class="at67">same as the wind</span><span>fast</span></span>';
    else k.innerHTML = '<b>Pressure</b><i class="grad prs"></i><span class="ends"><span>low (sucks)</span><span>normal</span><span>high (pushes)</span></span>';
  }

  showNumbers() {
    const spec = this.g.spec, svc = this.g.aero;
    const a = svc.aero(spec), st = svc.status(spec);
    const box = $('tReadout');
    const s = atSpeed(a, this.kmh);
    const card = (label, big, small, cls = '') => `<div class="rd ${cls}"><label>${label}</label><b>${big}</b><small>${small}</small></div>`;
    let html = '';
    if (a.ready) {
      const fr = Math.round(a.front * 100);
      html += card('Drag', 'Cd ' + a.Cd.toFixed(2), `CdA ${a.CdA.toFixed(2)} m&sup2;`);
      html += card('Downforce', 'Cl ' + a.Cl.toFixed(2), `ClA ${a.ClA.toFixed(2)} m&sup2;`);
      html += `<div class="rd"><label>Aero balance</label><b>${fr}% <span>front</span></b>
        <div class="bal"><i style="width:${Math.min(100, Math.max(0, fr))}%"></i><b></b></div></div>`;
      html += card('L/D', a.LD.toFixed(2), 'downforce per drag');
      html += card(`At ${this.kmh} km/h`, `${num(s.downKg)} kg`, `downforce &middot; ${num(s.dragN)} N drag`);
      html += card('Top speed', `${Math.round(topSpeed(a))} km/h`, 'about, on a long straight');
    } else {
      const pc = Math.round((st.progress || 0) * 100);
      html += `<div class="rd wide"><label>Measuring the body shape</label><b>${st.waiting ? 'starting...' : pc + '%'}</b>
        <div class="prog"><i style="width:${pc}%"></i></div><small>The numbers appear when the measurement is done (a few seconds).</small></div>`;
    }
    box.innerHTML = html;

    // per part, at this wind speed
    let t = `<h4>What each part does <span class="dim">at ${this.kmh} km/h</span></h4>`;
    if (a.ready) {
      t += '<table class="mass parts"><tr><th></th><th>Downforce</th><th>Drag</th></tr>';
      for (const p of a.parts) t += `<tr><td>${esc(p.name)}</td><td>${num(p.cl * s.q / 9.81)} kg</td><td>${num(p.cd * s.q)} N</td></tr>`;
      t += `<tr class="total"><td>Whole car</td><td>${num(s.downKg)} kg</td><td>${num(s.dragN)} N</td></tr></table>`;
      t += `<div class="note">Pushing through the air at this speed takes about ${num(s.powerKW)} kW.</div>`;
    } else t += '<div class="note">Waiting for the measurement...</div>';
    if (a.notes.length) t += `<div class="warnBox">${a.notes.map(n => `<p>${esc(n)}</p>`).join('')}</div>`;
    this.breakBox.innerHTML = t;
  }
}
