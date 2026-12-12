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
// Version 29, after the reference clip: the suit stands closed on the trail. When Ronnie reaches the ring behind it,
// the back opens in stages (the two back shells lift and spread, the back of the body, arms and legs swing open like
// doors, the helmet's back tips up, the boot heels drop), he walks up behind it and steps up into it, then the plates
// close one by one from the boots to the helmet, the visor lights, and the suit drops into a ready-for-take-off crouch.
//
// The suit's parts are single shells, so the opening is made here: each shell's triangles are sorted into front and
// back halves (back halves split left and right), the halves are drawn as their own meshes, and each back half hangs
// from a hinge. A dark lining is drawn on the inside of the inner body so the open suit looks hollow, not see-through.
type PanelKind = 'door' | 'hatch' | 'heel' | 'pack';
interface Panel {
  g: THREE.Group; seg: string; kind: PanelKind; side: number;
  pivotJ: THREE.Vector3; base: THREE.Quaternion; openQ: THREE.Quaternion; pop: THREE.Vector3;
  open: [number, number]; close: [number, number]; k: number;
}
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
/** knees bent, fists back, eyes up: ready for take-off (the root drops READY_DROP so the boots stay on the ground) */
const SUIT_LAUNCH: Pose = {
  ...POSES.stand,
  thigh_L: { x: -0.45, z: 0.12 }, thigh_R: { x: -0.45, z: -0.12 }, shin_L: { x: 0.8 }, shin_R: { x: 0.8 }, foot_L: { x: -0.35 }, foot_R: { x: -0.35 },
  torso: { x: 0.2 }, head: { x: -0.3 }, upperarm_L: { x: 0.35, z: 0.42 }, upperarm_R: { x: 0.35, z: -0.42 }, forearm_L: { x: -0.7 }, forearm_R: { x: -0.7 },
};
const READY_DROP = 0.065;
/** how high Ronnie stands inside the suit (on its foot plates), so his head sits in the suit's neck */
const KID_LIFT = 0.1;
// Ronnie's poses for the climb in
const KID_LOOKUP: Pose = { ...KID_STAND, head: { x: -0.45 }, torso: { x: -0.06 } };
// his legs spread to line up with the suit's (its feet are wider apart than his), so they go down inside its legs
const KID_IN_LEGS: Pose = { thigh_L: { z: 0.2 }, thigh_R: { z: -0.2 }, foot_L: { z: -0.2 }, foot_R: { z: 0.2 } };
const KID_STEP_R: Pose = { ...KID_STAND, thigh_L: { z: 0.12 }, foot_L: { z: -0.12 }, thigh_R: { x: -0.62, z: -0.2 }, shin_R: { x: 0.95 }, foot_R: { x: -0.3, z: 0.2 }, torso: { x: 0.12 }, upperarm_L: { x: -0.3, z: 0.25 }, upperarm_R: { x: 0.3, z: -0.25 }, head: { x: -0.1 } };
const KID_STEP_L: Pose = { ...KID_STAND, ...KID_IN_LEGS, thigh_L: { x: -0.6, z: 0.2 }, shin_L: { x: 0.9 }, foot_L: { x: -0.3, z: -0.2 }, torso: { x: 0.1 }, upperarm_L: { x: 0.3, z: 0.25 }, upperarm_R: { x: -0.3, z: -0.25 }, head: { x: -0.1 } };
/** arms out and down into the suit's sleeves, legs in its legs, chin up */
const KID_SLEEVES: Pose = { ...KID_STAND, ...KID_IN_LEGS, upperarm_L: { x: -0.12, z: 0.1 }, upperarm_R: { x: -0.12, z: -0.1 }, forearm_L: { x: -0.4 }, forearm_R: { x: -0.4 }, head: { x: -0.12 } };

