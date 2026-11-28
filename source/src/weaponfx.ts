import * as THREE from 'three';
import { Particles, Shockwaves } from './fx';
import { Puffs, glowTex } from './wsfx';

// Flight weapon effects: muzzle flashes, hit flashes, missile smoke, explosions and water splashes,
// lock-on brackets, the big laser's spiral rings, scorch glow and afterglow.

export interface Lockable { obj: THREE.Object3D; alive: boolean; radius: number }

const ORANGE = new THREE.Color('#ffb347'), FIRE = new THREE.Color('#ff7a1a'), SMOKE = new THREE.Color('#8a8f99');
const DARK = new THREE.Color('#4a4d55'), WHITE = new THREE.Color('#ffffff'), WATER = new THREE.Color('#e8f6ff');

function bracketTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.lineCap = 'round'; g.lineJoin = 'round';
  const draw = (col: string, w: number) => {
    g.strokeStyle = col; g.lineWidth = w;
    for (const [x, y, dx, dy] of [[14, 14, 1, 1], [114, 14, -1, 1], [14, 114, 1, -1], [114, 114, -1, -1]]) {
      g.beginPath(); g.moveTo(x, y + dy * 30); g.lineTo(x, y); g.lineTo(x + dx * 30, y); g.stroke();
    }
    g.beginPath(); g.arc(64, 64, 6, 0, 7); g.stroke();
  };
  draw('#14161c', 16); draw('#ff7a1a', 9);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class WeaponFx {
  smoke = new Puffs(1100);
  sparks = new Particles(700);
  waves = new Shockwaves();
  group = new THREE.Group();
  private glow = glowTex();
  private bracketMap = bracketTex();
  private flashes: { s: THREE.Sprite; t: number; dur: number; s0: number; s1: number; a: number }[] = [];
  private balls: { m: THREE.Mesh; t: number; dur: number; r: number }[] = [];
  private locks: { s: THREE.Sprite; target: Lockable; t: number; delay: number; life: number }[] = [];
  private rings: THREE.Mesh[] = [];
  private scorch: { m: THREE.Mesh; t: number; dur: number }[] = [];
  private after: { m: THREE.Mesh; t: number }[] = [];
  private ballGeo = new THREE.SphereGeometry(1, 16, 12);

  constructor(private scene: THREE.Scene, private sc: number) {
    this.smoke.setScale(innerHeight * 0.9);
    scene.add(this.smoke.points, this.sparks.points, this.waves.group, this.group);
    for (let i = 0; i < 12; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.75 * sc, 0.055 * sc, 6, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color('#7ff6ff').multiplyScalar(1.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      r.visible = false; this.group.add(r); this.rings.push(r);
    }
  }

  /** a bright additive glow that pops and fades (muzzle flash, hit flash, laser flash) */
  flash(p: THREE.Vector3, color: THREE.Color | string, size: number, dur = 0.08, alpha = 1) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: new THREE.Color(color as THREE.Color).multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.copy(p); s.scale.setScalar(size * 0.6);
    this.group.add(s);
    this.flashes.push({ s, t: 0, dur, s0: size * 0.6, s1: size * 1.3, a: alpha });
  }

  /** missile / rocket blast: fireball, shock ring, debris, sparks and a smoke cloud that hangs about */
  explode(p: THREE.Vector3, size = 1, cam?: THREE.Camera) {
    const sc = this.sc * size;
    const m = new THREE.Mesh(this.ballGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd08a').multiplyScalar(1.5), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(p); m.scale.setScalar(0.4 * sc);
    this.group.add(m); this.balls.push({ m, t: 0, dur: 0.45, r: 3.2 * sc });
    this.flash(p, '#fff2c0', 9 * sc, 0.14);
    if (cam) this.waves.spawn(p.clone(), cam.quaternion, '#ffb347', 7 * sc, 0.45);
    this.sparks.burst(p, 26, 22 * sc, ORANGE, 0.9 * sc, 0.6, 6);
    this.sparks.burst(p, 14, 14 * sc, FIRE, 1.4 * sc, 0.45, 0);
    // chunky debris that arcs and falls
    for (let i = 0; i < 10; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(10 + Math.random() * 12);
      this.sparks.emit(p, v, 1.1 + Math.random() * 0.5, DARK, 0.45 * sc, 0.3, 18);
    }
    for (let i = 0; i < 9; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(5 * sc);
      this.smoke.emit(p, v, { size: 1.6 * sc, grow: 2.2 * sc, life: 3.2, alpha: 0.55, color: i < 3 ? DARK : SMOKE, spread: 1.5 });
    }
  }

  /** a missile that hits the sea throws up a column of spray */
  splash(p: THREE.Vector3, size = 1) {
    const sc = this.sc * size;
    const w = new THREE.Vector3(p.x, 0.3, p.z);
    for (let i = 0; i < 40; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 6, 14 + Math.random() * 16, (Math.random() - 0.5) * 6).multiplyScalar(sc);
      this.sparks.emit(w, v, 0.9 + Math.random() * 0.5, WATER, (0.4 + Math.random() * 0.5) * sc, 0.4, 26);
    }
    for (let i = 0; i < 6; i++) this.smoke.emit(w, new THREE.Vector3(0, 3, 0), { size: 2 * sc, grow: 2.5 * sc, life: 1.6, alpha: 0.5, color: WATER, spread: 3 });
    this.waves.spawn(w.clone().setY(0.25), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), '#ffffff', 8 * sc, 0.8);
  }

  /** a soft additive glow sprite (missile tails); caller owns it */
  glowSprite(color: string, size: number) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: new THREE.Color(color).multiplyScalar(1.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(size); return s;
  }

  /** a ring of sea spray thrown out sideways (sonic boom low over the water) */
  sprayRing(p: THREE.Vector3, size = 1) {
    const sc = this.sc * size;
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, r = (1 + Math.random() * 2) * sc;
      const w = new THREE.Vector3(p.x + Math.cos(a) * r, 0.4, p.z + Math.sin(a) * r);
      const v = new THREE.Vector3(Math.cos(a) * (10 + Math.random() * 10), 6 + Math.random() * 10, Math.sin(a) * (10 + Math.random() * 10)).multiplyScalar(sc);
      this.sparks.emit(w, v, 0.8 + Math.random() * 0.5, WATER, (0.35 + Math.random() * 0.45) * sc, 0.8, 22);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.smoke.emit(new THREE.Vector3(p.x + Math.cos(a) * 2 * sc, 0.8, p.z + Math.sin(a) * 2 * sc), new THREE.Vector3(Math.cos(a) * 6, 2, Math.sin(a) * 6), { size: 2.2 * sc, grow: 3 * sc, life: 1.4, alpha: 0.45, color: WATER, spread: 2 });
    }
    this.waves.spawn(new THREE.Vector3(p.x, 0.3, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), '#ffffff', 14 * sc, 0.9);
  }

  /** smoke puff behind a missile */
  trail(p: THREE.Vector3, back: THREE.Vector3) {
    this.smoke.emit(p, back, { size: 0.4 * this.sc, grow: 1.1 * this.sc, life: 1.6, alpha: 0.4, color: SMOKE.clone().lerp(WHITE, 0.45 + Math.random() * 0.4), spread: 1.2 });
  }

  /** red-orange brackets snap onto a target */
  lock(target: Lockable, delay = 0, life = 4.5) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.bracketMap, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
    s.renderOrder = 30; this.group.add(s);
    this.locks.push({ s, target, t: 0, delay, life });
  }
  get locked() { return this.locks.filter((l) => l.t > l.delay && l.target.alive).map((l) => l.target); }

  /** spiral energy rings running along the big laser (k = beam strength 0..1, 0 hides them) */
  beamRings(from: THREE.Vector3, dir: THREE.Vector3, len: number, k: number, t: number) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const a = new THREE.Vector3(1, 0, 0).applyQuaternion(q), b = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const reach = Math.min(len, 140);
    this.rings.forEach((r, i) => {
      r.visible = k > 0.01;
      if (!r.visible) return;
      const u = (i / this.rings.length + t * 0.9) % 1;
      const ang = u * Math.PI * 8 + t * 6;
      r.position.copy(from).addScaledVector(dir, 1.5 * this.sc + u * reach).addScaledVector(a, Math.cos(ang) * 0.3 * this.sc).addScaledVector(b, Math.sin(ang) * 0.3 * this.sc);
      r.quaternion.copy(q);
      r.scale.setScalar((0.7 + u * 1.6) * (0.6 + 0.4 * k));
      (r.material as THREE.MeshBasicMaterial).opacity = k * (1 - u) * 0.9;
    });
  }

  /** where the beam hits the land or sea: a glowing scorch that fades over a few seconds, sparks and steam */
  scorchAt(p: THREE.Vector3, sea: boolean, dt: number) {
    const sc = this.sc;
    if (Math.random() < dt * 14) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1.6 * sc, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(sea ? '#bff6ff' : '#ff8a2a').multiplyScalar(1.3), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(p.x, p.y + 0.15, p.z); m.scale.setScalar(0.6 + Math.random() * 0.6);
      this.group.add(m); this.scorch.push({ m, t: 0, dur: sea ? 0.8 : 3 });
    }
    if (Math.random() < dt * 30) this.sparks.burst(p, 4, 14 * sc, Math.random() < 0.5 ? ORANGE : WHITE, 0.6 * sc, 0.5, 10);
    if (Math.random() < dt * (sea ? 30 : 12)) this.smoke.emit(p, new THREE.Vector3(0, sea ? 7 : 4, 0), { size: (sea ? 2.2 : 1.4) * sc, grow: 2.8 * sc, life: sea ? 1.8 : 2.4, alpha: sea ? 0.55 : 0.4, color: sea ? WATER : SMOKE, spread: 3 });
    if (Math.random() < dt * 20) this.flash(p, sea ? '#e8ffff' : '#ffcf8a', (4 + Math.random() * 2) * sc, 0.1, 0.8);
  }

  /** a thin glowing line left behind for a moment after the beam stops */
  afterglow(from: THREE.Vector3, to: THREE.Vector3) {
    const len = from.distanceTo(to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * this.sc, 0.12 * this.sc, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#7ff6ff'), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(from).lerp(to, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    this.group.add(m); this.after.push({ m, t: 0 });
  }

  update(dt: number, cam: THREE.Camera) {
    this.smoke.update(dt); this.sparks.update(dt); this.waves.update(dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]; f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      f.s.scale.setScalar(f.s0 + (f.s1 - f.s0) * u);
      f.s.material.opacity = f.a * (1 - u);
      if (u >= 1) { f.s.removeFromParent(); f.s.material.dispose(); this.flashes.splice(i, 1); }
    }
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]; b.t += dt;
      const u = Math.min(1, b.t / b.dur);
      b.m.scale.setScalar(b.r * (0.25 + 0.75 * Math.sqrt(u)));
      const mat = b.m.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - u;
      mat.color.setRGB(1.5, 1.2 - u * 0.7, 0.75 - u * 0.65);
      if (u >= 1) { b.m.removeFromParent(); mat.dispose(); this.balls.splice(i, 1); }
    }
    for (let i = this.locks.length - 1; i >= 0; i--) {
      const l = this.locks[i]; l.t += dt;
      const on = l.t - l.delay;
      if (on > l.life || (!l.target.alive && on > 0)) { l.s.removeFromParent(); l.s.material.dispose(); this.locks.splice(i, 1); continue; }
      if (on < 0) { l.s.visible = false; continue; }
      l.s.visible = true;
      const p = l.target.obj.position;
      l.s.position.copy(p);
      const d = cam.position.distanceTo(p);
      // snaps in from big and turned, then pulses gently
      const snap = Math.min(1, on / 0.18);
      const base = Math.max(l.target.radius * 2.6, d * 0.07);
      l.s.scale.setScalar(base * (1 + (1 - snap) * 1.6) * (1 + Math.sin(on * 10) * 0.04));
      l.s.material.rotation = (1 - snap) * Math.PI / 2;
      l.s.material.opacity = Math.min(1, snap * 1.5) * (on > l.life - 0.3 ? (l.life - on) / 0.3 : 1);
    }
    for (let i = this.scorch.length - 1; i >= 0; i--) {
      const s = this.scorch[i]; s.t += dt;
      const u = s.t / s.dur;
      (s.m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - u);
      if (u >= 1) { s.m.removeFromParent(); s.m.geometry.dispose(); (s.m.material as THREE.Material).dispose(); this.scorch.splice(i, 1); }
    }
    for (let i = this.after.length - 1; i >= 0; i--) {
      const a = this.after[i]; a.t += dt;
      const u = a.t / 0.7;
      (a.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - u) * (1 - u);
      a.m.scale.set(1 - u * 0.6, 1, 1 - u * 0.6);
      if (u >= 1) { a.m.removeFromParent(); a.m.geometry.dispose(); (a.m.material as THREE.Material).dispose(); this.after.splice(i, 1); }
    }
  }

  dispose() {
    this.scene.remove(this.smoke.points, this.sparks.points, this.waves.group, this.group);
  }
}

