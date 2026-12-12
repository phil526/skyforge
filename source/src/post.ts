import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Picture pipeline: scene -> HDR target (+depth) -> bloom -> one comic composite pass:
// ink outlines from depth, halftone dots in shadows, heat shimmer behind thrusters,
// speed lines + zoom blur at speed, sun glare, cloud mist, vignette, white flash.

export interface PostFx {
  speed: number;       // 0..1 speed lines + zoom blur
  mist: number;        // 0..1 inside a cloud
  heat: THREE.Vector4[]; // up to 4: screen uv x, y, radius (uv), strength
  sunWorld: THREE.Vector3 | null; // sun direction (world) for glare
  glare: number;
  flash: number;
  ink: number;
  halftone: number;
  vignette: number;
  mistCol: THREE.Color;
  sunCol: THREE.Color;
  bloom: number;       // strength
  bloomT: number;      // threshold (linear luminance)
  dof: number;         // 0..1 background blur strength (close-ups)
  focus: number;       // focus distance (m); things further away blur
}

export function makeFx(): PostFx {
  return {
    speed: 0, mist: 0, heat: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0.01, 0)), sunWorld: null, glare: 0, flash: 0,
    ink: 1, halftone: 1, vignette: 0.6, mistCol: new THREE.Color('#ffffff'), sunCol: new THREE.Color('#ffd9a0'), bloom: 0.5, bloomT: 1.9, dof: 0, focus: 5,
  };
}

