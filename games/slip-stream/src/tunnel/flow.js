// SLIP STREAM - the live wind tunnel picture: the same 2D Lattice Boltzmann method as aero/lbm.js, run on the
// graphics card every frame, with smoke carried along by the air. This is only the picture: the numbers on screen
// come from the reference run (aero/model.js), so they never depend on the graphics card or the frame rate.
//
// State: three float textures per cell (ping-pong): t0 = f0..f3, t1 = f4..f7, t2 = (f8, density, ux, uy).
// The f values are stored minus their resting weight, which keeps them precise in half floats too.
// Smoke: a second texture at twice the resolution, moved along by the air each frame.
//   red = the smoke rake (lines of smoke coming in at the inlet), green = the smoke wand (click and hold).
import * as THREE from 'three';
import { TUNNEL } from '../aero/shape2d.js';

// The air here is 1.5 times as tall as the part shown (4.8 m), so the car blocks less of it and the air over the
// car looks like open air; the picture shows the bottom 3.2 m.
export const QUALITY = {
  low: { NX: 384, NY: 144, label: 'Low' },
  medium: { NX: 512, NY: 192, label: 'Medium' },
  high: { NX: 768, NY: 288, label: 'High' },
};
const SHOWN = 2 / 3;       // share of the air's height that is shown
const U0 = 0.1;            // air speed in the grid (cells per step); the wind slider changes steps per second instead
const CS = 0.16;           // Smagorinsky constant (keeps the fast, thin-air flow steady)

const VERT = /* glsl */`
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const HEAD = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
const float W[9] = float[9](4.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0);
const ivec2 E[9] = ivec2[9](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(-1, 0), ivec2(0, -1), ivec2(1, 1), ivec2(-1, 1), ivec2(-1, -1), ivec2(1, -1));
const int OPP[9] = int[9](0, 3, 4, 1, 2, 7, 8, 5, 6);
const int REFL[9] = int[9](0, 1, 4, 3, 2, 8, 7, 6, 5);
float feqb(int q, float rho, vec2 u) {           // equilibrium minus the resting weight
  float eu = dot(vec2(E[q]), u);
  return W[q] * rho * (1.0 + 3.0 * eu + 4.5 * eu * eu - 1.5 * dot(u, u)) - W[q];
}`;

const INIT_FRAG = HEAD + /* glsl */`
uniform sampler2D mask; uniform float u0;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 u = texelFetch(mask, c, 0).r > 0.0 ? vec2(0.0) : vec2(u0, 0.0);
  o0 = vec4(feqb(0, 1.0, u), feqb(1, 1.0, u), feqb(2, 1.0, u), feqb(3, 1.0, u));
  o1 = vec4(feqb(4, 1.0, u), feqb(5, 1.0, u), feqb(6, 1.0, u), feqb(7, 1.0, u));
  o2 = vec4(feqb(8, 1.0, u), 1.0, u);
}`;

