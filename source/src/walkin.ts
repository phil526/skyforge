import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbB64 from '../assets/models/q/ronnie.glb';
import atlasUrl from '../assets/tex/ronnie.jpg';
import jointsJson from '../assets/models/pilot_joints.json';
import { Suit, POSES, Pose, suitLook } from './suit';
import { World } from './world';
import { input } from './input';
import { sfx } from './audio';
import { Particles } from './fx';
import { gaitAt, GAIT_STRIDE, smooth01 } from './flight';

// ------------------------------------------------------------------ Ronnie, the pilot
// Version 28: one smooth skinned Blender model (tools/blender/ronnie.py, from the ChatGPT character sheet).
// The GLB is quantized, so its rest pose is read back through its own skeleton once, then each Kid rebinds the
// meshes to plain bones at the joints (identity rotations), which the pose code turns exactly as before.
const BONE_ORDER = Object.keys(jointsJson as Record<string, unknown>);
let kidParts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] | null = null;

function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export async function loadKidLibrary() {
  if (kidParts) return;
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(glbB64 as unknown as string), '');
  gltf.scene.updateMatrixWorld(true);
  kidParts = [];
  const atlas = await new THREE.TextureLoader().loadAsync(atlasUrl);
  atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4;
  const v = new THREE.Vector3();
  gltf.scene.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    sm.skeleton.update();
    const src = sm.geometry, n = src.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const remap = sm.skeleton.bones.map((b) => Math.max(0, BONE_ORDER.indexOf(b.name)));
    const nA = src.attributes.normal, iA = src.attributes.skinIndex, wA = src.attributes.skinWeight;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, i);
      sm.applyBoneTransform(i, v);
      v.applyMatrix4(sm.matrixWorld);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      v.fromBufferAttribute(nA as THREE.BufferAttribute, i).normalize();
      nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z;
      let tot = 0;
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = remap[iA.getComponent(i, k)]; sw[i * 4 + k] = wA.getComponent(i, k); tot += sw[i * 4 + k]; }
      for (let k = 0; k < 4; k++) sw[i * 4 + k] /= tot || 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (src.attributes.uv) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = src.attributes.uv.getX(i); uv[i * 2 + 1] = src.attributes.uv.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (src.index) g.setIndex(src.index.clone());
    g.computeBoundingSphere();
    const mat = sm.material as THREE.MeshStandardMaterial;
    if (src.attributes.uv) { mat.map = atlas; mat.color.set(0xffffff); mat.needsUpdate = true; }
    kidParts!.push({ geo: g, mat });
  });
}

export const KID_LEG = 0.74;        // Ronnie's legs are 0.74 of the suit's, so his stride is too
export const KID_WALK = 1.7, KID_RUN = 3.9;

/** Ronnie on foot: the same joint layout as the suit (smaller), posed with the same walk cycle */
export class Kid {
  root = new THREE.Group();
  joints: Record<string, THREE.Object3D> = {};
  private blend: Record<string, THREE.Euler> = {};
  private pose: Pose = POSES.stand;
  private rate = 10;
  ph = 0; amp = 0; run = 0;

  constructor() {
    const J = jointsJson as Record<string, { pos: number[]; parent: string | null }>;
    for (const name of Object.keys(J)) { const g = new THREE.Bone(); g.name = name; this.joints[name] = g; this.blend[name] = new THREE.Euler(); }
    for (const [name, j] of Object.entries(J)) {
      const g = this.joints[name];
      const p = new THREE.Vector3().fromArray(j.pos);
      if (j.parent) { g.position.copy(p.sub(new THREE.Vector3().fromArray(J[j.parent].pos))); this.joints[j.parent].add(g); }
      else { g.position.copy(p); this.root.add(g); }
    }
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(BONE_ORDER.map((n) => this.joints[n] as THREE.Bone));
    for (const { geo, mat } of kidParts || []) {
      const m = new THREE.SkinnedMesh(geo, mat);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      this.root.add(m);
      m.bind(skel, new THREE.Matrix4());
    }
  }

  setPose(p: Pose, rate = 10) { this.pose = p; this.rate = rate; }

