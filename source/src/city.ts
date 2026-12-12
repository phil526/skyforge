import * as THREE from 'three';
import { prop, propBox, propParts, propMat, worldToonGrad } from './props';
import { sfx } from './audio';
import type { SkyPreset } from './env';

// Harbour City, Version 13: twice the size (the old district plus a new south district), laid out on a
// street grid with roads, pavements, crossings, parks and a plaza with a fountain, street lamps, traffic
// (cars in many colours, vans and red double-decker buses) and people walking the pavements who stop
// and wave when the suit comes close. Buildings, vehicles, people, lamps, benches and the fountain are
// Blender models (tools/blender/world_props.py); everything repeated is instanced to keep draw calls low.

export const CITY_C1 = new THREE.Vector3(380, 0, -300);   // the street grid is anchored here
export const CITY_C2 = new THREE.Vector3(380, 0, -560);
export const CITY_Y = 7;
const G = 38;                 // block pitch
const ROAD = 9;               // road width
const HB = (G - ROAD) / 2;    // half block (pavement edge)
const WALK = HB - 1.6;        // people walk this far from the block centre (shops end at HB - 2.6)
const LANE = 2.3;

/** Version 22: the city is three times the size. Each district is a disc of blocks (r = how far its
 *  blocks reach); tall = how tall its middle grows (1 = the glass towers of downtown). */
export interface District { name: string; x: number; z: number; r: number; tall: number }
export const DISTRICTS: District[] = [
  { name: 'Downtown', x: 380, z: -290, r: 175, tall: 1 },
  { name: 'Old Town', x: 380, z: -560, r: 170, tall: 0.75 },
  { name: 'Stadium Quarter', x: 640, z: -310, r: 160, tall: 0.55 },
  { name: 'Westside', x: 120, z: -430, r: 160, tall: 0.6 },
  { name: 'Rocket Point', x: 170, z: -680, r: 130, tall: 0.4 },
  { name: 'Spire Rock Village', x: -120, z: -650, r: 120, tall: 0.3 },
  { name: 'Canyon Gate', x: 500, z: -140, r: 90, tall: 0.5 },
];

/** Points of interest: landmarks on whole blocks of the grid (i, j = block index from CITY_C1). */
export interface Poi { id: string; name: string; prop: string; i0: number; i1: number; j0: number; j1: number; scale: number; yaw: number; x: number; z: number; icon: string }
const poi = (id: string, name: string, prop: string, icon: string, i0: number, i1: number, j0: number, j1: number, scale = 1, yaw = 0): Poi =>
  ({ id, name, prop, icon, i0, i1, j0, j1, scale, yaw, x: CITY_C1.x + (i0 + i1) / 2 * G, z: CITY_C1.z + (j0 + j1) / 2 * G });
export const POIS: Poi[] = [
  poi('needle', 'Sky Needle', 'sky_needle', '🗼', -1, 0, 0, 1),
  poi('stadium', 'Rocket Stadium', 'stadium', '🏟', 6, 8, -1, 0, 0.75),
  poi('dome', 'Garden Dome', 'garden_dome', '🌴', 1, 2, -8, -7),
  poi('wheel', 'Big Wheel', 'ferris_stand', '🎡', -9, -9, -3, -2),
  poi('rocket', 'Rocket Monument', 'rocket_monument', '🚀', -6, -5, -10, -9),
  poi('tower', 'Rocket Tower', 'rocket_tower', '🏢', 1, 2, -2, -1),
];
const poiAt = (i: number, j: number) => POIS.find((p) => i >= p.i0 && i <= p.i1 && j >= p.j0 && j <= p.j1);

/** how far outside the nearest district's blocks a point is (0 inside the city) */
export function cityDist(x: number, z: number) {
  let best = 1e9;
  for (const d of DISTRICTS) best = Math.min(best, Math.hypot(x - d.x, z - d.z) - d.r);
  return Math.max(0, best);
}
/** inside the city's footprint (no wild trees here) */
export function inCityArea(x: number, z: number) {
  for (const d of DISTRICTS) if (Math.hypot(x - d.x, z - d.z) < d.r + 25) return true;
  return false;
}
/** 0 at a district's middle, 1 at its edge (the nearest, in those units), and its tallness */
function cityCore(x: number, z: number) {
  let f = 9, tall = 0;
  for (const d of DISTRICTS) { const k = Math.hypot(x - d.x, z - d.z) / d.r; if (k < f) { f = k; tall = d.tall; } }
  return { f, tall };
}
/** The city's flat ground (CITY_Y) with sloping beaches; -Infinity away from the city. */
export function cityLand(x: number, z: number, noise: number) {
  let s = -1e9;
  for (const d of DISTRICTS) { const v = d.r + 75 - Math.hypot(x - d.x, z - d.z); if (v > s) s = v; }
  if (s < -14) return -Infinity;
  s += (noise - 0.5) * 24;
  if (s <= 0) return -Infinity;
  if (s >= 38) return CITY_Y;
  let k = s / 38; k = k * k * (3 - 2 * k);
  return -14 + (CITY_Y + 14) * k;
}

interface Cell { i: number; j: number; x: number; z: number; kind: 'tower' | 'park' | 'plaza' | 'poi'; poi?: Poi }
interface Car { a: number; b: number; s: number; len: number; speed: number; v: number; L: number; honkT: number; beep: number; turn: { p0: THREE.Vector3; p1: THREE.Vector3; p2: THREE.Vector3; len: number; u: number; next: number } | null; type: number; slot: number; pos: THREE.Vector3; yaw: number }
interface Ped { cross: { id: number; cx: number; cz: number; px: number; pz: number; dx: number; dz: number; side: number; walk: boolean; u: number; jit: number } | null; cell: Cell | null; u: number; dir: number; speed: number; phase: number; yaw: number; pos: THREE.Vector3; still: boolean; ring: number; wave: number; hop: number; slot: number;
  /** Version 23: kid scale, accessory slots, phone slot (-1 none), gather offset/angle/radius, high-five cooldown, selfie arm */
  kid: number; acc: { inst: Inst; s: number }[]; phone: number; off: THREE.Vector3; ga: number; gr: number; hi5: number; selfie: number; moving: boolean }

export type CityEventFn = (kind: 'word' | 'xp' | 'splash' | 'woof' | 'highfive' | 'beep' | 'flash', pos: THREE.Vector3, text?: string) => void;
export interface City {
  /** the game listens here for things that happen in the street */
  onEvent(fn: CityEventFn): void;
  /** for test scripts */
  dbg: { hydrants: { p: THREE.Vector3; t: number; cd: number }[]; peds: Ped[]; dogs: unknown[]; cars: Car[] };
  towerBoxes: THREE.Box3[];
  plaza: THREE.Vector3;
  /** the landmarks that were built (Version 22) */
  landmarks: Poi[];
  /** where the harbour cranes stand */
  craneSpots: { p: THREE.Vector3; yaw: number }[];
  update(dt: number, cam: THREE.Vector3, player: THREE.Vector3 | null): void;
  /** Version 25: Ronnie's tower lair: the door on the landing pad (walk in = back to the workshop), the pad, the way the door faces */
  lair: { door: THREE.Vector3; pad: THREE.Vector3; yaw: number } | null;
  setSky(p: SkyPreset, sunDir: THREE.Vector3): void;
  /** the plaza's big screen shows a live picture of the suit: render it (cheaply) before the main frame */
  screenCam(renderer: THREE.WebGLRenderer, player: THREE.Vector3 | null): void;
}

function poolTexFn() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv);
}

const xRot = new THREE.Matrix4(), tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);

/** One InstancedMesh per material of a Blender prop. tint: material name -> per-instance colour. */
class Inst {
  meshes: THREE.InstancedMesh[] = [];
  private tinted: { im: THREE.InstancedMesh; key: string }[] = [];
  constructor(group: THREE.Group, name: string, public count: number, opts: { shadow?: boolean; receive?: boolean; tint?: string[] } = {}) {
    for (const { geo, mat } of propParts(name)) {
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.castShadow = !!opts.shadow; im.receiveShadow = opts.receive ?? true;
      im.frustumCulled = false;
      if (opts.tint?.includes(mat.name)) {
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
        this.tinted.push({ im, key: mat.name });
      }
      group.add(im); this.meshes.push(im);
    }
  }
  set(i: number, m: THREE.Matrix4) { for (const im of this.meshes) im.setMatrixAt(i, m); }
  color(i: number, key: string, c: THREE.Color) { for (const t of this.tinted) if (t.key === key) t.im.setColorAt(i, c); }
  done() { for (const im of this.meshes) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } }
  visible(v: boolean) { for (const im of this.meshes) im.visible = v; }
}

