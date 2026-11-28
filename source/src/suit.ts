import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbB64 from '../assets/models/suit_parts.glb';
import jointsJson from '../assets/models/suit_joints.json';
import { Loadout, PAINTS, SlotId } from './parts';

// ------------------------------------------------------------------ asset library (parsed once)
type PieceMap = Map<string, { seg: string; node: THREE.Object3D }[]>; // key slot__option
let library: PieceMap | null = null;

function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export async function loadSuitLibrary(): Promise<void> {
  if (library) return;
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(glbB64 as unknown as string), '');
  const map: PieceMap = new Map();
  for (const child of [...gltf.scene.children]) {
    const [slot, option, seg] = child.name.split('__');
    if (!seg) continue;
    const key = slot + '__' + option;
    if (!map.has(key)) map.set(key, []);
    child.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) addOutlineNormals(m.geometry);
    });
    map.get(key)!.push({ seg, node: child });
  }
  library = map;
}

/** Smooth normals (welded by position) for the ink outline, so hard edges don't crack. */
function addOutlineNormals(g: THREE.BufferGeometry) {
  if (g.getAttribute('onormal')) return;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const acc = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = acc.get(k) || new THREE.Vector3();
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
    acc.set(k, v);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = acc.get(key(i))!.clone().normalize();
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  g.setAttribute('onormal', new THREE.BufferAttribute(out, 3));
}

// ------------------------------------------------------------------ materials
let gradientMap: THREE.DataTexture | null = null;
function toonGradient() {
  if (gradientMap) return gradientMap;
  const d = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  gradientMap = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

const outlineVS = `
attribute vec3 onormal;
uniform float width;
void main(){
  vec3 p = position + onormal * width;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const outlineFS = `uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }`;

export interface SuitMats {
  primary: THREE.MeshToonMaterial; secondary: THREE.MeshToonMaterial; accent: THREE.MeshToonMaterial;
  dark: THREE.MeshToonMaterial; glow: THREE.MeshBasicMaterial; visor: THREE.MeshBasicMaterial; outline: THREE.ShaderMaterial;
}

/** shared clock for suit shaders (visor glint, flame flicker) */
export const suitTime = { value: 0 };
/** glow colours are pushed above 1.0 so the bloom pass makes them shine */
export const GLOW_HDR = 3.2;
const FLAME_HDR = 1.5;

/** Shiny comic paint: hard white glint, a chrome-like horizon band in the reflection and a rim light. */
// Paint sweep: a line moving down the suit; above it the new colours, below it the old ones (uPrev).
function shiny(m: THREE.MeshToonMaterial, gloss: number, sweepY: { value: number }) {
  m.userData.prev = new THREE.Color();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGloss = { value: gloss };
    sh.uniforms.uSweepY = sweepY;
    sh.uniforms.uPrev = { value: m.userData.prev };
    sh.vertexShader = 'varying float vWY;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = 'uniform float uGloss; uniform float uSweepY; uniform vec3 uPrev; varying float vWY;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(uPrev, diffuseColor.rgb, step(uSweepY, vWY));')
      .replace('#include <opaque_fragment>', `
      { float bd = abs(vWY - uSweepY); outgoingLight += vec3(1.6, 1.4, 1.1) * (1.0 - smoothstep(0.0, 0.035, bd)) + diffuseColor.rgb * 0.6 * (1.0 - smoothstep(0.0, 0.2, bd)) * step(vWY, uSweepY + 0.2); }
      #include <opaque_fragment>`).replace('#include <opaque_fragment>', `
      {
        vec3 Nv = normalize(normal); vec3 Vv = normalize(vViewPosition);
        vec3 Lk = normalize(vec3(0.45, 0.8, 0.5));
        float sp = pow(max(dot(Nv, normalize(Lk + Vv)), 0.0), 70.0);
        outgoingLight += vec3(1.0) * smoothstep(0.5, 0.56, sp) * 0.75 * uGloss;
        vec3 Rv = reflect(-Vv, Nv);
        float band = smoothstep(-0.05, 0.05, Rv.y) - smoothstep(0.18, 0.3, Rv.y);
        outgoingLight += diffuseColor.rgb * band * 0.22 * uGloss + vec3(0.12) * smoothstep(0.35, 0.6, Rv.y) * uGloss;
        float rim = pow(1.0 - max(dot(Nv, Vv), 0.0), 3.0);
        outgoingLight += vec3(0.55, 0.8, 1.0) * smoothstep(0.45, 0.6, rim) * 0.35 * uGloss;
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'shiny' + gloss;
  return m;
}

