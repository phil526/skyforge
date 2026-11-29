import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { Suit } from './suit';
import { PRESETS, SlotId } from './parts';
import { sfx } from './audio';
import { wsProp, wsMat, wsToonG, mergeStatic, matSig } from './wsprops';
import { prop } from './props';
import { WeldSparks, Puffs, lightBeam, Dust, holoMaterial, holoTime, blobTex, glowTex, holoLabel } from './wsfx';
import { Rivet, Mood } from './rivet';
import { HangarExtras } from './wsextra';
import type { SkyPreset } from './env';

// Rocket Ronnie's suit lab inside the hangar. The room, rig, doors, robot arms, Rivet, drones, crane and
// furniture are Blender models (tools/blender/workshop_props.py); this file places and animates them,
// and adds the shiny floor (a mirror at half resolution that only reflects the suit area), the lights,
// welding sparks, steam, paint mist, light shafts, holograms, wall screens and the camera.

/** objects on this layer show up in the floor reflection */
const REFLECT = 2;
const UP = new THREE.Vector3(0, 1, 0);

function stripeTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffc21a'; g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#1b1d22';
  for (let x = -32; x < 160; x += 32) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function signTex(text: string, sub?: string) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1a2440'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#40f2ff'; g.lineWidth = 6; g.strokeRect(6, 6, 500, 116);
  g.fillStyle = '#fff'; g.font = 'italic 900 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, sub ? 48 : 66);
  if (sub) { g.font = '700 30px system-ui, sans-serif'; g.fillStyle = '#ff8514'; g.fillText(sub, 256, 96); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** steel floor plates, 2 x 2 plates per tile (4 m), each a slightly different tone, bolts in the corners */
function plateTex() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  const tones = ['#4c5466', '#485062', '#4f576a', '#4a5264'];
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * S / 2, y = Math.floor(i / 2) * S / 2;
    g.fillStyle = tones[i]; g.fillRect(x, y, S / 2, S / 2);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.025)`; g.fillRect(x + Math.random() * S / 2, y + Math.random() * S / 2, 3 + Math.random() * 30, 2 + Math.random() * 6); }
    g.strokeStyle = '#2c313d'; g.lineWidth = 5; g.strokeRect(x + 2, y + 2, S / 2 - 4, S / 2 - 4);
    g.fillStyle = '#7d8597';
    for (const [bx, by] of [[14, 14], [S / 2 - 14, 14], [14, S / 2 - 14], [S / 2 - 14, S / 2 - 14]]) { g.beginPath(); g.arc(x + bx, y + by, 4, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// floor paint, covering x -8..8, z -8..4 (96 px per metre)
const DEC = { x0: -8, z0: -8, w: 16, h: 12, ppm: 96 };
function decalTex() {
  const W = DEC.w * DEC.ppm, H = DEC.h * DEC.ppm;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const P = (x: number, z: number): [number, number] => [(x - DEC.x0) * DEC.ppm, (z - DEC.z0) * DEC.ppm];
  const m = DEC.ppm;
  // scuffs and tyre marks first (under the paint)
  for (let i = 0; i < 70; i++) {
    const [x, y] = P(-8 + Math.random() * 16, -8 + Math.random() * 12);
    const r = (0.2 + Math.random() * 0.7) * m;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(20,22,28,0.22)'); gr.addColorStop(1, 'rgba(20,22,28,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * (0.4 + Math.random() * 0.6), Math.random() * 3, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(18,20,26,0.25)'; g.lineWidth = 0.14 * m;
  for (let i = 0; i < 3; i++) { const [x, y] = P(3 + i, 0); g.beginPath(); g.arc(x, y, (3 + i * 0.7) * m, 2.2, 3.6); g.stroke(); }
  // big painted hexagon around the platform
  const hex = (r: number) => { g.beginPath(); for (let k = 0; k <= 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const [x, y] = P(Math.cos(a) * r, Math.sin(a) * r); k ? g.lineTo(x, y) : g.moveTo(x, y); } };
  g.lineJoin = 'miter';
  hex(2.55); g.strokeStyle = '#ff8514'; g.lineWidth = 0.16 * m; g.stroke();
  hex(2.3); g.strokeStyle = 'rgba(240,240,242,0.85)'; g.lineWidth = 0.04 * m; g.setLineDash([0.25 * m, 0.18 * m]); g.stroke(); g.setLineDash([]);
  // launch lane towards the door with chevrons
  const lane = (u: number, side: number): [number, number] => { const x = 0.4 + 3.4 * u + side * 0.85, z = -2.4 - 5.2 * u; return P(x, z); };
  g.strokeStyle = '#ffc21a'; g.lineWidth = 0.1 * m;
  for (const s of [-1, 1]) { g.beginPath(); const a = lane(0, s), b = lane(1, s); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
  g.fillStyle = 'rgba(255,194,26,0.9)';
  for (let k = 1; k < 6; k++) {
    const u = k / 6; const [cx, cy] = P(0.4 + 3.4 * u, -2.4 - 5.2 * u);
    g.save(); g.translate(cx, cy); g.rotate(Math.atan2(-5.2, 3.4) + Math.PI / 2);
    g.beginPath(); g.moveTo(-0.5 * m, 0.15 * m); g.lineTo(0, -0.25 * m); g.lineTo(0.5 * m, 0.15 * m); g.lineTo(0.5 * m, 0.33 * m); g.lineTo(0, -0.07 * m); g.lineTo(-0.5 * m, 0.33 * m); g.closePath(); g.fill();
    g.restore();
  }
  // hazard stripes at the door
  { const [x0, y0] = P(-2, -7.95); const w = 12 * m, h = 0.45 * m;
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
    g.fillStyle = '#ffc21a'; g.fillRect(x0, y0, w, h); g.fillStyle = '#1b1d22';
    for (let x = x0 - h; x < x0 + w + h; x += 0.5 * m) { g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x + 0.25 * m, y0 + h); g.lineTo(x + 0.25 * m + h, y0); g.lineTo(x + h, y0); g.fill(); }
    g.restore(); }
  // Guardian bay box
  { const [cx, cy] = P(5.6, -4.6); g.save(); g.translate(cx, cy); g.rotate(0.45);
    g.strokeStyle = '#ffc21a'; g.lineWidth = 0.12 * m; g.strokeRect(-2.2 * m, -2.0 * m, 4.4 * m, 4.0 * m);
    g.fillStyle = 'rgba(255,194,26,0.85)'; g.font = `italic 900 ${0.42 * m}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText('GUARDIAN BAY', 0, 1.75 * m);
    g.restore(); }
  // walkway to the parts rack
  g.strokeStyle = 'rgba(240,240,242,0.7)'; g.lineWidth = 0.06 * m; g.setLineDash([0.4 * m, 0.25 * m]);
  g.beginPath(); g.moveTo(...P(-2.6, -1.2)); g.lineTo(...P(-4.4, -2.4)); g.stroke(); g.setLineDash([]);
  // lived-in: oil stains under the benches, a hot-work box round the welding bench, armour bootprints to the door
  for (const [ox, oz, orr] of [[-1.5, -6.4, 0.55], [-3.2, -0.2, 0.45], [-7.2, 1.2, 0.5], [3.7, -2.0, 0.4], [-6.0, -6.1, 0.35]]) {
    for (let k = 0; k < 6; k++) {
      const [x, y] = P(ox + (Math.random() - 0.5) * orr, oz + (Math.random() - 0.5) * orr); const r = orr * (0.3 + Math.random() * 0.5) * m;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(10,11,16,0.4)'); gr.addColorStop(0.7, 'rgba(10,11,16,0.25)'); gr.addColorStop(1, 'rgba(10,11,16,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * (0.6 + Math.random() * 0.4), Math.random() * 3, 0, 7); g.fill();
    }
  }
  { const [cx, cy] = P(-1.45, -6.55); g.save(); g.translate(cx, cy); g.rotate(-0.25);
    g.strokeStyle = '#ff8514'; g.lineWidth = 0.1 * m; g.setLineDash([0.3 * m, 0.15 * m]); g.strokeRect(-1.5 * m, -0.95 * m, 3.0 * m, 1.9 * m); g.setLineDash([]);
    g.fillStyle = 'rgba(255,133,20,0.9)'; g.font = `italic 900 ${0.26 * m}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText('HOT WORK', 0, 1.25 * m);
    g.restore(); }
  for (let k = 0; k < 9; k++) {
    const u = 0.12 + k * 0.1, side = k % 2 ? 1 : -1;
    const x = 0.4 + 3.4 * u + side * 0.22, z = -2.4 - 5.2 * u;
    const [cx, cy] = P(x, z); g.save(); g.translate(cx, cy); g.rotate(Math.atan2(-5.2, 3.4) + Math.PI / 2);
    g.fillStyle = `rgba(16,18,24,${0.32 - k * 0.025})`;
    g.beginPath(); g.ellipse(0, -0.08 * m, 0.11 * m, 0.15 * m, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(0, 0.16 * m, 0.09 * m, 0.07 * m, 0, 0, 7); g.fill();
    g.restore();
  }
  // logo, read from the camera side
  { const [cx, cy] = P(0, 2.95);
    g.save(); g.translate(cx, cy); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 900 ${0.46 * m}px system-ui, sans-serif`;
    g.lineWidth = 0.08 * m; g.strokeStyle = '#c9242a'; g.strokeText("ROCKET RONNIE'S", 0, 0);
    g.fillStyle = '#f2f2f4'; g.fillText("ROCKET RONNIE'S", 0, 0);
    g.font = `800 ${0.2 * m}px system-ui, sans-serif`; g.fillStyle = '#ff8514'; g.fillText('SUIT LAB  ·  BAY 07', 0, 0.5 * m);
    // worn paint: knock little holes out of the letters
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(0,0,0,${0.3 + Math.random() * 0.5})`; g.beginPath(); g.arc((Math.random() - 0.5) * 3.4 * m, (Math.random() - 0.5) * 0.8 * m, Math.random() * 0.03 * m, 0, 7); g.fill(); }
    g.restore(); }
  // the paint is worn where feet and trolleys go: knock tiny flecks out of everything
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + Math.random() * 0.5})`; g.beginPath(); g.arc(Math.random() * W, Math.random() * H, Math.random() * 0.035 * m, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** glowing hex lift pad on the two hatch halves: colour map and emissive (lines only) map */
function hexPadTex() {
  const S = 512;
  const mk = (glow: boolean) => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d')!;
    g.fillStyle = glow ? '#000' : '#2c313c'; g.fillRect(0, 0, S, S);
    const r = 34, h = Math.sqrt(3) * r;
    g.lineWidth = glow ? 3 : 5; g.strokeStyle = glow ? '#3a9fae' : '#1b1f27';
    for (let row = -1; row < S / h + 1; row++) for (let col = -1; col < S / (r * 1.5) + 1; col++) {
      const cx = col * r * 1.5, cy = row * h + (col % 2 ? h / 2 : 0);
      g.beginPath(); for (let k = 0; k <= 6; k++) { const a = k * Math.PI / 3; k ? g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : g.moveTo(cx + r, cy); } g.stroke();
    }
    // centre hexagon and rim
    g.lineWidth = glow ? 10 : 12; g.strokeStyle = glow ? '#ffffff' : '#11141a';
    g.beginPath(); for (let k = 0; k <= 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; k ? g.lineTo(S / 2 + Math.cos(a) * 120, S / 2 + Math.sin(a) * 120) : g.moveTo(S / 2 + Math.cos(a) * 120, S / 2 + Math.sin(a) * 120); } g.stroke();
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 10, 0, 7); g.stroke();
    if (!glow) { g.fillStyle = '#ff8514'; g.font = 'italic 900 90px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SF', S / 2, S / 2 + 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  return { map: mk(false), glow: mk(true) };
}

const floorVS = `uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vW; varying float vDepth;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vUvR = textureMatrix * vec4(position, 1.0);
    vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const floorFS = `uniform vec3 color; uniform sampler2D tDiffuse; uniform sampler2D tPlates; uniform sampler2D tDecal;
  uniform float amb; uniform float spotK; uniform float sunK; uniform float alarm; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
  uniform vec4 decRect; uniform float time; uniform float wet; uniform vec3 doorCol; uniform vec4 puddles[5];
  varying vec4 vUvR; varying vec3 vW; varying float vDepth;
  float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(fh(i), fh(i+vec2(1,0)), f.x), mix(fh(i+vec2(0,1)), fh(i+vec2(1,1)), f.x), f.y); }
  void main(){
    vec3 base = texture2D(tPlates, vW.xz / 4.0).rgb;
    float gloss = smoothstep(0.03, 0.06, dot(base, vec3(0.3, 0.59, 0.11)));
    // grime: darker along the walls and in blotches
    float wallD = min(min(vW.x + 9.0, 11.0 - vW.x), vW.z + 8.0);
    float blot = fn(vW.xz * 0.7) * 0.6 + fn(vW.xz * 2.3) * 0.4;
    base *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 2.2, wallD)) - 0.12 * smoothstep(0.55, 0.8, blot);
    // puddles: dark, glassy, with rain ripples when it's wet outside
    float pud = 0.0; vec2 rip = vec2(0.0);
    for (int i = 0; i < 5; i++) {
      vec4 p = puddles[i];
      if (p.w <= 0.0) continue;
      vec2 d = vW.xz - p.xy;
      float e = length(d * vec2(1.0, 1.35)) + (fn(vW.xz * 1.6 + float(i) * 7.0) - 0.5) * 0.55 * p.z;
      pud = max(pud, smoothstep(p.z, p.z * 0.75, e) * p.w);
    }
    if (pud > 0.0 && wet > 0.0) {
      vec2 cell = floor(vW.xz * 2.2); vec2 cp = (cell + 0.5) / 2.2;
      float ph = fract(time * 0.9 + fh(cell) * 7.0);
      float rr = length(vW.xz - cp) - ph * 0.3;
      float ring = sin(rr * 70.0) * smoothstep(0.05, 0.0, abs(rr)) * (1.0 - ph) * step(0.45, fh(cell + 3.0));
      rip = vec2(ring) * 0.006 * wet;
    }
    vec2 du = vec2((vW.x - decRect.x) / decRect.z, 1.0 - (vW.z - decRect.y) / decRect.w);
    if (du.x > 0.0 && du.x < 1.0 && du.y > 0.0 && du.y < 1.0) { vec4 d = texture2D(tDecal, du); base = mix(base, d.rgb, d.a); gloss *= 1.0 - d.a * 0.35; }
    float r2 = dot(vW.xz, vW.xz);
    float light = amb * (0.55 + 0.75 * exp(-r2 / 30.0)) + spotK * 1.4 * exp(-r2 / 5.0);
    vec3 col = base * light * vec3(1.0, 0.97, 0.93);
    // sunlight through the open door
    float door = smoothstep(-2.5, -1.5, vW.x) * smoothstep(10.5, 9.5, vW.x) * exp(-max(0.0, vW.z + 8.0) * 0.18);
    col += base * sunK * door * vec3(1.6, 1.25, 0.85);
    col += base * doorCol * door;
    col += vec3(0.5, 0.03, 0.02) * alarm * exp(-r2 / 40.0);
    // blurred reflection, stronger at grazing angles
    vec2 ruv = vUvR.xy / vUvR.w + rip * pud;
    col *= 1.0 - 0.45 * pud;
    float bl = 0.0035;
    vec3 refl = texture2D(tDiffuse, ruv).rgb * 0.4 + (texture2D(tDiffuse, ruv + vec2(bl, 0.0)).rgb + texture2D(tDiffuse, ruv - vec2(bl, 0.0)).rgb
      + texture2D(tDiffuse, ruv + vec2(0.0, bl * 1.6)).rgb + texture2D(tDiffuse, ruv - vec2(0.0, bl * 1.6)).rgb) * 0.15;
    vec3 V = normalize(cameraPosition - vW);
    float fres = 0.2 + 0.45 * pow(1.0 - max(V.y, 0.0), 4.0);
    col += refl * mix(fres * gloss, 0.75, pud) * color;
    // puddles catch the light: a cool sheen, a lighter rim and rain rings
    col += pud * (0.05 + 0.3 * pow(1.0 - max(V.y, 0.0), 3.0)) * vec3(0.55, 0.66, 0.82) * amb;
    col += clamp(pud * (1.0 - pud) * 4.0, 0.0, 1.0) * 0.05;
    col += pud * abs(rip.x) * 22.0 * vec3(0.7, 0.8, 0.95);
    col = mix(col, fogColor, smoothstep(fogNear, fogFar, vDepth));
    gl_FragColor = vec4(col, 1.0);
  }`;

/** Two-bone industrial robot arm on a carriage that rides up and down its tower rail. */
export class RobotArm {
  base = new THREE.Group();
  private shoulder = new THREE.Group();
  private elbow = new THREE.Group();
  private hand = new THREE.Group();
  private target = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private rest: THREE.Vector3;
  private hold = 0;
  private sw = new THREE.Vector3();
  static readonly SH = new THREE.Vector3(0, -0.05, 0.26);
  constructor(side: number, rest: THREE.Vector3) {
    this.base.position.set(side * 1.62, 3.2, -0.9);
    this.base.add(wsProp('ws_arm_mount'));
    this.shoulder.position.copy(RobotArm.SH);
    this.base.add(this.shoulder);
    this.shoulder.add(wsProp('ws_arm_upper'));
    this.elbow.position.z = 1.1; this.shoulder.add(this.elbow);
    this.elbow.add(wsProp('ws_arm_fore'));
    this.hand.position.z = 0.95; this.elbow.add(this.hand);
    this.hand.add(wsProp('ws_arm_hand'));
    this.rest = rest.clone(); this.cur.copy(rest); this.target.copy(rest);
  }
  /** reach for a world point; after `hold` seconds go back to rest (Infinity = stay until release) */
  reach(p: THREE.Vector3, hold = 0.45) { this.target.copy(p); this.hold = hold; }
  release() { this.hold = 0; this.target.copy(this.rest); }
  handWorld(out = new THREE.Vector3()) { return this.hand.localToWorld(out.set(0, 0, 0.2)); }
  tipWorld(out = new THREE.Vector3()) { return this.hand.localToWorld(out.set(0, -0.06, 0.32)); }
  get restPos() { return this.rest; }
  get reaching() { return this.hold > 0; }
  update(dt: number) {
    if (this.hold > 0 && this.hold !== Infinity) { this.hold -= dt; if (this.hold <= 0) this.target.copy(this.rest); }
    this.cur.lerp(this.target, 1 - Math.exp(-dt * 7));
    // the carriage rides the rail to sit a little above the hand
    const wantY = Math.max(1.0, Math.min(3.5, this.cur.y + 0.55));
    this.base.position.y += (wantY - this.base.position.y) * (1 - Math.exp(-dt * 5));
    this.sw.copy(this.base.position).add(RobotArm.SH);
    // analytic 2-bone IK in the plane containing the shoulder and the target
    const local = this.cur.clone().sub(this.sw);
    const yaw = Math.atan2(local.x, local.z);
    const flat = Math.hypot(local.x, local.z);
    const d = Math.min(2.0, Math.max(0.3, Math.hypot(flat, local.y)));
    const a = 1.1, b = 0.95;
    const cosE = (a * a + b * b - d * d) / (2 * a * b);
    const elbowAng = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosE)));
    const cosS = (a * a + d * d - b * b) / (2 * a * d);
    const pitch = Math.atan2(-local.y, flat) - Math.acos(Math.max(-1, Math.min(1, cosS)));
    this.shoulder.rotation.order = 'YXZ';
    this.shoulder.rotation.set(pitch, yaw, 0);
    this.elbow.rotation.x = elbowAng;
    this.hand.rotation.x = -0.4;
  }
}

interface FitJob {
  slot: SlotId; arm: RobotArm; ai: number; parts: THREE.Object3D[]; rest: THREE.Vector3[];
  /** each part's visual centre, relative to its origin (the part meshes sit far from their object origin) */
  ctr: THREE.Vector3[]; rad: number[];
  phase: 'fetch' | 'carry' | 'fit' | 'weld' | 'scan'; t: number;
  offs: THREE.Vector3[]; from: THREE.Vector3[]; tray: THREE.Vector3; sparkT: number; seam: THREE.Vector3; box: THREE.Box3;
}

interface Callout { label: ReturnType<typeof holoLabel>; line: THREE.Line; dot: THREE.Sprite; k: number; slot: SlotId | null; side: number }

export class Workshop {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  suit: Suit;
  guardian: Suit;
  private arms: RobotArm[] = [];
  private rivet: Rivet;
  private helper: THREE.Group;
  private sparksOld: THREE.Points;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private ring: THREE.Mesh;
  private t = 0;
  orbit = { yaw: 0.35, pitch: 0.08, dist: 5.2, ty: 1.15, tyGoal: 1.15, distGoal: 5.2, zoom: 1, zoomGoal: 1 };
  /** while true the suit-up cinematic drives the camera and the suit */
  cinematic = false;
  robotArms: RobotArm[] = [];
  lights!: { hemi: THREE.HemisphereLight; key: THREE.DirectionalLight; rim: THREE.DirectionalLight; cyan: THREE.PointLight; ceil: THREE.Mesh[]; base: number[] };
  spots: { light: THREE.SpotLight; cone: THREE.Mesh }[] = [];
  hatch: THREE.Mesh[] = [];
  pitLight!: THREE.PointLight;
  pitGlow!: THREE.MeshBasicMaterial;
  doors: THREE.Object3D[] = [];
  doorOpen = 1;          // 0 closed .. 1 open
  beacons: { cone: THREE.Mesh; light: THREE.SpotLight }[] = [];
  sunIn!: THREE.DirectionalLight;
  target!: THREE.Group;
  helperArm: THREE.Group;
  helperPos = new THREE.Vector3(-1.6, 1.7, 1.0);
  helperFree = true;     // false while the cinematic places Rivet itself
  ring2!: THREE.Mesh;
  private suitSpin = 0;
  private spinVel = 0;
  /** where the suit sits on screen (fraction); UI side panels shift it */
  screenShift = 0;
  /** post-process hints for main: background blur strength and focus distance */
  dof = 0;
  focusDist = 5;
  /** names for the hologram labels (set by the UI) */
  labelFor: (slot: SlotId) => string = (s) => s.toUpperCase();
  /** shown on the wall screens */
  info = { name: 'MK1 ROCKET', stats: [['SPEED', 5], ['TURNING', 5], ['BOOST', 5], ['LIFT', 5]] as [string, number][] };

  // new bits
  private floor: Reflector;
  private floorU!: Record<string, THREE.IUniform>;
  private weld = new WeldSparks();
  private puffs = new Puffs();
  private dust: Dust;
  private beams: THREE.Mesh[] = [];
  private rig!: THREE.Object3D;
  private rigMats: THREE.Material[] = [];
  private rigFade = 1;
  private weldLight = new THREE.PointLight('#bfe6ff', 0, 3.5, 2);
  private arcGlow: THREE.Sprite[] = [];
  private scanRing: THREE.Mesh[] = [];
  private jobs: FitJob[] = [];
  private fitN = 0;
  private trays: THREE.Vector3[] = [];
  private trayGlow: THREE.Sprite[] = [];
  private shadows: THREE.Mesh[] = [];
  private hexMat!: THREE.MeshToonMaterial;
  private holoRoot = new THREE.Group();
  private holoSpin = new THREE.Group();
  private holoKey = '';
  private holoCache = new Map<string, THREE.Group>();
  private holoLbl = holoLabel();
  private holoPop = 0;
  private callouts: Callout[] = [];
  private focusSlot: SlotId | null = null;
  private showK = 0;
  showing = false;
  private showYaw = 0;
  private holoTable!: THREE.Object3D;
  private idleT = 0;
  private rvVel = new THREE.Vector3();
  private rvYaw = 0.5;
  private drones: { o: THREE.Object3D; rotors: THREE.Mesh[]; curve: THREE.CatmullRomCurve3; u: number; speed: number; prev: THREE.Vector3; bank: number }[] = [];
  private crane!: { bridge: THREE.Object3D; trolley: THREE.Object3D; hook: THREE.Object3D; cable: THREE.Mesh; crate: THREE.Object3D; z: number; x: number; zGoal: number; xGoal: number; wait: number; swing: THREE.Vector2; swingV: THREE.Vector2; lastZ: number; lastX: number };
  private vents: { p: THREE.Vector3; next: number; on: number }[] = [];
  private boats: { o: THREE.Object3D; speed: number; x0: number }[] = [];
  private clouds: THREE.Mesh[] = [];
  private skyMat!: THREE.ShaderMaterial;
  private screens: { tex: THREE.CanvasTexture; cv: HTMLCanvasElement; draw: (g: CanvasRenderingContext2D, t: number) => void }[] = [];
  private screenT = 0;
  private reflectSet = new WeakSet<THREE.Object3D>();
  private paintMist = 0;
  private fitK = 0;
  private fill = new THREE.DirectionalLight('#cfe3ff', 0.45);
  private extras!: HangarExtras;
  private beamSky = 1;

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color('#2a3142');
    s.fog = new THREE.Fog('#2a3142', 16, 36);
    this.camera.layers.enable(REFLECT);

    // ---------------- lights: calm workshop lighting. A soft warm key from the ceiling lamps up front,
    // a cool fill from the open door on the other side, a gentle rim, and a warm bounce off the floor.
    // Kept low enough that the white armour never blows out.
    const hemi = new THREE.HemisphereLight('#e4e9f2', '#4a4640', 0.95); s.add(hemi);
    const key = new THREE.DirectionalLight('#ffe9d0', 1.55); key.position.set(3, 8, 5.5); s.add(key);
    const fill = this.fill; fill.position.set(-5, 3, 3); s.add(fill);
    const rim = new THREE.DirectionalLight('#9fe6ff', 0.95); rim.position.set(-3, 4, -6); s.add(rim);
    const cyan = new THREE.PointLight('#40f2ff', 0, 1.8, 2); cyan.position.set(0, 0.32, 0.2); s.add(cyan);
    this.lights = { hemi, key, rim, cyan, ceil: [], base: [0.95, 1.55, 0.95, 0] };
    this.sunIn = new THREE.DirectionalLight('#ffd9a0', 0); this.sunIn.position.set(4, 5, -14); this.sunIn.target.position.set(0, 0, 2); s.add(this.sunIn, this.sunIn.target);
    this.weldLight.position.set(0, 1, 0.5); s.add(this.weldLight);

    // ---------------- the hangar room (Blender)
    const statics = new THREE.Group(); s.add(statics);
    statics.add(wsProp('ws_shell'));
    const rig = wsProp('ws_rig'); s.add(rig); this.markReflect(rig);
    // own copies of the rig's materials, so it can turn see-through when the camera looks down from above it
    this.rig = rig;
    rig.traverse((c) => { const m = c as THREE.Mesh; if (!m.isMesh) return;
      const cl = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => { const y = x.clone(); this.rigMats.push(y); return y; });
      m.material = Array.isArray(m.material) ? cl : cl[0]; });
    // lamp housings + glowing bars
    for (let i = 0; i < 6; i++) {
      const x = -6 + (i % 3) * 6, z = -4 + Math.floor(i / 3) * 6;
      const h = wsProp('ws_lamp'); h.position.set(x, 8.45, z); statics.add(h);
      const l = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.3), new THREE.MeshBasicMaterial({ color: '#fff6d8' }));
      l.position.set(x, 8.44, z); s.add(l); this.lights.ceil.push(l);
    }
    // shafts of light from the high windows, with dust floating in them
    const beamDefs: { from: THREE.Vector3; to: THREE.Vector3; r: number }[] = [
      { from: new THREE.Vector3(-8.9, 8.0, -5.5), to: new THREE.Vector3(-3.5, 0, -3.0), r: 1.3 },
      { from: new THREE.Vector3(-8.9, 8.0, -1.5), to: new THREE.Vector3(-3.0, 0, 0.8), r: 1.3 },
      { from: new THREE.Vector3(-8.9, 8.0, 2.5), to: new THREE.Vector3(-3.2, 0, 4.5), r: 1.3 },
      { from: new THREE.Vector3(10.9, 8.0, -5.5), to: new THREE.Vector3(6.0, 0, -2.5), r: 1.2 },
    ];
    for (const b of beamDefs) { const m = lightBeam(b.from, b.to, 0.38, b.r, new THREE.Color('#ffe2b0'), 1); s.add(m); this.beams.push(m); }
    this.dust = new Dust(beamDefs);
    s.add(this.dust.points);

    // ---------------- shiny floor: a mirror that only sees the REFLECT layer, with plates and paint on top
    const fs = new THREE.Shape(); fs.moveTo(-30, -30); fs.lineTo(30, -30); fs.lineTo(30, 30); fs.lineTo(-30, 30); fs.lineTo(-30, -30);
    const hole = new THREE.Path(); hole.absarc(0, 0, 0.95, 0, Math.PI * 2, true); fs.holes.push(hole);
    const fgeo = new THREE.ShapeGeometry(fs, 48); fgeo.rotateX(-Math.PI / 2);
    this.floor = new Reflector(fgeo, {
      textureWidth: 512, textureHeight: 512, multisample: 0, color: '#ffffff',
      shader: {
        name: 'SkyforgeFloor',
        uniforms: {
          color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tPlates: { value: null }, tDecal: { value: null },
          amb: { value: 1 }, spotK: { value: 0 }, sunK: { value: 0 }, alarm: { value: 0 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 16 }, fogFar: { value: 36 },
          decRect: { value: new THREE.Vector4(DEC.x0, DEC.z0, DEC.w, DEC.h) },
          time: { value: 0 }, wet: { value: 0 }, doorCol: { value: new THREE.Color(0, 0, 0) },
          puddles: { value: [new THREE.Vector4(8.9, -6.0, 0.95, 1), new THREE.Vector4(-2.2, -3.2, 0.42, 1), new THREE.Vector4(-6.9, -2.0, 0.5, 1), new THREE.Vector4(3.0, -7.2, 1.5, 0), new THREE.Vector4(-0.3, -7.45, 1.0, 0)] },
        },
        vertexShader: floorVS, fragmentShader: floorFS,
      },
    });
    this.floor.camera.layers.set(REFLECT);
    this.floorU = (this.floor.material as THREE.ShaderMaterial).uniforms;
    this.floorU.tPlates.value = plateTex();
    this.floorU.tDecal.value = decalTex();
    this.floorU.fogColor.value = (s.fog as THREE.Fog).color;
    s.add(this.floor);

    // ---------------- lift platform, hatch (hex pad), pit
    const toon = (c: THREE.ColorRepresentation) => new THREE.MeshToonMaterial({ color: c, gradientMap: wsToonG });
    const dark = toon('#2b2f3a'), grey = toon('#5b6272');
    const ringGeo = (r0: number, r1: number) => new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2);
    const plat = new THREE.Group();
    const platSide = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.22, 40, 1, true), grey); platSide.position.y = 0.11; plat.add(platSide);
    const platTop = new THREE.Mesh(ringGeo(0.95, 1.5), grey); platTop.position.y = 0.22; plat.add(platTop);
    const plat2 = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.2, 0.08, 40, 1, true), dark); plat2.position.y = 0.26; plat.add(plat2);
    const plat2Top = new THREE.Mesh(ringGeo(0.95, 1.15), dark); plat2Top.position.y = 0.3; plat.add(plat2Top);
    for (let k = 0; k < 12; k++) { // bolts round the platform
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6), toon('#9aa3b5')); const a = k * Math.PI / 6;
      b.position.set(Math.cos(a) * 1.33, 0.235, Math.sin(a) * 1.33); plat.add(b);
    }
    const hz = new THREE.Mesh(new THREE.CylinderGeometry(1.72, 1.72, 0.12, 40, 1, true), new THREE.MeshLambertMaterial({ map: (() => { const t = stripeTex(); t.repeat.set(12, 1); return t; })() }));
    hz.position.y = 0.06; plat.add(hz);
    s.add(plat); this.markReflect(plat);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.035, 8, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(1.5) }));
    this.ring.position.y = 0.3; s.add(this.ring); this.markReflect(this.ring);
    const hp = hexPadTex();
    this.hexMat = new THREE.MeshToonMaterial({ map: hp.map, gradientMap: wsToonG, emissive: new THREE.Color('#40f2ff'), emissiveMap: hp.glow, emissiveIntensity: 0.7 });
    for (const side of [1, -1]) {
      const g = new THREE.CircleGeometry(0.95, 32, side > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
      const h = new THREE.Mesh(g, this.hexMat); h.position.y = 0.295;
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.8), new THREE.MeshBasicMaterial({ color: '#ffc21a' })); lip.position.set(side * 0.015, 0.01, 0); h.add(lip);
      h.userData.side = side; s.add(h); this.hatch.push(h);
    }
    this.ring2 = this.hatch[0];
    const pit = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.4, 32, 1, true), new THREE.MeshLambertMaterial({ color: '#20242e', side: THREE.BackSide }));
    pit.position.y = -1.0; s.add(pit);
    this.pitGlow = new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.94, 0.06, 32, 1, true), this.pitGlow); b.position.y = -0.2 - i * 0.5; s.add(b); }
    const pitFloor = new THREE.Mesh(new THREE.CircleGeometry(0.95, 32).rotateX(-Math.PI / 2), this.pitGlow); pitFloor.position.y = -2.15; s.add(pitFloor);
    this.pitLight = new THREE.PointLight('#40f2ff', 0, 5, 2); this.pitLight.position.y = -0.6; s.add(this.pitLight);
    const topGlow = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.03, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(1.5) })); topGlow.position.y = 3.2; s.add(topGlow);

    // ---------------- contact shadows under the feet and the suit
    const bt = blobTex();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, opacity: 0.7, color: '#000' }));
      m.renderOrder = 2; s.add(m); this.shadows.push(m);
    }

    // ---------------- robot arms on the tower rails, and the part feeders beside them
    const armL = new RobotArm(1, new THREE.Vector3(1.15, 2.7, -0.3));
    const armR = new RobotArm(-1, new THREE.Vector3(-1.15, 2.7, -0.3));
    this.arms.push(armL, armR); s.add(armL.base, armR.base);
    this.robotArms = this.arms;
    this.markReflect(armL.base); this.markReflect(armR.base);
    const gt = glowTex();
    for (const side of [1, -1]) {
      const f = wsProp('ws_feeder'); f.position.set(side * 2.55, 0, -0.05); f.rotation.y = side * 0.6; statics.add(f);
      this.trays.push(new THREE.Vector3(side * 2.55, 1.12, -0.05));
      const tg = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: new THREE.Color('#40f2ff').multiplyScalar(3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      tg.position.set(side * 2.55, 1.2, -0.05); tg.scale.setScalar(0.9); s.add(tg); this.trayGlow.push(tg);
    }
    for (let i = 0; i < 2; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: new THREE.Color('#d8f0ff').multiplyScalar(2.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.scale.setScalar(0.3); s.add(sp); this.arcGlow.push(sp);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.025, 40, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      ring.visible = false; s.add(ring); this.scanRing.push(ring);
    }
    s.add(this.weld.lines, this.weld.heads, this.puffs.points);
    this.weld.floorY = (x, z) => (Math.hypot(x, z) < 1.7 ? 0.3 : 0.0);

    // ---------------- big sliding hangar doors (behind the wall; they slide out of sight when open)
    for (const side of [-1, 1]) {
      const d = wsProp('ws_door'); d.userData.side = side; d.position.set(4 + side * 3, 0, -8.5); s.add(d); this.doors.push(d);
    }
    // view through the door: sky + sea with sparkles, drifting clouds, boats going by
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 }, top: { value: new THREE.Color(0.2, 0.55, 0.95) }, hor: { value: new THREE.Color(0.75, 0.9, 1.0) }, sea: { value: new THREE.Color(0.1, 0.6, 0.78) },
        sunCol: { value: new THREE.Color(1, 0.95, 0.85) }, sunPos: { value: new THREE.Vector2(0.75, 0.9) }, sunK: { value: 0.6 }, rain: { value: 0 }, night: { value: 0 }, sunR: { value: 0.04 },
      }, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
      fragmentShader: `uniform float time; uniform vec3 top; uniform vec3 hor; uniform vec3 sea; uniform vec3 sunCol; uniform vec2 sunPos; uniform float sunK; uniform float rain; uniform float night; uniform float sunR;
        varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec3 c;
          vec2 d = (vUv - sunPos) * vec2(2.0, 1.0);
          float r = length(d);
          if (vUv.y > 0.32) {
            c = mix(hor, top, pow((vUv.y - 0.32) / 0.68, 0.8));
            float disc = smoothstep(sunR, sunR * 0.8, r);
            if (night > 0.5) disc *= 1.0 - 0.25 * step(0.6, h(floor(vUv * 90.0)));   // moon craters
            c += sunCol * (disc * 1.1 + exp(-r * 8.0) * 0.4) * sunK;
            if (night > 0.0) {
              vec2 cell = floor(vUv * vec2(170.0, 85.0));
              float st = step(0.982, h(cell)) * (0.55 + 0.45 * sin(time * 2.5 + h(cell + 7.0) * 40.0));
              c += vec3(st) * night * smoothstep(0.34, 0.5, vUv.y);
            }
          } else {
            c = mix(sea * 0.8, sea, vUv.y / 0.32);
            vec2 cell = floor(vec2(vUv.x * 90.0, vUv.y * 160.0));
            float sp = step(0.985, h(cell + floor(time * 2.0)));
            c += vec3(1.2) * sp * smoothstep(0.0, 0.3, vUv.y) * (1.0 - 0.8 * rain) * (1.0 - 0.95 * night);
            // the sun (or moon) path glittering on the water
            float path = exp(-abs(vUv.x - sunPos.x) * 16.0) * smoothstep(0.02, 0.3, vUv.y);
            c += sunCol * path * sunK * 0.5 * step(0.5, h(vec2(floor(vUv.x * 120.0), floor(vUv.y * 200.0 + time * 3.0))));
            c = mix(c, hor, smoothstep(0.26, 0.32, vUv.y));
          }
          if (rain > 0.0) {
            vec2 q = vec2(vUv.x * 70.0 + vUv.y * 10.0, vUv.y * 7.0 + time * 6.0);
            float col = floor(q.x);
            float seg = fract(q.y + h(vec2(col, 1.0)) * 13.0);
            float streak = step(0.55, h(vec2(col, floor(q.y + h(vec2(col, 1.0)) * 13.0)))) * smoothstep(0.0, 0.1, seg) * smoothstep(0.6, 0.3, seg) * smoothstep(0.5, 0.0, abs(fract(q.x) - 0.5));
            c = mix(c, vec3(0.85, 0.9, 1.0), streak * 0.4 * rain);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), this.skyMat);
    sky.position.set(4, 4, -11); s.add(sky);
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.6 + Math.random() * 0.5, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
      c.scale.set(2, 0.7, 0.3); c.position.set(-3 + i * 2.8, 5.2 + Math.random() * 1.5, -10.8); s.add(c); this.clouds.push(c);
    }
    try {
      for (const [name, sc, y, speed, x0] of [['boat_sail', 0.035, 2.35, 0.12, -1], ['boat_ferry', 0.03, 2.42, -0.07, 9], ['boat_fish', 0.045, 1.9, 0.18, 4]] as [string, number, number, number, number][]) {
        const b = prop(name, { cast: false, receive: false }); b.scale.setScalar(sc); b.position.set(x0, y, -10.6); b.rotation.y = speed > 0 ? -Math.PI / 2 : Math.PI / 2;
        s.add(b); this.boats.push({ o: b, speed, x0 });
      }
    } catch { /* world props not loaded (tests): no boats */ }
    // red alarm beacons above the door posts
    for (const x of [-2.25, 10.25]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.5, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ff3020', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      cone.geometry.translate(0, -1.75, 0); cone.geometry.rotateZ(Math.PI / 2);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3020').multiplyScalar(2) }));
      const g = new THREE.Group(); g.position.set(x, 6.9, -7.6); g.add(cone, bulb); s.add(g);
      const light = new THREE.SpotLight('#ff2a1a', 0, 22, 0.5, 0.6, 1.2); g.add(light, light.target); light.target.position.set(4, 0, 0);
      this.beacons.push({ cone, light });
    }

    // ---------------- Guardian MK in its gantry bay
    const bay = wsProp('ws_bay'); bay.position.set(5.6, 0, -4.6); bay.rotation.y = -0.45; statics.add(bay);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshBasicMaterial({ map: signTex('ROCKET RONNIE', 'GUARDIAN MK BAY') }));
    sign.position.set(0, 5.85, -0.4); bay.add(sign);
    this.guardian = new Suit();
    const gp = PRESETS.find((p) => p.id === 'guardian')!;
    this.guardian.setLoadout(gp.loadout);
    this.guardian.setPose('hero');
    this.guardian.root.scale.setScalar(gp.scale || 1.4);
    this.guardian.root.position.set(5.6, 0.35, -4.6);
    this.guardian.root.rotation.y = -0.45;
    s.add(this.guardian.root);

    // ---------------- furniture
    const put = (name: string, x: number, z: number, ry = 0, y = 0, still = true) => { const o = wsProp(name); o.position.set(x, y, z); o.rotation.y = ry; (still ? statics : s).add(o); return o; };
    put('ws_bench', -7.95, 1.4, Math.PI / 2);
    put('ws_chest', -7.9, -0.9, Math.PI / 2);
    put('ws_welder', 3.6, -2.2, -0.5);
    put('ws_barrel', 8.6, 0.6); put('ws_barrel', 9.2, 1.1, 1);
    for (let i = 0; i < 4; i++) put('ws_crate', 7.5 + (i % 2) * 1.1, -1.5 + (i % 2) * 0.2, 0.2 * i, Math.floor(i / 2) * 0.7);
    put('ws_crate', -6.6, -6.4, 0.3); put('ws_crate', -5.7, -6.6, -0.2); put('ws_crate', -6.2, -6.5, 0.1, 0.7);
    const dock = put('ws_dock', -3.3, -0.5, 0.5);
    this.dockSeat = dock.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    for (const [x, z] of [[-4.3, 1.3], [4.2, 1.8], [-4.0, -5.7]]) { put('ws_vent', x, z); this.vents.push({ p: new THREE.Vector3(x, 0.08, z), next: 1 + Math.random() * 5, on: 0 }); }
    // Version 12: Hall of Armour, welding bench, sweeper bots, floor cables
    this.extras = new HangarExtras(s, this.weld, this.puffs, (o) => this.markReflect(o));
    // screens: console monitor and two big wall screens
    const con = put('ws_console', -2.45, 1.7, 0.6);
    this.addScreen(con, 512, 300, (g, t) => this.drawConsole(g, t));
    const w1 = put('ws_wallscreen', -6.6, -7.86, 0, 2.5);
    this.addScreen(w1, 768, 420, (g, t) => this.drawOpsScreen(g, t));
    // the live blueprint board (Blender frame; the picture is drawn from the suit itself)
    const bp = put('ws_blueprint', -3.85, -7.86, 0, 2.5);
    this.addScreen(bp, 1024, 636, (g, t) => this.extras.drawBlueprint(g, t, this.info));
    // racks with real spare parts
    this.buildRacks();
    // bake the still furniture and the display racks into a few big meshes (far fewer draw calls on iPad)
    mergeStatic(statics);
    // test-fire target on a stand
    this.target = new THREE.Group();
    const tStand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.4, 8), dark); tStand.position.y = 0.7; this.target.add(tStand);
    const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.08, 16), dark); tBase.position.y = 0.04; this.target.add(tBase);
    ['#ffffff', '#d41c1c', '#ffffff', '#d41c1c', '#ffd23a'].forEach((c, i) => {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.55 - i * 0.11, 0.55 - i * 0.11, 0.05 + i * 0.01, 28), toon(c)); d.rotation.x = Math.PI / 2; d.position.set(0, 1.55, i * 0.006); this.target.add(d);
    });
    this.target.position.set(-4.4, 0, 2.9); this.target.lookAt(0, 0, 0); s.add(this.target);

    // ---------------- hologram table
    const holo = put('ws_holo', 1.45, 1.6, 0, 0, false);
    this.holoTable = holo;
    this.holoRoot.position.set(holo.position.x, 0.95, holo.position.z);
    s.add(this.holoRoot);
    const beam = lightBeam(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.75, 0), 0.12, 0.38, new THREE.Color('#40f2ff').multiplyScalar(1.3), 1.4);
    beam.position.set(0, 0, 0); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), UP);
    this.holoRoot.add(beam, this.holoSpin);
    this.holoSpin.position.y = 0.48;
    this.holoLbl.sprite.scale.set(0.62, 0.62 / this.holoLbl.aspect, 1);
    this.holoLbl.sprite.position.y = 1.02;
    this.holoRoot.add(this.holoLbl.sprite);
    // callout labels for parts on the suit
    for (let i = 0; i < 4; i++) {
      const label = holoLabel();
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(2), transparent: true, depthTest: false, depthWrite: false }));
      line.renderOrder = 19; line.frustumCulled = false;
      const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: new THREE.Color('#40f2ff').multiplyScalar(3), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
      dot.renderOrder = 21; dot.scale.setScalar(0.1);
      label.sprite.visible = line.visible = dot.visible = false;
      s.add(label.sprite, line, dot);
      this.callouts.push({ label, line, dot, k: 0, slot: null, side: 1 });
    }

    // ---------------- busy hangar: drones, crane
    const paths = [
      [[-6, 3.2, -4.5], [-3.2, 4.2, -6.2], [0.5, 5.2, -5.2], [-3.6, 3.6, -2.2]],
      [[5, 3.4, 0.8], [8.4, 4.2, -2.6], [6.4, 5.4, -6.4], [3.2, 4.0, -3.8]],
      [[-7, 6.2, 4], [0, 6.8, -2.5], [8, 6.2, 3.5], [0, 6.2, 7]],
    ];
    paths.forEach((pts, i) => {
      const o = wsProp('ws_drone'); o.scale.setScalar(1.3);
      const rotors: THREE.Mesh[] = [];
      for (const [x, z] of [[0.22, 0.22], [-0.22, 0.22], [0.22, -0.22], [-0.22, -0.22]]) {
        const r = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#c8d0dc', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
        r.position.set(x, 0.07, z); o.add(r); rotors.push(r);
      }
      if (i === 1) { const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.22), toon('#ff8514')); box.position.y = -0.2; o.add(box); }
      s.add(o);
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...(p as [number, number, number]))), true, 'centripetal');
      this.drones.push({ o, rotors, curve, u: Math.random(), speed: 1.1 + i * 0.2, prev: curve.getPointAt(0), bank: 0 });
    });
    {
      const bridge = wsProp('ws_crane_bridge'); bridge.position.set(1, 8.0, 0); s.add(bridge);
      const trolley = wsProp('ws_crane_trolley'); bridge.add(trolley); trolley.position.set(0, -0.85, 0);
      const hook = wsProp('ws_crane_hook'); s.add(hook);
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1, 5), new THREE.MeshBasicMaterial({ color: '#1b1d22' }));
      cable.geometry.translate(0, -0.5, 0); s.add(cable);
      const crate = wsProp('ws_crate'); crate.position.set(0, -1.45, 0); hook.add(crate);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // straps
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 4), new THREE.MeshBasicMaterial({ color: '#ffc21a' }));
        st.position.set(sx * 0.22, -1.05, sz * 0.18); st.rotation.set(sz * 0.35, 0, -sx * 0.4); hook.add(st);
      }
      this.crane = { bridge, trolley, hook, cable, crate, z: -5, x: 2, zGoal: -5, xGoal: 2, wait: 2, swing: new THREE.Vector2(), swingV: new THREE.Vector2(), lastZ: -5, lastX: 2 };
    }

    // ---------------- four stage spotlights for the suit-up show (off until the show)
    const coneMat = () => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { k: { value: 0 }, color: { value: new THREE.Color('#fff2c8') } },
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform float k; uniform vec3 color; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(color, k * 0.22 * edge * smoothstep(0.0, 0.9, vY)); }',
    });
    for (const [x, z] of [[-3.2, 3.0], [3.2, 3.0], [-3.0, -2.8], [3.0, -2.8]]) {
      const light = new THREE.SpotLight('#fff2c8', 0, 16, 0.32, 0.45, 1.0);
      light.position.set(x, 7.2, z); light.target.position.set(0, 1.0, 0); s.add(light, light.target);
      const len = Math.hypot(x, 6.2, z);
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.35, len, 24, 1, true), coneMat());
      cone.geometry.translate(0, -len / 2, 0);
      cone.position.copy(light.position); cone.lookAt(0, 1.0, 0); cone.rotateX(-Math.PI / 2);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.5, 12), dark); lamp.position.copy(light.position); lamp.lookAt(0, 1.0, 0); lamp.rotateX(Math.PI / 2); s.add(lamp);
      cone.visible = false; s.add(cone);
      this.spots.push({ light, cone });
    }

    // ---------------- Rivet
    this.rivet = new Rivet();
    this.helper = this.rivet.root;
    this.helperArm = this.rivet.armL;
    this.helper.position.copy(this.helperPos);
    s.add(this.helper);
    this.markReflect(this.helper);

    // old-style sparks (the fly-in fallback still uses them)
    const N = 120;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.sparksOld = new THREE.Points(sg, new THREE.PointsMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(2.5), size: 0.05, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparkVel = new Float32Array(N * 3); this.sparkLife = new Float32Array(N);
    this.sparksOld.frustumCulled = false;
    s.add(this.sparksOld);

    // ---------------- the player's suit
    this.suit = new Suit();
    this.suit.root.position.y = 0.3;
    this.suit.setPose('stand');
    s.add(this.suit.root);
    this.suit.onSnap = (p) => this.snapFx(p);
    this.suit.fitter = (slot, parts) => this.fit(slot, parts);
  }
  private dockSeat = new THREE.Vector3();

  /** put an object (and its current children) on the reflection layer */
  private markReflect(o: THREE.Object3D) {
    o.traverse((c) => { if (!this.reflectSet.has(c)) { c.layers.enable(REFLECT); this.reflectSet.add(c); } });
  }

  private buildRacks() {
    const s = this.scene;
    const rack = wsProp('ws_rack');
    rack.position.set(-5.4, 0, -3.2); rack.rotation.y = 0.55;
    s.add(rack);
    const items: [SlotId, string, number, number, number][] = [
      ['helmet', 'falcon', 3, -1.3, 1.7], ['helmet', 'titan', 3, 0, 1.7], ['helmet', 'nova', 3, 1.3, 1.7],
      ['boots', 'jet', 1, -1.2, 1.8], ['boots', 'mag', 1, 0.6, 1.8],
      ['weapon', 'laser', 0, -0.9, 2.2], ['weapon', 'missiles', 0, 1.0, 2.2],
      ['chest', 'bulwark', 2, -0.6, 1.2], ['chest', 'swift', 2, 0.9, 1.2],
    ];
    for (const [slot, opt, shelf, x, sc] of items) {
      const d = new Suit();
      d.setPart(slot, opt);
      d.hideBase();
      d.root.scale.setScalar(sc);
      const box = new THREE.Box3().setFromObject(d.root);
      const c = box.getCenter(new THREE.Vector3());
      const g = new THREE.Group(); g.add(d.root);
      d.root.position.set(-c.x, -box.min.y, -c.z);
      g.position.set(x, 0.64 + shelf * 1.15, 0);
      g.rotation.y = slot === 'weapon' ? 1.2 : 0;
      rack.add(g);
    }
    mergeStatic(rack, matSig);
  }

  // ------------------------------------------------------------------ screens
  private addScreen(host: THREE.Object3D, w: number, h: number, draw: (g: CanvasRenderingContext2D, t: number) => void) {
    const sc = host.userData.screen as number[] | undefined;
    if (!sc) return;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sc[3], sc[4]), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.5, 1.5, 1.5) }));
    m.position.set(sc[0], sc[1], sc[2]); m.rotation.x = sc[5]; m.rotation.y = sc[6];
    host.add(m);
    this.screens.push({ tex, cv, draw });
    draw(cv.getContext('2d')!, 0); tex.needsUpdate = true;
  }
  private drawConsole(g: CanvasRenderingContext2D, t: number) {
    const W = g.canvas.width, H = g.canvas.height;
    g.fillStyle = '#04121b'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#40f2ff'; g.font = '700 22px ui-monospace, monospace';
    const lines = ['> CALIBRATE THRUSTERS ... OK', '> SERVO 12 TORQUE ...... OK', '> HEX CORE OUTPUT ....... 98%', '> WELD QUALITY .......... A+', '> PAINT BOOTH ........ READY', '> ARMS SYNC .............. OK', '> RIVET MOOD ........ HAPPY', '> FEEDER STOCK ........... 42'];
    const off = Math.floor(t * 1.5);
    for (let i = 0; i < 7; i++) g.fillText(lines[(i + off) % lines.length], 18, 38 + i * 30);
    g.strokeStyle = '#ff8514'; g.lineWidth = 3; g.beginPath();
    for (let x = 0; x < W; x += 6) { const y = H - 40 + Math.sin(x * 0.05 + t * 6) * 14 * Math.sin(x * 0.013 + t); x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  private drawOpsScreen(g: CanvasRenderingContext2D, t: number) {
    const W = g.canvas.width, H = g.canvas.height;
    g.fillStyle = '#061624'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ff8514'; g.font = 'italic 900 40px system-ui, sans-serif'; g.fillText('HANGAR OPS', 24, 54);
    const cx = 210, cy = 245, R = 140;
    g.strokeStyle = 'rgba(64,242,255,0.5)'; g.lineWidth = 3;
    for (const r of [R, R * 0.66, R * 0.33]) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    const a = t * 2;
    const gr = g.createConicGradient ? g.createConicGradient(a - 0.8, cx, cy) : null;
    if (gr) { gr.addColorStop(0, 'rgba(64,242,255,0)'); gr.addColorStop(0.12, 'rgba(64,242,255,0.45)'); gr.addColorStop(0.13, 'rgba(64,242,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); }
    g.strokeStyle = '#40f2ff'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
    g.fillStyle = '#ffd23a';
    for (const [bx, by] of [[0.4, -0.3], [-0.5, 0.2], [0.15, 0.6]]) { g.beginPath(); g.arc(cx + bx * R, cy + by * R, 7, 0, 7); g.fill(); }
    g.fillStyle = '#e9fdff'; g.font = '800 26px system-ui, sans-serif';
    const rows = [`WEATHER: ${this.weather}`, this.weather === 'RAIN' ? 'WIND: 24 KNOTS' : 'WIND: 12 KNOTS', 'LAUNCH BAY: READY', 'CREW DRONES: 3', `RIVET: ${(this.rivet?.currentMood ?? "happy").toUpperCase()}`];
    rows.forEach((r, i) => g.fillText(r, 400, 120 + i * 48));
    for (let k = 0; k < 12; k++) { const h = 20 + 40 * (0.5 + 0.5 * Math.sin(t * 2 + k)); g.fillStyle = k % 3 ? '#40f2ff' : '#ff8514'; g.fillRect(400 + k * 28, H - 30 - h, 20, h); }
  }

  // ------------------------------------------------------------------ holograms
  /** Show the selected part spinning above the hologram table, and point a label at it on the suit. */
  setSelection(slot: SlotId | null, option: string, title: string, sub = '') {
    this.focusSlot = slot;
    this.idleT = 0;
    if (this.showing) this.setShowOff(false);
    const holoSlot = slot ?? 'helmet';
    const holoOpt = slot ? option : (this.suit.current.helmet || 'falcon');
    const key = holoSlot + ':' + holoOpt;
    this.holoLbl.set(title.toUpperCase(), sub.toUpperCase());
    if (key === this.holoKey) return;
    this.holoKey = key;
    this.holoSpin.clear();
    let g = this.holoCache.get(key);
    if (!g) { g = this.buildHolo(holoSlot as SlotId, holoOpt); this.holoCache.set(key, g); }
    this.holoSpin.add(g);
    this.holoPop = 1;
  }
  private buildHolo(slot: SlotId, opt: string) {
    const out = new THREE.Group();
    if (opt === 'none') return out;
    const d = new Suit();
    d.setPart(slot, opt);
    d.hideBase();
    d.root.updateMatrixWorld(true);
    const mat = holoMaterial();
    const lmat = new THREE.LineBasicMaterial({ color: new THREE.Color('#9ffaff').multiplyScalar(1.8), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    const box = new THREE.Box3();
    const meshes: THREE.Mesh[] = [];
    d.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material !== d.mats.outline) meshes.push(m); });
    for (const m of meshes) {
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      geo.computeBoundingBox(); box.union(geo.boundingBox!);
      out.add(new THREE.Mesh(geo, mat));
      out.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), lmat));
    }
    if (!meshes.length) return out;
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const k = 0.5 / Math.max(size.x, size.y, size.z);
    for (const ch of out.children) { ch.position.copy(c).multiplyScalar(-k); ch.scale.setScalar(k); }
    return out;
  }

  // ------------------------------------------------------------------ show-off turntable
  setShowOff(on: boolean) {
    if (on === this.showing || this.cinematic) return;
    this.showing = on;
    this.idleT = 0;
    this.suit.setPose(on ? 'hero' : 'stand');
    if (on) { this.showYaw = 0; this.spinGoal = null; this.spinVel = 0; this.rivet.setMood('love', 4); }
  }

  // ------------------------------------------------------------------ fitting parts with the robot arms
  /** Called by the suit when a part changes: the arms fetch the new part, fit it and weld it on. */
  private fit(slot: SlotId, parts: THREE.Object3D[]) {
    if (this.cinematic) return false;
    // a newer part for the same slot replaces a job still in progress
    for (const j of [...this.jobs]) if (j.slot === slot) this.endJob(j, false);
    const S = this.suit.root.scale.x;
    this.suit.root.updateWorldMatrix(true, true);
    const groups = new Map<number, THREE.Object3D[]>();
    for (const p of parts) {
      const w = p.getWorldPosition(new THREE.Vector3());
      const rel = w.x - this.suit.root.position.x;
      const ai = Math.abs(rel) < 0.08 * S ? -1 : rel > 0 ? 0 : 1;
      groups.set(ai, [...(groups.get(ai) || []), p]);
    }
    const centre = groups.get(-1);
    if (centre) {
      groups.delete(-1);
      const free = [0, 1].filter((i) => !groups.has(i) && !this.jobs.some((j) => j.ai === i));
      const ai = free.length ? free[this.fitN++ % free.length] : -1;
      if (ai < 0) return false;
      groups.set(ai, centre);
    }
    for (const ai of groups.keys()) if (this.jobs.some((j) => j.ai === ai)) return false;
    for (const [ai, list] of groups) {
      const rest = list.map((p) => p.position.clone());
      const ctr: THREE.Vector3[] = [], rad: number[] = [];
      for (const p of list) {
        const b = new THREE.Box3().setFromObject(p);
        ctr.push(p.parent!.worldToLocal(b.getCenter(new THREE.Vector3())).sub(p.position));
        rad.push(b.getSize(new THREE.Vector3()).length() * 0.35);
      }
      const job: FitJob = {
        slot, arm: this.arms[ai], ai, parts: list, rest, ctr, rad, phase: 'fetch', t: 0, offs: [], from: [],
        tray: this.trays[ai].clone(), sparkT: 0, seam: new THREE.Vector3(), box: new THREE.Box3(),
      };
      this.jobs.push(job);
      job.arm.reach(job.tray.clone().add(new THREE.Vector3(0, 0.18, 0)), Infinity);
      this.placeOnTray(job, 0);
      sfx.whirr(0.35);
    }
    this.idleT = 0;
    return true;
  }
  /** where part i's visual centre sits when fitted */
  private partWorldRest(job: FitJob, i: number, out = new THREE.Vector3()) {
    const p = job.parts[i];
    p.parent!.updateWorldMatrix(true, false);
    return p.parent!.localToWorld(out.copy(job.rest[i]).add(job.ctr[i]));
  }
  /** part i's visual centre now */
  private partVis(job: FitJob, i: number, out = new THREE.Vector3()) {
    const p = job.parts[i];
    p.updateWorldMatrix(true, false);
    return p.localToWorld(out.copy(job.ctr[i]));
  }
  /** move part i so its visual centre is at w (scaled about that centre) */
  private setPartVis(job: FitJob, i: number, w: THREE.Vector3, scale = 1) {
    const p = job.parts[i];
    p.parent!.updateWorldMatrix(true, false);
    p.position.copy(p.parent!.worldToLocal(w.clone())).addScaledVector(job.ctr[i], -scale);
    p.scale.setScalar(scale);
  }
  private centroid(job: FitJob, out = new THREE.Vector3()) {
    out.set(0, 0, 0);
    for (let i = 0; i < job.parts.length; i++) out.add(this.partWorldRest(job, i, new THREE.Vector3()));
    return out.multiplyScalar(1 / job.parts.length);
  }
  private placeOnTray(job: FitJob, grow: number) {
    const c = this.centroid(job);
    const g = Math.max(0.01, grow);
    for (let i = 0; i < job.parts.length; i++) {
      const w = this.partWorldRest(job, i).sub(c).multiplyScalar(g).add(job.tray).add(new THREE.Vector3(0, 0.08 + job.rad[i] * 0.6, 0));
      this.setPartVis(job, i, w, g);
    }
  }
  private endJob(job: FitJob, finished: boolean) {
    this.jobs.splice(this.jobs.indexOf(job), 1);
    job.arm.release();
    this.arcGlow[job.ai].material.opacity = 0;
    this.scanRing[job.ai].visible = false;
    this.trayGlow[job.ai].material.opacity = 0;
    if (finished) for (let i = 0; i < job.parts.length; i++) { job.parts[i].position.copy(job.rest[i]); job.parts[i].scale.setScalar(1); }
  }
  private updateJobs(dt: number) {
    const S = this.suit.root.scale.x;
    let weldN = 0; const wl = new THREE.Vector3();
    for (const job of [...this.jobs]) {
      // parts removed (another change, a preset, the suit-up): stop
      const live = this.suit.getParts(job.slot);
      if (job.parts.some((p) => !live.includes(p))) { this.endJob(job, false); continue; }
      job.t += dt;
      const tg = this.trayGlow[job.ai];
      if (job.phase === 'fetch') {
        this.placeOnTray(job, Math.min(1, job.t / 0.3));
        tg.material.opacity = Math.max(0, 1 - job.t * 1.6);
        tg.scale.setScalar(0.5 + job.t * 1.2);
        if (job.t < 0.05) for (let k = 0; k < 4; k++) this.puffs.emit(job.tray, new THREE.Vector3(0, 0.6, 0), { size: 0.18, life: 0.6, alpha: 0.35, color: new THREE.Color('#9ffaff'), spread: 0.6 });
        const hand = job.arm.handWorld();
        if ((job.t > 0.45 && hand.distanceTo(job.tray) < 0.4) || job.t > 0.95) {
          job.offs = job.parts.map((_, i) => this.partVis(job, i).sub(hand));
          job.phase = 'carry'; job.t = 0;
          sfx.clamp();
        }
      } else if (job.phase === 'carry') {
        const c = this.centroid(job);
        const away = c.clone().sub(this.suit.root.position).setY(0);
        if (away.lengthSq() < 0.01) away.copy(job.arm.base.position).sub(this.suit.root.position).setY(0);
        away.normalize();
        const meanOff = job.offs.reduce((a, o) => a.add(o), new THREE.Vector3()).multiplyScalar(1 / job.offs.length);
        const approach = c.clone().add(away.multiplyScalar(0.38 * S)).add(new THREE.Vector3(0, 0.06, 0.12)).sub(meanOff);
        job.arm.reach(approach, Infinity);
        const hand = job.arm.handWorld();
        job.parts.forEach((_, i) => this.setPartVis(job, i, hand.clone().add(job.offs[i])));
        if (job.t > 0.55) {
          job.from = job.parts.map((_, i) => this.partVis(job, i));
          job.phase = 'fit'; job.t = 0;
        }
      } else if (job.phase === 'fit') {
        const u = Math.min(1, job.t / 0.16);
        const e = u * u;
        job.parts.forEach((_, i) => this.setPartVis(job, i, job.from[i].clone().lerp(this.partWorldRest(job, i), e)));
        if (u >= 1) {
          job.parts.forEach((p, i) => p.position.copy(job.rest[i]));
          const c = this.centroid(job);
          sfx.clunk(0.9 + Math.random() * 0.2); sfx.clamp(); sfx.weld(0.8);
          this.weld.emit(c, 30, 3.2);
          job.phase = 'weld'; job.t = 0;
          this.rivet.setMood('focus', 1.2);
        }
      } else if (job.phase === 'weld') {
        // the torch runs along the seam where the part meets the suit
        const li = job.t < 0.4 ? 0 : job.parts.length - 1;
        const lead = this.partWorldRest(job, li);
        const out = job.arm.base.position.clone().sub(lead).setY(0).normalize();
        const side = new THREE.Vector3().crossVectors(out, UP);
        job.seam.copy(lead).addScaledVector(out, job.rad[li] * 0.75).addScaledVector(side, Math.sin(job.t * 9) * 0.07 * S).add(new THREE.Vector3(0, Math.cos(job.t * 7) * 0.03, 0));
        job.arm.reach(job.seam.clone().addScaledVector(out, 0.24).add(new THREE.Vector3(0, 0.06, 0)), Infinity);
        job.sparkT -= dt;
        if (job.sparkT <= 0) { job.sparkT = 0.03; this.weld.emit(job.seam, 5, 2.6, out); }
        const ag = this.arcGlow[job.ai];
        ag.position.copy(job.seam); ag.material.opacity = 0.5 + Math.random() * 0.4; ag.scale.setScalar(0.08 + Math.random() * 0.1);
        weldN++; wl.add(job.seam);
        if (Math.random() < dt * 9) sfx.sparks();
        if (job.t > 0.85) {
          ag.material.opacity = 0;
          job.box.makeEmpty();
          for (const p of job.parts) job.box.expandByObject(p);
          job.phase = 'scan'; job.t = 0;
          job.arm.release();
          sfx.blip(1400, 0.06);
          this.rivet.setMood(Math.random() < 0.5 ? 'wow' : 'happy', 2);
        }
      } else if (job.phase === 'scan') {
        const r = this.scanRing[job.ai];
        const b = job.box, size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
        const u = Math.min(1, job.t / 0.45);
        r.visible = true;
        r.position.set(c.x, b.max.y - (b.max.y - b.min.y) * u, c.z);
        r.scale.set(Math.max(size.x, size.z) * 0.62 + 0.05, 1, Math.max(size.x, size.z) * 0.62 + 0.05);
        (r.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI);
        if (u >= 1) this.endJob(job, true);
      }
    }
    if (weldN) { this.weldLight.position.copy(wl.multiplyScalar(1 / weldN)).add(new THREE.Vector3(0.15, 0.1, 0.3)); this.weldLight.intensity += (0.14 + Math.random() * 0.1 - this.weldLight.intensity) * 0.3; }
    else this.weldLight.intensity = 0;
    void S;
  }
  get fitting() { return this.jobs.length > 0; }

  /** quick fly-in snap (presets, or both arms busy): clunk + spark burst */
  private snapFx(p: THREE.Vector3) {
    sfx.clunk(0.9 + Math.random() * 0.2); sfx.sparks();
    const ai = p.x >= this.suit.root.position.x ? 0 : 1;
    if (!this.jobs.some((j) => j.ai === ai)) { this.arms[ai].reach(p.clone().add(new THREE.Vector3(Math.sign(p.x || 1) * 0.25, 0.05, 0.25))); sfx.whirr(0.3); }
    this.weld.emit(p.clone().add(new THREE.Vector3(0, 0, 0.12)), 22, 2.8);
    const pos = this.sparksOld.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    for (let i = 0; i < this.sparkLife.length && n < 30; i++) {
      if (this.sparkLife[i] > 0) continue;
      this.sparkLife[i] = 0.4 + Math.random() * 0.4;
      pos.setXYZ(i, p.x, p.y, p.z + 0.15);
      this.sparkVel[i * 3] = (Math.random() - 0.5) * 4; this.sparkVel[i * 3 + 1] = Math.random() * 3; this.sparkVel[i * 3 + 2] = Math.random() * 3;
      n++;
    }
  }

  /** Snap sound + sparks at a world point (used by the suit-up show). */
  sparksAt(p: THREE.Vector3) { this.snapFx(p); }

  /** Rivet raises the arm to the brow (0 = rest .. 1 = salute). */
  salute(k: number) { this.rivet.salute(k); }
  get helperObj() { return this.helper; }
  rivetMood(m: Mood, secs = 2.5) { this.rivet.setMood(m, secs); this.idleT = 0; }
  /** The view through the door, the light spilling in and the puddles follow the sky picked for flying. */
  setSky(p: SkyPreset) {
    const u = this.skyMat.uniforms, night = p.night || 0;
    (u.top.value as THREE.Color).set(p.top);
    (u.hor.value as THREE.Color).set(p.bot).lerp(new THREE.Color(p.mid), 0.35);
    (u.sea.value as THREE.Color).set(p.seaDeep).lerp(new THREE.Color(p.seaShallow), 0.45);
    (u.sunCol.value as THREE.Color).set(night ? '#e9efff' : p.sunCol);
    u.sunK.value = p.sunSize > 0 ? (night ? 0.75 : 0.9) : 0;
    u.sunR.value = night ? 0.03 : 0.04 * Math.max(0.8, p.sunSize);
    (u.sunPos.value as THREE.Vector2).set(night ? 0.28 : 0.74, night ? 0.74 : Math.min(0.92, 0.33 + p.elev * 0.75));
    u.rain.value = p.rain; u.night.value = night;
    for (const c of this.clouds) (c.material as THREE.MeshBasicMaterial).color.set(p.rain ? '#aab3c0' : p.cloud);
    for (const c of this.clouds) c.visible = p.cloudCover > 0.5;
    // light from outside: warm on sunny days, grey in the rain, moonlight blue at night
    const spill = new THREE.Color(night ? '#5f78c0' : p.rain ? '#8d9aac' : p.sunCol).multiplyScalar(night ? 0.18 : p.rain ? 0.2 : 0.3);
    (this.floorU.doorCol.value as THREE.Color).copy(spill);
    this.sunIn.color.set(night ? '#9fb4ff' : p.sunCol);
    this.beamSky = night ? 0.25 : p.rain ? 0.3 : p.elev < 0.12 ? 0.8 : 1;
    for (const b of this.beams) ((b.material as THREE.ShaderMaterial).uniforms.color.value as THREE.Color).set(night ? '#a9bcff' : p.rain ? '#dfe6f0' : '#ffe2b0');
    // rain blows in under the door and the puddles grow
    this.floorU.wet.value = p.rain;
    const pud = this.floorU.puddles.value as THREE.Vector4[];
    pud[0].z = p.rain ? 1.25 : 0.95; pud[3].w = p.rain; pud[4].w = p.rain;
    this.weather = night ? 'CLEAR NIGHT' : p.rain ? 'RAIN' : p.elev < 0.12 ? 'SUNSET' : 'CLEAR';
  }
  weather = 'CLEAR';
  private glanceT = 0;
  private glanceK = 0;
  private glanceI = 0;
  private baseFov = 40;
  /** look up at Mark i's display case for a moment (i: 0-5) */
  glanceHall(i: number) { if (this.cinematic) return; this.glanceI = i; this.glanceT = 1.9; this.extras.select(i); }

  /** Redraw the blueprint board after the suit's parts change (main calls this before drawing). */
  bakeBlueprint(renderer: THREE.WebGLRenderer, dt: number) { this.extras.bakeBlueprint(renderer, this.suit, this.jobs.length > 0 || this.cinematic, dt); }

  set rivetTalking(on: boolean) { this.rivet.talking = on; }

  helperScreenPos(w: number, h: number) {
    const p = this.helper.position.clone().add(new THREE.Vector3(0, 0.5, 0)).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, visible: p.z < 1 };
  }

  /** Focus the camera on a slot. */
  focus(slot: SlotId | null) {
    const F: Partial<Record<SlotId, [number, number]>> = {
      helmet: [1.75, 2.6], chest: [1.45, 3.2], arms: [1.3, 3.6], legs: [0.7, 3.8], boots: [0.35, 3.0], pack: [1.4, 3.4], weapon: [1.4, 3.4], gadget: [1.4, 3.6],
    };
    const f = slot ? F[slot] : null;
    this.orbit.tyGoal = f ? f[0] + 0.3 : 1.2;
    this.orbit.distGoal = f ? f[1] : 5.2;
    if (slot === 'pack' || slot === 'gadget') this.spinTo(Math.PI * 0.85);
    else if (slot) this.spinTo(0);
  }
  private spinGoal: number | null = null;
  spinTo(a: number) { this.spinGoal = a; }
  /** free camera: drag/stick turns the suit all the way round and tilts from under the boots to above the helmet */
  drag(dx: number, dy: number) { this.spinGoal = null; this.spinVel = dx * 4; this.orbit.pitch = Math.max(-0.75, Math.min(1.3, this.orbit.pitch + dy)); this.idleT = 0; if (this.showing) this.setShowOff(false); }
  /** zoom in (f < 1) or out (f > 1) */
  zoomBy(f: number) { this.orbit.zoomGoal = Math.max(0.38, Math.min(1.7, this.orbit.zoomGoal * f)); this.idleT = 0; if (this.showing) this.setShowOff(false); }
  resetView() { this.orbit.zoomGoal = 1; this.orbit.pitch = 0.08; this.spinTo(0); }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.fov = this.baseFov = w / h < 1.2 ? 52 : 40;
    this.camera.updateProjectionMatrix();
    const pr = Math.min(devicePixelRatio, 1.25) * 0.5;
    this.floor.getRenderTarget().setSize(Math.max(64, Math.round(w * pr)), Math.max(64, Math.round(h * pr)));
    this.puffs.setScale(h * 0.9);
  }

  update(dt: number) {
    this.t += dt;
    holoTime.value = this.t;
    const o = this.orbit;
    const S = this.suit.root.scale.x;
    this.showK += ((this.showing && !this.cinematic ? 1 : 0) - this.showK) * (1 - Math.exp(-dt * 2.5));
    o.ty += (o.tyGoal - o.ty) * (1 - Math.exp(-dt * 4));
    o.dist += (o.distGoal - o.dist) * (1 - Math.exp(-dt * 4));
    o.zoom += (o.zoomGoal - o.zoom) * (1 - Math.exp(-dt * 6));
    if (!this.cinematic) {
      if (this.spinGoal !== null) {
        let d = this.spinGoal - this.suitSpin; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.suitSpin += d * (1 - Math.exp(-dt * 5));
      } else {
        this.suitSpin += this.spinVel * dt; this.spinVel *= Math.exp(-dt * 3);
      }
      // show-off: the suit turns on the lift pad like a turntable while the camera drops low and drifts
      if (this.showing) { this.showYaw += dt; this.suitSpin += dt * 0.5; }
      this.suit.root.rotation.y = this.suitSpin;
      const k = this.showK;
      const yaw = o.yaw + Math.sin(this.showYaw * 0.35) * 0.3 * k;
      let dist = (o.dist + (4.3 * S - o.dist) * k) * o.zoom;
      // never below the floor: the lowest tilt depends on how far away the camera is
      const minP0 = Math.asin(Math.max(-1, Math.min(1, (0.22 - o.ty - 0.3) / dist)));
      const pitch = Math.max(minP0, o.pitch + (-0.06 - o.pitch) * k);
      // looking down: aim higher up the suit (the helmet) and stay under the rig's overhead ring
      const up = Math.max(0, Math.min(1, (pitch - 0.35) / 0.8));
      const ty = o.ty + (1.05 * S - o.ty) * k + up * 0.45 * S;
      // and never up through the hangar roof
      if (pitch > 0.05) dist = Math.min(dist, Math.max(1.1, (6.6 - ty - 0.3) / Math.sin(pitch)));
      const cx = Math.sin(yaw) * Math.cos(pitch) * dist;
      const cz = Math.cos(yaw) * Math.cos(pitch) * dist;
      // gentle handheld sway
      const sw = 0.012 + 0.01 * k;
      this.camera.position.set(cx + Math.sin(this.t * 0.71) * sw, ty + Math.sin(pitch) * dist + 0.3 + Math.sin(this.t * 0.53 + 1.3) * sw * 0.8, cz + Math.sin(this.t * 0.37 + 2) * sw);
      // picking a Mark glances up at its case in the Hall of Armour on the catwalk, then back to the suit
      this.glanceT -= dt;
      this.glanceK += ((this.glanceT > 0 ? 1 : 0) - this.glanceK) * (1 - Math.exp(-dt * (this.glanceT > 0 ? 3.2 : 2.4)));
      const gk = this.glanceK * this.glanceK * (3 - 2 * this.glanceK);
      const look = new THREE.Vector3(Math.sin(this.t * 0.43) * sw * 0.5, ty + Math.sin(this.t * 0.61) * sw * 0.4, 0);
      if (gk > 0.001) {
        // swoop up over the rig's cross beam (rising first) to a spot in front of the catwalk
        const cp = this.camera.position, gy = Math.sqrt(gk);
        cp.set(cp.x + (-3.0 - cp.x) * gk, cp.y + (6.2 - cp.y) * gy, cp.z + (-2.9 - cp.z) * gk);
        look.lerp(this.extras.casePos(this.glanceI), gk);
      }
      this.camera.lookAt(look);
      // above the rig's overhead ring the rig turns see-through, so the suit stays in view from the top
      const fadeGoal = 1 - 0.88 * Math.max(0, Math.min(1, (this.camera.position.y - 2.95) / 0.6)) * (1 - gk);
      if (Math.abs(fadeGoal - this.rigFade) > 0.002) {
        this.rigFade += (fadeGoal - this.rigFade) * (1 - Math.exp(-dt * 8));
        if (Math.abs(fadeGoal - this.rigFade) < 0.004) this.rigFade = fadeGoal;
        const see = this.rigFade < 0.995;
        for (const m of this.rigMats) { m.transparent = see; m.opacity = this.rigFade; m.depthWrite = !see; }
      }
      this.camera.rotateZ(Math.sin(this.t * 0.29) * 0.004);
      const fov = this.baseFov + (this.baseFov * 0.72 - this.baseFov) * gk;
      if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      if (this.screenShift && k < 0.5) this.camera.setViewOffset(1000, 1000, this.screenShift * 1000 * (1 - k * 2), 0, 1000, 1000); else this.camera.clearViewOffset();
      // background blur in close-ups and in the show-off view
      this.focusDist = this.camera.position.distanceTo(new THREE.Vector3(0, ty, 0));
      this.dof = Math.max(Math.min(1, Math.max(0, (5.0 * S - dist) / (1.6 * S))), k * 0.7) * (1 - gk);
      // show-off lighting: two front spots, a darker room
      if (k > 0.002) {
        for (let i = 0; i < 2; i++) { const sp = this.spots[i]; sp.light.intensity = 6 * k; sp.cone.visible = true; (sp.cone.material as THREE.ShaderMaterial).uniforms.k.value = 0.45 * k; }
        this.lights.hemi.intensity = this.lights.base[0] * (1 - 0.35 * k);
      } else if (this.spots[0].cone.visible && !this.cinematic) {
        for (let i = 0; i < 2; i++) { this.spots[i].light.intensity = 0; this.spots[i].cone.visible = false; }
        this.lights.hemi.intensity = this.lights.base[0];
      }
    } else {
      this.dof = 0;
    }
    for (const d of this.doors) d.position.x = 4 + d.userData.side * (3 + this.doorOpen * 6.3);
    this.suit.update(dt);
    this.guardian.update(dt);
    this.updateJobs(dt);
    for (const a of this.arms) a.update(dt);
    // the pad glows steadily with a slow, gentle breath (brighter while parts are being fitted)
    (this.ring.material as THREE.MeshBasicMaterial).color.setHSL(0.52, 1, 0.55 + Math.sin(this.t * 1.2) * 0.03).multiplyScalar(1.5);
    this.fitK += ((this.fitting ? 1 : 0) - this.fitK) * (1 - Math.exp(-dt * 4));
    this.hexMat.emissiveIntensity = 0.65 + Math.sin(this.t * 1.1) * 0.07 + this.fitK * 0.35;
    this.markReflect(this.suit.root);

    this.updateRivet(dt);
    this.updatePaintBooth(dt);
    this.updateShadows();
    this.updateHolo(dt);
    this.updateCallouts(dt);
    this.updateLife(dt);

    // effects
    this.weld.update(dt);
    this.puffs.update(dt);
    const mk = /^MK(\d)\b/.exec(this.info.name);
    this.extras.select(mk ? +mk[1] - 1 : -1);
    this.extras.update(dt, this.t, Math.max(0.3, this.lights.hemi.intensity / this.lights.base[0]));
    this.dust.update(dt, this.t);
    const pos = this.sparksOld.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.sparkLife.length; i++) {
      if (this.sparkLife[i] <= 0) { pos.setY(i, -100); continue; }
      this.sparkLife[i] -= dt;
      this.sparkVel[i * 3 + 1] -= 9 * dt;
      pos.setXYZ(i, pos.getX(i) + this.sparkVel[i * 3] * dt, Math.max(0.3, pos.getY(i) + this.sparkVel[i * 3 + 1] * dt), pos.getZ(i) + this.sparkVel[i * 3 + 2] * dt);
    }
    pos.needsUpdate = true;

    // floor lighting follows the room lights (the suit-up show dims them, opens the door, flashes the alarm)
    const L = this.lights;
    const fu = this.floorU;
    fu.amb.value = Math.max(0.12, L.hemi.intensity / L.base[0]) * (1 - 0.25 * this.showK);
    this.fill.intensity = 0.45 * L.key.intensity / L.base[1];
    fu.spotK.value = this.spots.reduce((a, sp) => a + sp.light.intensity, 0) / 30;
    fu.sunK.value = this.sunIn.intensity / 2.5;
    fu.alarm.value = this.beacons[0].light.intensity / 30;
    for (const b of this.beams) (b.material as THREE.ShaderMaterial).uniforms.k.value = Math.max(0.15, L.hemi.intensity / L.base[0]) * (1 - 0.5 * this.showK) * this.beamSky;
    this.dust.points.visible = this.beamSky > 0.2;

    // screens redraw ~8 times a second
    this.screenT -= dt;
    if (this.screenT <= 0) {
      this.screenT = 0.125;
      for (const sc of this.screens) { sc.draw(sc.cv.getContext('2d')!, this.t); sc.tex.needsUpdate = true; }
    }
  }

  // ------------------------------------------------------------------ Rivet's behaviour
  private updateRivet(dt: number) {
    const rv = this.rivet, h = this.helper;
    this.idleT += dt;
    rv.talking = sfxTalking();
    rv.update(dt);
    if (!this.helperFree) { rv.pointAt = null; return; }
    const S = this.suit.root.scale.x;
    let goal = this.helperPos.clone();
    let look: THREE.Vector3 | null = this.camera.position;
    rv.pointAt = null;
    const job = this.jobs[0];
    if (job) {
      // fly over to watch the arms and point at the part
      const c = this.centroid(job);
      goal.set(-0.95 * S - 0.25, Math.max(1.0, c.y + 0.35), 0.95 + 0.2 * S);
      if (job.phase === 'weld' || job.phase === 'fit') rv.pointAt = c;
      look = c;
    } else if (this.suit.sweeping !== null) {
      goal.set(-1.2 * S - 0.2, 1.5 * S, 1.0);
      rv.pointAt = new THREE.Vector3(0, this.suit.sweeping, 0);
      look = rv.pointAt;
    } else if (this.idleT > 22 && !this.showing) {
      // nothing happening: Rivet goes for a recharge
      goal.copy(this.dockSeat);
      if (h.position.distanceTo(goal) < 0.15 && rv.currentMood !== 'sleep') rv.setMood('sleep', 999);
      look = null;
    } else {
      if (rv.currentMood === 'sleep') rv.setMood('wow', 1.5);
      goal.add(new THREE.Vector3(Math.sin(this.t * 0.31) * 0.25, Math.sin(this.t * 0.47) * 0.12, Math.sin(this.t * 0.23) * 0.2));
    }
    // springy flight
    const acc = goal.clone().sub(h.position).multiplyScalar(18).addScaledVector(this.rvVel, -8);
    this.rvVel.addScaledVector(acc, dt);
    if (this.rvVel.length() > 3.5) this.rvVel.setLength(3.5);
    h.position.addScaledVector(this.rvVel, dt);
    const sleeping = rv.currentMood === 'sleep';
    const bob = sleeping ? 0 : Math.sin(this.t * 2) * 0.05;
    h.position.y += (bob - (h.userData.bob || 0)); h.userData.bob = bob;
    // face what he is looking at
    const want = look ? Math.atan2(look.x - h.position.x, look.z - h.position.z) : 0.3;
    let d = want - this.rvYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.rvYaw += d * (1 - Math.exp(-dt * 5));
    h.rotation.set(this.rvVel.z * 0.15, this.rvYaw, -this.rvVel.x * 0.15 + Math.sin(this.t * 1.3) * 0.05, 'YXZ');
  }

  // ------------------------------------------------------------------ paint booth
  private updatePaintBooth(dt: number) {
    const y = this.suit.sweeping;
    if (y === null) { this.paintMist = 0; return; }
    const S = this.suit.root.scale.x;
    if (this.paintMist === 0) sfx.hiss(1.2);
    this.paintMist += dt;
    const cols = [this.suit.mats.primary.color, this.suit.mats.secondary.color, this.suit.mats.accent.color];
    // sprayers on the ring above, and a cloud of mist round the sweep line
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + k * Math.PI / 2;
      const nz = new THREE.Vector3(Math.cos(a) * 1.02, 2.92, Math.sin(a) * 1.02);
      const toward = new THREE.Vector3(0, y, 0).sub(nz).normalize().multiplyScalar(2.4);
      if (Math.random() < dt * 30) this.puffs.emit(nz, toward, { size: 0.12, grow: 0.5, life: 0.7, alpha: 0.4, color: cols[k % 3], spread: 0.5 });
    }
    for (let k = 0; k < 3; k++) {
      const a = Math.random() * Math.PI * 2, r = (0.45 + Math.random() * 0.25) * S;
      this.puffs.emit(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Vector3(Math.cos(a) * 0.4, -0.15, Math.sin(a) * 0.4), { size: 0.22 * S, grow: 0.35, life: 1.0, alpha: 0.28, color: cols[Math.floor(Math.random() * 2)], spread: 0.2 });
    }
  }

  // ------------------------------------------------------------------ contact shadows
  private updateShadows() {
    const s = this.suit, S = s.root.scale.x;
    const hatchOpen = Math.min(1, this.pitGlow.opacity * 2);
    const feet = [s.joints.foot_L, s.joints.foot_R];
    const groundY = 0.302;
    for (let i = 0; i < 3; i++) {
      const sh = this.shadows[i];
      const p = i < 2 ? feet[i].getWorldPosition(new THREE.Vector3()) : s.root.getWorldPosition(new THREE.Vector3());
      const hgt = Math.max(0, p.y - (i < 2 ? 0.38 : 0.3) * S);
      const k = Math.max(0, 1 - hgt / 1.2) * (1 - hatchOpen);
      sh.visible = k > 0.01 && s.root.visible;
      sh.position.set(p.x, groundY + i * 0.001, p.z + (i < 2 ? 0.02 * S : 0));
      const sz = i < 2 ? 0.42 * S : 1.25 * S;
      sh.scale.set(sz * (1 + hgt), 1, sz * (1 + hgt) * (i < 2 ? 1.3 : 1));
      sh.rotation.y = s.root.rotation.y;
      (sh.material as THREE.MeshBasicMaterial).opacity = (i < 2 ? 0.75 : 0.45) * k;
    }
  }

  // ------------------------------------------------------------------ hologram + callouts
  private updateHolo(dt: number) {
    this.holoSpin.rotation.y += dt * 0.9;
    this.holoPop = Math.max(0, this.holoPop - dt * 2.5);
    const s = 1 + this.holoPop * 0.25;
    this.holoSpin.scale.set(s * (1 - this.holoPop * 0.5), s * (1 + this.holoPop * 0.6), s * (1 - this.holoPop * 0.5));
    this.holoSpin.position.y = 0.48 + Math.sin(this.t * 1.6) * 0.03;
    // the hologram table sinks into the floor for the show-off view so it never blocks the camera
    const sink = this.cinematic ? 1 : this.showK;
    this.holoTable.position.y = -1.05 * sink;
    this.holoRoot.position.y = 0.95 - 1.05 * sink;
    this.holoRoot.visible = !this.cinematic && this.showK < 0.25;
  }
  private updateCallouts(dt: number) {
    const want: SlotId[] = this.cinematic ? [] : this.showK > 0.5 ? ['helmet', 'chest', 'pack', 'boots'] : this.focusSlot && !this.fitting ? [this.focusSlot] : [];
    const cam = this.camera;
    cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const S = this.suit.root.scale.x;
    this.callouts.forEach((c, i) => {
      const slot = want[i] ?? null;
      if (slot !== c.slot && c.k < 0.05) { c.slot = slot; c.side = want.length > 1 ? (i % 2 ? -1 : 1) : 1; if (slot) c.label.set(this.labelFor(slot)); }
      const on = slot !== null && slot === c.slot;
      c.k += ((on ? 1 : 0) - c.k) * (1 - Math.exp(-dt * 8));
      const vis = c.k > 0.02 && c.slot !== null;
      c.label.sprite.visible = c.line.visible = c.dot.visible = vis;
      if (!vis) return;
      const parts = this.suit.getParts(c.slot!);
      if (!parts.length) { c.label.sprite.visible = c.line.visible = c.dot.visible = false; return; }
      const box = new THREE.Box3();
      for (const p of parts) box.expandByObject(p);
      const a = box.getCenter(new THREE.Vector3());
      const dist = cam.position.distanceTo(a);
      // smaller labels when four are up (show-off), and on wide phone screens, so they stay clear of the stats panel
      const sc = dist * 0.09 * (1 - 0.28 * this.showK) * (cam.aspect > 1.8 ? 0.85 : 1);
      const lab = a.clone().addScaledVector(right, c.side * (0.42 * S + sc * 1.45)).addScaledVector(up, 0.1 * S + sc * 0.15);
      const elbow = a.clone().addScaledVector(right, c.side * (0.25 * S + sc * 0.4)).addScaledVector(up, 0.1 * S + sc * 0.3);
      const edge = lab.clone().addScaledVector(right, -c.side * sc * 1.15);
      const pts = (c.line.geometry.attributes.position as THREE.BufferAttribute);
      const k = c.k;
      const e2 = a.clone().lerp(elbow, Math.min(1, k * 2)), e3 = elbow.clone().lerp(edge, Math.max(0, k * 2 - 1));
      pts.setXYZ(0, a.x, a.y, a.z); pts.setXYZ(1, e2.x, e2.y, e2.z); pts.setXYZ(2, e3.x, e3.y, e3.z); pts.needsUpdate = true;
      c.label.sprite.position.copy(lab);
      c.label.sprite.scale.set(sc * 2.3, sc * 2.3 / c.label.aspect, 1);
      (c.label.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, k * 2 - 1);
      c.dot.position.copy(a); c.dot.scale.setScalar(sc * 0.35);
      (c.line.material as THREE.LineBasicMaterial).opacity = k;
    });
  }

  // ------------------------------------------------------------------ the busy hangar
  private updateLife(dt: number) {
    const t = this.t;
    // drones fly their loops, banking into the turns
    for (const d of this.drones) {
      d.u = (d.u + dt * d.speed / d.curve.getLength()) % 1;
      const p = d.curve.getPointAt(d.u);
      const v = p.clone().sub(d.prev).multiplyScalar(1 / Math.max(dt, 1e-3));
      const ahead = d.curve.getPointAt((d.u + 0.01) % 1).sub(p);
      const turn = new THREE.Vector3().crossVectors(v.clone().normalize(), ahead.normalize()).y;
      d.bank += (THREE.MathUtils.clamp(turn * 40, -0.5, 0.5) - d.bank) * (1 - Math.exp(-dt * 3));
      d.o.position.copy(p).add(new THREE.Vector3(0, Math.sin(t * 3 + d.speed * 10) * 0.05, 0));
      d.o.rotation.set(0.12, Math.atan2(v.x, v.z), d.bank, 'YXZ');
      d.prev.copy(p);
      for (let i = 0; i < d.rotors.length; i++) d.rotors[i].rotation.y += dt * 40 * (i % 2 ? 1 : -1);
    }
    // the crane trundles between spots, the load swings
    const c = this.crane;
    if (c.wait > 0) { c.wait -= dt; if (c.wait <= 0) { c.zGoal = -6 + Math.random() * 12; c.xGoal = -5 + Math.random() * 12; } }
    const dz = c.zGoal - c.z, dx = c.xGoal - c.x;
    c.z += Math.sign(dz) * Math.min(Math.abs(dz), dt * 0.7);
    c.x += Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.5);
    if (c.wait <= 0 && Math.abs(dz) < 0.01 && Math.abs(dx) < 0.01) c.wait = 3 + Math.random() * 4;
    const ax = (c.x - c.lastX) / Math.max(dt, 1e-3), az = (c.z - c.lastZ) / Math.max(dt, 1e-3);
    c.lastX = c.x; c.lastZ = c.z;
    c.swingV.x += (-c.swing.x * 9 - ax * 0.25 * 9 / 9 * 0.0 - c.swingV.x * 0.6) * dt; c.swingV.y += (-c.swing.y * 9 - c.swingV.y * 0.6) * dt;
    c.swingV.x -= (ax - (c.hook.userData.ax || 0)) * 0.12; c.swingV.y -= (az - (c.hook.userData.az || 0)) * 0.12;
    c.hook.userData.ax = ax; c.hook.userData.az = az;
    c.swing.addScaledVector(c.swingV, dt);
    c.bridge.position.z = c.z;
    c.trolley.position.x = c.x - 1;
    const top = new THREE.Vector3(c.x, 8.0 - 0.6, c.z);
    const len = 3.2 + Math.sin(t * 0.2) * 0.4;
    c.hook.position.set(top.x + Math.sin(c.swing.x) * len, top.y - len, top.z + Math.sin(c.swing.y) * len);
    c.hook.rotation.set(c.swing.y * 0.5, 0, -c.swing.x * 0.5);
    c.cable.position.copy(top);
    const dir = c.hook.position.clone().sub(top);
    c.cable.scale.set(1, dir.length(), 1);
    c.cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    // steam vents puff now and then
    for (const v of this.vents) {
      v.next -= dt;
      if (v.next <= 0 && v.on <= 0) { v.on = 1.2 + Math.random(); v.next = 5 + Math.random() * 7; sfx.hiss(0.6); }
      if (v.on > 0) {
        v.on -= dt;
        if (Math.random() < dt * 30) this.puffs.emit(v.p, new THREE.Vector3(0, 1.6, 0), { size: 0.35, grow: 0.9, life: 1.8, alpha: 0.22, spread: 0.5 });
      }
    }
    // status lights blink, boats sail past outside, clouds drift
    const red = wsMat('red_l') as THREE.MeshBasicMaterial | undefined, amber = wsMat('amber_l') as THREE.MeshBasicMaterial | undefined, green = wsMat('green_l') as THREE.MeshBasicMaterial | undefined;
    if (red?.userData.base) red.color.copy(red.userData.base).multiplyScalar((t % 1.2) < 0.6 ? 1 : 0.15);
    if (amber?.userData.base) amber.color.copy(amber.userData.base).multiplyScalar(0.55 + 0.45 * Math.sin(t * 4));
    if (green?.userData.base) green.color.copy(green.userData.base).multiplyScalar(0.8 + 0.2 * Math.sin(t * 13) * Math.sin(t * 3.1));
    for (const b of this.boats) {
      b.o.position.x += b.speed * dt;
      if (b.o.position.x > 12) b.o.position.x = -4; if (b.o.position.x < -4) b.o.position.x = 12;
      b.o.position.y += Math.sin(t * 1.3 + b.x0) * 0.0004;
    }
    for (const cl of this.clouds) { cl.position.x += dt * 0.08; if (cl.position.x > 13) cl.position.x = -5; }
    this.skyMat.uniforms.time.value = t;
    this.floorU.time.value = t;
  }
}

/** Rivet's mouth moves while a voice line is playing. */
function sfxTalking() { return sfx.rivetSpeaking; }