const FS = `
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res; uniform float px; uniform float cNear; uniform float cFar;
uniform float time; uniform float ink; uniform float halftone; uniform float speed; uniform float mist; uniform vec3 mistCol;
uniform float dof; uniform float focus; uniform float real;
uniform vec4 heat[4]; uniform vec3 sunUv; uniform vec3 sunCol; uniform float flash; uniform float vignette; uniform float dpr;
varying vec2 vUv;
float hash(float n){ return fract(sin(n) * 43758.5453); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }
float invDepth(vec2 uv){ float d = texture2D(tDepth, uv).r; float z = d * 2.0 - 1.0;
  float lin = 2.0 * cNear * cFar / (cFar + cNear - z * (cFar - cNear)); return 1.0 / lin; }
vec3 toSRGB(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec2 uv = vUv;
  float aspect = res.x / res.y;
  // heat shimmer
  for (int i = 0; i < 4; i++) {
    vec4 h = heat[i];
    if (h.w <= 0.0) continue;
    vec2 d = (uv - h.xy) * vec2(aspect, 1.0);
    float r = length(d) / h.z;
    if (r < 1.0) {
      float k = (1.0 - r) * (1.0 - r) * h.w;
      uv += vec2(sin(uv.y * 260.0 + time * 31.0), cos(uv.x * 230.0 + time * 27.0)) * 0.0022 * k;
    }
  }
  vec3 c = texture2D(tColor, uv).rgb;
  // background blur for close-ups: only far samples are mixed in, so the sharp suit doesn't smear outwards
  float coc = 0.0;
  if (dof > 0.0) {
    float lin = 1.0 / max(invDepth(uv), 1e-6);
    coc = clamp((lin - focus) / (focus * 0.9), 0.0, 1.0) * dof;
    if (coc > 0.02) {
      vec2 rad = coc * 7.0 * dpr / res;
      vec3 acc = c; float wsum = 1.0;
      for (int k = 0; k < 12; k++) {
        float a = float(k) * 2.39996; float r = sqrt((float(k) + 0.5) / 12.0);
        vec2 o = vec2(cos(a), sin(a)) * r * rad;
        float w = step(focus * 1.15, 1.0 / max(invDepth(uv + o), 1e-6));
        acc += texture2D(tColor, uv + o).rgb * w; wsum += w;
      }
      c = acc / wsum;
    }
  }
  vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
  float rr = length(q);
  // zoom blur at the edges when fast
  if (speed > 0.02) {
    vec2 dir = (uv - 0.5) * speed * 0.035 * smoothstep(0.15, 0.7, rr);
    vec3 acc = c;
    acc += texture2D(tColor, uv - dir).rgb;
    acc += texture2D(tColor, uv - dir * 2.0).rgb;
    acc += texture2D(tColor, uv - dir * 3.0).rgb;
    c = acc * 0.25;
  }
  // ink lines: second difference of 1/depth is zero on flat faces, big at silhouettes and creases
  if (ink > 0.0) {
    vec2 o = vec2(px) / res;
    float w0 = invDepth(uv);
    float wl = invDepth(uv - vec2(o.x, 0.0)), wr = invDepth(uv + vec2(o.x, 0.0));
    float wd = invDepth(uv - vec2(0.0, o.y)), wu = invDepth(uv + vec2(0.0, o.y));
    float lap = abs(wl + wr - 2.0 * w0) + abs(wu + wd - 2.0 * w0);
    float e = lap / max(w0, 1e-6);
    float lin0 = 1.0 / max(w0, 1e-6);
    float edge = smoothstep(0.06, 0.16, e) * (1.0 - smoothstep(380.0, 1000.0, lin0));
    c = mix(c, vec3(0.06, 0.07, 0.11), edge * ink * 0.9 * (1.0 - coc));
  }
  // halftone dots in the shadows
  if (halftone > 0.0) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec2 p = gl_FragCoord.xy / (4.5 * dpr);
    p = vec2(p.x + p.y, p.y - p.x) * 0.7071;
    vec2 cell = fract(p) - 0.5;
    float shade = 1.0 - smoothstep(0.06, 0.3, l);
    float rad = 0.48 * sqrt(shade);
    float dotm = 1.0 - smoothstep(rad - 0.08, rad + 0.04, length(cell));
    c *= 1.0 - dotm * 0.32 * halftone * step(0.01, shade);
  }
  // sun glare: soft glow, a long streak and a few comic ghost rings
  if (sunUv.z > 0.0) {
    float occ = 0.0;
    for (int k = 0; k < 5; k++) {
      vec2 oo = vec2(float(k - 2) * 0.006, float((k * 3) % 5 - 2) * 0.006);
      occ += step(0.99999, texture2D(tDepth, clamp(sunUv.xy + oo, 0.001, 0.999)).r);
    }
    occ *= 0.2;
    vec2 sd = (vUv - sunUv.xy) * vec2(aspect, 1.0);
    float g = exp(-length(sd) * 7.0) * 0.3 + exp(-abs(sd.y) * 140.0) * exp(-abs(sd.x) * 2.6) * 0.3;
    vec2 axis = vec2(0.5) - sunUv.xy;
    // god rays: light shafts streaming out from the sun where the sky shows between things
    if (real > 0.5) {
      vec2 st = (sunUv.xy - vUv) / 28.0;
      vec2 sp = vUv; float acc = 0.0, wgt = 1.0;
      for (int k = 0; k < 28; k++) { sp += st; acc += step(0.99999, texture2D(tDepth, clamp(sp, 0.001, 0.999)).r) * wgt; wgt *= 0.95; }
      float shafts = acc / 15.0 * exp(-length(sd) * 1.6);
      c += sunCol * shafts * 0.16 * sunUv.z;
    }
    for (int k = 1; k <= 3; k++) {
      if (real > 0.5) break;
      vec2 gp = sunUv.xy + axis * (0.55 * float(k) + 0.2);
      float gd = length((vUv - gp) * vec2(aspect, 1.0));
      float gr = 0.02 + float(k) * 0.018;
      g += smoothstep(gr, gr - 0.012, gd) * 0.035 + (smoothstep(gr + 0.004, gr, gd) - smoothstep(gr, gr - 0.004, gd)) * 0.06;
    }
    c += sunCol * g * sunUv.z * occ * (real > 0.5 ? 0.55 : 1.0);
  }
  // speed lines: each angle slot has a fixed streak that slides outward (no strobing)
  if (speed > 0.05 && real < 0.5) {
    float a = atan(q.y, q.x) / 6.2832 + 0.5;
    float slot = floor(a * 70.0);
    float on = step(1.0 - 0.35 * speed, hash(slot * 7.13));
    float ph = hash(slot * 3.7 + 1.0);
    float slide = fract(rr * 1.6 - time * (1.4 + ph) + ph);
    float streak = smoothstep(0.0, 0.08, slide) * (1.0 - smoothstep(0.35, 0.6, slide));
    float across = 1.0 - abs(fract(a * 70.0) - 0.5) * 2.4;
    float line = on * streak * clamp(across, 0.0, 1.0) * smoothstep(0.32, 0.8, rr);
    c = mix(c, vec3(1.0), line * 0.4 * speed);
  }
  // cloud mist
  if (mist > 0.0) {
    float m = mist * (0.75 + 0.25 * vnoise(vUv * vec2(aspect, 1.0) * 4.0 + vec2(time * 0.7, 0.0)));
    c = mix(c, mistCol, clamp(m, 0.0, 1.0));
  }
  c *= 1.0 - vignette * smoothstep(0.45, 1.05, rr) * 0.45;
  c = max(c, 0.0);
  if (real > 0.5) {
    // filmic: ACES curve, a touch of contrast, cool shadows and warm highlights, fine grain
    vec3 x = c * 1.02;
    c = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    c = c * c * (3.0 - 2.0 * c) * 0.2 + c * 0.8;
    c = pow(c, vec3(0.94));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, c * vec3(0.93, 1.0, 1.07), (1.0 - smoothstep(0.0, 0.45, lum)) * 0.5);
    c = mix(c, c * vec3(1.05, 1.0, 0.94), smoothstep(0.55, 1.0, lum) * 0.5);
    c = mix(vec3(lum), c, 1.06);
    c += (hash2(gl_FragCoord.xy + fract(time) * 91.0) - 0.5) * 0.018;
  } else {
    // soft shoulder so bright whites roll off instead of clipping hard
    vec3 hi = 0.82 + 0.18 * (1.0 - exp(-(c - 0.82) * 4.0));
    c = mix(c, hi, step(0.82, c));
  }
  c = mix(c, vec3(1.0), flash);
  gl_FragColor = vec4(toSRGB(c), 1.0);
}`;

