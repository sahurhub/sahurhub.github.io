// SLIP STREAM - driving controls: keyboard, gamepad (Xbox / PlayStation), mouse steering and steering wheels
// (they arrive through the browser's gamepad system too). Each frame read() gives:
//   { steer -1..1 (+ = left), raw (true: a wheel, the value is the real wheel angle share, no steering help),
//     throttle 0..1, brake 0..1, up, down (gear buttons, true once per press), device }
// Wheels and pedals differ from model to model, so a short set-up (Wheel and pedals in the menu) learns which axis
// is which; it is saved in this browser. Force feedback comes later (DECISIONS.md).

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const PKEY = 'slipstream.pads';
const SKEY = 'slipstream.controls';

export class Controls {
  constructor(target) {
    this.keys = new Set();
    this.kSteer = 0; this.kThr = 0; this.kBrk = 0;
    this.mouse = { x: 0.5, l: false, r: false, inside: false };
    this.prevButtons = new Map();
    this.pressed = { up: false, down: false };
    this.profiles = {};
    try { this.profiles = JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch (e) { /* none yet */ }
    this.settings = { mouse: false, wheelRange: 900, wheelLock: 360 };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch (e) { /* defaults */ }
    this.device = 'keyboard';
    this.lastPad = null;
    this.target = target;
    this.onKey = null;   // (e) => true if the screen used the key itself
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; });
    target.addEventListener('pointermove', (e) => {
      const r = target.getBoundingClientRect();
      this.mouse.x = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      this.mouse.inside = true;
    });
    target.addEventListener('pointerdown', (e) => {
      if (!this.settings.mouse) return;
      if (e.button === 0) this.mouse.l = true;
      if (e.button === 2) this.mouse.r = true;
    });
    addEventListener('pointerup', (e) => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; });
    target.addEventListener('contextmenu', (e) => { if (this.settings.mouse) e.preventDefault(); });
    this.active = false;
  }

  saveSettings() { localStorage.setItem(SKEY, JSON.stringify(this.settings)); }
  saveProfiles() { localStorage.setItem(PKEY, JSON.stringify(this.profiles)); }

  keydown(e) {
    if (!this.active) return;
    const t = e.target, tag = (t.tagName || '').toLowerCase();
    if ((tag === 'input' && t.type !== 'range' && t.type !== 'checkbox') || tag === 'textarea' || tag === 'select') return;
    // a slider that was just used keeps the keys otherwise: driving wins
    if (tag === 'input' && t.type === 'range' && /^(Arrow|Key[WASDQE]|Space)/.test(e.code)) t.blur();
    if (this.onKey && this.onKey(e)) { e.preventDefault(); return; }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') this.pressed.up = true;
    if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyQ') this.pressed.down = true;
    this.device = 'keyboard';
  }

  // the gamepad to use: the last one that moved, else the first connected
  pads() { return navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []; }

  read(dt) {
    const k = this.keys, out = { steer: 0, raw: false, throttle: 0, brake: 0, up: this.pressed.up, down: this.pressed.down, device: this.device };
    this.pressed.up = this.pressed.down = false;
    // keyboard: steering moves smoothly towards full lock and back; pedals ramp in quickly
    const left = k.has('ArrowLeft') || k.has('KeyA'), right = k.has('ArrowRight') || k.has('KeyD');
    const want = (left ? 1 : 0) - (right ? 1 : 0);
    const rate = want === 0 ? 7 : Math.sign(want) !== Math.sign(this.kSteer) ? 9 : 3.2;
    this.kSteer += clamp(want - this.kSteer, -rate * dt, rate * dt);
    const thrK = k.has('ArrowUp') || k.has('KeyW'), brkK = k.has('ArrowDown') || k.has('KeyS') || k.has('Space');
    this.kThr += clamp((thrK ? 1 : 0) - this.kThr, -8 * dt, 6 * dt);
    this.kBrk += clamp((brkK ? 1 : 0) - this.kBrk, -10 * dt, 8 * dt);
    out.steer = this.kSteer; out.throttle = this.kThr; out.brake = this.kBrk;

    // mouse: the pointer's place across the picture steers, buttons are the pedals
    if (this.settings.mouse && this.mouse.inside) {
      const m = clamp((0.5 - this.mouse.x) / 0.36, -1, 1);
      if (!left && !right) out.steer = Math.sign(m) * Math.pow(Math.abs(m), 1.3);
      if (this.mouse.l) out.throttle = 1;
      if (this.mouse.r) out.brake = 1;
      if (!thrK && !brkK && !left && !right) out.device = 'mouse';
    }

    // gamepads and wheels: the one that moved last steers, unless the keyboard was used since then
    for (const gp of this.pads()) {
      const p = this.readPad(gp);
      if (!p) continue;
      if (p.moved) { this.lastPad = gp.id; this.device = p.wheel ? 'wheel' : 'gamepad'; }
      out.throttle = Math.max(out.throttle, p.throttle);
      out.brake = Math.max(out.brake, p.brake);
      if (p.up) out.up = true;
      if (p.down) out.down = true;
      if (this.lastPad !== gp.id || (this.device !== 'wheel' && this.device !== 'gamepad')) continue;
      if (!left && !right) { out.steer = p.steer; out.raw = p.wheel; }
      out.device = this.device;
    }
    return out;
  }

  // one gamepad: its own set-up if it has one, else the standard layout
  readPad(gp) {
    const prof = this.profiles[gp.id];
    const prev = this.prevButtons.get(gp.index) || [];
    const btn = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
    const edge = (i) => i >= 0 && btn(i) && !prev[i];
    let res;
    if (prof) {
      const ax = (i) => (gp.axes[i] !== undefined ? gp.axes[i] : 0);
      const pedal = (p) => p ? clamp((ax(p.axis) - p.rest) / ((p.full - p.rest) || 1), 0, 1) : 0;
      let steer = prof.steer ? clamp((ax(prof.steer.axis) - prof.steer.centre) / ((prof.steer.left - prof.steer.centre) || 1), -1, 1) : 0;
      if (prof.wheel) {
        // the wheel's real angle against the chosen lock (full steering lock at wheelLock degrees of wheel turn)
        steer = clamp(steer * this.settings.wheelRange / this.settings.wheelLock, -1, 1);
      } else {
        const d = 0.07, a = Math.abs(steer);
        steer = a < d ? 0 : Math.sign(steer) * Math.pow((a - d) / (1 - d), 1.5);
      }
      res = { wheel: !!prof.wheel, steer, throttle: pedal(prof.throttle), brake: pedal(prof.brake),
        up: edge(prof.up !== undefined ? prof.up : -1), down: edge(prof.down !== undefined ? prof.down : -1) };
    } else if (gp.mapping === 'standard') {
      const x = -(gp.axes[0] || 0), d = 0.08, a = Math.abs(x);
      const steer = a < d ? 0 : Math.sign(x) * Math.pow((a - d) / (1 - d), 1.5);
      const tv = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
      res = { wheel: false, steer, throttle: Math.max(tv(7), btn(0) ? 1 : 0), brake: Math.max(tv(6), btn(2) ? 1 : 0),
        up: edge(5) || edge(3), down: edge(4) || edge(1) };
    } else {
      // an unknown wheel before its set-up: the first axis steers, nothing else is guessed
      res = { wheel: true, steer: clamp(-(gp.axes[0] || 0) * this.settings.wheelRange / this.settings.wheelLock, -1, 1),
        throttle: 0, brake: 0, up: false, down: false, unknown: true };
    }
    // did anything move clearly (not just a little noise)? That picks which device is in use.
    if (!this.ref) this.ref = new Map();
    const ref = this.ref.get(gp.index);
    const now = { axes: [...gp.axes], btn: gp.buttons.map(b => b.pressed) };
    let moved = false;
    if (ref) {
      moved = now.axes.some((v, i) => i < 8 && Math.abs(v - (ref.axes[i] || 0)) > 0.12) || now.btn.some((b, i) => b && !ref.btn[i]);
      if (moved) this.ref.set(gp.index, now); else ref.btn = now.btn;
    } else this.ref.set(gp.index, now);
    res.moved = moved;
    this.prevButtons.set(gp.index, gp.buttons.map(b => b.pressed || b.value > 0.5));
    return res;
  }

  hasUnknownWheel() {
    return this.pads().some(gp => !this.profiles[gp.id] && gp.mapping !== 'standard');
  }
}

