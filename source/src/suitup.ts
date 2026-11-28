// The suit-up show: lights out, spotlights, parts rising from the floor, plates wrapping shut,
// the core powering up, helmet seal with HUD boot-up, comic panels, systems test and launch.
import * as THREE from 'three';
import { Workshop } from './workshop';
import { Suit } from './suit';
import { Loadout, SlotId, optionOf } from './parts';
import { sfx } from './audio';
import { Particles } from './fx';
import { comicWordAt } from './comic';

const ease = {
  out: (u: number) => 1 - Math.pow(1 - u, 3),
  inOut: (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
  back: (u: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); },
  bounce: (u: number) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; },
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

/** A fitted part split into two halves that swing shut around it (clipping planes keep each half to its side). */
class Halves {
  hinges: THREE.Group[] = [];
  private planes: { local: THREE.Plane; world: THREE.Plane; h: THREE.Group }[] = [];
  constructor(public inst: THREE.Object3D, mode: 'x' | 'z') {
    const joint = inst.parent!;
    joint.updateMatrixWorld(true);
    const inv = joint.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    inst.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m.material as THREE.Material).type === 'ShaderMaterial') return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
    });
    const c = box.getCenter(new THREE.Vector3());
    const sides = mode === 'x' ? [1, -1] : [1, -1];
    for (const side of sides) {
      const h = new THREE.Group();
      if (mode === 'x') h.position.set(c.x, 0, box.min.z);
      else h.position.set(c.x, side > 0 ? box.max.y : 0, c.z);
      const clone = inst.clone(true);
      clone.position.copy(inst.position).sub(h.position);
      const local = mode === 'x' ? new THREE.Plane(new THREE.Vector3(side, 0, 0), 0) : new THREE.Plane(new THREE.Vector3(0, 0, side), 0);
      const world = new THREE.Plane();
      const drop: THREE.Object3D[] = [];
      clone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if ((m.material as THREE.Material).type === 'ShaderMaterial') { drop.push(m); return; } // ink outline (no clipping support)
        const mat = (m.material as THREE.Material).clone();
        mat.clippingPlanes = [world];
        m.material = mat;
      });
      drop.forEach((o) => o.removeFromParent());
      h.add(clone);
      h.userData.side = side;
      joint.add(h);
      this.hinges.push(h);
      this.planes.push({ local, world, h });
    }
    inst.visible = false;
  }
  updatePlanes() { for (const p of this.planes) { p.h.updateMatrixWorld(true); p.world.copy(p.local).applyMatrix4(p.h.matrixWorld); } }
  finish() {
    for (const h of this.hinges) {
      h.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
      h.removeFromParent();
    }
    this.hinges = [];
    this.inst.visible = true;
  }
}

type Ev = { at: number; fn: () => void; done?: boolean };
type Track = (t: number, dt: number) => void;

export interface SuitUpOpts { player: string; scale: number; onFinish: () => void; skipHint: string }

/** Energy lines from the chest core to the hands, feet and head. */
function energyPaths(): { pts: [number, number, number][]; joints: string[] }[] {
  const core: [number, number, number] = [0, 1.47, 0.17];
  const side = (s: number) => [
    { pts: [core, [0.14 * s, 1.5, 0.15], [0.27 * s, 1.52, 0.09], [0.3 * s, 1.36, 0.08], [0.32 * s, 1.18, 0.09], [0.34 * s, 1.0, 0.1]] as [number, number, number][], joints: ['torso', 'torso', 'upperarm', 'upperarm', 'forearm', 'forearm'] },
    { pts: [core, [0.06 * s, 1.25, 0.17], [0.11 * s, 1.0, 0.15], [0.12 * s, 0.78, 0.14], [0.12 * s, 0.56, 0.13], [0.13 * s, 0.3, 0.13], [0.13 * s, 0.08, 0.16]] as [number, number, number][], joints: ['torso', 'torso', 'thigh', 'thigh', 'shin', 'shin', 'foot'] },
  ];
  const out = [...side(1), ...side(-1)].map((p, i) => ({ pts: p.pts, joints: p.joints.map((j) => (j === 'torso' ? j : j + (i < 2 ? '_L' : '_R'))) }));
  out.push({ pts: [core, [0, 1.58, 0.15], [0, 1.7, 0.16], [0, 1.8, 0.12]], joints: ['torso', 'torso', 'head', 'head'] });
  return out;
}

export class SuitUp {
  t = 0;
  done = false;
  private evs: Ev[] = [];
  private tracks: Track[] = [];
  private slow: [number, number, number][] = []; // [start, end, factor]
  private shake = 0;
  private halves: Halves[] = [];
  private suit: Suit;
  private S: number;
  private heavy: boolean;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private dom: HTMLElement;
  private captionEl: HTMLElement;
  private titleEl: HTMLElement;
  private hudEl: HTMLElement;
  private countEl: HTMLElement;
  private whiteEl: HTMLElement;
  private panelsEl: HTMLElement;
  private bubbleEl: HTMLElement;
  private fx = new Particles(500);
  private dust = new Particles(300, false);
  private energy: THREE.Points[] = [];
  private energyU = { value: 0 };
  private coreGlow: THREE.Mesh;
  private coreLight: THREE.PointLight;
  private panels: { cam: THREE.PerspectiveCamera; rect: [number, number, number, number]; pos: THREE.Vector3; look: THREE.Vector3; cap: string }[] = [];
  private panelsOn = false;
  private launchCurve: THREE.CatmullRomCurve3 | null = null;
  private launchT0 = 0;
  private rootBase = new THREE.Vector3();
  private finished = false;
  readonly END: number;

