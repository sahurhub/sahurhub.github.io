// Floating HTML labels over the 3D view: name tags, customer speech bubbles, delivery markers.
// HTML text is sharp at any resolution and costs no GPU work; the divs are pooled and reused.
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class Labels {
  constructor(root) {
    this.root = root;
    this.pool = [];
    this.used = 0;
    this.enabled = true;
  }

  begin(camera) {
    this.camera = camera; this.used = 0;
    this.w = innerWidth; this.h = innerHeight;
    this.cam = camera.position;
  }

  // kind: name | order | bad | good | helper | marker | house. html is set only when it changes.
  add(x, y, z, kind, html, maxDist = 40) {
    if (!this.enabled && kind !== 'marker') return;
    const dx = x - this.cam.x, dy = y - this.cam.y, dz = z - this.cam.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist > maxDist && kind !== 'marker') return;
    _v.set(x, y, z).project(this.camera);
    let sx = (_v.x * 0.5 + 0.5) * this.w, sy = (-_v.y * 0.5 + 0.5) * this.h;
    const behind = _v.z > 1;
    if (kind === 'marker') {     // markers stick to the screen edge when off-screen
      if (behind) { sx = this.w - sx; sy = this.h - 40; }
      sx = Math.max(30, Math.min(this.w - 30, sx)); sy = Math.max(70, Math.min(this.h - 60, sy));
    } else if (behind || sx < -100 || sx > this.w + 100 || sy < -60 || sy > this.h + 60) return;
    let el = this.pool[this.used];
    if (!el) { el = document.createElement('div'); this.root.appendChild(el); this.pool.push(el); }
    this.used++;
    if (el._kind !== kind) { el.className = 'lbl lbl-' + kind; el._kind = kind; }
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    const fade = kind === 'marker' ? 1 : Math.max(0.25, Math.min(1, (maxDist - dist) / (maxDist * 0.35)));
    el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    el.style.opacity = fade.toFixed(2);
    el.style.display = '';
  }

  end() { for (let i = this.used; i < this.pool.length; i++) if (this.pool[i].style.display !== 'none') this.pool[i].style.display = 'none'; }
}

export function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
