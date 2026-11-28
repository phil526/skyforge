import * as THREE from 'three';
import { Suit, POSES, Pose } from './suit';
import { World, Box } from './world';
import { input } from './input';
import { sfx } from './audio';
import { Particles, Shockwaves } from './fx';
import { flightParams, Stats } from './parts';
import { comicWordAt } from './comic';
import { GLOW_HDR } from './suit';

const vapourMat = () => new THREE.ShaderMaterial({
  uniforms: { k: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying float vF; varying float vY; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float k; varying float vF; varying float vY; void main(){ float a = pow(1.0 - vF, 1.6) * (1.0 - vY * 0.7) * k; gl_FragColor = vec4(vec3(1.4) * a, a); }',
});

function glowDiscTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpQv = new THREE.Vector3();

export interface Target {
  kind: 'balloon' | 'drone';
  obj: THREE.Object3D;
  radius: number;
  alive: boolean;
  color: THREE.Color;
  update?(dt: number, t: number): void;
}

interface Shot { kind: string; obj: THREE.Object3D; vel: THREE.Vector3; life: number; target?: Target; trail?: boolean }

const ROLL_TIME = 0.6;
/** special attacks every suit has: a homing-missile volley and the big chest laser (seconds) */
export const MISSILE_CD = 4, MEGA_CD = 7;
const MEGA_CHARGE = 0.35, MEGA_FIRE = 1.15, MEGA_LEN = 300;

export class Pilot {
  suit: Suit;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;        // heading pitch (rad), + = climbing
  bank = 0;
  speed = 0;        // forward speed m/s
  tilt = 0;         // 0 upright .. 1 flying flat
  boostTank = 1;    // 0..1
  boosting = false;
  boomed = false;
  /** boost is locked out after the tank runs dry until it refills a bit (stops on/off flicker) */
  private boostLock = false;
  /** barrel roll: time into the roll (<0 = not rolling), direction (+1 right, -1 left) */
  private missileCd = 0; private megaCd = 0; private megaT = -1;
  private volley: { t: number; dir: THREE.Vector3; target?: Target; side: number }[] = [];
  private mega: THREE.Group | null = null; private megaGlow: THREE.Mesh | null = null;
  private rollT = -1; private rollDir = 1; private rollCd = 0; private lastSide = 1; rollA = 0;
  landed = false;
  params: ReturnType<typeof flightParams>;
  gadget: string;
  weapon: string;
  cam: 'chase' | 'helmet' = 'chase';
  camera: THREE.PerspectiveCamera;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camPrev = new THREE.Vector3();
  private lookYaw = 0; private lookPitch = 0;
  private shake = 0;
  private graceT = 1.2;
  private fireCd = 0;
  private punchT = 0;
  private t = 0;
  particles: Particles;
  trails: Particles;
  waves: Shockwaves;
  shots: Shot[] = [];
  targets: Target[] = [];
  shieldMesh: THREE.Mesh;
  private shieldT = 0;
  onPop: ((t: Target) => void) | null = null;
  private beams: { m: THREE.Mesh; t: number }[] = [];
  scale: number;
  /** missions lower this near pick-up points so slowing down is automatic */
  speedCap = Infinity;
  // ---- extra effects
  dust: Particles;
  wisps: Particles;
  private glowLight: THREE.PointLight;
  private glowDisc: THREE.Mesh;
  private vapours: { m: THREE.Mesh; t: number }[] = [];
  private streaks: THREE.LineSegments;
  private streakPos: Float32Array;
  /** heat-shimmer spots for the picture pass: uv x, y, radius, strength */
  heat = [0, 1, 2, 3].map(() => new THREE.Vector4());
  /** 0..1 inside a cloud */
  mist = 0;
  private wakeT = 0;
  private splashCd = 0;
  private boostSaidT = -99;
  private sonicSaid = false;
  /** height above the ground/sea and whether it is sea below (for world sounds) */
  altitude = 0; overSea = true;
  private airT = 0;
  private wordCd = 0;
  /** 0..1 strength of speed lines */
  get fxSpeed() { return Math.min(1, Math.max(0, (this.speed01 - 0.45) / 0.55) * 0.75 + (this.boosting ? 0.35 : 0)); }

  constructor(suit: Suit, stats: Stats, gadget: string, weapon: string, camera: THREE.PerspectiveCamera, private world: World, private scene: THREE.Scene, scale = 1) {
    this.suit = suit; this.gadget = gadget; this.weapon = weapon; this.camera = camera; this.scale = scale;
    this.params = flightParams(stats, gadget);
    this.particles = new Particles(900);
    this.trails = new Particles(700);
    this.waves = new Shockwaves();
    scene.add(this.particles.points, this.trails.points, this.waves.group, suit.root);
    this.dust = new Particles(360, false);
    this.wisps = new Particles(200, false);
    this.glowLight = new THREE.PointLight('#40f2ff', 0, 16 * scale, 1.6);
    this.glowDisc = new THREE.Mesh(new THREE.CircleGeometry(4.5 * scale, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowDiscTex(), color: '#40f2ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.streakPos = new Float32Array(90 * 6);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.streakPos, 3));
    this.streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.streaks.frustumCulled = false;
    scene.add(this.dust.points, this.wisps.points, this.glowLight, this.glowDisc, this.streaks);
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.5 * scale, 20, 14), new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true }));
    scene.add(this.shieldMesh);
  }

  spawn(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p); this.yaw = yaw; this.pitch = 0.05; this.speed = 22; this.tilt = 1; this.vel.set(0, 0, 0);
    this.graceT = 1.5; this.boostTank = 1; this.landed = false;
    this.camPos.copy(p).add(new THREE.Vector3(-Math.sin(yaw) * 9, 3, -Math.cos(yaw) * 9));
    this.camLook.copy(p);
    this.camPrev.copy(p);
  }

  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  get speed01() { return Math.min(1, this.speed / (this.params.topSpeed * this.params.boostMult)); }

  /** Kilometres per hour shown on the HUD (exaggerated for fun). */
  get kmh() { return Math.round(this.speed * 3.6 * 2.2); }

  fire(press: boolean) {
    if (!press || this.weapon === 'none' || this.fireCd > 0) return;
    const muzzle = this.suit.muzzleObj.getWorldPosition(new THREE.Vector3());
    const fwd = this.cam === 'helmet' ? this.camera.getWorldDirection(new THREE.Vector3()) : this.forward();
    const aim = this.pickTarget(muzzle, fwd, this.weapon === 'missiles' ? 3 : 1);
    this.punchT = 0.5;
    if (this.weapon === 'laser') {
      this.fireCd = 0.22;
      const end = aim[0] ? aim[0].obj.position.clone() : muzzle.clone().addScaledVector(fwd, 260);
      this.beam(muzzle, end, '#40f2ff');
      if (aim[0]) this.hit(aim[0]);
      sfx.chime([1760, 1320], 0.03, 0.08);
    } else if (this.weapon === 'rockets') {
      this.fireCd = 0.55;
      const dir = aim[0] ? aim[0].obj.position.clone().sub(muzzle).normalize() : fwd;
      this.launch('rocket', muzzle, dir.multiplyScalar(150 + this.speed), aim[0]);
      sfx.whoosh();
    } else if (this.weapon === 'missiles') {
      this.fireCd = 1.6;
      for (let i = 0; i < 3; i++) {
        const d = fwd.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.35 + Math.random() * 0.3, (Math.random() - 0.5) * 0.6)).normalize();
        setTimeout(() => this.launch('missile', this.suit.muzzleObj.getWorldPosition(new THREE.Vector3()), d.multiplyScalar(50 + this.speed), aim[i % Math.max(1, aim.length)]), i * 110);
      }
      sfx.whoosh();
    } else if (this.weapon === 'plasma') {
      this.fireCd = 0.9;
      const dir = aim[0] ? aim[0].obj.position.clone().sub(muzzle).normalize() : fwd;
      this.launch('plasma', muzzle, dir.multiplyScalar(110 + this.speed), aim[0]);
      sfx.chime([440, 330], 0.04, 0.12);
    }
  }

  private pickTarget(from: THREE.Vector3, fwd: THREE.Vector3, n: number, cone = 0.35, range = 150): Target[] {
    const list: { t: Target; score: number }[] = [];
    for (const t of this.targets) {
      if (!t.alive) continue;
      tmpV.copy(t.obj.position).sub(from);
      const d = tmpV.length();
      if (d > range || d < 2) continue;
      const ang = tmpV.normalize().angleTo(fwd);
      if (ang > cone) continue;
      list.push({ t, score: ang * 3 + d / 300 });
    }
    list.sort((a, b) => a.score - b.score);
    return list.slice(0, n).map((x) => x.t);
  }

  private beam(a: THREE.Vector3, b: THREE.Vector3, color: string) {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, len, 6, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 5, 1, true), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    m.add(core);
    this.scene.add(m);
    this.beams.push({ m, t: 0.12 });
  }

  private launch(kind: string, p: THREE.Vector3, v: THREE.Vector3, target?: Target) {
    let obj: THREE.Object3D;
    if (kind === 'plasma') {
      obj = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: '#7dfcff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }));
    } else {
      obj = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 6), new THREE.MeshLambertMaterial({ color: '#eeeeee' }));
      body.rotation.x = Math.PI / 2; obj.add(body);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 6), new THREE.MeshLambertMaterial({ color: '#ff8514' }));
      tip.rotation.x = Math.PI / 2; tip.position.z = 0.45; obj.add(tip);
    }
    obj.position.copy(p);
    this.scene.add(obj);
    this.shots.push({ kind, obj, vel: v.clone(), life: kind === 'missile' ? 4 : 3, target, trail: true });
  }

  private hit(t: Target) {
    if (!t.alive) return;
    t.alive = false;
    const p = t.obj.position;
    this.particles.burst(p, t.kind === 'balloon' ? 40 : 30, t.kind === 'balloon' ? 14 : 18, t.color, 1.2, 0.8, t.kind === 'balloon' ? 6 : 2);
    this.particles.burst(p, 16, 8, new THREE.Color('#ffffff'), 0.8, 0.4);
    this.waves.spawn(p.clone(), this.camera.quaternion, t.kind === 'balloon' ? '#ffffff' : '#ffb347', 6, 0.5);
    t.obj.visible = false;
    if (t.kind === 'balloon') sfx.pop(); else { sfx.boom(); }
    this.word(t.kind === 'balloon' ? ['POP!', 'POP!', 'BOP!', 'PLOP!'][Math.floor(Math.random() * 4)] : ['KA-BOOM!', 'BLAM!', 'KA-POW!'][Math.floor(Math.random() * 3)], p,
      t.kind === 'balloon' ? { fill: '#' + t.color.getHexString(), size: 46 } : { fill: '#ffd23a', burst: '#ff5a2a', size: 54 }, true);
    this.onPop?.(t);
  }

  /** Flying straight through a balloon pops it too. */
  private rams() {
    for (const t of this.targets) {
      if (!t.alive) continue;
      const rr = t.radius + 2 * this.scale;
      if (t.obj.position.distanceToSquared(this.pos) < rr * rr) this.hit(t);
    }
  }

  private collide(boxes: Box[]) {
    const r = 0.9 * this.scale;
    for (const b of boxes) {
      if (this.pos.x < b.min.x - r || this.pos.x > b.max.x + r || this.pos.y < b.min.y - r || this.pos.y > b.max.y + r || this.pos.z < b.min.z - r || this.pos.z > b.max.z + r) continue;
      // push out along the smallest penetration axis
      const px = Math.min(this.pos.x - (b.min.x - r), (b.max.x + r) - this.pos.x);
      const py = Math.min(this.pos.y - (b.min.y - r), (b.max.y + r) - this.pos.y);
      const pz = Math.min(this.pos.z - (b.min.z - r), (b.max.z + r) - this.pos.z);
      if (py <= px && py <= pz) {
        if (this.pos.y - (b.min.y - r) < (b.max.y + r) - this.pos.y) this.pos.y = b.min.y - r; else { this.pos.y = b.max.y + r; this.onRoof = true; }
      } else if (px <= pz) {
        this.pos.x = this.pos.x - (b.min.x - r) < (b.max.x + r) - this.pos.x ? b.min.x - r : b.max.x + r;
        this.bump();
      } else {
        this.pos.z = this.pos.z - (b.min.z - r) < (b.max.z + r) - this.pos.z ? b.min.z - r : b.max.z + r;
        this.bump();
      }
    }
  }
  onRoof = false;
  private bumpCd = 0;
  private bump() {
    if (this.bumpCd > 0) return;
    this.bumpCd = 0.4;
    if (this.gadget === 'shield') { this.shieldT = 0.6; sfx.chime([660, 990], 0.03, 0.1); this.yaw += Math.PI * 0.15 * (Math.random() < 0.5 ? -1 : 1); }
    else { this.speed *= 0.45; this.shake = 0.5; sfx.clunk(0.6); }
    this.word('CLANG!', this.pos, { size: 40, fill: '#cfd6e2' });
  }

  /** comic sound word at a 3D point (rate-limited unless forced) */
  word(text: string, p: THREE.Vector3, opts: Parameters<typeof comicWordAt>[3] = {}, force = false) {
    if (!force && this.wordCd > 0) return;
    this.wordCd = 0.35;
    comicWordAt(text, p, this.camera, opts);
  }

  private vapour() {
    const sc = this.scale;
    const g = new THREE.ConeGeometry(3.4 * sc, 6 * sc, 28, 1, true);
    const m = new THREE.Mesh(g, vapourMat());
    m.quaternion.setFromUnitVectors(UP, this.forward());
    m.position.copy(this.pos).addScaledVector(this.forward(), -1.2 * sc);
    this.scene.add(m);
    this.vapours.push({ m, t: 0 });
  }

  /** Barrel roll the way you are steering (or the way you last steered). */
  roll() {
    if (this.rollT >= 0 || this.rollCd > 0 || this.landed) return false;
    const lx = input.state.lx;
    this.rollDir = Math.abs(lx) > 0.2 ? Math.sign(lx) : this.lastSide;
    this.rollT = 0; this.rollCd = ROLL_TIME + 0.25;
    sfx.flyby(this.rollDir, Math.min(1, this.speed / 60));
    return true;
  }
  get rolling() { return this.rollT >= 0; }

  /** 0..1 how recharged the special attacks are (for the button fill) */
  get missileReady() { return 1 - Math.max(0, this.missileCd) / MISSILE_CD; }
  get megaReady() { return this.megaT >= 0 ? 0 : 1 - Math.max(0, this.megaCd) / MEGA_CD; }

  /** Homing-missile volley: six missiles that lock on to the targets ahead (fly on and pop if none). */
  homingMissiles() {
    if (this.missileCd > 0 || this.landed) return false;
    this.missileCd = MISSILE_CD;
    const fwd = this.cam === 'helmet' ? this.camera.getWorldDirection(new THREE.Vector3()) : this.forward();
    const aim = this.pickTarget(this.pos, fwd, 6, 0.9, 240);
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      const dir = fwd.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 0.35, (Math.random() - 0.5) * 0.5)).normalize();
      this.volley.push({ t: i * 0.08, dir, target: aim.length ? aim[i % aim.length] : undefined, side });
    }
    this.punchT = 0.4;
    sfx.whoosh(); sfx.blip(1400, 0.08);
    this.word('LOCK ON!', this.pos.clone().addScaledVector(fwd, 8).add(new THREE.Vector3(0, 2, 0)), { size: 40, fill: '#ffb347', burst: '#ff5a2a' }, true);
    return true;
  }

  /** The big laser: a short charge, then a huge beam from the chest core that hits everything along it. */
  bigLaser() {
    if (this.megaCd > 0 || this.megaT >= 0) return false;
    this.megaT = 0; this.megaCd = MEGA_CD;
    sfx.powerHum(MEGA_CHARGE);
    if (!this.mega) {
      const g = new THREE.Group();
      const add = (r: number, color: string, op: number, k: number) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        m.geometry.translate(0, 0.5, 0); g.add(m);
      };
      add(0.6, '#1fb8ff', 0.2, 0.8); add(0.32, '#5fefff', 0.45, 0.9); add(0.11, '#e8ffff', 1, 1.4);
      this.mega = g;
      this.megaGlow = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color('#aef9ff').multiplyScalar(1.3), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    }
    this.mega.visible = false; this.scene.add(this.mega, this.megaGlow!);
    return true;
  }

  private updateSpecials(dt: number) {
    this.missileCd -= dt; this.megaCd -= dt;
    // missiles leave one after another, from alternate shoulders
    for (let i = this.volley.length - 1; i >= 0; i--) {
      const v = this.volley[i]; v.t -= dt;
      if (v.t > 0) continue;
      const right = tmpV.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
      const p = this.pos.clone().addScaledVector(right, v.side * 0.5 * this.scale).add(new THREE.Vector3(0, 0.4 * this.scale, 0));
      this.launch('missile', p, v.dir.clone().multiplyScalar(45 + this.speed), v.target);
      this.volley.splice(i, 1);
    }
    if (this.megaT < 0 || !this.mega || !this.megaGlow) return;
    this.megaT += dt;
    const fwd = this.cam === 'helmet' ? this.camera.getWorldDirection(new THREE.Vector3()) : this.forward();
    const from = this.pos.clone().addScaledVector(fwd, 0.7 * this.scale);
    const sc = this.scale;
    this.punchT = 0.3;
    this.megaGlow.position.copy(from);
    if (this.megaT < MEGA_CHARGE) {
      // charging: a glow swells at the chest core
      const k = this.megaT / MEGA_CHARGE;
      this.megaGlow.scale.setScalar((0.1 + k * 0.45) * sc * (1 + Math.sin(this.t * 60) * 0.1));
      return;
    }
    const ft = this.megaT - MEGA_CHARGE;
    if (!this.mega.visible) {
      this.mega.visible = true; this.shake = 0.7;
      sfx.bassHit(1.2); sfx.zap(); sfx.rumble(MEGA_FIRE);
      this.word('KZZZAAAP!', from.clone().addScaledVector(fwd, 10).add(new THREE.Vector3(0, 2.5, 0)), { size: 58, fill: '#e9fdff', burst: '#1fd8ff' }, true);
    }
    // the beam stops where it meets the ground
    let len = MEGA_LEN;
    for (let d = 10; d < MEGA_LEN; d += 8) {
      const q = tmpV2.copy(from).addScaledVector(fwd, d);
      if (q.y < Math.max(0, this.world.groundAt(q.x, q.z))) { len = d; break; }
    }
    const fade = ft < 0.12 ? ft / 0.12 : ft > MEGA_FIRE - 0.25 ? Math.max(0, (MEGA_FIRE - ft) / 0.25) : 1;
    const w = sc * fade * (1 + Math.sin(this.t * 45) * 0.08);
    this.mega.position.copy(from);
    this.mega.quaternion.setFromUnitVectors(UP, fwd);
    this.mega.scale.set(w, len, w);
    this.megaGlow.scale.setScalar(0.45 * w + 0.01);
    this.shake = Math.max(this.shake, 0.25 * fade);
    // everything within the beam pops
    const end = from.clone().addScaledVector(fwd, len);
    const seg = new THREE.Line3(from, end), close = new THREE.Vector3();
    for (const t of this.targets) {
      if (!t.alive) continue;
      seg.closestPointToPoint(t.obj.position, true, close);
      if (close.distanceTo(t.obj.position) < t.radius + 2.2 * sc) this.hit(t);
    }
    if (Math.random() < 0.6) this.particles.burst(end, 4, 10, new THREE.Color('#9ff8ff'), 0.9, 0.4);
    if (ft >= MEGA_FIRE) { this.megaT = -1; this.mega.removeFromParent(); this.megaGlow.removeFromParent(); }
  }

  update(dt: number, boxes: Box[]) {
    this.t += dt;
    this.wordCd -= dt;
    this.graceT -= dt; this.fireCd -= dt; this.bumpCd -= dt; this.punchT -= dt;
    const s = input.state;
    const P = this.params;
    // --- boost
    if (this.boostTank <= 0.02) this.boostLock = true;
    else if (this.boostTank > 0.25 || !s.boost) this.boostLock = false;
    const wantBoost = s.boost && !this.boostLock && (s.thrust > 0.1 || this.speed > 8);
    if (wantBoost && !this.boosting) { sfx.whoosh(); if (this.t - this.boostSaidT > 60) { this.boostSaidT = this.t; sfx.speak('c_boost'); } }
    this.boosting = wantBoost;
    if (this.boosting) this.boostTank = Math.max(0, this.boostTank - dt / P.boostTank);
    else this.boostTank = Math.min(1, this.boostTank + dt / (P.boostTank * 1.6));
    // --- speed
    const thrust = this.boosting ? 1 : s.thrust;
    let target = thrust * P.topSpeed * (this.boosting ? P.boostMult : 1);
    target = Math.min(target, this.speedCap);
    if (s.brake > 0.1) target = 0;
    const rate = target > this.speed ? P.accel * (this.boosting ? 2.2 : 1) : (s.brake > 0.1 ? 60 : 14);
    this.speed += Math.sign(target - this.speed) * Math.min(Math.abs(target - this.speed), rate * dt);
    // sonic boom: one boom each time you break through the boom speed; it re-arms only once you
    // have slowed well below it (not just when boost flickers off)
    const boomSpeed = P.topSpeed * P.boostMult * 0.93;
    if (this.boomed && this.speed < boomSpeed * 0.8) this.boomed = false;
    if (this.boosting && !this.boomed && this.speed > boomSpeed) {
      this.boomed = true; this.shake = 0.8;
      this.waves.spawn(this.pos.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.forward()), '#ffffff', 14, 0.7);
      this.waves.spawn(this.pos.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.forward()), '#40f2ff', 9, 0.5);
      sfx.sonic();
      if (!this.sonicSaid) { this.sonicSaid = true; sfx.speak('c_sonic'); }
      this.vapour();
      this.word('SONIC BOOM!', this.pos.clone().addScaledVector(this.forward(), 6), { size: 50, fill: '#ffffff', burst: '#40f2ff' }, true);
    }
    // --- steering
    const flying = this.speed > 7;
    const turn = P.turnRate * (flying ? 1 : 1.6) * (this.boosting ? 0.8 : 1);
    this.yaw -= s.lx * turn * dt;
    let vy = 0;
    if (flying) {
      const pitchTarget = s.ly * 1.15;
      this.pitch += (pitchTarget - this.pitch) * (1 - Math.exp(-dt * 3.2));
    } else {
      this.pitch += (0 - this.pitch) * (1 - Math.exp(-dt * 4));
      vy = s.ly * P.climb;
    }
    // --- move
    this.forward(tmpV);
    const desired = tmpV2.copy(tmpV).multiplyScalar(this.speed);
    desired.y += vy;
    if (!flying && this.landed) desired.y = Math.max(0, desired.y);
    this.vel.lerp(desired, 1 - Math.exp(-dt * 6));
    // barrel roll: a quick sideways dodge while the suit spins once around
    if (Math.abs(s.lx) > 0.2) this.lastSide = Math.sign(s.lx);
    this.rollCd -= dt;
    if (this.rollT >= 0) {
      this.rollT += dt;
      const u = Math.min(1, this.rollT / ROLL_TIME);
      this.rollA = -this.rollDir * Math.PI * 2 * (u * u * (3 - 2 * u));
      const side = Math.sin(u * Math.PI) * 16 * this.scale * this.rollDir;
      // the move toward 'desired' above pulls sideways speed back each frame, so this settles at about `side` m/s
      this.vel.x += -Math.cos(this.yaw) * side * dt * 6; this.vel.z += Math.sin(this.yaw) * side * dt * 6;
      if (u >= 1) { this.rollT = -1; this.rollA = 0; }
    }
    this.pos.addScaledVector(this.vel, dt);
    // world limits
    const ground = Math.max(this.world.groundAt(this.pos.x, this.pos.z), 0);
    const minY = ground + 1.05 * this.scale;
    this.onRoof = false;
    if (this.graceT <= 0) this.collide(boxes);
    if (this.pos.y < minY) {
      this.pos.y = minY;
      if (this.vel.y < 0) this.vel.y = 0;
      if (this.pitch < 0) this.pitch *= 0.5;
    }
    const wasLanded = this.landed;
    this.landed = (this.pos.y <= minY + 0.05 || this.onRoof) && this.speed < 3 && s.ly <= 0;
    if (!this.landed) this.airT += dt;
    if (this.landed && !wasLanded) { if (this.airT > 2) sfx.clunk(0.5); if (this.airT > 2) this.word('THUD!', this.pos.clone().add(new THREE.Vector3(0, -0.6, 0)), { size: 36, fill: '#ffb347' }); this.airT = 0; }
    if (this.pos.y > 700) this.pos.y = 700;
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 860) {
      const back = Math.atan2(-this.pos.x, -this.pos.z);
      let d = back - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * dt * 1.5;
      if (r > 900) this.pos.multiplyScalar(900 / r);
    }
    this.rams();
    // --- body orientation
    const flyAmt = Math.min(1, Math.max(0, (this.speed - 4) / 10));
    this.tilt += (flyAmt - this.tilt) * (1 - Math.exp(-dt * 5));
    const bankTarget = flying ? -s.lx * 0.9 : -s.lx * 0.25;
    this.bank += (bankTarget - this.bank) * (1 - Math.exp(-dt * 5));
    const tiltAng = this.tilt * (Math.PI / 2 - this.pitch * 0.9) + (1 - this.tilt) * (this.speed * 0.02);
    const q = this.suit.root.quaternion;
    q.setFromAxisAngle(UP, this.yaw);
    q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), tiltAng));
    q.multiply(tmpQ.setFromAxisAngle(UP, this.bank * this.tilt));
    q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.bank * (1 - this.tilt) * 0.5));
    if (this.rollA) q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, this.tilt, 1 - this.tilt).normalize(), this.rollA));
    // keep the suit's middle at pos (root origin is at the feet)
    const mid = new THREE.Vector3(0, 1.0 * this.scale, 0).applyQuaternion(q);
    this.suit.root.position.copy(this.pos).sub(mid);
    this.suit.root.position.y += (1 - this.tilt) * Math.sin(this.t * 2.2) * 0.06;
    // pose
    let pose: Pose = this.landed ? POSES.stand : this.tilt > 0.5 ? POSES.fly : POSES.hover;
    if (this.punchT > 0 && (this.weapon === 'laser' || this.weapon === 'rockets' || this.megaT >= 0)) pose = { ...pose, ...POSES.punch };
    this.suit.setPose(pose);
    this.suit.setFlames(this.landed ? 0 : Math.max(0.25, thrust, this.tilt * 0.5), this.boosting, this.t);
    this.suit.update(dt);
    // --- shield
    this.shieldT -= dt;
    const sm = this.shieldMesh.material as THREE.MeshBasicMaterial;
    sm.opacity = this.gadget === 'shield' ? Math.max(0.06, this.shieldT) * 0.8 : 0;
    this.shieldMesh.position.copy(this.pos);
    this.shieldMesh.rotation.y += dt;
    // --- trails and spray
    const flamePts = this.suit.flames.filter((f) => f.visible);
    const tc = this.suit.mats.glow.color.clone().multiplyScalar(0.5 / GLOW_HDR);
    if (this.speed > 12) {
      for (const f of flamePts) {
        f.getWorldPosition(tmpV);
        this.trails.emit(tmpV, tmpV2.set(0, 0, 0), this.boosting ? 0.8 : 0.45, tc, this.boosting ? 0.38 : 0.24, 0, 0);
      }
    }
    if (this.pos.y < 6 && this.speed > 15 && this.world.groundAt(this.pos.x, this.pos.z) < 0) {
      for (let i = 0; i < 4; i++) {
        tmpV.set(this.pos.x + (Math.random() - 0.5) * 2, 0.5, this.pos.z + (Math.random() - 0.5) * 2);
        this.dust.emit(tmpV, tmpV2.set((Math.random() - 0.5) * 6, 5 + Math.random() * 6, (Math.random() - 0.5) * 6).addScaledVector(this.vel, -0.15), 0.8, new THREE.Color('#f4fdff'), 0.5, 1, 14);
      }
    }
    this.effects(dt, thrust);
    this.updateSpecials(dt);
    // --- shots
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const sh = this.shots[i];
      sh.life -= dt;
      if (sh.kind === 'missile' && sh.target && sh.target.alive && sh.life < 3.7) {
        const want = sh.target.obj.position.clone().sub(sh.obj.position).normalize().multiplyScalar(Math.max(120, sh.vel.length() + 80 * dt));
        sh.vel.lerp(want, 1 - Math.exp(-dt * 5));
      } else if (sh.kind === 'missile') sh.vel.multiplyScalar(1 + dt * 0.8);
      sh.obj.position.addScaledVector(sh.vel, dt);
      if (sh.kind !== 'plasma') sh.obj.lookAt(tmpV.copy(sh.obj.position).add(sh.vel));
      else sh.obj.scale.setScalar(1 + Math.sin(this.t * 30) * 0.15);
      this.trails.emit(sh.obj.position, tmpV2.set(0, 0, 0), 0.5, sh.kind === 'plasma' ? new THREE.Color('#7dfcff') : new THREE.Color('#ffb070'), sh.kind === 'plasma' ? 0.9 : 0.35);
      let done = sh.life <= 0 || sh.obj.position.y < this.world.groundAt(sh.obj.position.x, sh.obj.position.z);
      for (const t of this.targets) {
        if (!t.alive) continue;
        const rr = t.radius + (sh.kind === 'plasma' ? 2.5 : 1.2);
        if (t.obj.position.distanceToSquared(sh.obj.position) < rr * rr) {
          this.hit(t); done = true;
          if (sh.kind === 'plasma' || sh.kind === 'rocket') {
            for (const o of this.targets) if (o.alive && o.obj.position.distanceTo(sh.obj.position) < (sh.kind === 'plasma' ? 12 : 7)) this.hit(o);
          }
          break;
        }
      }
      if (done) {
        this.particles.burst(sh.obj.position, 18, 10, new THREE.Color(sh.kind === 'plasma' ? '#7dfcff' : '#ffb347'), 1, 0.5);
        sh.obj.removeFromParent(); this.shots.splice(i, 1);
      }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]; b.t -= dt;
      (b.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.t / 0.12);
      if (b.t <= 0) { b.m.removeFromParent(); this.beams.splice(i, 1); }
    }
    this.particles.update(dt); this.trails.update(dt); this.waves.update(dt);
    sfx.setEngine(this.landed ? 0 : thrust, this.speed01, this.boosting, s.lx);
    this.updateCamera(dt);
  }

  /** dust, sea wake, ground glow, wind streaks, cloud wisps, vapour cones, heat shimmer */
  private effects(dt: number, thrust: number) {
    const sc = this.scale;
    const g = this.world.groundAt(this.pos.x, this.pos.z);
    const overSea = g < 0.2;
    const floor = Math.max(g, 0);
    const alt = this.pos.y - floor - 1 * sc;
    this.altitude = alt; this.overSea = overSea;
    this.splashCd -= dt;
    if (overSea && alt < 3.5 * sc && this.speed > 12 && this.splashCd <= 0) { this.splashCd = 1.1 + Math.random() * 0.6; sfx.splash(Math.min(1, this.speed01 * 1.4)); }
    const on = this.landed ? 0 : Math.max(thrust, 0.3);
    // glow from the thrusters lights the ground underneath
    const gk = Math.max(0, 1 - alt / (14 * sc)) * on;
    this.glowLight.color.copy(this.suit.mats.glow.color).multiplyScalar(1 / GLOW_HDR);
    this.glowLight.intensity = gk * 60 * sc;
    this.glowLight.position.set(this.pos.x, floor + 1.2 * sc, this.pos.z);
    const dm = this.glowDisc.material as THREE.MeshBasicMaterial;
    dm.opacity = gk * 0.75; dm.color.copy(this.glowLight.color);
    this.glowDisc.position.set(this.pos.x, floor + (overSea ? 0.5 : 0.12), this.pos.z);
    this.glowDisc.scale.setScalar(0.7 + (1 - gk) * 0.6);
    // take-off dust over land, rings of spray over the sea
    if (alt < 9 * sc && on > 0.15) {
      const k = 1 - alt / (9 * sc);
      const n = Math.ceil(5 * k * (this.landed ? 0 : 1));
      const col = new THREE.Color(g < 1.4 ? '#e2cf9c' : '#b9b0a0');
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 9 + Math.random() * 7;
        tmpV.set(this.pos.x + Math.cos(a) * 1.2, floor + 0.4, this.pos.z + Math.sin(a) * 1.2);
        tmpV2.set(Math.cos(a) * sp, 1.5 + Math.random() * 2.5, Math.sin(a) * sp);
        if (overSea) this.dust.emit(tmpV, tmpV2.multiplyScalar(0.7).setY(4 + Math.random() * 5), 0.7, new THREE.Color('#f4fdff'), 0.55, 1.5, 12);
        else this.dust.emit(tmpV, tmpV2, 0.8 + Math.random() * 0.6, col, 1.5 + Math.random() * 1.2, 2.2, -0.8);
      }
    }
    this.wakeT -= dt;
    if (overSea && alt < 8 * sc && this.wakeT <= 0 && (this.speed > 6 || on > 0.3)) {
      this.wakeT = 0.09;
      this.world.sea.wake(this.pos.x, this.pos.z, (2.2 + this.speed * 0.05) * sc, Math.min(1, 1.2 - alt / (8 * sc)));
    }
    // wind streaks rushing past at speed
    const sm = this.streaks.material as THREE.LineBasicMaterial;
    sm.opacity = Math.max(0, (this.speed01 - 0.3) / 0.7) * 0.55 + (this.boosting ? 0.15 : 0);
    if (sm.opacity > 0.01) {
      const cam = this.camera.position;
      const fwd = this.forward(tmpQv);
      const vdir = tmpV.copy(this.vel).normalize();
      const len = 2 + this.speed * 0.06;
      const P = this.streakPos;
      for (let i = 0; i < P.length; i += 6) {
        const dx = P[i] - cam.x, dy = P[i + 1] - cam.y, dz = P[i + 2] - cam.z;
        const ahead = dx * fwd.x + dy * fwd.y + dz * fwd.z;
        if (ahead < -4 || dx * dx + dy * dy + dz * dz > 90 * 90) {
          const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 18, d = 30 + Math.random() * 50;
          const right = tmpV2.set(fwd.z, 0, -fwd.x).normalize();
          const up = new THREE.Vector3().crossVectors(right, fwd);
          P[i] = cam.x + fwd.x * d + right.x * Math.cos(a) * r + up.x * Math.sin(a) * r;
          P[i + 1] = cam.y + fwd.y * d + right.y * Math.cos(a) * r + up.y * Math.sin(a) * r;
          P[i + 2] = cam.z + fwd.z * d + right.z * Math.cos(a) * r + up.z * Math.sin(a) * r;
        }
        P[i + 3] = P[i] - vdir.x * len; P[i + 4] = P[i + 1] - vdir.y * len; P[i + 5] = P[i + 2] - vdir.z * len;
      }
      this.streaks.geometry.attributes.position.needsUpdate = true;
    }
    // clouds: mist on the lens and wisps whipping past
    const inCloud = this.world.cloudAt(this.camera.position);
    if (inCloud > 0.3 && this.mist < 0.3) sfx.cloudPuff();
    this.mist += (inCloud - this.mist) * (1 - Math.exp(-dt * (inCloud > this.mist ? 6 : 2.5)));
    const near = this.world.cloudAt(this.pos);
    if (near > 0.05 && this.speed > 8) {
      const fwd = this.forward(tmpQv);
      for (let i = 0; i < 3; i++) {
        tmpV.copy(this.camera.position).addScaledVector(fwd, 6 + Math.random() * 25).add(tmpV2.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 16));
        this.wisps.emit(tmpV, tmpV2.set(0, 0, 0), 1.2, new THREE.Color('#ffffff'), 5 + Math.random() * 5, 0, 0);
      }
    }
    // vapour cones
    for (let i = this.vapours.length - 1; i >= 0; i--) {
      const v = this.vapours[i]; v.t += dt;
      const u = v.t / 0.6;
      v.m.scale.setScalar(1 + u * 0.9);
      v.m.position.addScaledVector(this.vel, dt * 0.8);
      (v.m.material as THREE.ShaderMaterial).uniforms.k.value = Math.max(0, 1 - u) * 0.9;
      if (u >= 1) { v.m.removeFromParent(); v.m.geometry.dispose(); this.vapours.splice(i, 1); }
    }
    // heat shimmer behind the nozzles
    let hi = 0;
    for (const h of this.heat) h.w = 0;
    if (this.cam === 'chase' && on > 0.05) {
      const flames = this.suit.flames.filter((f) => f.visible);
      flames.sort((a, b) => b.scale.y - a.scale.y);
      for (const f of flames) {
        if (hi >= 4) break;
        f.localToWorld(tmpV.set(0, -0.45, 0));
        const dist = tmpV.distanceTo(this.camera.position);
        tmpV.project(this.camera);
        if (tmpV.z > 1 || Math.abs(tmpV.x) > 1.2 || Math.abs(tmpV.y) > 1.2) continue;
        this.heat[hi++].set(tmpV.x * 0.5 + 0.5, tmpV.y * 0.5 + 0.5, Math.min(0.14, 1.1 * sc / Math.max(1, dist)), on * (this.boosting ? 1.3 : 0.8));
      }
    }
    this.dust.update(dt); this.wisps.update(dt);
  }

  toggleCam() { this.cam = this.cam === 'chase' ? 'helmet' : 'chase'; this.suit.joints.head.visible = this.cam === 'chase'; }

  private updateCamera(dt: number) {
    const s = input.state;
    this.lookYaw += ((s.rx * 2.2) - this.lookYaw) * (1 - Math.exp(-dt * 5));
    this.lookPitch += ((s.ry * 0.8) - this.lookPitch) * (1 - Math.exp(-dt * 5));
    const cam = this.camera;
    const fwd = this.forward(new THREE.Vector3());
    const sc = this.scale;
    if (this.cam === 'helmet') {
      const head = this.suit.joints.head.getWorldPosition(new THREE.Vector3());
      cam.position.copy(head).addScaledVector(fwd, 0.25 * sc).add(new THREE.Vector3(0, 0.2 * sc, 0));
      const look = cam.position.clone().addScaledVector(fwd, 10);
      look.x += Math.sin(this.yaw + this.lookYaw) * 6 - Math.sin(this.yaw) * 6;
      look.z += Math.cos(this.yaw + this.lookYaw) * 6 - Math.cos(this.yaw) * 6;
      look.y += this.lookPitch * 6;
      cam.up.set(0, 1, 0).applyAxisAngle(fwd, -this.bank * 0.4);
      cam.lookAt(look);
    } else {
      const dist = (6.8 + this.speed01 * 1.2) * sc;
      const yaw = this.yaw + this.lookYaw;
      const h = (2.2 + (1 - this.tilt) * 0.8) * sc - this.pitch * 2 + this.lookPitch * 5;
      const want = tmpV.set(this.pos.x - Math.sin(yaw) * dist * Math.cos(this.pitch * 0.6), this.pos.y + h, this.pos.z - Math.cos(yaw) * dist * Math.cos(this.pitch * 0.6));
      const ground = Math.max(this.world.groundAt(want.x, want.z), 0) + 1.5;
      if (want.y < ground) want.y = ground;
      // carry the camera along with the suit's own movement so it never lags far behind at speed
      const moved = tmpQv.copy(this.pos).sub(this.camPrev);
      if (moved.lengthSq() < 400) { this.camPos.add(moved); this.camLook.add(moved); }
      this.camPos.lerp(want, 1 - Math.exp(-dt * 6));
      cam.position.copy(this.camPos);
      const look = tmpV2.copy(this.pos).addScaledVector(fwd, 4 * sc);
      this.camLook.lerp(look, 1 - Math.exp(-dt * 10));
      cam.up.set(0, 1, 0);
      cam.lookAt(this.camLook);
    }
    this.camPrev.copy(this.pos);
    if (this.shake > 0) {
      this.shake -= dt * 1.5;
      cam.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(this.shake * 0.35));
    }
    const fov = 62 + this.speed01 * 10 + (this.boosting ? 5 : 0);
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4));
    cam.updateProjectionMatrix();
  }

  dispose() {
    this.scene.remove(this.particles.points, this.trails.points, this.waves.group, this.shieldMesh, this.dust.points, this.wisps.points, this.glowLight, this.glowDisc, this.streaks);
    for (const v of this.vapours) v.m.removeFromParent();
    for (const s of this.shots) s.obj.removeFromParent();
    for (const b of this.beams) b.m.removeFromParent();
    this.mega?.removeFromParent(); this.megaGlow?.removeFromParent(); this.volley.length = 0;
    this.suit.joints.head.visible = true;
  }
}
