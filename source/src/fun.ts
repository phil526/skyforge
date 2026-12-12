// Version 16 flying fun, running alongside every mission:
//  hidden stars, stunt score with combos, the challenge board, coloured sky trails, the race ghost,
//  boost gates and wind lifts, big sea splashes. (Deliveries live in missions.ts, photo mode and
//  levels in main.ts.)
import * as THREE from 'three';
import type { Pilot } from './flight';
import type { MissionId } from './missions';
import { World, terrainHeight, ISLES, CANYON_C, canyonPoint } from './world';
import { inCityArea, cityDist, CITY_Y } from './city';
import { sfx } from './audio';
import { Suit } from './suit';
import { Loadout } from './parts';
import { profile, saveProfile, CHALLENGES, TRAILS } from './profile';

export interface FunHooks {
  /** a stunt landed: its name, points (after the combo), combo multiplier, flight total */
  stunt(name: string, pts: number, mult: number, total: number): void;
  /** a big moment worth a banner: star found, challenge done */
  toast(title: string, line: string, sub: string): void;
  /** XP earned (main adds it to the profile and shows level-ups) */
  xp(n: number): void;
}

const UP = new THREE.Vector3(0, 1, 0);

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The 100 hidden stars. Always the same spots, so each one keeps its number. */
export function starSpots(world: World): THREE.Vector3[] {
  const r = rng(2026);
  const out: THREE.Vector3[] = [];
  const blocked = (p: THREE.Vector3) => world.boxes.some((b) => p.x > b.min.x - 4 && p.x < b.max.x + 4 && p.z > b.min.z - 4 && p.z < b.max.z + 4 && p.y > b.min.y - 4 && p.y < b.max.y + 4);
  const add = (p: THREE.Vector3) => {
    const g = Math.max(0, terrainHeight(p.x, p.z));
    if (p.y < g + 2.5) p.y = g + 2.5 + r() * 3;
    if (blocked(p) || out.some((q) => q.distanceTo(p) < 25)) return false;
    out.push(p); return true;
  };
  const fill = (n: number, make: () => THREE.Vector3) => { let k = 0, tries = 0; while (k < n && tries++ < n * 40) if (add(make())) k++; };
  // islands: low over the hills, beaches and slopes
  const isles = ISLES.filter((i) => !(Math.abs(i.x - 380) < 40 && i.r > 190));
  fill(30, () => { const i = isles[Math.floor(r() * isles.length)]; const a = r() * Math.PI * 2, d = Math.sqrt(r()) * i.r * 0.75; const x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d; return new THREE.Vector3(x, Math.max(0, terrainHeight(x, z)) + 3 + r() * 7, z); });
  // the city: on rooftops and down in the streets between the towers
  const roofs = world.rooftops;
  fill(12, () => roofs[Math.floor(r() * roofs.length)].clone().add(new THREE.Vector3(0, 3.5, 0)));
  fill(10, () => { const c = r() < 0.6 ? world.city : world.plaza; return new THREE.Vector3(c.x + (r() - 0.5) * 260, CITY_Y + 4 + r() * 5, c.z + (r() - 0.5) * 260); });
  // low over the sea (for skimmers)
  fill(15, () => { let x = 0, z = 0; for (let k = 0; k < 20; k++) { x = (r() - 0.5) * 1500; z = (r() - 0.5) * 1500; if (terrainHeight(x, z) < -2) break; } return new THREE.Vector3(x, 3 + r() * 3, z); });
  // high in the sky and above the clouds
  fill(13, () => new THREE.Vector3((r() - 0.5) * 1200, 130 + r() * 220, (r() - 0.5) * 1200));
  // special spots
  const b = world.bridge;
  for (const t of [0.3, 0.5, 0.7]) add(b.a.clone().lerp(b.b, t).setY(Math.max(4, b.deckY - 6)));
  add(world.lighthouse.clone().add(new THREE.Vector3(0, 30, 0)));
  add(world.peak.clone().add(new THREE.Vector3(0, 10, 0)));
  for (const t of [0.15, 0.35, 0.55, 0.75, 0.9]) { const c = canyonPoint(t); add(new THREE.Vector3(c.x, Math.max(0, terrainHeight(c.x, c.y)) + 6, c.y)); }
  add(new THREE.Vector3(30, 45, -560));
  // top up to exactly 100 with more island spots
  fill(100 - out.length, () => { const i = isles[Math.floor(r() * isles.length)]; const a = r() * Math.PI * 2, d = Math.sqrt(r()) * i.r * 0.85; const x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d; return new THREE.Vector3(x, Math.max(0, terrainHeight(x, z)) + 4 + r() * 10, z); });
  return out.slice(0, 100);
}