  /** walk cycle from the suit's gait keys (amp 0..1, run 0..1) */
  gaitPose(): Pose {
    const A = this.amp, R = this.run;
    if (A < 0.02) return KID_STAND;
    const uL = ((this.ph % 1) + 1) % 1, uR = (uL + 0.5) % 1;
    const gl = gaitAt(uL, R), gr = gaitAt(uR, R);
    const leg = (g: number[], side: number) => {
      const hip = g[0] * A, knee = 0.06 + g[1] * A, foot = g[2] * A;
      return { thigh: { x: -hip, z: side * 0.03 }, shin: { x: knee }, foot: { x: foot + hip - knee } };
    };
    const L = leg(gl, 1), Rr = leg(gr, -1);
    const c = Math.cos(uL * Math.PI * 2), sway = Math.sin(uL * Math.PI * 2);
    const arm = (0.45 + 0.45 * R) * A, lean = 0.04 * A + 0.22 * R;
    return {
      pelvis: { y: -0.12 * A * c, z: 0.03 * A * sway },
      torso: { x: lean, y: 0.18 * A * c, z: -0.03 * A * sway },
      head: { x: -lean * 0.7, y: -0.08 * A * c },
      thigh_L: L.thigh, shin_L: L.shin, foot_L: L.foot, thigh_R: Rr.thigh, shin_R: Rr.shin, foot_R: Rr.foot,
      upperarm_L: { x: arm * c, z: 0.1 }, upperarm_R: { x: -arm * c, z: -0.1 },
      forearm_L: { x: -0.3 - 1.0 * R - 0.35 * A * Math.max(0, -c) }, forearm_R: { x: -0.3 - 1.0 * R - 0.35 * A * Math.max(0, c) },
    };
  }

  /** the root drops a little at mid-stance and hops when running */
  bob() { const f = ((this.ph * 2) % 1 + 1) % 1; return -Math.abs(Math.sin(f * Math.PI)) * 0.025 * this.amp + this.run * this.amp * (f > 0.68 ? Math.sin(Math.PI * (f - 0.68) / 0.32) : 0) * 0.06; }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * this.rate);
    for (const [name, j] of Object.entries(this.joints)) {
      const t = this.pose[name] || {}, e = this.blend[name];
      e.x += ((t.x || 0) - e.x) * k; e.y += ((t.y || 0) - e.y) * k; e.z += ((t.z || 0) - e.z) * k;
      j.rotation.copy(e);
    }
  }
}
export const KID_STAND: Pose = { upperarm_L: { z: 0.1 }, upperarm_R: { z: -0.1 }, forearm_L: { x: -0.2 }, forearm_R: { x: -0.2 }, thigh_L: { z: 0.03 }, thigh_R: { z: -0.03 } };
/** a little wave at the suit as Ronnie walks up */
const KID_THUMBS: Pose = { ...KID_STAND, upperarm_R: { x: -1.2, z: -0.3 }, forearm_R: { x: -1.1 }, head: { x: -0.15 } };

// ------------------------------------------------------------------ the walk-in start
/** the suit stands open on the apron; Ronnie walks up behind it, steps in, the plates close, the visor lights */
interface Plate { o: THREE.Object3D; base: THREE.Vector3; baseR: THREE.Euler; off: THREE.Vector3; rot: THREE.Vector3; delay: number }
const SUIT_READY: Pose = {
  ...POSES.stand,
  upperarm_L: { x: -0.05, z: 0.32 }, upperarm_R: { x: -0.05, z: -0.32 }, forearm_L: { x: -0.3 }, forearm_R: { x: -0.3 },
  thigh_L: { z: 0.1 }, thigh_R: { z: -0.1 }, torso: { x: -0.04 }, head: { x: 0.08 },
};
const SUIT_FLEX: Pose = {
  ...POSES.stand,
  upperarm_L: { x: -0.25, z: 0.5 }, upperarm_R: { x: -0.25, z: -0.5 }, forearm_L: { x: -1.5 }, forearm_R: { x: -1.5 },
  torso: { x: -0.08 }, head: { x: -0.12, y: 0.25 },
};