  constructor(private ws: Workshop, private lo: Loadout, private opts: SuitUpOpts) {
    this.suit = ws.suit;
    this.S = opts.scale;
    this.heavy = opts.scale > 1.05;
    ws.cinematic = true;
    ws.camera.clearViewOffset();
    ws.scene.add(this.fx.points, this.dust.points);
    this.fx.setScale(innerHeight * 0.9); this.dust.setScale(innerHeight * 0.9);

    // DOM layer
    this.dom = document.createElement('div'); this.dom.id = 'cine';
    this.dom.innerHTML = `<svg class="panels hide"></svg><div class="title">SUIT UP!</div><div class="cap"></div><div class="hud"></div><div class="count"></div><div class="rbub"></div><div class="skip">${opts.skipHint}</div><div class="white"></div><div class="bars"></div>`;
    document.body.appendChild(this.dom);
    const q = (c: string) => this.dom.querySelector(c) as HTMLElement;
    this.panelsEl = q('.panels'); this.titleEl = q('.title'); this.captionEl = q('.cap'); this.hudEl = q('.hud');
    this.countEl = q('.count'); this.whiteEl = q('.white'); this.bubbleEl = q('.rbub');

    // core glow
    this.coreGlow = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: '#9ffaff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.coreGlow.position.set(0, 0.37, 0.19);
    this.suit.joints.torso.add(this.coreGlow);
    this.coreLight = new THREE.PointLight('#40f2ff', 0, 3 * this.S, 2); this.coreLight.position.set(0, 0.37, 0.3);
    this.suit.joints.torso.add(this.coreLight);

    // strip the suit and lay out every part ready to arrive
    const s = this.suit;
    s.stripAll();
    s.setPose('stand');
    s.root.rotation.set(0, 0, 0);
    s.root.position.set(0, 0.3, 0);
    this.rootBase.copy(s.root.position);
    s.setPaint(lo.paint);
    for (const k of Object.keys(lo) as SlotId[]) if (k !== 'paint') s.setPart(k, lo[k]);
    s.update(1);   // settle the pose so the joint frames are right
    s.root.updateMatrixWorld(true);
    for (const k of Object.keys(lo) as SlotId[]) if (k !== 'paint') for (const o of s.getParts(k)) { o.visible = false; o.userData.rest = o.position.clone(); }
    ws.helperFree = false;

    this.build();
    this.END = this.launchT0 + 2.2;
  }

  private at(t: number, fn: () => void) { this.evs.push({ at: t, fn }); }
  private track(fn: Track) { this.tracks.push(fn); }
  private slowmo(a: number, b: number, k = 0.25) { this.slow.push([a, b, k]); }
  private parts(slot: SlotId) { return this.suit.getParts(slot); }
  private world(joint: string, local: THREE.Vector3) { return this.suit.joints[joint].localToWorld(local.clone()); }
  private caption(text: string, secs = 1.3) {
    const c = this.captionEl; c.textContent = text; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
    clearTimeout((c as any)._t); (c as any)._t = setTimeout(() => c.classList.remove('on'), secs * 1000);
  }
  private lock(p: THREE.Vector3, label: string | null, big = false) {
    sfx.clunk(this.heavy ? 0.7 : 0.9 + Math.random() * 0.2); sfx.hiss(0.3); sfx.clamp();
    if (big || this.heavy) sfx.bassHit(this.heavy ? 1 : 0.6);
    this.shake = Math.max(this.shake, big ? 0.6 : 0.25) * (this.heavy ? 1.6 : 1);
    this.ws.sparksAt(p);
    this.fx.burst(p, 26, 3 * this.S, new THREE.Color('#ffd27a'), 0.05 * this.S, 0.5, 6);
    if (label) this.caption(label);
  }

  // ------------------------------------------------------------------ the script
  private build() {
    const ws = this.ws, s = this.suit, S = this.S, lo = this.lo;
    const L = ws.lights;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x * S, y * S + 0.3, z * S);
    let T = 0;

    // ---------------- B0: lights out, doors slam (0 - 0.9)
    this.at(0.05, () => { sfx.powerDown(); sfx.rumble(0.7); });
    this.at(0.4, () => sfx.speak('r_suitup'));
    this.track((t) => {
      const k = t < 0.25 ? 1 - span(t, 0, 0.25) * 0.94 : 0.06;
      const after = this.t > T + 0.1 ? 1 : 0; void after;
      if (t < this.launchT0 - 3) {
        const back = span(t, 17.4, 17.9) * 0.65; // working lights come back on for the systems test
        L.hemi.intensity = L.base[0] * Math.max(k, 0.06 + this.spotK * 0.25, back);
        L.key.intensity = L.base[1] * Math.max(k, back); L.rim.intensity = L.base[2] * Math.max(k, 0.3);
        L.ceil.forEach((m) => ((m.material as THREE.MeshBasicMaterial).color.setScalar(Math.max(0.15, k, back))));
        ws.doorOpen = 1 - ease.inOut(span(t, 0, 0.5));
      }
    });
    T = 0.9;

    // ---------------- B1: spotlights one by one + SUIT UP title (0.9 - 2.7)
    ws.spots.forEach((sp, i) => this.at(T + i * 0.3, () => {
      sp.light.intensity = 10; sp.cone.visible = true; (sp.cone.material as THREE.ShaderMaterial).uniforms.k.value = 1;
      sfx.spotOn(1 - i * 0.06); this.shake = 0.15; this.spotK = (i + 1) / 4;
    }));
    this.at(T + 1.2, () => { this.titleEl.classList.add('on'); sfx.bassHit(0.8); sfx.sting([196, 246.9, 293.7, 392, 493.9]); this.shake = 0.4; });
    this.at(T + 2.3, () => this.titleEl.classList.remove('on'));
    this.shot(0, T + 1.8, V(0.9, 0.7, 6.6), V(0.2, 1.1, 4.6), V(0, 1.05, 0), V(0, 1.15, 0), 46);
    T = 2.7;