/** Visor: cyan glass with a bright glint that sweeps across every few seconds. */
function visorMat() {
  const m = new THREE.MeshBasicMaterial({ color: '#40f2ff' });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = suitTime;
    sh.vertexShader = 'varying vec3 vSP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSP = position;');
    sh.fragmentShader = 'uniform float uTime; varying vec3 vSP;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
      float sw = fract(uTime * 0.28) * 3.0 - 1.0;
      float b = 1.0 - smoothstep(0.0, 0.035, abs(vSP.x * 2.2 + (vSP.y - 1.75) * 3.0 - sw * 1.2));
      outgoingLight = outgoingLight * (0.75 + 0.25 * smoothstep(1.62, 1.8, vSP.y)) + vec3(2.5) * b;
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'visorsweep';
  return m;
}

function makeMats(sweepY: { value: number }): SuitMats {
  const g = toonGradient();
  const toon = (c: string, gloss: number) => shiny(new THREE.MeshToonMaterial({ color: c, gradientMap: g }), gloss, sweepY);
  return {
    primary: toon('#cc1a1a', 1), secondary: toon('#f0f0f2', 0.7), accent: toon('#ff8514', 1), dark: toon('#33363f', 0.45),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(GLOW_HDR) }),
    visor: visorMat(),
    outline: new THREE.ShaderMaterial({ vertexShader: outlineVS, fragmentShader: outlineFS, side: THREE.BackSide, uniforms: { width: { value: 0.009 }, color: { value: new THREE.Color('#14161c') } } }),
  };
}

// ---- thruster flames: layered plasma with flicker, soft edges and shock diamonds when boosting
const flameVS = `varying float vA; varying float vF; varying vec3 vL;
  void main(){ vA = uv.y; vL = position; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`;
const flameFS = `uniform vec3 uCol; uniform float uTime; uniform float uCore; uniform float uHot; varying float vA; varying float vF; varying vec3 vL;
  void main(){
    float flick = 0.82 + 0.18 * sin(vA * 26.0 - uTime * 46.0 + vL.x * 40.0);
    float a = pow(1.0 - vA, 1.4) * smoothstep(0.05, 0.7, vF) * flick;
    // boost turns the plume hot white-blue, with bright bands (shock diamonds) running down it
    float band = uHot * 0.35 * pow(0.5 + 0.5 * sin(vA * 34.0 - uTime * 8.0), 6.0) * (1.0 - vA);
    vec3 col = mix(uCol, vec3(1.6, 1.8, 2.4), uHot * 0.65);
    vec3 c = mix(col, vec3(2.0, 2.0, 2.1), uCore * (1.0 - vA)) + vec3(band);
    a = min(1.0, a + band);
    gl_FragColor = vec4(c * a, a);
  }`;
function flameMaterial(core: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color('#40e8ff').multiplyScalar(FLAME_HDR) }, uTime: suitTime, uCore: { value: core }, uHot: { value: 0 } },
    vertexShader: flameVS, fragmentShader: flameFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// ------------------------------------------------------------------ attach points (glTF coords, see suit_parts.py)
