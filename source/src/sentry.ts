import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dequantize } from './gltfq';
import glbB64 from '../assets/models/q/sentry.glb';
import ruinsB64 from '../assets/models/q/ruins.glb';
import { suitLook } from './suit';
import { Pilot, Target } from './flight';
import { World, terrainHeight } from './world';
import { sfx } from './audio';

// Sentry drones (Blender model: tools/blender/sentry.py). Robots only: they fire slow glowing bolts that the
// suit's SHIELD blocks and bounces back. A hit never ends the flight: it knocks the suit and drains boost.

let model: THREE.Object3D | null = null;
function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
export async function loadSentryModel() {
  if (model) return;
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(glbB64 as unknown as string), '');
  dequantize(gltf.scene);
  model = gltf.scene;
  const rg = await new GLTFLoader().parseAsync(b64ToBuf(ruinsB64 as unknown as string), '');
  dequantize(rg.scene);
  rg.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !ruinsGeo) ruinsGeo = (o as THREE.Mesh).geometry; });
}
export function sentryModel() { return model; }
/** Version 18: old stone ruins (Blender, tools/blender/ruins.py) the nests guard in the realistic jungle */
export let ruinsGeo: THREE.BufferGeometry | null = null;

/** where the four sentry nests hover (x, z); height comes from the ground below */
export const NESTS: [number, number][] = [[170, 140], [-330, 330], [330, 380], [640, 40]];
const PER_NEST = 3;
const ALERT = 115, FIRE_RANGE = 85, BOLT_SPEED = 38;

interface Sentry {
  t: Target; obj: THREE.Group; home: THREE.Vector3; vel: THREE.Vector3;
  rotors: THREE.Object3D[]; eye: THREE.MeshStandardMaterial;
  alert: boolean; ang: number; dir: number; rad: number; hgt: number;
  fireCd: number; burst: number; burstCd: number; seed: number; nest: number;
}
interface Bolt { m: THREE.Mesh; vel: THREE.Vector3; life: number; back: boolean }

const BOLT_GEO = new THREE.CapsuleGeometry(0.16, 1.3, 4, 8).rotateX(Math.PI / 2);
const BOLT_GLOW_GEO = new THREE.CapsuleGeometry(0.42, 1.6, 4, 8).rotateX(Math.PI / 2);
// realistic look (like the clip): short orange plasma blobs with a soft glow round them
const BOLT_GEO_R = new THREE.SphereGeometry(0.2, 12, 8).scale(1, 1, 2.2);
let haloTex: THREE.Texture | null = null;
function halo() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (haloTex = new THREE.CanvasTexture(c));
}

/** Version 26: the Holo Deck uses the same drones as holograms, in a closed room, tuned by the level */
export interface SentryOpts {
  homes: THREE.Vector3[];
  floor: number;
  box: { min: THREE.Vector3; max: THREE.Vector3 };
  /** stand-off distance from the suit */
  rad: [number, number];
  burst: number; gap: number; boltSpeed: number; health: number; speed: number;
  skin: THREE.Material;
}