const STEP_FRAG = HEAD + /* glsl */`
uniform sampler2D t0, t1, t2, mask; uniform float u0, tau0, C18;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
float fget(ivec2 c, int q) {
  if (q < 4) return texelFetch(t0, c, 0)[q];
  if (q < 8) return texelFetch(t1, c, 0)[q - 4];
  return texelFetch(t2, c, 0).x;
}
bool solid(ivec2 c) { return texelFetch(mask, c, 0).r > 0.0; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 n = textureSize(mask, 0);
  if (solid(c)) { o0 = vec4(0.0); o1 = vec4(0.0); o2 = vec4(0.0, 1.0, 0.0, 0.0); return; }
  vec2 uOut = texelFetch(t2, ivec2(n.x - 2, c.y), 0).zw;
  float f[9];
  for (int q = 0; q < 9; q++) {
    ivec2 s = c - E[q];
    float v;
    if (s.x < 0) v = feqb(q, 1.0, vec2(u0, 0.0));                                  // inlet
    else if (s.x >= n.x) v = feqb(q, 1.0, uOut);                                   // outlet
    else if (s.y < 0) v = fget(c, OPP[q]) + 6.0 * W[q] * float(E[q].x) * u0;       // rolling road
    else if (s.y >= n.y) v = fget(ivec2(s.x, c.y), REFL[q]);                       // slippery roof
    else if (solid(s)) v = fget(c, OPP[q]);                                        // the car: bounce back
    else v = fget(s, q);
    f[q] = v;
  }
  float rho = 1.0, mx = 0.0, my = 0.0;
  for (int q = 0; q < 9; q++) { rho += f[q]; mx += float(E[q].x) * f[q]; my += float(E[q].y) * f[q]; }
  if (!(rho > 0.3 && rho < 3.0)) { rho = 1.0; mx = 0.0; my = 0.0; for (int q = 0; q < 9; q++) f[q] = 0.0; }
  vec2 u = vec2(mx, my) / rho;
  float d[9]; float pxx = 0.0, pyy = 0.0, pxy = 0.0;
  for (int q = 0; q < 9; q++) {
    d[q] = f[q] - feqb(q, rho, u);
    vec2 e = vec2(E[q]);
    pxx += e.x * e.x * d[q]; pyy += e.y * e.y * d[q]; pxy += e.x * e.y * d[q];
  }
  float Q = sqrt(pxx * pxx + pyy * pyy + 2.0 * pxy * pxy);
  float om = 1.0 / (0.5 * (tau0 + sqrt(tau0 * tau0 + C18 * Q / rho)));
  for (int q = 0; q < 9; q++) f[q] -= om * d[q];
  // soft zones at both ends soak up pressure waves, so the tunnel does not ring
  float xs = (float(c.x) + 0.5) / float(n.x);
  if (xs > 0.88) {
    float sg = 0.3 * smoothstep(0.88, 1.0, xs);
    for (int q = 0; q < 9; q++) f[q] = mix(f[q], feqb(q, 1.0, u), sg);
  } else if (xs < 0.05) {
    float sg = 0.2 * (1.0 - xs / 0.05);
    for (int q = 0; q < 9; q++) f[q] = mix(f[q], feqb(q, 1.0, vec2(u0, 0.0)), sg);
  }
  o0 = vec4(f[0], f[1], f[2], f[3]); o1 = vec4(f[4], f[5], f[6], f[7]); o2 = vec4(f[8], rho, u);
}`;

// the pressure picture is averaged over a couple of seconds: P.r = mean density - 1
const AVG_FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D t2, prev; uniform float k;
layout(location = 0) out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float now = texelFetch(t2, c, 0).y - 1.0;
  o = vec4(mix(texelFetch(prev, c, 0).r, now, k), 0.0, 0.0, 1.0);
}`;

// velocity at a point (in grid cells), smoothly between cell centres
const VEL = /* glsl */`
vec2 vel(sampler2D t2, vec2 p) {
  ivec2 n = textureSize(t2, 0);
  vec2 g = clamp(p - 0.5, vec2(0.0), vec2(n) - 1.001);
  ivec2 a = ivec2(floor(g)); vec2 w = fract(g);
  ivec2 b = min(a + 1, n - 1);
  vec2 v00 = texelFetch(t2, a, 0).zw, v10 = texelFetch(t2, ivec2(b.x, a.y), 0).zw;
  vec2 v01 = texelFetch(t2, ivec2(a.x, b.y), 0).zw, v11 = texelFetch(t2, b, 0).zw;
  return mix(mix(v00, v10, w.x), mix(v01, v11, w.x), w.y);
}
vec4 cell(sampler2D t2, vec2 p) {
  ivec2 n = textureSize(t2, 0);
  vec2 g = clamp(p - 0.5, vec2(0.0), vec2(n) - 1.001);
  ivec2 a = ivec2(floor(g)); vec2 w = fract(g);
  ivec2 b = min(a + 1, n - 1);
  vec4 v00 = texelFetch(t2, a, 0), v10 = texelFetch(t2, ivec2(b.x, a.y), 0);
  vec4 v01 = texelFetch(t2, ivec2(a.x, b.y), 0), v11 = texelFetch(t2, b, 0);
  return mix(mix(v00, v10, w.x), mix(v01, v11, w.x), w.y);
}`;

// Smoke is moved in two passes (MacCormack): move it back along the air, then check by moving it forward again
// and correct half the difference. This keeps the smoke lines sharp all the way down the tunnel.
const DYE_ADV = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D dye, t2; uniform float steps;
in vec2 vUv;
layout(location = 0) out vec4 o;
` + VEL + /* glsl */`
void main() {
  ivec2 n = textureSize(t2, 0);
  vec2 p = vUv * vec2(n);
  vec2 v1 = vel(t2, p) * steps;
  vec2 back = p - vel(t2, p - 0.5 * v1) * steps;
  o = texture(dye, back / vec2(n));
}`;

