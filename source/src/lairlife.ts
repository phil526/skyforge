import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wsProp } from './wsprops';
import { holoSkin } from './holo';
import { Suit } from './suit';
import { PRESETS } from './parts';
import { RobotArm } from './workshop';
import { sfx } from './audio';

// Version 27: Philip (12 Dec) "more detail to the lair. It should be full of tech, some robots, very stylish,
// lots going on." Everything that makes the lair busy lives here: the power core, server racks with blinking
// lights, wall screens with moving pictures, suit pods with hologram suits, the gantry crane, ceiling pipes and
// the light ring over the Atrium (models from tools/blender/lair_tech.py), and the robots: CARGO the carry bot,
// two helper drones, a floor sweeper, a toy drone in Ronnie's room, a robot arm behind the snack bar and
// SPROCKET the robot pup, who follows Ronnie everywhere and does tricks.

export interface LifeHost {
  scene: THREE.Scene;
  statics: THREE.Group;
  obstacles: { x0: number; x1: number; z0: number; z1: number; round?: boolean }[];
  free(x: number, z: number): boolean;
  roomAt(x: number, z: number): { id: string } | null;
}

type Pic = 'radar' | 'map' | 'suit' | 'graph' | 'deck' | 'stats';
interface Screen { pic: Pic; room: string; c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture }

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, x: c.getContext('2d')!, t };
}
const yawOf = (dx: number, dz: number) => Math.atan2(dx, dz);
const turn = (a: number, b: number, k: number) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * k; };

/** a suit as one see-through hologram mesh (one draw call) */
function holoSuit(i: number, skin: THREE.ShaderMaterial) {
  const s = new Suit();
  s.setLoadout(PRESETS[i].loadout);
  s.root.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  s.root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute('position')) return;
    let g = m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.morphAttributes = {};
    if (g.index) g = g.toNonIndexed();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    g.applyMatrix4(m.matrixWorld);
    geos.push(g);
  });
  const merged = geos.length ? mergeGeometries(geos) : null;
  geos.forEach((g) => g.dispose());
  return merged ? new THREE.Mesh(merged, skin) : null;
}

export class LairLife {
  private screens: Screen[] = [];
  private scrT = 0;
  private leds!: THREE.InstancedMesh;
  private ledOn: number[] = [];
  private ledT = 0;
  private coreMat: THREE.MeshBasicMaterial | null = null;
  private coreBase = new THREE.Color();
  private rings: THREE.Object3D[] = [];
  private pods: THREE.Object3D[] = [];
  private skins: THREE.ShaderMaterial[] = [];
  private hoist!: THREE.Object3D;
  private orbit = new THREE.Group();
  private tableRings: THREE.Object3D[] = [];
  // robots
  private cargo = { root: new THREE.Group(), head: new THREE.Object3D(), crate: new THREE.Object3D(), i: 0, wait: 0, pos: new THREE.Vector3(), yaw: 0 };
  private drones: { o: THREE.Object3D; a: number; sp: number; c: THREE.Vector3; rx: number; rz: number; y: number; prev: THREE.Vector3; small?: boolean }[] = [];
  private sweeper = { o: new THREE.Object3D(), pos: new THREE.Vector3(-4, 0, 6), yaw: 1, t: 0 };
  private barArm: RobotArm | null = null;
  private barT = 2;
  private sparks!: THREE.Points;
  private sparkV: THREE.Vector3[] = [];
  private sparkL: number[] = [];
  private sparkI = 0;
  /** SPROCKET the robot pup */
  dog = { root: new THREE.Group(), head: new THREE.Object3D(), tail: new THREE.Object3D(), legs: [] as THREE.Object3D[], pos: new THREE.Vector3(-29, 0, -3), yaw: 0.8, speed: 0, phase: 0, trick: 0, trickKind: 0, barkT: 4, sit: 0 };
  private trail: THREE.Vector3[] = [];
  private t = 0;

