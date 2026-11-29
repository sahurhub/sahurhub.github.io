// Input: keyboard, mouse (drag to look, click to use, wheel to zoom) and touch (joystick + drag + tap).
// Everything is read once per frame by the game.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.hit = new Set();          // keys pressed this frame
    this.look = { x: 0, y: 0 };
    this.zoom = 0;
    this.clicks = [];
    this.joy = { x: 0, y: 0, active: false };
    this.touchButtons = {};        // name -> held
    this.sens = 1;
    this.invertY = false;
    this.enabled = true;
    this.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.pointers = new Map();

    addEventListener('keydown', (e) => {
      if (this.typing(e)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.hit.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); });
    addEventListener('blur', () => { this.down.clear(); this.joy.x = this.joy.y = 0; });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, btn: e.button, drag: e.button === 2, type: e.pointerType });
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      this.mouseX = e.clientX; this.mouseY = e.clientY;
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (!p.drag && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > (p.type === 'touch' ? 10 : 5)) p.drag = true;
      if (p.drag && this.enabled) {
        const k = (p.type === 'touch' ? 0.0065 : 0.0045) * this.sens;
        this.look.x += dx * k; this.look.y += dy * k * (this.invertY ? -1 : 1);
      }
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && !p.drag && p.btn === 0) this.clicks.push({ x: e.clientX, y: e.clientY });
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom += Math.sign(e.deltaY); }, { passive: false });
  }

  typing(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  // Touch joystick + buttons (created by the HUD).
  bindJoystick(base, knob) {
    let id = null, cx = 0, cy = 0;
    const R = 46;
    const move = (e) => {
      const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / R);
      this.joy.x = (dx / d) * k; this.joy.y = (dy / d) * k;
      knob.style.transform = `translate(${this.joy.x * R}px, ${this.joy.y * R}px)`;
    };
    base.addEventListener('pointerdown', (e) => {
      id = e.pointerId; base.setPointerCapture(id);
      const r = base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      this.joy.active = true; move(e);
    });
    base.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; this.joy.x = this.joy.y = 0; this.joy.active = false; knob.style.transform = ''; };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
  }

  bindButton(el, name, onPress) {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.touchButtons[name] = true; this.hit.add('touch:' + name); onPress?.(); });
    const off = () => { this.touchButtons[name] = false; };
    el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
  }

  key(code) { return this.enabled && this.down.has(code); }
  pressed(code) { return this.enabled && this.hit.has(code); }

  // Movement axis: x = right, y = forward.
  axis() {
    let x = 0, y = 0;
    if (!this.enabled) return { x, y };
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.joy.active) { x += this.joy.x; y -= this.joy.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }

  endFrame() { this.hit.clear(); this.look.x = this.look.y = 0; this.zoom = 0; this.clicks.length = 0; }
}
