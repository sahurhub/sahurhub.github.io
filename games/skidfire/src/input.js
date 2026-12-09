// SKIDFIRE - keyboard and mouse. Every key change is kept with its exact time and handed to the movement step it belongs to,
// so a slide timed well is timed well on a slow computer too.
import { K } from '../shared/config.js';

const KEYS = { KeyW: K.F, ArrowUp: K.F, KeyS: K.B, ArrowDown: K.B, KeyA: K.L, ArrowLeft: K.L, KeyD: K.R, ArrowRight: K.R, Space: K.JUMP, KeyC: K.C, ShiftLeft: K.WALK, ShiftRight: K.WALK, KeyR: K.RELOAD, KeyF: K.INSPECT, KeyE: K.USE, Digit1: K.SLOT1, Digit2: K.SLOT2, Digit3: K.SLOT3, Numpad1: K.SLOT1, Numpad2: K.SLOT2, Numpad3: K.SLOT3, mouse0: K.FIRE, mouse2: K.ALT };
const DEG = Math.PI / 180, TOP = 89 * DEG;

export class Input {
  constructor(el, free) {
    this.el = el; this.free = free;                 // free: test pages play without catching the mouse
    this.on = false; this.sens = 1.5; this.scale = 1; this.typing = false;          // typing: the chat box is open, so no game controls
    this.yaw = this.pitch = 0; this.turnX = this.turnY = 0;
    this.held = 0; this.queue = []; this.down = new Set(); this.raw = true; this.tab = false;
    this.onLock = () => {}; this.onFail = () => {}; this.onKey = () => {};

    addEventListener('keydown', (e) => {
      if (!this.on || this.typing) return;
      const b = KEYS[e.code];
      if (b || e.code === 'Tab') e.preventDefault();
      if (e.code === 'Tab') { this.tab = true; return; }                  // the scores show while Tab is held
      if (e.repeat || e.ctrlKey || e.metaKey) return;
      if (b) this.change(e.code, b, true, e.timeStamp); else if (this.onKey(e.code)) e.preventDefault();      // (so the key that opens the chat is not typed into it)
    });
    addEventListener('keyup', (e) => { if (e.code === 'Tab') this.tab = false; const b = KEYS[e.code]; if (b) this.change(e.code, b, false, e.timeStamp); });
    addEventListener('mousedown', (e) => { if (this.on && !this.typing && this.caught()) { e.preventDefault(); const b = KEYS['mouse' + e.button]; if (b) this.change('mouse' + e.button, b, true, e.timeStamp); } });
    addEventListener('mouseup', (e) => { const b = KEYS['mouse' + e.button]; if (b) this.change('mouse' + e.button, b, false, e.timeStamp); });
    addEventListener('contextmenu', (e) => { if (this.on) e.preventDefault(); });
    addEventListener('blur', () => this.clear());
    addEventListener('mousemove', (e) => {
      if (!this.on || this.typing || !this.caught()) return;
      const dx = e.movementX, dy = e.movementY;
      if (!this.raw && Math.abs(dx) + Math.abs(dy) > 700) return;       // some browsers report one huge jump now and then
      this.look(dx, dy);
    });
    document.addEventListener('pointerlockchange', () => this.onLock(this.locked()));
    document.addEventListener('pointerlockerror', () => { if (!this.trying) this.onFail(); });
  }

  look(dx, dy) {
    const k = 0.022 * DEG * this.sens * this.scale;
    this.yaw -= dx * k; if (this.yaw > Math.PI) this.yaw -= 2 * Math.PI; else if (this.yaw < -Math.PI) this.yaw += 2 * Math.PI;
    this.pitch = Math.max(-TOP, Math.min(TOP, this.pitch - dy * k));
    this.turnX += dx; this.turnY += dy;
  }

  locked() { return document.pointerLockElement === this.el; }
  caught() { return this.free || this.locked(); }
  // Catch the mouse. Asks for plain mouse movement (no acceleration by the computer) and takes the normal kind if there is none.
  async catch() {
    if (this.free) { this.onLock(true); return; }
    this.trying = true;
    try {
      try { this.raw = true; await this.el.requestPointerLock({ unadjustedMovement: true }); }
      catch (e) { if (e && e.name === 'NotSupportedError') { this.raw = false; await this.el.requestPointerLock(); } else throw e; }
    } catch { this.onFail(); }
    this.trying = false;
  }
  release() { if (this.locked()) document.exitPointerLock(); }

  change(id, bit, on, t) {
    if (on ? this.down.has(id) : !this.down.has(id)) return;
    if (on) { if (!this.on) return; this.down.add(id); } else this.down.delete(id);
    this.queue.push({ bit, on: on || [...this.down].some((i) => i !== id && KEYS[i] === bit), t });
  }
  clear() { this.down.clear(); this.queue.length = 0; this.held = 0; this.tab = false; }

  // The keys for the movement step that ends at time t. A key changes at most once a step, so a quick tap is never lost.
  take(t) {
    let seen = 0;
    while (this.queue.length) {
      const q = this.queue[0];
      if (q.t > t || (seen & q.bit)) break;
      seen |= q.bit; this.held = q.on ? this.held | q.bit : this.held & ~q.bit; this.queue.shift();
    }
    return this.held;
  }
}
