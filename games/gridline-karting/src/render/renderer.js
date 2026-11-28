// Gridline Karting - WebGL renderer, environment lighting, render scale and the High-quality post effect
// (a light speed blur towards the screen edges and a vignette).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { quality } from '../core/quality.js';

const SpeedBlur = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, vignette: { value: 0.25 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount; uniform float vignette; varying vec2 vUv;
    void main(){
      vec2 d = vUv - vec2(0.5, 0.45);
      float r = length(d);
      float k = amount * smoothstep(0.18, 0.75, r);
      vec4 c = vec4(0.0);
      for (int i = 0; i < 6; i++) { c += texture2D(tDiffuse, vUv - d * k * float(i) * 0.016); }
      c /= 6.0;
      c.rgb *= 1.0 - vignette * smoothstep(0.45, 0.95, r);
      gl_FragColor = c;
    }`,
};

export class Renderer {
  constructor(container) {
    this.container = container;
    this.aa = quality.p.antialias;
    this.r = new THREE.WebGLRenderer({ antialias: this.aa, powerPreference: 'high-performance', stencil: false });
    const r = this.r;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    r.domElement.id = 'game-canvas';
    this.pmrem = new THREE.PMREMGenerator(r);
    this.composer = null;
    this.speedBlur = 0;
    this.applyQuality();
    addEventListener('resize', () => this.resize());
    quality.on('change', () => this.applyQuality());
  }

  get canvas() { return this.r.domElement; }

  applyQuality() {
    const p = quality.p;
    this.r.shadowMap.enabled = !!p.shadows;
    this.usePost = !!p.post;
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const p = quality.p;
    const pr = Math.min(devicePixelRatio || 1, p.maxDpr) * p.scale;
    this.r.setPixelRatio(pr);
    this.r.setSize(w, h, true);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    this.w = w; this.h = h;
    if (this.onResize) this.onResize(w, h);
  }

  /** Equirect texture -> PMREM environment for reflections and ambient light. */
  envFrom(texture) {
    const rt = this.pmrem.fromEquirectangular(texture);
    return rt.texture;
  }

  ensureComposer(scene, camera) {
    if (!this.usePost) return null;
    if (!this.composer || this._scene !== scene || this._cam !== camera) {
      if (this.composer) this.composer.dispose();
      this.composer = new EffectComposer(this.r);
      this.composer.setPixelRatio(this.r.getPixelRatio());
      this.composer.setSize(this.w, this.h);
      this.composer.addPass(new RenderPass(scene, camera));
      this.blurPass = new ShaderPass(SpeedBlur);
      this.composer.addPass(this.blurPass);
      this.composer.addPass(new OutputPass());
      this._scene = scene; this._cam = camera;
    }
    return this.composer;
  }

  render(scene, camera) {
    const comp = this.ensureComposer(scene, camera);
    if (comp) {
      this.blurPass.uniforms.amount.value = this.speedBlur;
      comp.render();
    } else {
      this.r.render(scene, camera);
    }
  }

  /** Draw a second, small view (the rear mirror) into a corner of the screen. */
  renderInset(scene, camera, x, y, w, h) {
    const r = this.r;
    r.setScissorTest(true);
    r.setScissor(x, y, w, h);
    r.setViewport(x, y, w, h);
    r.render(scene, camera);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.w, this.h);
  }
}