const SPLIT_SEGS = ['pelvis', 'torso', 'head', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
// when each segment's panels open and close (seconds into those phases)
const OPEN_AT: Record<string, [number, number]> = {
  pack: [0.3, 1.1], torso: [0.6, 1.4], head: [0.8, 1.5], pelvis: [0.95, 1.6], upperarm: [1.0, 1.7], forearm: [1.05, 1.75],
  thigh: [1.05, 1.75], shin: [1.15, 1.85], foot: [1.45, 1.95],
};
const CLOSE_AT: Record<string, [number, number]> = {
  foot: [0.0, 0.32], shin: [0.15, 0.55], thigh: [0.3, 0.7], pelvis: [0.45, 0.85], forearm: [0.55, 0.92], upperarm: [0.6, 0.97],
  torso: [0.85, 1.3], pack: [1.3, 1.8], head: [1.8, 2.12],
};
const OPEN_T = 2.4, CLOSE_T = 2.85, READY_T = 2.1;
const segGroup = (seg: string) => seg.replace(/_[LR]$/, '');
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** opening: quick start, a small overshoot, settle */
const easeOpen = (u: number) => { if (u <= 0) return 0; if (u >= 1) return 1; const c1 = 1.1, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
/** closing: slow start, then slams home */
const easeClose = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u);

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
  private orb = { phi: 0, R: 3, H: 1.6, lookH: 1.2, ahead: 0 };
  private panels: Panel[] = [];
  private hidden: THREE.Object3D[] = [];
  private made: THREE.Object3D[] = [];
  private lining: THREE.MeshStandardMaterial | null = null;
  private steam: Particles;
  private pad: THREE.Group; private padMat: THREE.MeshBasicMaterial;
  private arrow: THREE.Mesh;
  private path: THREE.Vector3[] = []; private pathLen = 0; private walkDur = 1;
  private idleT = 0; private waved = false; private steamT = 0;
  private cues = new Set<string>();
  private lift = 0;
  /** once he heads into the suit, nothing of Ronnie is drawn in front of the suit's middle or past its sides */
  private clips = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  private clipOn = false;
  shake = 0;

  /** `at` (Version 26, the lair): Ronnie is already beside the suit; it opens up and he climbs straight in */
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
    // his own copies of the materials, so the clipping only touches this Ronnie
    this.kid.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = (m.material as THREE.Material).clone();
      (m.material as THREE.Material).clippingPlanes = [];
    });
    this.steam = new Particles(320, false);
    scene.add(this.steam.points);
    // the suit, standing closed with its visor dark, waiting
    suit.root.position.copy(this.suitAt);
    suit.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    suit.setPose(SUIT_READY, 30);
    suit.setFlames(0, false, 0, 0.016);
    suit.setGimbal(0, 0);
    for (let i = 0; i < 40; i++) suit.update(0.05);
    suit.visorOn.value = 0.08;
    // a glowing step-in ring behind the suit, and an arrow over it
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
    if (at) { this.camPos.copy(at.camPos); this.camLook.copy(at.camLook); this.startOpen(); }
    cam.position.copy(this.camPos); cam.lookAt(this.camLook);
    sfx.hiss(0.6);
  }

  private fwd(out = new THREE.Vector3()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  private right(out = new THREE.Vector3()) { return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); }
  /** the ring behind the suit where the suit-up starts */
  private entryPoint() { return this.suitAt.clone().addScaledVector(this.fwd(), -1.55 * this.scale); }
  /** just behind the suit's heels, where Ronnie stops before he steps up */
  private heelPoint() { return this.suitAt.clone().addScaledVector(this.fwd(), -0.5 * this.scale); }

  private setClip(on: boolean) {
    if (on === this.clipOn) return;
    this.clipOn = on;
    const f = this.fwd(), r = this.right(), sc = this.scale;
    const mid = this.suitAt.clone().addScaledVector(f, 0.03 * sc);
    this.clips[0].setFromNormalAndCoplanarPoint(f.clone().negate(), mid);
    this.clips[1].setFromNormalAndCoplanarPoint(r.clone().negate(), this.suitAt.clone().addScaledVector(r, 0.24 * sc));
    this.clips[2].setFromNormalAndCoplanarPoint(r.clone(), this.suitAt.clone().addScaledVector(r, -0.24 * sc));
    this.kid.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { (m.material as THREE.Material).clippingPlanes = on ? this.clips : []; (m.material as THREE.Material).needsUpdate = true; } });
  }

  // -------------------------------------------------------------- the opening shell
  private buildPanels() {
    const s = this.suit;
    const jointSet = new Set<THREE.Object3D>(Object.values(s.joints));
    const flames = new Set<THREE.Object3D>(s.flames);
    s.root.updateWorldMatrix(true, true);
    const invRoot = new THREE.Matrix4().copy(s.root.matrixWorld).invert();
    const rootQ = new THREE.Quaternion(); s.root.getWorldQuaternion(rootQ);
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), cen = new THREE.Vector3();
    this.lining = new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: 0.9, metalness: 0.0, side: THREE.BackSide });
    for (const seg of SPLIT_SEGS) {
      const j = s.joints[seg];
      if (!j) continue;
      // every mesh of this segment's shells
      const meshes: { m: THREE.Mesh; pack: boolean; base: boolean }[] = [];
      for (const o of [...j.children]) {
        if (jointSet.has(o) || flames.has(o) || o === s.muzzleObj || (o as THREE.Sprite).isSprite || !o.visible) continue;
        const pack = o.name.startsWith('pack__'), base = o.name.startsWith('base__');
        o.traverse((c) => {
          const m = c as THREE.Mesh;
          if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || !m.visible || Array.isArray(m.material)) return;
          if (!m.geometry.attributes.position) return;
          meshes.push({ m, pack, base });
        });
      }
      if (!meshes.length) continue;
      // the segment's middle (packs left out, they hang off the back)
      const box = new THREE.Box3();
      for (const { m, pack } of meshes) {
        if (pack) continue;
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld)));
      }
      if (box.isEmpty()) for (const { m } of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld))); }
      const c = box.getCenter(new THREE.Vector3());
      const g = segGroup(seg);
      // sort triangles into front / back-left / back-right (heads and heels: one back piece; packs: left and right)
      const keyOf = (pack: boolean, x: number, z: number): string => {
        if (pack) return x < c.x ? 'packA' : 'packB';
        if (z > c.z + (g === 'head' ? 0.0 : 0.01)) return 'front';
        if (g === 'head' || g === 'foot') return 'back';
        return x < c.x ? 'backA' : 'backB';
      };
      const lists: { m: THREE.Mesh; base: boolean; idx: Record<string, number[]> }[] = [];
      const boxes: Record<string, THREE.Box3> = {};
      for (const { m, pack, base } of meshes) {
        const geo = m.geometry, P = geo.attributes.position as THREE.BufferAttribute, I = geo.index;
        const n = I ? I.count : P.count;
        const ms = new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld);
        const idx: Record<string, number[]> = {};
        for (let t = 0; t + 2 < n; t += 3) {
          const ia = I ? I.getX(t) : t, ib = I ? I.getX(t + 1) : t + 1, ic = I ? I.getX(t + 2) : t + 2;
          va.fromBufferAttribute(P, ia).applyMatrix4(ms); vb.fromBufferAttribute(P, ib).applyMatrix4(ms); vc.fromBufferAttribute(P, ic).applyMatrix4(ms);
          cen.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
          const key = keyOf(pack, cen.x, cen.z);
          (idx[key] ||= []).push(ia, ib, ic);
          if (key !== 'front') { const b = (boxes[key] ||= new THREE.Box3()); b.expandByPoint(va); b.expandByPoint(vb); b.expandByPoint(vc); }
        }
        lists.push({ m, base, idx });
      }
      // a hinge for each back piece
      const groups: Record<string, THREE.Group> = {};
      const jInv = new THREE.Matrix4().copy(j.matrixWorld).invert();
      const jQ = new THREE.Quaternion(); j.getWorldQuaternion(jQ);
      const baseQ = jQ.clone().invert().multiply(rootQ);   // the hinge's axes line up with the suit's
      for (const [key, b] of Object.entries(boxes)) {
        const side = key.endsWith('A') ? -1 : key.endsWith('B') ? 1 : 0;
        const piv = new THREE.Vector3(), openQ = new THREE.Quaternion(), pop = new THREE.Vector3();
        let kind: PanelKind = 'door';
        const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
        if (key.startsWith('pack')) {
          // the two back shells lift up and spread, hinged along their top front edge (the clip's big moment)
          kind = 'pack';
          // (Version 32) hinged on the OUTER top edge and swung right out to the sides like wings, so the rocket pods
          // sit beside his shoulders and never hang in front of Ronnie's face as he steps in
          piv.set(side > 0 ? b.max.x : b.min.x, b.max.y, b.max.z);
          openQ.setFromAxisAngle(Z, side * 1.45).multiply(new THREE.Quaternion().setFromAxisAngle(X, 0.3));
          pop.set(side * 0.14, 0.1, -0.08);
        } else if (key === 'back' && g === 'head') {
          kind = 'hatch';
          piv.set(c.x, b.max.y, b.max.z);
          openQ.setFromAxisAngle(X, 1.05);
          pop.set(0, 0.04, -0.02);
        } else if (key === 'back') {
          kind = 'heel';
          piv.set(c.x, b.min.y, b.max.z);
          openQ.setFromAxisAngle(X, -0.85);
        } else {
          // a door on the outside edge of the back half, swinging out and back
          piv.set(side > 0 ? b.max.x : b.min.x, (b.min.y + b.max.y) / 2, b.max.z);
          const ang = g === 'torso' ? 1.4 : g === 'pelvis' ? 1.0 : g === 'thigh' ? 1.0 : g === 'shin' ? 0.8 : 0.65;
          openQ.setFromAxisAngle(Y, -side * ang);
          pop.set(side * 0.015, 0, -0.02);
        }
        const pg = new THREE.Group();
        const pivJ = piv.clone().applyMatrix4(s.root.matrixWorld).applyMatrix4(jInv);
        pg.position.copy(pivJ); pg.quaternion.copy(baseQ);
        j.add(pg); pg.updateWorldMatrix(false, false);
        groups[key] = pg;
        this.made.push(pg);
        const sg = g === 'torso' && key.startsWith('pack') ? 'pack' : g;
        this.panels.push({ g: pg, seg, kind, side, pivotJ: pivJ, base: baseQ.clone(), openQ, pop: pop.multiplyScalar(this.scale > 0 ? 1 : 1), open: OPEN_AT[sg] || [0.6, 1.4], close: CLOSE_AT[sg] || [0.5, 1], k: 0 });
      }
      // the new meshes: front halves stay where the shell was, back halves ride their hinges
      for (const { m, base, idx } of lists) {
        const keys = Object.keys(idx);
        if (keys.length === 1 && keys[0] === 'front' && !base) continue;   // nothing behind: leave the shell alone
        m.visible = false; this.hidden.push(m);
        for (const key of keys) {
          const ng = new THREE.BufferGeometry();
          for (const [name, attr] of Object.entries(m.geometry.attributes)) ng.setAttribute(name, attr);
          ng.setIndex(idx[key]);
          ng.boundingSphere = m.geometry.boundingSphere || (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere);
          const parts: THREE.Mesh[] = [new THREE.Mesh(ng, m.material)];
          // the inside of the inner body, dark with a soft blue glow, so the open suit looks hollow
          if (base && (m.material as THREE.Material).type !== 'ShaderMaterial' && (m.material as THREE.Material).type !== 'MeshBasicMaterial') parts.push(new THREE.Mesh(ng, this.lining));
          for (const nm of parts) {
            nm.castShadow = m.castShadow; nm.receiveShadow = m.receiveShadow; nm.renderOrder = m.renderOrder; nm.frustumCulled = false;
            const parent = key === 'front' ? m.parent! : groups[key];
            parent.updateWorldMatrix(true, false);
            const local = new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(m.matrixWorld);
            local.decompose(nm.position, nm.quaternion, nm.scale);
            parent.add(nm);
            this.made.push(nm);
          }
        }
      }
    }
  }

  /** set each panel from a 0..1 openness */
  private setPanel(p: Panel, k: number) {
    p.k = k;
    const q = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), p.openQ, Math.max(0, k));
    p.g.quaternion.copy(p.base).multiply(q);
    const popK = Math.min(1, Math.max(0, k) * 4);
    p.g.position.copy(p.pivotJ).add(p.pop.clone().applyQuaternion(p.base).multiplyScalar(popK));
  }
  private openAt(t: number) {
    for (const p of this.panels) {
      const [a, b] = p.open;
      // every lock pops a little at the very start, then the panel swings on its own beat
      const unlock = 0.05 * ease(t / 0.25);
      this.setPanel(p, Math.max(unlock, easeOpen((t - a) / (b - a))));
    }
  }
  private closeAt(t: number) {
    for (const p of this.panels) {
      const [a, b] = p.close;
      this.setPanel(p, 1 - easeClose((t - a) / (b - a)));
    }
  }
  private panelPoint(seg: string) {
    const j = this.suit.joints[seg];
    return j ? j.getWorldPosition(new THREE.Vector3()).addScaledVector(this.fwd(), -0.22 * this.scale) : this.suitMid;
  }

  private startOpen() {
    this.phase = 'open'; this.t = 0; this.cues.clear();
    this.hint = 'Suiting up!';
    if (!this.panels.length) this.buildPanels();
    this.initOrbit();
    sfx.hiss(0.8);
  }

  private startEnter() {
    this.phase = 'enter'; this.t = 0; this.cues.clear();
    // walk to just behind the heels; from in front of the suit (the lair) go round its side first
    const f = this.fwd(), r = this.right();
    const rel = this.kidPos.clone().sub(this.suitAt).setY(0);
    this.path = [this.kidPos.clone()];
    if (rel.dot(f) > -0.35 * this.scale) {
      const side = rel.dot(r) >= 0 ? 1 : -1;
      this.path.push(this.suitAt.clone().addScaledVector(r, side * 1.05 * this.scale).addScaledVector(f, -0.2));
      this.path.push(this.suitAt.clone().addScaledVector(r, side * 0.6 * this.scale).addScaledVector(f, -1.0 * this.scale));
    }
    this.path.push(this.heelPoint());
    this.pathLen = 0;
    for (let i = 1; i < this.path.length; i++) this.pathLen += this.path[i].distanceTo(this.path[i - 1]);
    this.walkDur = Math.max(0.5, this.pathLen / 1.3);
    this.setClip(true);
  }

  private walkCamWant(pos: THREE.Vector3, look: THREE.Vector3) {
    const d = 3.3, h = 1.75;
    pos.set(this.kidPos.x - Math.sin(this.camYaw) * d, this.kidPos.y + h, this.kidPos.z - Math.cos(this.camYaw) * d);
    const g = Math.max(this.world.groundAt(pos.x, pos.z), 0) + 0.6;
    if (pos.y < g) pos.y = g;
    look.set(this.kidPos.x + Math.sin(this.camYaw) * 2.2, this.kidPos.y + 1.15, this.kidPos.z + Math.cos(this.camYaw) * 2.2);
  }

  /** the camera circles the suit: phi 0 = straight behind it, + = round to its right */
  private initOrbit() {
    const f = this.fwd(), r = this.right(), sc = this.scale;
    const rel = this.camPos.clone().sub(this.suitAt);
    const hx = rel.dot(r), hz = -rel.dot(f);
    this.orb.R = Math.max(1.5, Math.hypot(hx, hz)) / sc;
    this.orb.phi = Math.atan2(hx, hz);
    this.orb.H = rel.y / sc;
    this.orb.lookH = (this.camLook.y - this.suitAt.y) / sc;
    this.orb.ahead = 0;
  }
  private orbit(dt: number, want: { phi: number; R: number; H: number; lookH: number; ahead?: number }, rate = 2.2) {
    const w = 1 - Math.exp(-dt * rate), o = this.orb, sc = this.scale;
    o.phi += (want.phi - o.phi) * w; o.R += (want.R - o.R) * w; o.H += (want.H - o.H) * w; o.lookH += (want.lookH - o.lookH) * w; o.ahead += ((want.ahead || 0) - o.ahead) * w;
    const f = this.fwd(), r = this.right();
    this.camPos.copy(this.suitAt).addScaledVector(f, -Math.cos(o.phi) * o.R * sc).addScaledVector(r, Math.sin(o.phi) * o.R * sc);
    this.camPos.y = this.suitAt.y + o.H * sc;
    const g = Math.max(this.world.groundAt(this.camPos.x, this.camPos.z), 0) + 0.45;
    if (this.camPos.y < g) this.camPos.y = g;
    tmpB.copy(this.suitAt).addScaledVector(f, o.ahead * sc).setY(this.suitAt.y + o.lookH * sc);
    this.camLook.lerp(tmpB, Math.min(1, w * 2.2));
  }

  /** the flight's chase camera spot behind the closed suit (the hand-over point) */
  chaseCam(pos: THREE.Vector3, look: THREE.Vector3) {
    const sc = this.scale, f = this.fwd();
    const mid = this.suitAt.clone().setY(this.suitAt.y + 1.05 * sc);
    pos.copy(mid).addScaledVector(f, -6.8 * sc).setY(mid.y + 3.0 * sc);
    look.copy(mid).addScaledVector(f, 4 * sc);
  }
  get suitMid() { return this.suitAt.clone().setY(this.suitAt.y + 1.05 * this.scale); }

  private puff(at: THREE.Vector3, n: number, spread = 1, back = 0) {
    const col = new THREE.Color('#eef4f7'), f = this.fwd();
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2.2 * spread, 0.6 + Math.random() * 1.4, (Math.random() - 0.5) * 2.2 * spread).addScaledVector(f, -back * (0.6 + Math.random()));
      this.steam.emit(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2)), v, 0.9 + Math.random() * 0.7, col, (0.45 + Math.random() * 0.45) * this.scale, 2.4, 0.4);
    }
  }
  private steamAt(segs: string[], n: number, back = 1.2) { for (const s of segs) this.puff(this.panelPoint(s), n, 0.45, back); }
  /** run a sound/steam cue once, when the phase clock passes `at` */
  private cue(id: string, at: number, fn: () => void) { if (this.t >= at && !this.cues.has(id)) { this.cues.add(id); fn(); } }

  skip() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.kid.root.visible = false;
    for (const p of this.panels) this.setPanel(p, 0);
    this.suit.powerVisor();
  }

  update(dt: number) {
    this.t += dt;
    const s = input.state;
    const k = this.kid;
    const pulse = 0.55 + 0.45 * Math.sin(this.t * 5);
    this.padMat.opacity = this.phase === 'walk' ? 0.35 + 0.5 * pulse : Math.max(0, this.padMat.opacity - dt * 2);
    const ep = this.entryPoint();
    this.arrow.visible = this.phase === 'walk';
    this.arrow.position.set(ep.x, this.suitAt.y + 1.0 + Math.sin(this.t * 3.2) * 0.12, ep.z);
    this.arrow.rotation.y += dt * 2.2;
    let suitDrop = 0;

    if (this.phase === 'walk') {
      // a breath of steam from the waiting suit now and then
      this.steamT -= dt;
      if (this.steamT <= 0) { this.steamT = 0.9 + Math.random() * 0.9; this.puff(this.panelPoint(['torso', 'thigh_L', 'thigh_R'][Math.floor(Math.random() * 3)]), 2, 0.3, 0.4); }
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
      // keep out of the suit itself, and off the sea
      const toSuit = this.kidPos.clone().sub(this.suitAt).setY(0);
      if (toSuit.length() < 0.9 * this.scale) this.kidPos.copy(this.suitAt).add(toSuit.setLength(0.9 * this.scale)).setY(this.kidPos.y);
      this.kidPos.y = Math.max(0, this.world.groundAt(this.kidPos.x, this.kidPos.z));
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
      // stepping onto the ring opens the suit
      if (this.kidPos.clone().setY(0).distanceTo(ep.clone().setY(0)) < 0.6 * Math.max(1, this.scale)) this.startOpen();
      else this.hint = this.idleT > 6 ? 'Walk to the glowing ring behind your suit!' : 'Walk to your suit!';
    } else if (this.phase === 'open') {
      // hiss, the locks pop, then the back shells lift, the doors swing and the heels drop (Ronnie looks up at it)
      const t = this.t;
      this.openAt(t);
      this.cue('vent', 0.02, () => { this.steamAt(['torso', 'pelvis'], 5, 1.4); sfx.clamp(); });
      this.cue('pack', 0.3, () => { sfx.servo(0.8, true); this.steamAt(['torso'], 6, 1.6); });
      this.cue('doors', 0.6, () => { sfx.servo(0.7, true); sfx.hiss(0.5); this.steamAt(['torso', 'upperarm_L', 'upperarm_R'], 3, 1.2); });
      this.cue('legs', 1.05, () => { sfx.servo(0.7, true); this.steamAt(['thigh_L', 'thigh_R', 'shin_L', 'shin_R'], 3, 1.0); });
      this.cue('settle', 1.15, () => { sfx.clunk(0.8); this.shake = Math.max(this.shake, 0.08); });
      this.cue('heels', 1.95, () => { sfx.clunk(1.15); });
      // Ronnie stops on the ring and looks up while it opens; he slowly turns to face the suit's back
      k.amp += (0 - k.amp) * (1 - Math.exp(-dt * 8));
      k.setPose(t > 0.35 ? KID_LOOKUP : k.gaitPose(), 6);
      let d = this.yaw - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (this.kidPos.clone().sub(this.suitAt).dot(this.fwd()) < -0.35) this.kidYaw += d * (1 - Math.exp(-dt * 3));
      this.orbit(dt, { phi: 0.72, R: 3.9, H: 1.6, lookH: 1.15, ahead: -0.7 }, 1.8);
      if (t >= OPEN_T) this.startEnter();
    } else if (this.phase === 'enter') {
      // he walks up behind the open suit, steps up into the boots one foot at a time, then pushes his arms into the sleeves
      const t = this.t, W = this.walkDur;
      this.openAt(OPEN_T + t);
      if (t < W) {
        // walk the path at an even pace, turning along it
        let dist = this.pathLen * smooth01(Math.min(1, t / W) * 0.94 + 0.06 * Math.min(1, t / W));
        let i = 1;
        while (i < this.path.length - 1 && dist > this.path[i].distanceTo(this.path[i - 1])) { dist -= this.path[i].distanceTo(this.path[i - 1]); i++; }
        const a = this.path[i - 1], b = this.path[i];
        const seg = b.distanceTo(a) || 1;
        this.kidPos.lerpVectors(a, b, Math.min(1, dist / seg));
        const heading = Math.atan2(b.x - a.x, b.z - a.z);
        const endK = smooth01((t / W - 0.65) / 0.35);
        let d = heading - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.kidYaw += d * (1 - Math.exp(-dt * 8)) * (1 - endK);
        let d2 = this.yaw - this.kidYaw; d2 = Math.atan2(Math.sin(d2), Math.cos(d2));
        this.kidYaw += d2 * endK * (1 - Math.exp(-dt * 10));
        k.amp += (0.75 - k.amp) * (1 - Math.exp(-dt * 6)); k.run = 0;
        const prev = k.ph;
        k.ph += dt * (1.3 / (GAIT_STRIDE.walk * KID_LEG * 0.75));
        if (Math.floor(prev * 2) !== Math.floor(k.ph * 2)) sfx.step(0.4);
        k.setPose(k.gaitPose(), 14);
        this.kidPos.y = this.suitAt.y;
      } else {
        // the climb: right foot up into the boot, then the left, rising onto the foot plates
        const u = t - W;
        let d = this.yaw - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.kidYaw += d * (1 - Math.exp(-dt * 10));
        k.amp = 0;
        const hp = this.heelPoint(), inside = this.suitAt.clone().addScaledVector(this.fwd(), -0.04 * this.scale);
        const s1 = smooth01(u / 0.55), s2 = smooth01((u - 0.55) / 0.55);
        this.kidPos.lerpVectors(hp, inside, 0.55 * s1 + 0.45 * s2);
        this.lift = KID_LIFT * this.scale * (0.5 * smooth01((u - 0.2) / 0.35) + 0.5 * smooth01((u - 0.75) / 0.35));
        this.kidPos.y = this.suitAt.y + this.lift;
        k.setPose(u < 0.45 ? KID_STEP_R : u < 1.0 ? KID_STEP_L : KID_SLEEVES, u < 1.0 ? 11 : 7);
        this.cue('stepR', W + 0.42, () => { sfx.step(0.9); sfx.clunk(1.3); });
        this.cue('stepL', W + 0.97, () => { sfx.step(0.9); sfx.clunk(1.25); });
        this.cue('sleeves', W + 1.15, () => { sfx.servo(0.4, false); });
        if (u >= 1.75) { this.phase = 'close'; this.t = 0; this.cues.clear(); this.hint = 'Suiting up!'; }
      }
      this.orbit(dt, { phi: 0.48, R: 2.7, H: 1.55, lookH: 1.2 }, 1.6);
    } else if (this.phase === 'close') {
      // the plates close behind him one by one, from the boots up to the helmet; then the visor lights
      const t = this.t;
      this.closeAt(t);
      k.setPose(KID_SLEEVES, 7);
      const hit = (id: string, seg: string, segs: string[], pitch: number, shake: number, puff = 3) => {
        const [, b] = CLOSE_AT[seg];
        this.cue(id, b, () => { sfx.clamp(); sfx.clunk(pitch); this.shake = Math.max(this.shake, shake); this.steamAt(segs, puff, 1.2); });
      };
      this.cue('start', 0.0, () => { sfx.servo(1.2, false); });
      hit('heels', 'foot', ['foot_L', 'foot_R'], 1.2, 0.06, 2);
      hit('legs', 'thigh', ['thigh_L', 'thigh_R', 'shin_L', 'shin_R'], 1.0, 0.1);
      hit('arms', 'upperarm', ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R'], 0.95, 0.1);
      this.cue('body0', 0.85, () => { sfx.servo(0.5, false); sfx.hiss(0.4); });
      hit('body', 'torso', ['torso', 'pelvis'], 0.85, 0.16, 4);
      this.cue('pack0', 1.3, () => { sfx.servo(0.6, false); });
      hit('pack', 'pack', ['torso', 'torso', 'upperarm_L', 'upperarm_R'], 0.7, 0.26, 5);
      hit('helmet', 'head', ['head'], 1.1, 0.12, 4);
      if (t >= CLOSE_AT.pack[1] - 0.04) k.root.visible = false;
      this.cue('visor', 2.35, () => {
        this.suit.powerVisor(); sfx.powerHum(1.1); sfx.hiss(0.7);
        this.puff(this.suit.joints.head.getWorldPosition(new THREE.Vector3()), 8, 0.6, 0.6);
      });
      // the camera circles round to the suit's side for the visor
      const u = smooth01((t - 0.2) / 2.3);
      this.orbit(dt, { phi: 0.48 + 1.25 * u, R: 2.7 + 0.2 * u, H: 1.55 + 0.1 * u, lookH: 1.2 + 0.32 * u }, 2.0);
      if (t >= CLOSE_T) { this.phase = 'ready'; this.t = 0; this.cues.clear(); this.suit.setPose(SUIT_FLEX, 10); sfx.servo(0.5, true); this.hint = 'Ready for take-off!'; }
    } else if (this.phase === 'ready') {
      // a flex of the fists, then knees bend and the boot jets flicker: ready for take-off. The camera swings in behind.
      const t = this.t;
      if (t > 0.55) this.suit.setPose(t < 1.7 ? SUIT_LAUNCH : POSES.stand, t < 1.7 ? 7 : 9);
      suitDrop = READY_DROP * this.scale * (smooth01((t - 0.55) / 0.45) - smooth01((t - 1.7) / 0.4));
      this.cue('crouch', 0.6, () => { sfx.servo(0.5, false); });
      this.cue('jets', 0.95, () => { sfx.hiss(0.6); this.puff(this.suitAt.clone().setY(this.suitAt.y + 0.1), 10, 1.2); });
      const flick = t > 0.95 && t < 1.95 ? 0.18 + 0.1 * Math.sin(t * 40) : 0;
      this.suit.setFlames(flick, false, this.t, dt);
      // swing round behind it first (close in, clear of the plants), then pull back along the trail to the flight camera
      const uP = smooth01(t / 1.1), uR = smooth01((t - 0.75) / (READY_T - 0.75));
      this.orbit(dt, { phi: 1.73 * (1 - uP), R: 2.9 + 3.9 * uR, H: 1.65 + 2.4 * uR, lookH: 1.52 - 0.47 * uR, ahead: 4 * uR }, 3 + 4 * uR);
      if (t > READY_T) this.phase = 'done';
    }

    // inside the suit his legs slim down a touch so no part of them shows through its leg shells
    const inside = this.phase === 'close' || (this.phase === 'enter' && this.t > this.walkDur);
    const th = k.joints.thigh_L.scale.x + ((inside ? 0.84 : 1) - k.joints.thigh_L.scale.x) * (1 - Math.exp(-dt * 6));
    for (const n of ['thigh_L', 'thigh_R']) k.joints[n].scale.set(th, 1, th);
    k.root.position.copy(this.kidPos);
    k.root.position.y += this.phase === 'walk' ? k.bob() : 0;
    k.root.rotation.y = this.kidYaw;
    k.update(dt);
    if (this.phase !== 'ready') this.suit.setFlames(0, false, this.t, dt);
    this.suit.root.position.copy(this.suitAt).setY(this.suitAt.y - suitDrop);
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

  get camPosition() { return this.camPos; }
  get camTarget() { return this.camLook; }
  get kidPosition() { return this.kidPos; }

  dispose() {
    this.kid.root.removeFromParent();
    this.kid.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
    this.steam.points.removeFromParent();
    this.pad.removeFromParent(); this.arrow.removeFromParent();
    // put the whole shells back
    for (const o of this.made) o.removeFromParent();
    for (const m of this.hidden) m.visible = true;
    this.made = []; this.hidden = []; this.panels = [];
    this.lining?.dispose();
    this.suit.root.position.copy(this.suitAt);
  }
}
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
