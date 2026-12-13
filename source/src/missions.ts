import * as THREE from 'three';
import { World, terrainHeight } from './world';
import { Pilot, Target } from './flight';
import { sfx } from './audio';
import { prop, tintedProp, propParts } from './props';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Sentries } from './sentry';
import { Kaiju, KaijuId } from './kaiju';
import { holoGridMaterial, holoSkin } from './holo';
import { VALLEY_RIVER, vCentre } from './valley';

export type MissionId = 'free' | 'race' | 'rescue' | 'range' | 'deliver' | 'sentry' | 'valley' | 'train' | 'kaiju_sea' | 'kaiju_jungle' | 'kaiju_city';
/** Version 33: which giant robot kaiju each kaiju mission is */
export const KAIJU_OF: Partial<Record<MissionId, KaijuId>> = { kaiju_sea: 'tidejaw', kaiju_jungle: 'mossback', kaiju_city: 'bolthorn' };

export const MISSIONS: { id: MissionId; name: string; blurb: string; icon: string; medals?: [number, number, number] }[] = [
  { id: 'race', name: 'Sky Ring Race', blurb: 'Fly through 12 rings around the islands as fast as you can.', icon: '◎', medals: [50, 70, 100] },
  { id: 'rescue', name: 'Rescue Run', blurb: 'Five people need help. Pick them up and fly them to the Rocket pad.', icon: '✚', medals: [150, 220, 320] },
  { id: 'range', name: 'Target Range', blurb: 'Pop 20 balloons and training drones. No weapon? Fly into them!', icon: '◉', medals: [60, 90, 130] },
  { id: 'deliver', name: 'Rooftop Delivery', blurb: 'Grab pizzas and parcels at the plaza and drop them on five rooftops.', icon: '📦', medals: [100, 150, 220] },
  { id: 'sentry', name: 'Sentry Sweep', blurb: 'Red sentry drones guard four islands. Press SHIELD to block their bolts and bounce them back!', icon: '⛨', medals: [140, 210, 300] },
  { id: 'valley', name: 'Valley Run', blurb: 'Race up the Jungle Valley: low along the river, round the rock spires and up the big waterfall.', icon: '⛰', medals: [40, 55, 80] },
  { id: 'kaiju_sea', name: 'Kaiju: Tidejaw', blurb: 'A giant robot crab rises out of the sea! Shoot its 4 glowing orange cores. SHIELD bounces its orbs back.', icon: '🦀', medals: [180, 260, 380] },
  { id: 'kaiju_jungle', name: 'Kaiju: Mossback', blurb: 'A huge mossy robot dinosaur wakes up on the jungle island. Fly high over its stomp shockwaves!', icon: '🦖', medals: [180, 260, 380] },
  { id: 'kaiju_city', name: 'Kaiju: Bolthorn', blurb: 'A giant robot beetle bursts out of Rocket Stadium! Dodge its lightning and knock out its cores.', icon: '🪲', medals: [200, 290, 420] },
  { id: 'free', name: 'Free Flight', blurb: 'Explore the islands. Boost for a sonic boom!', icon: '✈' },
];

// Version 26: the Holo Deck (training from the Rocket Tower lair). A hologram room high above the islands,
// waves of holo drones, any level from 1 (easy) to 10 (max). Not on the mission list: you start it in the lair.
export const TRAIN_INFO = { id: 'train' as MissionId, name: 'Holo Deck', blurb: 'Training in the hologram room. Pick any level from 1 to 10!', icon: '🎯' };
export const train = { level: 1 };
export const ARENA = { c: new THREE.Vector3(-420, 800, -160), hx: 40, hz: 40, h: 36 };
export function trainSetup(L: number) {
  return {
    waves: L <= 2 ? 1 : L <= 5 ? 2 : L <= 8 ? 3 : 4, per: 2 + Math.ceil(L / 2), health: 220 + 45 * L,
    gap: Math.max(0.9, 4.2 - 0.33 * L), burst: L < 4 ? 1 : L < 8 ? 2 : 3, boltSpeed: 26 + 2.5 * L, speed: 14 + 2 * L, blocks: 2 + Math.floor(L / 2),
  };
}
export function trainMedals(L: number): [number, number, number] {
  const S = trainSetup(L), n = S.waves * S.per, g = Math.round(10 + n * 3.4 + S.waves * 2);
  return [g, Math.round(g * 1.45), Math.round(g * 2.1)];
}
export function missionInfo(id: MissionId) { return id === 'train' ? { ...TRAIN_INFO, name: `Holo Deck · Level ${train.level}`, medals: trainMedals(train.level) } : MISSIONS.find((m) => m.id === id)!; }