const DYE_FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D dye, adv, t2, mask; uniform float steps, rakeGap, rakeTop, decay, time, pulse;
uniform vec3 wand;            // x, y (uv), on/off
uniform float wandR;          // radius (uv of the height)
in vec2 vUv;
layout(location = 0) out vec4 o;
` + VEL + /* glsl */`
void main() {
  ivec2 n = textureSize(t2, 0);
  vec2 p = vUv * vec2(n);                       // position in flow cells
  if (texelFetch(mask, ivec2(p), 0).r > 0.0) { o = vec4(0.0); return; }
  // where this bit of air was a moment ago, and where it will be (two half steps for smoother curves)
  vec2 v1 = vel(t2, p) * steps;
  vec2 back = p - vel(t2, p - 0.5 * v1) * steps;
  vec2 fwd = p + vel(t2, p + 0.5 * v1) * steps;
  vec4 hat = texture(adv, vUv);
  vec4 s = hat + 0.5 * (texture(dye, vUv) - texture(adv, fwd / vec2(n)));
  // never brighter or darker than the smoke it came from
  ivec2 dn = textureSize(dye, 0);
  vec2 g = back / vec2(n) * vec2(dn) - 0.5;
  ivec2 a = clamp(ivec2(floor(g)), ivec2(0), dn - 1), b = min(a + 1, dn - 1);
  vec4 t00 = texelFetch(dye, a, 0), t10 = texelFetch(dye, ivec2(b.x, a.y), 0);
  vec4 t01 = texelFetch(dye, ivec2(a.x, b.y), 0), t11 = texelFetch(dye, b, 0);
  s = clamp(s, min(min(t00, t10), min(t01, t11)), max(max(t00, t10), max(t01, t11))) * decay;
  // smoke rake: thin lines of smoke coming in at the inlet, gently pulsing so you can see them move
  if (p.x < 2.0) {
    float y = p.y / rakeGap;
    float line = 1.0 - smoothstep(0.10, 0.22, abs(y - floor(y + 0.5)));
    float on = (p.y < rakeTop && p.y > 0.6 * rakeGap) ? 1.0 : 0.0;
    float beat = 0.72 + 0.28 * step(0.5, fract(time * pulse + floor(y + 0.5) * 0.37));
    s.r = max(s.r, line * on * beat);
  }
  // smoke wand
  if (wand.z > 0.5) {
    vec2 dv = (vUv - wand.xy) * vec2(float(n.x) / float(n.y), 1.0);
    s.g = max(s.g, 1.0 - smoothstep(wandR * 0.4, wandR, length(dv)));
  }
  o = clamp(s, 0.0, 1.0);
}`;

// The picture on the tunnel plane. mode: 0 smoke, 1 pressure, 2 speed, 3 smoke + pressure
const SHOW_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SHOW_FRAG = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D dye, t2, mask, pAvg; uniform float mode, u0, opacity, ready, shown;
varying vec2 vUv;
` + VEL + /* glsl */`
// blue = low pressure (suction), red = high pressure; strong values get brighter. a = how much it shows.
vec4 pressureColour(float cp) {
  float t = cp < 0.0 ? clamp(-cp / 1.6, 0.0, 1.0) : clamp(cp, 0.0, 1.0);
  vec3 c = cp < 0.0 ? mix(vec3(0.08, 0.28, 1.0), vec3(0.55, 0.85, 1.0), t * t)
                    : mix(vec3(1.0, 0.16, 0.08), vec3(1.0, 0.78, 0.35), t * t);
  return vec4(c, 0.9 * smoothstep(0.04, 0.75, t));
}
vec3 speedColour(float s) {       // dark blue slow, cyan, yellow, white fast
  float t = clamp(s / 1.5, 0.0, 1.0);
  vec3 a = vec3(0.02, 0.05, 0.25), b = vec3(0.05, 0.55, 0.85), c = vec3(0.95, 0.85, 0.25), d = vec3(1.0);
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.66 ? mix(b, c, (t - 0.33) / 0.33) : mix(c, d, (t - 0.66) / 0.34);
}
void main() {
  ivec2 n = textureSize(t2, 0);
  vec2 uv = vec2(vUv.x, vUv.y * shown);         // the plane shows the bottom part of the air
  vec2 p = uv * vec2(n);
  if (texelFetch(mask, ivec2(clamp(p, vec2(0.0), vec2(n) - 1.0)), 0).r > 0.0) discard;
  vec4 c = cell(t2, p);
  vec4 s = texture(dye, uv);
  float edge = smoothstep(0.0, 0.035, vUv.x) * smoothstep(1.0, 0.94, vUv.x) * smoothstep(1.0, 0.86, vUv.y) * ready;
  // mean pressure compared with the air coming in (a few cells just past the inlet zone, high up)
  float rhoRef = 0.0;
  int ri = int(float(n.x) * 0.06);
  for (int k = 0; k < 4; k++) rhoRef += texelFetch(pAvg, ivec2(ri, int(float(n.y) * (0.55 + 0.1 * float(k)))), 0).r;
  rhoRef *= 0.25;
  float cp = (cell(pAvg, p).r - rhoRef) / 3.0 / (0.5 * u0 * u0);
  float spd = length(c.zw) / u0;
  float sa = clamp(s.r * 0.9 + s.g, 0.0, 1.0);
  vec3 sc = (vec3(0.92, 0.95, 1.0) * s.r + vec3(1.0, 0.62, 0.15) * s.g) / max(s.r + s.g, 0.001);
  vec3 col; float a;
  if (mode < 0.5) { col = sc; a = sa; }
  else if (mode < 1.5) { vec4 pc = pressureColour(cp); col = pc.rgb; a = pc.a; }
  else if (mode < 2.5) { col = speedColour(spd); a = 0.82; }
  else {   // smoke drawn over the pressure colours
    vec4 pc = pressureColour(cp);
    float pa = pc.a * 0.8;
    a = sa + pa * (1.0 - sa);
    col = (sc * sa + pc.rgb * pa * (1.0 - sa)) / max(a, 0.001);
  }
  gl_FragColor = vec4(col, a * edge * opacity);
}`;

