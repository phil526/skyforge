import * as THREE from 'three';
import { World, terrainHeight } from './world';
import { Pilot, Target } from './flight';
import { sfx } from './audio';
import { prop } from './props';

export type MissionId = 'free' | 'race' | 'rescue' | 'range';

export const MISSIONS: { id: MissionId; name: string; blurb: string; icon: string; medals?: [number, number, number] }[] = [
  { id: 'race', name: 'Sky Ring Race', blurb: 'Fly through 12 rings around the islands as fast as you can.', icon: '◎', medals: [50, 70, 100] },
  { id: 'rescue', name: 'Rescue Run', blurb: 'Five people need help. Pick them up and fly them to the Skyforge pad.', icon: '✚', medals: [150, 220, 320] },
  { id: 'range', name: 'Target Range', blurb: 'Pop 20 balloons and training drones. No weapon? Fly into them!', icon: '◉', medals: [60, 90, 130] },
  { id: 'free', name: 'Free Flight', blurb: 'Explore the islands. Boost for a sonic boom!', icon: '✈' },
];

const toonG = (() => {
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

function makeBalloon(color: string) {
  const g = new THREE.Group();
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const x = cv.getContext('2d')!;
  for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? '#ffffff' : color; x.fillRect(0, i * 16, 64, 16); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const b = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), new THREE.MeshToonMaterial({ map: tex, gradientMap: toonG }));
  b.scale.y = 1.15; g.add(b);
  const knot = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.6, 8), toon(color)); knot.position.y = -2.6; knot.rotation.x = Math.PI; g.add(knot);
  const str = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6, 4), new THREE.MeshBasicMaterial({ color: '#333' })); str.position.y = -5.8; g.add(str);
  return g;
}

function makeDrone() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 10), toon('#f0f0f2')); body.scale.y = 0.7; g.add(body);
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.18, 6, 20).rotateX(Math.PI / 2), toon('#cc1a1a')); g.add(band);
  const eye = new THREE.Mesh(new THREE.CircleGeometry(0.45, 14), new THREE.MeshBasicMaterial({ color: '#40f2ff' })); eye.position.z = 1.05; g.add(eye);
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.7), toon('#cc1a1a')); wing.position.x = s * 1.7; wing.rotation.z = s * 0.2; g.add(wing);
  }
  return g;
}

function makePerson(shirt: string) {
  const g = new THREE.Group();
  const skin = toon('#c98b5e');
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.8, 0.25), toon('#2a3c6b')); legs.position.y = 0.4; g.add(legs);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.3), toon(shirt)); body.position.y = 1.1; g.add(body);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.32), toon('#f2f26a')); vest.position.y = 1.15; g.add(vest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), skin); head.position.y = 1.6; g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8, 0, Math.PI * 2, 0, 1.3), toon('#ff8514')); cap.position.y = 1.65; g.add(cap);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.14), skin); armL.position.set(-0.33, 1.1, 0); g.add(armL);
  const wave = new THREE.Group(); wave.position.set(0.3, 1.35, 0); g.add(wave);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.14), skin); armR.position.y = 0.25; wave.add(armR);
  g.userData.wave = wave;
  g.scale.setScalar(1.3);
  return g;
}