export function buildCity(group: THREE.Group, quality: 'low' | 'high', ground: (x: number, z: number) => number,
  collide: (b: THREE.Box3, pad?: number) => void, rooftops: THREE.Vector3[], R: () => number, bridgeEnd: THREE.Vector3, keepClear: THREE.Vector3[] = []): City {
  const hi = quality === 'high';
  /** things that happen in the street, for the game to show (words, sounds, XP) */
  const ev: { fn: CityEventFn | null } = { fn: null };
  /** street detail (shops, signs, lamps, traffic lights, clutter): hidden from high up or far away */
  const detail: THREE.Object3D[] = [];
  let detailOn = true;
  // ---------------- harbour cranes on the quays: walk out from a district's middle to the water's edge
  const craneSpots: { p: THREE.Vector3; yaw: number }[] = [];
  for (const [di, ang] of [[3, Math.PI * 1.02], [3, Math.PI * 1.16], [1, -Math.PI * 0.2]] as const) {
    const d = DISTRICTS[di];
    const dx = Math.cos(ang), dz = Math.sin(ang);
    let r = d.r * 0.6;
    while (r < d.r + 120 && ground(d.x + dx * r, d.z + dz * r) > CITY_Y - 0.3) r += 2;
    r -= 9;
    craneSpots.push({ p: new THREE.Vector3(d.x + dx * r, 0, d.z + dz * r), yaw: Math.atan2(dx, dz) });
  }
  // ---------------- blocks
  const cells: Cell[] = [];
  const cellAt = new Map<string, Cell>();
  const avoid = [bridgeEnd, ...keepClear, ...craneSpots.map((c) => c.p)];
  const flatAt = (x: number, z: number) => { const h = ground(x, z); return h > CITY_Y - 0.05 && h < CITY_Y + 0.4; };
  const inDisc = (x: number, z: number) => DISTRICTS.some((d) => Math.hypot(x - d.x, z - d.z) <= d.r);
  for (let j = -14; j <= 6; j++) for (let i = -15; i <= 13; i++) {
    const x = CITY_C1.x + i * G, z = CITY_C1.z + j * G;
    const pz = poiAt(i, j);
    if (!pz && (!inDisc(x, z) || Math.hypot(x, z) > 830)) continue;
    let ok = true;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) if (!flatAt(x + dx * (G / 2 + 2), z + dz * (G / 2 + 2))) { ok = false; break; }
    if (!ok || avoid.some((a) => Math.hypot(a.x - x, a.z - z) < 36)) continue;
    const c: Cell = { i, j, x, z, kind: pz ? 'poi' : 'tower', poi: pz };
    cells.push(c); cellAt.set(`${i},${j}`, c);
  }
  // a landmark only stands if all its blocks made it
  for (const p of POIS) {
    let all = true;
    for (let i = p.i0; i <= p.i1; i++) for (let j = p.j0; j <= p.j1; j++) if (!cellAt.get(`${i},${j}`)) all = false;
    if (!all) { console.warn('landmark has no room', p.id); for (const c of cells) if (c.poi === p) { c.kind = 'tower'; c.poi = undefined; } }
  }
  // the plaza: the block nearest Old Town's middle; parks here and there (and round Sky Ring Race's
  // ring at the Westside junction, so the race line stays open)
  let plazaCell = cells.find((c) => c.kind === 'tower')!;
  for (const c of cells) if (c.kind === 'tower' && Math.hypot(c.x - CITY_C2.x, c.z - CITY_C2.z) < Math.hypot(plazaCell.x - CITY_C2.x, plazaCell.z - CITY_C2.z)) plazaCell = c;
  plazaCell.kind = 'plaza';
  for (const c of cells) if (c.kind === 'tower' && (Math.hypot(c.x - 247, c.z + 433) < 30 || (cityCore(c.x, c.z).f > 0.25 && R() < 0.12))) c.kind = 'park';

  // ---------------- towers (instanced per model)
  const tall = ['tower_glass', 'tower_stepped', 'tower_round', 'tower_twist'];
  const mid = ['tower_mid_a', 'tower_mid_b', 'tower_round', 'tower_stepped'];
  const low = ['tower_low_a', 'tower_low_b', 'tower_mid_b', 'tower_mid_a'];
  const towerBoxes: THREE.Box3[] = [];
  const facades: { name: string; tb: THREE.Box3; c: Cell; used: number[]; ry: number; faces: [number, number, number][] }[] = [];
  const byModel = new Map<string, THREE.Matrix4[]>();
  const shopMats: THREE.Matrix4[] = [];
  const roofItems = new Map<string, THREE.Matrix4[]>();
  const blinkers: THREE.Vector3[] = [];
  const rootTint: { key: string; slot: number; c: THREE.Color; c2: THREE.Color }[] = [];
  const pastel = ['#ffffff', '#ffeede', '#e2efff', '#ffe9ef', '#e9f7e2', '#fff4d2', '#ece6ff', '#dff7f5'].map((c) => new THREE.Color(c));
  const trims = ['#ffffff', '#d9ecff', '#ffe3c4', '#d6f2dc', '#ffd8e2', '#e9e9ef'].map((c) => new THREE.Color(c));
  const paintCols = ['#f6c2b8', '#bfe0f5', '#f7e3a1', '#c9e8c1', '#e8d0f2', '#f4f4ee', '#ffd0a6'].map((c) => new THREE.Color(c));
  const addRoof = (name: string, m: THREE.Matrix4) => { let l = roofItems.get(name); if (!l) roofItems.set(name, l = []); l.push(m); };
  const RS: Record<string, [number, number, number]> = { roof_tank: [1.8, 1.8, 4.6], roof_aerial: [1.2, 1.2, 9], roof_solar: [2.6, 3.2, 1.3], roof_garden: [3.1, 2.1, 1.2], roof_ac: [2.1, 1.0, 1.3] };
  for (const c of cells) {
    if (c.kind !== 'tower') continue;
    const core = cityCore(c.x, c.z);
    const brick = core.f >= 0.72 * core.tall + 0.2 && R() < 0.45;
    // keep the blocks right round a landmark low so it stands out
    const byLandmark = POIS.some((p) => p.id !== 'needle' && c.i >= p.i0 - 1 && c.i <= p.i1 + 1 && c.j >= p.j0 - 1 && c.j <= p.j1 + 1);
    const list = byLandmark ? ['tower_low_a', 'tower_low_b', 'brick_a', 'brick_b'] : core.f < 0.38 * core.tall ? tall : core.f < 0.72 * core.tall + 0.2 ? mid : low;
    const name = brick ? (R() < 0.5 ? 'brick_a' : 'brick_b') : list[Math.floor(R() * list.length)];
    const o = prop(name);
    o.position.set(c.x, CITY_Y - 1, c.z); o.rotation.y = Math.floor(R() * 4) * Math.PI / 2;
    o.updateMatrixWorld(true);
    const roof = (o.userData.roof as number[]) || [0, 20, 0];
    const ry = roof[1];
    const tb = propBox(o, ry + 0.3);
    collide(tb); towerBoxes.push(tb);
    const up = new THREE.Box3(), top = new THREE.Box3();
    o.traverse((ch) => { const m = ch as THREE.Mesh; if (!m.isMesh) return; const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute; const v = new THREE.Vector3(); for (let k = 0; k < pa.count; k++) { v.fromBufferAttribute(pa, k); if (v.y > ry + 0.3 && v.y < ry + 30) up.expandByPoint(v.clone().applyMatrix4(m.matrixWorld)); if (Math.abs(v.y - ry) < 0.45) top.expandByPoint(v.applyMatrix4(m.matrixWorld)); } });
    collide(up);
    const rp = new THREE.Vector3(roof[0], roof[1], roof[2]).applyMatrix4(o.matrixWorld);
    rooftops.push(rp);
    const key = `${name}|${c.x > 330 ? 1 : 0}${c.z > -440 ? 1 : 0}`;   // per quarter of the map, so a quarter off screen is skipped
    let l = byModel.get(key); if (!l) byModel.set(key, l = []);
    rootTint.push({ key, slot: l.length, c: name === 'brick_b' ? paintCols[Math.floor(R() * paintCols.length)] : pastel[Math.floor(R() * pastel.length)], c2: trims[Math.floor(R() * trims.length)] });
    l.push(o.matrixWorld.clone());
    // ---- shops along the bottom of every face (front never closer than the pavement)
    const faces: [number, number, number][] = [[1, 0, tb.max.x - c.x], [-1, 0, c.x - tb.min.x], [0, 1, tb.max.z - c.z], [0, -1, c.z - tb.min.z]];
    let shopFaces = 0;
    const usedFaces: number[] = [];
    facades.push({ name, tb, c, used: usedFaces, ry, faces });
    for (const [fx, fz, ext] of faces) {
      if (shopFaces >= (hi ? 2 : 1)) break;   // Version 22: two shop faces per block (one on low) now the city is 3x bigger
      const front = Math.min(ext + 0.12, HB - 2.6);
      if (front < 6) continue;
      const span = Math.min(fx ? tb.max.z - tb.min.z : tb.max.x - tb.min.x, 2 * (HB - 2.8));
      const n = Math.max(1, Math.min(3, Math.floor(span / 6.2)));
      const yaw = Math.atan2(fx, fz);
      for (let k = 0; k < n; k++) {
        const u = (k - (n - 1) / 2) * 6.2;
        const x = c.x + fx * front + (fz ? u : 0), z = c.z + fz * front + (fx ? u : 0);
        shopMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y + 0.1, z), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE));
      }
      shopFaces++; usedFaces.push(faces.findIndex((f) => f[0] === fx && f[1] === fz));
      const half = n * 3.1;
      const bx = new THREE.Box3(new THREE.Vector3(c.x + fx * (front - 3.2) - (fz ? half : 0), CITY_Y, c.z + fz * (front - 3.2) - (fx ? half : 0)), new THREE.Vector3(c.x + fx * (front - 3.2) + (fz ? half : 0), CITY_Y + 4.4, c.z + fz * (front - 3.2) + (fx ? half : 0)));
      bx.expandByPoint(new THREE.Vector3(c.x + fx * front, CITY_Y + 4.4, c.z + fz * front));
      collide(bx);
    }
    // ---- roof clutter: tanks, aerials, solar panels, gardens, air-con, kept clear of the landing spot
    if (!top.isEmpty()) {
      const tw = top.max.x - top.min.x, td = top.max.z - top.min.z;
      const want = Math.min(3, Math.floor((tw * td) / 70));
      const names = Object.keys(RS);
      let placed = 0;
      for (let tries = 0; tries < 14 && placed < want; tries++) {
        const nm = names[Math.floor(R() * names.length)];
        const [hx, hz, hh] = RS[nm];
        const x = top.min.x + hx + 1 + R() * Math.max(0, tw - 2 * hx - 2), z = top.min.z + hz + 1 + R() * Math.max(0, td - 2 * hz - 2);
        if (tw < 2 * hx + 2 || td < 2 * hz + 2) continue;
        if (Math.hypot(x - rp.x, z - rp.z) < 6.5 + Math.max(hx, hz)) continue;
        const ya = Math.floor(R() * 4) * Math.PI / 2;
        addRoof(nm, new THREE.Matrix4().compose(new THREE.Vector3(x, top.max.y, z), tmpQ.setFromAxisAngle(UP, ya).clone(), ONE));
        if (nm !== 'roof_aerial') collide(new THREE.Box3(new THREE.Vector3(x - hx, top.max.y, z - hz), new THREE.Vector3(x + hx, top.max.y + hh, z + hz)));
        placed++;
      }
      if (tb.max.y - CITY_Y > 55) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) blinkers.push(new THREE.Vector3(sx < 0 ? top.min.x + 0.4 : top.max.x - 0.4, top.max.y + 0.5, sz < 0 ? top.min.z + 0.4 : top.max.z - 0.4));
    }
  }
  rooftops.sort((a, b) => b.y - a.y);
  for (const [key, mats] of byModel) {
    const name = key.split('|')[0];
    const tintKeys = propParts(name).map((p) => p.mat.name).filter((n) => n.startsWith('win_') || n === 'white' || n === 'paint' || n === 'mortar');
    const inst = new Inst(group, name, mats.length, { shadow: true, tint: tintKeys });
    mats.forEach((m, k) => inst.set(k, m));
    for (const t of rootTint) if (t.key === key) for (const tk of tintKeys) inst.color(t.slot, tk, tk.startsWith('win_') || tk === 'paint' ? t.c : t.c2);
    inst.done();
    for (const im of inst.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
  }
  // shops: one instanced set, each with its own awning colour and shop name
  const SHOP_NAMES = ['PIZZA', 'TOYS', 'CAFE', 'BAKERY', 'BOOKS', 'BIKES', 'SWEETS', 'COMICS', 'FLOWERS', 'PETS', 'MUSIC', 'GAMES', 'ICE CREAM', 'KITES', 'ROBOTS', 'SPORTS'];
  const shopInst = new Inst(group, 'shop_front', shopMats.length, { shadow: false, tint: ['awning'] });
  detail.push(...shopInst.meshes);
  const awnings = ['#e23a3a', '#2f7fe0', '#3fa34d', '#ffd23a', '#ff8514', '#9a5fd0', '#ff6fae', '#56c6d8', '#f4f4f6'].map((c) => new THREE.Color(c));
  const signIdx = new Float32Array(shopMats.length);
  shopMats.forEach((m, k) => { shopInst.set(k, m); shopInst.color(k, 'awning', awnings[Math.floor(R() * awnings.length)]); signIdx[k] = Math.floor(R() * SHOP_NAMES.length); });
  shopInst.done();
  for (const im of shopInst.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
  const signU = { night: { value: 0 }, map: { value: null as THREE.Texture | null } };
  {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
    const g = cv.getContext('2d')!;
    const cols = ['#ffffff', '#ffe24a', '#9dff4a', '#3ff2ff', '#ff9ad8', '#ffb35a'];
    SHOP_NAMES.forEach((nm, i) => {
      const x = (i % 4) * 256, y = Math.floor(i / 4) * 64;
      g.fillStyle = '#1d2b6b'; g.fillRect(x, y, 256, 64);
      g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3; g.strokeRect(x + 4, y + 4, 248, 56);
      g.font = `900 ${nm.length > 7 ? 34 : 40}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = cols[i % cols.length]; g.fillText(nm, x + 128, y + 34);
    });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    signU.map.value = tex;
    const sg = new THREE.PlaneGeometry(5.5, 0.68);
    sg.setAttribute('aIdx', new THREE.InstancedBufferAttribute(signIdx, 1));
    const sm = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { night: { value: 0 }, map: { value: null } }]),
      vertexShader: `attribute float aIdx; varying vec2 vUv;
        #include <fog_pars_vertex>
        void main() { vec2 cell = vec2(mod(aIdx, 4.0), floor(aIdx / 4.0)); vUv = vec2((uv.x + cell.x) / 4.0, (uv.y + 3.0 - cell.y) / 4.0);
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D map; uniform float night; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main() { vec3 c = texture2D(map, vUv).rgb; c *= 0.95 + night * 0.9; gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      fog: true,
    });
    sm.uniforms.map = signU.map; sm.uniforms.night = signU.night;
    const signs = new THREE.InstancedMesh(sg, sm, shopMats.length);
    detail.push(signs);
    const off = new THREE.Matrix4().makeTranslation(0, 3.9, 0.16);
    shopMats.forEach((m, k) => signs.setMatrixAt(k, tmpM.multiplyMatrices(m, off)));
    signs.instanceMatrix.needsUpdate = true; signs.computeBoundingSphere();
    group.add(signs);
  }
  // roof kit, blinking aircraft-warning lights
  for (const [nm, mats] of roofItems) { const ri = new Inst(group, nm, mats.length, { shadow: true }); mats.forEach((m, k) => ri.set(k, m)); ri.done(); for (const im of ri.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; } }
  const blinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.2) });
  {
    const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 8, 6), blinkMat, Math.max(1, blinkers.length));
    blinkers.forEach((p, k) => bm.setMatrixAt(k, tmpM.makeTranslation(p.x, p.y, p.z)));
    bm.count = blinkers.length; bm.instanceMatrix.needsUpdate = true; bm.computeBoundingSphere(); group.add(bm);
  }

  // ---------------- roads: a segment along every grid line next to a block
  const nodes: THREE.Vector3[] = [];
  const nodeId = new Map<string, number>();
  const adj: number[][] = [];
  const node = (i2: number, j2: number) => {   // corner between blocks, in half steps (odd numbers)
    const k = `${i2},${j2}`;
    let id = nodeId.get(k);
    if (id === undefined) { id = nodes.length; nodeId.set(k, id); nodes.push(new THREE.Vector3(CITY_C1.x + i2 * G / 2, CITY_Y, CITY_C1.z + j2 * G / 2)); adj.push([]); }
    return id;
  };
  const segs: [number, number][] = [];
  const segSet = new Set<string>();
  const addSeg = (a: number, b: number) => { const k = a < b ? `${a}-${b}` : `${b}-${a}`; if (segSet.has(k)) return; segSet.add(k); segs.push([a, b]); adj[a].push(b); adj[b].push(a); };
  for (const c of cells) {
    const i2 = c.i * 2, j2 = c.j * 2;
    const nw = node(i2 - 1, j2 - 1), ne = node(i2 + 1, j2 - 1), sw = node(i2 - 1, j2 + 1), se = node(i2 + 1, j2 + 1);
    // no road through the middle of a landmark that covers several blocks
    const same = (di: number, dj: number) => !!c.poi && cellAt.get(`${c.i + di},${c.j + dj}`)?.poi === c.poi;
    if (!same(0, -1)) addSeg(nw, ne);
    if (!same(0, 1)) addSeg(sw, se);
    if (!same(-1, 0)) addSeg(nw, sw);
    if (!same(1, 0)) addSeg(ne, se);
  }

  // ---------------- the ground layer: roads, lane lines, crossings, pavements, parks, plaza (one mesh)
  const pos: number[] = [], col: number[] = [], kinds: number[] = [];
  const cIron = new THREE.Color('#4a4d55'), cDrain = new THREE.Color('#2a2c31');
  const cAsph = new THREE.Color('#3f4550'), cLine = new THREE.Color('#f4f4f0'), cYel = new THREE.Color('#ffd23a'), cPave = new THREE.Color('#c9c6bf'),
    cPave2 = new THREE.Color('#b7b3ab'), cGrass = new THREE.Color('#5cae4a'), cStone = new THREE.Color('#e0d2b6'), cStone2 = new THREE.Color('#c9b48e');
  /** a flat quad: centre, half extents along a unit direction d (u) and its side (v), height above the ground */
  const quad = (cx: number, cz: number, dx: number, dz: number, hu: number, hv: number, h: number, c: THREE.Color) => {
    const sx = dz, sz = -dx;
    const pts = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => [cx + dx * u + sx * v, cz + dz * u + sz * v]);
    const y = pts.map(([x, z]) => Math.max(ground(x, z), CITY_Y - 0.4) + h);
    const kind = kindOf(c);
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(pts[k][0], y[k], pts[k][1]); col.push(c.r, c.g, c.b); kinds.push(kind); }
  };
  // Version 23: each surface has a kind so the ground shader can draw its own detail (0 asphalt, 1 paint,
  // 2 paving slabs, 3 kerb stones, 4 grass, 5 plaza flags, 6 iron)
  function kindOf(c: THREE.Color) { return c === cAsph ? 0 : c === cLine || c === cYel ? 1 : c === cPave ? 2 : c === cPave2 ? 3 : c === cGrass ? 4 : c === cStone || c === cStone2 ? 5 : 6; }
  const tri = (pts: number[][], h: number, c: THREE.Color) => {
    const kind = kindOf(c);
    // wind it so it faces up: (b - a) x (c - a) must point to +y
    const [a, b, d] = pts; if ((b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]) < 0) pts = [a, d, b];
    for (const [x, z] of pts) { pos.push(x, Math.max(ground(x, z), CITY_Y - 0.4) + h, z); col.push(c.r, c.g, c.b); kinds.push(kind); }
  };
  const disc = (cx: number, cz: number, r: number, h: number, c: THREE.Color) => {
    for (let k = 0; k < 8; k++) { const a0 = k / 8 * Math.PI * 2, a1 = (k + 1) / 8 * Math.PI * 2; tri([[cx, cz], [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r]], h, c); }
  };
  for (const [a, b] of segs) {
    const A = nodes[a], B = nodes[b];
    const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z);
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    // asphalt reaching into both junctions
    for (let k = 0; k < 4; k++) { const u = -G / 2 + (k + 0.5) * G / 4; quad(mx + dx * u, mz + dz * u, dx, dz, G / 8 + 0.02, ROAD / 2, 0.05, cAsph); }
    // dashed centre line, kept out of the junctions
    for (let u = -G / 2 + 8; u <= G / 2 - 8; u += 5) quad(mx + dx * u, mz + dz * u, dx, dz, 1.2, 0.12, 0.07, cLine);
    // zebra crossings at both ends, and give-way lines
    for (const end of [-1, 1]) {
      for (let k = -3; k <= 3; k++) quad(mx + dx * end * (G / 2 - 7), mz + dz * end * (G / 2 - 7), dx, dz, 1.4, 0.3, 0.07, cLine), void 0;
      for (let k = -3; k <= 3; k++) {
        const cx = mx + dx * end * (G / 2 - 7) + dz * k * 1.2, cz = mz + dz * end * (G / 2 - 7) - dx * k * 1.2;
        quad(cx, cz, dx, dz, 1.4, 0.32, 0.071, cLine);
      }
      quad(mx + dx * end * (G / 2 - 9.2), mz + dz * end * (G / 2 - 9.2), dx, dz, 0.15, ROAD / 2 - 0.3, 0.07, cYel);
      // a painted arrow in the lane heading for this junction (we drive on the left)
      const tx = dx * end, tz = dz * end, lx = tz, lz = -tx;
      const ax = mx + tx * (G / 2 - 14) + lx * LANE, az = mz + tz * (G / 2 - 14) + lz * LANE;
      quad(ax, az, tx, tz, 1.1, 0.13, 0.072, cLine);
      tri([[ax + tx * 1.9, az + tz * 1.9], [ax + tx * 0.9 + lx * 0.5, az + tz * 0.9 + lz * 0.5], [ax + tx * 0.9 - lx * 0.5, az + tz * 0.9 - lz * 0.5]], 0.072, cLine);
      // kerb drains
      const side = end * (ROAD / 2 - 0.28);
      quad(mx + dx * end * 4 + dz * side, mz + dz * end * 4 - dx * side, dx, dz, 0.45, 0.2, 0.073, cDrain);
    }
    // a manhole cover somewhere along the road
    { const u = (R() - 0.5) * (G - 22), sd = (R() < 0.5 ? -1 : 1) * (R() < 0.5 ? 0 : LANE); disc(mx + dx * u + dz * sd, mz + dz * u - dx * sd, 0.42, 0.074, cIron); }
  }
  for (const p of POIS) {
    if (!cells.some((c) => c.poi === p)) continue;
    const hx = ((p.i1 - p.i0 + 1) * G - ROAD) / 2, hz = ((p.j1 - p.j0 + 1) * G - ROAD) / 2;
    quad(p.x, p.z, 1, 0, hx, hz, 0.1, cPave2);
    quad(p.x, p.z, 1, 0, hx - 0.35, hz - 0.35, 0.105, cStone);
    if (p.id === 'dome' || p.id === 'wheel') quad(p.x, p.z, 1, 0, hx - 2.4, hz - 2.4, 0.11, cGrass);
  }
  for (const c of cells) {
    if (c.poi) continue;
    // pavement with a darker kerb line round it
    quad(c.x, c.z, 1, 0, HB, HB, 0.1, cPave2);
    quad(c.x, c.z, 1, 0, HB - 0.35, HB - 0.35, 0.105, cPave);
    if (c.kind === 'park') quad(c.x, c.z, 1, 0, HB - 2.6, HB - 2.6, 0.11, cGrass);
    if (c.kind === 'plaza') {
      quad(c.x, c.z, 1, 0, HB - 0.4, HB - 0.4, 0.11, cStone);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; quad(c.x + Math.cos(a) * 9, c.z + Math.sin(a) * 9, Math.cos(a), Math.sin(a), 4, 0.5, 0.115, cStone2); }
      quad(c.x, c.z, 1, 0, 7.2, 7.2, 0.112, cStone2);
      quad(c.x, c.z, 1, 0, 6.6, 6.6, 0.113, cStone);
    }
  }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  gg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  gg.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));
  gg.computeVertexNormals();
  const groundMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: new THREE.Color(0), shininess: 50, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  groundMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aKind; varying float vKind; varying vec3 vGPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vKind = aKind; vGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = `varying float vKind; varying vec3 vGPos;
      float gH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gH(i), gH(i + vec2(1, 0)), f.x), mix(gH(i + vec2(0, 1)), gH(i + vec2(1, 1)), f.x), f.y); }
      ` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vGPos.xz; float k = floor(vKind + 0.5); float m = 1.0;
        if (k < 0.5) {
          // asphalt: fine grit, repaired patches, hairline cracks, darker oily strips down the lanes
          m = 0.9 + gH(floor(p * 9.0)) * 0.12 + (gN(p * 0.9) - 0.5) * 0.12;
          float patchN = gN(p * 0.11 + 7.0); if (patchN > 0.72) m *= 0.86;
          float cr = abs(gN(p * 0.6 + 3.1) - 0.5); m *= 1.0 - smoothstep(0.02, 0.0, cr) * 0.35 * step(0.55, gN(p * 0.13));
        } else if (k < 1.5) {
          m = 0.9 + gN(p * 3.0) * 0.12; if (gN(p * 1.7 + 5.0) > 0.78) m *= 0.8;           // worn paint
        } else if (k < 2.5) {
          vec2 q = p / 0.9; vec2 f = fract(q);                                              // square paving slabs
          float edge = step(f.x, 0.05) + step(f.y, 0.05);
          m = 0.92 + gH(floor(q)) * 0.12 - min(edge, 1.0) * 0.16 + (gN(p * 4.0) - 0.5) * 0.05;
        } else if (k < 3.5) {
          vec2 q = vec2(p.x + p.y) / 1.0; m = 0.94 + gH(floor(q)) * 0.08 - step(fract(q.x), 0.05) * 0.18;   // kerb stones
        } else if (k < 4.5) {
          m = 0.85 + gN(p * 0.5) * 0.25 + gH(floor(p * 6.0)) * 0.08;                       // grass
        } else if (k < 5.5) {
          vec2 q = p / vec2(1.6, 1.1); q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5; vec2 f = fract(q);   // plaza flagstones
          m = 0.9 + gH(floor(q)) * 0.14 - min(step(f.x, 0.03) + step(f.y, 0.04), 1.0) * 0.18;
        } else {
          vec2 f = fract(p * 3.0); m = 0.85 + step(0.5, f.x) * 0.2;                          // iron
        }
        diffuseColor.rgb *= m;
      }`);
  };
  const groundMesh = new THREE.Mesh(gg, groundMat);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // ---------------- street lamps (one per road, alternating sides), parks, plaza
  const lampMs: THREE.Matrix4[] = [];
  {
    const lamps: THREE.Matrix4[] = [];
    segs.forEach(([a, b], k) => {
      if (k % (hi ? 2 : 3)) return;
      const A = nodes[a], B = nodes[b];
      const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z);
      const side = k % 2 ? 1 : -1;
      const x = (A.x + B.x) / 2 + dz * side * (ROAD / 2 + 0.9), z = (A.z + B.z) / 2 - dx * side * (ROAD / 2 + 0.9);
      // the arm reaches over the road (model +Z towards the road)
      const yaw = Math.atan2(-dz * side, dx * side);
      lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y + 0.1, z), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE));
    });
    const li = new Inst(group, 'street_lamp', lamps.length, { shadow: false });
    detail.push(...li.meshes); for (const im of li.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
    lamps.forEach((m, k) => li.set(k, m)); li.done(); lampMs.push(...lamps);
    const trees: THREE.Matrix4[] = [], benches: THREE.Matrix4[] = [];
    for (const c of cells) {
      if (c.kind === 'park') {
        for (let k = 0; k < 6; k++) {
          const x = c.x + (R() - 0.5) * (HB * 2 - 8), z = c.z + (R() - 0.5) * (HB * 2 - 8), s = 0.55 + R() * 0.3;
          trees.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y, z), tmpQ.setFromAxisAngle(UP, R() * 6.28).clone(), new THREE.Vector3(s, s, s)));
        }
        for (let k = 0; k < 2; k++) benches.push(new THREE.Matrix4().compose(new THREE.Vector3(c.x + (k ? 5 : -5), CITY_Y + 0.1, c.z + HB - 3.4), tmpQ.setFromAxisAngle(UP, Math.PI).clone(), ONE));
      }
      if (c.kind === 'plaza') {
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2;
          trees.push(new THREE.Matrix4().compose(new THREE.Vector3(c.x + Math.cos(a + 0.78) * 11.5, CITY_Y, c.z + Math.sin(a + 0.78) * 11.5), new THREE.Quaternion(), new THREE.Vector3(0.6, 0.6, 0.6)));
          benches.push(new THREE.Matrix4().compose(new THREE.Vector3(c.x + Math.cos(a) * 9.5, CITY_Y + 0.11, c.z + Math.sin(a) * 9.5), tmpQ.setFromAxisAngle(UP, -a - Math.PI / 2).clone(), ONE));
        }
      }
    }
    const ti = new Inst(group, 'round_tree', trees.length, { shadow: true }); trees.forEach((m, k) => ti.set(k, m)); ti.done();
    const bi = new Inst(group, 'bench', benches.length); benches.forEach((m, k) => bi.set(k, m)); bi.done();
  }
  const plaza = new THREE.Vector3(plazaCell.x, CITY_Y, plazaCell.z);
  {
    const f = prop('fountain'); f.position.set(plaza.x, CITY_Y + 0.1, plaza.z); group.add(f);
    collide(new THREE.Box3(new THREE.Vector3(plaza.x - 5.2, CITY_Y - 1, plaza.z - 5.2), new THREE.Vector3(plaza.x + 5.2, CITY_Y + 0.9, plaza.z + 5.2)));
    collide(new THREE.Box3(new THREE.Vector3(plaza.x - 0.7, CITY_Y, plaza.z - 0.7), new THREE.Vector3(plaza.x + 0.7, CITY_Y + 4.5, plaza.z + 0.7)));
  }

  // ---------------- landmarks (Blender, tools/blender/city_landmarks.py): Sky Needle, Rocket Stadium,
  // Garden Dome, Big Wheel and the Rocket Monument, each on whole blocks of the grid
  const landmarks: Poi[] = POIS.filter((p) => cells.some((c) => c.poi === p));
  const box = (cx: number, cz: number, hx: number, y0: number, y1: number, hz = hx) =>
    collide(new THREE.Box3(new THREE.Vector3(cx - hx, CITY_Y + y0, cz - hz), new THREE.Vector3(cx + hx, CITY_Y + y1, cz + hz)));
  let wheel: { obj: THREE.Object3D; cabs: Inst; hub: THREE.Vector3 } | null = null;
  let lair: City['lair'] = null;
  const searchSpots: { p: THREE.Vector3; ph: number }[] = [];
  let pitchPool: THREE.Mesh | null = null;
  for (const p of landmarks) {
    const o = prop(p.prop);
    o.position.set(p.x, CITY_Y + 0.1, p.z); o.rotation.y = p.yaw; o.scale.setScalar(p.scale);
    group.add(o);
    const S = p.scale;
    if (p.id === 'needle') {
      box(p.x, p.z, 15.5, -1, 0.7);
      box(p.x, p.z, 8.6, 0, 6.3);
      box(p.x, p.z, 4.0, 0, 112);
      for (let k = 0; k < 3; k++) {
        const a = k * 2 * Math.PI / 3 + Math.PI / 2;
        const pts: [number, number][] = [[15, 0.6], [11, 30], [7.5, 62], [5, 92], [3.6, 110]];
        for (let q = 0; q < pts.length - 1; q++) {
          const [r0, y0] = pts[q], [r1, y1] = pts[q + 1];
          // Blender (x, y) is game (x, -z)
          const x0 = p.x + Math.cos(a) * r0, z0 = p.z - Math.sin(a) * r0, x1 = p.x + Math.cos(a) * r1, z1 = p.z - Math.sin(a) * r1;
          collide(new THREE.Box3(new THREE.Vector3(Math.min(x0, x1) - 1.4, CITY_Y + y0, Math.min(z0, z1) - 1.4), new THREE.Vector3(Math.max(x0, x1) + 1.4, CITY_Y + y1, Math.max(z0, z1) + 1.4)));
        }
      }
      box(p.x, p.z, 12.4, 110, 124.05);
      box(p.x, p.z, 3.2, 124, 127.2);
      rooftops.push(new THREE.Vector3(p.x, CITY_Y + 0.1 + 124.05, p.z - 7.5));
      searchSpots.push({ p: new THREE.Vector3(p.x + 3, CITY_Y + 126, p.z), ph: 0 }, { p: new THREE.Vector3(p.x - 3, CITY_Y + 126, p.z), ph: Math.PI });
    } else if (p.id === 'stadium') {
      const A = 48 * S, B = 35.5 * S;
      for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; box(p.x + Math.cos(a) * A, p.z + Math.sin(a) * B, 5.6 * S, 0, 11 * S); }
      box(p.x, p.z, 40.5 * S, -1, 0.5 * S + 0.1, 28.5 * S);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(p.x + sx * 52 * S, p.z + sz * 40 * S, 0.9, 0, 37 * S);
      box(p.x + 57.4 * S, p.z, 0.8 * S, 14 * S, 25 * S, 8 * S);
      rooftops.push(new THREE.Vector3(p.x + 12, CITY_Y + 0.1 + 0.55 * S, p.z));
      searchSpots.push({ p: new THREE.Vector3(p.x - 52 * S, CITY_Y + 37 * S, p.z - 40 * S), ph: 1 }, { p: new THREE.Vector3(p.x + 52 * S, CITY_Y + 37 * S, p.z + 40 * S), ph: 4 });
      const pm = new THREE.MeshBasicMaterial({ map: poolTexFn(), color: new THREE.Color('#fff6dc'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      pitchPool = new THREE.Mesh(new THREE.PlaneGeometry(90 * S, 66 * S).rotateX(-Math.PI / 2), pm);
      pitchPool.position.set(p.x, CITY_Y + 0.1 + 0.6 * S, p.z); pitchPool.visible = false; pitchPool.renderOrder = 2; group.add(pitchPool);
    } else if (p.id === 'dome') {
      box(p.x, p.z, 18.4, -1, 1.6);
      box(p.x, p.z, 22.4, 1.6, 9);
      box(p.x, p.z, 18.5, 9, 16);
      box(p.x, p.z, 11.5, 16, 22.4);
      box(p.x, p.z, 3.3, 22, 26.8);
      rooftops.push(new THREE.Vector3(p.x, CITY_Y + 0.1 + 26.8, p.z));
      box(p.x, p.z + 23.5, 3.5, 1.6, 7.6, 2);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; box(p.x + Math.cos(a) * 28, p.z - Math.sin(a) * 28, 1.2, 0, 8.8); }
    } else if (p.id === 'wheel') {
      const HUB = 31, WR = 27;
      const hub = new THREE.Vector3(p.x, CITY_Y + 0.1 + HUB, p.z);
      box(p.x, p.z, 11, -1, 1.1, 15);
      box(p.x, p.z, 4.4, HUB - 2.6, HUB + 2.6, 2.6);
      for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; box(p.x, p.z + Math.cos(a) * WR, 2.1, HUB + Math.sin(a) * WR - 2.6, HUB + Math.sin(a) * WR + 2.6, 2.6); }
      for (const sx of [-1, 1]) for (const fz of [-1, 1]) for (let q = 0; q < 3; q++) {
        const u0 = q / 3, u1 = (q + 1) / 3, X = sx * 3.4;
        const x0 = X * 1.9 + (X - X * 1.9) * u0, x1 = X * 1.9 + (X - X * 1.9) * u1, z0 = fz * 13 * (1 - u0), z1 = fz * 13 * (1 - u1);
        collide(new THREE.Box3(new THREE.Vector3(p.x + Math.min(x0, x1) - 0.8, CITY_Y + 1 + u0 * (HUB - 1), p.z + Math.min(z0, z1) - 0.8), new THREE.Vector3(p.x + Math.max(x0, x1) + 0.8, CITY_Y + 1 + u1 * (HUB - 1), p.z + Math.max(z0, z1) + 0.8)));
      }
      box(p.x + 8, p.z + 10, 2.4, 0, 4.4, 2.9);
      const w = prop('ferris_wheel'); w.position.copy(hub); group.add(w);
      const cabs = new Inst(group, 'ferris_cab', 16, { shadow: true, tint: ['red'] });
      const cabCols = ['#e23a3a', '#2f7fe0', '#ffd23a', '#3fa34d', '#ff8514', '#9a5fd0', '#56c6d8', '#ff6fae'].map((c) => new THREE.Color(c));
      for (let k = 0; k < 16; k++) cabs.color(k, 'red', cabCols[k % cabCols.length]);
      wheel = { obj: w, cabs, hub };
    } else if (p.id === 'tower') {
      // Rocket Tower (Version 25): podium, eight-sided shaft, the landing pad out at 170 m with the lair door behind it
      box(p.x, p.z, 31, -1, 0.6);
      box(p.x, p.z, 20.7, 0, 11.6);
      for (const [y0, y1, r] of [[11.6, 51.6, 14.2], [51.6, 91.6, 13.4], [91.6, 131.6, 12.6], [131.6, 171.6, 11.8], [171.6, 211.6, 11.0], [211.6, 228, 9.8]]) box(p.x, p.z, r, y0, y1);
      box(p.x, p.z + 22, 10.6, 162, 171.05);
      box(p.x, p.z + 13, 4, 162, 171.05, 4.5);
      box(p.x, p.z, 1.5, 228, 262);
      const padY = CITY_Y + 0.1 + 171.05;
      rooftops.push(new THREE.Vector3(p.x, padY, p.z + 22));
      lair = { door: new THREE.Vector3(p.x, padY, p.z + 11.5), pad: new THREE.Vector3(p.x, padY, p.z + 22), yaw: 0 };
      searchSpots.push({ p: new THREE.Vector3(p.x + 8, CITY_Y + 212, p.z), ph: 0.7 }, { p: new THREE.Vector3(p.x - 8, CITY_Y + 212, p.z), ph: 3.8 });
    } else if (p.id === 'rocket') {
      box(p.x, p.z, 12.7, -1, 0.5);
      box(p.x, p.z, 8, 0, 1.7);
      box(p.x, p.z, 6, 0, 5.1);
      box(p.x, p.z, 3.3, 5, 47.5);
      box(p.x, p.z, 6.2, 4.5, 16);
      rooftops.push(new THREE.Vector3(p.x + 4.5, CITY_Y + 0.1 + 5.1, p.z + 4.5));
      searchSpots.push({ p: new THREE.Vector3(p.x, CITY_Y + 3, p.z + 12), ph: 2.2 });
    }
  }
  const setWheel = (time: number) => {
    if (!wheel) return;
    const th = time * 0.11;
    wheel.obj.rotation.x = th;
    for (let k = 0; k < 16; k++) {
      // cabins hang from the rim and stay upright as it turns
      const a = k / 16 * Math.PI * 2 + th;
      tmpM.makeTranslation(wheel.hub.x, wheel.hub.y + Math.sin(a) * 26, wheel.hub.z - Math.cos(a) * 26).multiply(tmpM2.makeScale(0.8, 0.8, 0.8));
      wheel.cabs.set(k, tmpM);
    }
    wheel.cabs.done();
  };
  setWheel(0);
  // searchlights sweeping the night sky from the landmarks
  const search = (() => {
    const g = new THREE.CylinderGeometry(7, 0.7, 170, 16, 1, true).translate(0, 85, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOp: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y / 170.0; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uOp; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(vec3(1.0, 0.95, 0.8) * uOp * edge * (1.0 - vY) * (1.0 - vY) * 0.5, 1.0); }',
    });
    const im = new THREE.InstancedMesh(g, mat, Math.max(1, searchSpots.length));
    im.count = searchSpots.length; im.frustumCulled = false; im.visible = false; im.renderOrder = 3; group.add(im);
    return { im, mat };
  })();
  const sweep = (time: number) => {
    searchSpots.forEach((s, k) => {
      const a = time * 0.35 + s.ph, tilt = 0.32 + Math.sin(time * 0.23 + s.ph) * 0.12;
      tmpQ.setFromEuler(new THREE.Euler(Math.sin(a) * tilt, 0, Math.cos(a) * tilt));
      search.im.setMatrixAt(k, tmpM.compose(s.p, tmpQ, ONE));
    });
    search.im.instanceMatrix.needsUpdate = true;
  };
  sweep(0);

  // ---------------- traffic lights where three or four roads meet. Each junction runs its own
  // 30 s cycle: along-x green 8 s, amber 2, all red 5 (people cross), along-z green 8, amber 2, all red 5.
  const CYCLE = 30;
  const junction = new Map<number, number>();
  nodes.forEach((_, id) => { if (adj[id].length >= 4 || (adj[id].length === 3 && cityCore(nodes[id].x, nodes[id].z).tall >= 0.75)) junction.set(id, R() * CYCLE); });
  let t = 0;
  const phaseOf = (id: number) => { const o = junction.get(id); return o === undefined ? -1 : (t + o) % CYCLE; };
  /** 0 green, 1 amber, 2 red for traffic along axis (0 = x, 1 = z) */
  const lightFor = (id: number, axis: number) => { const ph = phaseOf(id); if (ph < 0) return 0; const q = axis === 0 ? ph : (ph + 15) % CYCLE; return q < 8 ? 0 : q < 10 ? 1 : 2; };
  /** seconds since the all-red "walk" began at this junction, or -1 */
  const walkSince = (id: number) => { const ph = phaseOf(id); if (ph < 0) return -1; return ph >= 10 && ph < 15 ? ph - 10 : ph >= 25 ? ph - 25 : -1; };
  const lights: { id: number; axis: number }[] = [];
  const lightMs: THREE.Matrix4[] = [];
  for (const [id] of junction) for (const n of adj[id]) {
    const J = nodes[id], N = nodes[n];
    const dx = Math.sign(J.x - N.x), dz = Math.sign(J.z - N.z);   // the way cars drive in
    const lx = dz, lz = -dx;                                       // their left (we drive on the left)
    const x = J.x - dx * (ROAD / 2 + 1.0) + lx * (ROAD / 2 + 0.7), z = J.z - dz * (ROAD / 2 + 1.0) + lz * (ROAD / 2 + 0.7);
    lights.push({ id, axis: dx !== 0 ? 0 : 1 });
    lightMs.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y + 0.1, z), tmpQ.setFromAxisAngle(UP, Math.atan2(-dx, -dz)).clone(), ONE));
  }
  const tlInst = new Inst(group, 'traffic_light', Math.max(1, lights.length), { shadow: false, tint: ['tl_red', 'tl_amber', 'tl_green'] });
  detail.push(...tlInst.meshes);
  lightMs.forEach((m, k) => tlInst.set(k, m)); tlInst.done();
  for (const im of tlInst.meshes) { im.count = lights.length; im.computeBoundingSphere(); im.frustumCulled = true; }
  const TL_ON = [new THREE.Color(4, 0.35, 0.25), new THREE.Color(4, 2.3, 0.2), new THREE.Color(0.3, 3.6, 0.9)];
  const TL_OFF = [new THREE.Color(0.22, 0.06, 0.06), new THREE.Color(0.22, 0.15, 0.04), new THREE.Color(0.04, 0.18, 0.08)];
  const TL_KEYS = ['tl_red', 'tl_amber', 'tl_green'];
  const paintLights = () => {
    lights.forEach((l, k) => { const st = lightFor(l.id, l.axis); const lit = st === 0 ? 2 : st === 1 ? 1 : 0; for (let q = 0; q < 3; q++) tlInst.color(k, TL_KEYS[q], q === lit ? TL_ON[q] : TL_OFF[q]); });
    tlInst.done();
  };

  // ---------------- street clutter: bins, post boxes, bus stops, bollards, plaza stalls; steam vents
  const clutter = new Map<string, THREE.Matrix4[]>();
  const addC = (nm: string, x: number, z: number, yaw: number, y = CITY_Y + 0.1) => { let l = clutter.get(nm); if (!l) clutter.set(nm, l = []); l.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE)); };
  const vents: THREE.Vector3[] = [];
  segs.forEach(([a, b], k) => {
    const A = nodes[a], B = nodes[b];
    const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z), px = dz, pz = -dx;
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    const lampSide = k % 2 ? 1 : -1, other = -lampSide;
    // a bin on the lamp side, a post box now and then on the other
    if (hi || k % 2 === 0) addC('litter_bin', mx + dx * 6 + px * lampSide * (ROAD / 2 + 0.7), mz + dz * 6 + pz * lampSide * (ROAD / 2 + 0.7), 0);
    if (k % 5 === 2) addC('post_box', mx - dx * 5 + px * other * (ROAD / 2 + 0.75), mz - dz * 5 + pz * other * (ROAD / 2 + 0.75), Math.atan2(-px * other, -pz * other));
    // bus stops face the road
    if (k % 7 === 3) addC('bus_stop', mx - dx * 3 + px * other * (ROAD / 2 + 0.85), mz - dz * 3 + pz * other * (ROAD / 2 + 0.85), Math.atan2(-px * other, -pz * other));
    if (k % (hi ? 6 : 10) === 1) vents.push(new THREE.Vector3(mx + dx * (R() * 10 - 5) + px * LANE * (R() < 0.5 ? 1 : -1), CITY_Y + 0.06, mz + dz * (R() * 10 - 5) + pz * LANE * (R() < 0.5 ? 1 : -1)));
  });
  {
    const P = plaza0();
    // bollards where the plaza meets the roads, market stalls in its corners
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let k = -2; k <= 2; k++) {
      if (k === 0) continue;
      addC('bollard', P.x + sx * (HB - 0.5) + sz * k * 2.2, P.z + sz * (HB - 0.5) + sx * k * 2.2, 0);
    }
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) addC('market_stall', P.x + sx * 11.2, P.z + sz * 11.2, Math.atan2(-sx, -sz) + Math.PI / 4 * 0);
    for (const v of vents) addC('street_vent', v.x, v.z, R() * 3, v.y - 0.04);
  }
  // ---------------- Version 23 street detail (Blender, tools/blender/city_detail.py): trees in grates along
  // the kerbs, hydrants, red phone boxes, bike racks, planters, and cafe tables outside cafes and bakeries
  const hydrants: { p: THREE.Vector3; t: number; cd: number }[] = [];
  const streetTrees: THREE.Matrix4[] = [];
  segs.forEach(([a, b], k) => {
    const A = nodes[a], B = nodes[b];
    const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z), px = dz, pz = -dx;
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    const lampSide = k % 2 ? 1 : -1, other = -lampSide;
    const at = (u: number, side: number, off: number) => [mx + dx * u + px * side * (ROAD / 2 + off), mz + dz * u + pz * side * (ROAD / 2 + off)];
    const face = (side: number) => Math.atan2(-px * side, -pz * side);
    if (k % (hi ? 2 : 3) === 0) for (const [u, sd] of [[11.5, lampSide], [-11.5, other]] as const) {
      const [x, z] = at(u, sd, 1.15);
      addC('tree_grate', x, z, 0, CITY_Y + 0.1);
      const sc = 0.42 + R() * 0.12;
      streetTrees.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y + 0.1, z), tmpQ.setFromAxisAngle(UP, R() * 6.28).clone(), new THREE.Vector3(sc, sc, sc)));
    }
    if (k % 3 === 1) { const [x, z] = at(2.5, other, 0.45); addC('hydrant', x, z, face(other)); hydrants.push({ p: new THREE.Vector3(x, CITY_Y + 0.1, z), t: 0, cd: 0 }); }
    if (k % 11 === 5) { const [x, z] = at(8.5, lampSide, 0.9); addC('phone_box', x, z, face(lampSide)); collide(new THREE.Box3(new THREE.Vector3(x - 0.55, CITY_Y, z - 0.55), new THREE.Vector3(x + 0.55, CITY_Y + 2.6, z + 0.55))); }
    if (k % 13 === 7) { const [x, z] = at(-8.5, lampSide, 0.75); addC('bike_rack', x, z, face(lampSide) + Math.PI / 2); }
    if (k % 9 === 4) { const [x, z] = at(8, other, 0.8); addC('planter', x, z, face(other) + Math.PI / 2); }
  });
  {
    // cafe tables outside the PIZZA, CAFE, BAKERY and ICE CREAM shops
    const cafeIdx = new Set([0, 2, 3, 12]);
    shopMats.forEach((m, k) => {
      if (!cafeIdx.has(signIdx[k]) || (!hi && k % 2)) return;
      for (const sx of [-1.7, 1.7]) {
        tmpV.set(sx, 0, 1.25).applyMatrix4(m);
        addC('cafe_set', tmpV.x, tmpV.z, R() * 0.6 - 0.3, CITY_Y + 0.1);
      }
    });
  }
  if (streetTrees.length) {
    const st = new Inst(group, 'round_tree', streetTrees.length, { shadow: hi });
    streetTrees.forEach((m, k) => st.set(k, m)); st.done(); for (const im of st.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
    detail.push(...st.meshes);
  }
  // ---------------- facades: fire escapes up the brick buildings, balconies on the flats, and window
  // cleaners' cradles on the tall glass towers
  const fireMs: THREE.Matrix4[] = [], balcMs: THREE.Matrix4[] = [];
  const cradles: { pos: THREE.Vector3; n: THREE.Vector3; yaw: number; y0: number; y1: number; u: number; dir: number; wave: number; said: number }[] = [];
  for (const f of facades) {
    const free = [0, 1, 2, 3].filter((i) => !f.used.includes(i));
    if (!free.length) continue;
    const fi = free[Math.floor(R() * free.length)];
    const [fx, fz, ext] = f.faces[fi];
    const yaw = Math.atan2(fx, fz);
    const wx = f.c.x + fx * ext, wz = f.c.z + fz * ext;
    const span = fx ? f.tb.max.z - f.tb.min.z : f.tb.max.x - f.tb.min.x;
    const top = f.tb.max.y;
    if (f.name.startsWith('brick')) {
      for (let y = CITY_Y + 3; y + 3.5 < top - 0.5; y += 3.5) fireMs.push(new THREE.Matrix4().compose(new THREE.Vector3(wx, y, wz), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE));
    } else if (f.name === 'tower_mid_a' || f.name === 'tower_low_b' || f.name === 'tower_low_a') {
      const cols = Math.min(3, Math.floor(span / 5.5));
      for (let y = CITY_Y + 9; y < top - 3; y += 6) for (let q = 0; q < cols; q++) {
        const u = (q - (cols - 1) / 2) * 5.5;
        balcMs.push(new THREE.Matrix4().compose(new THREE.Vector3(wx + (fz ? u : 0), y, wz + (fx ? u : 0)), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE));
      }
    } else if ((f.name === 'tower_glass' || f.name === 'tower_stepped') && cradles.length < (hi ? 10 : 5) && top - CITY_Y > 60) {
      cradles.push({ pos: new THREE.Vector3(wx + fx * 0.05, 0, wz + fz * 0.05), n: new THREE.Vector3(fx, 0, fz), yaw, y0: CITY_Y + 12, y1: Math.min(top - 4, CITY_Y + 90), u: R(), dir: R() < 0.5 ? 1 : -1, wave: 0, said: 0 });
    }
  }
  const fireInst = new Inst(group, 'fire_escape', Math.max(1, fireMs.length), { shadow: hi });
  fireMs.forEach((m, k) => fireInst.set(k, m)); fireInst.done();
  const balcInst = new Inst(group, 'balcony', Math.max(1, balcMs.length), { shadow: false });
  balcMs.forEach((m, k) => balcInst.set(k, m)); balcInst.done();
  for (const [inst, n] of [[fireInst, fireMs.length], [balcInst, balcMs.length]] as const) for (const im of inst.meshes) { im.count = n; im.computeBoundingSphere(); im.frustumCulled = true; }
  detail.push(...fireInst.meshes, ...balcInst.meshes);
  const cradleInst = new Inst(group, 'cradle', Math.max(1, cradles.length), { shadow: false, tint: ['tint'] });
  const overalls = ['#ff8514', '#2f7fe0', '#3fa34d', '#ffd23a'].map((c) => new THREE.Color(c));
  cradles.forEach((_, k) => cradleInst.color(k, 'tint', overalls[k % overalls.length]));
  for (const im of cradleInst.meshes) im.count = cradles.length;
  const cableGeo = new THREE.BufferGeometry(); cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(Math.max(1, cradles.length) * 12), 3));
  const cables = new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: '#30343c' })); cables.frustumCulled = false; group.add(cables);
  const moveCradles = (dt: number, cam: THREE.Vector3, player: THREE.Vector3 | null) => {
    const cp = cableGeo.attributes.position as THREE.BufferAttribute;
    cradles.forEach((c, k) => {
      const near = player ? Math.hypot(player.x - c.pos.x, player.z - c.pos.z) < 32 && Math.abs(player.y - (c.y0 + (c.y1 - c.y0) * c.u)) < 22 : false;
      if (near) {
        c.wave += dt;
        if (c.said <= 0) { c.said = 40; ev.fn?.('word', new THREE.Vector3(c.pos.x + c.n.x * 2, c.y0 + (c.y1 - c.y0) * c.u + 3, c.pos.z + c.n.z * 2), 'HELLO UP THERE!'); }
      } else {
        c.wave = 0;
        c.u += c.dir * dt * 0.6 / (c.y1 - c.y0);
        if (c.u > 1) { c.u = 1; c.dir = -1; } else if (c.u < 0) { c.u = 0; c.dir = 1; }
      }
      c.said = Math.max(0, c.said - dt);
      const y = c.y0 + (c.y1 - c.y0) * c.u;
      const sway = near ? Math.sin(c.wave * 6) * 0.12 : Math.sin(t * 0.7 + k) * 0.03;
      tmpQ.setFromEuler(new THREE.Euler(0, c.yaw, sway));
      cradleInst.set(k, tmpM.compose(tmpV.set(c.pos.x, y, c.pos.z), tmpQ, ONE));
      const sx = Math.cos(c.yaw) * 1.9, sz = -Math.sin(c.yaw) * 1.9;
      const ox = c.n.x * 0.4, oz = c.n.z * 0.4;
      cp.setXYZ(k * 4, c.pos.x + sx + ox, y + 1.05, c.pos.z + sz + oz); cp.setXYZ(k * 4 + 1, c.pos.x + sx + ox, c.y1 + 6, c.pos.z + sz + oz);
      cp.setXYZ(k * 4 + 2, c.pos.x - sx + ox, y + 1.05, c.pos.z - sz + oz); cp.setXYZ(k * 4 + 3, c.pos.x - sx + ox, c.y1 + 6, c.pos.z - sz + oz);
    });
    cradleInst.done(); cp.needsUpdate = true;
    void cam;
  };
  moveCradles(0, new THREE.Vector3(), null);
  function plaza0() { return new THREE.Vector3(plazaCell.x, CITY_Y, plazaCell.z); }
  const stallTint = ['#e23a3a', '#2f7fe0', '#3fa34d', '#ff8514'].map((c) => new THREE.Color(c));
  for (const [nm, mats] of clutter) {
    const ci = new Inst(group, nm, mats.length, { shadow: nm === 'bus_stop' || nm === 'market_stall', tint: nm === 'market_stall' ? ['awning'] : undefined });
    detail.push(...ci.meshes);
    mats.forEach((m, k) => { ci.set(k, m); if (nm === 'market_stall') ci.color(k, 'awning', stallTint[k % 4]); });
    ci.done(); for (const im of ci.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
  }

  // ---------------- soft pools of lamplight on the pavement at night (brighter on wet roads)
  const poolTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv);
  })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: new THREE.Color('#ffd89a'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), poolMat, Math.max(1, lampMs.length));
  lampMs.forEach((m, k) => { tmpV.set(0, 0.16, 2.0).applyMatrix4(m); pools.setMatrixAt(k, tmpM.makeTranslation(tmpV.x, CITY_Y + 0.16, tmpV.z)); });
  pools.instanceMatrix.needsUpdate = true; pools.computeBoundingSphere(); pools.visible = false; pools.renderOrder = 2; group.add(pools);

  // ---------------- flags round the plaza and banners on the lamp posts, rippling in the wind
  const clothU = { uT: { value: 0 } };
  const clothTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 80; const g = cv.getContext('2d')!;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 80);
    g.fillStyle = '#d0d0d0'; g.fillRect(0, 30, 128, 20);
    g.fillStyle = '#ffffff'; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 9 : 22; g.lineTo(64 + Math.cos(a) * r, 40 + Math.sin(a) * r); }
    g.fill(); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  })();
  const clothMat = new THREE.MeshToonMaterial({ color: '#ffffff', map: clothTex, gradientMap: worldToonGrad, side: THREE.DoubleSide });
  clothMat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = clothU.uT;
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
      float amp = uv.x;
      transformed.z += sin(uT * 5.5 + uv.x * 5.0 + ph) * 0.22 * amp + sin(uT * 9.0 + uv.y * 3.0 + ph) * 0.05 * amp;
      transformed.y += sin(uT * 4.0 + uv.x * 3.0 + ph) * 0.06 * amp;`);
  };
  {
    const flagG = new THREE.PlaneGeometry(2.4, 1.5, 12, 4); flagG.translate(1.2, 0, 0);
    const banG = new THREE.PlaneGeometry(2.0, 0.8, 10, 2); banG.translate(1.0, 0, 0); banG.rotateZ(-Math.PI / 2);
    const P = plaza0();
    const flagCols = ['#e23a3a', '#2f7fe0', '#ffd23a', '#3fa34d', '#ff8514', '#9a5fd0', '#56c6d8', '#ff6fae'].map((c) => new THREE.Color(c));
    const poleMs: THREE.Matrix4[] = [], flagMs: THREE.Matrix4[] = [];
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.72, 0.72], [-0.72, 0.72], [0.72, -0.72], [-0.72, -0.72]]) {
      const x = P.x + sx * 13.3, z = P.z + sz * 13.3;
      poleMs.push(new THREE.Matrix4().makeTranslation(x, CITY_Y + 0.1, z));
      flagMs.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.08, CITY_Y + 8.2, z), tmpQ.setFromAxisAngle(UP, -0.35).clone(), ONE));
    }
    const pi = new Inst(group, 'flagpole', poleMs.length); poleMs.forEach((m, k) => pi.set(k, m)); pi.done();
    const banMs: THREE.Matrix4[] = [];
    lampMs.forEach((m, k) => { if (k % 2) return; tmpV.set(0.12, 5.3, 0).applyMatrix4(m); banMs.push(new THREE.Matrix4().compose(tmpV.clone(), new THREE.Quaternion().setFromRotationMatrix(m), ONE)); });
    const flags = new THREE.InstancedMesh(flagG, clothMat, flagMs.length);
    flagMs.forEach((m, k) => { flags.setMatrixAt(k, m); flags.setColorAt(k, flagCols[k % flagCols.length]); });
    const bans = new THREE.InstancedMesh(banG, clothMat, Math.max(1, banMs.length));
    const banCols = ['#d8282e', '#ffffff', '#ff8514', '#40c8e8'].map((c) => new THREE.Color(c));
    banMs.forEach((m, k) => { bans.setMatrixAt(k, m); bans.setColorAt(k, banCols[k % banCols.length]); });
    bans.count = banMs.length;
    for (const im of [flags, bans]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); im.frustumCulled = false; im.castShadow = false; group.add(im); }
  }

  // ---------------- the big screen on the tower beside the plaza
  const screen = (() => {
    const P = plaza0();
    let best: { tb: THREE.Box3; fx: number; fz: number; c: Cell } | null = null;
    for (const [di, dj] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const c = cellAt.get(`${plazaCell.i + di},${plazaCell.j + dj}`);
      if (!c || c.kind !== 'tower') continue;
      const tb = towerBoxes.find((b) => b.containsPoint(tmpV.set(c.x, CITY_Y + 10, c.z)));
      if (!tb || tb.max.y - CITY_Y < 34) continue;
      best = { tb, fx: -di, fz: -dj, c }; break;
    }
    if (!best) return null;
    const { tb, fx, fz, c } = best;
    const ext = fx > 0 ? tb.max.x - c.x : fx < 0 ? c.x - tb.min.x : fz > 0 ? tb.max.z - c.z : c.z - tb.min.z;
    const pos = new THREE.Vector3(c.x + fx * (ext + 0.5), CITY_Y + 21, c.z + fz * (ext + 0.5));
    const yaw = Math.atan2(fx, fz);
    const frame = prop('big_screen'); frame.position.copy(pos); frame.rotation.y = yaw; group.add(frame);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 288;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.15, 1.15, 1.15) });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), mat);
    plane.position.copy(pos).add(new THREE.Vector3(fx * 0.28, 0, fz * 0.28)); plane.rotation.y = yaw; group.add(plane);
    const rt = new THREE.WebGLRenderTarget(384, 216);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const liveMat = new THREE.MeshBasicMaterial({ map: rt.texture, color: new THREE.Color(1.1, 1.1, 1.1) });
    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 1500);
    return { cv, g: cv.getContext('2d')!, tex, mat, liveMat, plane, rt, cam, pos, page: -1, draw: 0, live: false, camT: 0 };
  })();
  const drawScreen = (page: number, k: number, night: number) => {
    if (!screen) return;
    const g = screen.g, W = 512, H = 288;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, night ? '#14204a' : '#2a6fd6'); grd.addColorStop(1, night ? '#3a1a5a' : '#8fd0ff');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const pop = 1 + Math.max(0, 1 - k * 3) * 0.25;
    if (page === 0) {
      // skyline, sun and the welcome
      g.fillStyle = night ? '#fff3c0' : '#ffe24a'; g.beginPath(); g.arc(400, 80, 34, 0, 7); g.fill();
      g.fillStyle = night ? '#0c1330' : '#1d2b6b';
      for (let i = 0; i < 14; i++) { const h = 40 + ((i * 53) % 90); g.fillRect(i * 38, H - h - 40, 32, h); }
      g.fillStyle = '#f4f4f6'; g.font = `900 ${Math.round(40 * pop)}px system-ui, sans-serif`; g.fillText('WELCOME TO', W / 2, 70);
      g.fillStyle = '#ffffff'; g.font = `900 ${Math.round(54 * pop)}px system-ui, sans-serif`; g.strokeStyle = '#d8282e'; g.lineWidth = 8; g.strokeText('HARBOUR CITY', W / 2, 128); g.fillText('HARBOUR CITY', W / 2, 128);
    } else if (page === 2) {
      let b: Record<string, number> = {}; try { b = JSON.parse(localStorage.getItem('skyforge.best') || '{}'); } catch { /* */ }
      g.fillStyle = '#ffffff'; g.font = '900 34px system-ui, sans-serif'; g.fillText('SKY RING RACE', W / 2, 62);
      g.fillStyle = '#ffe24a'; g.font = `900 ${Math.round(64 * pop)}px system-ui, sans-serif`;
      g.fillText(b.race ? `BEST ${b.race.toFixed(1)} s` : 'CAN YOU WIN?', W / 2, 140);
      g.fillStyle = '#ffffff'; g.font = '700 26px system-ui, sans-serif'; g.fillText(b.race ? 'Can Rocket Ronnie beat it?' : 'Fly through all 12 rings!', W / 2, 200);
    } else {
      g.fillStyle = '#ffffff'; g.font = '900 30px system-ui, sans-serif'; g.fillText('HARBOUR CITY NEWS', W / 2, 52);
      g.fillStyle = '#ffe24a'; g.font = `900 ${Math.round(40 * pop)}px system-ui, sans-serif`; g.fillText('ROCKET SUIT SPOTTED!', W / 2, 118);
      g.fillStyle = '#ffffff'; g.font = '700 24px system-ui, sans-serif'; g.fillText(night ? 'Seen flying over the city tonight' : 'Seen flying over the harbour today', W / 2, 168);
    }
    // ticker
    g.fillStyle = '#d8282e'; g.fillRect(0, H - 40, W, 40);
    g.fillStyle = '#ffffff'; g.font = '800 22px system-ui, sans-serif'; g.textAlign = 'left';
    const msg = 'ROCKET RONNIE\'S ADVENTURES  ★  FOUNTAIN PLAZA MARKET OPEN TODAY  ★  WAVE TO THE ROCKET SUIT!  ★  ';
    const w = g.measureText(msg).width, x0 = -((t * 60) % w);
    g.fillText(msg + msg, x0, H - 19);
    screen.tex.needsUpdate = true;
  };

  // ---------------- steam from the street vents
  const steam = (() => {
    const N = vents.length * 6;
    const pos = new Float32Array(N * 3), life = new Float32Array(N);
    for (let i = 0; i < N; i++) life[i] = Math.random();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uCol: { value: new THREE.Color('#e9eef4') }, uScale: { value: 300 } }]),
      vertexShader: `attribute float aLife; varying float vA; uniform float uScale;
        #include <fog_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = (0.8 + aLife * 2.6) * uScale / -mvPosition.z; vA = sin(aLife * 3.14159) * 0.42;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 uCol; varying float vA;
        #include <fog_pars_fragment>
        void main() { vec2 c = gl_PointCoord - 0.5; float d = dot(c, c) * 4.0; if (d > 1.0) discard; gl_FragColor = vec4(uCol, vA * (1.0 - d));
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; group.add(pts);
    return { pts, pos, life, g, m };
  })();

  // ---------------- warm sunbeams slanting into the streets (sunny skies only)
  const beams = (() => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOp: { value: 0 }, uCol: { value: new THREE.Color('#ffd9a0') } },
      vertexShader: `varying float vEdge; varying float vH; void main() { vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        vec3 v = normalize(cameraPosition - wp.xyz); vEdge = abs(dot(n, v)); vH = uv.y; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uOp; uniform vec3 uCol; varying float vEdge; varying float vH;
        void main() { float a = pow(vEdge, 2.5) * smoothstep(0.0, 0.25, vH) * (1.0 - smoothstep(0.55, 1.0, vH)); gl_FragColor = vec4(uCol * a * uOp, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
    const geo = new THREE.CylinderGeometry(3.2, 4.2, 120, 12, 1, true).translate(0, 60, 0);
    const spots: THREE.Vector3[] = [];
    for (const [id] of junction) if (R() < 0.16) spots.push(nodes[id].clone());
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
    im.count = spots.length; im.frustumCulled = false; im.visible = false; im.renderOrder = 3; group.add(im);
    return { im, mat, spots };
  })();
  const aimBeams = (sunDir: THREE.Vector3) => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(sunDir.x * 0.55, 1, sunDir.z * 0.55).normalize());   // steep, so the beams fall into the streets
    beams.spots.forEach((p, k) => beams.im.setMatrixAt(k, tmpM.compose(tmpV.set(p.x, CITY_Y, p.z), q, ONE)));
    beams.im.instanceMatrix.needsUpdate = true;
  };

  // ---------------- traffic
  const NCAR = hi ? 160 : 72;
  const types = [{ name: 'car', n: Math.round(NCAR * 0.7), speed: 11, L: 4.2 }, { name: 'van', n: Math.round(NCAR * 0.15), speed: 9.5, L: 6 }, { name: 'bus', n: Math.round(NCAR * 0.15), speed: 8, L: 10 }];
  const carInst = types.map((t) => new Inst(group, t.name, t.n, { shadow: false, tint: ['car_paint'] }));
  const paints = ['#e23a3a', '#2f7fe0', '#ffd23a', '#f4f4f6', '#3fa34d', '#ff8514', '#1d2b6b', '#9a5fd0', '#2b2f3a', '#56c6d8'].map((c) => new THREE.Color(c));
  const cars: Car[] = [];
  types.forEach((t, ti) => {
    for (let k = 0; k < t.n; k++) {
      const [a, b] = segs[Math.floor(R() * segs.length)];
      const fw = R() < 0.5;
      const sp = t.speed * (0.85 + R() * 0.3);
      cars.push({ a: fw ? a : b, b: fw ? b : a, s: R() * (G - 16), len: G - 10, speed: sp, v: sp, L: t.L, honkT: 0, beep: 0, turn: null, type: ti, slot: k, pos: new THREE.Vector3(), yaw: 0 });
      if (ti === 0) carInst[0].color(k, 'car_paint', paints[k % paints.length]);
    }
  });
  carInst.forEach((c) => c.done());
  // headlight beams on the road at night
  const beamTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d')!;
    const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(26, 128); g.lineTo(38, 128); g.lineTo(64, 0); g.lineTo(0, 0); g.closePath(); g.fill();
    return new THREE.CanvasTexture(cv);
  })();
  const headMat = new THREE.MeshBasicMaterial({ map: beamTex, color: new THREE.Color('#fff1c4'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const headG = new THREE.PlaneGeometry(4.6, 11).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const heads = new THREE.InstancedMesh(headG, headMat, cars.length);
  heads.frustumCulled = false; heads.visible = false; heads.renderOrder = 2; group.add(heads);
  const tailMat = propMat('tail') as THREE.MeshBasicMaterial | undefined;
  const laneDir = new THREE.Vector3(), laneLeft = new THREE.Vector3();
  /** a point on the lane from node a to node b, s metres from the start of the straight part */
  const lanePoint = (a: number, b: number, s: number, out: THREE.Vector3) => {
    const A = nodes[a], B = nodes[b];
    laneDir.subVectors(B, A).normalize(); laneLeft.set(laneDir.z, 0, -laneDir.x);
    return out.copy(A).addScaledVector(laneDir, 5 + s).addScaledVector(laneLeft, LANE);
  };
  const pickNext = (from: number, at: number) => {
    const opts = adj[at].filter((n) => n !== from);
    return opts.length ? opts[Math.floor(Math.random() * opts.length)] : from;
  };

  // ---------------- people: walkers loop their block, a crowd circles the fountain, and some wait at
  // the crossings and cross when the lights all turn red
  const NPED = hi ? 540 : 240;
  const NPLAZA = hi ? 30 : 16, NCROSS = hi ? 96 : 40;
  const tintKeys = ['ped_cloth', 'ped_skin', 'ped_hair', 'ped_pants'];
  const pBody = new Inst(group, 'ped_body', NPED, { tint: tintKeys });
  const pLeg = new Inst(group, 'ped_leg', NPED * 2, { tint: tintKeys });
  const pArm = new Inst(group, 'ped_arm', NPED, { tint: tintKeys });
  const cloth = ['#e23a3a', '#2f7fe0', '#ffd23a', '#3fa34d', '#ff8514', '#9a5fd0', '#f4f4f6', '#56c6d8', '#ff6fae', '#1d2b6b'].map((c) => new THREE.Color(c));
  const skin = ['#f5d0b5', '#e8b48f', '#c98d63', '#9a643f', '#6e4428', '#f0c4a4'].map((c) => new THREE.Color(c));
  const hair = ['#2a1d15', '#5a3a22', '#c9a25a', '#1a1a1e', '#a0522d', '#d8d8d8'].map((c) => new THREE.Color(c));
  const pants = ['#2f4f86', '#22242a', '#7a6a4f', '#5b6272', '#3a5a3a', '#2f4f86'].map((c) => new THREE.Color(c));
  const peds: Ped[] = [];
  const jids = [...junction.keys()];
  const walkCells = cells.filter((c) => !c.poi);
  // busier streets downtown and in the old town, so there is always a crowd where the suit lands
  const busyCells = walkCells.filter((c) => Math.hypot(c.x - DISTRICTS[0].x, c.z - DISTRICTS[0].z) < 190 || Math.hypot(c.x - DISTRICTS[1].x, c.z - DISTRICTS[1].z) < 110);
  const extras: { acc: number[]; ph: THREE.Color; ac: THREE.Color; phone: boolean }[] = [];
  for (let k = 0; k < NPED; k++) {
    const atPlaza = k < NPLAZA, crosser = !atPlaza && k < NPLAZA + NCROSS && jids.length > 0;
    const pool = busyCells.length && R() < 0.5 ? busyCells : walkCells;
    const cell = atPlaza ? plazaCell : pool[Math.floor(R() * pool.length)];
    const pc = cloth[Math.floor(R() * cloth.length)], ps = skin[Math.floor(R() * skin.length)], ph = hair[Math.floor(R() * hair.length)], pp = pants[Math.floor(R() * pants.length)];
    // Version 23 extras: some kids, hair styles, hats, bags, glasses (all Blender props)
    const kidK = R() < (atPlaza || crosser ? 0.1 : 0.15) ? 0.66 + R() * 0.08 : 1;
    const accK: number[] = [];
    const hr = R();
    if (hr < 0.22) accK.push(2); else if (hr < 0.36) accK.push(3); else if (hr < 0.44) accK.push(4);
    if (!accK.includes(3) && !accK.includes(4)) { const ht = R(); if (ht < 0.18) accK.push(0); else if (ht < 0.26) accK.push(1); }
    if (R() < (kidK < 1 ? 0.4 : 0.18)) accK.push(5); else if (kidK === 1 && R() < 0.12) accK.push(6);
    if (kidK === 1 && R() < 0.14) accK.push(7);
    for (const inst of [pBody, pArm]) { inst.color(k, 'ped_cloth', pc); inst.color(k, 'ped_skin', ps); inst.color(k, 'ped_hair', ph); inst.color(k, 'ped_pants', pp); }
    for (const l of [k * 2, k * 2 + 1]) { pLeg.color(l, 'ped_pants', pp); }
    let cross: Ped['cross'] = null;
    if (crosser) {
      const id = jids[Math.floor(R() * jids.length)], n = adj[id][Math.floor(R() * adj[id].length)];
      const J = nodes[id], N = nodes[n];
      const dx = Math.sign(N.x - J.x), dz = Math.sign(N.z - J.z);
      cross = { id, cx: J.x + dx * 7, cz: J.z + dz * 7, px: dz, pz: -dx, dx, dz, side: R() < 0.5 ? 1 : -1, walk: false, u: 0, jit: (R() - 0.5) * 2.4 };
    }
    peds.push({ cross, cell, u: R() * 100, dir: R() < 0.5 ? 1 : -1, speed: 1.0 + R() * 0.6, phase: R() * 6.28, yaw: 0, pos: new THREE.Vector3(), still: !crosser && R() < 0.1, ring: atPlaza ? 7.5 + R() * 4.5 : 0, wave: 0, hop: 0, slot: k,
      kid: kidK, acc: [], phone: -1, off: new THREE.Vector3(), ga: (R() - 0.5) * 1.2, gr: 3.8 + R() * 2.8, hi5: 0, selfie: 0, moving: false });
    extras.push({ acc: accK, ph, ac: cloth[Math.floor(R() * cloth.length)], phone: R() < 0.3 });
  }
  pBody.done(); pLeg.done(); pArm.done();
  // ---- Version 23: accessories, phones and dogs (Blender props from city_detail.glb), one instanced mesh each
  const ACC = ['acc_cap', 'acc_beanie', 'acc_ponytail', 'acc_longhair', 'acc_bun', 'acc_backpack', 'acc_bag', 'acc_glasses'];
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const accCount = ACC.map((_, i) => extras.filter((e) => e.acc.includes(i)).length);
  const accInst = ACC.map((n, i) => new Inst(group, n, Math.max(1, accCount[i]), { tint: ['ped_cloth', 'ped_hair'] }));
  const accUsed = ACC.map(() => 0);
  const phoneInst = new Inst(group, 'acc_phone', Math.max(1, extras.filter((e) => e.phone).length));
  let phones = 0;
  for (const inst of [...accInst, phoneInst]) for (let i = 0; i < inst.count; i++) inst.set(i, ZERO);
  extras.forEach((e, k) => {
    const p = peds[k];
    for (const i of e.acc) {
      const s = accUsed[i]++;
      accInst[i].color(s, 'ped_cloth', e.ac); accInst[i].color(s, 'ped_hair', e.ph);
      p.acc.push({ inst: accInst[i], s });
    }
    if (e.phone) p.phone = phones++;
  });
  for (const inst of [...accInst, phoneInst]) inst.done();
  // dogs out for a walk with grown-up walkers
  const NDOG = hi ? 26 : 12;
  const owners = peds.filter((p) => !p.cross && !p.ring && !p.still && p.kid === 1);
  const furs = ['#c98d4a', '#f2ede2', '#2a2420', '#8a5a32', '#d8c08a', '#6b6f78'].map((c) => new THREE.Color(c));
  const dogs = Array.from({ length: Math.min(NDOG, owners.length) }, (_, k) => ({ o: owners[Math.floor(k * owners.length / NDOG)], slot: k, hop: 0, cd: 0, yaw: 0, ph: R() * 6.28, sz: 0.85 + R() * 0.35 }));
  const dogInst = new Inst(group, 'dog_body', Math.max(1, dogs.length), { tint: ['dog_fur'] });
  const dogLeg = new Inst(group, 'dog_leg', Math.max(1, dogs.length) * 4, { tint: ['dog_fur'] });
  dogs.forEach((d) => { const c = furs[Math.floor(R() * furs.length)]; dogInst.color(d.slot, 'dog_fur', c); for (let l = 0; l < 4; l++) dogLeg.color(d.slot * 4 + l, 'dog_fur', c); });
  dogInst.done(); dogLeg.done();
  // water from burst hydrants, and phone camera flashes in a selfie crowd
  const NJET = 3, PJ = hi ? 160 : 90;
  const jetPos = new Float32Array(NJET * PJ * 3).fill(-9999);
  const jetG = new THREE.BufferGeometry(); jetG.setAttribute('position', new THREE.BufferAttribute(jetPos, 3));
  const dropTex = poolTexFn();
  const jetPts = new THREE.Points(jetG, new THREE.PointsMaterial({ map: dropTex, color: new THREE.Color('#e4f6ff'), size: 0.55, transparent: true, opacity: 0.9, depthWrite: false }));
  jetPts.frustumCulled = false; group.add(jetPts);
  const jetSeed = Array.from({ length: PJ }, (_, i) => ({ a: Math.random() * 6.28, sp: i % 3 === 0 ? 0.05 + Math.random() * 0.25 : 0.5 + Math.random() * 1.1, up: i % 3 === 0 ? 9 + Math.random() * 2 : 6 + Math.random() * 3, o: Math.random() }));
  const NFL = 14;
  const flPos = new Float32Array(NFL * 3).fill(-9999);
  const flG = new THREE.BufferGeometry(); flG.setAttribute('position', new THREE.BufferAttribute(flPos, 3));
  const flPts = new THREE.Points(flG, new THREE.PointsMaterial({ map: dropTex, color: new THREE.Color('#ffffff'), size: 1.1, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flPts.frustumCulled = false; group.add(flPts);
  const flLife = new Float32Array(NFL); let flNext = 0;
  const tmpB = new THREE.Vector3(), lastP = new THREE.Vector3(1e9, 0, 0), goalV = new THREE.Vector3(), handV = new THREE.Vector3(), scaleV = new THREE.Vector3();
  let maxFall = 0, wasDown = true, anchorOn = false;
  const anchor = new THREE.Vector3();
  const KERB = ROAD / 2 + 0.9;
  /** where a person is: pavement loop, round the fountain, or on/at a crossing */
  const pedPoint = (p: Ped, out: THREE.Vector3) => {
    const x = p.cross;
    if (x) {
      const off = x.walk ? x.side * KERB * (1 - 2 * x.u) : x.side * KERB;
      return out.set(x.cx + x.px * off + x.dx * x.jit * (x.walk ? 0.35 : 1), CITY_Y + 0.1, x.cz + x.pz * off + x.dz * x.jit * (x.walk ? 0.35 : 1));
    }
    const c = p.cell!;
    if (p.ring) { const a = p.u / p.ring; return out.set(c.x + Math.cos(a) * p.ring, CITY_Y + 0.1, c.z + Math.sin(a) * p.ring); }
    const L = WALK * 8;
    let u = ((p.u % L) + L) % L;
    const side = Math.floor(u / (WALK * 2)); u -= side * WALK * 2;
    const q = u - WALK;
    if (side === 0) out.set(c.x + q, 0, c.z - WALK);
    else if (side === 1) out.set(c.x + WALK, 0, c.z + q);
    else if (side === 2) out.set(c.x - q, 0, c.z + WALK);
    else out.set(c.x - WALK, 0, c.z - q);
    out.y = CITY_Y + 0.1;
    return out;
  };

  // ---------------- pigeons (they clatter up and circle when the suit comes close) and balloons
  const flockHomes: THREE.Vector3[] = [];
  { const P = plaza0(); flockHomes.push(new THREE.Vector3(P.x + 6.5, CITY_Y + 0.12, P.z + 3), new THREE.Vector3(P.x - 5, CITY_Y + 0.12, P.z - 6.5)); }
  for (const c of cells) if (c.kind === 'park' && flockHomes.length < (hi ? 8 : 5)) flockHomes.push(new THREE.Vector3(c.x + (R() - 0.5) * 8, CITY_Y + 0.12, c.z + (R() - 0.5) * 8));
  const PER = hi ? 9 : 6;
  const birds: { f: number; ox: number; oz: number; tx: number; tz: number; x: number; z: number; yaw: number; peck: number; r: number; h: number; ang: number; slot: number }[] = [];
  const flocks = flockHomes.map((home) => ({ home, flyT: 0, armed: true }));
  flockHomes.forEach((h, f) => { for (let k = 0; k < PER; k++) { const ox = (R() - 0.5) * 4, oz = (R() - 0.5) * 4; birds.push({ f, ox, oz, tx: ox, tz: oz, x: ox, z: oz, yaw: R() * 6.28, peck: R() * 5, r: 5 + R() * 5, h: R() * 10, ang: R() * 6.28, slot: birds.length }); } });
  const bInst = new Inst(group, 'pigeon', birds.length, { shadow: false });
  const wInst = new Inst(group, 'pigeon_wing', birds.length * 2, { shadow: false });
  const NB = hi ? 14 : 7;
  const balloonInst = new Inst(group, 'balloon', NB, { shadow: false, tint: ['balloon'] });
  const balloonCols = ['#e23a3a', '#ffd23a', '#2f7fe0', '#3fa34d', '#ff6fae', '#ff8514', '#9a5fd0'].map((c) => new THREE.Color(c));
  const seller = plaza0().add(new THREE.Vector3(10.5, 0, -2));
  const balloons = Array.from({ length: NB }, (_, k) => ({ p: new THREE.Vector3(seller.x, CITY_Y + 0.4 + k * 12, seller.z), wait: 0, ph: R() * 6.28, sp: 1.2 + R() * 0.7 }));
  balloons.forEach((_, k) => balloonInst.color(k, 'balloon', balloonCols[k % balloonCols.length]));
  balloonInst.done();

  const lampMat = propMat('streetlight') as THREE.MeshBasicMaterial | undefined;
  const shopGlass = propMat('shop_glass') as THREE.MeshToonMaterial | undefined;
  let pedsOn = true, carsOn = true, lightT = 0, night = 0, rain = 0, hornT = 3, screenT = 0, cheerCd = 0, highT = 0;
  const prev = new THREE.Vector3(), legM = new THREE.Matrix4(), bodyM = new THREE.Matrix4(), rotZ = new THREE.Matrix4();
  const hipL = new THREE.Vector3(-0.1, 0.88, 0), hipR = new THREE.Vector3(0.1, 0.88, 0), shoulder = new THREE.Vector3(0.28, 1.4, 0);
  const segKey = (a: number, b: number) => a * 4096 + b;
  const onSeg = new Map<number, Car[]>();
  paintLights();

  return {
    towerBoxes, plaza, landmarks, craneSpots,
    onEvent(fn: CityEventFn) { ev.fn = fn; },
    dbg: { hydrants, peds, dogs, cars },
    lair,
    setSky(p: SkyPreset, sunDir: THREE.Vector3) {
      night = p.night || 0; rain = p.rain || 0;
      if (lampMat?.userData.base) lampMat.color.copy(lampMat.userData.base).multiplyScalar(night > 0 ? 3.4 : 1);
      if (tailMat?.userData.base) tailMat.color.copy(tailMat.userData.base).multiplyScalar(night > 0 ? 3.2 : rain > 0 ? 1.6 : 0.8);
      shopGlass?.emissive.set('#ffd78a').multiplyScalar(night * 0.85 + rain * 0.25);
      signU.night.value = night;
      poolMat.opacity = night * (0.5 + rain * 0.25) + rain * 0.08; pools.visible = poolMat.opacity > 0.01;
      headMat.opacity = night * 0.55 + rain * 0.18; heads.visible = headMat.opacity > 0.01;
      search.mat.uniforms.uOp.value = night * (1 - rain * 0.4); search.im.visible = night > 0.01 && searchSpots.length > 0;
      if (pitchPool) { (pitchPool.material as THREE.MeshBasicMaterial).opacity = night * 0.42; pitchPool.visible = night > 0.01; }
      // wet roads: darker and shiny
      groundMat.color.setScalar(1 - rain * 0.3); groundMat.specular.setScalar(rain * 0.32); groundMat.shininess = 70;
      steam.m.uniforms.uCol.value.set(night ? '#9aa6c0' : '#eef2f6');
      const sunny = !night && !rain && sunDir.y > 0.08;
      beams.im.visible = sunny && beams.spots.length > 0; beams.mat.uniforms.uOp.value = p.sunSize > 1.2 ? 0.4 : 0.32;
      if (sunny) aimBeams(sunDir);
      if (screen) screen.page = -1;
    },
    screenCam(renderer: THREE.WebGLRenderer, player: THREE.Vector3 | null) {
      if (!screen || !screen.live || !player || !group.parent) return;
      if (screen.pos.distanceTo(player) > 350) return;
      screen.camT += 1; if (screen.camT % 2) return;
      // a news camera circling the suit
      const a = t * 0.25;
      screen.cam.position.set(player.x + Math.sin(a) * 9, player.y + 3.5, player.z + Math.cos(a) * 9);
      screen.cam.lookAt(player.x, player.y + 1, player.z);
      screen.plane.visible = false;
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(screen.rt); renderer.render(group.parent, screen.cam); renderer.setRenderTarget(old);
      screen.plane.visible = true;
    },
    update(dt: number, cam: THREE.Vector3, player: THREE.Vector3 | null) {
      t += dt;
      const dc = cityDist(cam.x, cam.z);
      if (wheel && wheel.hub.distanceToSquared(cam) < 900 * 900) setWheel(t);
      if (cradles.length && dc < 400) moveCradles(dt, cam, player);
      const showDetail = cam.y < CITY_Y + (hi ? 260 : 190) && dc < (hi ? 240 : 160);
      if (showDetail !== detailOn) { detailOn = showDetail; for (const o of detail) o.visible = showDetail; }
      if (search.im.visible) sweep(t);
      // ---- lights, flags, blinking roof lights, the screen, steam
      lightT -= dt; if (lightT <= 0) { lightT = 0.25; paintLights(); }
      clothU.uT.value = t;
      blinkMat.color.setRGB((t % 1.4) < 0.25 ? 4 : 0.35, (t % 1.4) < 0.25 ? 0.3 : 0.05, (t % 1.4) < 0.25 ? 0.25 : 0.04);
      if (screen) {
        const page = Math.floor(t / 7) % 4, k = (t % 7) / 7;
        if (page !== screen.page) { screen.page = page; screen.live = page === 1; screen.plane.material = screen.live ? screen.liveMat : screen.mat; }
        screenT -= dt;
        if (!screen.live && screenT <= 0 && screen.pos.distanceTo(cam) < 600) { screenT = 0.1; drawScreen(page, k, night); }
      }
      if (dc < 300) {
        const N = steam.life.length;
        for (let i = 0; i < N; i++) {
          const v = vents[Math.floor(i / 6)];
          let l = steam.life[i] + dt * 0.3; if (l > 1) l -= 1; steam.life[i] = l;
          steam.pos[i * 3] = v.x + Math.sin(i * 7.1 + l * 3) * 0.4 + l * 1.4; steam.pos[i * 3 + 1] = v.y + 0.2 + l * 4.2; steam.pos[i * 3 + 2] = v.z + Math.cos(i * 3.3 + l * 2) * 0.4 + l * 0.6;
        }
        (steam.g.attributes.position as THREE.BufferAttribute).needsUpdate = true; (steam.g.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
        steam.pts.visible = true;
      } else steam.pts.visible = false;
      // ---- traffic (hidden when far away)
      const carsVis = dc < 700;
      if (carsVis !== carsOn) { carsOn = carsVis; carInst.forEach((c) => c.visible(carsVis)); heads.visible = carsVis && headMat.opacity > 0.01; }
      if (carsVis) {
        onSeg.clear();
        for (const c of cars) if (!c.turn) { const k = segKey(c.a, c.b); let l = onSeg.get(k); if (!l) onSeg.set(k, l = []); l.push(c); }
        hornT -= dt;
        const stopFor = player && player.y < CITY_Y + 2.5 && player.y > CITY_Y - 2 ? player : null;
        for (const c of cars) {
          prev.copy(c.pos);
          if (!c.turn) {
            // slow for the car in front, stop at red and amber lights
            let vmax = c.speed;
            for (const o of onSeg.get(segKey(c.a, c.b))!) {
              if (o === c || o.s <= c.s) continue;
              const gap = o.s - c.s - (o.L + c.L) / 2 - 2.2;
              vmax = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 5 * gap)), gap < 6 ? o.v : 99);
            }
            if (junction.has(c.b)) {
              const st = lightFor(c.b, nodes[c.a].x !== nodes[c.b].x ? 0 : 1);
              const stopS = c.len - 5.5 - c.L / 2;
              if (st !== 0 && c.s < stopS + 0.3 && !(st === 1 && stopS - c.s < c.v * 0.7)) vmax = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 4.5 * (stopS - c.s))));
            }
            // Version 23: stop for the suit standing in the road, then a friendly BEEP BEEP
            if (stopFor) {
              const A = nodes[c.a], B = nodes[c.b], L = Math.hypot(B.x - A.x, B.z - A.z) || 1;
              const fx = (B.x - A.x) / L, fz = (B.z - A.z) / L, rx = stopFor.x - c.pos.x, rz = stopFor.z - c.pos.z;
              const al = rx * fx + rz * fz;
              if (al > 1 && al < (anchorOn ? 28 : 20) && Math.abs(rx * fz - rz * fx) < (anchorOn ? 8 : 2.6)) {
                vmax = Math.min(vmax, Math.sqrt(Math.max(0, 2 * 7 * (al - c.L / 2 - (anchorOn ? 9 : 2.5)))));
                if (c.beep <= 0 && c.v < 1.5) { c.beep = 12; sfx.carHorn(c.pos, c.type === 2); ev.fn?.('beep', tmpB.copy(c.pos).setY(c.pos.y + 2.4), 'BEEP BEEP!'); }
              }
            }
            if (c.beep > 0) c.beep -= dt;
            c.v = vmax < c.v ? Math.max(vmax, c.v - 10 * dt) : Math.min(vmax, c.v + 3.2 * dt);
            c.s += c.v * dt;
            if (c.s >= c.len) {
              // into the junction: a smooth curve onto the next road
              const nx = pickNext(c.a, c.b);
              const p0 = lanePoint(c.a, c.b, c.len, new THREE.Vector3());
              const p2 = lanePoint(c.b, nx, 0, new THREE.Vector3());
              const B = nodes[c.b];
              const p1 = nx === c.a ? B.clone().addScaledVector(laneLeft, -LANE * 2) : new THREE.Vector3(Math.abs(p0.x - B.x) < Math.abs(p2.x - B.x) ? p0.x : p2.x, CITY_Y, Math.abs(p0.z - B.z) < Math.abs(p2.z - B.z) ? p0.z : p2.z);
              if (nx !== c.a && Math.abs((p0.x - B.x) * (p2.z - B.z) - (p0.z - B.z) * (p2.x - B.x)) < 1) p1.copy(p0).add(p2).multiplyScalar(0.5);
              c.turn = { p0, p1, p2, len: p0.distanceTo(p1) + p1.distanceTo(p2), u: 0, next: nx };
            } else lanePoint(c.a, c.b, c.s, c.pos);
          }
          if (c.turn) {
            const tr = c.turn;
            c.v = Math.min(c.speed * 0.8, c.v + 3 * dt);
            tr.u += Math.max(2, c.v) * dt / Math.max(1, tr.len);
            if (tr.u >= 1) { c.a = c.b; c.b = tr.next; c.s = 0; c.turn = null; lanePoint(c.a, c.b, 0, c.pos); }
            else { const u = tr.u, w = 1 - u; c.pos.set(0, 0, 0).addScaledVector(tr.p0, w * w).addScaledVector(tr.p1, 2 * w * u).addScaledVector(tr.p2, u * u); }
          }
          c.pos.y = CITY_Y + 0.05;
          const mdx = c.pos.x - prev.x, mdz = c.pos.z - prev.z;
          if (mdx * mdx + mdz * mdz > 1e-6) {
            let d = Math.atan2(mdx, mdz) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
            c.yaw += d * Math.min(1, dt * 12);
          }
          tmpM.compose(c.pos, tmpQ.setFromAxisAngle(UP, c.yaw), ONE);
          carInst[c.type].set(c.slot, tmpM);
          if (heads.visible) heads.setMatrixAt(cars.indexOf(c), tmpM2.multiplyMatrices(tmpM, legM.makeTranslation(0, 0.12, c.L / 2 + 5.3)));
          // sounds: buses rumbling past, the odd friendly horn
          c.honkT -= dt;
          if (c.type === 2 && c.honkT <= 0 && c.pos.distanceToSquared(cam) < 26 * 26) { c.honkT = 9; sfx.busPass(c.pos, c.v < c.speed * 0.6); }
          if (hornT <= 0 && c.v > 3 && c.pos.distanceToSquared(cam) < 120 * 120) { hornT = 6 + Math.random() * 9; sfx.carHorn(c.pos, c.type === 2); }
        }
        carInst.forEach((ci) => ci.done());
        if (heads.visible) heads.instanceMatrix.needsUpdate = true;
      }
      // ---- people, pigeons, balloons (only when close enough to see them)
      const pedVis = dc < 240;
      if (pedVis !== pedsOn) { pedsOn = pedVis; for (const i of [pBody, pLeg, pArm, bInst, wInst, balloonInst, ...accInst, phoneInst, dogInst, dogLeg]) i.visible(pedVis); jetPts.visible = flPts.visible = pedVis; }
      if (!pedVis) { sfx.cityBed(0, 0); lastP.x = 1e9; return; }
      const near = player && player.y < CITY_Y + 24;
      // Version 23: the suit standing in the street (people crowd round for selfies), and hard landings
      const down = !!player && player.y < CITY_Y + 1.4 && player.y > CITY_Y - 2;
      let superLand = false;
      if (player) {
        const vy = lastP.x < 1e8 ? (lastP.y - player.y) / Math.max(dt, 1e-3) : 0;
        if (!down) maxFall = Math.max(maxFall, vy);
        else { if (!wasDown && maxFall > 13) superLand = true; maxFall = 0; }
        wasDown = down;
      }
      // fire hydrants: bump into one fast (or land hard right by it) and it bursts into a fountain
      const pSpeed = player && lastP.x < 1e8 ? Math.hypot(player.x - lastP.x, player.z - lastP.z) / Math.max(dt, 1e-3) : 0;
      const jets: typeof hydrants = [];
      for (const h of hydrants) {
        if (h.cd > 0) h.cd -= dt;
        if (h.t > 0) { h.t -= dt; if (jets.length < NJET) jets.push(h); continue; }
        if (!player || h.cd > 0 || player.y > CITY_Y + 2.5) continue;
        const dx = player.x - h.p.x, dz = player.z - h.p.z;
        if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
        const d = Math.hypot(dx, dz);
        if ((d < 1.5 && pSpeed > 3.5) || (d < 7 && superLand)) {
          h.t = 11; h.cd = 30; ev.fn?.('splash', h.p, 'SPLOOSH!');
          if (jets.length < NJET) jets.push(h);
        }
      }
      for (let j = 0; j < NJET; j++) {
        const h = jets[j];
        for (let i = 0; i < PJ; i++) {
          const o = (j * PJ + i) * 3;
          if (!h) { jetPos[o + 1] = -9999; continue; }
          const sd = jetSeed[i], T = ((t * 0.8 + sd.o) % 1) * 1.6, k = Math.min(1, h.t / 2);
          const y = h.p.y + 0.75 + sd.up * k * T - 4.9 * T * T;
          jetPos[o] = h.p.x + Math.cos(sd.a) * sd.sp * T; jetPos[o + 1] = Math.max(CITY_Y + 0.05, y); jetPos[o + 2] = h.p.z + Math.sin(sd.a) * sd.sp * T;
        }
      }
      jetG.attributes.position.needsUpdate = true;
      const kidsGo = jets[0] || null;
      // the crowd gathers round where the suit stopped (and only moves on if it walks well away), so you can walk up for high fives
      if (!down) anchorOn = false;
      else if (!anchorOn || Math.hypot(player!.x - anchor.x, player!.z - anchor.z) > 7) { anchor.copy(player!); anchorOn = true; }
      let crowd = 0, landed = 0;
      for (const p of peds) {
        pedPoint(p, prev);
        let walking = !p.still;
        let wantYaw = p.yaw;
        const toP = near ? Math.hypot(player!.x - prev.x, player!.z - prev.z) : 1e9;
        const x = p.cross;
        const onRoad = !!x && x.walk;
        if (p.hi5 > 0) p.hi5 -= dt;
        // where this person wants to be instead of their usual walk: round the suit, or (kids) round a burst hydrant
        let goal: THREE.Vector3 | null = null, look: THREE.Vector3 | null = null, selfie = false;
        if (!onRoad) {
          if (p.kid < 1 && kidsGo && Math.abs(kidsGo.p.x - prev.x) < 22 && Math.abs(kidsGo.p.z - prev.z) < 22) {
            const a = Math.atan2(prev.z - kidsGo.p.z, prev.x - kidsGo.p.x) + p.ga, r = 1.7 + (p.gr - 3.8) * 0.4;
            goal = goalV.set(kidsGo.p.x + Math.cos(a) * r, 0, kidsGo.p.z + Math.sin(a) * r); look = kidsGo.p;
          } else if (anchorOn && toP < 40) {
            const a = Math.atan2(prev.z - anchor.z, prev.x - anchor.x) + p.ga * 0.5;
            goal = goalV.set(anchor.x + Math.cos(a) * p.gr, 0, anchor.z + Math.sin(a) * p.gr); look = player; selfie = true;
          }
        }
        const held = !!goal || p.off.x !== 0 || p.off.z !== 0;
        if (held) walking = false;
        if (toP < 18 && !onRoad) {
          // the suit is here! stop, turn to look, wave (and the odd excited hop)
          walking = false;
          wantYaw = Math.atan2(player!.x - prev.x, player!.z - prev.z);
          p.wave = Math.min(1, p.wave + dt * 3);
          if (p.hop <= 0 && Math.random() < dt * 0.6) p.hop = 0.45;
          if (toP < 20) landed++;
        } else p.wave = Math.max(0, p.wave - dt * 2);
        if (x) {
          // crossing: wait at the kerb facing the road, then go when every light is red
          if (!x.walk) {
            walking = false;
            if (p.wave < 0.05) wantYaw = Math.atan2(-x.px * x.side, -x.pz * x.side);
            const ws = walkSince(x.id);
            if (ws >= 0 && ws < 0.9 && toP >= 18 && !held) { x.walk = true; x.u = 0; }
          } else {
            walking = true;
            x.u += dt * 2.25 / (2 * KERB);
            if (x.u >= 1) { x.walk = false; x.side = -x.side; }
          }
          pedPoint(p, p.pos);
          if (x.walk) wantYaw = Math.atan2(-x.px * x.side, -x.pz * x.side);
          if (x.walk) p.phase += dt * 2.25 * 5.2;
          else if (!held) p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * Math.min(1, dt * 6);
        } else if (walking) {
          p.u += p.speed * p.dir * dt;
          pedPoint(p, p.pos);
          const mdx = p.pos.x - prev.x, mdz = p.pos.z - prev.z;
          if (mdx * mdx + mdz * mdz > 1e-8) wantYaw = Math.atan2(mdx, mdz);
          p.phase += dt * p.speed * 5.2;
        } else {
          p.pos.copy(prev);
          if (!held) p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * Math.min(1, dt * 6);
        }
        // walk (hurry) to the gathering spot, or stroll back to the pavement afterwards
        p.moving = false;
        let arrived = false;
        if (goal) {
          const dx = goal.x - prev.x - p.off.x, dz = goal.z - prev.z - p.off.z, dd = Math.hypot(dx, dz);
          if (dd > 0.25) { const st = Math.min(dd, (p.kid < 1 ? 3.2 : 2.4) * dt); p.off.x += dx / dd * st; p.off.z += dz / dd * st; p.moving = true; wantYaw = Math.atan2(dx, dz); }
          else { arrived = true; wantYaw = Math.atan2(look!.x - prev.x - p.off.x, look!.z - prev.z - p.off.z); }
        } else if (held) {
          const dd = Math.hypot(p.off.x, p.off.z);
          if (dd < 0.06) p.off.set(0, 0, 0);
          else { const st = Math.min(dd, 1.5 * dt); p.off.x -= p.off.x / dd * st; p.off.z -= p.off.z / dd * st; p.moving = true; wantYaw = Math.atan2(-p.off.x, -p.off.z); }
        }
        if (p.moving) p.phase += dt * (p.kid < 1 ? 3.2 : 2.4) * 5.2;
        p.pos.x += p.off.x; p.pos.z += p.off.z;
        if (arrived) {
          if (!selfie) { if (p.hop <= 0 && Math.random() < dt * 1.5) p.hop = 0.45; }           // splashing about in the water
          else if (p.phone < 0) p.wave = Math.max(p.wave, Math.sin(t * 0.8 + p.slot) > 0 ? 1 : 0);
          // walk right up to someone and they give the suit a high five
          if (selfie && p.hi5 <= 0 && Math.hypot(player!.x - p.pos.x, player!.z - p.pos.z) < 1.6) {
            p.hi5 = 25; p.hop = 0.45; p.wave = 1;
            ev.fn?.('highfive', handV.set(p.pos.x, p.pos.y + 2.2 * p.kid, p.pos.z), 'HIGH FIVE!');
          }
        }
        p.selfie += ((arrived && selfie && p.phone >= 0 && p.hi5 < 22 ? 1 : 0) - p.selfie) * Math.min(1, dt * 4);
        if (p.pos.distanceToSquared(cam) < 24 * 24) crowd++;
        let d = wantYaw - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        p.yaw += d * Math.min(1, dt * 8);
        let hy = 0;
        if (p.hop > 0) { p.hop -= dt; const u = 1 - p.hop / 0.45; hy = Math.sin(Math.max(0, u) * Math.PI) * 0.35; }
        const gait = walking || p.moving || onRoad;
        const sw = Math.sin(p.phase) * (p.moving ? 0.75 : 0.55) * (gait ? 1 : 0.0);
        const bob = gait ? Math.abs(Math.cos(p.phase)) * 0.045 : 0;
        bodyM.compose(tmpV.set(p.pos.x, p.pos.y + bob + hy, p.pos.z), tmpQ.setFromAxisAngle(UP, p.yaw), scaleV.setScalar(p.kid));
        pBody.set(p.slot, bodyM);
        for (const a of p.acc) a.inst.set(a.s, bodyM);
        legM.makeTranslation(hipL.x, hipL.y, hipL.z).multiply(xRot.makeRotationX(sw));
        pLeg.set(p.slot * 2, tmpM.multiplyMatrices(bodyM, legM));
        legM.makeTranslation(hipR.x, hipR.y, hipR.z).multiply(xRot.makeRotationX(-sw));
        pLeg.set(p.slot * 2 + 1, tmpM.multiplyMatrices(bodyM, legM));
        const armSwing = xRot.makeRotationX(-sw * 0.8 - p.selfie * 2.1);
        const waveA = p.wave * (1 - p.selfie) * (2.5 + Math.sin(t * 9 + p.slot) * 0.35);
        tmpM2.makeTranslation(shoulder.x, shoulder.y, shoulder.z).multiply(rotZ.makeRotationZ(waveA)).multiply(armSwing);
        tmpM.multiplyMatrices(bodyM, tmpM2);
        pArm.set(p.slot, tmpM);
        if (p.phone >= 0) {
          phoneInst.set(p.phone, p.selfie > 0.05 ? tmpM : ZERO);
          // click! a phone camera flash now and then
          if (p.selfie > 0.9 && Math.random() < dt * 0.3) {
            handV.set(0, -0.6, 0.1).applyMatrix4(tmpM);
            flPos[flNext * 3] = handV.x; flPos[flNext * 3 + 1] = handV.y; flPos[flNext * 3 + 2] = handV.z; flLife[flNext] = 0.12;
            flNext = (flNext + 1) % NFL;
            ev.fn?.('flash', handV);
          }
        }
      }
      for (let i = 0; i < NFL; i++) if (flLife[i] > 0) { flLife[i] -= dt; if (flLife[i] <= 0) flPos[i * 3 + 1] = -9999; }
      flG.attributes.position.needsUpdate = true;
      for (const inst of accInst) inst.done();
      phoneInst.done();
      // dogs trot beside their owners, and bounce and bark when the suit comes close
      for (const dg of dogs) {
        const o = dg.o, cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
        const px = o.pos.x + cy * 0.75 + sy * 0.3, pz = o.pos.z - sy * 0.75 + cy * 0.3;
        const dP = player ? Math.hypot(player.x - px, player.z - pz) : 1e9;
        const excited = !!player && player.y < CITY_Y + 6 && dP < 10;
        let want = o.yaw;
        if (excited) {
          want = Math.atan2(player!.x - px, player!.z - pz);
          if (dg.hop <= 0) dg.hop = 0.3;
          if (dg.cd <= 0) { dg.cd = 16 + Math.random() * 6; ev.fn?.('woof', handV.set(px, CITY_Y + 1.2, pz), 'WOOF!'); }
        }
        if (dg.cd > 0) dg.cd -= dt;
        let dd = want - dg.yaw; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); dg.yaw += dd * Math.min(1, dt * 7);
        let hy = 0;
        if (dg.hop > 0) { dg.hop -= dt; hy = Math.sin((1 - dg.hop / 0.3) * Math.PI) * 0.18; }
        const go = o.moving || (!o.still && !o.cross && o.wave < 0.1 && o.off.x === 0 && o.off.z === 0 && !excited);
        dg.ph += dt * (go ? 11 : 0);
        bodyM.compose(tmpV.set(px, CITY_Y + 0.1 + hy, pz), tmpQ.setFromAxisAngle(UP, dg.yaw), scaleV.setScalar(dg.sz));
        dogInst.set(dg.slot, bodyM);
        for (let l = 0; l < 4; l++) {
          const sx = l & 1 ? 0.09 : -0.09, sz = l < 2 ? 0.22 : -0.22;
          const swing = Math.sin(dg.ph + (l === 0 || l === 3 ? 0 : Math.PI)) * (go ? 0.6 : 0);
          legM.makeTranslation(sx, 0.3, sz).multiply(xRot.makeRotationX(swing));
          dogLeg.set(dg.slot * 4 + l, tmpM.multiplyMatrices(bodyM, legM));
        }
      }
      dogInst.done(); dogLeg.done();
      if (player) lastP.copy(player);
      pBody.done(); pLeg.done(); pArm.done();
      // the crowd cheers when the suit lands among them
      cheerCd -= dt;
      if (player) {
        if (player.y > CITY_Y + 3) highT = 1.5; else highT -= dt;
        if (highT > 0 && player.y < CITY_Y + 1.4 && landed >= 4 && cheerCd <= 0) { cheerCd = 12; highT = 0; sfx.cheer(landed > 10); }
      }
      const camLow = cam.y < CITY_Y + 40;
      sfx.cityBed(camLow ? Math.max(0, 1 - cam.distanceTo(plaza) / 50) : 0, camLow ? Math.min(1, crowd / 10) : 0);
      // pigeons
      for (const fl of flocks) {
        const dP = player ? Math.hypot(player.x - fl.home.x, player.z - fl.home.z) : 1e9;
        if (fl.flyT <= 0 && fl.armed && player && dP < 10 && player.y < CITY_Y + 14) { fl.flyT = 14; fl.armed = false; sfx.pigeonsUp(fl.home); }
        if (!fl.armed && fl.flyT <= 0 && dP > 16) fl.armed = true;
        fl.flyT = Math.max(0, fl.flyT - dt);
      }
      for (const b of birds) {
        const fl = flocks[b.f], H = fl.home;
        const e = 14 - fl.flyT, hk = fl.flyT > 0 ? Math.min(1, e / 2.0, fl.flyT / 3.0) : 0;
        let pitch = 0;
        if (hk <= 0) {
          // pottering about: little hops towards a new spot, pecking
          const dx = b.tx - b.x, dz = b.tz - b.z, dd = Math.hypot(dx, dz);
          if (dd < 0.05) { if (Math.random() < dt * 0.5) { b.tx = b.ox + (Math.random() - 0.5) * 3; b.tz = b.oz + (Math.random() - 0.5) * 3; } }
          else { const st = Math.min(dd, dt * 0.45); b.x += dx / dd * st; b.z += dz / dd * st; b.yaw = Math.atan2(dx, dz); }
          b.peck += dt; pitch = Math.max(0, Math.sin(b.peck * 3.1)) ** 6 * 0.6;
        }
        b.ang += dt * (0.55 + (b.slot % 3) * 0.08) * hk;
        const rr = (b.r + 4) * hk;
        const px = H.x + b.x * (1 - hk) + Math.cos(b.ang) * rr, pz = H.z + b.z * (1 - hk) + Math.sin(b.ang) * rr;
        const py = H.y + hk * (16 + b.h);
        const yaw = hk > 0.02 ? Math.atan2(-Math.sin(b.ang), Math.cos(b.ang)) : b.yaw;
        bodyM.compose(tmpV.set(px, py, pz), tmpQ.setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ')), ONE);
        bInst.set(b.slot, bodyM);
        const flap = hk > 0.02 ? Math.sin(t * 26 + b.slot) * 0.9 : 0;
        const ws = hk > 0.02 ? 1 : 0.0001;
        legM.compose(tmpV.set(0.07, 0.2, 0.02), tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), flap), tmpV.clone().set(ws, ws, ws));
        wInst.set(b.slot * 2, tmpM.multiplyMatrices(bodyM, legM));
        legM.compose(tmpV.set(-0.07, 0.2, 0.02), tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI - flap), new THREE.Vector3(ws, -ws, ws));
        wInst.set(b.slot * 2 + 1, tmpM.multiplyMatrices(bodyM, legM));
      }
      bInst.done(); wInst.done();
      // balloons drifting up from the plaza
      balloons.forEach((b, k) => {
        if (b.wait > 0) { b.wait -= dt; b.p.set(seller.x + (k % 3) * 0.3, CITY_Y + 0.4, seller.z + (k % 2) * 0.3); }
        else { b.p.y += b.sp * dt; b.p.x += (0.7 + Math.sin(t * 0.7 + b.ph) * 0.5) * dt; b.p.z += (0.3 + Math.cos(t * 0.5 + b.ph) * 0.4) * dt; if (b.p.y > CITY_Y + 170) b.wait = 4 + Math.random() * 10; }
        bodyM.compose(b.p, tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0.4).normalize(), Math.sin(t * 1.3 + b.ph) * 0.12), ONE);
        balloonInst.set(k, bodyM);
      });
      balloonInst.done();
    },
  };
}