export const MUZZLE: Record<string, { joint: string; pos: THREE.Vector3 }> = {
  laser: { joint: 'forearm_R', pos: new THREE.Vector3(-0.405, 1.12, 0.34) },
  rockets: { joint: 'forearm_R', pos: new THREE.Vector3(-0.415, 1.12, 0.24) },
  missiles: { joint: 'torso', pos: new THREE.Vector3(-0.24, 1.73, 0.07) },
  plasma: { joint: 'torso', pos: new THREE.Vector3(-0.24, 1.73, 0.11) },
};
const PACK_NOZZLES: Record<string, THREE.Vector3[]> = {
  twinjets: [new THREE.Vector3(0.09, 1.16, -0.22), new THREE.Vector3(-0.09, 1.16, -0.22)],
  rocket: [new THREE.Vector3(0, 1.13, -0.25)],
  wings: [],
};

type Joints = Record<string, THREE.Object3D>;
interface Euler3 { x?: number; y?: number; z?: number }
export type Pose = Record<string, Euler3>;

export const POSES: Record<string, Pose> = {
  stand: {
    upperarm_L: { z: 0.12 }, upperarm_R: { z: -0.12 }, forearm_L: { x: -0.12 }, forearm_R: { x: -0.12 },
    thigh_L: { z: 0.04 }, thigh_R: { z: -0.04 }, wing_L: { z: -0.5 }, wing_R: { z: 0.5 },
  },
  hero: {
    upperarm_L: { z: 0.35, x: 0.1 }, upperarm_R: { z: -0.35, x: 0.1 }, forearm_L: { x: -0.25 }, forearm_R: { x: -0.25 },
    thigh_L: { z: 0.12 }, thigh_R: { z: -0.12 }, shin_L: { z: -0.06 }, shin_R: { z: 0.06 }, foot_L: { z: -0.06 }, foot_R: { z: 0.06 },
    torso: { x: 0.04 }, head: { x: -0.06 }, wing_L: { z: -0.2 }, wing_R: { z: 0.2 },
  },
  hover: {
    upperarm_L: { z: 0.45, x: 0.15 }, upperarm_R: { z: -0.45, x: 0.15 }, forearm_L: { x: -0.35 }, forearm_R: { x: -0.35 },
    thigh_L: { x: -0.15, z: 0.08 }, thigh_R: { x: -0.05, z: -0.08 }, shin_L: { x: 0.35 }, shin_R: { x: 0.2 }, foot_L: { x: 0.2 }, foot_R: { x: 0.15 },
    wing_L: { z: 0.1 }, wing_R: { z: -0.1 },
  },
  // body is pitched forward ~80 degrees by the flight code; this is relative to the body
  fly: {
    upperarm_L: { z: 0.22, x: 0.25 }, upperarm_R: { z: -0.22, x: 0.25 }, forearm_L: { x: -0.1 }, forearm_R: { x: -0.1 },
    thigh_L: { z: 0.05, x: 0.05 }, thigh_R: { z: -0.05, x: 0.05 }, shin_L: { x: 0.18 }, shin_R: { x: 0.12 }, foot_L: { x: 0.5 }, foot_R: { x: 0.5 },
    head: { x: -0.9 }, wing_L: { z: 0.25 }, wing_R: { z: -0.25 },
  },
  crouch: {
    thigh_L: { x: -1.0, z: 0.14 }, thigh_R: { x: -1.0, z: -0.14 }, shin_L: { x: 1.55 }, shin_R: { x: 1.55 }, foot_L: { x: -0.55 }, foot_R: { x: -0.55 },
    torso: { x: 0.45 }, head: { x: -0.35 }, upperarm_L: { x: -0.2, z: 0.5 }, upperarm_R: { x: -0.2, z: -0.5 }, forearm_L: { x: -1.0 }, forearm_R: { x: -1.0 },
    wing_L: { z: 0.1 }, wing_R: { z: -0.1 },
  },
  aim: {
    upperarm_L: { z: 0.2 }, forearm_L: { x: -0.4 }, upperarm_R: { x: -1.5, z: 0.05 }, forearm_R: { x: 0 }, head: { y: -0.15 },
    thigh_L: { z: 0.1, x: -0.12 }, thigh_R: { z: -0.1, x: 0.12 }, wing_L: { z: -0.5 }, wing_R: { z: 0.5 },
  },
  wings: {
    upperarm_L: { z: 0.5 }, upperarm_R: { z: -0.5 }, forearm_L: { x: -0.2 }, forearm_R: { x: -0.2 },
    thigh_L: { z: 0.1 }, thigh_R: { z: -0.1 }, wing_L: { z: 0.55 }, wing_R: { z: -0.55 }, head: { x: -0.1 },
  },
  punch: { // fly variant with the right arm forward (firing)
    upperarm_R: { x: -2.9, z: -0.05 }, forearm_R: { x: 0 },
  },
  aim2: { // standing: both arms straight out in front (firing the wrist blasters)
    upperarm_L: { x: -1.5, z: 0.12 }, forearm_L: { x: 0 }, upperarm_R: { x: -1.5, z: -0.12 }, forearm_R: { x: 0 },
  },
  punch2: { // both arms forward (firing the wrist blasters)
    upperarm_R: { x: -2.9, z: -0.12 }, forearm_R: { x: 0 }, upperarm_L: { x: -2.9, z: 0.12 }, forearm_L: { x: 0 },
  },
};