export const toonG = (() => {
  const d = new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const toon = (c: THREE.ColorRepresentation) => new THREE.MeshToonMaterial({ color: c, gradientMap: toonG });

export const RANGE_CENTRE = new THREE.Vector3(-170, 0, 160);

/** Persistent world props used by missions: target range platform. */
export function buildRange(world: World) {
  const g = new THREE.Group();
  // platform modelled in Blender (tools/blender/world_props.py: range_platform)
  const plat = prop('range_platform') as THREE.Group;
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const x = c.getContext('2d')!; x.fillStyle = '#1a2440'; x.fillRect(0, 0, 512, 96);
  x.fillStyle = '#ff8514'; for (let i = 0; i < 512; i += 40) { x.beginPath(); x.moveTo(i, 96); x.lineTo(i + 20, 96); x.lineTo(i + 40, 80); x.lineTo(i + 20, 80); x.fill(); }
  x.fillStyle = '#fff'; x.font = 'italic 900 56px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('TARGET RANGE', 256, 42);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(20, 3.75), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); sign.position.set(0, 3.2, 9.3); plat.add(sign);
  plat.position.copy(RANGE_CENTRE).setY(22);
  g.add(plat);
  world.group.add(g);
  world.boxes.push({ min: new THREE.Vector3(RANGE_CENTRE.x - 17, 18, RANGE_CENTRE.z - 9), max: new THREE.Vector3(RANGE_CENTRE.x + 17, 23, RANGE_CENTRE.z + 9.5) });
  return g;
}

// Version 28: the mission objects are Blender models (tools/blender/mission_props.py)
function makeBalloon(color: string) {
  const g = new THREE.Group();
  g.add(tintedProp('m_balloon', color, { cast: false }));
  return g;
}

function makeDrone() {
  const g = new THREE.Group();
  g.add(prop('m_drone', { cast: false }));
  return g;
}

function makePerson(shirt: string) {
  const g = new THREE.Group();
  g.add(tintedProp('m_person', shirt));
  const wave = new THREE.Group(); wave.position.set(0.3, 1.36, 0); g.add(wave);
  wave.add(tintedProp('m_person_arm', shirt));
  g.userData.wave = wave;
  g.scale.setScalar(1.3);
  return g;
}

function makeParcel(pizza: boolean) {
  const g = new THREE.Group();
  g.add(prop(pizza ? 'm_pizza' : 'm_parcel', { cast: false }));
  return g;
}

function makePad(col: string) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.35, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
  ring.position.y = 0.3; g.add(ring);
  const x = new THREE.Mesh(new THREE.CircleGeometry(3.6, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, depthWrite: false }));
  x.position.y = 0.25; g.add(x);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 120, 10, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 60; g.add(beam);
  g.userData.beam = beam;
  return g;
}

