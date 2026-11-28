// Gridline Karting - keyboard and gamepad input.
// W/Up throttle, S/Down brake, A/D or Left/Right steer, Space handbrake, R reset, C camera,
// Esc pause, Q (hold) look behind, hold the right mouse button (or right stick) to look around.
// Gamepad: RT throttle, LT brake, left stick steer, A handbrake, Y camera, B look behind,
// Back reset, Start pause, right stick look around.
import { clamp } from './util.js';
import { Emitter } from './util.js';
import { settings } from './settings.js';

const KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  lookBack: ['KeyQ'],
};
const PRESS = { KeyR: 'reset', KeyC: 'camera', Escape: 'pause', KeyP: 'pause', KeyM: 'mirror', KeyT: 'chat', Enter: 'chat', KeyF: 'fps' };

export class Input extends Emitter {
  constructor() {
    super();
    this.down = new Set();
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false, lookBack: false, lookX: 0, lookY: 0, analog: false };
    this.keySteer = 0;
    this.enabled = true;     // false while typing in a text box
    this.mouseLook = false;
    this.mouse = { x: 0, y: 0 };
    this.padPrev = [];
    addEventListener('keydown', (e) => {
      if (this.typing(e)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat && PRESS[e.code]) this.emit('press', PRESS[e.code], e);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); });
    addEventListener('blur', () => { this.down.clear(); });
    addEventListener('contextmenu', (e) => { if (this.mouseLookTarget && e.target === this.mouseLookTarget) e.preventDefault(); });
    addEventListener('mousedown', (e) => { if (e.button === 2 && this.mouseLookTarget && e.target === this.mouseLookTarget) { this.mouseLook = true; this.mouse.x = 0; this.mouse.y = 0; } });
    addEventListener('mouseup', (e) => { if (e.button === 2) this.mouseLook = false; });
    addEventListener('mousemove', (e) => {
      if (!this.mouseLook) return;
      this.mouse.x = clamp(this.mouse.x + e.movementX / 300, -1, 1);
      this.mouse.y = clamp(this.mouse.y + e.movementY / 300, -1, 1);
    });
  }

  typing(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  any(list) { for (const k of list) if (this.down.has(k)) return true; return false; }

  /** Read everything once per frame. dt in seconds. */
  poll(dt) {
    const s = this.state;
    const kbT = this.any(KEYS.throttle) ? 1 : 0;
    const kbB = this.any(KEYS.brake) ? 1 : 0;
    const l = this.any(KEYS.left), r = this.any(KEYS.right);
    const target = (l ? 1 : 0) - (r ? 1 : 0); // +1 = left
    // keyboard steering ramps in and out so a tap is a small correction
    const sp = settings.get('steerSpeed') || 1;
    const rateIn = 3.2 * sp, rateOut = 5.5 * sp;
    if (target === 0) {
      const d = rateOut * dt;
      this.keySteer = Math.abs(this.keySteer) <= d ? 0 : this.keySteer - Math.sign(this.keySteer) * d;
    } else {
      const rate = Math.sign(target) !== Math.sign(this.keySteer) && this.keySteer !== 0 ? rateOut : rateIn;
      this.keySteer = clamp(this.keySteer + Math.sign(target - this.keySteer) * Math.min(Math.abs(target - this.keySteer), rate * dt), -1, 1);
    }
    let throttle = kbT, brake = kbB, steer = this.keySteer;
    let handbrake = this.any(KEYS.handbrake), lookBack = this.any(KEYS.lookBack);
    let lookX = this.mouseLook ? this.mouse.x : 0, lookY = this.mouseLook ? this.mouse.y : 0;
    let analog = false;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (p.mapping !== 'standard') {
        // racing wheels (Logitech, Thrustmaster, Fanatec...): wheel = axis 0, pedals measured from where they rest
        if (!/wheel|driving force|G29|G92|G923|thrustmaster|T300|T150|T248|fanatec|moza/i.test(p.id)) continue;
        const rest = this.wheelRest || (this.wheelRest = {});
        const key = p.index;
        if (!rest[key]) rest[key] = p.axes.map((a) => a);
        const R = rest[key];
        const pedal = (i) => {
          if (i >= p.axes.length) return 0;
          const from = R[i], v = p.axes[i];
          const span = Math.abs(from) > 0.5 ? 2 : 1;      // pedals usually rest at +1 or -1
          return clamp(Math.abs(v - from) / span, 0, 1);
        };
        const range = settings.get('wheelRange') || 2.5;
        const ws = clamp(-(p.axes[0] || 0) * range, -1, 1);
        if (Math.abs(ws) > 0.01 || pedal(1) > 0.02 || pedal(2) > 0.02) analog = true;
        steer = Math.abs(ws) > Math.abs(steer) ? ws : steer;
        throttle = Math.max(throttle, pedal(settings.get('pedalsSwapped') ? 2 : 1));
        brake = Math.max(brake, pedal(settings.get('pedalsSwapped') ? 1 : 2));
        const pressed = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
        handbrake = handbrake || pressed(0);
        lookBack = lookBack || pressed(1);
        const prev = this.padPrev[p.index] || [];
        const edge = (i, name) => { if (pressed(i) && !prev[i]) this.emit('press', name, null); };
        edge(3, 'camera'); edge(2, 'reset'); edge(7, 'pause'); edge(9, 'pause'); edge(5, 'camera');
        this.padPrev[p.index] = p.buttons.map((x) => x.pressed);
        continue;
      }
      const b = (i) => (p.buttons[i] ? p.buttons[i].value : 0);
      const pressed = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
      const ax = (i) => { const v = p.axes[i] || 0; return Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92; };
      const pt = b(7), pb = b(6), ps = -ax(0);
      if (pt > 0.02 || pb > 0.02 || Math.abs(ps) > 0) analog = true;
      throttle = Math.max(throttle, pt);
      brake = Math.max(brake, pb);
      if (Math.abs(ps) > Math.abs(steer)) steer = Math.sign(ps) * Math.pow(Math.abs(ps), 1.4);
      handbrake = handbrake || pressed(0);
      lookBack = lookBack || pressed(1);
      if (Math.abs(ax(2)) > 0.1 || Math.abs(ax(3)) > 0.1) { lookX = ax(2); lookY = ax(3); }
      const prev = this.padPrev[p.index] || [];
      const edge = (i, name) => { if (pressed(i) && !prev[i]) this.emit('press', name, null); };
      edge(3, 'camera'); edge(9, 'pause'); edge(8, 'reset');
      this.padPrev[p.index] = p.buttons.map((x) => x.pressed);
    }
    if (!this.enabled) { throttle = 0; brake = 0; steer = 0; handbrake = false; }
    s.throttle = clamp(throttle, 0, 1);
    s.brake = clamp(brake, 0, 1);
    s.steer = clamp(steer, -1, 1);
    s.handbrake = handbrake && settings.get('handbrake');
    s.lookBack = lookBack;
    s.lookX = lookX; s.lookY = lookY;
    s.analog = analog;
    return s;
  }
}