// ------------------------------------------------------------------------------------------------ set-up steps
// A small step-by-step helper for the Wheel and pedals dialog. It watches one gamepad and learns which axis or
// button moves for each step. host: the element to draw into. done(profile) / cancel().
export class PadSetup {
  constructor(controls, host, done) {
    this.c = controls; this.host = host; this.done = done;
    this.steps = [
      { key: 'rest', text: 'Let go of the wheel or stick and both pedals, then press Next.' },
      { key: 'steer', text: 'Turn the wheel (or push the stick) all the way to the LEFT and hold it, then press Next.' },
      { key: 'throttle', text: 'Press the throttle pedal (or trigger) all the way down.', auto: 'axis' },
      { key: 'brake', text: 'Now press the brake pedal (or trigger) all the way down.', auto: 'axis' },
      { key: 'up', text: 'Press the button or paddle for gear UP (or press Skip).', auto: 'button' },
      { key: 'down', text: 'Press the button or paddle for gear DOWN (or press Skip).', auto: 'button' },
    ];
    this.i = 0;
    this.prof = {};
    this.pad = null;
    this.draw();
    this.timer = setInterval(() => this.tick(), 50);
  }
  pick() {
    const pads = this.c.pads();
    if (!pads.length) return null;
    // the one that moved most recently, or the first
    return pads.find(p => p.id === this.c.lastPad) || pads[0];
  }
  draw(msg = '') {
    const s = this.steps[this.i];
    const gp = this.pick();
    this.host.innerHTML = `<p class="note">${gp ? 'Found: <b>' + escapeHtml(gp.id.slice(0, 60)) + '</b>' : 'No wheel or gamepad found yet. Plug it in and press any button on it.'}</p>
      <div class="padStep"><b>Step ${this.i + 1} of ${this.steps.length}</b><p>${s.text}</p><p class="note">${msg}</p></div>
      <div class="row"><button class="cancel">Cancel</button>${s.auto === 'button' ? '<button class="skip">Skip</button>' : ''}${s.auto ? '' : '<button class="next on">Next</button>'}</div>`;
    const q = (c) => this.host.querySelector(c);
    q('.cancel').onclick = () => this.stop(false);
    if (q('.skip')) q('.skip').onclick = () => this.advance();
    if (q('.next')) q('.next').onclick = () => this.next();
  }
  next() {
    const gp = this.pick();
    if (!gp) { this.draw('Nothing found yet.'); return; }
    this.pad = gp;
    const s = this.steps[this.i];
    if (s.key === 'rest') {
      this.rest = [...gp.axes];
      this.restButtons = gp.buttons.map(b => b.pressed);
    } else if (s.key === 'steer') {
      let best = -1, bd = 0.3;
      gp.axes.forEach((v, j) => { const d = Math.abs(v - this.rest[j]); if (d > bd) { bd = d; best = j; } });
      if (best < 0) { this.draw('No axis moved enough. Turn it further and press Next again.'); return; }
      this.prof.steer = { axis: best, centre: this.rest[best], left: gp.axes[best] };
      // wheels have pedals on their own axes and no standard layout; gamepads use the standard layout
      this.prof.wheel = gp.mapping !== 'standard';
    }
    this.advance();
  }
  advance() {
    this.i++;
    if (this.i >= this.steps.length) { this.stop(true); return; }
    this.draw();
  }
  tick() {
    const gp = this.pick();
    const s = this.steps[this.i];
    const id = gp ? gp.id : '';
    if (id !== this.shownId) { this.shownId = id; this.draw(); }
    if (!gp || !s || !s.auto || !this.rest) return;
    if (s.auto === 'axis') {
      let best = -1, bd = 0.6;
      gp.axes.forEach((v, j) => {
        if (this.prof.steer && j === this.prof.steer.axis) return;
        if (this.prof.throttle && j === this.prof.throttle.axis) return;
        const d = Math.abs(v - this.rest[j]); if (d > bd) { bd = d; best = j; }
      });
      if (best >= 0) {
        // wait for it to settle at the bottom
        if (this.cand && this.cand.axis === best && Math.abs(gp.axes[best] - this.cand.v) < 0.02) {
          if (++this.cand.n > 6) { this.prof[s.key] = { axis: best, rest: this.rest[best], full: gp.axes[best] }; this.cand = null; this.waitRelease = best; this.advance(); }
        } else this.cand = { axis: best, v: gp.axes[best], n: 0 };
      }
      // standard gamepads have the triggers as buttons with a value
      if (gp.mapping === 'standard') {
        const j = s.key === 'throttle' ? 7 : 6;
        if (gp.buttons[j] && gp.buttons[j].value > 0.8) { this.prof[s.key] = null; this.prof.std = true; this.advance(); }
      }
    } else {
      gp.buttons.forEach((bt, j) => {
        if (bt.pressed && !this.restButtons[j] && !this.held) {
          if (s.key === 'down' && this.prof.up === j) return;
          this.prof[s.key] = j; this.held = true; this.advance();
        }
      });
      if (!gp.buttons.some(b => b.pressed)) this.held = false;
    }
  }
  stop(ok) {
    clearInterval(this.timer);
    if (ok && this.pad) {
      if (this.prof.std) { delete this.c.profiles[this.pad.id]; }   // a standard gamepad works as it is
      else { this.c.profiles[this.pad.id] = this.prof; }
      this.c.saveProfiles();
    }
    this.done(ok);
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
