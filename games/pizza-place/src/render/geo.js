// GeoBuilder: collects lots of coloured boxes into ONE BufferGeometry, so a whole building is a single
// draw call. Colours are stored per vertex. Optionally records solid boxes as collision rectangles.
import * as THREE from 'three';

const _c = new THREE.Color();
// Each face: normal n and two edge directions u, v (u x v = n), so vertices come out counter-clockwise.
const FACES = [
  { k: 'px', n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { k: 'nx', n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { k: 'py', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { k: 'ny', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { k: 'pz', n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { k: 'nz', n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];

export class GeoBuilder {
  // tile: if set, texture coordinates are generated (one texture repeat per `tile` metres), projected
  // from the side each face points to. Used for the textured surfaces (brick, wood, grass, road...).
  constructor(collision = null, tile = 0) {
    this.pos = []; this.nor = []; this.col = []; this.uv = tile ? [] : null; this.tile = tile;
    this.fx = 0; this.fz = 0; this.fr = 0; this.fy = 0;
    this.collision = collision;
  }

  // Everything added after this is moved/rotated by (x, z, rot) and raised by y.
  frame(x = 0, z = 0, rot = 0, y = 0) { this.fx = x; this.fz = z; this.fr = rot; this.fy = y; return this; }

  _push(x, y, z, nx, ny, nz, r, g, b) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(r, g, b);
    if (this.uv) {
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), t = this.tile;
      if (ay >= ax && ay >= az) this.uv.push(x / t, -z / t);
      else if (ax >= az) this.uv.push((nx > 0 ? -z : z) / t, y / t);
      else this.uv.push((nz > 0 ? x : -x) / t, y / t);
    }
  }

  // Merge a model geometry (e.g. from the Blender GLB) at (x, y, z) turned by yaw.
  // opt: tint (multiply colour), solid (add a collision box from its bounds), pad (shrink collider).
  addGeo(geo, x, y, z, yaw = 0, opt = {}) {
    if (!geo) return this;
    const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color, idx = geo.index;
    const rot = this.fr + yaw, c = Math.cos(rot), s = Math.sin(rot);
    const cs = Math.cos(this.fr), sn = Math.sin(this.fr);
    const ox = this.fx + x * cs + z * sn, oz = this.fz - x * sn + z * cs, oy = this.fy + y;
    let tr = 1, tg = 1, tb = 1;
    if (opt.tint != null) { _c.set(opt.tint); tr = _c.r; tg = _c.g; tb = _c.b; }
    const sc = opt.scale || 1;
    const n = idx ? idx.count : P.count;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k;
      const px = P.getX(i) * sc, py = P.getY(i) * sc, pz = P.getZ(i) * sc;
      const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      const r = C ? C.getX(i) : 1, g = C ? C.getY(i) : 1, b = C ? C.getZ(i) : 1;
      this._push(ox + px * c + pz * s, oy + py, oz - px * s + pz * c, nx * c + nz * s, ny, -nx * s + nz * c, r * tr, g * tg, b * tb);
    }
    if (opt.solid && this.collision) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox, pad = opt.pad || 0;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [lx, lz] of [[bb.min.x, bb.min.z], [bb.max.x, bb.min.z], [bb.min.x, bb.max.z], [bb.max.x, bb.max.z]]) {
        const wx = ox + lx * sc * c + lz * sc * s, wz = oz - lx * sc * s + lz * sc * c;
        x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
      }
      this.collision.add(x0 + pad, z0 + pad, x1 - pad, z1 - pad, oy + bb.min.y * sc, oy + (opt.top ?? bb.max.y * sc), opt.cam ? 1 : 0);
    }
    return this;
  }

  // Box: centre (x, z), bottom at y, size w (x) * h (y) * d (z).
  // opt: rot (extra yaw around the box centre), top (colour of the top face), skip ('ny,py'...),
  //      solid (record collider), cam (collider also blocks the camera), shade (darken the bottom edge).
  box(x, y, z, w, h, d, color, opt = {}) {
    const rot = this.fr + (opt.rot || 0);
    const cs = Math.cos(this.fr), sn = Math.sin(this.fr);
    const cx = this.fx + x * cs + z * sn, cz = this.fz - x * sn + z * cs, cy = this.fy + y + h / 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const skip = opt.skip || (y + this.fy <= 0.001 ? 'ny' : '');
    _c.set(color); const base = [_c.r, _c.g, _c.b];
    let top = base;
    if (opt.top != null) { _c.set(opt.top); top = [_c.r, _c.g, _c.b]; }
    const ao = opt.shade === false ? 1 : 0.78;
    for (const f of FACES) {
      if (skip.includes(f.k)) continue;
      const col = f.k === 'py' ? top : base;
      // local corner = n*half + u*half*su + v*half*sv
      const sx = (vec) => [vec[0] * hw, vec[1] * hh, vec[2] * hd];
      const N = sx(f.n), U = sx(f.u), V = sx(f.v);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => [
        N[0] + U[0] * su + V[0] * sv, N[1] + U[1] * su + V[1] * sv, N[2] + U[2] * su + V[2] * sv]);
      const nx = f.n[0] * c + f.n[2] * s, nz = -f.n[0] * s + f.n[2] * c, ny = f.n[1];
      const out = corners.map(([lx, ly, lz]) => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const p = out[i];
        const k = (f.k !== 'py' && f.k !== 'ny' && p[1] < 0.06) ? ao : 1;
        this._push(p[0], p[1], p[2], nx, ny, nz, col[0] * k, col[1] * k, col[2] * k);
      }
    }
    if ((opt.solid || opt.cam) && this.collision) {
      // axis-aligned bounds of the rotated box (exact for 90 degree turns)
      const ex = Math.abs(hw * c) + Math.abs(hd * s), ez = Math.abs(hw * s) + Math.abs(hd * c);
      this.collision.add(cx - ex, cz - ez, cx + ex, cz + ez, cy - hh, cy + hh, opt.cam ? 1 : 0);
    }
    return this;
  }

  // Flat rectangle facing up (road paint, rugs). Axis-aligned in frame space.
  quad(x0, z0, x1, z1, y, color) {
    return this.box((x0 + x1) / 2, y - 0.001, (z0 + z1) / 2, Math.abs(x1 - x0), 0.002, Math.abs(z1 - z0), color, { skip: 'ny,px,nx,pz,nz', shade: false });
  }

  // Gable roof: ridge along local x, slopes down to +-z. Bottom at y, peak at y + h.
  prism(x, y, z, w, h, d, color, opt = {}) {
    const rot = this.fr + (opt.rot || 0);
    const cs = Math.cos(this.fr), sn = Math.sin(this.fr);
    const cx = this.fx + x * cs + z * sn, cz = this.fz - x * sn + z * cs, by = this.fy + y;
    const c = Math.cos(rot), s = Math.sin(rot);
    const T = (lx, ly, lz) => [cx + lx * c + lz * s, by + ly, cz - lx * s + lz * c];
    const hw = w / 2, hd = d / 2;
    _c.set(color); const r = _c.r, g = _c.g, b = _c.b;
    if (opt.end != null) _c.set(opt.end);
    const er = _c.r, eg = _c.g, eb = _c.b;
    const tri = (a, bb, cc, n, col) => {
      const nx = n[0] * c + n[2] * s, nz = -n[0] * s + n[2] * c;
      for (const p of [a, bb, cc]) this._push(p[0], p[1], p[2], nx, n[1], nz, col[0], col[1], col[2]);
    };
    const len = Math.hypot(h, hd);
    const nS = [0, hd / len, h / len], nN = [0, hd / len, -h / len];
    const A = T(-hw, 0, hd), B = T(hw, 0, hd), C = T(hw, h, 0), D = T(-hw, h, 0);
    const E = T(-hw, 0, -hd), F = T(hw, 0, -hd);
    tri(A, B, C, nS, [r, g, b]); tri(A, C, D, nS, [r, g, b]);
    tri(F, E, D, nN, [r, g, b]); tri(F, D, C, nN, [r, g, b]);
    tri(B, F, C, [1, 0, 0], [er, eg, eb]); tri(E, A, D, [-1, 0, 0], [er, eg, eb]);
    return this;
  }

  get empty() { return this.pos.length === 0; }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }

  // Convenience: build a mesh (skips empty builders).
  mesh(material, scene, opts = {}) {
    if (this.empty) return null;
    const m = new THREE.Mesh(this.toGeometry(), material);
    m.matrixAutoUpdate = false;
    m.receiveShadow = opts.receive !== false;
    m.castShadow = !!opts.cast;
    if (scene) scene.add(m);
    return m;
  }
}

