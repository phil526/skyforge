import * as THREE from 'three';
import { Suit, POSES, Pose, suitLook, suitRealU } from './suit';
import { World, Box } from './world';
import { input } from './input';
import { sfx } from './audio';
import { Particles, Shockwaves } from './fx';
import { flightParams, Stats } from './parts';
import { comicWordAt } from './comic';
import { GLOW_HDR } from './suit';
import { WeaponFx, Ribbon } from './weaponfx';
import { wsProp } from './wsprops';
import type { CombatHud } from './combathud';

const ORANGE = new THREE.Color('#ffb347'), SPARK = new THREE.Color('#ffd27a'), WATER = new THREE.Color('#e8f6ff');
let boltGeo: THREE.BufferGeometry | null = null, boltCoreGeo: THREE.BufferGeometry | null = null;

const vapourMat = () => new THREE.ShaderMaterial({
  uniforms: { k: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying float vF; varying float vY; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float k; varying float vF; varying float vY; void main(){ float a = pow(1.0 - vF, 1.6) * (1.0 - vY * 0.7) * k; gl_FragColor = vec4(vec3(1.4) * a, a); }',
});

/** the SHIELD dome: see-through blue with a bright rim, a hex pattern and a ripple where a bolt strikes */
const domeMaterial = () => new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0 }, uTime: { value: 0 }, uHit: { value: new THREE.Vector3(0, 0, 1) }, uHitT: { value: 9 }, uReal: suitRealU },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying vec3 vP; varying float vF; void main(){ vP = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
  fragmentShader: `uniform float uK; uniform float uTime; uniform vec3 uHit; uniform float uHitT; uniform float uReal; varying vec3 vP; varying float vF;
    float hexd(vec2 p){ p = abs(p); return max(dot(p, vec2(0.866, 0.5)), p.y); }
    void main(){
      vec2 uv = vec2(atan(vP.x, vP.y) * 2.2, vP.z * 7.0);
      vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5;
      vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
      vec2 g = dot(a, a) < dot(b, b) ? a : b;
      float hex = smoothstep(0.40, 0.47, hexd(g));
      float rim = pow(1.0 - vF, 2.2);
      float edge = smoothstep(0.12, 0.0, vP.z);
      float d = distance(vP, uHit);
      float ring = smoothstep(0.12, 0.0, abs(d - uHitT * 2.2)) * max(0.0, 1.0 - uHitT * 1.6);
      float flash = smoothstep(0.5, 0.0, d) * max(0.0, 1.0 - uHitT * 5.0);
      float scan = 0.5 + 0.5 * sin(vP.z * 30.0 - uTime * 6.0);
      float i = (0.07 + hex * 0.32 + rim * 0.9 + edge * 0.5 + scan * 0.05 + ring * 1.4 + flash * 1.2) * uK;
      // realistic: a clear energy bubble (like the clip): even tint, bright fresnel edge, faint cells
      if (uReal > 0.5) i = (0.1 + hex * 0.05 + pow(1.0 - vF, 3.0) * 1.1 + edge * 0.35 + ring * 0.9 + flash * 0.8) * uK;
      vec3 c = mix(vec3(0.25, 0.75, 1.3), vec3(1.2, 1.6, 1.8), clamp(ring + flash, 0.0, 1.0));
      gl_FragColor = vec4(c * i, i);
    }`,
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
  /** hits it takes to knock out (sentries), 1 if not set */
  hp?: number;
  sentry?: boolean;
  /** damage points left and the full amount (sentries): damage numbers and health bars use them */
  health?: number;
  maxHealth?: number;
  /** (Version 33) kaiju cores: the most one hit can take off (a big laser or bounced bolt is not an instant win), no ramming */
  cap?: number;
  bigT?: number;
  kaiju?: boolean;
}

interface Shot { kind: string; obj: THREE.Object3D; vel: THREE.Vector3; life: number; target?: Target; trail?: boolean; seed: number; age: number; dmg: number; point?: THREE.Vector3 }

const ROLL_TIME = 0.6;

// ---- walking and running on the ground
const WALK_SPEED = 2.6, RUN_SPEED = 7.5;   // m/s for a scale-1 suit (gait blend points)
const JOG_SPEED = 6.5, SPRINT_SPEED = 13;   // ground speeds (Version 20.1: fast and smooth like the clip)
const DASH_TIME = 0.32, DASH_SPEED = 26;
const SKATE_SPEED = 30, SKATE_HOVER = 0.5;   // Version 24: BOOST on the ground hovers the suit just off the floor and it zooms along
const D = Math.PI / 180;
/** gait keyframes for one leg through one stride: [phase 0..1, hip swing forward, knee bend, foot pitch (toes down +)] in degrees.
 *  0 = heel strike, then the foot rolls flat, the body passes over it, the heel lifts, the toes push off and the knee swings through. */