  constructor(private h: LifeHost) {
    const s = h.scene, st = h.statics;
    const put = (k: string, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = st, sc = 1) => {
      const o = wsProp(k); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(sc);
      o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = parent !== st || k !== 'lr_hallpipes'; m.receiveShadow = true; } });
      parent.add(o); return o;
    };
    const box = (x0: number, x1: number, z0: number, z1: number, round = false) => h.obstacles.push({ x0, x1, z0, z1, round });

    // ---------------- the Machine Hall: power core, gantry crane, ceiling pipes, server racks, suit pods
    put('lr_hallpipes', 0, 0, 0);
    put('lr_reactor', 19, 0, 4.5);
    box(17.1, 20.9, 2.6, 6.4, true);
    const core = put('lr_reactor_core', 19, 2.45, 4.5, 0, s);
    core.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { this.coreMat = m.material as THREE.MeshBasicMaterial; m.castShadow = false; } });
    if (this.coreMat) { this.coreMat = this.coreMat.clone(); this.coreBase.copy(this.coreMat.color); core.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.material = this.coreMat!; }); }
    for (let i = 0; i < 3; i++) { const r = put('lr_reactor_ring', 19, 1.35 + i * 1.1, 4.5, 0, s); r.rotation.x = 0.3 * (i - 1); this.rings.push(r); }
    { const l = new THREE.PointLight('#7ff8ff', 7, 12, 1.8); l.position.set(19, 2.6, 4.5); s.add(l); }
    this.hoist = put('lr_hoist', 31, 8.8, 0, 0, s);
    const racks: [number, number, number][] = [];
    for (let i = 0; i < 5; i++) racks.push([29.9 + i * 0.8, 12.38, Math.PI]);
    box(29.4, 33.6, 11.9, 13);
    for (let i = 0; i < 3; i++) racks.push([-8.4 + i * 0.8, 10.6, 0]);
    box(-8.9, -6.3, 10.1, 11.1);
    for (const [x, z, ry] of racks) put('lr_server', x, 0, z, ry);
    // suit pods with hologram suits (MK2 and MK4) turning inside
    const podSkin = holoSkin(new THREE.Color(0.35, 1.3, 2.4)); this.skins.push(podSkin);
    [[38.2, -11.2, 1], [38.2, -7.4, 3]].forEach(([x, z, i]) => {
      put('lr_capsule', x, 0, z, -Math.PI / 2);
      box(x - 1.0, x + 1.0, z - 1.0, z + 1.0, true);
      const hs = holoSuit(i, podSkin);
      if (hs) { hs.position.set(x, 0.34, z); hs.scale.setScalar(0.92); s.add(hs); this.pods.push(hs); }
    });

    // ---------------- wall screens with moving pictures
    const scr = (pic: Pic, room: string, x: number, y: number, z: number, ry: number, sc = 1) => {
      const o = put('lr_wallscreen', x, y, z, ry, st, sc);
      const sp = wsProp('lr_wallscreen').userData.screen as number[];
      const cv = canvas(384, 216);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sp[3], sp[4]), new THREE.MeshBasicMaterial({ map: cv.t, color: new THREE.Color(1.5, 1.5, 1.5) }));
      m.position.set(x, y, z); m.rotation.y = ry; m.scale.setScalar(sc);
      m.translateZ(sp[2] * sc + 0.005);
      s.add(m);
      this.screens.push({ pic, room, ...cv });
      void o;
    };
    const R = Math.PI / 2;
    scr('suit', 'hall', 10.16, 3.3, -8, R);
    scr('graph', 'hall', 10.16, 3.3, 8, R);
    scr('map', 'hall', 18.5, 5.6, -12.84, 0, 1.4);
    scr('radar', 'atrium', -9.84, 3.2, -6, R);
    scr('map', 'atrium', -9.84, 3.2, 6, R);
    scr('graph', 'atrium', 9.84, 3.2, -6, -R);
    scr('suit', 'atrium', 9.84, 3.2, 6, -R);
    scr('deck', 'control', -8.84, 2.6, 14.5, R);
    scr('stats', 'control', 8.84, 2.6, 13.5, -R);
    scr('stats', 'trophy', -33.84, 3.0, -11, R, 0.8);

    // blinking lights on the racks
    {
      const pts: THREE.Vector3[] = [];
      for (const [x, z, ry] of racks) for (let i = 0; i < 9; i++) for (const lx of [-0.22, 0.2]) {
        const p = new THREE.Vector3(lx, 0.35 + i * 0.2, 0.485).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry); pts.push(p.add(new THREE.Vector3(x, 0, z)));
      }
      this.leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: '#ffffff' }), pts.length);
      const m = new THREE.Matrix4();
      pts.forEach((p, i) => { m.makeTranslation(p.x, p.y, p.z); this.leds.setMatrixAt(i, m); this.ledOn.push(Math.random()); this.leds.setColorAt(i, new THREE.Color(0, 0, 0)); });
      s.add(this.leds);
    }

    // ---------------- the Atrium: light ring overhead, floating hologram panels round the mission table
    put('lr_halo', 0, 0, 0);
    this.orbit.position.set(0, 2.55, 0); s.add(this.orbit);
    ['RACE', 'RESCUE', 'DELIVERY', 'TARGETS', 'VALLEY', 'SENTRY'].forEach((name, i) => {
      const cv = canvas(256, 144);
      const x = cv.x;
      x.fillStyle = 'rgba(10,60,90,0.55)'; x.fillRect(0, 0, 256, 144);
      x.strokeStyle = '#7ff6ff'; x.lineWidth = 4; x.strokeRect(4, 4, 248, 136);
      x.fillStyle = '#bffcff'; x.font = 'italic 900 34px system-ui'; x.textAlign = 'center'; x.fillText(name, 128, 62);
      x.font = 'bold 16px system-ui'; x.fillText('MISSION ' + (i + 1), 128, 96);
      for (let k = 0; k < 6; k++) { x.fillRect(40 + k * 30, 112, 20, 6); }
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.65), new THREE.MeshBasicMaterial({ map: cv.t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(1.4, 1.4, 1.4) }));
      const a = (i / 6) * Math.PI * 2;
      m.position.set(Math.sin(a) * 2.75, (i % 2) * 0.35, Math.cos(a) * 2.75); m.rotation.y = a;
      this.orbit.add(m);
    });
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(1.55 + i * 0.25, 0.015, 4, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.2, 2.6), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      r.position.set(0, 2.25 + i * 0.5, 0); r.rotation.x = Math.PI / 2; s.add(r); this.tableRings.push(r);
    }
    {
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.55, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.0, 2.4) }));
      ring.position.y = 0.015; st.add(ring);
    }

    // ---------------- the Lounge: neon sign and a robot arm behind the snack bar
    {
      const cv = canvas(512, 128); const x = cv.x;
      x.font = 'italic 900 54px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.shadowColor = '#ff4fd8'; x.shadowBlur = 18; x.strokeStyle = '#ff9cf0'; x.lineWidth = 5; x.strokeText('ROCKET LOUNGE', 256, 66);
      x.fillStyle = '#ffe6fb'; x.fillText('ROCKET LOUNGE', 256, 66);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), new THREE.MeshBasicMaterial({ map: cv.t, transparent: true, color: new THREE.Color(1.6, 1.6, 1.6), depthWrite: false }));
      m.position.set(-15, 3.5, -8.82); s.add(m);
    }
    {
      const g = new THREE.Group(); g.position.set(-14.9, 0, -7.9); g.scale.setScalar(0.62); s.add(g);
      this.barArm = new RobotArm(1, new THREE.Vector3(1.0, 2.1, 0.5));
      g.add(this.barArm.base);
    }

    // ---------------- robots
    // CARGO carries crates from the printers to the conveyor
    {
      const c = this.cargo;
      c.root.add(wsProp('lr_bot'));
      c.head = wsProp('lr_bot_head'); c.head.position.y = 1.47; c.root.add(c.head);
      c.crate = wsProp('ws_crate'); c.crate.scale.setScalar(0.5); c.crate.position.set(0, 1.08, 0.6); c.root.add(c.crate);
      c.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
      c.pos.copy(CARGO_PATH[0]); s.add(c.root);
    }
    // helper drones in the Machine Hall, a toy drone over Ronnie's bed
    for (let i = 0; i < 2; i++) {
      const o = wsProp('lr_drone'); s.add(o);
      if (i === 0) { const cr = wsProp('ws_crate'); cr.scale.setScalar(0.35); cr.position.y = -0.3; o.add(cr); }
      this.drones.push({ o, a: i * 2, sp: 0.35 + i * 0.1, c: new THREE.Vector3(24, 0, 1), rx: 9, rz: 7, y: 5 + i * 1.3, prev: new THREE.Vector3() });
    }
    { const o = wsProp('lr_drone'); o.scale.setScalar(0.5); s.add(o); this.drones.push({ o, a: 0, sp: 0.8, c: new THREE.Vector3(-28, 0, 15.5), rx: 2.2, rz: 1.6, y: 2.9, prev: new THREE.Vector3(), small: true }); }
    // the sweeper
    this.sweeper.o = wsProp('lr_sweeper'); s.add(this.sweeper.o);
    // SPROCKET the robot pup
    {
      const d = this.dog;
      d.root.add(wsProp('lr_dog'));
      d.head = wsProp('lr_dog_head'); d.head.position.set(0, 0.64, 0.3); d.root.add(d.head);
      d.tail = wsProp('lr_dog_tail'); d.tail.position.set(0, 0.5, -0.27); d.tail.rotation.x = -0.6; d.root.add(d.tail);
      for (const [x, z] of [[-0.11, 0.19], [0.11, 0.19], [-0.11, -0.19], [0.11, -0.19]]) { const l = wsProp('lr_dog_leg'); l.position.set(x, 0.32, z); d.root.add(l); d.legs.push(l); }
      d.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
      s.add(d.root);
    }
    // welding sparks at the suit bay
    {
      const n = 80, pos = new Float32Array(n * 3).fill(-99);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.sparks = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(3, 2.2, 0.8), size: 0.06, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.sparks.frustumCulled = false; s.add(this.sparks);
      for (let i = 0; i < n; i++) { this.sparkV.push(new THREE.Vector3()); this.sparkL.push(0); }
    }
  }

  /** a shower of sparks where a robot arm touches the suit */
  weld(p: THREE.Vector3) {
    const a = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < 12; k++) {
      const i = this.sparkI = (this.sparkI + 1) % this.sparkL.length;
      a.setXYZ(i, p.x, p.y, p.z);
      this.sparkV[i].set((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
      this.sparkL[i] = 0.4 + Math.random() * 0.4;
    }
  }

  near(kid: THREE.Vector3) { return Math.hypot(kid.x - this.dog.pos.x, kid.z - this.dog.pos.z) < 1.7; }

  /** A next to Sprocket: a trick */
  dogTrick() {
    const d = this.dog;
    if (d.trick > 0) return '';
    d.trick = 1.2; d.trickKind = (d.trickKind + 1) % 3;
    sfx.blip(1500, 0.06); setTimeout(() => sfx.blip(2100, 0.06), 120); setTimeout(() => sfx.blip(1800, 0.06), 240);
    return ['SPROCKET spins round!', 'SPROCKET does a backflip!', 'SPROCKET sits up and begs!'][d.trickKind];
  }

  update(dt: number, kid: THREE.Vector3, kidMoving: boolean, room: string | undefined) {
    this.t += dt;
    const t = this.t;
    // power core
    if (this.coreMat) this.coreMat.color.copy(this.coreBase).multiplyScalar(0.75 + 0.35 * Math.sin(t * 3.1) + 0.1 * Math.sin(t * 13));
    this.rings.forEach((r, i) => { r.rotation.y += dt * (0.8 + i * 0.5) * (i % 2 ? -1 : 1); r.position.y = 1.35 + i * 1.1 + Math.sin(t * 1.2 + i) * 0.15; });
    for (const p of this.pods) p.rotation.y += dt * 0.5;
    for (const sk of this.skins) sk.uniforms.uTime.value = t;
    this.hoist.position.z = Math.sin(t * 0.13) * 9;
    this.orbit.rotation.y += dt * 0.12;
    this.tableRings.forEach((r, i) => { r.rotation.z += dt * (i ? -0.6 : 0.9); r.position.y = 2.25 + i * 0.5 + Math.sin(t * 1.5 + i) * 0.06; });
    // blinking rack lights
    this.ledT -= dt;
    if (this.ledT <= 0) {
      this.ledT = 0.12;
      const c = new THREE.Color();
      for (let i = 0; i < this.ledOn.length; i++) {
        if (Math.random() < 0.18) this.ledOn[i] = Math.random();
        const v = this.ledOn[i];
        c.set(v > 0.55 ? (v > 0.93 ? '#ff4a3a' : v > 0.8 ? '#ffb020' : '#3dff6a') : v > 0.35 ? '#40f2ff' : '#0b1418');
        if (v > 0.35) c.multiplyScalar(2.2);
        this.leds.setColorAt(i, c);
      }
      this.leds.instanceColor!.needsUpdate = true;
    }
    // sparks fall
    {
      const a = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.sparkL.length; i++) {
        if (this.sparkL[i] <= 0) continue;
        this.sparkL[i] -= dt;
        const v = this.sparkV[i]; v.y -= 9.8 * dt;
        let y = a.getY(i) + v.y * dt; if (y < 0.36) { y = 0.36; v.y *= -0.3; v.x *= 0.5; v.z *= 0.5; }
        a.setXYZ(i, a.getX(i) + v.x * dt, this.sparkL[i] > 0 ? y : -99, a.getZ(i) + v.z * dt);
      }
      a.needsUpdate = true;
    }
    // bar arm makes snacks now and then
    if (this.barArm) {
      this.barT -= dt;
      if (this.barT <= 0) { this.barT = 2.5 + Math.random() * 3; this.barArm.reach(new THREE.Vector3(0.2 + Math.random() * 2.2, 1.65, 0.6 + Math.random() * 0.9), 1.0); }
      this.barArm.update(dt);
    }
    this.cargoStep(dt, kid);
    this.droneStep(dt);
    this.sweepStep(dt);
    this.dogStep(dt, kid, kidMoving);
    this.screenStep(dt, room);
  }

  private cargoStep(dt: number, kid: THREE.Vector3) {
    const c = this.cargo;
    const goal = CARGO_PATH[(c.i + 1) % CARGO_PATH.length];
    const d = new THREE.Vector3().subVectors(goal, c.pos).setY(0);
    const kidClose = Math.hypot(kid.x - c.pos.x, kid.z - c.pos.z) < 1.4;
    if (c.wait > 0) c.wait -= dt;
    else if (kidClose) { if (Math.random() < dt * 0.6) sfx.blip(900, 0.04); }
    else if (d.length() < 0.08) {
      c.i = (c.i + 1) % CARGO_PATH.length;
      if (c.i === 0) { c.crate.visible = true; c.wait = 1.4; }
      if (c.i === 2) { c.crate.visible = false; c.wait = 1.2; }
    } else {
      const want = yawOf(d.x, d.z);
      c.yaw = turn(c.yaw, want, 1 - Math.exp(-dt * 5));
      const aligned = Math.cos(want - c.yaw) > 0.9;
      if (aligned) c.pos.addScaledVector(d.normalize(), Math.min(d.length(), 1.15 * dt));
    }
    c.root.position.copy(c.pos).setY(Math.sin(this.t * 6) * 0.01);
    c.root.rotation.y = c.yaw;
    const look = Math.hypot(kid.x - c.pos.x, kid.z - c.pos.z) < 4 ? yawOf(kid.x - c.pos.x, kid.z - c.pos.z) - c.yaw : Math.sin(this.t * 0.7) * 0.4;
    c.head.rotation.y = turn(c.head.rotation.y, Math.max(-1.2, Math.min(1.2, Math.atan2(Math.sin(look), Math.cos(look)))), 1 - Math.exp(-dt * 4));
  }

  private droneStep(dt: number) {
    for (const d of this.drones) {
      d.a += dt * d.sp;
      const p = new THREE.Vector3(d.c.x + Math.sin(d.a) * d.rx, d.y + Math.sin(d.a * 2.3) * 0.5, d.c.z + Math.sin(d.a * 2) * d.rz);
      const v = p.clone().sub(d.prev).divideScalar(Math.max(dt, 1e-3));
      d.prev.copy(p);
      d.o.position.copy(p);
      if (v.lengthSq() > 1e-4) d.o.rotation.y = turn(d.o.rotation.y, yawOf(v.x, v.z), 1 - Math.exp(-dt * 4));
      d.o.rotation.x = Math.min(0.35, v.length() * 0.06);
      d.o.rotation.z = Math.sin(this.t * 2 + d.a) * 0.05;
    }
  }

  private sweepStep(dt: number) {
    const w = this.sweeper;
    w.t -= dt;
    const nx = w.pos.x + Math.sin(w.yaw) * 0.5 * dt, nz = w.pos.z + Math.cos(w.yaw) * 0.5 * dt;
    const look = (k: number) => this.h.free(w.pos.x + Math.sin(w.yaw) * k, w.pos.z + Math.cos(w.yaw) * k);
    const inPatch = (x: number, z: number) => { const r = this.h.roomAt(x, z)?.id; return r === 'atrium' || r === 'lounge'; };
    if (w.t > 0) w.yaw += dt * 1.8;
    else if (!look(0.5) || !inPatch(nx + Math.sin(w.yaw) * 0.4, nz + Math.cos(w.yaw) * 0.4)) { w.t = 0.4 + Math.random() * 0.8; }
    else w.pos.set(nx, 0, nz);
    w.o.position.copy(w.pos); w.o.rotation.y = w.yaw;
  }

  private dogStep(dt: number, kid: THREE.Vector3, kidMoving: boolean) {
    const d = this.dog;
    // breadcrumbs: Sprocket follows Ronnie's own path, so he never gets stuck on walls or doorways
    const last = this.trail[this.trail.length - 1];
    if (!last || last.distanceTo(kid) > 0.35) { this.trail.push(kid.clone().setY(0)); if (this.trail.length > 60) this.trail.shift(); }
    const dist = Math.hypot(kid.x - d.pos.x, kid.z - d.pos.z);
    let target: THREE.Vector3 | null = null;
    if (dist > 1.9) {
      // the oldest crumb that is still well behind Ronnie
      while (this.trail.length > 1 && this.trail[0].distanceTo(d.pos) < 0.3) this.trail.shift();
      target = this.trail[0];
      if (!target || target.distanceTo(kid) < 1.4) target = null;
      if (dist > 14) { const b = this.trail[Math.max(0, this.trail.length - 6)]; d.pos.copy(b); this.trail = this.trail.slice(-6); }
    }
    let want = 0;
    if (target && d.trick <= 0) {
      const dx = target.x - d.pos.x, dz = target.z - d.pos.z;
      want = Math.min(4.6, 1.2 + (dist - 1.9) * 1.6);
      d.yaw = turn(d.yaw, yawOf(dx, dz), 1 - Math.exp(-dt * 8));
      const step = Math.min(Math.hypot(dx, dz), d.speed * dt);
      d.pos.x += Math.sin(d.yaw) * step; d.pos.z += Math.cos(d.yaw) * step;
    } else if (d.trick <= 0) {
      d.yaw = turn(d.yaw, yawOf(kid.x - d.pos.x, kid.z - d.pos.z), 1 - Math.exp(-dt * 3));
    }
    d.speed += (want - d.speed) * (1 - Math.exp(-dt * 6));
    d.sit += ((d.speed < 0.2 && !kidMoving && d.trick <= 0 ? 1 : 0) - d.sit) * (1 - Math.exp(-dt * 4));
    d.phase += dt * (4 + d.speed * 3.2);
    const k = Math.min(1, d.speed / 1.5);
    const sw = Math.sin(d.phase) * 0.55 * k;
    d.legs.forEach((l, i) => { l.rotation.x = (i === 0 || i === 3 ? sw : -sw) + (i >= 2 ? d.sit * -1.1 : 0); });
    d.tail.rotation.z = Math.sin(this.t * (d.speed > 0.3 ? 10 : 14)) * (0.3 + 0.5 * d.sit);
    d.head.rotation.y = d.speed < 0.3 ? Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(yawOf(kid.x - d.pos.x, kid.z - d.pos.z) - d.yaw), Math.cos(yawOf(kid.x - d.pos.x, kid.z - d.pos.z) - d.yaw)))) : 0;
    d.head.rotation.x = -0.25 * d.sit + Math.sin(this.t * 1.7) * 0.05;
    // tricks
    let y = Math.abs(Math.sin(d.phase)) * 0.025 * k - d.sit * 0.08, rx = d.sit * -0.3, extraYaw = 0;
    if (d.trick > 0) {
      d.trick -= dt;
      const u = 1 - Math.max(0, d.trick) / 1.2;
      if (d.trickKind === 0) extraYaw = u * Math.PI * 4;
      else if (d.trickKind === 1) { y = Math.sin(u * Math.PI) * 0.7; rx = -u * Math.PI * 2; }
      else { rx = -0.9 * Math.sin(u * Math.PI); y = 0.1 * Math.sin(u * Math.PI); d.legs[0].rotation.x = d.legs[1].rotation.x = -1.2 * Math.sin(u * Math.PI); }
    }
    // a happy chirp now and then
    d.barkT -= dt;
    if (d.barkT <= 0) { d.barkT = 6 + Math.random() * 10; if (dist < 8) { sfx.blip(1700, 0.04); setTimeout(() => sfx.blip(2200, 0.04), 110); } }
    d.root.position.set(d.pos.x, y, d.pos.z);
    d.root.rotation.set(0, d.yaw + extraYaw, 0);
    d.root.rotateX(rx);
  }

  private screenStep(dt: number, room: string | undefined) {
    this.scrT -= dt;
    if (this.scrT > 0) return;
    this.scrT = 0.15;
    for (const s of this.screens) {
      if (s.room !== room) continue;
      drawPic(s.x, s.pic, this.t);
      s.t.needsUpdate = true;
    }
  }

  /** test hook */
  get dbg() { return { cargo: this.cargo.pos.clone(), dog: this.dog.pos.clone(), sweeper: this.sweeper.pos.clone(), screens: this.screens.length }; }
}

