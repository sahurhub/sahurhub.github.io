// SLIP STREAM - the body paint material.
// One material for the body and every part painted in the main colour (roll hoop, sidepods, mirrors), with:
// - the cockpit hole: parts buried in the body (the sidepods' inner halves) would show through the cockpit
//   opening, so paint inside the cockpit space is not drawn;
// - the livery: two flat pictures (side view and top view) projected onto the car in the drawing frame.
//   The merged sprung mesh is in the drawing frame, so the shader can use its own vertex positions.
import * as THREE from 'three';
import { COCKPIT } from './regs.js';

// Livery pictures, as the paint screen shows them (nose on the LEFT):
// side: x from X1 (left edge) to X0 (right edge), height 0 (bottom) to SIDE_H (top)
// top:  x the same, z from +TOP_W (top edge, the car's right) to -TOP_W (bottom edge, the car's left)
// (160 pixels per metre in both pictures)
export const LIVERY = { X0: -1.4, X1: 5.0, SIDE_H: 1.0, TOP_W: 0.9, SIDE_PX: [1024, 160], TOP_PX: [1024, 288] };

const f = (v) => v.toFixed(4);
const CX0 = COCKPIT.xs[0], CX1 = COCKPIT.xs[COCKPIT.xs.length - 1];
// half-width of the space inside the cockpit tub, from 16 samples (body.js pitW, set per car)
function cockpitGLSL() {
  return `uniform float ssPitW[16];
float ssCockpitW(float x) {
  float t = clamp((x - ${f(CX0)}) / ${f(CX1 - CX0)}, 0.0, 1.0) * 15.0;
  int i = min(int(floor(t)), 14);
  return mix(ssPitW[i], ssPitW[i + 1], t - float(i));
}
`;
}

let blank = null;
function blankTexture() {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
}

export function bodyPaintMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0, clearcoat: 1,
    clearcoatRoughness: 0.06, name: 'body_paint' });
  const uniforms = {
    ssSide: { value: blankTexture() },    // left side (the side view as painted)
    ssSideR: { value: blankTexture() },   // right side (same paint, numbers and text turned to read right)
    ssTop: { value: blankTexture() },
    ssLivery: { value: 0 },
    ssPitW: { value: new Float32Array(16).fill(-1) },
  };
  m.userData.livery = uniforms;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vSsPos;\nvarying vec3 vSsNrm;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vSsPos = position;\n  vSsNrm = normal;');
    const x0 = CX0, x1 = CX1;
    sh.fragmentShader = 'varying vec3 vSsPos;\nvarying vec3 vSsNrm;\nuniform sampler2D ssSide;\nuniform sampler2D ssSideR;\n' +
      'uniform sampler2D ssTop;\nuniform float ssLivery;\n' + cockpitGLSL() + sh.fragmentShader
      .replace('void main() {', `void main() {
  if (vSsPos.x > ${f(x0)} && vSsPos.x < ${f(x1)} && vSsPos.y > ${f(COCKPIT.floor + 0.005)} &&
      abs(vSsPos.z) < ssCockpitW(vSsPos.x)) discard;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  if (ssLivery > 0.5) {
    vec3 n = normalize(vSsNrm);
    float u = (${f(LIVERY.X1)} - vSsPos.x) / ${f(LIVERY.X1 - LIVERY.X0)};
    vec4 cs = vSsPos.z < 0.0 ? texture2D(ssSide, vec2(u, vSsPos.y / ${f(LIVERY.SIDE_H)}))
                             : texture2D(ssSideR, vec2(u, vSsPos.y / ${f(LIVERY.SIDE_H)}));
    vec4 ct = texture2D(ssTop, vec2(u, 0.5 + vSsPos.z / ${f(2 * LIVERY.TOP_W)}));
    // side paint reaches over the curve of the body but not onto flat tops or the underside;
    // top paint covers surfaces facing up but does not run down the sides
    cs.a *= smoothstep(-0.85, -0.55, n.y) * (1.0 - smoothstep(0.88, 0.98, n.y));
    ct.a *= smoothstep(0.08, 0.30, n.y);
    // where both views have paint, the one the surface faces wins; where only one has paint, it shows
    float b = smoothstep(0.35, 0.75, n.y);
    float wS = cs.a * (1.0 - b * ct.a);
    float wT = ct.a * (1.0 - (1.0 - b) * cs.a);
    float wA = wS + wT;
    if (wA > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, (cs.rgb * wS + ct.rgb * wT) / wA, min(wA, 1.0));
  }`);
  };
  m.customProgramCacheKey = () => 'ss_body_paint_3';
  return m;
}

// Point the material at livery pictures (THREE textures) or switch the livery off (null).
export function setLivery(mat, tex) {
  const u = mat.userData.livery;
  if (!u) return;
  if (!tex) { u.ssLivery.value = 0; return; }
  u.ssSide.value = tex.side;
  u.ssSideR.value = tex.sideR || tex.side;
  u.ssTop.value = tex.top;
  u.ssLivery.value = 1;
}