interface Anim { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; done?: () => void; out?: boolean; s0: number }

export class Suit {
  root = new THREE.Group();
  joints: Joints = {};
  /** world height of the paint-sweep line (far below = finished) */
  sweepY = { value: -1e4 };
  mats = makeMats(this.sweepY);
  current: Partial<Record<SlotId, string>> = {};
  private sweep: { t: number; dur: number; top: number; bot: number; id: string; glowSet: boolean } | null = null;
  /** when set, animated part changes are handed to it (the workshop's robot arms); return false to fly in */
  fitter: ((slot: SlotId, parts: THREE.Object3D[]) => boolean) | null = null;
  private parts = new Map<SlotId | 'base', THREE.Object3D[]>();
  private anims: Anim[] = [];
  private pose: Pose = POSES.stand;
  private poseBlend: Record<string, THREE.Euler> = {};
  flames: THREE.Group[] = [];
  private flameMat: THREE.ShaderMaterial;
  private flameCore: THREE.ShaderMaterial;
  private diamondMat: THREE.MeshBasicMaterial;
  outline = true;
  muzzleObj = new THREE.Object3D();
  onSnap: ((worldPos: THREE.Vector3, slot: SlotId) => void) | null = null;

  constructor() {
    const J = jointsJson as Record<string, { pos: number[]; parent: string | null }>;
    for (const name of Object.keys(J)) { const o = new THREE.Group(); o.name = name; this.joints[name] = o; }
    for (const [name, j] of Object.entries(J)) {
      const o = this.joints[name];
      const p = new THREE.Vector3().fromArray(j.pos);
      if (j.parent) { o.position.copy(p.sub(new THREE.Vector3().fromArray(J[j.parent].pos))); this.joints[j.parent].add(o); }
      else { o.position.copy(p); this.root.add(o); }
      this.poseBlend[name] = new THREE.Euler();
    }
    this.flameMat = flameMaterial(0.35);
    this.flameCore = flameMaterial(1);
    this.diamondMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    this.addBase();
  }

  /** world-space rest position of a joint */
  private restPos(joint: string) {
    return new THREE.Vector3().fromArray((jointsJson as any)[joint].pos);
  }

