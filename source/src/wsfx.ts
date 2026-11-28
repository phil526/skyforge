import * as THREE from 'three';

// Workshop effects: welding sparks, steam / paint mist puffs, light beams with dust, hologram material.

/** Welding sparks: hot streaks that fall, bounce off the floor and cool from white to orange to red. */
export class WeldSparks {
  lines: THREE.LineSegments;
  heads: THREE.Points;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private seg: Float32Array; private col: Float32Array; private hp: Float32Array; private hc: Float32Array;
  private n = 0;
  floorY: (x: number, z: number) => number = () => 0;
  constructor(private N = 420) {
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.max = new Float32Array(N);
    this.seg = new Float32Array(N * 6); this.col = new Float32Array(N * 6); this.hp = new Float32Array(N * 3); this.hc = new Float32Array(N * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.seg, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false;
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(this.hp, 3).setUsage(THREE.DynamicDrawUsage));
    hg.setAttribute('color', new THREE.BufferAttribute(this.hc, 3).setUsage(THREE.DynamicDrawUsage));
    this.heads = new THREE.Points(hg, new THREE.PointsMaterial({ size: 0.028, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.heads.frustumCulled = false;
  }
  /** spray n sparks from p. dir biases the spray (e.g. away from the suit). */
  emit(p: THREE.Vector3, n: number, speed = 3, dir?: THREE.Vector3) {
    for (let k = 0; k < n; k++) {
      const i = this.n; this.n = (this.n + 1) % this.N;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      const s = speed * (0.4 + Math.random() * 0.8);
      let vx = (Math.random() - 0.5) * 2, vy = Math.random() * 1.2 - 0.1, vz = (Math.random() - 0.5) * 2;
      if (dir) { vx += dir.x * 1.4; vy += dir.y * 1.4; vz += dir.z * 1.4; }
      const l = Math.hypot(vx, vy, vz) || 1;
      this.vel[i * 3] = vx / l * s; this.vel[i * 3 + 1] = vy / l * s; this.vel[i * 3 + 2] = vz / l * s;
      this.max[i] = this.life[i] = 0.35 + Math.random() * 0.75;
    }
  }
  get active() { for (let i = 0; i < this.N; i++) if (this.life[i] > 0) return true; return false; }
  update(dt: number) {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < this.N; i++) {
      const o = i * 6;
      if (this.life[i] <= 0) { this.seg.fill(0, o, o + 6); this.col.fill(0, o, o + 6); this.hc.fill(0, i * 3, i * 3 + 3); continue; }
      this.life[i] -= dt;
      V[i * 3 + 1] -= 9.8 * dt;
      V[i * 3] *= 1 - dt * 0.6; V[i * 3 + 2] *= 1 - dt * 0.6;
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
      const fy = this.floorY(P[i * 3], P[i * 3 + 2]);
      if (P[i * 3 + 1] < fy) { P[i * 3 + 1] = fy; V[i * 3 + 1] = Math.abs(V[i * 3 + 1]) * 0.38; V[i * 3] *= 0.6; V[i * 3 + 2] *= 0.6; this.life[i] -= 0.08; }
      const k = Math.max(0, this.life[i] / this.max[i]);
      // white-hot -> yellow -> orange -> red, above 1.0 so it blooms
      const h = 4.5 * k + 0.6;
      const r = h, g = h * (0.25 + 0.7 * k), b = h * 0.45 * k * k;
      const tail = 0.022 + 0.01 * k;
      this.seg[o] = P[i * 3]; this.seg[o + 1] = P[i * 3 + 1]; this.seg[o + 2] = P[i * 3 + 2];
      this.seg[o + 3] = P[i * 3] - V[i * 3] * tail; this.seg[o + 4] = P[i * 3 + 1] - V[i * 3 + 1] * tail; this.seg[o + 5] = P[i * 3 + 2] - V[i * 3 + 2] * tail;
      this.col[o] = r; this.col[o + 1] = g; this.col[o + 2] = b;
      this.col[o + 3] = r * 0.2; this.col[o + 4] = g * 0.1; this.col[o + 5] = 0;
      this.hp[i * 3] = P[i * 3]; this.hp[i * 3 + 1] = P[i * 3 + 1]; this.hp[i * 3 + 2] = P[i * 3 + 2];
      this.hc[i * 3] = r * 0.6; this.hc[i * 3 + 1] = g * 0.6; this.hc[i * 3 + 2] = b * 0.6;
    }
    this.lines.geometry.attributes.position.needsUpdate = true; this.lines.geometry.attributes.color.needsUpdate = true;
    this.heads.geometry.attributes.position.needsUpdate = true; this.heads.geometry.attributes.color.needsUpdate = true;
  }
}

const puffVS = `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale;
  varying float vA; varying vec3 vC;
  void main(){ vA = aAlpha; vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const puffFS = `varying float vA; varying vec3 vC;
  void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard;
    float a = (1.0 - r * r) * vA; gl_FragColor = vec4(vC, a); }`;

/** Soft puffs: steam from the floor vents and paint mist from the sprayers. */
export class Puffs {
  points: THREE.Points;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private size: Float32Array; private grow: Float32Array; private alpha: Float32Array; private a0: Float32Array; private color: Float32Array;
  private n = 0;
  private mat: THREE.ShaderMaterial;
  constructor(private N = 320) {
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.max = new Float32Array(N);
    this.size = new Float32Array(N); this.grow = new Float32Array(N); this.alpha = new Float32Array(N); this.a0 = new Float32Array(N); this.color = new Float32Array(N * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: puffVS, fragmentShader: puffFS, uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite: false });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  setScale(px: number) { this.mat.uniforms.uScale.value = px; }
  emit(p: THREE.Vector3, v: THREE.Vector3, o: { size?: number; grow?: number; life?: number; alpha?: number; color?: THREE.Color; spread?: number } = {}) {
    const i = this.n; this.n = (this.n + 1) % this.N;
    const sp = o.spread ?? 0.3;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x + (Math.random() - 0.5) * sp; this.vel[i * 3 + 1] = v.y + (Math.random() - 0.5) * sp; this.vel[i * 3 + 2] = v.z + (Math.random() - 0.5) * sp;
    this.max[i] = this.life[i] = (o.life ?? 2) * (0.7 + Math.random() * 0.6);
    this.size[i] = (o.size ?? 0.25) * (0.7 + Math.random() * 0.6); this.grow[i] = o.grow ?? 0.5;
    this.a0[i] = o.alpha ?? 0.35;
    const c = o.color || WHITE;
    this.color[i * 3] = c.r; this.color[i * 3 + 1] = c.g; this.color[i * 3 + 2] = c.b;
  }
  update(dt: number) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const drag = 1 - dt * 1.2;
      this.vel[i * 3] *= drag; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag + dt * 0.25; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * Math.min(1, (1 - k) * 6) * k;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.aSize.needsUpdate = true; a.aAlpha.needsUpdate = true; a.aColor.needsUpdate = true;
  }
}
const WHITE = new THREE.Color(1, 1, 1);

/** A shaft of light from a high window, with soft ends; dust motes drift through it. */
export function lightBeam(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, color: THREE.Color, strength = 1) {
  const len = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(r0, r1, len, 20, 1, true);
  g.translate(0, -len / 2, 0);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { k: { value: strength }, color: { value: color } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform float k; uniform vec3 color; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 2.0); gl_FragColor = vec4(color, k * 0.1 * edge * smoothstep(0.0, 0.35, vY) * smoothstep(1.0, 0.85, vY)); }',
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.copy(from);
  const dir = to.clone().sub(from).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  return mesh;
}

/** Dust motes floating inside a set of beams (each beam: from, to, radius). */
export class Dust {
  points: THREE.Points;
  private t: Float32Array; private off: Float32Array; private beamOf: Uint8Array; private pos: Float32Array;
  constructor(private beams: { from: THREE.Vector3; to: THREE.Vector3; r: number }[], private N = 260) {
    this.pos = new Float32Array(N * 3); this.t = new Float32Array(N); this.off = new Float32Array(N * 3); this.beamOf = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      this.beamOf[i] = i % beams.length; this.t[i] = Math.random();
      this.off[i * 3] = (Math.random() - 0.5) * 2; this.off[i * 3 + 1] = (Math.random() - 0.5) * 2; this.off[i * 3 + 2] = (Math.random() - 0.5) * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color('#fff0c8').multiplyScalar(1.4), size: 0.035, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.points.frustumCulled = false;
  }
  update(dt: number, time: number) {
    for (let i = 0; i < this.N; i++) {
      const b = this.beams[this.beamOf[i]];
      this.t[i] = (this.t[i] + dt * 0.012) % 1;
      const u = 0.25 + this.t[i] * 0.7;
      const r = b.r * u * 0.9;
      const wob = Math.sin(time * 0.5 + i) * 0.3;
      this.pos[i * 3] = b.from.x + (b.to.x - b.from.x) * u + this.off[i * 3] * r + wob * 0.1;
      this.pos[i * 3 + 1] = b.from.y + (b.to.y - b.from.y) * u + this.off[i * 3 + 1] * r + Math.sin(time * 0.3 + i * 1.7) * 0.15;
      this.pos[i * 3 + 2] = b.from.z + (b.to.z - b.from.z) * u + this.off[i * 3 + 2] * r;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

/** Hologram look: cyan fresnel glow with scan lines and a flicker (additive). */
export const holoTime = { value: 0 };
export function holoMaterial(color = '#40f2ff') {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: holoTime, uCol: { value: new THREE.Color(color).multiplyScalar(1.6) } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vY = w.y; vec4 mv = viewMatrix*w; vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: `uniform float uTime; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
        float scan = 0.5 + 0.5 * sin(vY * 140.0 - uTime * 9.0);
        float flick = 0.85 + 0.15 * sin(uTime * 37.0) * sin(uTime * 13.0);
        gl_FragColor = vec4(uCol * (0.08 + f * 0.9 + scan * 0.12) * flick, 1.0); }`,
  });
}

/** Soft round shadow texture for contact shadows. */
export function blobTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
}

/** Glow sprite texture (white centre, soft edge). */
export function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** A hologram label: cyan text in a box with a dark glassy background. Returns the sprite; call set(text). */
export function holoLabel(w = 512, h = 112) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  // depth is written (always passing) so the background blur treats the label as near and keeps it sharp
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, alphaTest: 0.05 });
  const s = new THREE.Sprite(mat);
  s.renderOrder = 20;
  let last = '';
  const set = (title: string, sub = '') => {
    const key = title + '|' + sub;
    if (key === last) return; last = key;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(6,22,34,0.78)'; g.strokeStyle = '#40f2ff'; g.lineWidth = 5;
    const r = 14;
    g.beginPath(); g.moveTo(r, 3); g.lineTo(w - 3, 3); g.lineTo(w - 3, h - r); g.lineTo(w - r, h - 3); g.lineTo(3, h - 3); g.lineTo(3, r); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#40f2ff'; g.fillRect(3, 3, 10, h - 6);
    g.fillStyle = '#e9fdff'; g.font = `italic 900 ${sub ? 40 : 48}px system-ui, sans-serif`; g.textBaseline = 'middle';
    g.fillText(title, 28, sub ? 40 : h / 2, w - 40);
    if (sub) { g.fillStyle = '#ffb46a'; g.font = '800 26px system-ui, sans-serif'; g.fillText(sub, 28, 84, w - 40); }
    tex.needsUpdate = true;
  };
  return { sprite: s, set, aspect: w / h };
}