function starGeometry() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 0.55 : 1.3; if (i) s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.12, bevelSegments: 1 });
  g.center();
  return g;
}

/** A long soft smoke trail with a colour per point (rainbow, sparkle). */
class SkyTrail {
  mesh: THREE.Mesh;
  private pts: { p: THREE.Vector3; t: number; c: THREE.Color }[] = [];
  private pos: Float32Array; private col: Float32Array;
  constructor(private N: number, private width: number, private life: number) {
    this.pos = new Float32Array(N * 6); this.col = new Float32Array(N * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  push(p: THREE.Vector3, now: number, c: THREE.Color) {
    this.pts.unshift({ p: p.clone(), t: now, c: c.clone() });
    if (this.pts.length > this.N) this.pts.pop();
  }
  update(now: number, cam: THREE.Camera, sparkle: boolean) {
    while (this.pts.length && now - this.pts[this.pts.length - 1].t > this.life) this.pts.pop();
    const n = this.pts.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    const d = new THREE.Vector3(), v = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < this.N; i++) {
      const k = Math.min(i, n - 1), pt = this.pts[k];
      d.copy(this.pts[Math.max(0, k - 1)].p).sub(this.pts[Math.min(n - 1, k + 1)].p);
      v.copy(cam.position).sub(pt.p);
      side.crossVectors(d, v).normalize();
      const age = Math.min(1, (now - pt.t) / this.life);
      const w = this.width * (0.5 + age * 2.2);
      const o = i * 6;
      this.pos[o] = pt.p.x + side.x * w; this.pos[o + 1] = pt.p.y + side.y * w; this.pos[o + 2] = pt.p.z + side.z * w;
      this.pos[o + 3] = pt.p.x - side.x * w; this.pos[o + 4] = pt.p.y - side.y * w; this.pos[o + 5] = pt.p.z - side.z * w;
      let a = i < n ? (1 - age) * (1 - age) * Math.min(1, i / 2) * 0.85 : 0;
      if (sparkle) a *= 0.55 + 0.45 * Math.sin(now * 23 + i * 2.1);
      const q = i * 8;
      this.col[q] = this.col[q + 4] = pt.c.r; this.col[q + 1] = this.col[q + 5] = pt.c.g; this.col[q + 2] = this.col[q + 6] = pt.c.b; this.col[q + 3] = this.col[q + 7] = a;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
  clear() { this.pts.length = 0; this.mesh.visible = false; }
}

/** recorded best race: 10 samples a second of position + orientation */
interface Ghost { t: number; lo: Loadout; sc: number; d: number[] }
const GHOST_KEY = 'skyforge.ghost';
function loadGhost(): Ghost | null { try { const v = localStorage.getItem(GHOST_KEY); return v ? JSON.parse(v) : null; } catch { return null; } }

interface Gate { g: THREE.Group; n: THREE.Vector3; side: number; cd: number }
interface Lift { c: THREE.Vector3; r: number; top: number; inside: boolean; mesh: THREE.Mesh }

export class Fun {
  group = new THREE.Group();
  private t = 0;
  // stars
  private spots: THREE.Vector3[];
  private starMesh: THREE.InstancedMesh;
  private starGlow: THREE.Points;
  private got: Set<number>;
  private twinkleCd = 0;
  // stunts
  total = 0;
  private mult = 1; private lastStuntT = -99;
  private rolls = 0; private boomed = false;
  private skimT = 0; private lowT = 0; private canyonT = 0;
  private yawAcc = 0; private yawWin: { t: number; d: number }[] = []; private lastYaw = 0;
  private yHist: { t: number; y: number }[] = [];
  private nearCd = new Map<number, number>();
  private bridgeCd = 0; private splashCd = 0; private prevY = 0; private vyPrev = 0;
  // trails
  private trails: SkyTrail[] = [];
  private trailPushT = 0;
  trailId = 'off';
  // ghost
  private ghost: Ghost | null = null;
  private ghostSuit: Suit | null = null;
  private rec: number[] = []; private recT = 0;
  // gates and lifts
  private gates: Gate[] = [];
  private lifts: Lift[] = [];
  private liftPts: THREE.Points | null = null;
  private liftPos: Float32Array | null = null;
  private liftU = { uTime: { value: 0 } };
  balloonsPopped = 0;
  private tallest: { x0: number; x1: number; z0: number; z1: number; y: number } | null = null;

  constructor(private pilot: Pilot, private world: World, private scene: THREE.Scene, private missionId: MissionId, private hooks: FunHooks, trail: string, private missionTime: () => { t: number; started: boolean }) {
    scene.add(this.group);
    this.got = new Set(profile.stars);
    // ---- stars
    this.spots = starSpots(world);
    this.starMesh = new THREE.InstancedMesh(starGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd84a').multiplyScalar(1.35) }), this.spots.length);
    this.starMesh.frustumCulled = false;
    this.group.add(this.starMesh);
    const gp = new Float32Array(this.spots.length * 3);
    this.spots.forEach((p, i) => gp.set([p.x, p.y, p.z], i * 3));
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    this.starGlow = new THREE.Points(gg, new THREE.PointsMaterial({ color: '#fff1a0', size: 7, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, map: glowTex() }));
    this.starGlow.frustumCulled = false;
    this.group.add(this.starGlow);
    this.layoutStars();
    // ---- trails from both boots
    this.trailId = trail;
    for (let i = 0; i < 2; i++) { const tr = new SkyTrail(80, 0.35 * pilot.scale, 4.2); this.trails.push(tr); this.group.add(tr.mesh); }
    // ---- the tallest city tower (for the challenge)
    for (const b of world.boxes) {
      if (cityDist((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2) > 100) continue;
      if (!this.tallest || b.max.y > this.tallest.y) this.tallest = { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y: b.max.y };
    }
    // ---- boost gates (Free Flight) and wind lifts (everywhere)
    if (missionId === 'free') this.buildGates();
    this.buildLifts();
    // ---- race ghost
    if (missionId === 'race') {
      this.ghost = loadGhost();
      if (this.ghost && this.ghost.d.length > 14) {
        const s = new Suit(); s.setLoadout(this.ghost.lo); s.root.scale.setScalar(this.ghost.sc || 1); s.setPose('fly', 1000); s.update(0.5);
        const gm = new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
        s.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = gm; m.castShadow = false; } });
        for (const f of s.flames) f.visible = false;
        s.root.visible = false;
        const tag = makeTag('BEST ' + this.ghost.t.toFixed(1) + 's');
        tag.position.set(0, 2.6, 0); s.root.add(tag);
        this.group.add(s.root);
        this.ghostSuit = s;
      }
    }
    // balloons popped in Free Flight (for the challenge)
    const prev = pilot.onPop;
    pilot.onPop = (t) => { prev?.(t); if (missionId === 'free' && t.kind === 'balloon') { this.balloonsPopped++; if (this.balloonsPopped >= 10) this.challenge('balloons'); } };
    this.prevY = pilot.pos.y; this.lastYaw = pilot.yaw;
  }

  get starsFound() { return this.got.size; }

  private layoutStars() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const gp = this.starGlow.geometry.attributes.position as THREE.BufferAttribute;
    this.spots.forEach((p, i) => {
      const got = this.got.has(i);
      q.setFromAxisAngle(UP, this.t * 2 + i);
      s.setScalar(got ? 0 : 1.2 * (1 + 0.08 * Math.sin(this.t * 4 + i)));
      m.compose(p.clone().setY(p.y + Math.sin(this.t * 1.5 + i) * 0.5), q, s);
      this.starMesh.setMatrixAt(i, m);
      if (got) gp.setY(i, -9999);
    });
    this.starMesh.instanceMatrix.needsUpdate = true;
    gp.needsUpdate = true;
  }

  private buildGates() {
    const r = rng(77);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const R = 330 + r() * 160;
      const p = new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R);
      p.y = Math.max(28, Math.max(0, terrainHeight(p.x, p.z)) + 18) + r() * 20;
      if (this.world.boxes.some((b) => p.x > b.min.x - 12 && p.x < b.max.x + 12 && p.z > b.min.z - 12 && p.z < b.max.z + 12 && p.y < b.max.y + 12)) p.y += 60;
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.55, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(1.6) }));
      const outer = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.25, 6, 40), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      g.add(ring, outer);
      // chevrons pointing through
      for (let k = 0; k < 3; k++) {
        const ch = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.6, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color('#9ffaff').multiplyScalar(1.4), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
        ch.rotation.x = Math.PI / 2; ch.position.z = -2 + k * 2; g.add(ch);
      }
      g.position.copy(p);
      const tan = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      g.lookAt(p.clone().add(tan));
      this.group.add(g);
      this.gates.push({ g, n: tan, side: 0, cd: 0 });
    }
  }

  private buildLifts() {
    const spots = [
      new THREE.Vector3(-360, 0, -260), new THREE.Vector3(-300, 0, 300), new THREE.Vector3(CANYON_C.x - 60, 0, CANYON_C.z + 20),
      new THREE.Vector3(60, 0, -540), new THREE.Vector3(-90, 0, 60), new THREE.Vector3(300, 0, 350),
    ];
    const mat = new THREE.ShaderMaterial({
      uniforms: this.liftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vU;
        void main(){ float s = fract(vU.x * 3.0 + vU.y * 5.0 - uTime * 0.35); float band = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.12, 0.3, s));
          float fade = smoothstep(0.0, 0.08, vU.y) * (1.0 - smoothstep(0.6, 1.0, vU.y));
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * band * fade * 0.22, 1.0); }`,
    });
    const per = 40;
    this.liftPos = new Float32Array(spots.length * per * 3);
    spots.forEach((c, i) => {
      const g = Math.max(0, terrainHeight(c.x, c.z));
      c.y = g;
      const top = g + 230, r = 20;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.3, top - g, 24, 1, true), mat);
      m.position.set(c.x, (g + top) / 2, c.z);
      this.group.add(m);
      this.lifts.push({ c, r, top, inside: false, mesh: m });
      for (let k = 0; k < per; k++) { const o = (i * per + k) * 3; this.liftPos![o] = c.x; this.liftPos![o + 1] = g + Math.random() * 230; this.liftPos![o + 2] = c.z; }
    });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.liftPos, 3));
    this.liftPts = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#fff4d8', size: 1.6, transparent: true, opacity: 0.7, depthWrite: false, map: glowTex(), blending: THREE.AdditiveBlending }));
    this.liftPts.frustumCulled = false;
    this.group.add(this.liftPts);
  }

  /** score a stunt: combos multiply when stunts come within 4 seconds of each other */
  stunt(name: string, base: number) {
    this.mult = this.t - this.lastStuntT < 4 ? Math.min(5, this.mult + 1) : 1;
    this.lastStuntT = this.t;
    const pts = base * this.mult;
    this.total += pts;
    this.hooks.stunt(name, pts, this.mult, this.total);
    sfx.chime(this.mult > 1 ? [880, 1175, 1568].slice(0, Math.min(3, this.mult)) : [988, 1319], 0.05, 0.1);
    if (this.total >= 1000) this.challenge('stunt');
    if (this.total > profile.bestStunt) { profile.bestStunt = this.total; saveProfile(); }
  }

  challenge(id: string) {
    if (profile.ch.includes(id)) return;
    const c = CHALLENGES.find((x) => x.id === id);
    if (!c) return;
    profile.ch.push(id); saveProfile();
    sfx.chime([659, 880, 1175, 1568], 0.09, 0.16);
    this.hooks.toast('🏅 CHALLENGE DONE!', `${c.icon} ${c.name}`, `${profile.ch.length} of ${CHALLENGES.length} · +50 XP`);
    this.hooks.xp(50);
  }

  saveGhostIfBest(time: number, lo: Loadout, scale: number) {
    if (this.missionId !== 'race' || this.rec.length < 14) return false;
    if (this.ghost && this.ghost.t <= time) return false;
    try { localStorage.setItem(GHOST_KEY, JSON.stringify({ t: +time.toFixed(2), lo, sc: scale, d: this.rec } as Ghost)); } catch { return false; }
    return true;
  }

  update(dt: number, cam: THREE.Camera) {
    this.t += dt;
    const p = this.pilot, pos = p.pos, sc = p.scale;
    // ---- stars: spin, pick up, twinkle when close
    this.layoutStars();
    this.twinkleCd -= dt;
    let nearest = 1e9;
    for (let i = 0; i < this.spots.length; i++) {
      if (this.got.has(i)) continue;
      const d = this.spots[i].distanceTo(pos);
      nearest = Math.min(nearest, d);
      if (d < 4.5 * sc + 1.5) {
        this.got.add(i); profile.stars = [...this.got]; saveProfile();
        sfx.chime([1319, 1760, 2093], 0.05, 0.16);
        p.particles.burst(this.spots[i], 30, 14, new THREE.Color('#ffe066'), 1.2, 0.8);
        p.waves.spawn(this.spots[i].clone(), new THREE.Quaternion(), '#ffe066', 6, 0.5);
        p.word('STAR!', this.spots[i].clone().add(new THREE.Vector3(0, 2.5, 0)), { size: 40, fill: '#ffe066' }, true);
        this.hooks.toast('⭐ STAR FOUND!', `${this.got.size} of ${this.spots.length}`, '+10 XP');
        this.hooks.xp(10);
        if (this.got.size >= 10) this.challenge('stars10');
        if (this.got.size === 50) this.hooks.toast('🌈 RAINBOW TRAIL!', 'Unlocked in the Paint tab', '50 stars found');
        if (this.got.size === 100) this.hooks.toast('✨ SPARKLE TRAIL!', 'Every star found!', 'Unlocked in the Paint tab');
      }
    }
    if (nearest < 60 && this.twinkleCd <= 0) { this.twinkleCd = 0.4 + nearest / 30; sfx.chime([2093 + (60 - nearest) * 10], 0.01, 0.03); }

    // ---- stunts
    const flying = !p.landed && p.speed > 8;
    if (p.rolls > this.rolls) { this.rolls = p.rolls; this.stunt('BARREL ROLL', 100); }
    if (p.boomed && !this.boomed) {
      this.stunt('SONIC BOOM', 150);
      if (inCityArea(pos.x, pos.z) || cityDist(pos.x, pos.z) < 100) this.challenge('boomcity');
    }
    this.boomed = p.boomed;
    if (p.kmh >= 900) this.challenge('speed');
    // skim the sea
    const skimming = flying && p.overSea && p.altitude < 3 * sc && p.speed > 18;
    if (skimming) {
      this.skimT += dt;
      if (this.skimT >= 3) this.challenge('skim');
      // rooster tail of spray behind
      if (Math.random() < 0.8) {
        const back = p.forward().multiplyScalar(-2.5 * sc);
        p.particles.emit(new THREE.Vector3(pos.x + back.x, 0.4, pos.z + back.z), new THREE.Vector3((Math.random() - 0.5) * 5, 6 + Math.random() * 8 * p.speed01, (Math.random() - 0.5) * 5).addScaledVector(p.forward(), p.speed * 0.15), 0.9, new THREE.Color('#e8fbff'), 0.9 * sc, 0.6, 20);
      }
    } else if (this.skimT > 0) { if (this.skimT >= 1) this.stunt('SEA SKIM', Math.round(Math.min(8, this.skimT) * 50)); this.skimT = 0; }
    // low pass over land
    const low = flying && !p.overSea && p.altitude < 4.5 * sc && p.speed > 22;
    if (low) this.lowT += dt; else { if (this.lowT >= 1.5) this.stunt('LOW PASS', Math.round(Math.min(8, this.lowT) * 40)); this.lowT = 0; }
    // spin: a full turn within 4 seconds
    let dy = p.yaw - this.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.lastYaw = p.yaw;
    if (flying) { this.yawWin.push({ t: this.t, d: dy }); this.yawAcc += dy; }
    while (this.yawWin.length && this.t - this.yawWin[0].t > 4) this.yawAcc -= this.yawWin.shift()!.d;
    if (Math.abs(this.yawAcc) > Math.PI * 2) { this.stunt('SPIN', 120); this.yawWin = []; this.yawAcc = 0; }
    // power dive: drop 60 m in 3 seconds
    this.yHist.push({ t: this.t, y: pos.y });
    while (this.yHist.length && this.t - this.yHist[0].t > 3) this.yHist.shift();
    if (flying && this.yHist.length && this.yHist[0].y - pos.y > 60 * sc) { this.stunt('POWER DIVE', 100); this.yHist = []; }
    // near miss: rush past a tower close up
    if (flying && p.speed > 25) {
      const now = this.t;
      for (let i = 0; i < this.world.boxes.length; i++) {
        const b = this.world.boxes[i];
        if (pos.y > b.max.y + 2 || pos.y < b.min.y) continue;
        const dx = Math.max(b.min.x - pos.x, 0, pos.x - b.max.x), dz = Math.max(b.min.z - pos.z, 0, pos.z - b.max.z);
        const d = Math.hypot(dx, dz);
        if (d > 0.5 && d < 6 * sc && (this.nearCd.get(i) || 0) < now) { this.nearCd.set(i, now + 3); this.stunt('NEAR MISS', 120); break; }
      }
    }
    // under the bridge
    this.bridgeCd -= dt;
    const br = this.world.bridge;
    const ab = br.b.clone().sub(br.a).setY(0), L = ab.length(); ab.normalize();
    const rel = new THREE.Vector3(pos.x - br.a.x, 0, pos.z - br.a.z);
    const along = rel.dot(ab) / L, across = Math.abs(rel.x * ab.z - rel.z * ab.x);
    if (along > 0.08 && along < 0.92 && across < 9 && pos.y < br.deckY - 0.5 && !p.landed && this.bridgeCd <= 0) { this.bridgeCd = 5; this.stunt('UNDER THE BRIDGE', 200); this.challenge('bridge'); }
    // top of the tallest tower
    const tw = this.tallest;
    if (tw && pos.x > tw.x0 - 2 && pos.x < tw.x1 + 2 && pos.z > tw.z0 - 2 && pos.z < tw.z1 + 2 && pos.y > tw.y && pos.y < tw.y + 7 * sc) this.challenge('tower');
    // canyon run
    if (!p.landed && this.world.inCanyon(pos)) { this.canyonT += dt; if (this.canyonT >= 8) this.challenge('canyon'); } else this.canyonT = 0;
    // big splash: diving into the sea
    this.splashCd -= dt;
    const vy = (pos.y - this.prevY) / Math.max(dt, 1e-3); this.prevY = pos.y;
    if (p.overSea && p.altitude < 0.8 * sc && this.vyPrev < -9 && this.splashCd <= 0) {
      this.splashCd = 1.2;
      const w = pos.clone();
      p.wfx.splash(w, 2.6); p.wfx.sprayRing(w, 1.4);
      sfx.splash(1); sfx.boom();
      p.word('SPLASH!', w.clone().add(new THREE.Vector3(0, 6 * sc, 0)), { size: 58, fill: '#9ff8ff', burst: '#1f7bd8' }, true);
      this.stunt('BIG SPLASH', 150);
    }
    this.vyPrev = vy;

    // ---- trails
    const tr = TRAILS.find((x) => x.id === this.trailId);
    if (tr && tr.id !== 'off' && flying) {
      this.trailPushT -= dt;
      if (this.trailPushT <= 0) {
        this.trailPushT = 0.05;
        const c = new THREE.Color();
        if (tr.id === 'rainbow') c.setHSL((this.t * 0.25) % 1, 0.9, 0.6);
        else if (tr.id === 'sparkle') c.setHSL(0.5 + Math.sin(this.t * 3) * 0.08, 0.6, 0.85);
        else if (tr.id === 'glow') c.copy(p.suit.look.uGlowC.value).multiplyScalar(1 / 1.4);
        else c.set(tr.col);
        ['foot_L', 'foot_R'].forEach((j, i) => this.trails[i].push(p.suit.joints[j].getWorldPosition(new THREE.Vector3()), this.t, c));
      }
    }
    for (const t of this.trails) t.update(this.t, cam, this.trailId === 'sparkle');

    // ---- race ghost: record this run, replay the best one
    const mt = this.missionTime();
    if (this.missionId === 'race' && mt.started) {
      this.recT -= dt;
      if (this.recT <= 0 && this.rec.length < 7 * 1800) {
        this.recT += 0.1;
        const q = p.suit.root.quaternion, rp = p.suit.root.position;
        this.rec.push(+rp.x.toFixed(1), +rp.y.toFixed(1), +rp.z.toFixed(1), +q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3), +q.w.toFixed(3));
      }
    }
    if (this.ghostSuit && this.ghost) {
      const n = this.ghost.d.length / 7;
      const f = mt.t / 0.1, i = Math.floor(f);
      const s = this.ghostSuit;
      s.root.visible = mt.started && i < n - 1;
      if (s.root.visible) {
        const d = this.ghost.d, a = i * 7, b = a + 7, u = f - i;
        s.root.position.set(d[a] + (d[b] - d[a]) * u, d[a + 1] + (d[b + 1] - d[a + 1]) * u, d[a + 2] + (d[b + 2] - d[a + 2]) * u);
        s.root.quaternion.set(d[a + 3], d[a + 4], d[a + 5], d[a + 6]).slerp(new THREE.Quaternion(d[b + 3], d[b + 4], d[b + 5], d[b + 6]), u);
      }
    }

    // ---- boost gates
    for (const g of this.gates) {
      g.g.rotateZ(dt * 0.8);
      g.cd -= dt;
      const rel2 = pos.clone().sub(g.g.position);
      const side = Math.sign(rel2.dot(g.n));
      if (g.side && side !== g.side && rel2.length() < 8.5 && g.cd <= 0) {
        g.cd = 2;
        p.kick(22 * sc);
        sfx.whoosh(); sfx.chime([784, 1175, 1568], 0.04, 0.14);
        p.waves.spawn(g.g.position.clone(), g.g.quaternion, '#40f2ff', 12, 0.5);
        p.word('BOOST!', g.g.position.clone().add(new THREE.Vector3(0, 10, 0)), { size: 46, fill: '#40f2ff' }, true);
        this.stunt('BOOST GATE', 50);
      }
      g.side = side;
    }

    // ---- wind lifts
    this.liftU.uTime.value = this.t;
    p.wind.set(0, 0, 0);
    this.lifts.forEach((l, li) => {
      const d = Math.hypot(pos.x - l.c.x, pos.z - l.c.z);
      const inside = d < l.r && pos.y < l.top && !p.landed;
      if (inside) {
        const k = 1 - d / l.r;
        p.wind.y = (8 + 18 * k) * Math.min(1, (l.top - pos.y) / 30);
        if (!l.inside) { sfx.whoosh(); p.word('WHOOSH UP!', pos.clone().add(new THREE.Vector3(0, 4, 0)), { size: 40, fill: '#fff4d8' }, true); this.stunt('WIND LIFT', 40); }
      }
      l.inside = inside;
      // the leaves and dust spiral up
      const per = 40, lp = this.liftPos!;
      for (let k = 0; k < per; k++) {
        const o = (li * per + k) * 3;
        let y = lp[o + 1] + dt * (14 + (k % 5) * 3);
        if (y > l.top) y = l.c.y;
        const a = this.t * (0.8 + (k % 3) * 0.3) + k * 2.4, rr = l.r * (0.3 + ((k * 37) % 10) / 14);
        lp[o] = l.c.x + Math.cos(a) * rr; lp[o + 1] = y; lp[o + 2] = l.c.z + Math.sin(a) * rr;
      }
    });
    if (this.liftPts) this.liftPts.geometry.attributes.position.needsUpdate = true;
  }

  /** positions for the minimap: boost gates and wind lifts */
  markers(): { p: THREE.Vector3; c: string }[] {
    return [...this.gates.map((g) => ({ p: g.g.position, c: '#40f2ff' })), ...this.lifts.map((l) => ({ p: l.c, c: '#fff4d8' }))];
  }

  dispose() {
    this.group.removeFromParent();
    this.pilot.wind.set(0, 0, 0);
  }
}

let glowT: THREE.Texture | null = null;
function glowTex() {
  if (glowT) return glowT;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glowT = new THREE.CanvasTexture(c);
  return glowT;
}

function makeTag(text: string) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(10,30,40,0.6)'; g.beginPath(); g.roundRect(4, 8, 248, 48, 14); g.fill();
  g.fillStyle = '#9ffaff'; g.font = '900 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(2.4, 0.6, 1);
  return s;
}