/** A glowing ribbon that follows a point (light trails from the hands and feet when boosting). */
export class Ribbon {
  mesh: THREE.Mesh;
  private pts: { p: THREE.Vector3; t: number }[] = [];
  private pos: Float32Array; private col: Float32Array;
  private color: THREE.Color;
  constructor(private N: number, private width: number, color: string | THREE.Color, private life = 0.22) {
    this.pos = new Float32Array(N * 2 * 3); this.col = new Float32Array(N * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.color = new THREE.Color(color as THREE.Color);
  }
  /** add the newest point (call each frame while it should draw) */
  push(p: THREE.Vector3, now: number) {
    const last = this.pts[0];
    if (last && now - last.t < 1 / 90) { last.p.copy(p); return; }
    this.pts.unshift({ p: p.clone(), t: now });
    if (this.pts.length > this.N) this.pts.pop();
  }
  update(now: number, cam: THREE.Camera) {
    while (this.pts.length && now - this.pts[this.pts.length - 1].t > this.life) this.pts.pop();
    const n = this.pts.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    const d = new THREE.Vector3(), v = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < this.N; i++) {
      const k = Math.min(i, n - 1);
      const P = this.pts[k].p;
      const a = this.pts[Math.max(0, k - 1)].p, b = this.pts[Math.min(n - 1, k + 1)].p;
      d.copy(a).sub(b);
      v.copy(cam.position).sub(P);
      side.crossVectors(d, v).normalize();
      const age = Math.min(1, (now - this.pts[k].t) / this.life);
      const f = i < n ? (1 - age) : 0;
      const w = this.width * (0.25 + 0.75 * f);
      const o = i * 6;
      this.pos[o] = P.x + side.x * w; this.pos[o + 1] = P.y + side.y * w; this.pos[o + 2] = P.z + side.z * w;
      this.pos[o + 3] = P.x - side.x * w; this.pos[o + 4] = P.y - side.y * w; this.pos[o + 5] = P.z - side.z * w;
      const c = f * f;
      this.col[o] = this.col[o + 3] = this.color.r * c; this.col[o + 1] = this.col[o + 4] = this.color.g * c; this.col[o + 2] = this.col[o + 5] = this.color.b * c;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
  clear() { this.pts.length = 0; this.mesh.visible = false; }
}
