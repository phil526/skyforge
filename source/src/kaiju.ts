import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { dequantize } from './gltfq';
import glbB64 from '../assets/models/q/kaiju.glb';
import { Pilot, Target } from './flight';
import { World, Box, terrainHeight } from './world';
import { sfx } from './audio';

// Version 33: three huge ROBOT kaiju (Blender models: tools/blender/kaiju.py), one in each part of the world.
// They are giant runaway machines, so nothing alive gets hurt: shoot the four glowing orange cores (the last one,
// the heart, opens once the other three are out) and the kaiju powers down and falls. Their attacks never end the
// flight: glowing orbs (SHIELD bounces them straight back at a core) and ground shockwaves (fly up high over them).

export type KaijuId = 'tidejaw' | 'mossback' | 'bolthorn';

interface KaijuDef {
  id: KaijuId; name: string; prefix: string; where: string;
  /** the title on the entrance cutscene's name card */
  title: string; roarPitch: number;
  home: THREE.Vector3; leash: number; standoff: number; speed: number;
  /** stays at sea level (crab) or follows the ground */
  sea: boolean;
  /** body box half size and its height range above the feet (for bumping into it) */
  box: [number, number, number];
  orb: { color: THREE.Color; speed: number; n: number; spread: number; homing: number };
  wave: { color: THREE.Color; speed: number; range: number };
  gap: number; coreHealth: number; heartHealth: number;
  /** where the orbs come from, in the kaiju's own space (three.js axes) */
  muzzles: THREE.Vector3[];
  wakeDist: number;
  /** how much bigger than the Blender model (they are built in metres; this makes them truly huge) */
  scale: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const KAIJU: Record<KaijuId, KaijuDef> = {
  tidejaw: {
    id: 'tidejaw', name: 'TIDEJAW', prefix: 'kA_', where: 'out at sea', title: 'THE TIDE CRUSHER', roarPitch: 0.85, home: V(20, 0, 430), leash: 90, standoff: 95, speed: 9, sea: true,
    box: [12, 9, 21], orb: { color: new THREE.Color(0.4, 2.2, 2.4), speed: 34, n: 4, spread: 0.08, homing: 0 },
    wave: { color: new THREE.Color(0.7, 1.9, 2.4), speed: 44, range: 150 }, gap: 4.2, coreHealth: 9500, heartHealth: 14000,
    muzzles: [V(4.3, 23.2, 8.7), V(-4.3, 23.2, 8.7)], wakeDist: 260, scale: 1.7,
  },
  mossback: {
    id: 'mossback', name: 'MOSSBACK', prefix: 'kB_', where: 'on Palm Cove, the jungle island', title: 'THE JUNGLE TITAN', roarPitch: 0.7, home: V(-330, 0, 330), leash: 70, standoff: 90, speed: 8, sea: false,
    box: [11, 9, 23], orb: { color: new THREE.Color(1.6, 2.4, 0.4), speed: 24, n: 3, spread: 0.12, homing: 0.5 },
    wave: { color: new THREE.Color(1.4, 1.8, 0.5), speed: 38, range: 130 }, gap: 4.8, coreHealth: 10000, heartHealth: 15000,
    muzzles: [V(0, 21, 30)], wakeDist: 240, scale: 2.0,
  },
  bolthorn: {
    id: 'bolthorn', name: 'BOLTHORN', prefix: 'kC_', where: 'in the city, at Rocket Stadium', title: 'THE STORM BEETLE', roarPitch: 1.15, home: V(646, 0, -319), leash: 35, standoff: 85, speed: 9, sea: false,
    box: [10, 7, 19], orb: { color: new THREE.Color(2.4, 2.1, 0.5), speed: 46, n: 6, spread: 0.2, homing: 0 },
    wave: { color: new THREE.Color(2.2, 1.9, 0.6), speed: 52, range: 140 }, gap: 3.6, coreHealth: 9800, heartHealth: 14500,
    muzzles: [V(0, 27.6, 21.8)], wakeDist: 250, scale: 1.6,
  },
};

let model: THREE.Object3D | null = null;
function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
export async function loadKaijuModel() {
  if (model) return;
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(glbB64 as unknown as string), '');
  dequantize(gltf.scene);
  // the file has no normals (smaller): give every part creased normals once
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!m.geometry.attributes.normal) m.geometry = toCreasedNormals(m.geometry, 0.6);
    m.castShadow = true; m.receiveShadow = true;
  });
  model = gltf.scene;
}

let haloTex: THREE.Texture | null = null;
function halo() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (haloTex = new THREE.CanvasTexture(c));
}
let wallTex: THREE.Texture | null = null;
function wallFade() {
  if (wallTex) return wallTex;
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d')!; const gr = g.createLinearGradient(0, 64, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return (wallTex = new THREE.CanvasTexture(c));
}

interface Core { t: Target; mesh: THREE.Object3D; mat: THREE.MeshStandardMaterial; heart: boolean; open: boolean; smokeT: number }
interface Orb { m: THREE.Mesh; vel: THREE.Vector3; life: number; back: boolean; target: Core | null }
interface Wave { c: THREE.Vector3; r: number; t: number; wall: THREE.Mesh; ring: THREE.Mesh; hit: boolean }

const ORB_GEO = new THREE.SphereGeometry(1.5, 14, 10);
const DEAD = new THREE.Color('#26221f');
const WALL_GEO = new THREE.CylinderGeometry(1, 1, 1, 56, 1, true).translate(0, 0.5, 0);
const RING_GEO = new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2);

type Phase = 'sleep' | 'rise' | 'fight' | 'down' | 'gone';