    // ---------------- B2: hatch opens, boots + legs rise from the floor (2.7 - 5.0)
    const hatchT = T;
    this.at(T, () => { sfx.servo(0.6, true); sfx.hiss(0.5); });
    this.track((t) => {
      const open = span(t, hatchT, hatchT + 0.5) - span(t, hatchT + 2.0, hatchT + 2.4);
      ws.hatch.forEach((h) => { h.position.x = h.userData.side * ease.inOut(open) * 1.05; h.position.y = 0.295 - open * 0.04; });
      const glow = clamp01(open * 1.3);
      ws.pitGlow.opacity = glow * (0.55 + Math.sin(t * 20) * 0.1);
      ws.pitLight.intensity = glow * 5;
    });
    const riseA = T + 0.45, riseB = T + 1.45;
    for (const slot of ['boots', 'legs'] as SlotId[]) for (const o of this.parts(slot)) {
      const delay = slot === 'legs' ? 0.12 : 0;
      this.track((t) => {
        const u = span(t, riseA + delay, riseB);
        if (u <= 0) { o.visible = false; return; }
        o.visible = true;
        o.position.copy(o.userData.rest).add(new THREE.Vector3(0, -(1 - ease.out(u)) * (slot === 'boots' ? 2.0 : 1.6), 0));
      });
    }
    this.at(riseB, () => {
      this.lock(this.world('foot_L', new THREE.Vector3(0, 0, 0.05)), 'BOOTS + LEGS: LOCKED', true);
      this.lock(this.world('foot_R', new THREE.Vector3(0, 0, 0.05)), null);
      this.dust.burst(V(0, 0.02, 0), 60, 3.5 * S, new THREE.Color('#9aa3b5'), 0.18 * S, 0.9, -1);
    });
    this.slowmo(riseB - 0.12, riseB + 0.3, 0.22);
    this.shot(T, T + 2.3, V(1.7, 0.8, 2.6), V(1.1, 0.85, 2.0), V(0, 0.45, 0), V(0, 0.65, 0), 50);
    T = 5.0;

    // ---------------- B3: chest + arms wrap shut (5.0 - 7.4)
    const chestT = T + 0.35;
    this.at(T, () => { ws.robotArms[0].reach(V(0.7, 1.4, 0.5), 1.4); ws.robotArms[1].reach(V(-0.7, 1.4, 0.5), 1.4); sfx.servo(0.5, true); });
    this.wrap('chest', chestT, 0.45, 'x', 'CHEST PLATE: SEALED', true);
    this.at(chestT + 0.5, () => sfx.speak('c_chest'));
    this.wrap('arms', chestT + 0.7, 0.4, 'x', 'ARMS: LOCKED', false, 0.18);
    this.slowmo(chestT + 0.32, chestT + 0.6, 0.25);
    this.shot(T, T + 1.2, V(-1.7, 1.45, 2.1), V(-1.3, 1.35, 1.7), V(0, 1.25, 0), V(0, 1.3, 0), 44);
    this.shot(T + 1.2, T + 2.4, V(1.7, 1.25, 1.9), V(1.4, 1.2, 1.5), V(0, 1.2, 0), V(0, 1.25, 0), 44);
    T = 7.4;

    // ---------------- B4: core power-up, energy lines race to every limb (7.4 - 9.2)
    const coreT = T;
    this.at(coreT, () => { sfx.powerHum(1.3); this.buildEnergy(); });
    this.track((t) => {
      const u = span(t, coreT, coreT + 1.6);
      const flare = span(t, coreT, coreT + 0.4) * (1 - span(t, coreT + 1.6, coreT + 2.2) * 0.7);
      (this.coreGlow.material as THREE.MeshBasicMaterial).opacity = flare * (0.55 + Math.sin(t * 30) * 0.15);
      this.coreGlow.scale.setScalar(0.6 + flare * 0.5 + Math.sin(t * 25) * 0.08 * flare);
      this.coreLight.intensity = flare * 1.2;
      this.energyU.value = ease.inOut(span(t, coreT + 0.3, coreT + 1.25)) * 1.05 - span(t, coreT + 1.7, coreT + 2.4) * 1.1;
      // whole suit lights up, seams glow
      const lit = span(t, coreT + 1.2, coreT + 1.35) * (1 - span(t, coreT + 1.35, coreT + 2.2));
      for (const m of [s.mats.primary, s.mats.secondary, s.mats.accent, s.mats.dark]) m.emissive.setRGB(0.25 * lit, 0.95 * lit, 1.0 * lit).multiplyScalar(0.12);
      const seam = Math.max(lit, u > 0 && u < 1 ? 0.5 : 0) * (t < coreT + 2.4 ? 1 : 0);
      s.mats.outline.uniforms.color.value.set('#14161c').lerp(new THREE.Color('#40f2ff'), seam);
    });
    this.at(coreT + 1.2, () => { sfx.bassHit(0.7); sfx.chime([523, 784, 1047, 1568], 0.05, 0.12); this.shake = 0.3; this.caption('POWER CORE: 100%'); sfx.speak('c_core'); });
    this.shot(T, T + 1.0, V(0.35, 1.5, 1.05), V(0.05, 1.47, 0.72), V(0, 1.45, 0), V(0, 1.46, 0), 40);
    this.shot(T + 1.0, T + 1.8, V(0, 1.2, 3.6), V(0, 1.15, 3.2), V(0, 1.1, 0), V(0, 1.1, 0), 44);
    T = 9.2;

