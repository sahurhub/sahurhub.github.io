// SLIP STREAM - a car's livery: two paint layers (side view and top view) plus numbers / text ("decals").
// The paint is projected straight through the car (paint.js), so the right side shows the left side's paint.
// Decals are kept apart from the paint so they can be drawn turned round on the right side and still read the right
// way. Saved in the design as two small PNG pictures and the decal list.
import * as THREE from 'three';
import { LIVERY } from './paint.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const DECAL_FONT = (px) => `italic 900 ${px}px system-ui, "Segoe UI", Arial, sans-serif`;
const PPM = LIVERY.SIDE_PX[0] / (LIVERY.X1 - LIVERY.X0);   // pixels per metre (same both ways in both pictures)

export class Livery {
  constructor() {
    const [sw, sh] = LIVERY.SIDE_PX, [tw, th] = LIVERY.TOP_PX;
    this.layer = { side: mk(sw, sh), top: mk(tw, th) };        // the paint
    this.out = { side: mk(sw, sh), sideR: mk(sw, sh), top: mk(tw, th) };   // paint + decals, used by the car
    this.decals = [];
    this.painted = { side: false, top: false };
    this.tex = {};
    for (const k of ['side', 'sideR', 'top']) {
      const t = new THREE.CanvasTexture(this.out[k]);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      this.tex[k] = t;
    }
    this.key = 'null';
  }
  get ppm() { return PPM; }

  // drawing-frame point -> pixel in a layer (side: (x, height), top: (x, z) with z > 0 = the car's right)
  px(view, x, v) {
    const L = this.layer[view];
    const u = (LIVERY.X1 - x) * PPM;
    const y = view === 'side' ? (LIVERY.SIDE_H - v) * PPM : (LIVERY.TOP_W - v) * PPM;
    return [u, Math.min(L.height * 4, Math.max(-L.height * 3, y))];
  }
  isEmpty() { return !this.painted.side && !this.painted.top && !this.decals.length; }

  clear(view) {
    for (const v of (view ? [view] : ['side', 'top'])) {
      const L = this.layer[v];
      L.getContext('2d').clearRect(0, 0, L.width, L.height);
      this.painted[v] = false;
    }
    if (!view) this.decals = [];
    else this.decals = this.decals.filter(d => d.view !== view);
  }

  // build the pictures the car uses: paint, then decals (turned round on the right side)
  compose() {
    for (const [k, view] of [['side', 'side'], ['sideR', 'side'], ['top', 'top']]) {
      const c = this.out[k], g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(this.layer[view], 0, 0);
      for (const d of this.decals) if (d.view === view) this.drawDecal(g, d, k === 'sideR');
      this.tex[k].needsUpdate = true;
    }
  }
  drawDecal(g, d, flip = false) {
    const [u, v] = this.px(d.view, d.x, d.v);
    const hp = Math.max(4, d.h * PPM);
    g.save();
    g.translate(u, v);
    if (flip) g.scale(-1, 1);
    g.font = DECAL_FONT(hp);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (d.outline) { g.lineWidth = hp * 0.12; g.strokeStyle = d.outlineColor || '#000000'; g.lineJoin = 'round'; g.strokeText(d.text, 0, 0); }
    g.fillStyle = d.color;
    g.fillText(d.text, 0, 0);
    g.restore();
  }
  // size of a decal in metres (for picking it up)
  decalSize(d) {
    const g = this.out.side.getContext('2d');
    g.save();
    g.font = DECAL_FONT(100);
    const w = g.measureText(d.text).width / 100 * d.h;
    g.restore();
    return [w, d.h];
  }

  // saved form: { side, top: PNG data URLs or null, decals }
  serialize() {
    if (this.isEmpty()) return null;
    return {
      side: this.painted.side ? this.layer.side.toDataURL('image/png') : null,
      top: this.painted.top ? this.layer.top.toDataURL('image/png') : null,
      decals: this.decals.map(d => ({ ...d })),
    };
  }
  async load(data) {
    const tok = this.tok = (this.tok || 0) + 1;
    this.key = JSON.stringify(data || null);
    const imgs = {};
    for (const view of ['side', 'top']) {
      if (!data || !data[view]) continue;
      const img = new Image();
      img.src = data[view];
      try { await img.decode(); imgs[view] = img; } catch (e) { /* bad picture: leave that view blank */ }
    }
    if (tok !== this.tok) return;   // a newer load started meanwhile
    this.clear();
    for (const view of Object.keys(imgs)) {
      this.layer[view].getContext('2d').drawImage(imgs[view], 0, 0);
      this.painted[view] = true;
    }
    this.decals = ((data && data.decals) || []).map(d => ({ ...d }));
    this.compose();
    if (this.onload) this.onload();
  }
}