/** A race ring: 16 Blender blocks merged into one mesh per material, plus the code glow. */
const ringGeoCache = new Map<number, THREE.Mesh[]>();
function makeRing(r: number) {
  const g = new THREE.Group();
  let meshes = ringGeoCache.get(r);
  if (!meshes) {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const seg = 16, m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0), q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a), new THREE.Vector3(1, 1, 1));
      for (const { geo, mat } of propParts(i % 2 ? 'm_ring_a' : 'm_ring_b')) {
        const gg = geo.clone().applyMatrix4(m4);
        for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
        if (!byMat.has(mat)) byMat.set(mat, []);
        byMat.get(mat)!.push(gg.index ? gg.toNonIndexed() : gg);
      }
    }
    meshes = [...byMat].map(([mat, list]) => new THREE.Mesh(mergeGeometries(list)!, mat));
    ringGeoCache.set(r, meshes);
  }
  for (const m of meshes) g.add(new THREE.Mesh(m.geometry, m.material));
  const glow = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 6, 40), new THREE.MeshBasicMaterial({ color: '#fff2a8', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(glow);
  g.userData.glow = glow;
  return g;
}

export interface MissionStatus { title: string; progress: string; time: number; hint: string; target: THREE.Vector3 | null; done: boolean; carried?: number; capacity?: number }

export class Mission {
  id: MissionId;
  group = new THREE.Group();
  time = 0;
  done = false;
  started = false;
  private rings: THREE.Group[] = [];
  private ringIdx = 0;
  private streak = 0;
  private lastRingT = -99;
  private beaconSaidT = -99;
  private people: { obj: THREE.Group; state: 'wait' | 'carried' | 'safe'; pos: THREE.Vector3; beacon: THREE.Mesh; pick: number; heard?: boolean }[] = [];
  private carried: typeof this.people = [];
  targets: Target[] = [];
  sentries: Sentries | null = null;
  kaiju: Kaiju | null = null;
  private drops: { pos: THREE.Vector3; pad: THREE.Group; done: boolean; pizza: boolean }[] = [];
  private bag: THREE.Group[] = [];
  private depot = new THREE.Vector3();
  private depotPad: THREE.Group | null = null;
  private loadT = 0;
  /** called once each time a parcel lands (for XP) */
  onDeliver: (() => void) | null = null;
  private t = 0;
  private respawn: number[] = [];
  private pickT = 0;
  arrow: THREE.Group;
  message = '';
  lastStatus: MissionStatus | null = null;
  msgT = 0;

  constructor(id: MissionId, private world: World, private scene: THREE.Scene, private pilot: Pilot) {
    this.id = id;
    scene.add(this.group);
    this.arrow = new THREE.Group();
    const a = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 4), new THREE.MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.9, depthTest: false }));
    a.rotation.x = Math.PI / 2; this.arrow.add(a);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.9), new THREE.MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.9, depthTest: false }));
    tail.position.z = -0.9; this.arrow.add(tail);
    this.arrow.renderOrder = 10; a.renderOrder = 10; tail.renderOrder = 10;
    scene.add(this.arrow);
    if (id === 'race') this.buildRace();
    if (id === 'valley') this.buildValley();
    if (id === 'rescue') this.buildRescue();
    if (id === 'range' || id === 'free') this.buildTargets();
    if (id === 'deliver') this.buildDeliver();
    if (id === 'sentry') { this.sentries = new Sentries(scene, world, pilot); this.targets.push(...this.sentries.targets); }
    if (id === 'train') this.buildArena();
    const kid = KAIJU_OF[id];
    if (kid) {
      const k = (this.kaiju = new Kaiju(kid, scene, world, pilot));
      this.targets.push(...k.targets);
      k.say = (m, secs) => this.say(m, secs ?? 2.5);
      k.onHeart = (t) => this.targets.push(t);
    }
    pilot.targets = this.targets;
    pilot.onPop = (t) => {
      if (t.kaiju) { this.kaiju?.coreDown(t); return; }
      if (t.sentry) { sfx.ring(); const left = this.total - this.count; if (left > 0 && left % 3 === 0) this.say(`Nest cleared! ${left} sentries to go`, 2.5); return; }
      if (this.id !== 'range') return;
      sfx.ring();
      const c = this.count, n = this.total;
      if (c === Math.floor(n / 2)) sfx.speak('c_half'); else if (c === n - 1) sfx.speak('c_lasttarget');
    };
  }

  private buildRace() {
    const pts: [number, number, number][] = [
      [60, 26, 80], [150, 30, 20], [195, 7, -160], [399, 26, -167], [399, 24, -319], [399, 24, -433],
      [247, 30, -433], [-130, 95, -470], [-260, 70, -180], [-330, 80, 240], [300, 55, 410], [60, 25, 140],
    ];
    const R = 8;
    pts.forEach((p, i) => {
      const v = new THREE.Vector3(...p);
      const gh = terrainHeight(v.x, v.z);
      if (v.y < gh + R + 3) v.y = gh + R + 3;
      // keep rings out of buildings
      for (const b of this.world.boxes) {
        if (v.x > b.min.x - R && v.x < b.max.x + R && v.z > b.min.z - R && v.z < b.max.z + R && v.y < b.max.y + R && v.y > b.min.y - R) {
          if (i !== 2) v.y = b.max.y + R + 3; // ring 3 goes UNDER the bridge on purpose
        }
      }
      if (i === 2) v.y = 7.5;
      const ring = makeRing(i === 2 ? 6.5 : R);
      ring.userData.r = i === 2 ? 6.5 : R;
      ring.position.copy(v);
      this.rings.push(ring);
      this.group.add(ring);
    });
    for (let i = 0; i < this.rings.length; i++) {
      const a = this.rings[i].position, b = this.rings[Math.min(i + 1, this.rings.length - 1)].position, pr = this.rings[Math.max(0, i - 1)].position;
      const dir = b.clone().sub(pr).setY(0).normalize();
      this.rings[i].lookAt(a.clone().add(dir));
    }
    this.highlightRings();
  }

  get isRace() { return this.id === 'race' || this.id === 'valley'; }

  // ------------------------------------------------------------------ Holo Deck
  private waveSets: Sentries[] = [];
  private wave = 0;
  private waveT = -1;
  private trainTotal = 0;
  private arenaBoxes: { min: THREE.Vector3; max: THREE.Vector3 }[] = [];
  private grid: THREE.ShaderMaterial | null = null;
  private blockMat: THREE.ShaderMaterial | null = null;
  private blocks: THREE.Mesh[] = [];
  private skin: THREE.ShaderMaterial | null = null;
  private buildArena() {
    const A = ARENA, S = trainSetup(train.level);
    this.trainTotal = S.waves * S.per;
    this.grid = holoGridMaterial(2.5);
    this.grid.uniforms.uCentre.value.copy(A.c); this.grid.uniforms.uBoot.value = 0;
    const room = new THREE.Mesh(new THREE.BoxGeometry(A.hx * 2, A.h, A.hz * 2), this.grid);
    room.position.copy(A.c).setY(A.c.y + A.h / 2);
    this.group.add(room);
    const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { const b = { min: new THREE.Vector3(x0, y0, z0), max: new THREE.Vector3(x1, y1, z1) }; this.arenaBoxes.push(b); this.world.boxes.push(b); };
    const { x, y, z } = A.c;
    add(x - A.hx - 2, y - 4, z - A.hz - 2, x + A.hx + 2, y, z + A.hz + 2);                      // floor
    add(x - A.hx - 2, y + A.h, z - A.hz - 2, x + A.hx + 2, y + A.h + 4, z + A.hz + 2);          // ceiling
    add(x - A.hx - 4, y, z - A.hz - 2, x - A.hx, y + A.h, z + A.hz + 2);                        // walls
    add(x + A.hx, y, z - A.hz - 2, x + A.hx + 4, y + A.h, z + A.hz + 2);
    add(x - A.hx - 2, y, z - A.hz - 4, x + A.hx + 2, y + A.h, z - A.hz);
    add(x - A.hx - 2, y, z + A.hz, x + A.hx + 2, y + A.h, z + A.hz + 4);
    // hologram cover blocks rise out of the floor (more on the higher levels)
    this.blockMat = holoGridMaterial(1.2, THREE.FrontSide);
    this.blockMat.uniforms.uBase.value.set('#0b2236'); this.blockMat.uniforms.uCentre.value.copy(A.c);
    let seed = 11 + train.level * 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < S.blocks; i++) {
      const w = 3 + rnd() * 5, d = 3 + rnd() * 5, h = 3 + rnd() * 9;
      let bx = 0, bz = 0;
      for (let k = 0; k < 10; k++) { bx = x + (rnd() - 0.5) * (A.hx * 2 - 16); bz = z + (rnd() - 0.5) * (A.hz * 2 - 16); if (Math.hypot(bx - x, bz - (z - 30)) > 12) break; }
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.blockMat);
      m.position.set(bx, y + h / 2, bz); m.scale.y = 0.01; m.userData.h = h;
      this.group.add(m); this.blocks.push(m);
      add(bx - w / 2, y, bz - d / 2, bx + w / 2, y + h, bz + d / 2);
    }
    this.skin = holoSkin(new THREE.Color(0.35, 1.4, 2.3));
  }
  private spawnWave() {
    const A = ARENA, S = trainSetup(train.level);
    const homes: THREE.Vector3[] = [];
    for (let i = 0; i < S.per; i++) {
      const a = (i / S.per) * Math.PI * 2 + this.wave;
      homes.push(new THREE.Vector3(A.c.x + Math.cos(a) * 24, A.c.y + 8 + (i % 3) * 4, A.c.z + 10 + Math.sin(a) * 18));
    }
    const set = new Sentries(this.scene, this.world, this.pilot, {
      homes, floor: A.c.y, box: { min: new THREE.Vector3(A.c.x - A.hx, A.c.y, A.c.z - A.hz), max: new THREE.Vector3(A.c.x + A.hx, A.c.y + A.h, A.c.z + A.hz) },
      rad: [12, 22], burst: S.burst, gap: S.gap, boltSpeed: S.boltSpeed, health: S.health, speed: S.speed, skin: this.skin!,
    });
    this.waveSets.push(set);
    this.targets.push(...set.targets);
    this.wave++;
    sfx.alarm(1.2); sfx.chargeUp();
    this.say(this.wave === S.waves ? (S.waves > 1 ? 'Final wave!' : 'Knock out the holo drones!') : `Wave ${this.wave} of ${S.waves}!`, 2.2);
    for (const t of set.targets) this.pilot.waves.spawn(t.obj.position.clone(), this.pilot.camera.quaternion, '#40f2ff', 5, 0.5);
  }
  private trainUpdate(dt: number) {
    const S = trainSetup(train.level);
    if (this.grid) { this.grid.uniforms.uTime.value = this.t; this.grid.uniforms.uBoot.value = Math.min(1, this.t / 1.4); }
    if (this.blockMat) this.blockMat.uniforms.uTime.value = this.t;
    if (this.skin) this.skin.uniforms.uTime.value = this.t;
    for (const b of this.blocks) b.scale.y += (1 - b.scale.y) * (1 - Math.exp(-dt * (this.t > 0.8 ? 3 : 0)));
    for (const w of this.waveSets) w.update(dt, this.t);
    if (this.wave === 0) {
      const n = 3 - Math.floor(this.t / 0.8);
      if (this.t > 0.2 && this.waveT !== n && n > 0) { this.waveT = n; sfx.countBeep(false); }
      if (this.t >= 2.4) { sfx.countBeep(true); this.started = true; this.spawnWave(); }
      return n > 0 ? `LEVEL ${train.level} · ${n}...` : 'GO!';
    }
    const left = this.targets.filter((t) => t.alive).length;
    if (left === 0 && !this.done) {
      if (this.wave >= S.waves) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
      else if (this.waveT < 0) { this.waveT = 1.6; this.say('Wave cleared!', 1.5); sfx.ring(); }
      else { this.waveT -= dt; if (this.waveT <= 0) { this.waveT = -1; this.spawnWave(); } }
    }
    return this.pilot.aimK < 0.5 ? 'Hold LT (right mouse) to aim · SHIELD bounces bolts back' : 'Lock on and fire missiles!';
  }

  /** Valley Run: out over the sea to the Jungle Valley, low up the river between the spires, then up the big fall */
  private buildValley() {
    const R = 9, P = VALLEY_RIVER, pts: THREE.Vector3[] = [new THREE.Vector3(20, 40, 320), new THREE.Vector3(vCentre(640), 30, 640)];
    const ss = [0.97, 0.9, 0.82, 0.74, 0.66, 0.6, 0.53, 0.45, 0.38, 0.3, 0.22, 0.15];
    ss.forEach((s, i) => {
      const c = P.curve.getPointAt(s), t = P.curve.getTangentAt(s);
      const side = (i % 2 ? 1 : -1) * 16;
      pts.push(new THREE.Vector3(c.x - t.y * side, P.bed(s) + 16, c.y + t.x * side));
    });
    // up beside the big waterfall and over the top of it
    const top = P.falls.reduce((a, f) => (f.top - f.foot > a.top - a.foot ? f : a), P.falls[0]);
    const fa = P.curve.getPointAt(Math.min(1, top.s1 + 0.012)), fb = P.curve.getPointAt(Math.max(0, top.s0 - 0.02));
    pts.push(new THREE.Vector3(fa.x, top.foot + 40, fa.y), new THREE.Vector3(fb.x, top.top + 22, fb.y));
    pts.forEach((v, i) => {
      // ground clearance, and keep rings off the rock spires
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) { const gh = terrainHeight(v.x + k * R, v.z + j * R); if (v.y < gh + R + 3) v.y = gh + R + 3; }
      for (const b of this.world.boxes) if (v.x > b.min.x - R && v.x < b.max.x + R && v.z > b.min.z - R && v.z < b.max.z + R && v.y < b.max.y + R && v.y > b.min.y - R) v.x += (v.x < (b.min.x + b.max.x) / 2 ? -1 : 1) * (R + (b.max.x - b.min.x) / 2);
      const ring = makeRing(R); ring.userData.r = R;
      ring.position.copy(v); this.rings.push(ring); this.group.add(ring); void i;
    });
    for (let i = 0; i < this.rings.length; i++) {
      const a = this.rings[i].position, b = this.rings[Math.min(i + 1, this.rings.length - 1)].position, pr = this.rings[Math.max(0, i - 1)].position;
      this.rings[i].lookAt(a.clone().add(b.clone().sub(pr).setY(0).normalize()));
    }
    this.highlightRings();
  }

  private highlightRings() {
    this.rings.forEach((r, i) => {
      const passed = i < this.ringIdx, next = i === this.ringIdx;
      r.visible = !passed;
      r.scale.setScalar(next ? 1 : 0.85);
      (r.userData.glow.material as THREE.MeshBasicMaterial).opacity = next ? 0.95 : 0.25;
    });
  }

  private buildRescue() {
    const spots: THREE.Vector3[] = [];
    spots.push(this.world.rooftops[0].clone());
    spots.push(this.world.lighthouse.clone());
    spots.push(this.world.boat.clone());
    const pk = this.world.peak.clone(); spots.push(new THREE.Vector3(pk.x, terrainHeight(pk.x, pk.z), pk.z));
    const roof2 = this.world.rooftops[Math.min(6, this.world.rooftops.length - 1)].clone(); spots.push(roof2);
    const shirts = ['#3a7bd5', '#2e8a3a', '#8a3ac0', '#e0a020', '#d04060'];
    spots.forEach((p, i) => {
      const obj = makePerson(shirts[i]);
      obj.position.copy(p);
      this.group.add(obj);
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 140, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ff5a3a', transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beacon.position.copy(p).add(new THREE.Vector3(0, 70, 0));
      this.group.add(beacon);
      this.people.push({ obj, state: 'wait', pos: p.clone(), beacon, pick: 0 });
    });
    // base pad beacon
    const padB = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 100, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    padB.position.copy(this.world.basePad).add(new THREE.Vector3(0, 50, 0));
    this.group.add(padB);
  }

  private buildDeliver() {
    const w = this.world;
    this.depot.copy(w.plaza).setY(Math.max(w.plaza.y, terrainHeight(w.plaza.x, w.plaza.z)) + 0.2);
    this.depotPad = makePad('#40f2ff'); this.depotPad.position.copy(this.depot); this.group.add(this.depotPad);
    // five rooftops spread around the city: pick far-apart roofs from the tall ones
    const roofs = w.rooftops.slice(0, 40);
    const pick: THREE.Vector3[] = [];
    for (const r of roofs) {
      if (pick.length >= 5) break;
      if (r.distanceTo(this.depot) < 50) continue;
      if (pick.every((q) => Math.hypot(q.x - r.x, q.z - r.z) > 70)) pick.push(r.clone());
    }
    for (const r of w.rooftops) { if (pick.length >= 5) break; if (!pick.some((q) => q.distanceTo(r) < 30)) pick.push(r.clone()); }
    pick.forEach((r, i) => {
      const pad = makePad('#ffd23a'); pad.position.copy(r); this.group.add(pad);
      this.drops.push({ pos: r, pad, done: false, pizza: i % 2 === 0 });
    });
  }

  private buildTargets() {
    const C = RANGE_CENTRE;
    const cols = ['#cc1a1a', '#3a7bd5', '#2e8a3a', '#ff8514', '#8a3ac0', '#e0a020'];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 28 + (i % 3) * 18;
      const col = cols[i % cols.length];
      const b = makeBalloon(col);
      b.position.set(C.x + Math.cos(a) * r, 34 + (i % 4) * 9, C.z + Math.sin(a) * r);
      const base = b.position.clone();
      this.group.add(b);
      this.targets.push({ kind: 'balloon', obj: b, radius: 2.4, alive: true, color: new THREE.Color(col), update: (dt, t) => { b.position.y = base.y + Math.sin(t * 1.3 + i) * 0.8; b.rotation.y += dt * 0.3; } });
    }
    for (let i = 0; i < 8; i++) {
      const d = makeDrone();
      const r = 20 + (i % 2) * 30, h = 45 + (i % 3) * 10, sp = (0.12 + (i % 3) * 0.04) * (i % 2 ? 1 : -1), ph = (i / 8) * Math.PI * 2;
      this.group.add(d);
      this.targets.push({ kind: 'drone', obj: d, radius: 1.6, alive: true, color: new THREE.Color('#ffb347'), update: (_dt, t) => {
        const a = ph + t * sp;
        d.position.set(C.x + Math.cos(a) * r, h + Math.sin(t * 2 + i) * 2, C.z + Math.sin(a) * r);
        d.rotation.y = -a + (sp > 0 ? 0 : Math.PI);
      } });
    }
    for (const t of this.targets) t.update?.(0, 0);
  }

  get total() { if (this.kaiju) return 4; return this.id === 'train' ? this.trainTotal : this.isRace ? this.rings.length : this.id === 'rescue' ? this.people.length : this.id === 'deliver' ? this.drops.length : this.targets.length; }
  get count() {
    if (this.kaiju) return this.kaiju.coresDown;
    if (this.isRace) return this.ringIdx;
    if (this.id === 'rescue') return this.people.filter((p) => p.state === 'safe').length;
    if (this.id === 'deliver') return this.drops.filter((d) => d.done).length;
    return this.targets.filter((t) => !t.alive).length;
  }

  say(m: string, secs = 2.5, voice?: string) { this.message = m; this.msgT = secs; if (voice) sfx.speak(voice); }
  /** 0..1 how far through the mission (drives the music build-up). */
  get progress01() {
    if (this.id === 'free') return 0.65;
    if (this.id === 'rescue') return Math.min(1, (this.count + this.carried.length * 0.5) / Math.max(1, this.total));
    if (this.id === 'deliver') return Math.min(1, (this.count + this.bag.length * 0.3) / Math.max(1, this.total));
    return Math.min(1, this.count / Math.max(1, this.total));
  }

  update(dt: number): MissionStatus {
    this.t += dt;
    this.msgT -= dt;
    if (this.started && !this.done && this.id !== 'free') this.time += dt;
    const p = this.pilot;
    let target: THREE.Vector3 | null = null;
    let hint = '';
    for (const t of this.targets) if (t.alive) t.update?.(dt, this.t);
    this.sentries?.update(dt, this.t);
    if (this.kaiju) {
      const k = this.kaiju;
      k.update(dt, this.t);
      if (!k.awake) { target = k.def.home.clone().setY(Math.max(30, p.pos.y)); hint = `Fly to ${k.def.name}, ${k.def.where}`; }
      else if (!k.defeated) {
        let best: THREE.Vector3 | null = null, bd = 1e9;
        for (const t of this.targets) if (t.alive) { const d = t.obj.position.distanceTo(p.pos); if (d < bd) { bd = d; best = t.obj.position; } }
        target = best;
        hint = k.blocks < 2 ? 'Shoot the glowing orange cores! SHIELD bounces orbs back' : 'Shoot the glowing orange cores!';
      }
      if (k.defeated && !k.cut && !this.done) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
    } else if (this.id === 'train') {
      hint = this.trainUpdate(dt);
      let best: THREE.Vector3 | null = null, bd = 1e9;
      for (const t of this.targets) if (t.alive) { const d = t.obj.position.distanceTo(p.pos); if (d < bd) { bd = d; best = t.obj.position; } }
      target = best;
    } else if (this.isRace) {
      for (const r of this.rings) (r.userData.glow.material as THREE.MeshBasicMaterial).color.setHSL(0.13, 1, 0.75 + Math.sin(this.t * 6) * 0.1);
      const ring = this.rings[this.ringIdx];
      if (ring) {
        target = ring.position;
        const R = ring.scale.x * ring.userData.r + 2.5 * p.scale;
        if (p.pos.distanceTo(ring.position) < R) {
          this.ringIdx++;
          this.streak = this.t - this.lastRingT < 9 ? this.streak + 1 : 1; this.lastRingT = this.t;
          sfx.ringStreak(this.streak);
          sfx.flyby(0, p.speed01);
          if (this.streak === 3) sfx.speak('c_streak3'); else if (this.streak === 5) sfx.speak('c_streak5'); else if (this.streak === 8) sfx.speak('c_streak8');
          if (this.ringIdx === this.rings.length - 1) sfx.speak('c_finalring');
          p.waves.spawn(ring.position.clone(), ring.quaternion, '#ffd23a', 14, 0.6);
          p.word(this.ringIdx >= this.rings.length ? 'FINISH!' : ['WHOOSH!', 'ZOOM!', 'SWOOSH!'][this.ringIdx % 3], ring.position.clone().add(new THREE.Vector3(0, ring.scale.x * 9, 0)), { size: 46, fill: '#ffd23a' }, true);
          if (this.ringIdx >= this.rings.length) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
          this.highlightRings();
        }
      }
      hint = this.id === 'race' && this.ringIdx === 2 ? 'Fly UNDER the bridge!' : this.id === 'valley' && this.ringIdx === this.rings.length - 2 ? 'Climb up the waterfall!' : 'Follow the yellow arrow';
    } else if (this.id === 'rescue') {
      const cap = p.params.carry;
      let nearWait = false;
      for (const ps of this.people) {
        const wave = ps.obj.userData.wave as THREE.Group;
        if (ps.state === 'wait') {
          wave.rotation.z = Math.sin(this.t * 8) * 0.6 - 0.3;
          (ps.beacon.material as THREE.MeshBasicMaterial).opacity = 0.18 + Math.sin(this.t * 4) * 0.08;
          const d = p.pos.distanceTo(ps.pos.clone().add(new THREE.Vector3(0, 1.5, 0)));
          if (d < 40 * p.scale && this.carried.length < cap) nearWait = true;
          if (d < 170 && !ps.heard) { ps.heard = true; if (this.t - this.beaconSaidT > 15) { this.beaconSaidT = this.t; sfx.speak('c_beacon'); } }
          if (d < 13 * p.scale && this.carried.length < cap && p.speed < 20) {
            ps.pick += dt;
            if (ps.pick > 0.5) {
              ps.state = 'carried'; this.carried.push(ps); ps.beacon.visible = false; sfx.rescue(); sfx.cheer(false);
              p.word('GOTCHA!', ps.obj.position.clone().add(new THREE.Vector3(0, 3, 0)), { size: 44, fill: '#40f2ff' }, true);
              this.say(this.carried.length >= cap ? 'Full! Fly them to the Rocket pad' : 'Got them! ' + (cap - this.carried.length) + ' more seat' + (cap - this.carried.length > 1 ? 's' : ''), 2.5, this.carried.length >= cap ? 'r_full' : Math.random() < 0.5 ? 'r_got' : 'c_passenger');
            }
          } else ps.pick = Math.max(0, ps.pick - dt);
          if (d < 30 && this.carried.length >= cap && this.msgT < 0) this.say('Your suit is full. Drop people at the pad first!', 2.5, 'r_suitfull');
          if (d < 30 && p.speed >= 20 && this.carried.length < cap && this.msgT < 0) this.say('Slow down to pick them up', 2.5, 'r_slow');
        }
      }
      // carried people hang under the suit in a line
      this.carried.forEach((ps, i) => {
        const want = p.pos.clone().add(new THREE.Vector3(0, -2.2 - i * 1.6, 0)).addScaledVector(p.forward(), -0.8 - i * 0.6);
        ps.obj.position.lerp(want, 1 - Math.exp(-dt * 10));
        ps.obj.rotation.y = p.yaw;
        (ps.obj.userData.wave as THREE.Group).rotation.z = -2.6;
      });
      const pad = this.world.basePad;
      const padD = p.pos.distanceTo(pad);
      // gentle auto-slow near people and the pad so pick-ups are easy for young pilots
      p.speedCap = nearWait || (this.carried.length && padD < 45) ? 15 : Infinity;
      if (this.carried.length && padD < 18 * p.scale + 6 && p.speed < 24) {
        for (const ps of this.carried) { ps.state = 'safe'; ps.obj.position.copy(pad).add(new THREE.Vector3((Math.random() - 0.5) * 10, 0, (Math.random() - 0.5) * 10)); ps.obj.rotation.y = Math.random() * 6; }
        sfx.win(); sfx.cheer(true);
        p.word('SAFE!', pad.clone().add(new THREE.Vector3(0, 4, 0)), { size: 52, fill: '#7dff8a' }, true);
        this.say(this.carried.length > 1 ? this.carried.length + ' people safe!' : 'Safe and sound!', 2.5, this.carried.length > 1 ? 'r_safe2' : 'r_safe');
        this.carried = [];
        if (this.people.every((x) => x.state === 'safe')) { this.done = true; sfx.speak('c_complete'); }
      }
      for (const ps of this.people) if (ps.state === 'safe') (ps.obj.userData.wave as THREE.Group).rotation.z = Math.sin(this.t * 10) * 0.8 - 1.2;
      if (this.carried.length >= cap || (this.carried.length && this.people.every((x) => x.state !== 'wait'))) { target = pad; hint = 'Fly to the Rocket pad'; }
      else {
        let best: THREE.Vector3 | null = null, bd = 1e9;
        for (const ps of this.people) if (ps.state === 'wait') { const d = ps.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = ps.pos; } }
        target = best || pad;
        hint = this.carried.length ? 'Pick up someone else, or drop off at the pad' : 'Fly to the red beacon';
      }
    } else if (this.id === 'deliver') {
      const cap = Math.min(p.params.carry + 1, 5);
      const left = this.drops.filter((d) => !d.done);
      const need = left.length - this.bag.length;
      const atDepot = p.pos.distanceTo(this.depot) < 14 * p.scale + 4;
      for (const d of this.drops) {
        (d.pad.userData.beam as THREE.Mesh).visible = !d.done;
        d.pad.rotation.y += dt * 0.8;
      }
      this.depotPad!.rotation.y -= dt * 0.8;
      (this.depotPad!.userData.beam as THREE.Mesh).visible = need > 0 && this.bag.length < cap;
      p.speedCap = (atDepot && need > 0 && this.bag.length < cap) ? 15 : Infinity;
      // load parcels at the plaza
      if (atDepot && need > 0 && this.bag.length < cap && p.speed < 22) {
        this.loadT += dt;
        if (this.loadT > 0.35) {
          this.loadT = 0;
          const pizza = this.drops.filter((d) => !d.done)[this.bag.length]?.pizza ?? true;
          const o = makeParcel(pizza); o.position.copy(p.pos); this.group.add(o); this.bag.push(o);
          sfx.rescue();
          if (this.bag.length >= Math.min(cap, need)) this.say(this.bag.length > 1 ? `${this.bag.length} parcels loaded! Fly to a yellow roof` : 'Parcel loaded! Fly to a yellow roof', 2.5);
        }
      } else this.loadT = 0;
      // the bag hangs under the suit
      this.bag.forEach((o, i) => {
        const want = p.pos.clone().add(new THREE.Vector3(0, -1.6 - i * 0.7, 0)).addScaledVector(p.forward(), -0.4);
        o.position.lerp(want, 1 - Math.exp(-dt * 12)); o.rotation.y = p.yaw + i * 0.4;
      });
      // drop on a roof: fly over it low and it lands
      if (this.bag.length) for (const d of this.drops) {
        if (d.done) continue;
        const dx = p.pos.x - d.pos.x, dz = p.pos.z - d.pos.z, dy = p.pos.y - d.pos.y;
        if (Math.hypot(dx, dz) < 9 * p.scale + 3 && dy > -2 && dy < 22) {
          d.done = true;
          const o = this.bag.shift()!;
          o.position.copy(d.pos).add(new THREE.Vector3(0, 0.6, 0));
          sfx.win(); sfx.cheer(false);
          p.waves.spawn(d.pos.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), '#ffd23a', 10, 0.6);
          p.word(d.pizza ? 'PIZZA!' : 'DELIVERED!', d.pos.clone().add(new THREE.Vector3(0, 5, 0)), { size: 48, fill: '#ffd23a' }, true);
          this.onDeliver?.();
          if (this.drops.every((x) => x.done)) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
          else this.say(this.bag.length ? `${this.bag.length} more in your bag` : 'Back to the plaza for more!', 2.2);
          break;
        }
      }
      if (this.bag.length) {
        let best: THREE.Vector3 | null = null, bd = 1e9;
        for (const d of this.drops) if (!d.done) { const dd = d.pos.distanceTo(p.pos); if (dd < bd) { bd = dd; best = d.pos; } }
        target = best; hint = 'Fly low over a yellow roof to drop it';
      } else if (!this.done) { target = this.depot; hint = 'Fly to the blue pad in the plaza to load up'; }
    } else {
      // range / free flight
      let best: THREE.Vector3 | null = null, bd = 1e9;
      for (const t of this.targets) if (t.alive) { const d = t.obj.position.distanceTo(p.pos); if (d < bd) { bd = d; best = t.obj.position; } }
      if (this.id === 'sentry') {
        target = best;
        hint = this.sentries!.blocks < 3 ? 'Press SHIELD to block the red bolts. FIRE back!' : 'Shielded bolts bounce back at the sentries!';
        if (this.count >= this.total && !this.done) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
      } else if (this.id === 'range') {
        target = best;
        p.speedCap = bd < 45 ? Math.max(14, Math.min(26, bd * 0.7)) : Infinity;
        hint = 'Aim at a target and press FIRE (or fly into balloons)';
        if (this.count >= this.total && !this.done) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
      } else {
        target = null;
        hint = '';
        // targets respawn in free flight
        this.targets.forEach((t, i) => { if (!t.alive) { this.respawn[i] = (this.respawn[i] || 0) + dt; if (this.respawn[i] > 8) { t.alive = true; t.obj.visible = true; this.respawn[i] = 0; } } });
      }
    }
    // start the clock as soon as the player leaves the hangar
    if (!this.started && this.id !== 'train' && p.pos.distanceTo(this.world.hangarDoor) > 15) this.started = true;
    // guide arrow
    // (hidden while aiming over the shoulder: it would sit right in front of the crosshair)
    if (target && p.aimK < 0.5) {
      this.arrow.visible = true;
      const fwd = p.forward();
      const at = p.pos.clone().addScaledVector(fwd, 3.5 * p.scale).add(new THREE.Vector3(0, 1.8 * p.scale, 0));
      this.arrow.position.copy(at);
      this.arrow.lookAt(target);
      this.arrow.scale.setScalar(p.scale * (1 + Math.sin(this.t * 6) * 0.06));
    } else this.arrow.visible = false;
    const title = missionInfo(this.id).name;
    let progress = '';
    if (this.isRace) progress = `RING ${Math.min(this.ringIdx + 1, this.total)}/${this.total}`;
    else if (this.id === 'rescue') progress = `SAVED ${this.count}/${this.total}`;
    else if (this.id === 'range') progress = `TARGETS ${this.count}/${this.total}`;
    else if (this.id === 'deliver') progress = `DELIVERED ${this.count}/${this.total}`;
    else if (this.id === 'sentry') progress = `SENTRIES ${this.count}/${this.total}`;
    else if (this.kaiju) progress = `${this.kaiju.def.name} · CORES ${this.count}/4`;
    else if (this.id === 'train') progress = `WAVE ${Math.max(1, this.wave)}/${trainSetup(train.level).waves} · DRONES ${this.count}/${this.total}`;
    else progress = 'FREE FLIGHT';
    const carried = this.id === 'deliver' ? this.bag.length : this.carried.length;
    const capacity = this.id === 'deliver' ? Math.min(p.params.carry + 1, 5) : p.params.carry;
    this.lastStatus = { title, progress, time: this.time, hint: this.msgT > 0 ? this.message : hint, target, done: this.done, carried, capacity };
    return this.lastStatus;
  }

  /** Positions for the minimap. */
  markers(): { p: THREE.Vector3; c: string }[] {
    const out: { p: THREE.Vector3; c: string }[] = [];
    if (this.isRace) this.rings.forEach((r, i) => { if (i >= this.ringIdx) out.push({ p: r.position, c: i === this.ringIdx ? '#ffd23a' : '#b07a2a' }); });
    if (this.id === 'rescue') { this.people.forEach((ps) => ps.state === 'wait' && out.push({ p: ps.pos, c: '#ff5a3a' })); out.push({ p: this.world.basePad, c: '#40f2ff' }); }
    if (this.id === 'deliver') { this.drops.forEach((d) => !d.done && out.push({ p: d.pos, c: '#ffd23a' })); out.push({ p: this.depot, c: '#40f2ff' }); }
    if (this.id === 'range' || this.id === 'free') out.push({ p: RANGE_CENTRE, c: '#ff8514' });
    this.sentries?.markers(out);
    this.kaiju?.markers(out);
    for (const w of this.waveSets) w.markers(out);
    return out;
  }

  dispose() {
    this.sentries?.dispose();
    this.kaiju?.dispose();
    for (const w of this.waveSets) w.dispose();
    for (const b of this.arenaBoxes) { const i = this.world.boxes.indexOf(b); if (i >= 0) this.world.boxes.splice(i, 1); }
    this.arenaBoxes.length = 0;
    this.scene.remove(this.group, this.arrow);
  }
}

export function medalFor(id: MissionId, time: number): 'gold' | 'silver' | 'bronze' | null {
  const m = id === 'train' ? trainMedals(train.level) : MISSIONS.find((x) => x.id === id)?.medals;
  if (!m) return null;
  return time <= m[0] ? 'gold' : time <= m[1] ? 'silver' : time <= m[2] ? 'bronze' : null;
}