function makeRing(r: number) {
  const g = new THREE.Group();
  const seg = 16;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 1.6), toon(i % 2 ? '#ff8514' : '#ffb347'));
    block.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); block.rotation.z = a; g.add(block);
  }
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
    if (id === 'rescue') this.buildRescue();
    if (id === 'range' || id === 'free') this.buildTargets();
    pilot.targets = this.targets;
    pilot.onPop = () => {
      if (this.id !== 'range') return;
      sfx.ring();
      const c = this.count, n = this.total;
      if (c === Math.floor(n / 2)) sfx.speak('c_half'); else if (c === n - 1) sfx.speak('c_lasttarget');
    };
  }

  private buildRace() {
    const pts: [number, number, number][] = [
      [60, 26, 80], [150, 30, 20], [195, 7, -160], [300, 40, -215], [380, 30, -300], [470, 60, -390],
      [150, 70, -540], [-130, 95, -470], [-260, 70, -180], [-330, 80, 240], [300, 55, 410], [60, 25, 140],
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

  get total() { return this.id === 'race' ? this.rings.length : this.id === 'rescue' ? this.people.length : this.targets.length; }
  get count() {
    if (this.id === 'race') return this.ringIdx;
    if (this.id === 'rescue') return this.people.filter((p) => p.state === 'safe').length;
    return this.targets.filter((t) => !t.alive).length;
  }

  say(m: string, secs = 2.5, voice?: string) { this.message = m; this.msgT = secs; if (voice) sfx.speak(voice); }
  /** 0..1 how far through the mission (drives the music build-up). */
  get progress01() {
    if (this.id === 'free') return 0.65;
    if (this.id === 'rescue') return Math.min(1, (this.count + this.carried.length * 0.5) / Math.max(1, this.total));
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
    if (this.id === 'race') {
      for (const r of this.rings) (r.userData.glow.material as THREE.MeshBasicMaterial).color.setHSL(0.13, 1, 0.75 + Math.sin(this.t * 6) * 0.1);
      const ring = this.rings[this.ringIdx];
      if (ring) {
        target = ring.position;
        const R = ring.scale.x * (this.ringIdx === 2 ? 6.5 : 8) + 2.5 * p.scale;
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
      hint = this.ringIdx === 2 ? 'Fly UNDER the bridge!' : 'Follow the yellow arrow';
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
              this.say(this.carried.length >= cap ? 'Full! Fly them to the Skyforge pad' : 'Got them! ' + (cap - this.carried.length) + ' more seat' + (cap - this.carried.length > 1 ? 's' : ''), 2.5, this.carried.length >= cap ? 'r_full' : Math.random() < 0.5 ? 'r_got' : 'c_passenger');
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
      if (this.carried.length >= cap || (this.carried.length && this.people.every((x) => x.state !== 'wait'))) { target = pad; hint = 'Fly to the Skyforge pad'; }
      else {
        let best: THREE.Vector3 | null = null, bd = 1e9;
        for (const ps of this.people) if (ps.state === 'wait') { const d = ps.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = ps.pos; } }
        target = best || pad;
        hint = this.carried.length ? 'Pick up someone else, or drop off at the pad' : 'Fly to the red beacon';
      }
    } else {
      // range / free flight
      let best: THREE.Vector3 | null = null, bd = 1e9;
      for (const t of this.targets) if (t.alive) { const d = t.obj.position.distanceTo(p.pos); if (d < bd) { bd = d; best = t.obj.position; } }
      if (this.id === 'range') {
        target = best;
        p.speedCap = bd < 45 ? Math.max(14, Math.min(26, bd * 0.7)) : Infinity;
        hint = p.weapon === 'none' ? 'Fly into the balloons to pop them' : 'Aim at a target and press FIRE';
        if (this.count >= this.total && !this.done) { this.done = true; sfx.win(); sfx.cheer(true); sfx.speak('c_complete'); }
      } else {
        target = null;
        hint = '';
        // targets respawn in free flight
        this.targets.forEach((t, i) => { if (!t.alive) { this.respawn[i] = (this.respawn[i] || 0) + dt; if (this.respawn[i] > 8) { t.alive = true; t.obj.visible = true; this.respawn[i] = 0; } } });
      }
    }
    // start the clock as soon as the player leaves the hangar
    if (!this.started && p.pos.distanceTo(this.world.hangarDoor) > 15) this.started = true;
    // guide arrow
    if (target) {
      this.arrow.visible = true;
      const fwd = p.forward();
      const at = p.pos.clone().addScaledVector(fwd, 3.5 * p.scale).add(new THREE.Vector3(0, 1.8 * p.scale, 0));
      this.arrow.position.copy(at);
      this.arrow.lookAt(target);
      this.arrow.scale.setScalar(p.scale * (1 + Math.sin(this.t * 6) * 0.06));
    } else this.arrow.visible = false;
    const title = MISSIONS.find((m) => m.id === this.id)!.name;
    let progress = '';
    if (this.id === 'race') progress = `RING ${Math.min(this.ringIdx + 1, this.total)}/${this.total}`;
    else if (this.id === 'rescue') progress = `SAVED ${this.count}/${this.total}`;
    else if (this.id === 'range') progress = `TARGETS ${this.count}/${this.total}`;
    else progress = 'FREE FLIGHT';
    this.lastStatus = { title, progress, time: this.time, hint: this.msgT > 0 ? this.message : hint, target, done: this.done, carried: this.carried.length, capacity: p.params.carry };
    return this.lastStatus;
  }

  /** Positions for the minimap. */
  markers(): { p: THREE.Vector3; c: string }[] {
    const out: { p: THREE.Vector3; c: string }[] = [];
    if (this.id === 'race') this.rings.forEach((r, i) => { if (i >= this.ringIdx) out.push({ p: r.position, c: i === this.ringIdx ? '#ffd23a' : '#b07a2a' }); });
    if (this.id === 'rescue') { this.people.forEach((ps) => ps.state === 'wait' && out.push({ p: ps.pos, c: '#ff5a3a' })); out.push({ p: this.world.basePad, c: '#40f2ff' }); }
    if (this.id === 'range' || this.id === 'free') out.push({ p: RANGE_CENTRE, c: '#ff8514' });
    return out;
  }

  dispose() {
    this.scene.remove(this.group, this.arrow);
  }
}

export function medalFor(id: MissionId, time: number): 'gold' | 'silver' | 'bronze' | null {
  const m = MISSIONS.find((x) => x.id === id)?.medals;
  if (!m) return null;
  return time <= m[0] ? 'gold' : time <= m[1] ? 'silver' : time <= m[2] ? 'bronze' : null;
}