// One shared texture with lots of text labels (house numbers, job board names, signs), so all
// labels together are ONE draw call.
export class LabelAtlas {
  constructor(size = 1024, cellW = 256, cellH = 64) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d');
    this.size = size; this.cw = cellW; this.ch = cellH; this.n = 0;
    this.pos = []; this.uvs = []; this.idx = 0;
  }

  // Draws a label into the next free cell and returns its UV rectangle.
  draw(text, { bg = null, fg = '#ffffff', font = 700, border = null, scale = 0.62 } = {}) {
    const cols = this.size / this.cw;
    const i = this.n++;
    const x = (i % cols) * this.cw, y = Math.floor(i / cols) * this.ch;
    const g = this.ctx;
    if (bg) { g.fillStyle = bg; g.fillRect(x, y, this.cw, this.ch); }
    if (border) { g.strokeStyle = border; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, this.cw - 6, this.ch - 6); }
    g.fillStyle = fg;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = Math.floor(this.ch * scale);
    g.font = `${font} ${px}px Fredoka, "Segoe UI", sans-serif`;
    while (g.measureText(text).width > this.cw - 14 && px > 10) { px -= 2; g.font = `${font} ${px}px Fredoka, "Segoe UI", sans-serif`; }
    g.fillText(text, x + this.cw / 2, y + this.ch / 2 + 2);
    const s = this.size;
    return [x / s, 1 - (y + this.ch) / s, (x + this.cw) / s, 1 - y / s];
  }

  // Adds a vertical quad (facing yaw) showing the label.
  quad(uv, x, y, z, w, h, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (lx, ly) => [x + lx * c, y + ly, z - lx * s];
    const off = 0.0;
    const a = P(-w / 2, 0), b = P(w / 2, 0), cc = P(w / 2, h), d = P(-w / 2, h);
    // push slightly towards the facing direction so it sits on top of a surface
    const fx = s * 0.012, fz = c * 0.012;
    for (const p of [a, b, cc, d]) { p[0] += fx + off; p[2] += fz; }
    const [u0, v0, u1, v1] = uv;
    const base = this.pos.length / 3;
    this.pos.push(...a, ...b, ...cc, ...d);
    this.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.index = this.index || [];
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.index || []);
    g.computeBoundingSphere();
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 2;
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05 }));
    m.matrixAutoUpdate = false;
    return m;
  }
}

// Little helper for canvas-textured boards that change (order screen, stock board).
export function canvasBoard(w, h, pxW = 512, pxH = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = pxW; canvas.height = pxH;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh };
}