  private instance(node: THREE.Object3D, seg: string): THREE.Object3D {
    const c = node.clone(true);
    const pivot = this.restPos(seg);
    c.position.sub(pivot);
    const extra: THREE.Mesh[] = [];
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (Array.isArray(m.material) ? m.material[0] : m.material).name.replace('SF_', '');
      m.material = (this.mats as any)[name] || this.mats.primary;
      if (this.outline && name !== 'glow' && name !== 'visor') extra.push(m);
    });
    for (const m of extra) {
      const ol = new THREE.Mesh(m.geometry, this.mats.outline);
      ol.raycast = () => {};
      m.add(ol);
    }
    return c;
  }

  private addBase() {
    const lib = library!;
    const list: THREE.Object3D[] = [];
    for (const { seg, node } of lib.get('base__suit') || []) {
      const inst = this.instance(node, seg);
      this.joints[seg].add(inst); list.push(inst);
    }
    this.parts.set('base', list);
  }

  hideBase() { (this.parts.get('base') || []).forEach((o) => o.removeFromParent()); this.parts.set('base', []); }

  setPaint(id: string, fromSweep = false) {
    if (!fromSweep) { this.sweep = null; this.sweepY.value = -1e4; }
    const p = PAINTS[id] || PAINTS.skyforge;
    this.mats.primary.color.set(p.primary); this.mats.secondary.color.set(p.secondary);
    this.mats.accent.color.set(p.accent); this.mats.dark.color.set(p.dark);
    this.mats.glow.color.set(p.glow).multiplyScalar(GLOW_HDR); this.mats.visor.color.set(p.glow);
    (this.flameMat.uniforms.uCol.value as THREE.Color).set(p.glow).multiplyScalar(FLAME_HDR);
    (this.flameCore.uniforms.uCol.value as THREE.Color).set(p.glow).multiplyScalar(FLAME_HDR);
    this.current.paint = id;
  }

  /** Repaint with a colour line sweeping down the suit (dur seconds). */
  paintSweep(id: string, dur = 1.4) {
    const m = this.mats;
    for (const k of ['primary', 'secondary', 'accent', 'dark'] as const) (m[k].userData.prev as THREE.Color).copy(m[k].color);
    this.root.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(this.root);
    this.sweep = { t: 0, dur, top: b.max.y + 0.05, bot: b.min.y - 0.05, id, glowSet: false };
    const p = PAINTS[id] || PAINTS.skyforge;
    m.primary.color.set(p.primary); m.secondary.color.set(p.secondary); m.accent.color.set(p.accent); m.dark.color.set(p.dark);
    this.current.paint = id;
    this.sweepY.value = this.sweep.top;
  }
  get sweeping() { return this.sweep ? this.sweepY.value : null; }

  /** Swap a slot's option. animate = parts fly in and clunk on. */
  setPart(slot: SlotId, option: string, animate = false) {
    if (slot === 'paint') { if (animate) this.paintSweep(option); else this.setPaint(option); return; }
    if (this.current[slot] === option && this.parts.has(slot)) return;
    const old = this.parts.get(slot) || [];
    for (const o of old) {
      if (animate) this.anims.push({ obj: o, from: o.position.clone(), to: o.position.clone().add(new THREE.Vector3(0, -0.4, -0.3)), t: 0, dur: 0.18, out: true, s0: o.scale.x });
      else o.removeFromParent();
    }
    this.current[slot] = option;
    const list: THREE.Object3D[] = [];
    const entries = library!.get(slot + '__' + option) || [];
    const made: { inst: THREE.Object3D; seg: string; joint: THREE.Object3D }[] = [];
    entries.forEach(({ seg, node }) => {
      const joint = this.joints[seg];
      if (!joint) return;
      const inst = this.instance(node, seg);
      joint.add(inst);
      list.push(inst);
      made.push({ inst, seg, joint });
    });
    if (animate && !(made.length && this.fitter && this.fitter(slot, list))) {
      made.forEach(({ inst, seg, joint }, i) => {
        const to = inst.position.clone();
        // fly in from outside the body along the joint's direction, plus up
        const dir = this.restPos(seg).setY(0).multiplyScalar(2.2).add(new THREE.Vector3(0, 0.55, 0.35));
        const from = to.clone().add(dir.length() < 0.1 ? new THREE.Vector3(0, 0.6, 0.5) : dir);
        inst.position.copy(from);
        inst.scale.setScalar(1.2);
        this.anims.push({
          obj: inst, from, to, t: -i * 0.05, dur: 0.38, s0: 1.2,
          done: i === 0 ? () => { this.onSnap?.(joint.getWorldPosition(new THREE.Vector3()), slot); } : undefined,
        });
      });
    }
    this.parts.set(slot, list);
    if (slot === 'boots' || slot === 'pack') this.rebuildFlames();
    if (slot === 'weapon') this.placeMuzzle();
  }

  setLoadout(lo: Loadout, animate = false) {
    for (const k of Object.keys(lo) as SlotId[]) this.setPart(k, lo[k], animate);
  }

  private placeMuzzle() {
    const w = this.current.weapon || 'none';
    const m = MUZZLE[w];
    this.muzzleObj.removeFromParent();
    if (!m) return;
    this.joints[m.joint].add(this.muzzleObj);
    this.muzzleObj.position.copy(m.pos).sub(this.restPos(m.joint));
  }

  private makeFlame(len: number, rad: number) {
    const g = new THREE.Group();
    // outer plasma, inner white-hot core, a glowing nozzle and shock diamonds for boost
    const outer = new THREE.Mesh(new THREE.ConeGeometry(rad * 1.25, len * 1.1, 14, 1, true), this.flameMat);
    outer.rotation.x = Math.PI; outer.position.y = -len * 0.55;
    const mid = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.8, len * 0.8, 12, 1, true), this.flameMat);
    mid.rotation.x = Math.PI; mid.position.y = -len * 0.4;
    const core = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.42, len * 0.5, 10, 1, true), this.flameCore);
    core.rotation.x = Math.PI; core.position.y = -len * 0.25;
    const nozzle = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.75, 10, 6), this.mats.glow);
    g.add(outer, mid, core, nozzle);
    const dia = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(rad * (0.52 - i * 0.07), 8, 6), this.diamondMat);
      d.scale.set(1, 0.55, 1); d.position.y = -len * (0.18 + i * 0.15);
      d.userData.y0 = d.position.y; d.userData.i = i;
      dia.add(d);
    }
    dia.visible = false;
    g.add(dia);
    g.userData.dia = dia;
    g.visible = false;
    return g;
  }

  private rebuildFlames() {
    for (const f of this.flames) f.removeFromParent();
    this.flames = [];
    const boots = this.current.boots || 'hover';
    for (const side of ['L', 'R']) {
      const f = this.makeFlame(0.5, boots === 'jet' ? 0.07 : 0.055);
      const foot = this.joints['foot_' + side];
      foot.add(f);
      f.position.set(0, -0.13, boots === 'jet' ? 0 : 0.02);
      this.flames.push(f);
    }
    const pack = this.current.pack || 'twinjets';
    for (const p of PACK_NOZZLES[pack] || []) {
      const f = this.makeFlame(0.6, pack === 'rocket' ? 0.1 : 0.06);
      this.joints.torso.add(f);
      f.position.copy(p).sub(this.restPos('torso'));
      this.flames.push(f);
    }
  }

  /** thrust 0..1, boost adds length. */
  private hot = 0;
  setFlames(thrust: number, boost: boolean, t: number, dt = 1 / 60) {
    // the hot white-blue colour fades in and out rather than snapping
    this.hot += ((boost ? 1 : 0) - this.hot) * (1 - Math.exp(-dt * (boost ? 8 : 3)));
    this.flameMat.uniforms.uHot.value = this.hot; this.flameCore.uniforms.uHot.value = this.hot;
    const showDia = boost || thrust > 0.75;
    this.diamondMat.opacity = 0.5 + this.hot * 0.4;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = thrust > 0.02;
      const flick = 0.85 + Math.sin(t * 50 + i * 1.7) * 0.1 + Math.random() * 0.08;
      const L = (0.35 + thrust * 0.9 + (boost ? 1.2 : 0)) * flick;
      f.scale.set(1 + (boost ? 0.35 : 0), L, 1 + (boost ? 0.35 : 0));
      const dia = f.userData.dia as THREE.Object3D;
      dia.visible = showDia;
      if (showDia) for (const d of dia.children) {
        // each diamond pulses and drifts a little, so the chain shimmers
        const k = d.userData.i as number;
        const pulse = 0.75 + 0.35 * Math.sin(t * 38 - k * 1.3 + i);
        d.scale.set(pulse * (boost ? 1 : 0.7), 0.55 * pulse, pulse * (boost ? 1 : 0.7));
        d.position.y = (d.userData.y0 as number) * (1 + 0.04 * Math.sin(t * 21 + k));
        d.visible = boost || k < 3;
      }
    }
  }

  private poseRate = 8;
  /** rate = how fast the joints follow (higher for quick moves like walking) */
  setPose(name: string | Pose, rate = 8) { this.pose = typeof name === 'string' ? POSES[name] : name; this.poseRate = rate; }

  update(dt: number) {
    if (this.sweep) {
      const w = this.sweep;
      w.t += dt;
      const u = Math.min(1, w.t / w.dur);
      const e = u * u * (3 - 2 * u);
      this.sweepY.value = w.top + (w.bot - w.top) * e;
      if (!w.glowSet && u > 0.45) { w.glowSet = true; this.setPaint(w.id, true); }
      if (u >= 1) { this.sweep = null; this.sweepY.value = -1e4; }
    }
    // pose blending
    const k = 1 - Math.exp(-dt * this.poseRate);
    for (const [name, j] of Object.entries(this.joints)) {
      const target = this.pose[name] || {};
      const e = this.poseBlend[name];
      e.x += ((target.x || 0) - e.x) * k; e.y += ((target.y || 0) - e.y) * k; e.z += ((target.z || 0) - e.z) * k;
      j.rotation.copy(e);
    }
    // part animations
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      a.t += dt;
      const u = Math.max(0, Math.min(1, a.t / a.dur));
      if (a.out) {
        a.obj.position.lerpVectors(a.from, a.to, u);
        a.obj.scale.setScalar(a.s0 * (1 - u));
        if (u >= 1) { a.obj.removeFromParent(); this.anims.splice(i, 1); }
        continue;
      }
      const c1 = 1.70158, c3 = c1 + 1;
      const e = u <= 0 ? 0 : 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); // ease out back
      a.obj.position.lerpVectors(a.from, a.to, e);
      a.obj.scale.setScalar(a.s0 + (1 - a.s0) * Math.min(1, u * 1.3));
      if (u >= 1) { a.obj.position.copy(a.to); a.obj.scale.setScalar(1); a.done?.(); this.anims.splice(i, 1); }
    }
  }

  get animating() { return this.anims.length > 0; }

  /** The fitted instances for a slot (each one is a child of its joint). */
  getParts(slot: SlotId): THREE.Object3D[] { return this.parts.get(slot) || []; }
  /** The joint a fitted instance hangs from. */
  segOf(inst: THREE.Object3D) { return inst.parent?.name || ''; }

  /** Hide everything except base (for the suit-up sequence). */
  stripAll() {
    for (const [slot, list] of this.parts) { if (slot === 'base') continue; list.forEach((o) => o.removeFromParent()); }
    for (const k of Object.keys(this.current)) if (k !== 'paint') delete (this.current as any)[k];
    for (const k of [...this.parts.keys()]) if (k !== 'base') this.parts.delete(k);
  }

  dispose() { this.root.removeFromParent(); }
}