export class WalkIn {
  kid = new Kid();
  phase: 'open' | 'walk' | 'enter' | 'close' | 'ready' | 'done' = 'walk';
  /** where the suit stands (its feet) and the way it faces */
  suitAt: THREE.Vector3;
  yaw: number;
  t = 0;
  hint = 'Walk to your suit!';
  private kidPos: THREE.Vector3;
  private kidYaw: number;
  private camYaw: number;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private plates: Plate[] = [];
  private open = 1;
  private steam: Particles;
  private pad: THREE.Group; private padMat: THREE.MeshBasicMaterial;
  private arrow: THREE.Mesh;
  private enterFrom = new THREE.Vector3(); private enterYaw = 0;
  private idleT = 0; private waved = false; private steamT = 0;
  private clanked = 0; private visorDone = false;
  shake = 0;

  /** `at` (Version 26, the lair): Ronnie is already behind the suit; it opens up and he climbs straight in */
  constructor(private scene: THREE.Scene, private suit: Suit, private world: World, private cam: THREE.PerspectiveCamera, private scale: number,
    at?: { suit: THREE.Vector3; kid: THREE.Vector3; yaw: number; kidYaw: number; camPos: THREE.Vector3; camLook: THREE.Vector3 }) {
    this.yaw = world.launchDir;
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const door = world.hangarDoor;
    this.suitAt = new THREE.Vector3(door.x, 0, door.z).addScaledVector(fwd, 9);
    this.kidPos = new THREE.Vector3(door.x, 0, door.z).addScaledVector(fwd, -1.5);
    // realistic look: the suit waits a little way down a jungle trail and Ronnie walks along it (like the clip)
    if (suitLook.real) {
      const tr = world.trail;
      this.yaw = tr.yaw; this.suitAt.copy(tr.suit); this.kidPos.copy(tr.start);
    }
    this.suitAt.y = Math.max(0, world.groundAt(this.suitAt.x, this.suitAt.z));
    this.kidPos.y = Math.max(0, world.groundAt(this.kidPos.x, this.kidPos.z));
    this.kidYaw = this.yaw; this.camYaw = this.yaw;
    if (at) { this.yaw = at.yaw; this.suitAt.copy(at.suit); this.kidPos.copy(at.kid); this.kidYaw = at.kidYaw; this.camYaw = at.yaw; }
    scene.add(this.kid.root);
    this.steam = new Particles(260, false);
    scene.add(this.steam.points);
    // the suit, standing open
    suit.root.position.copy(this.suitAt);
    suit.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    suit.setPose(SUIT_READY, 30);
    suit.setFlames(0, false, 0, 0.016);
    suit.setGimbal(0, 0);
    for (let i = 0; i < 40; i++) suit.update(0.05);
    this.collectPlates();
    this.applyOpen(1);
    suit.visorOn.value = 0.08;
    // a glowing step-in pad behind the suit, and an arrow over it
    this.padMat = new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.pad = new THREE.Group();
    this.pad.add(new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), this.padMat));
    this.pad.add(new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, 40).rotateX(-Math.PI / 2), this.padMat));
    const ep0 = this.entryPoint();
    this.pad.position.set(ep0.x, this.suitAt.y + 0.03, ep0.z);
    scene.add(this.pad);
    const ag = new THREE.ConeGeometry(0.16, 0.34, 4).rotateX(Math.PI);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.95 }));
    scene.add(this.arrow);
    this.kid.root.position.copy(this.kidPos);
    this.kid.root.rotation.y = this.kidYaw;
    // camera starts behind Ronnie looking past him at the suit
    this.walkCamWant(this.camPos, this.camLook);
    if (at) {
      this.camPos.copy(at.camPos); this.camLook.copy(at.camLook);
      this.phase = 'open'; this.applyOpen(0); this.hint = 'Suiting up!';
      this.enterFrom.copy(this.kidPos); this.enterYaw = this.kidYaw;
    }
    cam.position.copy(this.camPos); cam.lookAt(this.camLook);
    sfx.hiss(0.6);
  }

  private fwd(out = new THREE.Vector3()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  /** the spot just behind the suit where Ronnie steps in */
  private entryPoint() { return this.suitAt.clone().addScaledVector(this.fwd(), -0.75 * this.scale); }

  private collectPlates() {
    const s = this.suit;
    const jointSet = new Set(Object.values(s.joints));
    const pack = new Set(s.getParts('pack'));
    const flames = new Set<THREE.Object3D>(s.flames);
    s.root.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(s.root.matrixWorld).invert();
    const box = new THREE.Box3(), c = new THREE.Vector3();
    for (const [name, j] of Object.entries(s.joints)) {
      for (const o of [...j.children]) {
        if (jointSet.has(o as THREE.Group) || flames.has(o) || o === s.muzzleObj || (o as THREE.Sprite).isSprite) continue;
        box.setFromObject(o);
        if (box.isEmpty()) continue;
        box.getCenter(c).applyMatrix4(inv);
        const off = new THREE.Vector3(), rot = new THREE.Vector3();
        const side = Math.abs(c.x) > 0.04 ? Math.sign(c.x) : 0;
        let delay = 0;
        // (no rotations: a plate's origin sits at the suit's feet, so turning it would swing it far away)
        if (pack.has(o)) { off.set(0, 0.12, -0.42); delay = 0.25; }
        else if (name === 'head') { off.set(0, 0.24, -0.06); delay = 0.32; }
        else if (name === 'torso') { off.set(side * 0.16, 0.03, c.z < -0.02 ? -0.3 : 0.1); delay = 0.12; }
        else if (name === 'pelvis') { off.set(side * 0.1, 0, -0.1); delay = 0.06; }
        else if (name.startsWith('upperarm') || name.startsWith('forearm')) { off.set(side * 0.14, 0.02, -0.1); delay = 0.08; }
        else if (name.startsWith('thigh') || name.startsWith('shin')) { off.set(side * 0.09, 0, -0.12); delay = 0; }
        else if (name.startsWith('wing')) { off.set(side * 0.08, 0.08, -0.22); delay = 0.25; }
        else continue;   // feet stay planted
        // the offsets are in suit space; plates hang from posed joints, so turn them into the joint's frame
        const jq = new THREE.Quaternion(); j.getWorldQuaternion(jq);
        const rq = new THREE.Quaternion(); s.root.getWorldQuaternion(rq);
        const local = off.clone().applyQuaternion(rq).applyQuaternion(jq.clone().invert());
        // the root is scaled, joint space is not: offsets are in suit units already
        this.plates.push({ o, base: o.position.clone(), baseR: o.rotation.clone(), off: local, rot, delay });
      }
    }
  }

  /** e = 1 fully open, 0 closed; each plate closes on its own little delay so it clamps in a ripple */
  private applyOpen(e: number) {
    for (const p of this.plates) {
      const k = Math.max(0, Math.min(1, e));
      p.o.position.copy(p.base).addScaledVector(p.off, k);
      p.o.rotation.set(p.baseR.x + p.rot.x * k, p.baseR.y + p.rot.y * k, p.baseR.z + p.rot.z * k);
    }
  }

  private closeAt(u: number) {
    // u 0..1 over the close: plates go in a ripple from the legs up to the helmet
    for (const p of this.plates) {
      const v = Math.max(0, Math.min(1, (u - p.delay) / 0.55));
      // ease in, then a hard clamp with a tiny overshoot
      const c1 = 1.70158 * 0.6, c3 = c1 + 1;
      const e = v <= 0 ? 0 : 1 + c3 * Math.pow(v - 1, 3) + c1 * Math.pow(v - 1, 2);
      const k = 1 - e;
      p.o.position.copy(p.base).addScaledVector(p.off, k);
      p.o.rotation.set(p.baseR.x + p.rot.x * k, p.baseR.y + p.rot.y * k, p.baseR.z + p.rot.z * k);
    }
  }

  private walkCamWant(pos: THREE.Vector3, look: THREE.Vector3) {
    const d = 3.3, h = 1.75;
    pos.set(this.kidPos.x - Math.sin(this.camYaw) * d, this.kidPos.y + h, this.kidPos.z - Math.cos(this.camYaw) * d);
    const g = Math.max(this.world.groundAt(pos.x, pos.z), 0) + 0.6;
    if (pos.y < g) pos.y = g;
    look.set(this.kidPos.x + Math.sin(this.camYaw) * 2.2, this.kidPos.y + 1.15, this.kidPos.z + Math.cos(this.camYaw) * 2.2);
  }

  /** the flight's chase camera spot behind the closed suit (the hand-over point) */
  chaseCam(pos: THREE.Vector3, look: THREE.Vector3) {
    const sc = this.scale, f = this.fwd();
    const mid = this.suitAt.clone().setY(this.suitAt.y + 1.05 * sc);
    pos.copy(mid).addScaledVector(f, -6.8 * sc).setY(mid.y + 3.0 * sc);
    look.copy(mid).addScaledVector(f, 4 * sc);
  }
  get suitMid() { return this.suitAt.clone().setY(this.suitAt.y + 1.05 * this.scale); }

  private puff(at: THREE.Vector3, n: number, spread = 1) {
    const col = new THREE.Color('#eef4f7');
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2.2 * spread, 0.6 + Math.random() * 1.4, (Math.random() - 0.5) * 2.2 * spread);
      this.steam.emit(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2)), v, 0.9 + Math.random() * 0.7, col, (0.5 + Math.random() * 0.5) * this.scale, 2.4, 0.4);
    }
  }
  private steamFromJoints(n: number) {
    const j = this.suit.joints;
    for (const name of ['torso', 'upperarm_L', 'upperarm_R', 'thigh_L', 'thigh_R', 'head', 'pelvis']) {
      if (!j[name]) continue;
      this.puff(j[name].getWorldPosition(new THREE.Vector3()).addScaledVector(this.fwd(), -0.2 * this.scale), n);
    }
  }

  skip() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.kid.root.visible = false;
    this.closeAt(2);
    this.suit.powerVisor();
  }

  update(dt: number) {
    this.t += dt;
    const s = input.state;
    const k = this.kid;
    const pulse = 0.55 + 0.45 * Math.sin(this.t * 5);
    this.padMat.opacity = this.phase === 'walk' ? 0.35 + 0.5 * pulse : Math.max(0, this.padMat.opacity - dt * 2);
    if (this.phase === 'open' && this.t < 0.02) this.padMat.opacity = 0;
    const ep = this.entryPoint();
    (this.arrow.material as THREE.MeshBasicMaterial).opacity = this.phase === 'walk' ? 0.95 : 0;
    this.arrow.visible = this.phase === 'walk';
    this.arrow.position.set(ep.x, this.suitAt.y + 1.0 + Math.sin(this.t * 3.2) * 0.12, ep.z);
    this.arrow.rotation.y += dt * 2.2;
    // idle steam from the open suit
    this.steamT -= dt;
    if (this.phase === 'walk' && this.steamT <= 0) {
      this.steamT = 0.5 + Math.random() * 0.6;
      const j = Object.values(this.suit.joints)[Math.floor(Math.random() * 6)];
      this.puff(j.getWorldPosition(new THREE.Vector3()), 2, 0.35);
    }

    if (this.phase === 'open') {
      // the plates swing out (the lair start), then he steps in
      const u = Math.min(1, this.t / 0.7);
      this.applyOpen(smooth01(u));
      k.amp = 0; k.setPose(KID_STAND, 10);
      this.closeCam(tmpA, tmpB);
      const w = 1 - Math.exp(-dt * 2.6);
      this.camPos.lerp(tmpA, w); this.camLook.lerp(tmpB, w);
      if (u >= 1) { this.phase = 'enter'; this.t = 0; sfx.servo(0.6, true); }
    } else if (this.phase === 'walk') {
      // the stick walks Ronnie around, relative to the camera; BOOST runs
      let mx = s.lx, my = s.ly;
      const mag = Math.min(1, Math.hypot(mx, my));
      if (mag < 0.15) { mx = 0; my = 0; }
      const cf = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const cr = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
      const dir = cf.multiplyScalar(my).addScaledVector(cr, mx);
      const run = s.boost ? 1 : 0;
      const speed = mag < 0.15 ? 0 : (run ? KID_RUN : KID_WALK) * Math.min(1, mag * 1.2);
      if (speed > 0) {
        const want = Math.atan2(dir.x, dir.z);
        let d = want - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.kidYaw += d * (1 - Math.exp(-dt * 9));
        const nx = this.kidPos.x + dir.x / (dir.length() || 1) * speed * dt, nz = this.kidPos.z + dir.z / (dir.length() || 1) * speed * dt;
        if (this.world.groundAt(nx, nz) > 0.3) { this.kidPos.x = nx; this.kidPos.z = nz; }
        this.idleT = 0;
      } else this.idleT += dt;
      // keep out of the suit itself except through the pad, and off the sea
      const toSuit = this.kidPos.clone().sub(this.suitAt).setY(0);
      if (toSuit.length() < 0.9 * this.scale) this.kidPos.copy(this.suitAt).add(toSuit.setLength(0.9 * this.scale)).setY(this.kidPos.y);
      const gy = this.world.groundAt(this.kidPos.x, this.kidPos.z);
      this.kidPos.y = Math.max(0, gy);
      // gait
      const v = speed;
      const ampT = smooth01(v / 0.6) * (0.5 + 0.5 * Math.min(1, v / KID_WALK));
      k.amp += (ampT - k.amp) * (1 - Math.exp(-dt * 8));
      const runT = Math.max(0, Math.min(1, (v - KID_WALK) / (KID_RUN - KID_WALK) * 1.4));
      k.run += (runT - k.run) * (1 - Math.exp(-dt * 6));
      const stride = (GAIT_STRIDE.walk + (GAIT_STRIDE.run - GAIT_STRIDE.walk) * k.run) * KID_LEG * Math.max(0.35, k.amp);
      const prev = k.ph;
      k.ph += dt * (v / stride);
      if (v > 0.3 && Math.floor(prev * 2) !== Math.floor(k.ph * 2)) sfx.step(0.35 + 0.2 * k.run);
      // a thumbs-up at the suit the first time he stops close to it
      const near = this.kidPos.distanceTo(this.suitAt) < 4.5;
      k.setPose(!this.waved && near && this.idleT > 0.4 && this.idleT < 1.8 ? KID_THUMBS : k.gaitPose(), 14);
      if (near && this.idleT > 1.8) this.waved = true;
      // camera swings round behind him as he walks; the right stick turns it too
      if (speed > 0.2) { let d = this.kidYaw - this.camYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.camYaw += d * (1 - Math.exp(-dt * 1.6)); }
      this.camYaw -= s.rx * dt * 2.2;
      this.walkCamWant(tmpA, tmpB);
      this.camPos.lerp(tmpA, 1 - Math.exp(-dt * 5));
      this.camLook.lerp(tmpB, 1 - Math.exp(-dt * 7));
      // stepping onto the pad starts the suit-up
      if (this.kidPos.clone().setY(0).distanceTo(ep.clone().setY(0)) < 0.55 * Math.max(1, this.scale)) {
        this.phase = 'enter'; this.t = 0;
        this.enterFrom.copy(this.kidPos); this.enterYaw = this.kidYaw;
        sfx.servo(0.6, true);
        this.hint = 'Suiting up!';
      }
      // a nudge if he's been standing still for a while
      if (this.phase === 'walk') this.hint = this.idleT > 6 ? 'Walk to the glowing ring behind your suit!' : 'Walk to your suit!';
    } else if (this.phase === 'enter') {
      // he lines up with the suit's back and steps up into it
      const u = Math.min(1, this.t / 1.1);
      const e = smooth01(u);
      const target = ep.clone().lerp(this.suitAt, 0.85);
      this.kidPos.lerpVectors(this.enterFrom, target, e);
      this.kidPos.y = this.suitAt.y + Math.sin(Math.min(1, u * 1.4) * Math.PI) * 0.08;
      let d = this.yaw - this.enterYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.kidYaw = this.enterYaw + d * smooth01(u * 1.6);
      k.amp = 0.6 * (1 - e * 0.6); k.run = 0; k.ph += dt * 1.6;
      k.setPose(u < 0.75 ? k.gaitPose() : SUIT_READY_KID, 12);
      if (Math.floor((k.ph - dt * 1.6) * 2) !== Math.floor(k.ph * 2) && u < 0.8) sfx.step(0.4);
      // camera slides round to a three-quarter view from behind and to the side
      this.closeCam(tmpA, tmpB);
      const w = 1 - Math.exp(-dt * 2.6);
      this.camPos.lerp(tmpA, w); this.camLook.lerp(tmpB, w);
      if (u >= 1) { this.phase = 'close'; this.t = 0; sfx.servo(0.9, false); sfx.hiss(0.5); }
    } else if (this.phase === 'close') {
      const u = this.t / 1.25;
      this.closeAt(u);
      this.closeCam(tmpA, tmpB);
      const w = 1 - Math.exp(-dt * 3);
      this.camPos.lerp(tmpA, w); this.camLook.lerp(tmpB, w);
      if (u > 0.5) k.root.visible = false;
      // clank as each group of plates clamps home: legs, arms and body, then the helmet
      const hits = [0.5, 0.72, 0.95];
      while (this.clanked < hits.length && u >= hits[this.clanked]) {
        const i = this.clanked++;
        sfx.clamp(); sfx.clunk(0.7 + i * 0.12);
        this.shake = Math.max(this.shake, 0.18 + i * 0.08);
        this.steamFromJoints(i === 2 ? 5 : 3);
      }
      if (u >= 1.05 && !this.visorDone) {
        this.visorDone = true;
        this.suit.powerVisor(); sfx.powerHum(1.0); sfx.hiss(0.7);
        this.puff(this.suit.joints.head.getWorldPosition(new THREE.Vector3()), 10, 0.7);
      }
      if (u >= 1.3) { this.phase = 'ready'; this.t = 0; this.suit.setPose(SUIT_FLEX, 10); sfx.servo(0.5, true); }
    } else if (this.phase === 'ready') {
      // a quick flex of the fists, then into the flight's chase camera
      if (this.t > 0.7) this.suit.setPose(POSES.stand, 8);
      this.chaseCam(tmpA, tmpB);
      const w = 1 - Math.exp(-dt * 2.4);
      this.camPos.lerp(tmpA, w); this.camLook.lerp(tmpB, w);
      if (this.t > 1.5) this.phase = 'done';
    }

    k.root.position.copy(this.kidPos);
    k.root.position.y += this.phase === 'walk' ? k.bob() : 0;
    k.root.rotation.y = this.kidYaw;
    k.update(dt);
    this.suit.setFlames(0, false, this.t, dt);
    this.suit.update(dt);
    this.steam.update(dt);
    // camera
    this.cam.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 1.2); this.cam.position.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake * 0.25)); }
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(this.camLook);
    this.cam.fov += (55 - this.cam.fov) * (1 - Math.exp(-dt * 3));
    this.cam.updateProjectionMatrix();
  }

  private closeCam(pos: THREE.Vector3, look: THREE.Vector3) {
    const f = this.fwd(), r = new THREE.Vector3(-f.z, 0, f.x);
    const sc = this.scale;
    pos.copy(this.suitAt).addScaledVector(f, -3.4 * sc).addScaledVector(r, 2.3 * sc).setY(this.suitAt.y + 2.0 * sc);
    look.copy(this.suitAt).setY(this.suitAt.y + 1.25 * sc);
  }

  get camPosition() { return this.camPos; }
  get camTarget() { return this.camLook; }
  get kidPosition() { return this.kidPos; }

  dispose() {
    this.kid.root.removeFromParent();
    this.steam.points.removeFromParent();
    this.pad.removeFromParent(); this.arrow.removeFromParent();
    // make sure every plate is home
    for (const p of this.plates) { p.o.position.copy(p.base); p.o.rotation.copy(p.baseR); }
  }
}
const SUIT_READY_KID: Pose = { ...KID_STAND, upperarm_L: { z: 0.3 }, upperarm_R: { z: -0.3 } };
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