export class Post {
  enabled = true;
  /** realistic look (filmic tone, god rays, no ink/halftone/speed lines) */
  real = true;
  private rt: THREE.WebGLRenderTarget;
  private bloom: UnrealBloomPass;
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;
  private w = 1; private h = 1;
  private tmp = new THREE.Vector3();
  private t = 0;

  constructor(private renderer: THREE.WebGLRenderer, private quality: 'low' | 'high') {
    const gl = renderer.getContext();
    const half = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: 0,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    void gl;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.55, 1.1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, res: { value: new THREE.Vector2(1, 1) }, px: { value: 1.2 }, dpr: { value: 1 },
        cNear: { value: 0.3 }, cFar: { value: 4000 }, time: { value: 0 }, ink: { value: 1 }, halftone: { value: 1 }, speed: { value: 0 }, mist: { value: 0 },
        mistCol: { value: new THREE.Color('#fff') }, heat: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, sunUv: { value: new THREE.Vector3() },
        sunCol: { value: new THREE.Color() }, flash: { value: 0 }, vignette: { value: 0.6 }, dof: { value: 0 }, focus: { value: 5 }, real: { value: 1 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FS, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(w: number, h: number, dpr: number) {
    this.w = Math.max(1, Math.floor(w * dpr)); this.h = Math.max(1, Math.floor(h * dpr));
    this.rt.setSize(this.w, this.h);
    const bs = this.quality === 'high' ? 0.5 : 0.35;
    this.bloom.setSize(Math.max(64, Math.floor(this.w * bs)), Math.max(64, Math.floor(this.h * bs)));
    const u = this.mat.uniforms;
    u.res.value.set(this.w, this.h);
    u.dpr.value = dpr;
    u.px.value = Math.max(1, dpr * 0.85);
  }

  /** Render a scene with the comic pipeline. */
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, fx: PostFx, dt = 1 / 60) {
    const r = this.renderer;
    if (!this.enabled) { r.setRenderTarget(null); r.render(scene, cam); return; }
    this.t += dt;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    this.bloom.strength = fx.bloom * (this.real ? 0.6 : 1);
    this.bloom.threshold = fx.bloomT;
    this.bloom.render(r, null as unknown as THREE.WebGLRenderTarget, this.rt, dt, false);
    const u = this.mat.uniforms;
    u.cNear.value = cam.near; u.cFar.value = cam.far; u.time.value = this.t;
    u.real.value = this.real ? 1 : 0;
    u.ink.value = this.real ? 0 : fx.ink; u.halftone.value = this.real ? 0 : fx.halftone; u.speed.value = fx.speed; u.mist.value = fx.mist;
    (u.mistCol.value as THREE.Color).copy(fx.mistCol);
    for (let i = 0; i < 4; i++) (u.heat.value as THREE.Vector4[])[i].copy(fx.heat[i]);
    u.flash.value = fx.flash; u.vignette.value = fx.vignette; u.dof.value = fx.dof; u.focus.value = fx.focus;
    (u.sunCol.value as THREE.Color).copy(fx.sunCol);
    const su = u.sunUv.value as THREE.Vector3;
    su.set(0, 0, 0);
    if (fx.sunWorld && fx.glare > 0) {
      const p = this.tmp.copy(fx.sunWorld).multiplyScalar(1000).add(cam.position).project(cam);
      const camDir = cam.getWorldDirection(new THREE.Vector3());
      if (camDir.dot(fx.sunWorld) > 0 && Math.abs(p.x) < 1.3 && Math.abs(p.y) < 1.3) {
        su.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, fx.glare * (1 - Math.max(0, Math.max(Math.abs(p.x), Math.abs(p.y)) - 0.9) / 0.4) );
      }
    }
    r.setRenderTarget(null);
    this.quad.render(r);
  }

  dispose() { this.rt.dispose(); this.bloom.dispose(); this.mat.dispose(); }
}
