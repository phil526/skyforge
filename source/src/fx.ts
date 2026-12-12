import * as THREE from 'three';

/** 1 in the realistic look: puffs fade softly from the middle (no hard-edged discs) */
export const fxSoft = { value: 1 };

/** Simple pooled particles (one Points object, per-particle colour + size via attributes). */
export class Particles {
  points: THREE.Points;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private col: Float32Array; private size: Float32Array; private drag: Float32Array; private grav: Float32Array; private base: Float32Array;
  private next = 0;
  constructor(n: number, additive = true) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.base = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, vertexColors: true,
      uniforms: { scale: { value: 600 }, soft: fxSoft },
      vertexShader: `attribute float size; varying vec3 vC; varying float vF; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); vF = smoothstep(3.0, 11.0, -mv.z); gl_PointSize = size * scale / max(1.0, -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vF; uniform float soft; void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d); if(r>0.25 || vF < 0.01) discard; float a = mix(1.0 - r*3.0, pow(1.0 - r*4.0, 2.2) * 0.75, soft); gl_FragColor = vec4(vC, a * vF); }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -9999;
  }
  setScale(h: number) { (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.9; }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, color: THREE.Color, size: number, drag = 0, grav = 0) {
    const i = this.next; this.next = (this.next + 1) % this.life.length;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.life[i] = life; this.max[i] = life; this.size[i] = size; this.base[i] = size; this.drag[i] = drag; this.grav[i] = grav;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
  }
  burst(p: THREE.Vector3, n: number, speed: number, color: THREE.Color, size: number, life = 0.7, grav = 0) {
    const v = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      this.emit(p, v, life * (0.6 + Math.random() * 0.6), color, size, 2, grav);
    }
  }
  update(dt: number) {
    const n = this.life.length;
    for (let i = 0; i < n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; this.size[i] = 0; continue; }
      this.size[i] = this.base[i] * (0.35 + 0.65 * this.life[i] / this.max[i]);
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
}

/** Expanding ring (sonic boom / ring pass / pickup). */
export class Shockwaves {
  group = new THREE.Group();
  private list: { m: THREE.Mesh; t: number; dur: number; s: number }[] = [];
  spawn(p: THREE.Vector3, q: THREE.Quaternion, color: string, size = 3, dur = 0.8) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 6, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(p); m.quaternion.copy(q);
    this.group.add(m);
    this.list.push({ m, t: 0, dur, s: size });
  }
  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i]; w.t += dt;
      const u = w.t / w.dur;
      w.m.scale.setScalar(0.3 + u * w.s);
      (w.m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - u);
      if (u >= 1) { w.m.removeFromParent(); w.m.geometry.dispose(); this.list.splice(i, 1); }
    }
  }
}