export class Sentries {
  targets: Target[] = [];
  list: Sentry[] = [];
  group = new THREE.Group();
  private bolts: Bolt[] = [];
  private coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.5, 0.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  private glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.18, 0.08), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  private haloMat = new THREE.SpriteMaterial({ map: halo(), color: new THREE.Color(2.2, 0.75, 0.2), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  private haloBack = new THREE.SpriteMaterial({ map: halo(), color: new THREE.Color(0.4, 1.6, 2.4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  private backCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.2, 2.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  private backGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.2, 1.6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  /** how many bolts the shield stopped, how many hit the suit (for the results and the challenges) */
  blocks = 0; hits = 0; bounced = 0;
  private warnCd = 0;
  onHurt: (() => void) | null = null;
  /** orange rings on the ground under each sentry (like the enemy markers in a shooter), one instanced mesh */
  private rings: THREE.InstancedMesh | null = null;
  private ringM = new THREE.Matrix4(); private ringQ = new THREE.Quaternion(); private ringS = new THREE.Vector3(); private ringP = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private world: World, private pilot: Pilot, private o?: SentryOpts) {
    scene.add(this.group);
    if (o) o.homes.forEach((h, i) => this.add(h.clone(), i));
    else NESTS.forEach(([x, z], n) => {
      const gy = Math.max(terrainHeight(x, z), 0);
      for (let i = 0; i < PER_NEST; i++) {
        const a = (i / PER_NEST) * Math.PI * 2 + n;
        const home = new THREE.Vector3(x + Math.cos(a) * 9, gy + (suitLook.real ? 6 + i * 2.5 : 16 + i * 3), z + Math.sin(a) * 9);
        this.add(home, n);
      }
    });
    void this.world;
    const rg = new THREE.RingGeometry(0.78, 1, 40).rotateX(-Math.PI / 2);
    const rm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.55, 0.12), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.rings = new THREE.InstancedMesh(rg, rm, this.list.length);
    this.rings.frustumCulled = false;
    this.group.add(this.rings);
  }

  private add(home: THREE.Vector3, nest: number) {
    const obj = (model ? model.clone(true) : new THREE.Group()) as THREE.Group;
    obj.scale.setScalar(1.5);
    const rotors: THREE.Object3D[] = [];
    let eye: THREE.MeshStandardMaterial | null = null;
    obj.traverse((o) => {
      if (o.name.startsWith('sentry_rotor')) rotors.push(o);
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      if (o.name.startsWith('sentry_eye')) {
        eye = (m.material as THREE.MeshStandardMaterial).clone();
        eye.emissive.set('#ff2a10'); eye.emissiveIntensity = 1.5;
        m.material = eye;
      }
    });
    obj.position.copy(home);
    this.group.add(obj);
    const s: Sentry = {
      t: null as unknown as Target, obj, home, vel: new THREE.Vector3(), rotors, eye: eye || new THREE.MeshStandardMaterial(),
      alert: false, ang: Math.random() * Math.PI * 2, dir: Math.random() < 0.5 ? 1 : -1, rad: 24 + Math.random() * 12, hgt: 3 + Math.random() * 7,
      fireCd: 1.5 + Math.random() * 2.5, burst: 0, burstCd: 0, seed: Math.random() * 10, nest,
    };
    s.t = { kind: 'drone', obj, radius: 1.7, alive: true, color: new THREE.Color('#ff3a1a'), hp: 2, sentry: true, health: 560, maxHealth: 560 };
    if (this.o) {
      const O = this.o;
      s.t.health = s.t.maxHealth = O.health; s.t.color = new THREE.Color('#40f2ff');
      s.alert = true; s.rad = O.rad[0] + Math.random() * (O.rad[1] - O.rad[0]); s.hgt = 1 + Math.random() * 6;
      obj.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && !c.name.startsWith('sentry_eye')) { m.material = O.skin; m.castShadow = false; } });
    }
    this.list.push(s); this.targets.push(s.t);
  }

  get alive() { return this.list.filter((s) => s.t.alive).length; }

  update(dt: number, time: number) {
    const p = this.pilot;
    this.warnCd -= dt;
    let anyAlert = false;
    for (const s of this.list) {
      if (!s.t.alive) { s.obj.visible = false; continue; }
      const o = s.obj;
      const toP = p.pos.clone().sub(o.position);
      const d = toP.length();
      if (!s.alert && d < ALERT && !this.o) {
        s.alert = true;
        // the whole nest wakes up together
        for (const q of this.list) if (q.nest === s.nest) q.alert = true;
        if (this.warnCd <= 0) { this.warnCd = 6; sfx.alarm(2); }
      }
      if (s.alert && d > ALERT * 1.9 && !this.o) s.alert = false;
      anyAlert = anyAlert || s.alert;
      // where it wants to be: circling the suit at a stand-off distance, or bobbing at home
      let want: THREE.Vector3;
      if (s.alert) {
        s.ang += s.dir * dt * (0.35 + 0.15 * Math.sin(time * 0.7 + s.seed));
        if (Math.random() < dt * 0.15) s.dir *= -1;
        want = new THREE.Vector3(p.pos.x + Math.cos(s.ang) * s.rad, p.pos.y + s.hgt, p.pos.z + Math.sin(s.ang) * s.rad);
        const g = this.o ? this.o.floor + 3 : Math.max(terrainHeight(want.x, want.z), 0) + 6;
        if (want.y < g) want.y = g;
        if (this.o) { const B = this.o.box; want.x = THREE.MathUtils.clamp(want.x, B.min.x + 4, B.max.x - 4); want.z = THREE.MathUtils.clamp(want.z, B.min.z + 4, B.max.z - 4); want.y = Math.min(want.y, B.max.y - 4); }
      } else {
        want = s.home.clone().add(new THREE.Vector3(Math.sin(time * 0.6 + s.seed) * 3, Math.sin(time * 1.3 + s.seed) * 1.2, Math.cos(time * 0.5 + s.seed) * 3));
      }
      const steer = want.sub(o.position).multiplyScalar(s.alert ? 1.1 : 0.8);
      const top = this.o ? this.o.speed : 26;
      if (steer.length() > (s.alert ? top : 8)) steer.setLength(s.alert ? top : 8);
      s.vel.lerp(steer, 1 - Math.exp(-dt * 2.2));
      o.position.addScaledVector(s.vel, dt);
      // face the suit when alert (tilting into its movement), otherwise slowly scan around
      const look = s.alert ? Math.atan2(toP.x, toP.z) : time * 0.4 + s.seed;
      let dy = look - o.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      o.rotation.y += dy * (1 - Math.exp(-dt * 4));
      const lv = s.vel.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -o.rotation.y);
      o.rotation.x = THREE.MathUtils.clamp(lv.z * 0.025, -0.35, 0.35);
      o.rotation.z = THREE.MathUtils.clamp(-lv.x * 0.025, -0.35, 0.35);
      for (const r of s.rotors) r.rotation.y += dt * 40;
      s.eye.emissiveIntensity = s.alert ? 2.2 + Math.sin(time * 9 + s.seed) * 0.8 : 0.8;
      // shooting: short bursts of three bolts, then a pause
      if (s.alert && d < FIRE_RANGE) {
        s.fireCd -= dt;
        if (s.fireCd <= 0 && s.burst === 0) { s.burst = this.o ? this.o.burst : 3; s.burstCd = 0; sfx.at('zap', o.position, { vol: 0.3, ref: 20, max: 200 }); }
        if (s.burst > 0) {
          s.burstCd -= dt;
          if (s.burstCd <= 0) { this.fire(s, d); s.burst--; s.burstCd = 0.2; if (s.burst === 0) s.fireCd = this.o ? this.o.gap * (0.8 + Math.random() * 0.5) : 2.8 + Math.random() * 1.8; }
        }
      }
    }
    void anyAlert;
    // ground rings: follow each sentry over the ground, pulse gently, gone once it is knocked out
    if (this.rings) {
      this.list.forEach((s, i) => {
        const o = s.obj.position;
        const gy = (this.o ? this.o.floor : Math.max(terrainHeight(o.x, o.z), 0)) + 0.15;
        const h = o.y - gy;
        const r = s.t.alive && h < 70 ? 2.6 * (1 + Math.sin(time * 4 + s.seed) * 0.06) * (s.alert ? 1.15 : 1) : 0.0001;
        this.ringP.set(o.x, gy, o.z); this.ringS.set(r, 1, r);
        this.ringM.compose(this.ringP, this.ringQ, this.ringS);
        this.rings!.setMatrixAt(i, this.ringM);
      });
      this.rings.instanceMatrix.needsUpdate = true;
    }
    this.updateBolts(dt);
  }

  private fire(s: Sentry, d: number) {
    const p = this.pilot;
    const from = s.obj.localToWorld(new THREE.Vector3(0, -0.24, 0.66));
    // aim a little ahead of the suit, with a touch of spread so they can be dodged
    const BS = this.o ? this.o.boltSpeed : BOLT_SPEED;
    const lead = p.vel.clone().multiplyScalar((d / BS) * 0.55);
    const aim = p.pos.clone().add(lead).add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2));
    const vel = aim.sub(from).setLength(BS);
    const real = suitLook.real;
    const m = new THREE.Mesh(real ? BOLT_GEO_R : BOLT_GEO, this.coreMat);
    if (real) {
      const sp = new THREE.Sprite(this.haloMat); sp.scale.setScalar(2.4); m.add(sp);
    } else m.add(new THREE.Mesh(BOLT_GLOW_GEO, this.glowMat));
    m.position.copy(from);
    m.lookAt(from.clone().add(vel));
    this.scene.add(m);
    this.bolts.push({ m, vel, life: 3.2, back: false });
    p.wfx.flash(from, '#ff6a3a', 1.6, 0.08, 0.9);
    sfx.pew(0);
  }

  private updateBolts(dt: number) {
    const p = this.pilot;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      const prev = b.m.position.clone();
      b.m.position.addScaledVector(b.vel, dt);
      let dead = b.life <= 0 || b.m.position.y < (this.o ? this.o.floor : Math.max(terrainHeight(b.m.position.x, b.m.position.z), 0));
      if (this.o && !dead) { const B = this.o.box, q = b.m.position; dead = q.x < B.min.x || q.x > B.max.x || q.z < B.min.z || q.z > B.max.z || q.y > B.max.y; }
      if (!dead && !b.back) {
        // the shield catches it and bounces it back where it came from
        const n = p.shieldBlock(prev, b.m.position);
        if (n) {
          this.blocks++;
          b.back = true; b.life = 2.5;
          const v = b.vel.clone();
          b.vel.copy(v.sub(n.clone().multiplyScalar(2 * v.dot(n)))).multiplyScalar(1.4);
          // steer the bounce at the nearest sentry in front of the shield, so bouncing bolts back is worth it
          let best: Sentry | null = null, bd = 90;
          for (const s of this.list) {
            if (!s.t.alive) continue;
            const to = s.obj.position.clone().sub(b.m.position);
            const dd = to.length();
            if (dd < bd && to.normalize().dot(b.vel.clone().normalize()) > 0.3) { bd = dd; best = s; }
          }
          if (best) b.vel.copy(best.obj.position.clone().sub(b.m.position).setLength(b.vel.length()));
          b.m.material = this.backCore; { const ch = b.m.children[0]; if ((ch as THREE.Sprite).isSprite) (ch as THREE.Sprite).material = this.haloBack; else (ch as THREE.Mesh).material = this.backGlow; }
          b.m.lookAt(b.m.position.clone().add(b.vel));
        } else if (b.m.position.distanceTo(p.pos) < 1.25 * p.scale) {
          this.hits++; p.hurt(b.vel); this.onHurt?.();
          dead = true;
        }
      }
      if (!dead && b.back) {
        for (const s of this.list) {
          if (!s.t.alive || s.obj.position.distanceTo(b.m.position) > 2.4) continue;
          this.bounced++;
          s.t.hp = 1; p.hit(s.t, 9999);
          dead = true; break;
        }
      }
      if (dead) {
        p.wfx.sparks.burst(b.m.position, 6, 8, new THREE.Color(b.back ? '#7ff6ff' : '#ff6a3a'), 0.3, 0.3, 4);
        b.m.removeFromParent(); this.bolts.splice(i, 1);
      }
    }
  }

  /** map markers: red dots for the sentries still flying */
  markers(out: { p: THREE.Vector3; c: string }[]) {
    for (const s of this.list) if (s.t.alive) out.push({ p: s.obj.position, c: '#ff3a1a' });
  }

  dispose() {
    for (const b of this.bolts) b.m.removeFromParent();
    this.bolts.length = 0;
    this.group.removeFromParent();
  }
}