const CARGO_PATH = [new THREE.Vector3(23, 0, 8.6), new THREE.Vector3(29, 0, 4), new THREE.Vector3(33.4, 0, -9.3), new THREE.Vector3(28, 0, -8.5), new THREE.Vector3(19.5, 0, -3), new THREE.Vector3(21.8, 0, 1.6)];

function drawPic(x: CanvasRenderingContext2D, pic: Pic, t: number) {
  const W = 384, H = 216;
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#071a2e'); g.addColorStop(1, '#0b2a40');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(64,242,255,0.12)'; x.lineWidth = 1;
  for (let i = 0; i < W; i += 24) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
  for (let i = 0; i < H; i += 24) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
  x.fillStyle = '#7ff6ff'; x.font = 'bold 15px system-ui'; x.textAlign = 'left';
  const title = (s: string) => { x.fillStyle = '#7ff6ff'; x.fillText(s, 12, 22); x.fillStyle = '#ff8514'; x.fillRect(12, 28, 60, 3); };
  if (pic === 'radar') {
    title('AIRSPACE RADAR');
    const cx = 250, cy = 118, r = 86;
    x.strokeStyle = 'rgba(64,242,255,0.5)';
    for (const k of [1, 0.66, 0.33]) { x.beginPath(); x.arc(cx, cy, r * k, 0, 7); x.stroke(); }
    const a = t * 1.6;
    const sg = x.createConicGradient ? x.createConicGradient(a - 0.9, cx, cy) : null;
    if (sg) { sg.addColorStop(0, 'rgba(64,242,255,0)'); sg.addColorStop(0.14, 'rgba(64,242,255,0.45)'); sg.addColorStop(0.15, 'rgba(64,242,255,0)'); x.fillStyle = sg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); }
    x.strokeStyle = '#bffcff'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.stroke();
    for (let i = 0; i < 6; i++) {
      const ba = i * 1.7 + t * 0.05 * (i % 2 ? 1 : -1), br = 25 + ((i * 37) % 55);
      x.fillStyle = i === 0 ? '#ffb020' : '#3dff6a'; x.beginPath(); x.arc(cx + Math.cos(ba) * br, cy + Math.sin(ba) * br, 4, 0, 7); x.fill();
    }
    x.fillStyle = '#bffcff'; x.font = '13px system-ui';
    ['AIRLINER  FL300', 'CARGO DRONE', 'FERRY  NORTH', 'GULLS  x14'].forEach((s, i) => x.fillText(s, 14, 60 + i * 22));
  } else if (pic === 'map') {
    title('CITY MAP · LIVE');
    x.fillStyle = '#123a55';
    for (let i = 0; i < 9; i++) for (let k = 0; k < 5; k++) x.fillRect(30 + i * 38, 46 + k * 32, 30, 24);
    x.fillStyle = '#ff8514'; x.beginPath(); x.arc(198, 110, 7, 0, 7); x.fill();
    x.fillStyle = '#ffffff'; x.font = 'bold 11px system-ui'; x.fillText('ROCKET TOWER', 208, 106);
    for (let i = 0; i < 14; i++) {
      const u = (t * (0.05 + (i % 4) * 0.02) + i * 0.17) % 1;
      const row = i % 5, horiz = i % 2 === 0;
      const px = horiz ? 26 + u * 340 : 64 + (i % 9) * 38, py = horiz ? 74 + row * 32 - 2 : 42 + u * 160;
      x.fillStyle = i % 3 ? '#ffd23a' : '#ff4a3a'; x.fillRect(px, py, 4, 4);
    }
  } else if (pic === 'suit') {
    title('SUIT SYSTEMS');
    const names = ['POWER', 'JETS', 'ARMOUR', 'SHIELD', 'COMMS'];
    names.forEach((n, i) => {
      const v = 0.72 + 0.2 * Math.sin(t * (0.9 + i * 0.3) + i);
      x.fillStyle = '#bffcff'; x.font = 'bold 13px system-ui'; x.fillText(n, 14, 62 + i * 30);
      x.fillStyle = '#123a55'; x.fillRect(90, 50 + i * 30, 170, 14);
      x.fillStyle = v > 0.85 ? '#3dff6a' : '#40f2ff'; x.fillRect(90, 50 + i * 30, 170 * v, 14);
      x.fillStyle = '#ffffff'; x.fillText(Math.round(v * 100) + '%', 268, 62 + i * 30);
    });
    // a little turning suit outline
    const cx = 340, cy = 120, s = Math.cos(t * 0.8);
    x.strokeStyle = '#7ff6ff'; x.lineWidth = 2;
    x.strokeRect(cx - 10 * Math.abs(s) - 2, cy - 52, 20 * Math.abs(s) + 4, 18);
    x.strokeRect(cx - 18 * Math.abs(s) - 3, cy - 32, 36 * Math.abs(s) + 6, 40);
    x.strokeRect(cx - 14 * Math.abs(s) - 2, cy + 10, 10, 42); x.strokeRect(cx + 4 * Math.abs(s), cy + 10, 10, 42);
  } else if (pic === 'graph') {
    title('POWER CORE OUTPUT');
    x.strokeStyle = '#40f2ff'; x.lineWidth = 2; x.beginPath();
    for (let i = 0; i <= 60; i++) { const px = 12 + i * 6, v = Math.sin(i * 0.35 + t * 2) * 22 + Math.sin(i * 0.9 + t * 3.3) * 9; if (i) x.lineTo(px, 120 - v); else x.moveTo(px, 120 - v); }
    x.stroke();
    x.strokeStyle = '#ff8514'; x.beginPath();
    for (let i = 0; i <= 60; i++) { const px = 12 + i * 6, v = Math.sin(i * 0.2 - t * 1.4) * 14; if (i) x.lineTo(px, 170 - v); else x.moveTo(px, 170 - v); }
    x.stroke();
    x.fillStyle = '#ffffff'; x.font = 'bold 22px system-ui'; x.fillText((1.21 + 0.03 * Math.sin(t)).toFixed(2) + ' GW', 260, 24);
  } else if (pic === 'deck') {
    title('HOLO DECK STATUS');
    x.fillStyle = '#3dff6a'; x.font = 'bold 20px system-ui'; x.fillText('READY', 14, 64);
    x.fillStyle = '#bffcff'; x.font = '14px system-ui';
    ['Grid emitters: ONLINE', 'Drone projectors: 28', 'Cover blocks: ARMED', 'Safety: KID MODE ON'].forEach((s, i) => x.fillText(s, 14, 96 + i * 24));
    for (let i = 0; i < 10; i++) { x.fillStyle = (Math.floor(t * 2) + i) % 10 < 7 ? '#40f2ff' : '#123a55'; x.fillRect(240 + (i % 5) * 26, 70 + Math.floor(i / 5) * 40, 20, 30); }
  } else {
    title('PILOT RECORD');
    x.fillStyle = '#bffcff'; x.font = '14px system-ui';
    ['Flights', 'Rings flown', 'People saved', 'Drones zapped', 'Sonic booms'].forEach((s, i) => {
      x.fillText(s, 14, 62 + i * 28);
      x.fillStyle = '#ffd23a'; x.fillText(String(Math.floor(40 + i * 37 + t * (0.2 + i * 0.05))), 170, 62 + i * 28); x.fillStyle = '#bffcff';
    });
    x.fillStyle = '#40f2ff';
    for (let i = 0; i < 8; i++) { const h = 30 + 50 * Math.abs(Math.sin(i * 1.3 + t * 0.4)); x.fillRect(240 + i * 16, 190 - h, 10, h); }
  }
  // a scan line rolling down
  x.fillStyle = 'rgba(127,246,255,0.08)'; x.fillRect(0, (t * 60) % H, W, 10);
}