export class Flow {
  constructor(renderer, quality = 'medium') {
    this.renderer = renderer;
    this.time = 0;
    this.acc = 0;
    this.kmh = 250;
    this.mode = 0;
    this.wand = new THREE.Vector3(0, 0, 0);
    this.stepsDone = 0;
    // render targets need float colour buffers; fall back to half floats where floats cannot be drawn to
    const gl = renderer.getContext();
    this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    const raw = (frag, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT,
      fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.initMat = raw(INIT_FRAG, { mask: { value: null }, u0: { value: U0 } });
    this.stepMat = raw(STEP_FRAG, { t0: { value: null }, t1: { value: null }, t2: { value: null }, mask: { value: null },
      u0: { value: U0 }, tau0: { value: 0.5 }, C18: { value: 18 * Math.SQRT2 * CS * CS } });
    this.advMat = raw(DYE_ADV, { dye: { value: null }, t2: { value: null }, steps: { value: 0 } });
    this.dyeMat = raw(DYE_FRAG, { dye: { value: null }, adv: { value: null }, t2: { value: null }, mask: { value: null }, steps: { value: 0 },
      rakeGap: { value: 6 }, rakeTop: { value: 100 }, decay: { value: 0.997 }, time: { value: 0 }, pulse: { value: 0.8 },
      wand: { value: this.wand }, wandR: { value: 0.02 } });
    this.avgMat = raw(AVG_FRAG, { t2: { value: null }, prev: { value: null }, k: { value: 1 } });
    this.showMat = new THREE.ShaderMaterial({ vertexShader: SHOW_VERT, fragmentShader: SHOW_FRAG, transparent: true,
      depthWrite: false, side: THREE.DoubleSide,
      uniforms: { dye: { value: null }, t2: { value: null }, mask: { value: null }, pAvg: { value: null }, mode: { value: 0 },
        u0: { value: U0 }, opacity: { value: 1 }, ready: { value: 0 }, shown: { value: SHOWN } } });
    // the plane the picture is drawn on: the whole tunnel, just behind the car's centre line, inlet on the left
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL.len, TUNNEL.height), this.showMat);
    this.plane.rotation.y = Math.PI;
    this.plane.position.set(TUNNEL.xUp - TUNNEL.len / 2, TUNNEL.height / 2, 0.03);
    this.plane.renderOrder = 2;
    this.setQuality(quality);
  }

  get NX() { return this.q.NX; }
  get NY() { return this.q.NY; }

  setQuality(name) {
    this.quality = QUALITY[name] ? name : 'medium';
    this.q = QUALITY[this.quality];
    this.disposeTargets();
    const { NX, NY } = this.q;
    const type = this.floatOK ? THREE.FloatType : THREE.HalfFloatType;
    const opt = { count: 3, type, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    this.A = new THREE.WebGLRenderTarget(NX, NY, opt);
    this.B = new THREE.WebGLRenderTarget(NX, NY, opt);
    const dopt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
    this.DA = new THREE.WebGLRenderTarget(NX * 2, NY * 2, dopt);
    this.DB = new THREE.WebGLRenderTarget(NX * 2, NY * 2, dopt);
    this.DC = new THREE.WebGLRenderTarget(NX * 2, NY * 2, dopt);
    const popt = { type, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    this.PA = new THREE.WebGLRenderTarget(NX, NY, popt);
    this.PB = new THREE.WebGLRenderTarget(NX, NY, popt);
    this.avgK = 1;
    this.maskData = new Uint8Array(NX * NY);
    this.maskTex = new THREE.DataTexture(this.maskData, NX, NY, THREE.RedFormat, THREE.UnsignedByteType);
    this.maskTex.minFilter = this.maskTex.magFilter = THREE.NearestFilter;
    this.maskTex.needsUpdate = true;
    const dx = TUNNEL.len / NX;
    this.dyeMat.uniforms.rakeGap.value = 0.12 / dx;        // a smoke line every 12 cm
    this.dyeMat.uniforms.rakeTop.value = 1.75 / dx;        // up to 1.75 m
    this.needInit = true;
    this.showMat.uniforms.ready.value = 0;
    this.fade = 0;
  }

  // mask: Uint8Array NX * NY from shape2d.rasterize at this flow's size
  setMask(mask) {
    this.maskData.set(mask);
    this.maskTex.needsUpdate = true;
  }

  setWind(kmh) { this.kmh = kmh; }
  setMode(m) { this.mode = m; this.showMat.uniforms.mode.value = m; }
  // smoke wand at (u, v) on the tunnel plane, or off
  setWand(u, v, on) { this.wand.set(u, v * SHOWN, on ? 1 : 0); }
  clearSmoke() { this.clearDye = true; }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  // Move the air on by dt seconds of screen time; vis = how fast the air moves on screen (m/s, slow motion).
  // Returns the number of steps done.
  update(dt, vis) {
    const r = this.renderer, prevTarget = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = false;
    const { NX } = this.q;
    if (this.needInit) {
      this.initMat.uniforms.mask.value = this.maskTex;
      this.pass(this.initMat, this.A);
      this.clearDye = true;
      this.needInit = false;
      this.acc = 0;
    }
    if (this.clearDye) {
      const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
      r.setClearColor(0x000000, 0);
      r.setRenderTarget(this.DA); r.clear(true, false, false);
      r.setRenderTarget(this.DB); r.clear(true, false, false);
      r.setClearColor(cc, ca);
      this.clearDye = false;
    }
    // the faster the wind, the more steps per second (the air on screen moves faster) and the thinner the air
    // looks (lower viscosity: a livelier wake)
    const sp = Math.max(30, this.kmh), dx = TUNNEL.len / NX;
    const perSec = vis / (U0 * dx);
    this.acc = Math.min(this.acc + perSec * Math.min(dt, 0.05), perSec * 0.06);
    const n = Math.floor(this.acc);
    this.acc -= n;
    const carCells = 5.6 / dx;
    const re = 1200 + 9000 * Math.min(1, sp / 350);
    const nu = Math.max(0.0006, U0 * carCells / re);
    const su = this.stepMat.uniforms;
    su.tau0.value = 3 * nu + 0.5;
    su.mask.value = this.maskTex;
    for (let k = 0; k < n; k++) {
      su.t0.value = this.A.textures[0]; su.t1.value = this.A.textures[1]; su.t2.value = this.A.textures[2];
      this.pass(this.stepMat, this.B);
      const t = this.A; this.A = this.B; this.B = t;
    }
    this.stepsDone += n;
    // mean pressure (over about 4 x NX steps: a couple of seconds on screen at any quality)
    if (n > 0) {
      const am = this.avgMat.uniforms;
      am.t2.value = this.A.textures[2]; am.prev.value = this.PA.texture;
      am.k.value = this.avgK >= 1 ? 1 : 1 - Math.exp(-n / (4 * NX));
      this.avgK = 0;
      this.pass(this.avgMat, this.PB);
      const pt = this.PA; this.PA = this.PB; this.PB = pt;
    }
    // smoke: move it back along the air (DB), then correct and add new smoke (DC), which becomes the smoke (DA)
    this.time += dt;
    const au = this.advMat.uniforms;
    au.dye.value = this.DA.texture; au.t2.value = this.A.textures[2]; au.steps.value = n;
    this.pass(this.advMat, this.DB);
    const du = this.dyeMat.uniforms;
    du.dye.value = this.DA.texture; du.adv.value = this.DB.texture; du.t2.value = this.A.textures[2]; du.mask.value = this.maskTex;
    du.steps.value = n; du.time.value = this.time; du.decay.value = Math.pow(0.5, dt / 10);   // smoke fades to half in 10 seconds
    du.wandR.value = 0.045 / (TUNNEL.height / SHOWN);
    this.pass(this.dyeMat, this.DC);
    const d = this.DA; this.DA = this.DC; this.DC = d;
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
    // fade the picture in once the air has settled a little after a restart
    this.fade = Math.min(1, this.fade + dt * 1.5);
    const sm = this.showMat.uniforms;
    sm.dye.value = this.DA.texture; sm.t2.value = this.A.textures[2]; sm.mask.value = this.maskTex; sm.pAvg.value = this.PA.texture;
    sm.ready.value = this.fade;
    return n;
  }

  disposeTargets() {
    for (const k of ['A', 'B', 'DA', 'DB', 'DC', 'PA', 'PB']) if (this[k]) { this[k].dispose(); this[k] = null; }
    if (this.maskTex) { this.maskTex.dispose(); this.maskTex = null; }
  }
  dispose() {
    this.disposeTargets();
    for (const m of [this.initMat, this.stepMat, this.advMat, this.dyeMat, this.avgMat, this.showMat]) m.dispose();
    this.quad.geometry.dispose();
    this.plane.geometry.dispose();
  }
}