const WALK_KEYS = [[0, 30, 5, -16], [0.12, 24, 18, 0], [0.3, 6, 6, 0], [0.48, -12, 8, 12], [0.6, -16, 38, 36], [0.73, 14, 62, 14], [0.87, 31, 26, -6]];
const RUN_KEYS = [[0, 38, 22, -8], [0.12, 16, 44, 0], [0.34, -28, 16, 32], [0.46, -20, 62, 38], [0.62, 22, 118, 10], [0.8, 52, 70, -10], [0.92, 44, 30, -12]];
function sampleKeys(keys: number[][], u: number) {
  const n = keys.length;
  let i = n - 1;
  for (let k = 0; k < n; k++) if (keys[k][0] > u) { i = k - 1; break; }
  if (i < 0) i = n - 1;
  const k0 = keys[(i - 1 + n) % n], k1 = keys[i], k2 = keys[(i + 1) % n], k3 = keys[(i + 2) % n];
  const t0 = k1[0], t1 = i + 1 < n ? k2[0] : 1;
  const t = (u - t0 + (u < t0 ? 1 : 0)) / (t1 - t0);
  const out = [0, 0, 0];
  for (let c = 1; c < 4; c++) {
    // Catmull-Rom through the keys so the joints move smoothly
    const p0 = k0[c], p1 = k1[c], p2 = k2[c], p3 = k3[c];
    out[c - 1] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t) * D;
  }
  return out;
}
export function gaitAt(u: number, run: number) {
  const w = sampleKeys(WALK_KEYS, u);
  if (run <= 0) return w;
  const r = sampleKeys(RUN_KEYS, u);
  return [w[0] + (r[0] - w[0]) * run, w[1] + (r[1] - w[1]) * run, w[2] + (r[2] - w[2]) * run];
}
/** how far the body travels in one full stride (scale 1): how far the planted ankle sweeps back, over the stance share of the stride */
function strideOf(keys: number[][], stance: number) {
  const z = (u: number) => { const g = sampleKeys(keys, u); return 0.42 * Math.sin(g[0]) + 0.43 * Math.sin(g[0] - g[1]); };
  return (z(0) - z(stance)) / stance;
}
export const GAIT_STRIDE = { walk: strideOf(WALK_KEYS, 0.6), run: strideOf(RUN_KEYS, 0.34) };
export const smooth01 = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };
function mixPose(a: Pose, b: Pose, w: number): Pose {
  if (w <= 0) return a;
  const out: Pose = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const p = a[k] || {}, q = b[k] || {};
    out[k] = { x: (p.x || 0) + ((q.x || 0) - (p.x || 0)) * w, y: (p.y || 0) + ((q.y || 0) - (p.y || 0)) * w, z: (p.z || 0) + ((q.z || 0) - (p.z || 0)) * w };
  }
  return out;
}
/** legs ready and arms out for balance, just before touchdown */
const LAND_PREP: Pose = {
  thigh_L: { x: -0.38, z: 0.13 }, thigh_R: { x: -0.18, z: -0.13 }, shin_L: { x: 0.55 }, shin_R: { x: 0.4 }, foot_L: { x: 0.12 }, foot_R: { x: 0.1 },
  torso: { x: 0.1 }, head: { x: -0.1 },
  upperarm_L: { x: -0.1, z: 0.62 }, upperarm_R: { x: -0.1, z: -0.62 }, forearm_L: { x: -0.45 }, forearm_R: { x: -0.45 },
  wing_L: { z: 0.1 }, wing_R: { z: -0.1 },
};
/** booster hover along the ground: knees soft, one foot a little ahead, hands back with the palms blasting down */
const SKATE: Pose = {
  thigh_L: { x: -0.6, z: 0.1 }, thigh_R: { x: -0.22, z: -0.14 }, shin_L: { x: 0.8 }, shin_R: { x: 0.62 }, foot_L: { x: -0.12 }, foot_R: { x: 0.12 },
  torso: { x: 0.28 }, head: { x: -0.24 },
  upperarm_L: { x: 0.45, z: 0.38 }, upperarm_R: { x: 0.45, z: -0.38 }, forearm_L: { x: -0.2 }, forearm_R: { x: -0.2 },
  wing_L: { z: 0.3 }, wing_R: { z: -0.3 },
};
/** knees bent to soak up a gentle touchdown */
const SOFT_LAND: Pose = {
  thigh_L: { x: -0.95, z: 0.13 }, thigh_R: { x: -0.95, z: -0.13 }, shin_L: { x: 1.5 }, shin_R: { x: 1.5 }, foot_L: { x: -0.55 }, foot_R: { x: -0.55 },
  torso: { x: 0.38 }, head: { x: -0.25 },
  upperarm_L: { x: -0.35, z: 0.5 }, upperarm_R: { x: -0.35, z: -0.5 }, forearm_L: { x: -0.7 }, forearm_R: { x: -0.7 },
  wing_L: { z: -0.2 }, wing_R: { z: 0.2 },
};
/** super landing: left foot planted, right knee and right fist on the ground, left arm out behind, looking up */
const HERO_LAND: Pose = {
  pelvis: { x: 0.12 },
  thigh_L: { x: -1.45, z: 0.18 }, shin_L: { x: 2.05 }, foot_L: { x: -0.72 },
  thigh_R: { x: -0.05, z: -0.1 }, shin_R: { x: 1.75 }, foot_R: { x: 0.25 },
  torso: { x: 0.82, y: 0.12 }, head: { x: -0.85, y: -0.1 },
  upperarm_R: { x: -1.05, z: -0.12 }, forearm_R: { x: -0.08 },
  upperarm_L: { x: 0.8, z: 0.6 }, forearm_L: { x: -0.3 },
  wing_L: { z: -0.9 }, wing_R: { z: 0.9 },
};
/** special attacks every suit has: a homing-missile volley and the big chest laser (seconds) */
export const MISSILE_CD = 4, MEGA_CD = 7;
const MEGA_CHARGE = 0.35, MEGA_FIRE = 1.15, MEGA_LEN = 300;
const AIR_DASH_SPEED = 110, AIR_DASH_TIME = 0.4;
/** aim mode (Version 20): the wrist blasters' magazine, reload time, how many targets can be locked and how long a lock takes */
export const MAG = 40;
const RELOAD = 1.3, MAX_LOCK = 4, LOCK_TIME = 0.45;
interface LockState { t: Target; k: number; on: boolean; out: number; obj: THREE.Object3D }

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
  private boostEmpty = false;
  /** barrel roll: time into the roll (<0 = not rolling), direction (+1 right, -1 left) */
  private missileCd = 0; private megaCd = 0; private megaT = -1;
  private flyHeld = false; private hoverT = 0;
  private volley: { t: number; dir: THREE.Vector3; target?: Target; side: number; point?: THREE.Vector3 }[] = [];
  // ---- aim mode: over-the-shoulder camera, crosshair, ammo, lock-on
  aiming = false; aimK = 0; aimPitch = 0;
  ammo = MAG; reloadT = 0; reloadDur = RELOAD; private idleFireT = 0;
  aimPoint = new THREE.Vector3(); aimTarget: Target | null = null;
  locks: LockState[] = [];
  private walkS = 0;
  /** the combat HUD (damage numbers, hit marker); main.ts sets it */
  chud: CombatHud | null = null;
  private mega: THREE.Group | null = null; private megaGlow: THREE.Mesh | null = null;
  private rollT = -1; private rollDir = 1; private rollCd = 0; private lastSide = 1; rollA = 0;
  /** Version 30: aiming in the air, BOOST with the stick left or right dashes sideways (then strafes fast while held) */
  airDashT = -1; private airDashDir = 0; private airDashCd = 0; private dashSideWas = 0; private boostWas = false; assistW = 0;
  landed = false;
  /** rising air and other pushes from the world (m/s), set each frame by the flight fun */
  wind = new THREE.Vector3();
  /** barrel rolls finished (stunt counter) */
  rolls = 0;
  /** a burst of speed from a boost gate */
  kick(v: number) { this.speed += v; this.boostTank = 1; }
  params: ReturnType<typeof flightParams>;
  gadget: string;
  weapon: string;
  cam: 'chase' | 'helmet' = 'chase';
  camera: THREE.PerspectiveCamera;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camPrev = new THREE.Vector3();
  private lookYaw = 0; private lookPitch = 0;
  shake = 0;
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
  // ---- SHIELD (every suit): a blue half-dome held up in front that blocks and bounces sentry bolts
  shieldOn = false;
  shieldEnergy = 1;
  private shieldLock = false; shieldHoldT = 0; private shieldWas = false;
  private dome: THREE.Mesh; private domeMat: THREE.ShaderMaterial;
  private domeK = 0; private domeR = 2.1;
  private aimDir = new THREE.Vector3(0, 0, 1);
  /** 0..1 red edge on the screen after a bolt hits the suit */
  hurtT = 0;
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
  // ---- weapon and boost effects
  wfx: WeaponFx;
  /** the Blender wrist blasters on both forearms (the regular gun every suit has) */
  private blasters: THREE.Object3D[] = [];
  private blastCd = 0; private blastSide = 0; private pewCd = 0; private firingT = 0;
  private recoil = [0, 0];
  private boltMat: THREE.MeshBasicMaterial; private boltCoreMat: THREE.MeshBasicMaterial;
  /** white screen flash the picture pass should show (main.ts takes it) */
  flashReq = 0;
  private wobbleT = 0; private kickT = 0; private kickRing = -1;
  private ribbons: Ribbon[] = [];
  private glowBase = new THREE.Color(); private glowPushed = false;
  private beeps: { t: number; n: number }[] = [];
  private megaEnd = new THREE.Vector3(); private megaFrom = new THREE.Vector3();
  private boomSfxCd = 0;
  private rockT = 0;
  // ---- walking on the ground
  private walkBack = false; private camSide = 0; private dashT = -1; private dashCd = 0; private dashF = 0; private dashS = 0; private hipYaw = 0;
  private walkV = 0; private walkPh = 0; private liftT = 0; private braked = false;
  private gaitAmp = 0; private gaitRun = 0; private hop = 0; private rootDrop = 0;
  /** 0..1 how far into the booster hover (BOOST on the ground) */
  skateK = 0; private skating = false; private carve = 0;
  // landing: coming down (STOP or FLY off), how high the drop started, the touchdown animation
  private descending = false; private dropTop = 0; private landT = -1; private landHard = false;
  private marker: THREE.Group; private markerMat: THREE.MeshBasicMaterial;
  private dents: { m: THREE.Mesh; t: number }[] = [];
  /** set for one frame when the suit touches down (main.ts switches the touch FLY button off) */
  justLanded = false;
  /** 0..1 how much the suit is walking (for hints) */
  get walking() { return this.landed; }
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
    this.domeR = (gadget === 'shield' ? 2.6 : 2.1) * scale;
    this.domeMat = domeMaterial();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(this.domeR, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.5).rotateX(Math.PI / 2), this.domeMat);
    this.dome.visible = false; this.dome.renderOrder = 5; this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.wfx = new WeaponFx(scene, scale);
    // landing marker: a glowing target ring on the ground under the suit while it comes down
    this.markerMat = new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide });
    this.marker = new THREE.Group();
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), this.markerMat));
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 32).rotateX(-Math.PI / 2), this.markerMat));
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.32).rotateX(-Math.PI / 2), this.markerMat);
      const a = i * Math.PI / 2; tick.position.set(Math.sin(a) * 1.25, 0, Math.cos(a) * 1.25); tick.rotation.y = a;
      this.marker.add(tick);
    }
    this.marker.visible = false;
    scene.add(this.marker);
    const gc = suit.mats.glow.color.clone().multiplyScalar(1 / GLOW_HDR);
    this.boltMat = new THREE.MeshBasicMaterial({ color: gc.clone().multiplyScalar(1.6), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.boltCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    // wrist blasters, strapped to the outside of each forearm, barrel along the arm past the fist
    const heavy = suit.current.arms === 'heavy';
    for (const [side, sx] of [['L', 1], ['R', -1]] as [string, number][]) {
      const b = wsProp('ws_blaster');
      b.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -sx), new THREE.Vector3(sx, 0, 0), new THREE.Vector3(0, -1, 0)));
      b.position.set(sx * (heavy ? 0.13 : 0.098), -0.19, heavy ? 0.0 : 0.005);
      b.userData.base = b.position.clone();
      b.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      suit.joints['forearm_' + side].add(b);
      this.blasters.push(b);
    }
    // light trails from both hands and both feet while boosting
    const tc = gc.clone().lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(1.4);
    for (let i = 0; i < 4; i++) { const r = new Ribbon(22, (i < 2 ? 0.07 : 0.09) * scale, tc, 0.2); this.ribbons.push(r); scene.add(r.mesh); }
  }

  spawn(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p); this.yaw = yaw; this.pitch = 0.05; this.speed = 22; this.tilt = 1; this.vel.set(0, 0, 0);
    this.graceT = 1.5; this.boostTank = 1; this.landed = false;
    this.camPos.copy(p).add(new THREE.Vector3(-Math.sin(yaw) * 9, 3, -Math.cos(yaw) * 9));
    this.camLook.copy(p);
    this.camPrev.copy(p);
  }

  /** start standing on the ground (after the walk-in): suit middle at p, camera handed over from the intro */
  spawnStanding(p: THREE.Vector3, yaw: number, camPos: THREE.Vector3, camLook: THREE.Vector3, grace = 1.5) {
    this.pos.copy(p); this.yaw = yaw; this.pitch = 0; this.speed = 0; this.tilt = 0; this.bank = 0; this.vel.set(0, 0, 0);
    this.graceT = grace; this.boostTank = 1; this.landed = true; this.landT = -1; this.walkV = 0; this.descending = false; this.liftT = 0;
    this.camPos.copy(camPos); this.camLook.copy(camLook); this.camPrev.copy(p);
  }

  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  /** where shots and specials go: the crosshair while aiming, the helmet view, or straight ahead */
  shotDir(out = new THREE.Vector3()) {
    if (this.aimK > 0.5 || this.cam === 'helmet') return this.camera.getWorldDirection(out);
    return this.forward(out);
  }
  /** the aim direction from the suit's heading and the aim pitch */
  sight(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), Math.cos(this.yaw) * Math.cos(this.aimPitch));
  }
  get speed01() { return Math.min(1, this.speed / (this.params.topSpeed * this.params.boostMult)); }

  /** Kilometres per hour shown on the HUD (exaggerated for fun). */
  get kmh() { return Math.round(this.speed * 3.6 * 2.2); }

  fire(press: boolean) {
    if (!press) return;
    const fwd = this.shotDir();
    this.firingT = 0.35; this.idleFireT = 0;
    const aimed = this.aimK > 0.5;
    // wrist blasters: a bolt every 0.12 s, left and right in turn, 40 to a magazine
    if (this.blastCd <= 0 && this.reloadT <= 0 && this.ammo > 0) {
      this.blastCd = 0.12;
      this.ammo--;
      if (this.ammo <= 0) this.startReload();
      const side = this.blastSide; this.blastSide ^= 1;
      const b = this.blasters[side];
      const mz = (b.userData.muzzle as number[] | undefined) || [0, 0, 0.2];
      const muzzle = b.localToWorld(new THREE.Vector3(mz[0], mz[1], mz[2] + 0.02));
      // a little help aiming: bolts bend towards a target close to straight ahead
      let dir: THREE.Vector3;
      if (aimed) {
        // aiming: every bolt flies from the wrist to the point under the crosshair, with a tiny spread
        const to = this.aimTarget && this.aimTarget.alive ? this.aimTarget.obj.position : this.aimPoint;
        dir = to.clone().sub(muzzle).normalize();
        dir.x += (Math.random() - 0.5) * 0.008; dir.y += (Math.random() - 0.5) * 0.008; dir.z += (Math.random() - 0.5) * 0.008; dir.normalize();
      } else {
        const aim = this.pickTarget(muzzle, fwd, 1, 0.12, 220)[0];
        dir = aim ? aim.obj.position.clone().sub(muzzle).normalize() : fwd.clone();
      }
      this.launch('bolt', muzzle, dir.multiplyScalar(220 + this.speed));
      this.wfx.flash(muzzle, this.boltMat.color, 1.3 * this.scale, 0.07);
      // a hot spark kicks out of the side vent and drops away
      const out = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).multiplyScalar(side ? 1 : -1);
      const ev = out.multiplyScalar(5 + Math.random() * 3).add(new THREE.Vector3(0, 3 + Math.random() * 2, 0)).addScaledVector(this.vel, 0.85);
      this.wfx.sparks.emit(muzzle, ev, 0.55, SPARK, 0.22 * this.scale, 0.6, 22);
      this.recoil[side] = 1;
      sfx.pew(side ? 1 : -1);
      if (!aimed && this.pewCd <= 0) { this.pewCd = 1.4; this.word('PEW-PEW!', muzzle.clone().addScaledVector(fwd, 7).add(new THREE.Vector3(0, 1.6 * this.scale, 0)), { size: 34, fill: '#bff9ff', burst: '#1fd8ff' }); }
    }
    // a weapon part adds its own special shot on top
    if (this.weapon === 'none' || this.fireCd > 0) return;
    const muzzle = this.suit.muzzleObj.getWorldPosition(new THREE.Vector3());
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

  private startReload() {
    if (this.reloadT > 0) return;
    this.reloadT = this.reloadDur = RELOAD;
    sfx.blip(700, 0.06); sfx.clunk(2.2);
  }

  /** what is under the crosshair: the nearest target along the camera's ray (a little forgiving), else the ground, else far away */
  private updateAim() {
    const cam = this.camera;
    const o = cam.position, d = cam.getWorldDirection(tmpV2);
    let best = 400, hitT: Target | null = null;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const rel = tmpV.copy(t.obj.position).sub(o);
      const along = rel.dot(d);
      if (along < 3 || along > best) continue;
      const off2 = rel.lengthSq() - along * along;
      const r = t.radius * 1.35 + along * 0.012;
      if (off2 < r * r) { best = along; hitT = t; }
    }
    let far = best;
    for (let s = 4; s < far; s += 4) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (y < Math.max(0, this.world.groundAt(x, z))) { far = s; hitT = null; break; }
    }
    this.aimTarget = hitT;
    this.aimPoint.copy(o).addScaledVector(d, far);
  }

  /** lock-on while aiming: a target near the crosshair is locked after about half a second (up to four) */
  private lockStep(dt: number) {
    const aimed = this.aimK > 0.5;
    const o = this.camera.position, d = this.camera.getWorldDirection(tmpV2);
    for (let i = this.locks.length - 1; i >= 0; i--) if (!this.locks[i].t.alive) this.locks.splice(i, 1);
    if (!aimed) {
      for (let i = this.locks.length - 1; i >= 0; i--) { const l = this.locks[i]; l.k -= dt * 3; if (l.k <= 0) this.locks.splice(i, 1); }
      return;
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const rel = tmpV.copy(t.obj.position).sub(o);
      const dist = rel.length();
      const ang = dist > 1 ? rel.multiplyScalar(1 / dist).angleTo(d) : 9;
      let l = this.locks.find((x) => x.t === t);
      const inCone = dist > 6 && dist < 260 && ang < 0.17 + t.radius / Math.max(dist, 1);
      if (inCone) {
        if (!l) { if (this.locks.length >= MAX_LOCK) continue; l = { t, k: 0, on: false, out: 0, obj: t.obj }; this.locks.push(l); }
        l.out = 0;
        if (!l.on) {
          l.k += dt / LOCK_TIME;
          if (l.k >= 1) { l.k = 1; l.on = true; sfx.lockBeep(this.locks.filter((x) => x.on).length - 1); }
        }
      } else if (l) {
        if (l.on) {
          // a locked target stays locked while it is still roughly on screen
          if (ang > 0.75 || dist > 300) { l.out += dt; if (l.out > 0.5) this.locks.splice(this.locks.indexOf(l), 1); }
        } else { l.k -= dt * 2.5; if (l.k <= 0) this.locks.splice(this.locks.indexOf(l), 1); }
      }
    }
  }

  /** soft aim assist (Version 30): the target nearest the crosshair inside a small cone pulls the aim a little */
  private aimAssist(dt: number): { dy: number; dp: number } | null {
    const o = this.camera.position, d = this.camera.getWorldDirection(tmpV2);
    let best: Target | null = null, bestW = 0;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const rel = tmpV.copy(t.obj.position).sub(o);
      const dist = rel.length();
      if (dist < 8 || dist > 220) continue;
      const cone = 0.13 + Math.min(0.12, (t.radius * 1.4) / dist);
      const ang = rel.multiplyScalar(1 / dist).angleTo(d);
      if (ang > cone) continue;
      const w = 1 - ang / cone;
      if (w > bestW) { bestW = w; best = t; }
    }
    this.assistW += (bestW - this.assistW) * (1 - Math.exp(-dt * 8));
    if (!best) return null;
    const rel = tmpV.copy(best.obj.position).sub(o).normalize();
    let dy = Math.atan2(rel.x, rel.z) - Math.atan2(d.x, d.z); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const dp = Math.asin(Math.max(-1, Math.min(1, rel.y))) - Math.asin(Math.max(-1, Math.min(1, d.y)));
    const k = (1 - Math.exp(-dt * 3.2)) * Math.min(1, bestW * 1.6) * 0.65;
    return { dy: dy * k, dp: dp * k };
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

  private launch(kind: string, p: THREE.Vector3, v: THREE.Vector3, target?: Target, point?: THREE.Vector3) {
    let obj: THREE.Object3D;
    if (kind === 'plasma') {
      obj = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: '#7dfcff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }));
    } else if (kind === 'bolt') {
      // tracer bolt: a stretched glow in the suit's light colour with a white-hot core
      if (!boltGeo) { boltGeo = new THREE.CylinderGeometry(0.16, 0.16, 5, 6, 1).rotateX(Math.PI / 2).translate(0, 0, -2); boltCoreGeo = new THREE.CylinderGeometry(0.06, 0.06, 4.4, 5, 1).rotateX(Math.PI / 2).translate(0, 0, -1.8); }
      obj = new THREE.Mesh(boltGeo, this.boltMat);
      obj.add(new THREE.Mesh(boltCoreGeo!, this.boltCoreMat));
      obj.scale.setScalar(this.scale);
    } else {
      // the finned missile built in Blender, with a glowing tail
      obj = new THREE.Group();
      const m = wsProp('ws_missile');
      m.scale.setScalar(kind === 'missile' ? 1.3 : 1.05);
      obj.add(m);
      const g = this.wfx.glowSprite('#ffb347', 0.9);
      g.position.z = -0.45 * (kind === 'missile' ? 1.3 : 1.05);
      obj.add(g); obj.userData.glow = g;
      obj.scale.setScalar(this.scale);
    }
    obj.position.copy(p);
    if (kind !== 'plasma') obj.lookAt(tmpV.copy(p).add(v));
    this.scene.add(obj);
    const dmg = kind === 'bolt' ? 55 + Math.random() * 25 : kind === 'missile' ? 270 + Math.random() * 60 : kind === 'rocket' ? 320 : 360;
    this.shots.push({ kind, obj, vel: v.clone(), life: kind === 'missile' ? 4 : kind === 'bolt' ? 0.9 : 3, target, trail: kind !== 'bolt', seed: Math.random() * 10, age: 0, dmg, point });
  }

  /** a hit for `dmg` points (0 = the old rule: sentries take two hits, everything else pops) */
  hit(t: Target, dmg = 0, crit = false) {
    if (!t.alive) return;
    if (t.cap) {
      if (dmg >= 9999) { if (this.t - (t.bigT ?? -9) < 0.3) return; t.bigT = this.t; }
      dmg = dmg <= 0 ? t.cap * 0.5 : Math.min(dmg, t.cap);
    }
    if (t.health !== undefined) {
      const n = Math.round((dmg > 0 ? dmg : (t.maxHealth || 560) * 0.55 + 10) * (crit ? 1.5 : 1));
      t.health -= n;
      const kill = t.health <= 0;
      this.chud?.damage(t.obj.position, n, crit, kill);
      this.chud?.hitMark(kill);
      if (!kill) {
        this.wfx.flash(t.obj.position, crit ? '#ffe28a' : '#ffd27a', (n > 150 ? 2.6 : 1.4) * this.scale, 0.07);
        this.wfx.sparks.burst(t.obj.position, n > 150 ? 10 : 4, 12 * this.scale, SPARK, 0.3 * this.scale, 0.3, 6);
        if (n > 150) sfx.clunk(1.6); else sfx.blip(crit ? 3200 : 2500, 0.035);
        return;
      }
    } else if (t.hp && t.hp > 1) {
      // armoured: a spark and a clank until the last hit
      t.hp--;
      this.wfx.flash(t.obj.position, '#ffd27a', 2.2 * this.scale, 0.08);
      this.wfx.sparks.burst(t.obj.position, 8, 14 * this.scale, SPARK, 0.35 * this.scale, 0.35, 6);
      sfx.clunk(1.6);
      return;
    }
    if (t.health === undefined) {
      if (t.kind === 'drone' && dmg > 0) this.chud?.damage(t.obj.position, Math.round(dmg * (crit ? 1.5 : 1)), crit, true);
      this.chud?.hitMark(true);
    }
    t.alive = false;
    const p = t.obj.position;
    // a white flash and a burst of sparks on every hit
    this.wfx.flash(p, '#ffffff', t.radius * 2.6 + 2 * this.scale, 0.12);
    this.wfx.sparks.burst(p, 16, 22 * this.scale, SPARK, 0.45 * this.scale, 0.45, 8);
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
      if (!t.alive || t.cap) continue;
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
    // two nested cones: a big outer one that peels away behind and a tighter bright one
    for (const [r, l, k] of [[4.6, 9, 1], [2.6, 5, 0.8]]) {
      const g = new THREE.ConeGeometry(r * sc, l * sc, 32, 1, true);
      const m = new THREE.Mesh(g, vapourMat());
      m.quaternion.setFromUnitVectors(UP, this.forward());
      m.position.copy(this.pos).addScaledVector(this.forward(), -1.6 * sc * k);
      m.userData.k = k;
      this.scene.add(m);
      this.vapours.push({ m, t: 0 });
    }
  }

  /** Barrel roll the way you are steering (or the way you last steered). */
  roll() {
    if (this.landed) return this.dash();
    if (this.rollT >= 0 || this.rollCd > 0) return false;
    const lx = input.state.lx;
    this.rollDir = Math.abs(lx) > 0.2 ? Math.sign(lx) : this.lastSide;
    this.rollT = 0; this.rollCd = ROLL_TIME + 0.25;
    sfx.flyby(this.rollDir, Math.min(1, this.speed / 60));
    return true;
  }
  get rolling() { return this.rollT >= 0; }

  /** on the ground: a quick evade dash the way the stick points (sideways if it is centred) */
  dash() {
    if (this.dashCd > 0 || (this.landT >= 0 && this.landT < 0.3)) return false;
    const s = input.state;
    let f = s.ly, sd = s.lx - s.kx;
    const l = Math.hypot(f, sd);
    if (l < 0.25) { f = 0; sd = this.lastSide; } else { f /= l; sd /= l; }
    this.dashF = f; this.dashS = sd; this.dashT = 0; this.dashCd = 0.55;
    const sc = this.scale;
    sfx.whoosh(); sfx.hiss(0.25);
    this.kickT = 0.35; this.shake = Math.max(this.shake, 0.18);
    // a burst of dust and a thruster puff kicked out the other way
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const dx = fx * f - fz * sd, dz = fz * f + fx * sd;
    const gy = this.pos.y - 1.0 * sc;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.dust.emit(new THREE.Vector3(this.pos.x + Math.cos(a) * 0.5, gy + 0.2, this.pos.z + Math.sin(a) * 0.5), new THREE.Vector3(-dx * (6 + Math.random() * 5) + Math.cos(a) * 2, 0.8 + Math.random() * 1.5, -dz * (6 + Math.random() * 5) + Math.sin(a) * 2), 0.7, new THREE.Color('#d8c9a0'), 1.3 * sc, 2.4, -0.4);
    }
    for (let i = 0; i < 6; i++) this.wfx.smoke.emit(this.pos.clone().add(new THREE.Vector3(-dx * 0.6, -0.2, -dz * 0.6)), new THREE.Vector3(-dx * 9, 1, -dz * 9), { size: 0.5 * sc, grow: 2 * sc, life: 0.5, alpha: 0.3, spread: 0.6 });
    this.wfx.flash(this.pos.clone().add(new THREE.Vector3(-dx * 0.5, 0, -dz * 0.5)), '#7ff6ff', 1.6 * sc, 0.1);
    return true;
  }

  /** 0..1 how recharged the special attacks are (for the button fill) */
  get missileReady() { return 1 - Math.max(0, this.missileCd) / MISSILE_CD; }
  get megaReady() { return this.megaT >= 0 ? 0 : 1 - Math.max(0, this.megaCd) / MEGA_CD; }

  /** SPECIAL (one button): homing missiles when something is locked on or in front, otherwise the big laser */
  special() {
    const locked = this.locks.some((l) => l.on);
    const ahead = locked || (this.aimK <= 0.5 && this.pickTarget(this.pos, this.shotDir(), 1, 0.9, 240).length > 0);
    if (ahead && this.homingMissiles()) return true;
    if (this.bigLaser()) return true;
    return this.homingMissiles();
  }
  get specialReady() { return Math.max(this.missileReady, this.megaReady); }

  /** Homing-missile volley: six missiles that lock on to the targets ahead (fly on and pop if none). */
  homingMissiles() {
    if (this.missileCd > 0) return false;
    if (this.aimK > 0.5) return this.aimMissiles();
    this.missileCd = MISSILE_CD;
    const fwd = this.shotDir();
    const aim = this.pickTarget(this.pos, fwd, 6, 0.9, 240);
    // brackets snap onto each target in turn with a beep, then the missiles go
    aim.forEach((t, i) => { this.wfx.lock(t, i * 0.06, 4.5); this.beeps.push({ t: i * 0.06, n: i }); });
    const wait = aim.length ? 0.12 + aim.length * 0.06 : 0.05;
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      // fan out ahead (a little up and to the sides) so the smoke trails curl across the view
      const sideV = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).multiplyScalar(side * (0.15 + Math.random() * 0.3));
      const dir = fwd.clone().add(sideV).add(new THREE.Vector3(0, 0.1 + Math.random() * 0.18, 0)).normalize();
      this.volley.push({ t: wait + i * 0.08, dir, target: aim.length ? aim[i % aim.length] : undefined, side });
    }
    this.punchT = 0.4;
    if (!aim.length) sfx.blip(1400, 0.08);
    this.word('LOCK ON!', this.pos.clone().addScaledVector(fwd, 8).add(new THREE.Vector3(0, 2, 0)), { size: 40, fill: '#ffb347', burst: '#ff5a2a' }, true);
    return true;
  }

  /** Aim mode: two shoulder missiles for every locked target (up to eight), or four at the crosshair if nothing is locked. */
  private aimMissiles() {
    this.missileCd = MISSILE_CD;
    const locked = this.locks.filter((l) => l.on).map((l) => l.t);
    const up = new THREE.Vector3(0, 1, 0), sight = this.camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const n = locked.length ? locked.length * 2 : 4;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      // they leave the shoulder pods upwards and outwards, then curl round on to the target
      const dir = sight.clone().multiplyScalar(0.85).addScaledVector(up, 0.42 + Math.random() * 0.2).addScaledVector(right, side * (0.35 + Math.random() * 0.25)).normalize();
      this.volley.push({ t: 0.04 + i * 0.07, dir, side, target: locked.length ? locked[Math.floor(i / 2)] : undefined, point: locked.length ? undefined : this.aimPoint.clone() });
    }
    this.locks.length = 0;
    this.punchT = 0.4; this.shake = Math.max(this.shake, 0.15);
    if (!locked.length) sfx.blip(1400, 0.08);
    return true;
  }

  /** The big laser: a short charge, then a huge beam from the chest core that hits everything along it. */
  bigLaser() {
    if (this.megaCd > 0 || this.megaT >= 0) return false;
    this.megaT = 0; this.megaCd = MEGA_CD;
    sfx.powerHum(MEGA_CHARGE); sfx.chargeUp(MEGA_CHARGE);
    if (!this.glowPushed) { this.glowBase.copy(this.suit.mats.glow.color); this.glowPushed = true; }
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
    for (let i = this.beeps.length - 1; i >= 0; i--) { const b = this.beeps[i]; b.t -= dt; if (b.t <= 0) { sfx.lockBeep(b.n); this.beeps.splice(i, 1); } }
    // missiles leave one after another, from alternate shoulders
    for (let i = this.volley.length - 1; i >= 0; i--) {
      const v = this.volley[i]; v.t -= dt;
      if (v.t > 0) continue;
      const right = tmpV.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
      const p = this.pos.clone().addScaledVector(right, v.side * 0.5 * this.scale).add(new THREE.Vector3(0, 0.4 * this.scale, 0));
      this.launch('missile', p, v.dir.clone().multiplyScalar((v.point || this.aimK > 0.5 ? 24 : 45) + this.speed), v.target, v.point);
      this.wfx.flash(p, '#ffcf8a', 1.6 * this.scale, 0.1);
      if (v.side > 0) sfx.whoosh();
      this.volley.splice(i, 1);
    }
    if (this.megaT < 0 || !this.mega || !this.megaGlow) return;
    this.megaT += dt;
    const fwd = this.shotDir();
    const from = this.pos.clone().addScaledVector(fwd, 0.7 * this.scale);
    const sc = this.scale;
    this.punchT = 0.3;
    this.megaGlow.position.copy(from);
    if (this.megaT < MEGA_CHARGE) {
      // charging: sparks are pulled into the chest core, which glows brighter and brighter
      const k = this.megaT / MEGA_CHARGE;
      this.megaGlow.scale.setScalar((0.1 + k * 0.45) * sc * (1 + Math.sin(this.t * 60) * 0.1));
      this.suit.glowMul = 1 + k * 2.5;
      const col = this.boltMat.color;
      for (let i = 0; i < 5; i++) {
        const r = tmpV.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar((1.6 + Math.random() * 1.2) * sc);
        const p = tmpV2.copy(from).add(r);
        const life = 0.18 + Math.random() * 0.1;
        this.wfx.sparks.emit(p, r.clone().multiplyScalar(-1 / life).add(this.vel), life, Math.random() < 0.3 ? new THREE.Color(1.5, 1.5, 1.5) : col, (0.18 + Math.random() * 0.15) * sc, 0, 0);
      }
      return;
    }
    const ft = this.megaT - MEGA_CHARGE;
    if (!this.mega.visible) {
      this.mega.visible = true; this.shake = 0.7;
      sfx.bassHit(1.2); sfx.zap(); sfx.rumble(MEGA_FIRE);
      this.wfx.flash(from, '#ffffff', 5 * sc, 0.2); this.flashReq = Math.max(this.flashReq, 0.35);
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
    this.suit.glowMul = 1 + 2.5 * fade;
    // everything within the beam pops
    const end = from.clone().addScaledVector(fwd, len);
    this.megaFrom.copy(from); this.megaEnd.copy(end);
    // spiral rings run along the beam; where it meets land or sea it scorches, sparks and steams
    this.wfx.beamRings(from, fwd, len, fade, this.t);
    if (len < MEGA_LEN) {
      const gy = this.world.groundAt(end.x, end.z);
      this.wfx.scorchAt(tmpV2.set(end.x, Math.max(gy, 0), end.z), gy < 0.2, dt);
    }
    const seg = new THREE.Line3(from, end), close = new THREE.Vector3();
    for (const t of this.targets) {
      if (!t.alive) continue;
      seg.closestPointToPoint(t.obj.position, true, close);
      if (close.distanceTo(t.obj.position) < t.radius + 2.2 * sc) this.hit(t, 9999);
    }
    if (Math.random() < 0.6) this.particles.burst(end, 4, 10, new THREE.Color('#9ff8ff'), 0.9, 0.4);
    if (ft >= MEGA_FIRE) {
      this.megaT = -1; this.mega.removeFromParent(); this.megaGlow.removeFromParent();
      this.wfx.beamRings(from, fwd, len, 0, this.t);
      this.wfx.afterglow(this.megaFrom, this.megaEnd);
      this.suit.glowMul = 1; this.glowPushed = false;
    }
  }

  update(dt: number, boxes: Box[]) {
    const sc = this.scale;
    this.t += dt;
    this.wordCd -= dt;
    this.graceT -= dt; this.fireCd -= dt; this.bumpCd -= dt; this.punchT -= dt;
    this.blastCd -= dt; this.pewCd -= dt; this.firingT -= dt; this.boomSfxCd -= dt; this.wobbleT -= dt; this.kickT -= dt;
    const s = input.state;
    const P = this.params;
    // --- aim mode: the right stick turns the suit and tilts the aim, the camera moves over the shoulder
    this.aiming = s.aim && this.rollT < 0;
    this.aimK += ((this.aiming ? 1 : 0) - this.aimK) * (1 - Math.exp(-dt * 10));
    if (this.aiming) {
      // soft aim assist: near a target the crosshair slows down a little and drifts gently onto it
      const as = this.aimAssist(dt);
      const fr = 1 - 0.35 * this.assistW;
      this.yaw -= s.rx * 2.1 * dt * fr;
      this.aimPitch = Math.max(-0.6, Math.min(0.8, this.aimPitch + s.ry * 1.5 * dt * fr));
      if (as) { this.yaw += as.dy; this.aimPitch = Math.max(-0.6, Math.min(0.8, this.aimPitch + as.dp)); }
    } else { this.aimPitch += (0 - this.aimPitch) * (1 - Math.exp(-dt * 4)); this.assistW = 0; }
    const aimAir = this.aiming && !this.landed;
    // ammo: reload when empty, and top up by itself after a short rest from firing
    this.idleFireT += dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.ammo = MAG; sfx.clunk(1.9); } }
    else if (this.idleFireT > 1.6 && this.ammo < MAG) this.ammo = MAG; // a short rest from firing tops the magazine up quietly
    // --- boost: it lasts as long as the button is held and there is fuel. When the tank runs dry it
    // switches off smoothly and stays off until the button is let go, so it never stutters on and off.
    if (!s.boost) { this.boostEmpty = false; this.boomed = false; }
    if (this.boosting && this.boostTank <= 0) {
      this.boostEmpty = true;
      sfx.hiss(0.3);
    }
    const wantBoost = s.boost && !this.boostEmpty && (this.boosting || this.boostTank > 0.08) && !this.landed && !this.aiming && s.brake < 0.1 && (s.thrust > 0.1 || this.speed > 8);
    if (wantBoost && !this.boosting) {
      sfx.whoosh(); if (this.t - this.boostSaidT > 60) { this.boostSaidT = this.t; sfx.speak('c_boost'); }
      // boost kick: the camera punches out, energy rings burst out behind the suit
      this.kickT = 0.5; this.kickRing = 0.12; this.shake = Math.max(this.shake, 0.3);
      this.boostRing(6);
    }
    this.boosting = wantBoost;
    if (this.boosting) this.boostTank = Math.max(0, this.boostTank - dt / P.boostTank);
    else this.boostTank = Math.min(1, this.boostTank + dt / (P.boostTank * 0.8)); // refills as quickly as the old, smaller tank
    // --- speed
    const thrust = this.landed ? 0 : this.boosting ? 1 : s.thrust;
    let target = thrust * P.topSpeed * (this.boosting ? P.boostMult : 1);
    target = Math.min(target, this.speedCap);
    // aiming in the air stops the suit like STOP does and holds it in a hover
    // letting go of FLY in the air brakes the suit to a hover for a moment, then it comes down to land
    const letGo = s.thrust < 0.1 && !this.boosting && !this.landed && this.liftT <= 0;
    if (letGo && this.flyHeld) this.hoverT = 0.7;
    this.flyHeld = s.thrust >= 0.1;
    if (!letGo) this.hoverT = 0; else if (this.speed < 9) this.hoverT -= dt;
    const braking = (s.brake > 0.1 || aimAir || letGo) && !this.landed;
    if (braking) target = 0;
    // STOP is a hard air-brake: full speed to a hover in about half a second
    const rate = target > this.speed ? P.accel * (this.boosting ? 2.2 : 1) : (braking ? (letGo && !aimAir && s.brake < 0.1 ? 100 : 90 + 260 * Math.max(s.brake, aimAir ? 0.5 : 0)) : 14);
    if (!this.landed) this.speed += Math.sign(target - this.speed) * Math.min(Math.abs(target - this.speed), rate * dt);
    if (braking && !this.braked && this.speed > 18) {
      // air-brake kick: a jolt, a hiss and puffs of air thrown out in front
      this.shake = Math.max(this.shake, 0.35); sfx.hiss();
      const f = this.forward();
      for (let i = 0; i < 10; i++) this.wfx.smoke.emit(this.pos.clone().addScaledVector(f, 1.2 * this.scale), f.clone().multiplyScalar(this.speed * 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8)), { size: 0.8 * this.scale, grow: 2.5 * this.scale, life: 0.7, alpha: 0.35, spread: 2 });
      this.word('SCREECH!', this.pos.clone().addScaledVector(f, 5).add(new THREE.Vector3(0, 1.5 * this.scale, 0)), { size: 38, fill: '#ffffff', burst: '#ff5a2a' });
    }
    this.braked = braking;
    // sonic boom: exactly one boom for each press of BOOST; it re-arms only when the button is let go
    const boomSpeed = P.topSpeed * P.boostMult * 0.93;
    if (this.boosting && !this.boomed && this.speed > boomSpeed) {
      this.boomed = true; this.shake = 0.8;
      this.waves.spawn(this.pos.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.forward()), '#ffffff', 14, 0.7);
      this.waves.spawn(this.pos.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.forward()), '#40f2ff', 9, 0.5);
      this.waves.spawn(this.pos.clone(), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.forward()), '#ffffff', 22, 1.0);
      sfx.sonic();
      if (!this.sonicSaid) { this.sonicSaid = true; sfx.speak('c_sonic'); }
      this.vapour();
      this.wobbleT = 0.7; this.flashReq = Math.max(this.flashReq, 0.18);
      // low over the sea the boom throws up a ring of spray
      const gy = this.world.groundAt(this.pos.x, this.pos.z);
      if (gy < 0.2 && this.pos.y < 15 * this.scale) this.wfx.sprayRing(this.pos, 1.3);
      this.word('SONIC BOOM!', this.pos.clone().addScaledVector(this.forward(), 6), { size: 50, fill: '#ffffff', burst: '#40f2ff' }, true);
    }
    // --- take off from the ground with FLY
    this.liftT -= dt; this.justLanded = false;
    if (this.landT >= 0) { this.landT += dt; if (this.landT > 1.2) this.landT = -1; }
    if (this.landed && s.thrust > 0.1 && s.brake < 0.1 && (this.landT < 0 || this.landT > (this.landHard ? 0.4 : 0.12))) {
      this.landed = false; this.liftT = 0.9; this.walkV = 0; this.walkS = 0; this.landT = -1; this.skateK = 0; this.skating = false;
      this.vel.y = 9 * this.scale; this.speed = 3; this.pos.y += 0.1; this.pitch = 0.5;
      sfx.whoosh(); this.word('LIFT OFF!', this.pos.clone().add(new THREE.Vector3(0, 2.5 * this.scale, 0)), { size: 40, fill: '#ffd23a', burst: '#1fd8ff' }, true);
    }
    // --- steering
    const flying = this.speed > 7;
    if (this.landed) this.walkStep(dt); else {
    const turn = P.turnRate * (flying ? 1 : 1.6) * (this.boosting ? 0.8 : 1);
    if (!aimAir) this.yaw -= s.lx * turn * dt;
    let vy = 0;
    if (flying) {
      const pitchTarget = aimAir ? 0 : s.ly * 1.15;
      this.pitch += (pitchTarget - this.pitch) * (1 - Math.exp(-dt * 3.2));
    } else {
      this.pitch += (0 - this.pitch) * (1 - Math.exp(-dt * 4));
      vy = aimAir ? (s.boost && Math.abs(s.lx) < 0.3 ? 5 * sc : 0) : s.ly * P.climb * (s.ly < 0 ? 1.8 : 1);
      // STOP or FLY off: the suit comes down quickly, easing off just above the ground for a soft
      // touchdown (a drop from high up keeps its speed for a super landing). Over the sea it settles
      // into a low hover just above the water.
      const gH = this.world.groundAt(this.pos.x, this.pos.z);
      const solid = gH > 0.3 || this.onRoof;
      const alt = this.pos.y - Math.max(gH, 0) - 1.05 * sc;
      const down = !aimAir && this.liftT <= 0 && this.hoverT <= 0 && s.ly <= 0.1 && (s.brake > 0.1 || s.thrust < 0.1);
      if (down) {
        if (!this.descending) this.dropTop = alt;
        this.descending = true;
        this.dropTop = Math.max(this.dropTop, alt);
        const target = solid ? 0 : 1.1 * sc;
        const d = alt - target;
        const hard = solid && this.dropTop > 15 * sc;
        if (d > 0) vy = Math.min(vy, -Math.min(s.brake > 0.1 ? 22 : 15, Math.max(hard ? 12 : 2.6, d * 2.4)) * sc);
        else vy = Math.max(vy, -d * 4);
      } else this.descending = false;
      if (this.liftT > 0) vy = Math.max(vy, 6 * sc);
    }
    if (flying || this.liftT > 0) this.descending = false;
    // --- move
    this.forward(tmpV);
    const desired = tmpV2.copy(tmpV).multiplyScalar(this.speed);
    desired.y += vy;
    if (!flying && this.landed) desired.y = Math.max(0, desired.y);
    if (aimAir) {
      // hovering while aiming: the left stick slides the suit around (strafe), BOOST moves quicker and rises
      // (Version 30) BOOST makes the sideways slide much quicker, and pressing it with the stick to one side dashes that way
      // (Version 32) the boosted sideways slide is much stronger (48 m/s) and a fresh dash fires every time the stick
      // is pushed to a side (or flipped) while BOOST is held, so you can dart left and right
      const hv = (s.boost ? 15 : 8.5) * sc, hs = (s.boost ? 48 : 8.5) * sc;
      desired.x += -Math.cos(this.yaw) * s.lx * hs + Math.sin(this.yaw) * s.ly * hv;
      desired.z += Math.sin(this.yaw) * s.lx * hs + Math.cos(this.yaw) * s.ly * hv;
      const sideNow = Math.abs(s.lx) > 0.45 ? Math.sign(s.lx) : 0;
      if (s.boost && sideNow !== 0 && (!this.boostWas || sideNow !== this.dashSideWas) && this.airDashCd <= 0 && this.boostTank > 0.1) {
        this.airDashT = 0; this.airDashDir = sideNow; this.airDashCd = 0.28;
        this.boostTank = Math.max(0, this.boostTank - 0.08);
        this.shake = Math.max(this.shake, 0.22);
        sfx.whoosh(); sfx.hiss(0.25); sfx.clunk(0.7);
      }
    }
    this.boostWas = s.boost;
    this.dashSideWas = Math.abs(s.lx) > 0.45 ? Math.sign(s.lx) : Math.abs(s.lx) < 0.25 ? 0 : this.dashSideWas;
    this.airDashCd -= dt;
    this.vel.lerp(desired, 1 - Math.exp(-dt * (s.brake > 0.1 ? 16 : this.descending ? 11 : aimAir && s.boost ? 14 : 6)));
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
      if (u >= 1) { this.rollT = -1; this.rollA = 0; this.rolls++; }
    }
    if (this.airDashT >= 0) {
      this.airDashT += dt;
      // (Version 30.1) a hard jerk: the sideways speed snaps straight to the dash speed, then eases off (~15 m in 0.38 s)
      const u = Math.min(1, this.airDashT / AIR_DASH_TIME), want = (1 - u) * AIR_DASH_SPEED * this.scale;
      const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
      const vs = (this.vel.x * rx + this.vel.z * rz) * this.airDashDir;
      if (vs < want) { const add = (want - vs) * this.airDashDir; this.vel.x += rx * add; this.vel.z += rz * add; }
      if (u >= 1 || !aimAir) this.airDashT = -1;
    }
    this.pos.addScaledVector(this.vel, dt);
    // wind lifts (rising air) push the suit along on top of its own flying
    this.pos.addScaledVector(this.wind, dt);
    }
    // world limits
    const feetY = this.pos.y - 1.05 * this.scale;
    const ground = Math.max(this.world.groundAt(this.pos.x, this.pos.z, feetY + 0.6), 0);
    const minY = ground + (1.05 + (this.landed ? SKATE_HOVER * this.skateK + Math.sin(this.t * 6) * 0.03 * this.skateK : 0)) * this.scale;
    this.onRoof = false;
    if (this.graceT <= 0) this.collide(boxes);
    if (this.pos.y < minY) {
      this.pos.y = minY;
      if (this.vel.y < 0) this.vel.y = 0;
      if (this.pitch < 0) this.pitch *= 0.5;
    }
    const wasLanded = this.landed;
    // touch down on land or a roof when slow, low and not flying on (the sea is for hovering over)
    if (!this.landed) {
      const onGround = this.pos.y <= minY + 0.05 || this.onRoof;
      const solid = this.onRoof || this.world.groundAt(this.pos.x, this.pos.z, feetY + 0.6) > 0.3;
      this.landed = onGround && solid && this.speed < 4 && s.ly <= 0.1 && this.liftT <= 0 && (s.thrust < 0.1 || s.brake > 0.1);
    }
    if (!this.landed) this.airT += dt;
    if (this.landed && !wasLanded) {
      this.justLanded = true; this.speed = 0; this.walkV = 0; this.walkS = 0; this.vel.set(0, 0, 0); this.pitch = 0; this.rollT = -1; this.rollA = 0;
      // a drop from high up ends in a super landing (fist and knee to the ground), otherwise the knees soak it up
      this.landHard = this.descending && this.dropTop > 15 * sc;
      this.landT = 0; this.descending = false;
      const gy = this.pos.y - 1.05 * sc;
      const flat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), UP);
      const gp = new THREE.Vector3(this.pos.x, gy + 0.12, this.pos.z);
      if (this.landHard) {
        sfx.clunk(0.42); sfx.bassHit(1.3); this.shake = Math.max(this.shake, 0.7);
        this.waves.spawn(gp.clone(), flat, '#ffffff', 9 * sc, 0.55);
        this.waves.spawn(gp.clone(), flat, '#40f2ff', 5.5 * sc, 0.4);
        this.wfx.flash(gp.clone().setY(gy + 0.6), '#ffe2b0', 4 * sc, 0.12, 0.9);
        this.wfx.sparks.burst(gp, 18, 12 * sc, new THREE.Color('#ffb347'), 0.5 * sc, 0.5, 12);
        this.dent(gp);
        this.word('SUPER LANDING!', this.pos.clone().add(new THREE.Vector3(0, 2.6 * sc, 0)), { size: 46, fill: '#ffffff', burst: '#ff5a2a' }, true);
      } else {
        sfx.clunk(0.55); this.shake = Math.max(this.shake, 0.25);
        this.waves.spawn(gp.clone(), flat, '#bfefff', 3 * sc, 0.35);
        this.word(this.airT > 2 ? 'TOUCHDOWN!' : 'THUD!', this.pos.clone().add(new THREE.Vector3(0, 2.2 * sc, 0)), { size: 38, fill: '#ffb347' }, true);
      }
      const n = this.landHard ? 26 : 14, sp = this.landHard ? 11 : 7;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; this.dust.emit(new THREE.Vector3(this.pos.x + Math.cos(a) * 0.6, gy + 0.2, this.pos.z + Math.sin(a) * 0.6), new THREE.Vector3(Math.cos(a) * sp, 1 + (this.landHard ? 1.5 : 0), Math.sin(a) * sp), this.landHard ? 1 : 0.7, new THREE.Color('#d8c9a0'), this.landHard ? 1.9 : 1.4, 2.5, -0.5); }
      this.airT = 0;
    }
    if (this.pos.y > 950) this.pos.y = 950;
    const r = Math.hypot(this.pos.x, this.pos.z);
    const steerTo = (tx: number, tz: number) => {
      let d = Math.atan2(tx - this.pos.x, tz - this.pos.z) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * dt * 1.5;
    };
    if (this.pos.z > 480) {
      // north: the islands' circle opens out into the Jungle Valley mainland
      const sm = (u: number) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
      const lim = Math.max(Math.sqrt(Math.max(0, 900 * 900 - this.pos.z * this.pos.z)), 830 * sm((this.pos.z - 480) / 300));
      if (Math.abs(this.pos.x) > lim - 40 || this.pos.z > 2270) steerTo(0, Math.min(this.pos.z, 1500));
      if (Math.abs(this.pos.x) > lim) this.pos.x = Math.sign(this.pos.x) * lim;
      if (this.pos.z > 2320) this.pos.z = 2320;
    } else if (r > 860) {
      steerTo(0, 0);
      if (r > 900) this.pos.multiplyScalar(900 / r);
    }
    this.rams();
    // --- body orientation
    const flyAmt = this.landed ? 0 : Math.min(1, Math.max(0, (this.speed - 4) / 10));
    this.tilt += (flyAmt - this.tilt) * (1 - Math.exp(-dt * (this.landed ? 8 : 5)));
    const bankTarget = this.landed ? this.skateK * (-(this.walkS / this.scale) / SKATE_SPEED * 0.5 - this.carve * 0.32) : flying ? -s.lx * 0.9 : aimAir
      // (Version 32) while aiming the suit leans INTO the strafe (positive bank tips the head toward screen-right)
      ? s.lx * (s.boost ? 0.55 : 0.3) + (this.airDashT >= 0 ? this.airDashDir * 0.75 * (1 - this.airDashT / AIR_DASH_TIME) : 0)
      : -s.lx * 0.25;
    this.bank += (bankTarget - this.bank) * (1 - Math.exp(-dt * 5));
    const tiltAng = this.tilt * (Math.PI / 2 - this.pitch * 0.9) + (1 - this.tilt) * (this.landed ? this.skateK * 0.2 * Math.min(1, Math.max(0, this.walkV) / (SKATE_SPEED * this.scale)) : this.speed * 0.02);
    const q = this.suit.root.quaternion;
    q.setFromAxisAngle(UP, this.yaw);
    q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), tiltAng));
    q.multiply(tmpQ.setFromAxisAngle(UP, this.bank * this.tilt));
    q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.bank * (1 - this.tilt) * 0.5));
    if (this.rollA) q.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(0, this.tilt, 1 - this.tilt).normalize(), this.rollA));
    // keep the suit's middle at pos (root origin is at the feet)
    const mid = new THREE.Vector3(0, 1.0 * this.scale, 0).applyQuaternion(q);
    this.suit.root.position.copy(this.pos).sub(mid);
    if (!this.landed) this.suit.root.position.y += (1 - this.tilt) * Math.sin(this.t * 2.2) * 0.06 * (this.descending ? 0.3 : 1);
    // pose
    const nearGround = !this.landed && this.descending && this.tilt < 0.5 && this.altitude < 5 * sc;
    let pose: Pose = this.landed ? this.groundPose() : this.tilt > 0.5 ? POSES.fly : nearGround ? LAND_PREP : POSES.hover;
    const upright = this.tilt < 0.5;
    if (this.aimK > 0.5) {
      // aiming: both wrist blasters held out along the line of the crosshair, head following it
      const ap = this.aimPitch, kick = this.firingT > 0 ? Math.max(this.recoil[0], this.recoil[1]) * 0.06 : 0;
      pose = { ...pose,
        upperarm_L: { x: -1.5 - ap - kick, z: 0.1 }, forearm_L: { x: -0.05 }, upperarm_R: { x: -1.5 - ap - kick, z: -0.1 }, forearm_R: { x: -0.05 },
        head: { x: -ap * 0.7 }, torso: { x: (pose.torso?.x || 0) - ap * 0.2 } };
    } else if (this.firingT > 0) pose = { ...pose, ...(upright ? POSES.aim2 : POSES.punch2) };
    else if (this.punchT > 0 && (this.weapon === 'laser' || this.weapon === 'rockets' || this.megaT >= 0)) pose = { ...pose, ...(upright ? POSES.aim : POSES.punch) };
    this.suit.setPose(pose, this.landed ? (this.landT >= 0 && this.landT < 0.15 ? 26 : 30) : nearGround ? 10 : 8);
    // coming in to land the thrusters flare to slow the drop
    const flare = nearGround ? Math.max(0.55, 1 - this.altitude / (5 * sc)) * 0.9 : 0;
    this.suit.setFlames(this.landed ? Math.max(this.dashT >= 0 ? 0.9 * (1 - this.dashT / DASH_TIME) : 0, this.skateK * (0.5 + 0.4 * Math.min(1, this.speed / (SKATE_SPEED * sc)))) : Math.max(0.25, thrust, this.tilt * 0.5, flare, this.airDashT >= 0 ? 0.95 : aimAir && s.boost ? 0.6 : 0), this.boosting || this.dashT >= 0 || this.airDashT >= 0 || this.skateK > 0.5, this.t, dt);
    this.suit.setGimbal(this.landed ? 0 : s.ly, this.landed ? 0 : -s.lx);
    // blaster recoil: each gun jolts back along the arm when it fires
    for (let i = 0; i < 2; i++) {
      this.recoil[i] = Math.max(0, this.recoil[i] - dt * 9);
      const b = this.blasters[i];
      b.position.copy(b.userData.base as THREE.Vector3); b.position.y += this.recoil[i] * 0.035;
    }
    this.suit.update(dt);
    // on the ground: lower the body until the lowest foot (or knee) is on the floor, so bent knees
    // crouch, each step bobs, and the feet never float or sink
    let drop = 0;
    if (this.landed) {
      const j = this.suit.joints;
      let reach = 0;
      for (const side of ['L', 'R']) {
        const a = j['thigh_' + side].rotation.x, b = j['shin_' + side].rotation.x, c = j['foot_' + side].rotation.x;
        const knee = 0.42 * Math.cos(a), ank = knee + 0.43 * Math.cos(a + b), f = a + b + c;
        reach = Math.max(reach, knee + 0.08, ank + 0.13 * Math.cos(f) + 0.2 * Math.sin(f), ank + 0.13 * Math.cos(f) - 0.08 * Math.sin(f));
      }
      drop = (0.05 + 0.98 - reach) * sc - this.hop;
    }
    this.rootDrop += (drop - this.rootDrop) * (1 - Math.exp(-dt * 30));
    this.suit.root.position.y -= this.rootDrop;
    // --- shield
    this.shieldStep(dt);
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
    const seg = new THREE.Line3(), close = new THREE.Vector3();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const sh = this.shots[i];
      sh.life -= dt; sh.age += dt;
      const rocketish = sh.kind === 'missile' || sh.kind === 'rocket';
      if (sh.kind === 'missile' && ((sh.target && sh.target.alive) || sh.point) && sh.age > 0.22) {
        const goal = sh.target && sh.target.alive ? sh.target.obj.position : sh.point!;
        // speed up to a cruise (a little faster than the suit) and curl round on to the target
        const want = goal.clone().sub(sh.obj.position).normalize().multiplyScalar(Math.min(170, Math.max(62 + this.speed, sh.vel.length() + 50 * dt)));
        sh.vel.lerp(want, 1 - Math.exp(-dt * (sh.age < 0.6 ? 2.2 : 6)));
      } else if (sh.kind === 'missile') sh.vel.multiplyScalar(1 + dt * 0.8);
      if (sh.kind === 'missile' && sh.age < 1.4) {
        // a little corkscrew wobble so the smoke trails curl
        const perp = tmpV.crossVectors(sh.vel, UP);
        if (perp.lengthSq() > 1e-4) {
          perp.normalize();
          const up = tmpV2.crossVectors(perp, sh.vel).normalize();
          const a = sh.age * 11 + sh.seed, k = 26 * (1 - sh.age / 1.4);
          sh.vel.addScaledVector(perp, Math.sin(a) * k * dt).addScaledVector(up, Math.cos(a) * k * dt);
        }
      }
      const prev = tmpQv.copy(sh.obj.position);
      sh.obj.position.addScaledVector(sh.vel, dt);
      if (sh.kind !== 'plasma') sh.obj.lookAt(tmpV.copy(sh.obj.position).add(sh.vel));
      else sh.obj.scale.setScalar(1 + Math.sin(this.t * 30) * 0.15);
      if (rocketish) {
        // thick smoke from the tail and a flickering glow
        const tail = tmpV.copy(sh.vel).normalize().multiplyScalar(-0.6 * this.scale).add(sh.obj.position);
        this.wfx.trail(tail, tmpV2.copy(sh.vel).multiplyScalar(-0.04));
        if (Math.random() < 0.5) this.wfx.trail(tail.lerp(prev, 0.5), tmpV2.copy(sh.vel).multiplyScalar(-0.03));
        const g = sh.obj.userData.glow as THREE.Sprite | undefined;
        if (g) g.scale.setScalar(0.7 + Math.random() * 0.5);
        this.trails.emit(sh.obj.position, tmpV2.set(0, 0, 0), 0.25, ORANGE, 0.3 * this.scale);
      } else if (sh.kind === 'plasma') this.trails.emit(sh.obj.position, tmpV2.set(0, 0, 0), 0.5, new THREE.Color('#7dfcff'), 0.9);
      const p = sh.obj.position;
      const gy = this.world.groundAt(p.x, p.z);
      const floor = Math.max(gy, 0);
      const hitGround = p.y < floor;
      let done = sh.life <= 0 || hitGround;
      // missiles fired at the crosshair burst when they reach that point
      if (sh.point && !(sh.target && sh.target.alive) && p.distanceToSquared(sh.point) < 9) done = true;
      let struck = false;
      seg.set(prev, p);
      for (const t of this.targets) {
        if (!t.alive) continue;
        const rr = t.radius + (sh.kind === 'plasma' ? 2.5 : sh.kind === 'bolt' ? 0.6 * this.scale : 1.2);
        seg.closestPointToPoint(t.obj.position, true, close);
        if (close.distanceToSquared(t.obj.position) < rr * rr) {
          // a bolt right through the middle is a weak-spot hit (more damage, a yellow number)
          const crit = sh.kind === 'bolt' && close.distanceTo(t.obj.position) < t.radius * 0.42;
          this.hit(t, sh.dmg, crit); done = true; struck = true;
          if (sh.kind === 'plasma' || sh.kind === 'rocket' || sh.kind === 'missile') {
            for (const o of this.targets) if (o !== t && o.alive && o.obj.position.distanceTo(p) < (sh.kind === 'plasma' ? 12 : sh.kind === 'missile' ? 4.5 : 7)) this.hit(o, sh.kind === 'missile' ? 90 : 200);
          }
          break;
        }
      }
      if (done) {
        if (sh.kind === 'bolt') {
          // bolts fizz out in a few sparks (or a little splash on the sea)
          if (hitGround) {
            const at = tmpV.set(p.x, floor + 0.2, p.z);
            this.wfx.sparks.burst(at, 6, 10 * this.scale, gy < 0.2 ? WATER : SPARK, 0.35 * this.scale, 0.4, 12);
            this.wfx.flash(at, gy < 0.2 ? '#e8ffff' : '#ffd27a', 1.4 * this.scale, 0.08, 0.8);
          }
        } else if (rocketish) {
          if (hitGround && gy < 0.2) { this.wfx.splash(tmpV.set(p.x, 0, p.z), 1); sfx.splash(0.8); }
          else this.wfx.explode(hitGround ? tmpV.set(p.x, floor + 0.5, p.z) : p, struck ? 1 : 0.75, this.camera);
          if (!struck && this.boomSfxCd <= 0) { this.boomSfxCd = 0.25; sfx.boom(); }
          this.shake = Math.max(this.shake, 0.2);
        } else {
          this.wfx.flash(p, '#bff9ff', 5 * this.scale, 0.15);
          this.particles.burst(p, 18, 10, new THREE.Color('#7dfcff'), 1, 0.5);
        }
        sh.obj.removeFromParent(); this.shots.splice(i, 1);
      }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]; b.t -= dt;
      (b.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.t / 0.12);
      if (b.t <= 0) { b.m.removeFromParent(); this.beams.splice(i, 1); }
    }
    this.particles.update(dt); this.trails.update(dt); this.waves.update(dt);
    this.boostFx(dt);
    this.wfx.update(dt, this.camera);
    sfx.setEngine(this.landed ? this.skateK * 0.75 : thrust, this.landed ? Math.min(1, this.speed / (SKATE_SPEED * this.scale)) * this.skateK : this.speed01, this.boosting || this.skateK > 0.5, s.lx);
    this.updateCamera(dt);
    if (this.aimK > 0.3) this.updateAim(); else this.aimTarget = null;
    this.lockStep(dt);
  }

  /** dust, sea wake, ground glow, wind streaks, cloud wisps, vapour cones, heat shimmer */
  private effects(dt: number, thrust: number) {
    const sc = this.scale;
    const g = this.world.groundAt(this.pos.x, this.pos.z);
    const overSea = g < 0.2;
    const floor = Math.max(g, 0);
    const alt = this.pos.y - floor - 1 * sc;
    this.altitude = alt; this.overSea = overSea;
    // landing marker on the ground (or the water) while the suit comes down
    const mk = this.descending && !this.landed && alt > 0.25 * sc && alt < 45 * sc ? Math.min(1, (45 * sc - alt) / (12 * sc)) : 0;
    this.marker.visible = mk > 0.01;
    if (this.marker.visible) {
      const near = Math.max(0, 1 - alt / (6 * sc));
      this.markerMat.opacity = mk * (0.55 + 0.3 * near) * (0.8 + 0.2 * Math.sin(this.t * 10));
      this.markerMat.color.set(overSea ? '#9ff8ff' : '#40f2ff').lerp(ORANGE, near * 0.6);
      this.marker.position.set(this.pos.x, floor + (overSea ? 0.45 : 0.1), this.pos.z);
      this.marker.scale.setScalar(sc * (1.1 + Math.min(alt / sc, 30) * 0.07));
      this.marker.rotation.y = this.t * 1.5;
    }
    for (let i = this.dents.length - 1; i >= 0; i--) {
      const d = this.dents[i]; d.t += dt;
      (d.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * Math.min(1, Math.max(0, (6 - d.t) / 2));
      if (d.t > 6) { d.m.removeFromParent(); d.m.geometry.dispose(); (d.m.material as THREE.MeshBasicMaterial).map?.dispose(); (d.m.material as THREE.Material).dispose(); this.dents.splice(i, 1); }
    }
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
    // the thruster wash bends the trees underneath
    this.world.setWash(this.pos, Math.max(0, 1 - alt / (16 * sc)) * Math.max(on, this.landed ? 0 : 0.4));
    // skimming the shore fast throws spray off the rocks
    this.rockT -= dt;
    if (!this.landed && alt < 7 * sc && this.speed > 20 && this.rockT <= 0 && g > -4 && g < 1.2) {
      this.rockT = 0.12;
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar((Math.random() - 0.5) * 8);
      tmpV.set(this.pos.x, 0.6, this.pos.z).add(side);
      for (let i = 0; i < 10; i++) this.dust.emit(tmpV, new THREE.Vector3((Math.random() - 0.5) * 9, 8 + Math.random() * 9, (Math.random() - 0.5) * 9), 0.9, new THREE.Color('#f4fdff'), 0.9 + Math.random() * 0.8, 1.2, 14);
    }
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
      const k = (v.m.userData.k as number) ?? 1;
      const u = v.t / (0.55 + 0.35 * k);
      // the cone widens and peels away behind the suit as it fades
      v.m.scale.set(1 + u * 1.2, 1 + u * 0.5, 1 + u * 1.2);
      v.m.position.addScaledVector(this.vel, dt * (0.85 - 0.25 * k));
      (v.m.material as THREE.ShaderMaterial).uniforms.k.value = Math.max(0, 1 - u) * (1 - u * 0.3) * 0.95;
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
    // sonic boom: the whole picture ripples for a moment, spreading out from the middle
    if (this.wobbleT > 0) {
      const u = 1 - this.wobbleT / 0.7;
      this.heat[3].set(0.5, 0.52, 0.25 + u * 0.7, (1 - u) * 2.6);
    }
    this.dust.update(dt); this.wisps.update(dt);
  }

  /** on the ground: the stick walks forward and back (BOOST runs) and turns */
  private walkStep(dt: number) {
    const s = input.state, sc = this.scale;
    const heavy = this.suit.current.legs === 'tank' || sc > 1.2 ? 1.4 : 1;
    // a landing holds the suit still for a moment (longer after a super landing)
    const held = this.landT >= 0 && this.landT < (this.landHard ? 0.8 : 0.35);
    const run = s.boost;
    // Version 24: hold BOOST on the ground and the boot jets lift the suit just off the floor and it
    // zooms along in any direction the stick points, gliding on when you let go of the stick
    const skateWant = run && !this.aiming && !held ? 1 : 0;
    this.skateK += (skateWant - this.skateK) * (1 - Math.exp(-dt * (skateWant ? 7 : 4)));
    const sk = this.skateK;
    // like a shooter: the suit faces where the camera looks; the left stick runs forward, back and
    // strafes side to side (fast and smooth), the right stick (arrow keys) turns. BOOST sprints.
    const aim = this.aiming;
    const max = (JOG_SPEED + (SKATE_SPEED - JOG_SPEED) * sk) * sc * (heavy > 1 ? 0.88 : 1) * (aim ? 0.85 : 1);
    const sx = s.lx - s.kx, turnIn = s.rx + s.kx;
    let wf = held ? 0 : s.ly, ws = held ? 0 : sx;
    const ml = Math.hypot(wf, ws); if (ml > 1) { wf /= ml; ws /= ml; }
    const want = wf * max * (wf < 0 ? 0.8 : 1), wantS = ws * max;
    const stickIn = ml > 0.15;
    const accel = (a: number, b: number) => 1 - Math.exp(-dt * ((Math.abs(a) > Math.abs(b) ? 7.5 : 10) * (1 - sk) + sk * (stickIn ? 2.6 : 0.9)));
    if (skateWant && !this.skating) {
      // blast off: a kick in the stick's direction (straight ahead if it is centred), jets and dust
      this.skating = true;
      const kf = stickIn ? wf / Math.max(ml, 1e-3) : 1, ks = stickIn ? ws / Math.max(ml, 1e-3) : 0;
      this.walkV += kf * 12 * sc; this.walkS += ks * 12 * sc;
      sfx.whoosh(); sfx.hiss(0.4); this.shake = Math.max(this.shake, 0.25); this.kickT = 0.3;
      const gy = this.pos.y - 1.05 * sc;
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; this.dust.emit(new THREE.Vector3(this.pos.x + Math.cos(a) * 0.5, gy + 0.15, this.pos.z + Math.sin(a) * 0.5), new THREE.Vector3(Math.cos(a) * 8, 0.6, Math.sin(a) * 8), 0.7, new THREE.Color('#d8c9a0'), 1.3 * sc, 2.4, -0.4); }
      this.word('HOVER BOOST!', this.pos.clone().add(new THREE.Vector3(0, 2.4 * sc, 0)), { size: 36, fill: '#bff9ff', burst: '#1fd8ff' }, true);
    }
    if (!skateWant) this.skating = false;
    // going fast, the side stick carves round as well as sliding sideways
    const fast = Math.min(1, Math.max(0, (this.walkV / sc - 8) / 10)) * sk;
    this.carve += (ws * fast - this.carve) * (1 - Math.exp(-dt * 8));
    if (!held && !aim) this.yaw -= this.carve * 1.7 * dt;
    this.walkV += (want - this.walkV) * accel(want, this.walkV);
    this.walkS += (wantS - this.walkS) * accel(wantS, this.walkS);
    if (!held && !aim) this.yaw -= turnIn * 2.5 * dt;
    if (Math.abs(sx) > 0.2) this.lastSide = Math.sign(sx);
    // evade dash: a quick thruster burst in the stick's direction (B / R / ROLL on the ground)
    this.dashCd -= dt;
    if (this.dashT >= 0) {
      this.dashT += dt;
      const u = Math.min(1, this.dashT / DASH_TIME), k = 1 - u * u;
      // the burst takes over the movement, then hands back smoothly to the stick
      this.walkV = this.dashF * DASH_SPEED * sc * k + this.walkV * (1 - k);
      this.walkS = this.dashS * DASH_SPEED * sc * k + this.walkS * (1 - k);
      if (this.dashT > DASH_TIME) this.dashT = -1;
    }
    this.pitch = 0; this.speed = Math.hypot(this.walkV, this.walkS);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const vx = fx * this.walkV - fz * this.walkS, vz = fz * this.walkV + fx * this.walkS;
    const nx = this.pos.x + vx * dt, nz = this.pos.z + vz * dt;
    // stop at the water's edge (FLY to cross the sea)
    if (this.onRoof || sk > 0.5 || this.world.groundAt(nx, nz) > 0.3) { this.pos.x = nx; this.pos.z = nz; }
    else { this.walkV *= 0.5; this.walkS *= 0.5; }
    this.vel.set(vx, 0, vz);
    // stay on the ground: drop down slopes and steps, the clamp below lifts up them
    this.pos.y -= 9 * dt;
    // let go of BOOST over the water: the suit stays up in a hover (FLY mode takes over)
    if (sk < 0.5 && !this.onRoof && this.world.groundAt(this.pos.x, this.pos.z, this.pos.y - 0.45 * this.scale) <= 0.3) {
      this.landed = false; this.liftT = 0.4; this.speed = Math.hypot(vx, vz); this.walkV = 0; this.walkS = 0; this.skateK = 0; this.skating = false; return;
    }
    // hover trail: dust thrown back off the ground (spray over the sea comes from the flight effects)
    const spd = Math.hypot(vx, vz);
    if (sk > 0.3 && this.world.groundAt(this.pos.x, this.pos.z, this.pos.y - 0.45 * this.scale) > 0.3) {
      const n = Math.min(3, Math.floor(spd / 8 + Math.random() * 1.5));
      const gy = this.pos.y - (1.05 + SKATE_HOVER * sk) * sc;
      for (let i = 0; i < n; i++) this.dust.emit(new THREE.Vector3(this.pos.x + (Math.random() - 0.5) * 0.8, gy + 0.1, this.pos.z + (Math.random() - 0.5) * 0.8),
        new THREE.Vector3(-vx * 0.25 + (Math.random() - 0.5) * 4, 0.5 + Math.random() * 1.2, -vz * 0.25 + (Math.random() - 0.5) * 4), 0.55, new THREE.Color('#d8c9a0'), 0.9 * sc, 2.2, -0.3);
    }    // the gait: how big the steps are and how far it has blended from a walk into a run. Turning on
    // the spot takes small steps too.
    const v = Math.hypot(this.walkV, this.walkS) / sc;
    // hips turn towards the way the suit is moving (running sideways when strafing); moving backwards the legs step backwards
    {
      let m = v > 0.4 ? Math.atan2(this.walkS, this.walkV) : 0;
      this.walkBack = Math.abs(m) > 1.95;
      if (this.walkBack) m = m > 0 ? m - Math.PI : m + Math.PI;
      const hipT = -Math.max(-1.25, Math.min(1.25, m)) * Math.min(1, v / 1.5);
      this.hipYaw += (hipT - this.hipYaw) * (1 - Math.exp(-dt * 12));
    }
    const turnStep = held || aim ? 0 : Math.abs(turnIn) * 0.9;
    const vv = Math.max(v, turnStep);
    const ampT = smooth01(vv / 0.5) * (0.45 + 0.55 * Math.min(1, vv / WALK_SPEED)) * (1 - sk);
    this.gaitAmp += (ampT - this.gaitAmp) * (1 - Math.exp(-dt * 8));
    const runT = Math.max(0, Math.min(1, (v - WALK_SPEED) / (RUN_SPEED - WALK_SPEED) * 1.4));
    this.gaitRun += (runT - this.gaitRun) * (1 - Math.exp(-dt * 6));
    // the stride is worked out from the leg swing so the planted foot does not slide
    const stride = (GAIT_STRIDE.walk + (GAIT_STRIDE.run - GAIT_STRIDE.walk) * this.gaitRun) * Math.max(0.35, this.gaitAmp);
    const prev = this.walkPh;
    const longer = 1 + Math.max(0, v - RUN_SPEED) / RUN_SPEED * 0.55;   // sprinting: longer strides rather than a frantic cadence
    this.walkPh += dt * (vv / (stride * longer)) * (this.walkBack ? -1 : 1);
    // running has a little hop between steps
    const f = ((this.walkPh * 2) % 1 + 1) % 1;
    this.hop = this.gaitRun * this.gaitAmp * (f > 0.68 ? Math.sin(Math.PI * (f - 0.68) / 0.32) : 0) * 0.09 * sc;
    // footsteps: a clank and a little dust each time a foot comes down
    if (vv > 0.4 && sk < 0.3 && Math.floor(prev * 2) !== Math.floor(this.walkPh * 2)) {
      const left = ((Math.floor(Math.max(prev, this.walkPh) * 2) % 2) + 2) % 2 === 0;
      sfx.step(heavy * (0.85 + 0.3 * this.gaitRun));
      if (run || heavy > 1) this.shake = Math.max(this.shake, (0.04 + 0.06 * this.gaitRun) * heavy);
      const foot = this.suit.joints[left ? 'foot_L' : 'foot_R'].getWorldPosition(new THREE.Vector3());
      const nd = Math.round((2 + 4 * this.gaitRun) * heavy);
      for (let i = 0; i < nd; i++) this.dust.emit(foot, new THREE.Vector3((Math.random() - 0.5) * 3, 0.6 + Math.random(), (Math.random() - 0.5) * 3), 0.6, new THREE.Color('#d8c9a0'), 0.8 * sc, 2, -0.3);
    }
  }

  /** the pose on the ground: the walk or run cycle, with the landing animation over the top */
  private groundPose(): Pose {
    let pose = this.gaitPose();
    if (this.skateK > 0.01) {
      // hover pose, leaning into the speed and the turns
      const sc = this.scale, fwd = Math.max(0, this.walkV / sc) / SKATE_SPEED, side = (this.walkS / sc) / SKATE_SPEED;
      const lean = -side * 0.55 - this.carve * 0.35;
      pose = mixPose(pose, { ...SKATE, torso: { x: 0.18 + 0.3 * fwd, z: lean }, pelvis: { z: lean * 0.5 }, head: { x: -0.15 - 0.3 * fwd } }, this.skateK);
    }
    if (this.landT < 0) return pose;
    const t = this.landT;
    if (this.landHard) {
      // super landing: slam down onto one knee and a fist, hold it, then rise up tall
      const w = t < 0.55 ? 1 : 1 - smooth01((t - 0.55) / 0.5);
      return mixPose(pose, HERO_LAND, w);
    }
    // soft landing: the knees bend to soak up the touchdown, then straighten
    const w = t < 0.07 ? t / 0.07 : t < 0.16 ? 1 : 1 - smooth01((t - 0.16) / 0.45);
    return mixPose(pose, SOFT_LAND, w);
  }

  /** a walk or run cycle: heel strike, roll onto the toes, push off, knee up through the swing */
  private gaitPose(): Pose {
    const A = this.gaitAmp, R = this.gaitRun;
    const st = POSES.stand;
    if (A < 0.02) return st;
    const uL = ((this.walkPh % 1) + 1) % 1, uR = (uL + 0.5) % 1;
    const gl = gaitAt(uL, R), gr = gaitAt(uR, R);
    const leg = (g: number[], side: number) => {
      const hip = g[0] * A, knee = 0.06 + g[1] * A, foot = g[2] * A;
      return { thigh: { x: -hip, z: side * (0.04 + 0.03 * R) }, shin: { x: knee }, foot: { x: foot + hip - knee } };
    };
    const L = leg(gl, 1), Rr = leg(gr, -1);
    const c = Math.cos(uL * Math.PI * 2);           // +1 when the left leg is out in front
    const sway = Math.sin(uL * Math.PI * 2);
    const arm = (0.38 + 0.4 * R) * A;
    const sp = Math.hypot(this.walkV, this.walkS) / this.scale;
    const sprint = Math.max(0, Math.min(1, (sp - JOG_SPEED) / (SPRINT_SPEED - JOG_SPEED)));
    const lean = (0.05 * A + 0.26 * R + 0.14 * sprint) * (this.walkBack ? 0.3 : 1);
    // lean into a strafe or a dash, like a skier
    const side = -(this.walkS / this.scale) / SPRINT_SPEED * 0.32 - (this.dashT >= 0 ? this.dashS * 0.18 : 0);
    const hy = this.hipYaw;
    return {
      pelvis: { y: -0.11 * A * c + hy, z: 0.035 * A * sway + side * 0.4 },
      torso: { x: lean, y: 0.2 * A * c - hy, z: -0.035 * A * sway + side },
      head: { x: -lean * 0.75, y: -0.09 * A * c },
      thigh_L: L.thigh, shin_L: L.shin, foot_L: L.foot,
      thigh_R: Rr.thigh, shin_R: Rr.shin, foot_R: Rr.foot,
      // arms swing against the legs, elbows bending more as they come forward and when running
      upperarm_L: { x: arm * c, z: 0.14 + 0.08 * R }, upperarm_R: { x: -arm * c, z: -0.14 - 0.08 * R },
      forearm_L: { x: -0.22 - 1.05 * R - 0.35 * A * Math.max(0, -c) }, forearm_R: { x: -0.22 - 1.05 * R - 0.35 * A * Math.max(0, c) },
      wing_L: st.wing_L, wing_R: st.wing_R,
    };
  }

  /** a dent and scorch left in the ground by a super landing */
  private dent(p: THREE.Vector3) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1.5 * this.scale, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowDiscTex(), color: '#2a2420', transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    m.position.set(p.x, p.y - 0.06, p.z);
    this.scene.add(m); this.dents.push({ m, t: 0 });
  }

  /** a ring of energy bursting out behind the suit */
  private boostRing(size: number) {
    const fwd = this.forward();
    const p = this.pos.clone().addScaledVector(fwd, -1.4 * this.scale);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd);
    this.wfx.waves.spawn(p, q, '#7ff6ff', size * this.scale, 0.45);
    this.wfx.flash(p, '#bff9ff', 3 * this.scale, 0.15, 0.8);
  }

  /** boost: second kick ring, light trails from the hands and feet */
  private boostFx(dt: number) {
    if (this.kickRing > 0) { this.kickRing -= dt; if (this.kickRing <= 0) this.boostRing(9); }
    const on = this.boosting && !this.landed;
    const j = this.suit.joints;
    const src = [j.forearm_L, j.forearm_R, j.foot_L, j.foot_R];
    for (let i = 0; i < 4; i++) {
      if (on) this.ribbons[i].push(src[i].localToWorld(tmpV.set(0, i < 2 ? -0.3 : -0.12, 0)), this.t);
      this.ribbons[i].update(this.t, this.camera);
    }
    void dt;
  }

  /** press SHIELD: the dome comes up in front for 10 seconds, then needs a few seconds to recharge */
  private shieldStep(dt: number) {
    // (Version 30.1) one press puts the shield up for 10 seconds (12 with the shield gadget); then it recharges
    const want = input.state.shield;
    const big = this.gadget === 'shield';
    const dur = big ? 12 : 10;
    if (want && !this.shieldWas && this.shieldHoldT <= 0 && !this.shieldLock) this.shieldHoldT = dur;
    this.shieldWas = want;
    if (this.shieldHoldT > 0) {
      this.shieldHoldT -= dt;
      if (this.shieldHoldT <= 0) { this.shieldHoldT = 0; this.shieldLock = true; }
    }
    if (this.shieldLock && this.shieldEnergy >= 1) this.shieldLock = false;
    const on = this.shieldHoldT > 0;
    if (on && !this.shieldOn) { sfx.chime([523, 784, 1046], 0.025, 0.09); sfx.powerHum(0.4); }
    if (!on && this.shieldOn) sfx.chime([784, 523], 0.03, 0.06);
    this.shieldOn = on;
    this.shieldEnergy = on ? this.shieldHoldT / dur : Math.min(1, this.shieldEnergy + dt / (big ? 3.5 : 5));
    this.domeK += ((on ? 1 : 0) - this.domeK) * (1 - Math.exp(-dt * (on ? 14 : 8)));
    // it faces where you are aiming: the camera in the helmet view, the suit's heading otherwise
    const aim = this.cam === 'helmet' ? this.camera.getWorldDirection(tmpV) : this.forward(tmpV);
    if (this.landed) aim.y = Math.max(aim.y, -0.1);
    this.aimDir.lerp(aim.normalize(), 1 - Math.exp(-dt * 12)).normalize();
    this.dome.visible = this.domeK > 0.02;
    this.dome.position.copy(this.pos).addScaledVector(this.aimDir, 0.35 * this.scale);
    this.dome.quaternion.setFromUnitVectors(tmpQv.set(0, 0, 1), this.aimDir);
    this.dome.scale.setScalar(0.6 + 0.4 * this.domeK);
    const u = this.domeMat.uniforms;
    u.uK.value = this.domeK * (this.shieldLock ? 0.4 : 1) * (0.75 + 0.25 * this.shieldEnergy);
    u.uTime.value = this.t;
    u.uHitT.value += dt;
    this.hurtT = Math.max(0, this.hurtT - dt * 1.6);
  }

  /** a bolt moving from a to b: if the dome is up and it crosses it, returns the dome's outward normal there */
  shieldBlock(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 | null {
    if (!this.shieldOn || this.domeK < 0.5) return null;
    const c = this.dome.position, r = this.domeR * this.dome.scale.x * 1.15;
    if (b.distanceTo(c) > r && a.distanceTo(c) > r) {
      // fast bolts can skip right over the dome in one frame: check the closest point of the step too
      const ab = tmpV2.copy(b).sub(a), t = Math.max(0, Math.min(1, tmpV.copy(c).sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
      if (tmpV.copy(a).addScaledVector(ab, t).distanceTo(c) > r) return null;
    }
    const at = b.distanceTo(c) <= r ? b : a;
    const n = at.clone().sub(c).normalize();
    if (n.dot(this.aimDir) < -0.15) return null;   // behind the dome: no cover there
    // ripple where it struck, a flash and a ping
    this.domeMat.uniforms.uHit.value.copy(n).applyQuaternion(this.dome.quaternion.clone().invert());
    this.domeMat.uniforms.uHitT.value = 0;
    const hp = c.clone().addScaledVector(n, this.domeR);
    this.wfx.flash(hp, '#9ff8ff', 1.8 * this.scale, 0.08, 0.9);
    this.wfx.sparks.burst(hp, 10, 12 * this.scale, new THREE.Color('#9ff8ff'), 0.3 * this.scale, 0.3, 4);
    sfx.zap(); sfx.chime([1568 + Math.random() * 200], 0, 0.07);
    this.shake = Math.max(this.shake, 0.08);
    return n;
  }

  /** a sentry bolt got through: a jolt, a spin of the camera, some boost lost. Never the end of the flight. */
  hurt(dir: THREE.Vector3) {
    const d = dir.clone().normalize();
    this.pos.addScaledVector(d, 0.8 * this.scale);
    this.vel.addScaledVector(d, 6);
    this.speed *= 0.75;
    this.boostTank = Math.max(0, this.boostTank - 0.25);
    this.shake = Math.max(this.shake, 0.6);
    this.hurtT = 1;
    this.wfx.flash(this.pos, '#ff7a4a', 2.6 * this.scale, 0.1);
    this.wfx.sparks.burst(this.pos, 14, 14 * this.scale, new THREE.Color('#ffb347'), 0.4 * this.scale, 0.4, 6);
    sfx.clunk(0.6); sfx.bad();
    this.word(['ZAP!', 'BZZT!', 'OOF!'][Math.floor(Math.random() * 3)], this.pos.clone().add(new THREE.Vector3(0, 2.2 * this.scale, 0)), { size: 40, fill: '#ff8a5a' }, true);
  }

  toggleCam() { this.cam = this.cam === 'chase' ? 'helmet' : 'chase'; }

  private updateCamera(dt: number) {
    const s = input.state;
    // while aiming the right stick turns the suit, so the free look settles back
    const freeLook = this.aiming || this.landed ? 0 : 1;
    this.camSide += ((this.landed ? 1 : 0) - this.camSide) * (1 - Math.exp(-dt * 3));
    this.lookYaw += ((s.rx * 2.2 * freeLook) - this.lookYaw) * (1 - Math.exp(-dt * 5));
    this.lookPitch += ((s.ry * 0.8 * freeLook) - this.lookPitch) * (1 - Math.exp(-dt * 5));
    const cam = this.camera;
    const fwd = this.forward(new THREE.Vector3());
    const sc = this.scale;
    const helmet = this.cam === 'helmet' && this.aimK < 0.5;
    this.suit.joints.head.visible = !helmet;
    if (helmet) {
      const head = this.suit.joints.head.getWorldPosition(new THREE.Vector3());
      cam.position.copy(head).addScaledVector(fwd, 0.25 * sc).add(new THREE.Vector3(0, 0.2 * sc, 0));
      const look = cam.position.clone().addScaledVector(fwd, 10);
      look.x += Math.sin(this.yaw + this.lookYaw) * 6 - Math.sin(this.yaw) * 6;
      look.z += Math.cos(this.yaw + this.lookYaw) * 6 - Math.cos(this.yaw) * 6;
      look.y += this.lookPitch * 6;
      cam.up.set(0, 1, 0).applyAxisAngle(fwd, -this.bank * 0.4);
      cam.lookAt(look);
    } else {
      // realistic look: a closer, lower over-the-back camera like a modern action game
      const real = suitLook.real;
      const dist = (real ? (this.landed ? 4.4 : 5.4 + this.speed01 * 1.6) : 6.8 + this.speed01 * 1.2) * sc;
      const yaw = this.yaw + this.lookYaw;
      const h = (real ? (this.landed ? 1.25 : 1.5 + (1 - this.tilt) * 0.5) : 2.2 + (1 - this.tilt) * 0.8) * sc - this.pitch * 2 + this.lookPitch * 5;
      const want = tmpV.set(this.pos.x - Math.sin(yaw) * dist * Math.cos(this.pitch * 0.6), this.pos.y + h, this.pos.z - Math.cos(yaw) * dist * Math.cos(this.pitch * 0.6));
      // on foot the camera sits a little over the right shoulder, like a third-person shooter
      const so = this.camSide * 0.7 * sc;
      want.x -= Math.cos(yaw) * so; want.z += Math.sin(yaw) * so;
      const ground = Math.max(this.world.groundAt(want.x, want.z), 0) + 1.5;
      if (want.y < ground) want.y = ground;
      // carry the camera along with the suit's own movement so it never lags far behind at speed
      const moved = tmpQv.copy(this.pos).sub(this.camPrev);
      if (moved.lengthSq() < 400) { this.camPos.add(moved); this.camLook.add(moved); }
      this.camPos.lerp(want, 1 - Math.exp(-dt * 6));
      cam.position.copy(this.camPos);
      const look = tmpV2.copy(this.pos).addScaledVector(fwd, 4 * sc);
      look.x -= Math.cos(this.yaw) * this.camSide * 0.7 * sc; look.z += Math.sin(this.yaw) * this.camSide * 0.7 * sc;
      if (real) look.y += (this.landed ? 0.55 : 0.35) * sc;
      this.camLook.lerp(look, 1 - Math.exp(-dt * 10));
      cam.up.set(0, 1, 0);
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      if (this.aimK > 0.002) {
        // over the right shoulder, looking down the line of the crosshair
        const k = this.aimK * this.aimK * (3 - 2 * this.aimK);
        const sight = this.sight(tmpV);
        const sp = tmpV2.set(this.pos.x - Math.cos(this.yaw) * 1.15 * sc, this.pos.y + (this.landed ? 0.75 : 0.7) * sc, this.pos.z + Math.sin(this.yaw) * 1.15 * sc)
          .addScaledVector(sight, -4.3 * sc);
        const gy = Math.max(this.world.groundAt(sp.x, sp.z), 0) + 0.5 * sc;
        if (sp.y < gy) sp.y = gy;
        cam.position.lerp(sp, k);
        const lookAt = sp.addScaledVector(sight, 60);
        const look2 = tmpQv.copy(this.camLook).lerp(lookAt, k);
        cam.lookAt(look2);
      }
    }
    this.camPrev.copy(this.pos);
    if (this.shake > 0) {
      this.shake -= dt * 1.5;
      cam.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(this.shake * 0.35));
    }
    const gsp = this.landed ? Math.max(0, Math.min(1, (this.speed / this.scale - JOG_SPEED) / (SPRINT_SPEED - JOG_SPEED))) : 0;
    const fov = (62 + this.speed01 * 10 + (this.boosting ? 5 : 0) + gsp * 9 + (this.dashT >= 0 ? 6 : 0)) * (1 - this.aimK) + (50 + (this.airDashT >= 0 ? 9 * (1 - this.airDashT / AIR_DASH_TIME) : 0)) * this.aimK;
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4));
    // boost kick: a quick punch of the lens that settles back
    if (this.kickT > 0) cam.fov += Math.sin((1 - this.kickT / 0.5) * Math.PI) * 9 * dt * 8;
    cam.updateProjectionMatrix();
  }

  dispose() {
    this.dome.removeFromParent();
    this.scene.remove(this.particles.points, this.trails.points, this.waves.group, this.shieldMesh, this.dust.points, this.wisps.points, this.glowLight, this.glowDisc, this.streaks);
    for (const v of this.vapours) v.m.removeFromParent();
    this.marker.removeFromParent(); for (const d of this.dents) d.m.removeFromParent();
    for (const s of this.shots) s.obj.removeFromParent();
    for (const b of this.beams) b.m.removeFromParent();
    this.mega?.removeFromParent(); this.megaGlow?.removeFromParent(); this.volley.length = 0;
    if (this.glowPushed) this.suit.glowMul = 1;
    this.wfx.dispose();
    for (const r of this.ribbons) r.mesh.removeFromParent();
    for (const b of this.blasters) b.removeFromParent();
    this.suit.joints.head.visible = true;
  }
}