/** entrance timeline (seconds): rising 0-4.5, the roar from 4.9, back to the suit by 8.2 */
const RISE = 4.5, ROAR_AT = 4.9, INTRO_T = 8.2;
/** kill cam (real seconds): slow motion, then speeding back up while the camera pulls out wide */
const KILL_SLOW = 0.14, KILL_HOLD = 2.6, KILL_RAMP = 3.4;
const roarK = (t: number) => { const a = THREE.MathUtils.smoothstep(t, ROAR_AT - 0.3, ROAR_AT + 0.3), b = 1 - THREE.MathUtils.smoothstep(t, ROAR_AT + 2.0, ROAR_AT + 2.7); return Math.min(a, b); };
const ease = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const tmpM = new THREE.Matrix4(), tmpQa = new THREE.Quaternion(), tmpQb = new THREE.Quaternion(), UPV = new THREE.Vector3(0, 1, 0);

export class Kaiju {
  def: KaijuDef;
  root = new THREE.Group();
  private parts: Record<string, THREE.Object3D> = {};
  private rest: Record<string, THREE.Euler> = {};
  cores: Core[] = [];
  phase: Phase = 'sleep';
  private pt = 0;
  private yaw = 0;
  private walkPh = 0;
  private attackT = 3;
  private attackN = 0;
  /** the move being wound up: 'volley' or 'slam', and how far into it */
  private move: '' | 'volley' | 'slam' = '';
  private moveT = 0;
  private fired = false;
  private orbs: Orb[] = [];
  private waves: Wave[] = [];
  private coreMat: THREE.MeshStandardMaterial;
  private orbMat: THREE.MeshBasicMaterial;
  private orbBack = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.8, 2.6) });
  private haloMat: THREE.SpriteMaterial;
  private haloBack = new THREE.SpriteMaterial({ map: halo(), color: new THREE.Color(0.4, 1.6, 2.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  private wallMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private eyeMats: THREE.MeshStandardMaterial[] = [];
  private box: Box = { min: new THREE.Vector3(), max: new THREE.Vector3() };
  private jolt = 0;
  private heartOpen = 0;
  private downT = 0;
  defeated = false;
  /** shield blocks, hits taken, orbs bounced back (results + hints) */
  blocks = 0; hits = 0; bounced = 0; waveDodges = 0;
  say: (m: string, secs?: number) => void = () => {};
  onHeart: ((t: Target) => void) | null = null;
  private bar: HTMLElement;
  private barFill: HTMLElement;
  /** (Version 34) cutscenes: the entrance (rise + roar + name card) and the slow-mo kill cam on the final blow */
  cut: null | { kind: 'intro' | 'kill'; t: number; hold: THREE.Vector3; end: number } = null;
  timeScale = 1;
  /** real (unscaled) frame time, set by the game loop: cutscenes run on it while the world is in slow motion */
  realDt = 1 / 60;
  private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3(); private camFov = 50; private camBlend = 0;
  private killAt = new THREE.Vector3();
  private cutBox: HTMLElement;
  private roared = false;

  constructor(id: KaijuId, private scene: THREE.Scene, private world: World, private pilot: Pilot) {
    const D = (this.def = KAIJU[id]);
    this.coreMat = new THREE.MeshStandardMaterial({ color: '#ffb060', emissive: new THREE.Color(1, 0.42, 0.06), emissiveIntensity: 3, roughness: 0.25 });
    this.orbMat = new THREE.MeshBasicMaterial({ color: D.orb.color });
    this.haloMat = new THREE.SpriteMaterial({ map: halo(), color: D.orb.color.clone().multiplyScalar(0.9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.wallMat = new THREE.MeshBasicMaterial({ map: wallFade(), color: D.wave.color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ringMat = new THREE.MeshBasicMaterial({ color: D.wave.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
    // copy this kaiju's parts out of the shared model; everything hangs off the body (legs too, so they bob with it)
    const src = model ? model.children.filter((o) => o.name.startsWith(D.prefix)) : [];
    for (const o of src) {
      const c = o.clone(true);
      this.parts[o.name.slice(3)] = c;
    }
    const body = this.parts.body || new THREE.Group();
    this.root.add(body);
    for (const [k, o] of Object.entries(this.parts)) if (k !== 'body') body.add(o);
    const sub: [string, string][] = id === 'tidejaw' ? [['clawL', 'armL'], ['clawR', 'armR'], ['core0', 'armL'], ['core1', 'armR']]
      : id === 'mossback' ? [['tail1', 'tail0'], ['jaw', 'head']] : [['core2', 'head']];
    for (const [c, p] of sub) if (this.parts[c] && this.parts[p]) this.parts[p].attach(this.parts[c]);
    for (const [k, o] of Object.entries(this.parts)) this.rest[k] = o.rotation.clone();
    // eyes: their own material so they can go dark at the end
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mm = m.material as THREE.MeshStandardMaterial;
      if (mm && /aqua|lime|lilac/.test(mm.name)) {
        let e = this.eyeMats.find((x) => x.name === mm.name);
        if (!e) { e = mm.clone(); e.emissiveIntensity = 2.5; this.eyeMats.push(e); }
        m.material = e;
      }
    });
    // the four cores: glowing material each, and a target marker in world space that follows them
    for (let i = 0; i < 4; i++) {
      const mesh = this.parts['core' + i];
      if (!mesh) continue;
      const mat = this.coreMat.clone();
      mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = mat; m.castShadow = false; } });
      const heart = i === 3;
      const marker = new THREE.Object3D();
      scene.add(marker);
      const h = heart ? D.heartHealth : D.coreHealth;
      const t: Target = { kind: 'drone', obj: marker, radius: (heart ? 3.4 : 3.0) * D.scale, alive: true, color: new THREE.Color('#ff8a2a'), health: h, maxHealth: h, cap: 420, kaiju: true };
      this.cores.push({ t, mesh, mat, heart, open: !heart, smokeT: 0 });
    }
    // start: the crab hides under the sea, the beetle under the city, the dinosaur sleeps lying down
    const h = D.home;
    this.yaw = Math.atan2(-h.x, -h.z);
    this.root.position.set(h.x, this.groundY(h.x, h.z) + this.sleepDrop(), h.z);
    this.root.rotation.y = this.yaw;
    this.root.scale.setScalar(D.scale);
    if (id === 'mossback') this.eyeMats.forEach((e) => (e.emissiveIntensity = 0.3));
    scene.add(this.root);
    world.boxes.push(this.box);
    this.updateMarkers();
    // boss health bar
    this.bar = document.createElement('div');
    this.bar.className = 'kaijubar hide';
    this.bar.innerHTML = `<div class="kn">${D.name}</div><div class="kb"><i></i></div>`;
    this.barFill = this.bar.querySelector('i')!;
    (document.getElementById('hud') || document.body).appendChild(this.bar);
    // letterbox bars + name card for the cutscenes (tap or press A to skip the entrance)
    this.cutBox = document.createElement('div');
    this.cutBox.className = 'kcutbox';
    this.cutBox.innerHTML = `<i class="lb t"></i><i class="lb b"></i><div class="kcard"><b>${D.name}</b><span>${D.title}</span></div><div class="skip">Press A or tap to skip</div>`;
    this.cutBox.addEventListener('pointerdown', () => { if (this.cut?.kind === 'intro') this.skipCut(); });
    document.body.appendChild(this.cutBox);
  }

  /** the targets the suit can shoot right now (the heart joins once it opens) */
  get targets() { return this.cores.filter((c) => !c.heart).map((c) => c.t); }
  get coresDown() { return this.cores.filter((c) => !c.t.alive).length; }
  get awake() { return this.phase !== 'sleep'; }
  get position() { return this.root.position; }
  get health01() {
    let h = 0, m = 0;
    for (const c of this.cores) { h += Math.max(0, c.t.health || 0); m += c.t.maxHealth || 1; }
    return h / m;
  }

  private groundY(x: number, z: number) { return this.def.sea ? 0 : Math.max(0, terrainHeight(x, z)); }
  private sleepDrop() { return (this.def.id === 'mossback' ? -6 : this.def.id === 'tidejaw' ? -38 : -30) * this.def.scale; }

  private wake() {
    if (this.phase !== 'sleep') return;
    this.phase = 'rise'; this.pt = 0;
    sfx.alarm(3); sfx.rumble(4); sfx.bassHit(1.4);
    this.bar.classList.remove('hide');
    this.cut = { kind: 'intro', t: 0, hold: this.pilot.pos.clone(), end: INTRO_T };
    this.letterbox(true);
  }

  update(dt: number, time: number) {
    const p = this.pilot, D = this.def;
    this.pt += dt;
    if (this.cut) this.cutStep();
    if (this.heartOpen > 0 && this.heartOpen < 1) this.heartOpen = Math.min(1, this.heartOpen + dt * 0.8);
    const R = this.root;
    const flat = Math.hypot(p.pos.x - R.position.x, p.pos.z - R.position.z);
    if (this.phase === 'sleep') {
      if (flat < D.wakeDist) this.wake();
      if (D.id === 'mossback') this.parts.head && (this.parts.head.rotation.x = this.rest.head.x + 0.35 + Math.sin(time * 0.6) * 0.03);
    } else if (this.phase === 'rise') {
      const u = Math.min(1, this.pt / RISE), e = u * u * (3 - 2 * u);
      const gy = this.groundY(R.position.x, R.position.z);
      R.position.y = gy + this.sleepDrop() * (1 - e);
      p.shake = Math.max(p.shake, 0.25 * (1 - u) * Math.min(1, 300 / Math.max(60, flat)));
      // spray / dust bursting out round it
      if (Math.random() < dt * 14) {
        const a = Math.random() * Math.PI * 2, rr = (14 + Math.random() * 12) * D.scale;
        const at = R.position.clone().add(V(Math.cos(a) * rr, 0, Math.sin(a) * rr)).setY(gy + 1);
        p.particles.burst(at, 10, 16, D.sea ? new THREE.Color('#e8fbff') : new THREE.Color('#9a8a70'), 3.2, 1.4, D.sea ? 14 : 6);
      }
      if (D.id === 'mossback') this.eyeMats.forEach((m) => (m.emissiveIntensity = 0.3 + 2.2 * e));
      if (u < 1) this.face(dt * 0.6);
      // the roar: a big stretch, the loudest noise in the world, the name card
      if (!this.roared && this.pt >= ROAR_AT) {
        this.roared = true;
        sfx.roar(D.roarPitch); sfx.bassHit(1.8);
        this.cutBox.classList.add('named');
      }
      if (this.roared && this.pt < ROAR_AT + 2.2) p.shake = Math.max(p.shake, 0.45);
      if (this.pt >= ROAR_AT + 2.5) this.cutBox.classList.remove('named');
      this.roarPose(this.pt < RISE ? Math.sin(u * Math.PI) * 0.35 : roarK(this.pt));
      if (this.pt >= INTRO_T) this.startFight();
    } else if (this.phase === 'fight') {
      this.fight(dt, time, flat);
    } else if (this.phase === 'down') {
      this.fall(dt);
    }
    // cores glow and pulse; a knocked-out core goes dark and smokes
    for (const c of this.cores) {
      if (c.t.alive) {
        const pulse = c.heart && !c.open ? 0.4 : 2.6 + Math.sin(time * 6 + (c.heart ? 1 : 0)) * 1.2;
        c.mat.emissiveIntensity += (pulse - c.mat.emissiveIntensity) * Math.min(1, dt * 8);
      } else {
        c.mat.emissiveIntensity *= Math.exp(-dt * 3);
        c.mat.color.lerp(DEAD, Math.min(1, dt * 3));
        c.smokeT -= dt;
        if (c.smokeT <= 0 && this.phase !== 'gone') {
          c.smokeT = 0.12;
          p.particles.burst(c.t.obj.position, 2, 3, new THREE.Color('#3a3a3a'), 2.4, 1.6, -3);
        }
      }
    }
    this.updateMarkers();
    this.updateBox();
    this.updateOrbs(dt);
    this.updateWaves(dt);
    this.barFill.style.transform = `scaleX(${this.health01.toFixed(3)})`;
  }

  /** turn to look at the suit */
  private face(k: number) {
    const p = this.pilot.pos, R = this.root.position;
    const want = Math.atan2(p.x - R.x, p.z - R.z);
    let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += THREE.MathUtils.clamp(d, -k, k);
    this.root.rotation.y = this.yaw;
  }

  private fight(dt: number, time: number, flat: number) {
    const p = this.pilot, D = this.def, R = this.root;
    // walk: keep a stand-off distance from the suit, never far from home
    const toP = V(p.pos.x - R.position.x, 0, p.pos.z - R.position.z);
    const want = R.position.clone();
    if (flat > D.standoff + 15) want.addScaledVector(toP.normalize(), 1);
    else if (flat < D.standoff - 25) want.addScaledVector(toP.normalize(), -1);
    const homeOff = V(want.x - D.home.x, 0, want.z - D.home.z);
    let step = 0;
    if (this.move === '' && homeOff.length() < D.leash) {
      const dir = want.sub(R.position).setY(0);
      if (dir.lengthSq() > 1e-4) { dir.setLength(D.speed * dt); R.position.add(dir); step = D.speed; }
    } else if (homeOff.length() >= D.leash) {
      // drift back home slowly
      const back = V(D.home.x - R.position.x, 0, D.home.z - R.position.z);
      if (back.length() > D.leash * 0.8) { back.setLength(D.speed * 0.5 * dt); R.position.add(back); step = D.speed * 0.5; }
    }
    const gy = this.groundY(R.position.x, R.position.z);
    R.position.y += (gy - R.position.y) * Math.min(1, dt * 3);
    this.face(dt * (this.move ? 0.35 : 0.7));
    this.walkPh += dt * (step > 0 ? 2.2 : 0.4);
    this.jolt = Math.max(0, this.jolt - dt * 2);
    // attacks: wind up, then fire (orb volley) or slam (shockwave). Only while the suit is near.
    if (this.move) {
      this.moveT += dt;
      const WIND = this.move === 'slam' ? 1.4 : 1.0;
      if (!this.fired && this.moveT >= WIND) {
        this.fired = true;
        if (this.move === 'volley') this.volley(); else this.slam();
      }
      if (this.moveT >= WIND + (this.move === 'slam' ? 0.9 : 0.7)) { this.move = ''; this.attackT = D.gap * (0.8 + Math.random() * 0.4); }
    } else if (flat < 240) {
      this.attackT -= dt;
      if (this.attackT <= 0) {
        this.attackN++;
        this.move = this.attackN % 3 === 0 ? 'slam' : 'volley';
        this.moveT = 0; this.fired = false;
        if (this.move === 'slam') { sfx.chargeUp(1.2); sfx.rumble(1.5); this.say('SHOCKWAVE coming! Fly up HIGH!', 2.2); }
        else { sfx.chargeUp(0.8); if (this.blocks < 2) this.say('Press SHIELD to bounce its orbs back!', 2.2); }
      }
    }
    this.pose(time, step);
  }

  /** the rise: a big stretch and a roar */
  private roarPose(k: number) {
    const P = this.parts, r = this.rest, id = this.def.id;
    if (id === 'tidejaw') { if (P.armL) P.armL.rotation.x = r.armL.x - 0.7 * k; if (P.armR) P.armR.rotation.x = r.armR.x - 0.7 * k; if (P.clawL) P.clawL.rotation.x = r.clawL.x + 0.5 * k; if (P.clawR) P.clawR.rotation.x = r.clawR.x + 0.5 * k; }
    if (id === 'mossback') { if (P.head) P.head.rotation.x = r.head.x - 0.45 * k; if (P.jaw) P.jaw.rotation.x = r.jaw.x + 0.55 * k; }
    if (id === 'bolthorn') { if (P.head) P.head.rotation.x = r.head.x - 0.4 * k; if (P.wingL) P.wingL.rotation.z = r.wingL.z + 0.7 * k; if (P.wingR) P.wingR.rotation.z = r.wingR.z - 0.7 * k; }
  }

  /** walking legs, idle sway, wind-ups and slams, the heart hatch */
  private pose(time: number, step: number) {
    const P = this.parts, r = this.rest, id = this.def.id;
    const ph = this.walkPh, amp = step > 0 ? 1 : 0.15;
    const wind = this.move ? Math.min(1, this.moveT / (this.move === 'slam' ? 1.4 : 1.0)) : 0;
    const after = this.move && this.fired ? Math.max(0, 1 - (this.moveT - (this.move === 'slam' ? 1.4 : 1.0)) / 0.5) : 0;
    const slamUp = this.move === 'slam' ? (this.fired ? -0.15 * after : wind * wind) : 0;
    const vol = this.move === 'volley' ? (this.fired ? after : wind) : 0;
    const body = P.body;
    for (const [k, o] of Object.entries(P)) {
      if (!k.startsWith('leg')) continue;
      const i = parseInt(k.replace(/\D/g, '') || '0', 10) || (k.includes('b') ? 1 : 0);
      const side = k.endsWith('L') ? 1 : -1;
      const off = (i % 2 ? Math.PI : 0) + (side > 0 ? 0 : Math.PI);
      o.rotation.x = r[k].x + Math.sin(ph * 3 + off) * 0.16 * amp;
      o.rotation.z = r[k].z + Math.max(0, Math.cos(ph * 3 + off)) * 0.1 * amp * side + (this.phase === 'down' ? 0 : 0);
    }
    if (body) {
      body.position.y = Math.abs(Math.sin(ph * 3)) * 0.35 * amp + this.jolt * -0.8;
      body.rotation.z = Math.sin(ph * 3) * 0.015 * amp;
      body.rotation.x = 0;
    }
    if (id === 'tidejaw') {
      const raise = -0.75 * slamUp - 0.25 * vol;
      if (P.armL) { P.armL.rotation.x = r.armL.x + raise + Math.sin(time * 0.9) * 0.05; P.armL.rotation.y = r.armL.y + Math.sin(time * 0.7) * 0.08; }
      if (P.armR) { P.armR.rotation.x = r.armR.x + raise + Math.sin(time * 0.9 + 1) * 0.05; P.armR.rotation.y = r.armR.y - Math.sin(time * 0.7 + 1) * 0.08; }
      const snap = Math.max(0, Math.sin(time * 2.2)) * 0.35 + vol * 0.2;
      if (P.clawL) P.clawL.rotation.x = r.clawL.x + snap;
      if (P.clawR) P.clawR.rotation.x = r.clawR.x + Math.max(0, Math.sin(time * 2.2 + 1.7)) * 0.35 + vol * 0.2;
      if (P.hatch) P.hatch.rotation.x = r.hatch.x - 1.4 * this.heartOpen;
    } else if (id === 'mossback') {
      if (body) { body.rotation.x = -0.32 * slamUp; body.position.y += 4 * Math.max(0, slamUp); }
      if (P.head) P.head.rotation.x = r.head.x + Math.sin(time * 1.1) * 0.05 - 0.3 * vol + 0.2 * slamUp;
      if (P.jaw) P.jaw.rotation.x = r.jaw.x + 0.55 * vol + Math.max(0, Math.sin(time * 0.8)) * 0.06;
      if (P.tail0) P.tail0.rotation.y = r.tail0.y + Math.sin(time * 1.3) * 0.18;
      if (P.tail1) P.tail1.rotation.y = r.tail1.y + Math.sin(time * 1.3 - 0.8) * 0.25;
      if (P.hatch) P.hatch.rotation.x = r.hatch.x - 1.4 * this.heartOpen;
    } else {
      if (body) { body.rotation.x = -0.22 * slamUp; body.position.y += 2.5 * Math.max(0, slamUp); }
      if (P.head) P.head.rotation.x = r.head.x + Math.sin(time * 1.4) * 0.04 - 0.35 * vol;
      const w = Math.max(this.heartOpen * 1.15, 0.35 * vol, 0.25 * Math.max(0, slamUp));
      if (P.wingL) { P.wingL.rotation.z = r.wingL.z + w; P.wingL.rotation.x = r.wingL.x - 0.15 * w; }
      if (P.wingR) { P.wingR.rotation.z = r.wingR.z - w; P.wingR.rotation.x = r.wingR.x - 0.15 * w; }
    }
  }

  private volley() {
    const D = this.def, p = this.pilot;
    const n = D.orb.n + (this.coresDown >= 2 ? 1 : 0);
    sfx.at('zap', this.root.position, { vol: 0.9, ref: 60, max: 600 }); sfx.bassHit(0.6);
    for (let i = 0; i < n; i++) {
      const mz = D.muzzles[i % D.muzzles.length];
      const from = this.root.localToWorld(mz.clone());
      const d = p.pos.distanceTo(from);
      const lead = p.vel.clone().multiplyScalar((d / D.orb.speed) * 0.5);
      const aim = p.pos.clone().add(lead);
      const dir = aim.sub(from).normalize();
      const s = D.orb.spread * (n > 1 ? (i / (n - 1) - 0.5) * 2 : 0);
      dir.applyAxisAngle(V(0, 1, 0), s).add(V(0, (Math.random() - 0.5) * 0.05, 0)).normalize();
      const m = new THREE.Mesh(ORB_GEO, this.orbMat);
      const sp = new THREE.Sprite(this.haloMat); sp.scale.setScalar(8); m.add(sp);
      m.position.copy(from);
      this.scene.add(m);
      this.orbs.push({ m, vel: dir.multiplyScalar(D.orb.speed), life: 6, back: false, target: null });
      p.wfx.flash(from, '#' + D.orb.color.clone().multiplyScalar(0.4).getHexString(), 6, 0.1, 1);
    }
  }

  private slam() {
    const D = this.def, p = this.pilot, R = this.root;
    const front = R.localToWorld(V(0, 0, this.def.id === 'tidejaw' ? 26 : this.def.id === 'mossback' ? 12 : 10));
    const gy = this.groundY(front.x, front.z);
    front.y = gy;
    const wall = new THREE.Mesh(WALL_GEO, this.wallMat.clone());
    const ring = new THREE.Mesh(RING_GEO, this.ringMat.clone());
    wall.position.copy(front); ring.position.copy(front).setY(gy + 0.4);
    this.scene.add(wall, ring);
    this.waves.push({ c: front.clone(), r: 6, t: 0, wall, ring, hit: false });
    this.jolt = 1;
    sfx.boom(); sfx.bassHit(1.8); sfx.rumble(1.2);
    p.shake = Math.max(p.shake, 0.5 * Math.min(1, 160 / Math.max(40, p.pos.distanceTo(front))));
    p.particles.burst(front.clone().setY(gy + 1), 40, 22, D.sea ? new THREE.Color('#e8fbff') : new THREE.Color('#a89878'), 3.5, 1.3, D.sea ? 16 : 7);
    p.word(D.sea ? 'SPLOOSH!' : 'BOOM!', front.clone().add(V(0, 12, 0)), { size: 60, fill: '#ffd23a', burst: '#ff5a2a' }, true);
  }

  private openCores() { return this.cores.filter((c) => c.t.alive && c.open); }

  private updateOrbs(dt: number) {
    const p = this.pilot, D = this.def;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.life -= dt;
      const prev = o.m.position.clone();
      if (o.back) {
        // a bounced orb homes in on a core
        if (!o.target || !o.target.t.alive) { const oc = this.openCores(); o.target = oc.length ? oc.reduce((a, b) => (a.t.obj.position.distanceTo(o.m.position) < b.t.obj.position.distanceTo(o.m.position) ? a : b)) : null; }
        if (o.target) { const want = o.target.t.obj.position.clone().sub(o.m.position).setLength(80); o.vel.lerp(want, Math.min(1, dt * 6)); }
      } else if (D.orb.homing > 0) {
        const want = p.pos.clone().sub(o.m.position).setLength(D.orb.speed);
        o.vel.lerp(want, Math.min(1, dt * D.orb.homing * 0.5));
      }
      o.m.position.addScaledVector(o.vel, dt);
      let dead = o.life <= 0 || o.m.position.y < this.groundY(o.m.position.x, o.m.position.z) - 0.5;
      if (!dead && !o.back) {
        const n = p.shieldBlock(prev, o.m.position);
        if (n) {
          this.blocks++; o.back = true; o.life = 4; o.target = null;
          o.m.material = this.orbBack; (o.m.children[0] as THREE.Sprite).material = this.haloBack;
          o.vel.reflect(n).multiplyScalar(1.5);
          if (this.blocks === 1) this.say('Bounced! It flies back at a core!', 2);
        } else if (o.m.position.distanceTo(p.pos) < 1.3 * p.scale + 1.5) {
          this.hits++; p.hurt(o.vel); dead = true;
        }
      }
      if (!dead && o.back) {
        for (const c of this.openCores()) {
          if (c.t.obj.position.distanceTo(o.m.position) > c.t.radius + 1.6) continue;
          this.bounced++; p.hit(c.t, 900); dead = true; break;
        }
      }
      if (dead) {
        p.wfx.sparks.burst(o.m.position, 10, 12, o.back ? new THREE.Color('#7ff6ff') : D.orb.color, 0.5, 0.4, 4);
        o.m.removeFromParent(); this.orbs.splice(i, 1);
      }
    }
  }

  private updateWaves(dt: number) {
    const p = this.pilot, D = this.def;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.t += dt;
      const prevR = w.r;
      w.r += D.wave.speed * dt;
      const fade = Math.max(0, 1 - w.r / D.wave.range);
      const H = 9 * D.scale;
      w.wall.scale.set(w.r, H * (0.6 + fade * 0.6), w.r);
      (w.wall.material as THREE.MeshBasicMaterial).opacity = 0.85 * fade;
      w.ring.scale.set(w.r, 1, w.r);
      (w.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * fade;
      // the wall passes the suit: low down = a hit (unless the shield is up), high up = dodged
      const d = Math.hypot(p.pos.x - w.c.x, p.pos.z - w.c.z);
      if (!w.hit && d >= prevR - 2 && d <= w.r + 2) {
        w.hit = true;
        const above = p.pos.y - this.groundY(p.pos.x, p.pos.z);
        if (above < H + 1.5) {
          if (p.shieldOn) { this.blocks++; p.wfx.sparks.burst(p.pos, 16, 14, new THREE.Color('#7ff6ff'), 0.4, 0.4, 4); sfx.chime([880, 1320], 0.03, 0.1); }
          else { this.hits++; p.hurt(V(p.pos.x - w.c.x, 6, p.pos.z - w.c.z)); }
        } else {
          this.waveDodges++;
          if (this.waveDodges <= 2) p.word('DODGED!', p.pos.clone().add(V(0, 3, 0)), { size: 40, fill: '#9ff8ff' }, true);
        }
      }
      if (D.sea && Math.random() < dt * 30) {
        const a = Math.random() * Math.PI * 2;
        p.particles.burst(V(w.c.x + Math.cos(a) * w.r, 0.5, w.c.z + Math.sin(a) * w.r), 2, 8, new THREE.Color('#e8fbff'), 2, 0.8, 12);
      }
      if (w.r >= D.wave.range) { w.wall.removeFromParent(); w.ring.removeFromParent(); this.waves.splice(i, 1); }
    }
  }

  private letterbox(on: boolean) {
    this.cutBox.classList.toggle('on', on);
    this.cutBox.classList.toggle('intro', on && this.cut?.kind === 'intro');
    document.body.classList.toggle('kcut', on);
  }

  /** a point near the kaiju in its own facing frame (x right, y up, z towards where it looks), sized by its scale */
  private frame(dx: number, dy: number, dz: number, base?: THREE.Vector3) {
    const S = this.def.scale, R = this.root.position;
    const b = base || V(R.x, this.groundY(R.x, R.z), R.z);
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    return V(b.x + (dx * c + dz * sn) * S, b.y + dy * S, b.z + (-dx * sn + dz * c) * S);
  }

  /** where the head is (for the roar close-up) */
  private headPoint() {
    const P = this.parts;
    if (P.head) return P.head.localToWorld(V(0, 0, this.def.id === 'mossback' ? 5 : 3));
    return this.root.localToWorld(V(0, 21, 10));
  }

  /** move the cutscene camera along its shots; the kill cam also sets the world's slow motion */
  private cutStep() {
    const c = this.cut!, D = this.def;
    c.t += this.realDt;
    if (c.kind === 'intro') {
      const t = this.pt;
      // in the city the camera stays above the rooftops
      const up = D.id === 'bolthorn' ? 26 : 0;
      if (t < 2.4) { const k = ease(t / 2.4); this.camPos.lerpVectors(this.frame(-62, 7 + up, 104), this.frame(-44, 10 + up, 86), k); this.camLook.copy(this.frame(0, 13, 0)); this.camFov = 52; }
      else if (t < ROAR_AT - 0.1) { const k = ease((t - 2.4) / (ROAR_AT - 2.5)); this.camPos.lerpVectors(this.frame(78, 5 + up, 42), this.frame(56, 9 + up, 72), k); this.camLook.copy(this.frame(0, 19, 0)); this.camFov = 50; }
      else {
        // the roar close-up: low, in front of its face, slowly pushing in
        const h = this.headPoint(), k = ease((t - ROAR_AT) / 2.6);
        const fwd = V(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        this.camPos.copy(h).addScaledVector(fwd, (40 - 10 * k) * D.scale).add(V(0, (D.id === 'bolthorn' ? 2 : -7) * D.scale, 0)).add(V(fwd.z, 0, -fwd.x).multiplyScalar(6 * D.scale));
        this.camLook.copy(h); this.camFov = 46;
      }
      this.camBlend = ease((t - (INTRO_T - 0.9)) / 0.9);
    } else {
      // kill cam
      const t = c.t, S = D.scale;
      this.timeScale = t < KILL_HOLD ? KILL_SLOW : t < KILL_RAMP ? KILL_SLOW + (1 - KILL_SLOW) * ease((t - KILL_HOLD) / (KILL_RAMP - KILL_HOLD)) : 1;
      const kc = this.root.position.clone().add(V(0, 14 * S, 0));
      const oh = this.killAt.clone().sub(kc).setY(0);
      if (oh.lengthSq() < 1) oh.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      oh.normalize().applyAxisAngle(UPV, 0.75 + t * 0.3);
      const close = this.killAt.clone().addScaledVector(oh, 58 * S).add(V(0, 14 * S, 0));
      const wide = this.frame(0, 34, 0).add(V(Math.sin(this.yaw + 2.2), 0, Math.cos(this.yaw + 2.2)).multiplyScalar(115 * S));
      const w = ease((t - KILL_HOLD) / 1.4);
      // swing round the kaiju (not through it) from the close-up to the wide shot
      const polar = (q: THREE.Vector3) => { const d = q.clone().sub(kc); return [Math.atan2(d.x, d.z), Math.hypot(d.x, d.z), d.y]; };
      const [a0, d0, h0] = polar(close), [a1, d1, h1] = polar(wide);
      let da = a1 - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
      const a = a0 + da * w, dd = d0 + (d1 - d0) * w + Math.sin(w * Math.PI) * 30 * S, hh = h0 + (h1 - h0) * w;
      this.camPos.set(kc.x + Math.sin(a) * dd, kc.y + hh, kc.z + Math.cos(a) * dd);
      this.camLook.lerpVectors(this.killAt, kc, w);
      this.camFov = 42 + 10 * w;
      if (c.end === 99 && this.defeated && this.downT >= 5.2) c.end = t + 0.9;
      this.camBlend = c.end === 99 ? 0 : ease(1 - (c.end - t) / 0.9);
      if (t >= c.end) { this.cut = null; this.timeScale = 1; this.letterbox(false); }
    }
    const gy = this.groundY(this.camPos.x, this.camPos.z);
    this.camPos.y = Math.max(this.camPos.y, gy + 3);
    // never inside a building
    const q = this.camPos;
    for (const b of this.world.boxes) {
      if (b === this.box) continue;
      if (q.x > b.min.x - 2 && q.x < b.max.x + 2 && q.z > b.min.z - 2 && q.z < b.max.z + 2 && q.y > b.min.y - 2 && q.y < b.max.y + 3) q.y = b.max.y + 3;
    }
    // and with a clear view: if a building is in the way, rise until it is not
    for (let i = 0; i < 8 && this.blocked(q, this.camLook); i++) q.y += 8;
  }

  private ray = new THREE.Ray(); private bx = new THREE.Box3(); private hitP = new THREE.Vector3();
  private blocked(from: THREE.Vector3, to: THREE.Vector3) {
    const d = from.distanceTo(to) - 6 * this.def.scale;
    if (d <= 0) return false;
    this.ray.set(from, to.clone().sub(from).normalize());
    for (const b of this.world.boxes) {
      if (b === this.box) continue;
      this.bx.min.copy(b.min); this.bx.max.copy(b.max);
      if (this.ray.intersectBox(this.bx, this.hitP) && this.hitP.distanceTo(from) < d) return true;
    }
    return false;
  }

  /** the game loop calls this after the suit has set its own camera: the cutscene takes over (and blends back) */
  applyCam(cam: THREE.PerspectiveCamera) {
    if (!this.cut) return;
    const b = this.camBlend;
    tmpM.lookAt(this.camPos, this.camLook, UPV); tmpQa.setFromRotationMatrix(tmpM);
    tmpQb.copy(cam.quaternion);
    cam.position.lerpVectors(this.camPos, cam.position, b);
    cam.quaternion.slerpQuaternions(tmpQa, tmpQb, b);
    cam.fov = this.camFov + (cam.fov - this.camFov) * b;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** a core was knocked out (called by the mission when the suit's shot finishes one) */
  coreDown(t: Target) {
    const c = this.cores.find((x) => x.t === t);
    if (!c) return;
    const p = this.pilot;
    this.jolt = 1;
    sfx.bassHit(1.4); sfx.powerDown(); sfx.sparks();
    p.wfx.sparks.burst(t.obj.position, 40, 26, new THREE.Color('#ffb347'), 0.7, 0.8, 8);
    p.shake = Math.max(p.shake, 0.35);
    if (c.heart) { this.startDown(); return; }
    const left = this.cores.filter((x) => !x.heart && x.t.alive).length;
    if (left > 0) this.say(`Core down! ${left} more to go!`, 2.5);
    else {
      // the heart opens
      const h = this.cores.find((x) => x.heart);
      if (h) { h.open = true; this.onHeart?.(h.t); }
      this.heartOpen = 0.001;
      sfx.servo(1, true); sfx.alarm(2);
      this.say('Its HEART CORE is open! Shoot it!', 3.5);
    }
    // a knocked-out core cancels the move it was winding up
    if (this.move && !this.fired) { this.move = ''; this.attackT = 2.2; }
  }

  private startFight() {
    const p = this.pilot, D = this.def, R = this.root;
    this.phase = 'fight'; this.pt = 0; this.attackT = 2.5;
    this.cut = null; this.letterbox(false);
    R.position.y = this.groundY(R.position.x, R.position.z);
    sfx.bassHit(1.2);
    p.word(D.name + '!', R.position.clone().add(V(0, 34 * D.scale, 0)), { size: 70, fill: '#ffb347', burst: '#ff4a1a' }, true);
    this.say('Shoot the glowing ORANGE cores!', 3.5);
  }

  /** skip the entrance (A / tap): straight to the fight */
  skipCut() {
    if (this.cut?.kind !== 'intro') return;
    this.cutBox.classList.remove('named');
    this.roarPose(0);
    this.startFight();
  }

  private startDown() {
    this.phase = 'down'; this.downT = 0; this.move = '';
    sfx.alarm(1); sfx.powerDown(); sfx.rumble(5); sfx.slowmo();
    this.say(`${this.def.name} is powering down!`, 3);
    // the final blow: slow motion and a camera that swings round the heart core
    const h = this.cores.find((c) => c.heart);
    this.killAt.copy(h ? h.t.obj.position : this.root.position);
    this.cut = { kind: 'kill', t: 0, hold: this.pilot.pos.clone(), end: 99 };
    this.timeScale = KILL_SLOW;
    this.pilot.flashReq = Math.max(this.pilot.flashReq, 0.45);
    this.letterbox(true);
    for (const o of this.orbs) o.m.removeFromParent();
    this.orbs.length = 0;
  }

  private fall(dt: number) {
    const p = this.pilot, R = this.root, P = this.parts, id = this.def.id;
    this.downT += dt;
    const u = Math.min(1, this.downT / 4.5), e = u * u;
    this.eyeMats.forEach((m) => (m.emissiveIntensity *= Math.exp(-dt * 1.5)));
    // little explosions all over it, then one big one
    if (this.downT < 3.6 && Math.random() < dt * 6) {
      const at = R.localToWorld(V((Math.random() - 0.5) * 20, 8 + Math.random() * 14, (Math.random() - 0.5) * 24));
      p.wfx.flash(at, '#ffd27a', 9, 0.12);
      p.wfx.sparks.burst(at, 18, 20, new THREE.Color('#ffb347'), 0.6, 0.6, 8);
      p.particles.burst(at, 10, 8, new THREE.Color('#4a4a4a'), 3, 1.4, -2);
      sfx.at('zap', at, { vol: 0.6, ref: 60, max: 600 });
      if (Math.random() < 0.4) sfx.boom();
    }
    const body = P.body;
    if (body) {
      if (id === 'tidejaw') { R.position.y = -22 * this.def.scale * e; body.rotation.z = 0.25 * e; }
      else { body.position.y = -(id === 'mossback' ? 7 : 6) * e; body.rotation.z = 0.12 * e; body.rotation.x = 0.06 * e; }
    }
    for (const [k, o] of Object.entries(P)) if (k.startsWith('leg')) o.rotation.z = this.rest[k].z + (k.endsWith('L') ? 1 : -1) * 0.45 * e;
    if (P.head) P.head.rotation.x = this.rest.head.x + 0.35 * e;
    if (this.downT >= 3.8 && !this.defeated) {
      this.defeated = true;
      const at = R.position.clone().add(V(0, 18 * this.def.scale, 0));
      p.wfx.flash(at, '#ffffff', 30, 0.2);
      p.wfx.sparks.burst(at, 60, 40, new THREE.Color('#ffd27a'), 1, 1, 8);
      p.particles.burst(at, 50, 26, new THREE.Color('#ffb347'), 4, 1.4, 2);
      p.shake = Math.max(p.shake, 0.8);
      sfx.boom(); sfx.bassHit(2);
      p.word('KAIJU DOWN!', at.clone().add(V(0, 12, 0)), { size: 76, fill: '#ffd23a', burst: '#ff4a1a' }, true);
      this.bar.classList.add('hide');
    }
    if (this.downT >= 6.5) this.phase = 'gone';
  }

  private updateMarkers() {
    for (const c of this.cores) c.mesh.getWorldPosition(c.t.obj.position);
  }

  private updateBox() {
    const S = this.def.scale, [hw, y0, y1] = this.def.box.map((v) => v * S), R = this.root.position;
    const by = (this.parts.body ? this.parts.body.position.y : 0) * S;
    if (this.phase === 'gone' && this.def.sea) { this.box.min.set(1e6, 1e6, 1e6); this.box.max.set(1e6, 1e6, 1e6); return; }
    this.box.min.set(R.x - hw, R.y + y0 + by, R.z - hw);
    this.box.max.set(R.x + hw, R.y + y1 + by, R.z + hw);
  }

  /** map marker: the kaiju itself */
  markers(out: { p: THREE.Vector3; c: string }[]) {
    if (this.phase !== 'gone' && !this.defeated) out.push({ p: this.root.position, c: '#ff2a6a' });
  }

  dispose() {
    for (const o of this.orbs) o.m.removeFromParent();
    for (const w of this.waves) { w.wall.removeFromParent(); w.ring.removeFromParent(); }
    this.orbs.length = 0; this.waves.length = 0;
    for (const c of this.cores) c.t.obj.removeFromParent();
    const i = this.world.boxes.indexOf(this.box);
    if (i >= 0) this.world.boxes.splice(i, 1);
    this.root.removeFromParent();
    this.bar.remove();
    this.cutBox.remove();
    document.body.classList.remove('kcut');
  }
}