    // ---------------- B5: comic panels - pack from the ceiling, weapon by robot arm, gadget/thrusters (9.2 - 11.8)
    const panT = T;
    this.at(panT, () => { this.panelsOn = true; this.layoutPanels(); this.panelsEl.classList.remove('hide'); sfx.whoosh(); });
    this.at(panT + 2.5, () => { this.panelsOn = false; this.panelsEl.classList.add('hide'); });
    // pack drops from the ceiling on a cable
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.01 * S, 0.01 * S, 1, 4), new THREE.MeshBasicMaterial({ color: '#1b1d22' }));
    cable.geometry.translate(0, 0.5, 0); cable.visible = false; ws.scene.add(cable);
    for (const o of this.parts('pack')) this.track((t) => {
      const u = span(t, panT + 0.15, panT + 0.85);
      if (u <= 0) { o.visible = false; return; }
      o.visible = true;
      const k = ease.bounce(u);
      o.position.copy(o.userData.rest).add(new THREE.Vector3(0, (1 - k) * 3.2, -0.05 * (1 - k)));
      const w = o.getWorldPosition(new THREE.Vector3());
      cable.visible = u < 1 || t < panT + 1.2; cable.position.copy(w).add(new THREE.Vector3(0, 0.15 * S, -0.1 * S)); cable.scale.y = Math.max(0.01, 7 - cable.position.y);
    });
    this.at(panT + 0.85, () => this.lock(this.world('torso', new THREE.Vector3(0, 0.3, -0.22)), null));
    this.at(panT + 1.25, () => { cable.removeFromParent(); });
    // weapon carried in by the right robot arm
    const weap = this.parts('weapon');
    if (weap.length) {
      const arm = ws.robotArms[1];
      const targetW = () => this.world(weap[0].parent!.name, new THREE.Vector3(0, -0.1, 0.1));
      this.at(panT + 0.1, () => { arm.reach(targetW(), 1.2); sfx.servo(0.6, true); });
      for (const o of weap) this.track((t) => {
        if (t < panT + 0.1) { o.visible = false; return; }
        o.visible = true;
        const u = span(t, panT + 0.75, panT + 1.0);
        const hand = arm.handWorld();
        const local = o.parent!.worldToLocal(hand.clone());
        o.position.copy(local).lerp(o.userData.rest, ease.out(u));
      });
      this.at(panT + 1.0, () => this.lock(targetW(), null));
    }
    // gadget lowered from the ceiling too
    for (const o of this.parts('gadget')) this.track((t) => {
      const u = span(t, panT + 0.6, panT + 1.3);
      if (u <= 0) { o.visible = false; return; }
      o.visible = true; o.position.copy(o.userData.rest).add(new THREE.Vector3(0, (1 - ease.back(u)) * 1.6, 0));
    });
    if (this.parts('gadget').length) this.at(panT + 1.3, () => this.lock(this.world('torso', new THREE.Vector3(0, 0.3, 0)), null));
    this.at(panT + 1.5, () => { sfx.chime([659, 988], 0.06, 0.12); });
    this.shot(T, T + 2.6, V(0.4, 1.4, 4.6), V(0, 1.3, 4.2), V(0, 1.1, 0), V(0, 1.15, 0), 42);
    T = 11.8;

    // ---------------- B6: helmet lowers from the rig, faceplate seals (11.8 - 14.2)
    const helT = T;
    this.at(helT, () => { sfx.servo(0.7, false); });
    for (const o of this.parts('helmet')) {
      let hv: Halves | null = null;
      this.track((t) => {
        if (t < helT) { o.visible = false; return; }
        if (!hv) { o.position.copy(o.userData.rest); o.visible = true; hv = new Halves(o, 'z'); this.halves.push(hv); }
        if (!hv.hinges.length) return;
        const [front, back] = hv.hinges;
        const drop = 1 - ease.out(span(t, helT, helT + 0.7));
        back.position.y = 0 + drop * 1.6; front.position.y = (front.userData.y0 ??= front.position.y) + drop * 1.6;
        front.rotation.x = -1.7 * (1 - ease.back(span(t, helT + 0.85, helT + 1.15)));
        hv.updatePlanes();
        if (t >= helT + 1.2) { const h = hv; h.finish(); this.halves = this.halves.filter((x) => x !== h); }
      });
    }
    this.at(helT + 0.7, () => sfx.clunk(0.8));
    this.at(helT + 1.15, () => { this.lock(this.world('head', new THREE.Vector3(0, 0.12, 0.12)), 'HELMET: SEALED', true); sfx.sting(); sfx.speak('c_helmet', true); });
    this.slowmo(helT + 1.0, helT + 1.35, 0.25);
    // visor flickers on
    const visorCol = s.mats.visor.color.clone();
    this.track((t) => {
      if (t < helT + 0.8) { s.mats.visor.color.setScalar(0.08); return; }
      const u = span(t, helT + 1.3, helT + 1.9);
      const flick = u <= 0 ? 0.08 : u >= 1 ? 1 : (Math.sin(t * 90) > 0.2 ? 1 : 0.15);
      s.mats.visor.color.copy(visorCol).multiplyScalar(flick);
    });
    this.at(helT + 1.35, () => sfx.blip(1400, 0.08));
    this.shot(T, T + 2.4, V(0.45, 1.78, 1.25), V(0.18, 1.72, 0.92), V(0, 1.72, 0), V(0, 1.7, 0), 38);
    T = 14.2;

    // ---------------- B7: inside the helmet - HUD boots up (14.2 - 17.4)
    const hudT = T;
    const wname = lo.weapon === 'none' ? 'WRIST BLASTERS . READY' : optionOf('weapon', lo.weapon).name.toUpperCase() + ' . READY';
    const gname = lo.gadget === 'none' ? 'NO GADGET FITTED' : optionOf('gadget', lo.gadget).name.toUpperCase() + ' . ONLINE';
    const lines = ['SKYFORGE OS 7.0', 'ARMOUR PLATES ........ LOCKED', 'THRUSTERS ............ ONLINE', wname, gname, 'POWER CORE ........... 100%', 'ALL SYSTEMS ONLINE'];
    this.at(hudT, () => {
      s.joints.head.visible = false;
      this.hudEl.innerHTML = `<div class="ring"></div><div class="ring r2"></div><div class="lines"></div><div class="welcome">WELCOME, ${this.opts.player.toUpperCase()}</div><div class="hbar l"><i></i></div><div class="hbar r"><i></i></div>`;
      this.hudEl.classList.add('on');
      sfx.blip(900, 0.1);
      sfx.speak('c_os', true);
      // Rivet pops into view and waves
      ws.helperObj.position.set(0.9 * S, 1.65 * S, 3.4 * S);
    });
    lines.forEach((ln, i) => this.at(hudT + 0.25 + i * 0.28, () => {
      const d = document.createElement('div'); d.textContent = ln; (this.hudEl.querySelector('.lines') as HTMLElement).appendChild(d);
      sfx.blip(1600 + i * 60, 0.05);
    }));
    this.at(hudT + 2.3, () => { this.hudEl.classList.add('ok'); sfx.chime([784, 1175, 1568], 0.07, 0.15); });
    this.at(hudT + 3.2, () => { this.hudEl.classList.remove('on', 'ok'); s.joints.head.visible = true; });
    this.track((t) => {
      if (t < hudT || t > hudT + 3.2) return;
      const head = s.joints.head;
      const p = head.localToWorld(new THREE.Vector3(0, 0.06, 0.06));
      this.camPos.copy(p); this.camLook.copy(p).add(new THREE.Vector3(0.08 * Math.sin(t * 0.8), -0.02, 3));
      ws.helperObj.lookAt(this.camPos); ws.salute(Math.max(0, Math.sin((t - hudT) * 6)) * 0.5);
    });
    T = 17.4;

    // ---------------- B8: systems test (17.4 - 20.6)
    const sysT = T;
    const aimYaw = Math.atan2(ws.target.position.x, ws.target.position.z);
    const hasW = lo.weapon !== 'none';
    this.at(sysT, () => { ws.helperObj.position.set(1.2 * S, 2.4 * S, -1.4 * S); ws.salute(0); this.caption('SYSTEMS TEST'); sfx.speak('c_systest', true); });
    this.track((t) => {
      if (t < sysT || t > sysT + 3.3) return;
      const turn = ease.inOut(span(t, sysT + 0.1, sysT + 0.6)) * (1 - ease.inOut(span(t, sysT + 1.9, sysT + 2.3)));
      s.root.rotation.y = aimYaw * turn * (hasW ? 1 : 0);
      if (hasW && t > sysT + 0.4 && t < sysT + 1.9) s.setPose('aim');
      else if (t > sysT + 1.9 && t < sysT + 3.1) s.setPose(lo.pack === 'wings' ? 'wings' : 'hover');
      else s.setPose('stand');
      // thruster test burn
      const burn = span(t, sysT + 2.0, sysT + 2.2) * (1 - span(t, sysT + 2.9, sysT + 3.2));
      s.setFlames(burn, burn > 0.6, t);
      s.root.position.y = this.rootBase.y + burn * 0.35 * S + Math.sin(t * 9) * 0.01 * burn;
      if (burn > 0.2 && Math.random() < 0.9) this.dust.emit(V((Math.random() - 0.5) * 0.5, 0.02, (Math.random() - 0.5) * 0.5), new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 0.6, (Math.random() - 0.5) * 6).multiplyScalar(S), 0.8, new THREE.Color('#a9b1c2'), 0.22 * S, 2, -0.5);
    });
    if (hasW) {
      // deploy: weapon unfolds with a click-clack, then three test shots
      for (const o of this.parts('weapon')) this.track((t) => {
        if (t < sysT + 0.4 || t > sysT + 0.9) return;
        const u = ease.back(span(t, sysT + 0.45, sysT + 0.8));
        o.scale.set(1, 1, 0.35 + 0.65 * u);
      });
      this.at(sysT + 0.45, () => { sfx.servo(0.3, true); sfx.clunk(1.3); });
      [0.95, 1.25, 1.55].forEach((dt, i) => this.at(sysT + dt, () => this.testShot(i === 2)));
    }
    this.at(sysT + 2.0, () => { sfx.launchRoar(0.5); this.shake = 0.35; this.caption(lo.pack === 'wings' ? 'WINGS: OPEN . THRUSTERS: GO' : 'THRUSTERS: GO'); sfx.speak(lo.pack === 'wings' ? 'c_wings' : 'c_thrust', true); if (lo.pack === 'wings') sfx.whoosh(); });
    { // frame both the suit and the target: camera on the far side of the line between them
      const mid = ws.target.position.clone().multiplyScalar(0.5).setY(1.25 * S);
      const d = ws.target.position.clone().setY(0).normalize(), perp = new THREE.Vector3(-d.z, 0, d.x);
      if (perp.z < 0) perp.negate();
      const far = 5.6 * (S > 1 ? 1.2 : 1);
      const c0 = mid.clone().addScaledVector(perp, far).setY(1.9 * S), c1 = mid.clone().addScaledVector(perp, far - 0.5).setY(1.8 * S);
      this.shot(T, T + 3.2, c0, c1, mid.clone().add(new THREE.Vector3(-0.5, 0, 0.2)), mid.clone().add(new THREE.Vector3(-0.2, 0, 0.1)), 58);
    }
    T = 20.6;

    // ---------------- B9: launch (20.6 - end)
    const lT = T;
    const doorAim = new THREE.Vector3(4, 0, -8);
    const launchYaw = Math.atan2(doorAim.x, doorAim.z);
    this.at(lT, () => { sfx.alarm(4); sfx.rumble(2.2); this.caption('LAUNCH SEQUENCE'); });
    this.at(lT + 0.25, () => sfx.door());
    this.at(lT + 0.55, () => sfx.speak('r_luck'));
    this.track((t) => {
      if (t < lT) return;
      const open = ease.inOut(span(t, lT + 0.2, lT + 2.4));
      ws.doorOpen = open;
      ws.sunIn.intensity = open * 3.5;
      L.hemi.intensity = L.base[0] * (0.25 + open * 0.8);
      ws.beacons.forEach((b, i) => {
        const on = t < lT + 3.6 ? 1 : 0;
        b.cone.rotation.y = t * 7 + i * Math.PI; (b.cone.material as THREE.MeshBasicMaterial).opacity = 0.35 * on;
        b.light.intensity = 30 * on; b.light.target.position.set(Math.cos(t * 7 + i * Math.PI) * 4, -1, Math.sin(t * 7 + i * Math.PI) * 4);
      });
      ws.spots.forEach((sp) => { sp.light.intensity = 10 * (1 - open * 0.5); (sp.cone.material as THREE.ShaderMaterial).uniforms.k.value = 1 - open * 0.6; });
    });
    // Rivet salutes
    this.at(lT + 0.4, () => {
      ws.helperObj.position.set(-2.0, 2.1, 1.6);
      this.bubble(`GO GO GO, ${this.opts.player.toUpperCase()}!`);
    });
    this.track((t) => {
      if (t < lT + 0.4 || t > lT + 3.6) return;
      ws.salute(ease.out(span(t, lT + 0.5, lT + 0.9)));
      ws.helperObj.lookAt(this.camPos);
      this.placeBubble();
    });
    this.at(lT + 3.6, () => this.bubbleEl.classList.remove('on'));
    // the suit turns to face the door and crouches
    this.track((t) => {
      if (t < lT + 0.6 || t >= this.launchT0) return;
      const u = ease.inOut(span(t, lT + 0.6, lT + 1.6));
      s.root.rotation.y = launchYaw * u;
      if (t > lT + 1.8) { s.setPose('crouch'); s.root.position.y = this.rootBase.y - 0.22 * S * ease.out(span(t, lT + 1.8, lT + 2.3)); }
    });
    // countdown
    ['3', '2', '1'].forEach((n, i) => this.at(lT + 1.5 + i * 0.7, () => { this.count(n); sfx.countBeep(false); sfx.speak('c_' + n, true); }));
    this.launchT0 = lT + 3.6;
    this.at(this.launchT0, () => {
      this.count('LAUNCH!'); sfx.countBeep(true); sfx.speak('c_launch', true); sfx.launchRoar(this.heavy ? 1.3 : 1); this.shake = this.heavy ? 1.4 : 0.9;
      this.dust.burst(V(0, 0, 0), this.heavy ? 140 : 90, 6 * S, new THREE.Color('#aab2c4'), 0.35 * S, 1.2, -0.3);
      const p0 = s.root.position.clone();
      this.launchCurve = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3(1.6, 2.2, -3.2), new THREE.Vector3(4, 3.4, -8.6), new THREE.Vector3(4, 4.6, -24), new THREE.Vector3(4, 7, -70)]);
      s.setPose('fly');
    });
    this.track((t, cdt) => {
      if (!this.launchCurve || t < this.launchT0) return;
      const dt = t - this.launchT0;
      const acc = this.heavy ? 0.075 : 0.11;
      const u = Math.min(1, acc * dt * dt + 0.02 * dt);
      const p = this.launchCurve.getPointAt(u), tan = this.launchCurve.getTangentAt(Math.min(0.999, u + 0.01));
      s.root.position.copy(p);
      const yaw = Math.atan2(tan.x, tan.z);
      const pitch = Math.min(1.35, dt * 2.2);
      s.root.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      s.setFlames(1, true, t);
      if (Math.random() < 0.8) for (const f of s.flames) { const w = f.getWorldPosition(new THREE.Vector3()); this.fx.emit(w, new THREE.Vector3(), 0.5, new THREE.Color('#7ff6ff'), 0.12 * S, 0, 0); }
      if (this.heavy && dt < 0.6) this.ws.sparksAt(p.clone().setY(0.3));
      // chase camera
      const back = tan.clone().multiplyScalar(-3.4 * S).add(new THREE.Vector3(0, 1.1 * S, 0));
      const want = p.clone().add(back);
      this.camPos.lerp(want, 1 - Math.exp(-cdt * 7));
      this.camLook.lerp(p.clone().add(tan.clone().multiplyScalar(2)), 1 - Math.exp(-cdt * 12));
      this.whiteEl.style.opacity = String(span(t, this.launchT0 + 1.2, this.launchT0 + 2.0));
    });
    this.track((t) => { if (t >= this.launchT0 + 2.05 && !this.finished) this.finish(); });
    // camera before lift-off: over the suit's shoulder toward the opening doors, Rivet saluting at the side
    const W3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    this.shot(lT, this.launchT0, W3(-2.2, 2.0, 4.4), W3(-1.7, 1.7, 3.4), W3(3.0, 2.4, -8), W3(2.4, 1.6, -6), 52);
  }

  private spotK = 0;

  /** a camera move between two positions over [a, b] */
  private shot(a: number, b: number, p0: THREE.Vector3, p1: THREE.Vector3, l0: THREE.Vector3, l1: THREE.Vector3, fov: number) {
    this.track((t) => {
      if (t < a || t >= b) return;
      const u = ease.inOut(span(t, a, b));
      this.camPos.lerpVectors(p0, p1, u); this.camLook.lerpVectors(l0, l1, u);
      if (this.ws.camera.fov !== fov) { this.ws.camera.fov = fov; this.ws.camera.updateProjectionMatrix(); }
    });
  }

  /** split the slot's pieces into halves that swing shut over [t0, t0+dur] */
  private wrap(slot: SlotId, t0: number, dur: number, mode: 'x' | 'z', label: string, big: boolean, stagger = 0) {
    const list = this.parts(slot);
    list.forEach((o, i) => {
      let hv: Halves | null = null;
      const a = t0 + i * stagger;
      this.track((t) => {
        if (t < a - 0.25) { o.visible = false; return; }
        if (!hv && !o.userData.wrapped) { o.position.copy(o.userData.rest); o.visible = true; hv = new Halves(o, mode); this.halves.push(hv); }
        if (!hv) return;
        const u = ease.back(span(t, a, a + dur));
        hv.hinges.forEach((h) => { h.rotation.y = h.userData.side * 1.45 * (1 - u); h.scale.setScalar(1 + (1 - u) * 0.12); });
        hv.updatePlanes();
        if (t >= a + dur + 0.02) { hv.finish(); this.halves = this.halves.filter((x) => x !== hv); hv = null; o.userData.wrapped = true; }
      });
      this.at(a + dur, () => { if (i === 0) this.lock(o.getWorldPosition(new THREE.Vector3()), label, big); else if (i % 2 === 0) sfx.clunk(1.1); });
      this.at(a, () => { if (i === 0) sfx.servo(0.35, true); });
    });
  }

  private buildEnergy() {
    const s = this.suit;
    const rest = (j: string) => s.joints[j].userData.rest as THREE.Vector3 | undefined;
    void rest;
    const J = (name: string) => s.joints[name];
    // joint rest positions in suit space: walk up the parent chain of positions
    const restPos = (name: string) => { const v = new THREE.Vector3(); let o: THREE.Object3D | null = J(name); while (o && o !== s.root) { v.add(o.position); o = o.parent; } return v; };
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { u: this.energyU, scale: { value: innerHeight * 0.9 } },
      vertexShader: `attribute float ord; uniform float u; uniform float scale; varying float vA; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); float d = u - ord; vA = d < 0.0 ? 0.0 : (d < 0.08 ? 1.0 : 0.55); float sz = d < 0.0 ? 0.0 : (d < 0.06 ? 0.055 : 0.026); gl_PointSize = sz * scale / max(0.3, -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d); if (r > 0.25 || vA <= 0.0) discard; gl_FragColor = vec4(mix(vec3(0.25,0.95,1.0), vec3(1.0), vA > 0.9 ? 0.7 : 0.0), vA * (1.0 - r * 3.5)); }`,
    });
    for (const path of energyPaths()) {
      const byJoint = new Map<string, { p: number[]; o: number[] }>();
      let total = 0; const lens: number[] = [];
      for (let i = 1; i < path.pts.length; i++) { const l = new THREE.Vector3(...path.pts[i]).distanceTo(new THREE.Vector3(...path.pts[i - 1])); lens.push(l); total += l; }
      let acc = 0;
      for (let i = 1; i < path.pts.length; i++) {
        const a = new THREE.Vector3(...path.pts[i - 1]), b = new THREE.Vector3(...path.pts[i]);
        const joint = path.joints[i];
        const n = Math.max(2, Math.round(lens[i - 1] / 0.006));
        if (!byJoint.has(joint)) byJoint.set(joint, { p: [], o: [] });
        const e = byJoint.get(joint)!;
        const jp = restPos(joint);
        for (let k = 0; k < n; k++) {
          const f = k / n; const v = a.clone().lerp(b, f).sub(jp);
          e.p.push(v.x, v.y, v.z); e.o.push((acc + lens[i - 1] * f) / total);
        }
        acc += lens[i - 1];
      }
      for (const [joint, e] of byJoint) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(e.p, 3));
        g.setAttribute('ord', new THREE.Float32BufferAttribute(e.o, 1));
        const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 20;
        J(joint).add(pts); this.energy.push(pts);
      }
    }
  }

  private testShot(last: boolean) {
    const s = this.suit, ws = this.ws;
    const from = s.muzzleObj.getWorldPosition(new THREE.Vector3());
    const to = ws.target.position.clone().add(new THREE.Vector3(0, 1.55, 0)).add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, 0));
    const len = from.distanceTo(to);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * this.S, 0.05 * this.S, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: this.lo.weapon === 'laser' ? '#7ff6ff' : '#ffb347', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.copy(from).lerp(to, 0.5); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    ws.scene.add(beam);
    setTimeout(() => beam.removeFromParent(), 110);
    sfx.zap();
    this.fx.burst(to, 30, 4, new THREE.Color(this.lo.weapon === 'laser' ? '#9ffaff' : '#ffb347'), 0.09, 0.5, 4);
    this.fx.burst(from, 10, 1.5, new THREE.Color('#ffffff'), 0.06, 0.2, 0);
    ws.target.rotation.z = (Math.random() - 0.5) * 0.3;
    comicWordAt(last ? 'BULLSEYE!' : 'ZAP!', to.clone().add(new THREE.Vector3(0, 0.95, 0)), ws.camera, { size: last ? 40 : 34, fill: last ? '#ffd23a' : '#7ff6ff' });
  }

  private layoutPanels() {
    const W = innerWidth, H = innerHeight, S = this.S;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x * S, y * S + 0.3, z * S);
    const pw = Math.min(W * 0.3, H * 0.62), ph = pw * 1.15;
    const gap = Math.max(10, W * 0.02);
    const x0 = (W - pw * 3 - gap * 2) / 2;
    const wLabel = this.lo.weapon !== 'none' ? 'WEAPON: ARMED' : 'BLASTERS: READY';
    const gLabel = this.lo.gadget !== 'none' ? 'GADGET: ONLINE' : 'BOOTS: PRIMED';
    const defs: [THREE.Vector3, THREE.Vector3, string][] = [
      [V(0.9, 1.75, -1.7), V(0, 1.35, -0.15), 'PACK: LOCKED'],
      this.lo.weapon !== 'none' ? [V(-1.35, 1.35, 1.0), V(-0.33, 1.12, 0.1), wLabel] : [V(-0.9, 1.0, 1.1), V(-0.33, 1.0, 0.05), wLabel],
      this.lo.gadget !== 'none' ? [V(-1.0, 1.6, -1.5), V(0, 1.3, -0.1), gLabel] : [V(0.9, 0.7, 1.4), V(0, 0.25, 0), gLabel],
    ];
    this.panels = defs.map(([pos, look, cap], i) => {
      const y = (H - ph) / 2 + (i === 1 ? -H * 0.04 : H * 0.03);
      const cam = new THREE.PerspectiveCamera(38, pw / ph, 0.05, 60);
      return { cam, rect: [x0 + i * (pw + gap), y, pw, ph] as [number, number, number, number], pos, look, cap };
    });
    // halftone backdrop with holes where the panels are, plus frames and captions
    let holes = '';
    for (const p of this.panels) { const [x, y, w, h] = p.rect; holes += `M${x},${y}h${w}v${h}h${-w}z`; }
    const frames = this.panels.map((p, i) => { const [x, y, w, h] = p.rect; return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#14161c" stroke-width="6"/><g transform="translate(${x + 8},${y + h - 40}) rotate(${i === 1 ? 2 : -2})"><rect width="${Math.min(w - 16, 15 * p.cap.length + 20)}" height="30" fill="#ffd23a" stroke="#14161c" stroke-width="3"/><text x="10" y="22" font-family="Bangers, Impact, sans-serif" font-size="21" letter-spacing="1" fill="#14161c">${p.cap}</text></g>`; }).join('');
    this.panelsEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.panelsEl.innerHTML = `<defs><pattern id="ht" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#c81818"/><circle cx="5" cy="5" r="2.6" fill="#ff4a2a"/></pattern></defs><path d="M0,0H${W}V${H}H0Z ${holes}" fill="url(#ht)" fill-rule="evenodd"/>${frames}`;
  }

  private bubble(text: string) { this.bubbleEl.innerHTML = `<b>RIVET</b>${text}`; this.bubbleEl.classList.add('on'); this.placeBubble(); }
  private placeBubble() {
    const p = this.ws.helperObj.position.clone().add(new THREE.Vector3(0, 0.45, 0)).project(this.ws.camera);
    this.bubbleEl.style.left = Math.max(120, Math.min(innerWidth - 140, (p.x * 0.5 + 0.5) * innerWidth)) + 'px';
    this.bubbleEl.style.top = Math.max(80, (-p.y * 0.5 + 0.5) * innerHeight) + 'px';
  }
  private count(n: string) {
    const c = this.countEl; c.textContent = n; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
  }

  /** advance by real dt; returns the cinematic dt (slow motion applied) */
  update(dt: number) {
    if (this.done) return 0;
    let k = 1;
    for (const [a, b, f] of this.slow) if (this.t >= a && this.t <= b) k = Math.min(k, f);
    const cdt = dt * k;
    this.t += cdt;
    for (const e of this.evs) if (!e.done && this.t >= e.at) { e.done = true; e.fn(); }
    this.ws.update(cdt);
    for (const tr of this.tracks) tr(this.t, cdt);
    for (const h of this.halves) h.updatePlanes();
    this.fx.update(cdt); this.dust.update(cdt);
    // camera + shake
    const cam = this.ws.camera;
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.8);
      const a = this.shake * 0.05 * this.S;
      cam.position.add(new THREE.Vector3((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a));
      cam.rotateZ((Math.random() - 0.5) * this.shake * 0.02);
    }
    return cdt;
  }

  /** draw: main view, plus the comic panels when they are up */
  render(renderer: THREE.WebGLRenderer, renderMain: (scene: THREE.Scene, cam: THREE.Camera) => void) {
    const ws = this.ws;
    renderMain(ws.scene, ws.camera);
    if (!this.panelsOn) return;
    const H = innerHeight;
    renderer.setScissorTest(true);
    for (const p of this.panels) {
      const [x, y, w, h] = p.rect;
      const sway = Math.sin(this.t * 1.5) * 0.08 * this.S;
      p.cam.position.copy(p.pos).add(new THREE.Vector3(sway, 0, 0)); p.cam.lookAt(p.look);
      renderer.setScissor(x, H - y - h, w, h); renderer.setViewport(x, H - y - h, w, h);
      renderer.render(ws.scene, p.cam);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  }

  skip() {
    if (this.finished) return;
    sfx.hush();
    this.whiteEl.style.transition = 'opacity .25s'; this.whiteEl.style.opacity = '1';
    sfx.whoosh();
    setTimeout(() => this.finish(), 260);
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    this.opts.onFinish();
  }

  /** put the hangar back the way it was */
  dispose() {
    const ws = this.ws, s = this.suit, L = ws.lights;
    this.done = true;
    for (const h of this.halves) h.finish();
    this.halves = [];
    this.energy.forEach((p) => { p.removeFromParent(); p.geometry.dispose(); });
    this.coreGlow.removeFromParent(); this.coreLight.removeFromParent();
    ws.scene.remove(this.fx.points, this.dust.points);
    ws.spots.forEach((sp) => { sp.light.intensity = 0; sp.cone.visible = false; });
    ws.beacons.forEach((b) => { b.light.intensity = 0; (b.cone.material as THREE.MeshBasicMaterial).opacity = 0; });
    ws.hatch.forEach((h) => { h.position.x = 0; h.position.y = 0.295; });
    ws.pitGlow.opacity = 0; ws.pitLight.intensity = 0;
    L.hemi.intensity = L.base[0]; L.key.intensity = L.base[1]; L.rim.intensity = L.base[2];
    L.ceil.forEach((m) => (m.material as THREE.MeshBasicMaterial).color.setScalar(1));
    ws.sunIn.intensity = 0; ws.doorOpen = 1;
    ws.cinematic = false; ws.helperFree = true; ws.salute(0);
    for (const m of [s.mats.primary, s.mats.secondary, s.mats.accent, s.mats.dark]) m.emissive.setScalar(0);
    s.mats.outline.uniforms.color.value.set('#14161c');
    s.setPaint(this.lo.paint);
    s.joints.head.visible = true;
    s.root.position.copy(this.rootBase); s.root.rotation.set(0, 0, 0);
    s.setFlames(0, false, 0);
    s.setPose('stand');
    for (const o of this.parts('weapon')) o.scale.set(1, 1, 1);
    for (const k of Object.keys(this.lo) as SlotId[]) if (k !== 'paint') for (const o of s.getParts(k)) { o.visible = true; if (o.userData.rest) o.position.copy(o.userData.rest); }
    this.dom.remove();
  }
}
