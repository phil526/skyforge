import * as THREE from 'three';
import { fbm, rng } from './noise';
import { Env, SkyId, envLook } from './env';
import { Sea } from './sea';
import { Life } from './life';
import { prop, propBox, propParts, worldToonGrad, setWindowGlow } from './props';
import { SkyExtras } from './skyextra';
import { buildCity, inCityArea, cityLand, CITY_C1, CITY_Y, City } from './city';
import { cloudBillboards } from './cloudsprite';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { River, riverCarve, riverInfo, RIVER_CENTRE } from './river';
import { valleyHeight, VALLEY, VALLEY_RIVER, SPIRES, spireGeometry, valleyColour, vCentre } from './valley';
import { groundMaterial, rockMaterial } from './ground';

// World: sea, islands, a harbour city, a mountain, the Skyforge base.
// +Y up. Sea level is y = 0. Units are metres.

export const WORLD_HALF = 900;

interface Isle { x: number; z: number; r: number; h: number; flat?: number; rough: number; canyon?: boolean }
export const ISLES: Isle[] = [
  { x: 0, z: 0, r: 170, h: 10, flat: 0.75, rough: 0.12 },        // home: Skyforge base
  { x: -420, z: -330, r: 250, h: 170, rough: 0.35 },            // Mount Ember
  { x: -330, z: 330, r: 150, h: 45, rough: 0.4 },               // Palm Cove hills
  { x: 330, z: 380, r: 120, h: 28, rough: 0.5 },                // Lighthouse Point
  { x: 30, z: -560, r: 90, h: 60, rough: 0.6 },                 // Spire Rock
  { x: -620, z: 80, r: 80, h: 35, rough: 0.5 },
  { x: 640, z: 40, r: 150, h: 58, flat: 0.82, rough: 0.05, canyon: true }, // Red Canyon mesa
];

// Red Canyon: a winding river canyon cut right through the mesa
export const CANYON_C = new THREE.Vector3(640, 0, 40);
const CANYON_PTS: THREE.Vector2[] = [];
for (let i = 0; i <= 28; i++) {
  const t = i / 28;
  CANYON_PTS.push(new THREE.Vector2(640 + (t - 0.5) * 380, 40 + Math.sin(t * Math.PI * 2.3) * 48 + (t - 0.5) * 30));
}
export function canyonPoint(t: number) {
  const f = Math.max(0, Math.min(0.9999, t)) * 28, i = Math.floor(f);
  return CANYON_PTS[i].clone().lerp(CANYON_PTS[i + 1], f - i);
}
/** distance (xz) from the canyon's centre line */
export function canyonDist(x: number, z: number) {
  let best = 1e9;
  for (let i = 0; i < CANYON_PTS.length - 1; i++) {
    const a = CANYON_PTS[i], b = CANYON_PTS[i + 1];
    const abx = b.x - a.x, abz = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz)));
    const dx = x - (a.x + abx * t), dz = z - (a.y + abz * t);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
}

export function terrainHeight(x: number, z: number): number { return heightOf(x, z, false); }

function heightOf(x: number, z: number, skipCanyon: boolean): number {
  let h = -14;
  for (const s of ISLES) {
    if (skipCanyon && s.canyon) continue;
    const dx = x - s.x, dz = z - s.z;
    const d = Math.sqrt(dx * dx + dz * dz) / s.r;
    if (d > 1.25) continue;
    const n = fbm(x * 0.012 + s.x, z * 0.012 + s.z, 4);
    const edge = d + (n - 0.5) * 0.35;
    if (edge >= 1) continue;
    let k: number;
    if (s.flat) {
      // plateau with soft beach
      k = edge < s.flat ? 1 : 1 - ((edge - s.flat) / (1 - s.flat));
      k = k * k * (3 - 2 * k);
      let ih = s.h * k + (k > 0.98 ? (n - 0.5) * s.h * s.rough : 0);
      if (s.canyon) {
        // cut the canyon: a river floor below sea level, steep walls with a ledge part way up
        const cd = canyonDist(x, z) + (fbm(x * 0.05, z * 0.05, 2) - 0.5) * 6;
        const w = smooth01((cd - 13) / 11);
        const ledge = smooth01((cd - 25) / 5);
        const floorH = -4;
        ih = Math.min(ih, floorH + (ih - floorH) * (w * 0.55 + ledge * 0.45));
        h = Math.max(h, ih - 14 * (1 - k));
        continue;
      }
      h = Math.max(h, ih - 14 * (1 - k));
    } else {
      k = Math.cos(Math.min(1, edge) * Math.PI * 0.5);
      k = Math.pow(k, 1.6);
      const ridge = 1 - Math.abs(fbm(x * 0.02, z * 0.02, 3) * 2 - 1);
      const ih = s.h * k * (1 - s.rough + s.rough * (n * 0.8 + ridge * 0.6)) + 3 * k;
      h = Math.max(h, ih - 14 * (1 - Math.min(1, k * 3)));
    }
  }
  // Harbour City's flat land (Version 22: seven districts, src/city.ts), with a channel kept open
  // under the bridge (Sky Ring Race ring 3 flies under it)
  if (z < -60 && x > -330) {
    let ch = cityLand(x, z, fbm(x * 0.01 + 3.1, z * 0.01 + 7.7, 3));
    if (ch > -14) {
      const ax = 140, az = -110, bx = 250, bz = -210, abx = bx - ax, abz = bz - az;
      const t = ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz);
      const dd = Math.hypot(x - (ax + abx * t), z - (az + abz * t));
      const cap = -8 + Math.max(0, dd - 26) * 0.9 + Math.max(0, 0.1 - t) * 400 + Math.max(0, t - 0.72) * 400;
      if (ch > cap) ch = cap;
      if (ch > h) h = ch;
    }
  }
  // the Jungle Valley mainland to the north
  if (z > VALLEY.z0) { const vh = valleyHeight(x, z); if (vh > h) h = vh; }
  // the Palm Cove river and its gorge
  const rc = riverCarve(x, z);
  return rc < h ? rc : h;
}

export interface Box { min: THREE.Vector3; max: THREE.Vector3 }

export interface World {
  group: THREE.Group;
  boxes: Box[];
  rooftops: THREE.Vector3[];
  hangarDoor: THREE.Vector3;     // spawn point just outside the hangar door
  launchDir: number;             // yaw the hangar faces
  basePad: THREE.Vector3;        // rescue drop-off pad
  env: Env;
  sea: Sea;
  life: Life;
  update(dt: number, cam: THREE.Camera, focus: THREE.Vector3, vel?: THREE.Vector3): void;
  setSky(id: SkyId, force?: boolean): void;
  /** 0..1: how deep inside a cloud a point is */
  cloudAt(p: THREE.Vector3): number;
  /** ground height; pass the feet height y so a slip road overhead does not count when you are under it */
  groundAt(x: number, z: number, y?: number): number;
  lighthouse: THREE.Vector3;
  boat: THREE.Vector3;
  peak: THREE.Vector3;
  bridge: { a: THREE.Vector3; b: THREE.Vector3; deckY: number };
  /** the bigger sky: cloud deck, storms, arch, carrier, airliners, postcards */
  extras: SkyExtras;
  city: THREE.Vector3;
  /** the fountain plaza in the south district */
  plaza: THREE.Vector3;
  /** streets, traffic, people and the plaza screen */
  cityLife: City;
  /** thruster wash: trees near this point bend away (k 0..1) */
  setWash(p: THREE.Vector3, k: number): void;
  /** realistic look: the jungle trail the walk-in happens on (kid start, suit spot, facing, path points) */
  trail: { start: THREE.Vector3; suit: THREE.Vector3; yaw: number; pts: THREE.Vector3[] };
  /** realistic look: smooth photo-textured ground and stone; comic look: toon ground and the Blender trees */
  setReal(real: boolean): void;
  /** the Palm Cove river (water, waterfall, mist) */
  river: River;
  /** the Jungle Valley river (three waterfalls, the big one at the head of the valley) */
  valleyRiver: River;
  /** the nearest plunge pool of any waterfall (for the roar) */
  nearestFall(p: THREE.Vector3): THREE.Vector3;
  /** inside Red Canyon, below the rim */
  inCanyon(p: THREE.Vector3): boolean;
}

// trees sway in the breeze and bend away from the suit's thrusters when it flies low over them
const washU = { uTime: { value: 0 }, uWash: { value: new THREE.Vector3(0, -999, 0) }, uWashK: { value: 0 } };
function swayMat(m: THREE.Material) {
  const c = m.clone();
  c.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, washU);
    sh.vertexShader = 'uniform float uTime; uniform vec3 uWash; uniform float uWashK;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 wP = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wP = instanceMatrix * wP;
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 org = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      wP = modelMatrix * wP;
      float hh = max(0.0, wP.y - org.y);
      vec2 sw = vec2(sin(uTime * 1.3 + org.x * 0.07), cos(uTime * 1.1 + org.z * 0.09)) * 0.006 * hh;
      vec2 dv = org.xz - uWash.xz; float dd = length(dv);
      float wk = uWashK * (1.0 - smoothstep(5.0, 30.0, dd)) * (1.0 - smoothstep(4.0, 34.0, abs(uWash.y - org.y - 6.0)));
      float gust = 0.75 + 0.25 * sin(uTime * 13.0 + org.x);
      wP.xz += sw + (dv / max(dd, 0.5)) * wk * gust * hh * 0.14;
      wP.y -= wk * hh * hh * 0.006;
      vec4 mvPosition = viewMatrix * wP;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  c.customProgramCacheKey = () => 'treesway';
  return c;
}

const smooth01 = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };
const STRATA = [new THREE.Color('#c3623a'), new THREE.Color('#de8a55'), new THREE.Color('#a9532f'), new THREE.Color('#e6a06a')];
const _sc = new THREE.Color();
function strata(h: number) {
  const f = h / 7, i = Math.floor(f), u = f - i;
  const a = STRATA[((i % 4) + 4) % 4], b = STRATA[(((i + 1) % 4) + 4) % 4];
  return _sc.copy(a).lerp(b, u * u * (3 - 2 * u)).clone();
}
function colorFor(h: number, slope: number, n: number, x = 0, z = 0) {
  const c = new THREE.Color();
  if (Math.hypot(x - CANYON_C.x, z - CANYON_C.z) < 200 && h > 1.0) {
    // red rock in bands, dry grass on top
    if (slope > 0.45 || h < 50) return c.copy(STRATA[Math.floor(h / 6) % 4]).multiplyScalar(0.92 + n * 0.16);
    return c.setRGB(0.72 + n * 0.1, 0.62 + n * 0.08, 0.36);
  }
  if (h < 1.4) c.setRGB(0.95, 0.86, 0.6);                // sand
  else if (slope > 0.75) c.setRGB(0.58, 0.52, 0.48);      // cliff rock
  else if (h > 120) c.setRGB(0.96, 0.97, 1);              // snow
  else if (h > 80) c.setRGB(0.62, 0.57, 0.53);            // high rock
  else c.setRGB(0.36 + n * 0.14, 0.68 + n * 0.1, 0.3);    // grass
  return c;
}

const toonMat = (c: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: worldToonGrad, ...extra });

/** Instance a Blender prop many times (one InstancedMesh per material). */
function scatter(group: THREE.Group, name: string, mats: THREE.Matrix4[], shadow = true, sway = false) {
  const parts = propParts(name);
  const out: THREE.InstancedMesh[] = [];
  for (const { geo, mat } of parts) {
    const im = new THREE.InstancedMesh(geo, sway ? swayMat(mat) : mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im); out.push(im);
  }
  return out;
}

export function buildWorld(scene: THREE.Scene, quality: 'low' | 'high', sky: SkyId = 'golden'): World {
  const group = new THREE.Group();
  scene.add(group);
  const boxes: Box[] = [];
  const rooftops: THREE.Vector3[] = [];
  let env = new Env(scene, sky, quality);
  // the jungle trail for the realistic walk-in: off the side of the base apron into the forest, curving a little
  const trail = (() => {
    const yaw0 = Math.PI * 0.25, c = Math.cos(-yaw0), s = Math.sin(-yaw0);
    const W = (rx: number, rz: number) => new THREE.Vector3(rx * c - rz * s, 0, rx * s + rz * c - 30);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 7; i++) { const rx = -44 - i * 9; pts.push(W(rx, 45 + Math.sin(i * 0.9) * 3.5)); }
    for (const p of pts) p.y = heightOf(p.x, p.z, true);
    const dir = pts[4].clone().sub(pts[1]).setY(0).normalize();
    return { start: pts[1].clone(), suit: pts[1].clone().addScaledVector(dir, 13), yaw: Math.atan2(dir.x, dir.z), pts };
  })();

  // --- terrain (flat-shaded toon, takes shadows)
  const SEG = quality === 'low' ? 120 : 170;
  const SIZE = WORLD_HALF * 2;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position as THREE.BufferAttribute;
  // near the river the coarse ground is pushed down out of sight: the river's own finer patch covers it
  const CELLW = SIZE / SEG, RIV_CORE = 52;
  const riverCore = (x: number, z: number) => riverInfo(x, z).d < RIV_CORE;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let low = false;
    for (let a = -1; a <= 1 && !low; a++) for (let b = -1; b <= 1 && !low; b++) low = riverCore(x + a * CELLW, z + b * CELLW);
    // the Jungle Valley mainland has its own finer ground: tuck the coarse grid under it
    if (z > VALLEY.z0 + 4) { pos.setY(i, Math.min(heightOf(x, z, true), -14) - 2); continue; }
    if (!low) { pos.setY(i, heightOf(x, z, true)); continue; }
    let m = 1e9;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) m = Math.min(m, heightOf(x + a * CELLW * 0.5, z + b * CELLW * 0.5, true));
    pos.setY(i, m - 1.5);
  }
  const riverCellShown = (x: number, z: number) => {
    const i = Math.floor((x + SIZE / 2) / CELLW), j = Math.floor((z + SIZE / 2) / CELLW);
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (riverCore((i + a) * CELLW - SIZE / 2, (j + b) * CELLW - SIZE / 2)) return true;
    return false;
  };
  const nonIdx = tg.toNonIndexed();
  nonIdx.computeVertexNormals();
  const p2 = nonIdx.attributes.position as THREE.BufferAttribute;
  const n2 = nonIdx.attributes.normal as THREE.BufferAttribute;
  const cols = new Float32Array(p2.count * 3);
  for (let i = 0; i < p2.count; i += 3) {
    const cy = (p2.getY(i) + p2.getY(i + 1) + p2.getY(i + 2)) / 3;
    const cx = (p2.getX(i) + p2.getX(i + 1) + p2.getX(i + 2)) / 3;
    const cz = (p2.getZ(i) + p2.getZ(i + 1) + p2.getZ(i + 2)) / 3;
    const slope = 1 - n2.getY(i);
    const c = colorFor(cy, slope * 2.2, fbm(cx * 0.05, cz * 0.05, 2), cx, cz);
    for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = c.r; cols[(i + k) * 3 + 1] = c.g; cols[(i + k) * 3 + 2] = c.b; }
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const terrain = new THREE.Mesh(nonIdx, toonMat('#ffffff', { vertexColors: true }));
  terrain.receiveShadow = true;
  group.add(terrain);
  // the realistic look: the same ground smooth-shaded, with photo detail (src/ground.ts)
  const gMat = groundMaterial({ baseYaw: Math.PI * 0.25, canyon: CANYON_C, path: trail.pts });
  const smoothColours = (g: THREE.BufferGeometry, canyonPatch: boolean) => {
    g.computeVertexNormals();
    const P = g.attributes.position as THREE.BufferAttribute, Nn = g.attributes.normal as THREE.BufferAttribute;
    const cc = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), slope = (1 - Nn.getY(i)) * 2.2;
      const rock = canyonPatch && Math.hypot(x - CANYON_C.x, z - CANYON_C.z) < 200 && y > 1 && (slope > 0.45 || y < 50);
      const c = rock ? strata(y) : colorFor(y, slope, fbm(x * 0.05, z * 0.05, 2), x, z);
      cc[i * 3] = c.r; cc[i * 3 + 1] = c.g; cc[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    return g;
  };
  const terrainReal = new THREE.Mesh(smoothColours(tg, false), gMat);
  terrainReal.receiveShadow = true; terrainReal.visible = false;
  group.add(terrainReal);
  const realOnly: THREE.Object3D[] = [terrainReal], toonOnly: THREE.Object3D[] = [terrain];
  // Red Canyon: its own finer patch of ground so the narrow canyon and its ledges keep their shape
  {
    const PS = 420, PN = quality === 'low' ? 120 : 168;
    const pg = new THREE.PlaneGeometry(PS, PS, PN, PN); pg.rotateX(-Math.PI / 2); pg.translate(CANYON_C.x, 0, CANYON_C.z);
    const pp = pg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i), z = pp.getZ(i);
      const full = heightOf(x, z, false), base = heightOf(x, z, true);
      pp.setY(i, full > base + 0.01 ? full : base - 0.6);
    }
    const pn = pg.toNonIndexed(); pn.computeVertexNormals();
    const q2 = pn.attributes.position as THREE.BufferAttribute, qn = pn.attributes.normal as THREE.BufferAttribute;
    const pc = new Float32Array(q2.count * 3);
    for (let i = 0; i < q2.count; i += 3) {
      const cy = (q2.getY(i) + q2.getY(i + 1) + q2.getY(i + 2)) / 3, cx = (q2.getX(i) + q2.getX(i + 1) + q2.getX(i + 2)) / 3, cz = (q2.getZ(i) + q2.getZ(i + 1) + q2.getZ(i + 2)) / 3;
      const slope = (1 - qn.getY(i)) * 2.2;
      const c = colorFor(cy, slope, fbm(cx * 0.05, cz * 0.05, 2), cx, cz);
      for (let k = 0; k < 3; k++) {
        // canyon walls: colour each corner by its own height so the rock layers run in smooth bands
        const vy = q2.getY(i + k);
        const rock = Math.hypot(cx - CANYON_C.x, cz - CANYON_C.z) < 200 && cy > 1 && (slope > 0.45 || cy < 50);
        const cc = rock ? strata(vy) : c;
        pc[(i + k) * 3] = cc.r; pc[(i + k) * 3 + 1] = cc.g; pc[(i + k) * 3 + 2] = cc.b;
      }
    }
    pn.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    const patch = new THREE.Mesh(pn, toonMat('#ffffff', { vertexColors: true }));
    patch.receiveShadow = true; group.add(patch);
    const patchReal = new THREE.Mesh(smoothColours(pg, true), gMat);
    patchReal.receiveShadow = true; patchReal.visible = false; patchReal.position.y = 0.02; group.add(patchReal);
    realOnly.push(patchReal); toonOnly.push(patch);
  }

  // Palm Cove river: its own finer patch of ground so the gorge, banks and waterfall cliff keep their shape
  {
    const PS = 330, PN = quality === 'low' ? 110 : 165;
    const pg = new THREE.PlaneGeometry(PS, PS, PN, PN); pg.rotateX(-Math.PI / 2); pg.translate(RIVER_CENTRE.x, 0, RIVER_CENTRE.z);
    const pp = pg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i), z = pp.getZ(i), h = heightOf(x, z, true);
      pp.setY(i, riverCellShown(x, z) ? h : h - 0.6);
    }
    const pn = pg.toNonIndexed(); pn.computeVertexNormals();
    const q2 = pn.attributes.position as THREE.BufferAttribute, qn = pn.attributes.normal as THREE.BufferAttribute;
    const pc = new Float32Array(q2.count * 3);
    for (let i = 0; i < q2.count; i += 3) {
      const cy = (q2.getY(i) + q2.getY(i + 1) + q2.getY(i + 2)) / 3, cx = (q2.getX(i) + q2.getX(i + 1) + q2.getX(i + 2)) / 3, cz = (q2.getZ(i) + q2.getZ(i + 1) + q2.getZ(i + 2)) / 3;
      const c = colorFor(cy, (1 - qn.getY(i)) * 2.2, fbm(cx * 0.05, cz * 0.05, 2), cx, cz);
      for (let k = 0; k < 3; k++) { pc[(i + k) * 3] = c.r; pc[(i + k) * 3 + 1] = c.g; pc[(i + k) * 3 + 2] = c.b; }
    }
    pn.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    const patch = new THREE.Mesh(pn, toonMat('#ffffff', { vertexColors: true }));
    patch.receiveShadow = true; group.add(patch);
    const patchReal = new THREE.Mesh(smoothColours(pg, false), gMat);
    patchReal.receiveShadow = true; patchReal.visible = false; group.add(patchReal);
    realOnly.push(patchReal); toonOnly.push(patch);
  }
  const river = new River(scene, quality, (x, z) => heightOf(x, z, false));

  // --- Jungle Valley mainland (Version 21): its own ground on a grid that follows the valley's winding
  // middle, fine near the river and coarser out on the ridges and the sea round them
  const valleyGrp = new THREE.Group(); group.add(valleyGrp);
  {
    const DZ = quality === 'low' ? 9 : 6, NC = quality === 'low' ? 110 : 150, A = 930;
    const F = (u: number) => Math.sign(u) * A * (Math.abs(u) * 0.25 + 0.75 * Math.pow(Math.abs(u), 2.2));
    const NR = Math.ceil((VALLEY.z1 - VALLEY.z0) / DZ);
    const vp = new Float32Array((NR + 1) * (NC + 1) * 3);
    for (let r = 0; r <= NR; r++) {
      const z = Math.min(VALLEY.z1, VALLEY.z0 + r * DZ), c0 = vCentre(z);
      for (let c = 0; c <= NC; c++) {
        const x = c0 + F(c / NC * 2 - 1), o = (r * (NC + 1) + c) * 3;
        vp[o] = x; vp[o + 1] = Math.max(heightOf(x, z, false), -15); vp[o + 2] = z;
      }
    }
    const vidx: number[] = [];
    for (let r = 0; r < NR; r++) for (let c = 0; c < NC; c++) {
      const a = r * (NC + 1) + c, b = a + NC + 1;
      // skip cells that are all deep under the sea
      if (vp[a * 3 + 1] < -13 && vp[(a + 1) * 3 + 1] < -13 && vp[b * 3 + 1] < -13 && vp[(b + 1) * 3 + 1] < -13) continue;
      vidx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const vg = new THREE.BufferGeometry();
    vg.setAttribute('position', new THREE.BufferAttribute(vp, 3));
    vg.setIndex(vidx);
    // comic look: flat-shaded toon faces coloured by height and steepness
    const vn = vg.toNonIndexed(); vn.computeVertexNormals();
    const q2 = vn.attributes.position as THREE.BufferAttribute, qn = vn.attributes.normal as THREE.BufferAttribute;
    const pc = new Float32Array(q2.count * 3), cc = new THREE.Color();
    for (let i = 0; i < q2.count; i += 3) {
      const cy = (q2.getY(i) + q2.getY(i + 1) + q2.getY(i + 2)) / 3, cx = (q2.getX(i) + q2.getX(i + 1) + q2.getX(i + 2)) / 3, cz = (q2.getZ(i) + q2.getZ(i + 1) + q2.getZ(i + 2)) / 3;
      valleyColour(cy, 1 - qn.getY(i), fbm(cx * 0.05, cz * 0.05, 2), cc);
      for (let k = 0; k < 3; k++) { pc[(i + k) * 3] = cc.r; pc[(i + k) * 3 + 1] = cc.g; pc[(i + k) * 3 + 2] = cc.b; }
    }
    vn.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    const vt = new THREE.Mesh(vn, toonMat('#ffffff', { vertexColors: true }));
    vt.receiveShadow = true; valleyGrp.add(vt); toonOnly.push(vt);
    // realistic look: the same ground smooth with photo detail
    vg.computeVertexNormals();
    const P = vg.attributes.position as THREE.BufferAttribute, Nn = vg.attributes.normal as THREE.BufferAttribute;
    const rc = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      valleyColour(P.getY(i), 1 - Nn.getY(i), fbm(P.getX(i) * 0.05, P.getZ(i) * 0.05, 2), cc);
      rc[i * 3] = cc.r; rc[i * 3 + 1] = cc.g; rc[i * 3 + 2] = cc.b;
    }
    vg.setAttribute('color', new THREE.BufferAttribute(rc, 3));
    const vr = new THREE.Mesh(vg, gMat);
    vr.receiveShadow = true; vr.visible = false; valleyGrp.add(vr); realOnly.push(vr);
    // tall rock spires on the valley floor (solid: the suit bumps off them)
    const spPos: number[] = [], spCol: number[] = [], spIdx: number[] = [];
    for (const sp of SPIRES) {
      const { geo, boxes: bx } = spireGeometry(sp, (x, z) => heightOf(x, z, false));
      const base = spPos.length / 3;
      const gp = geo.attributes.position.array, gc = geo.attributes.color.array, gi = geo.index!.array;
      for (let i = 0; i < gp.length; i++) { spPos.push(gp[i]); spCol.push(gc[i]); }
      for (let i = 0; i < gi.length; i++) spIdx.push(gi[i] + base);
      for (const b of bx) boxes.push(b);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(spPos, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(spCol, 3));
    sg.setIndex(spIdx);
    const sgn = sg.toNonIndexed(); sgn.computeVertexNormals();
    const st = new THREE.Mesh(sgn, toonMat('#ffffff', { vertexColors: true }));
    st.castShadow = st.receiveShadow = true; valleyGrp.add(st); toonOnly.push(st);
    sg.computeVertexNormals();
    const sr = new THREE.Mesh(sg, gMat);
    sr.castShadow = sr.receiveShadow = true; sr.visible = false; valleyGrp.add(sr); realOnly.push(sr);
  }
  const valleyRiver = new River(scene, quality, (x, z) => heightOf(x, z, false), VALLEY_RIVER);

  // --- sea
  const sea = new Sea(terrainHeight, WORLD_HALF, quality, VALLEY.z1 + 80);
  group.add(sea.mesh);

  const R = rng(7);
  const add = (o: THREE.Object3D, x: number, y: number, z: number, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; group.add(o); o.updateMatrixWorld(true); return o; };
  const collide = (b: THREE.Box3, pad = 0) => { if (!b.isEmpty()) boxes.push({ min: b.min.clone().subScalar(pad), max: b.max.clone().addScalar(pad) }); };

  // --- Harbour City (src/city.ts): street grid, Blender towers, traffic and people
  const cityC = CITY_C1.clone();
  const city = buildCity(group, quality, terrainHeight, collide, rooftops, R, new THREE.Vector3(250, 0, -210), [new THREE.Vector3(304, 0, -262)]);
  const towerBoxes = city.towerBoxes;
  rooftops.sort((a, b) => b.y - a.y);
  // neon signs on the towers (made-up shop names), glowing brighter at night
  const neonMats: THREE.MeshBasicMaterial[] = [];
  {
    const names = ['SKY PIZZA', 'ROBO CAFE', 'ARCADE', 'NOODLES', 'ROCKET SHOP', 'CINEMA', 'HOTEL', 'ICE CREAM', 'GAMES', 'DONUTS', 'BOLT BURGER', 'COMICS'];
    const cols = ['#ff4fd8', '#3ff2ff', '#9dff4a', '#ff9a2a', '#ffe24a', '#b07bff'];
    const NR = rng(21);
    const picks = towerBoxes.filter((b) => b.max.y - b.min.y > 28).sort(() => NR() - 0.5).slice(0, 12);
    picks.forEach((b, i) => {
      const name = names[i % names.length], col = cols[i % cols.length];
      const tall = name.length <= 6 && NR() < 0.5;
      const cv = document.createElement('canvas'); cv.width = tall ? 96 : 384; cv.height = tall ? 384 : 96;
      const g = cv.getContext('2d')!;
      g.fillStyle = '#17132b'; g.fillRect(0, 0, cv.width, cv.height);
      g.strokeStyle = col; g.lineWidth = 6; g.shadowColor = col; g.shadowBlur = 12; g.strokeRect(8, 8, cv.width - 16, cv.height - 16);
      g.font = `900 ${tall ? 54 : 50}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = col; g.shadowBlur = 16;
      if (tall) name.split('').forEach((ch, k) => g.fillText(ch, 48, 52 + k * ((384 - 80) / Math.max(1, name.length - 1)) * (name.length > 1 ? 1 : 0)));
      else g.fillText(name, 192, 52);
      g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.75)';
      g.font = `900 ${tall ? 54 : 50}px system-ui, sans-serif`;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.15, 1.15, 1.15) });
      neonMats.push(mat);
      const w = tall ? 4 : 15, h = tall ? 16 : 4;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      const face = Math.floor(NR() * 4);
      const y = b.min.y + (b.max.y - b.min.y) * (0.3 + NR() * 0.2);
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      if (face === 0) { m.position.set(b.max.x + 0.4, y, cz); m.rotation.y = Math.PI / 2; }
      else if (face === 1) { m.position.set(b.min.x - 0.4, y, cz); m.rotation.y = -Math.PI / 2; }
      else if (face === 2) { m.position.set(cx, y, b.max.z + 0.4); }
      else { m.position.set(cx, y, b.min.z - 0.4); m.rotation.y = Math.PI; }
      group.add(m);
    });
  }
  // harbour cranes on the city's sea front
  for (const { p: { x, z }, yaw: ry } of city.craneSpots) {
    const gy = Math.max(terrainHeight(x, z), 0);
    const o = add(prop('crane'), x, gy, z, ry);
    collide(propBox(o, 23.5));
  }

  // --- bridge between home island and city
  const bA = new THREE.Vector3(140, 0, -110), bB = new THREE.Vector3(250, 0, -210);
  const deckY = 16;
  {
    const len = bA.distanceTo(bB) + 40;
    const midP = bA.clone().add(bB).multiplyScalar(0.5);
    const ang = Math.atan2(bB.x - bA.x, bB.z - bA.z);
    add(prop('bridge'), midP.x, 0, midP.z, ang);
    for (const s of [-0.28, 0.28]) {
      const px = midP.x + Math.sin(ang) * len * s, pz = midP.z + Math.cos(ang) * len * s;
      for (const side of [-1, 1]) {
        const ox = Math.cos(ang) * 7.6 * side, oz = -Math.sin(ang) * 7.6 * side;
        boxes.push({ min: new THREE.Vector3(px + ox - 1.6, -10, pz + oz - 1.6), max: new THREE.Vector3(px + ox + 1.6, 50, pz + oz + 1.6) });
      }
    }
    for (let i = 0; i <= 10; i++) {
      const p = bA.clone().lerp(bB, i / 10);
      boxes.push({ min: new THREE.Vector3(p.x - 8, deckY - 1, p.z - 8), max: new THREE.Vector3(p.x + 8, deckY + 1, p.z + 8) });
    }
  }

  // --- Version 25: slip roads join the bridge to the hangar road and down into the city's streets
  const ramp: { x: number; z: number; y: number }[] = [];
  {
    const d = bB.clone().sub(bA).normalize(), mid = bA.clone().add(bB).multiplyScalar(0.5), HALF = 94.5, TOP = deckY + 1.13;
    const eA = mid.clone().addScaledVector(d, -HALF), eB = mid.clone().addScaledVector(d, HALF);
    const pA = eA.clone().addScaledVector(d, -80);
    const node = new THREE.Vector3(323, 0, -281);   // the city junction the road lands at (on the street grid)
    // the centre line, sampled every 2 m: hangar apron -> bend -> down the home slip road -> bridge -> down into the city
    const ctrl = [new THREE.Vector3(32, 0, -4), new THREE.Vector3(44, 0, -19), new THREE.Vector3(56, 0, -33), pA, eA, eB, node];
    const line: THREE.Vector3[] = [];
    // round off the corners a little (Chaikin) on the home end, keep the straight parts straight
    let pts = ctrl.slice(0, 4);
    for (let it = 0; it < 3; it++) { const n: THREE.Vector3[] = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) { n.push(pts[i].clone().lerp(pts[i + 1], 0.25), pts[i].clone().lerp(pts[i + 1], 0.75)); } n.push(pts[pts.length - 1]); pts = n; }
    pts = [...pts, eA, eB, node];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], L = a.distanceTo(b), n = Math.max(1, Math.round(L / 2));
      for (let k = 0; k < n; k++) line.push(a.clone().lerp(b, k / n));
    }
    line.push(node.clone());
    const sm = (u: number) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
    const yA = terrainHeight(pA.x, pA.z) + 0.12, dAB = eA.distanceTo(pA), dBN = eB.distanceTo(node);
    for (const p of line) {
      const along = p.clone().sub(mid).dot(d);
      const onLine = Math.abs((p.x - mid.x) * d.z - (p.z - mid.z) * d.x) < 0.5;
      let y: number;
      if (onLine && along >= -HALF && along <= HALF) y = TOP;
      else if (onLine && along < -HALF && along >= -HALF - dAB - 0.5) y = yA + (TOP - yA) * sm(1 - (-HALF - along) / dAB);
      else if (along > HALF) y = TOP + (CITY_Y + 0.06 - TOP) * sm((along - HALF) / dBN);
      else y = terrainHeight(p.x, p.z) + 0.12;
      ramp.push({ x: p.x, z: p.z, y });
    }
    // the meshes: deck, asphalt, centre dashes, rails and pillars where it is up in the air (not on the bridge span itself)
    const deckP: number[] = [], roadP: number[] = [], sideP: number[] = [], railP: number[] = [], dashP: number[] = [], lineP: number[] = [];
    const quad = (arr: number[], a: number[], b: number[], c: number[], e: number[]) => arr.push(...a, ...b, ...c, ...a, ...c, ...e);
    const pillars: THREE.Matrix4[] = [];
    let lastPillar = -99, sAcc = 0;
    for (let i = 0; i < ramp.length - 1; i++) {
      const p = ramp[i], q = ramp[i + 1];
      const mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
      const along = (mx - mid.x) * d.x + (mz - mid.z) * d.z;
      const onSpan = Math.abs((mx - mid.x) * d.z - (mz - mid.z) * d.x) < 0.5 && Math.abs(along) < HALF;
      const dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz) || 1;
      sAcc += L;
      if (onSpan) continue;
      // side vector, using the neighbours so the joins line up
      const side = (k: number) => { const a = ramp[Math.max(0, k - 1)], b = ramp[Math.min(ramp.length - 1, k + 1)]; const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1; return [tz / tl, -tx / tl]; };
      const [px, pz] = side(i), [qx, qz] = side(i + 1);
      const at = (o: { x: number; y: number; z: number }, sx: number, sz: number, w: number, dy = 0) => [o.x + sx * w, o.y + dy, o.z + sz * w];
      const up = Math.max(p.y - terrainHeight(p.x, p.z), q.y - terrainHeight(q.x, q.z));
      quad(roadP, at(p, px, pz, -4.8, 0.03), at(q, qx, qz, -4.8, 0.03), at(q, qx, qz, 4.8, 0.03), at(p, px, pz, 4.8, 0.03));
      quad(deckP, at(p, px, pz, -7, 0), at(q, qx, qz, -7, 0), at(q, qx, qz, 7, 0), at(p, px, pz, 7, 0));
      for (const w of [-4.5, 4.5]) quad(lineP, at(p, px, pz, w - 0.12, 0.05), at(q, qx, qz, w - 0.12, 0.05), at(q, qx, qz, w + 0.12, 0.05), at(p, px, pz, w + 0.12, 0.05));
      if (Math.floor(sAcc / 4) % 2 === 0) quad(dashP, at(p, px, pz, -0.15, 0.05), at(q, qx, qz, -0.15, 0.05), at(q, qx, qz, 0.15, 0.05), at(p, px, pz, 0.15, 0.05));
      if (up > 0.6) {
        for (const w of [-7, 7]) {
          quad(sideP, at(p, px, pz, w, 0), at(q, qx, qz, w, 0), at(q, qx, qz, w, -2), at(p, px, pz, w, -2));
          quad(railP, at(p, px, pz, w * 0.98, 0), at(q, qx, qz, w * 0.98, 0), at(q, qx, qz, w * 0.98, 1.1), at(p, px, pz, w * 0.98, 1.1));
        }
        quad(sideP, at(p, px, pz, -7, -2), at(q, qx, qz, -7, -2), at(q, qx, qz, 7, -2), at(p, px, pz, 7, -2));
      }
      // pillars every 24 m where the road is well up, kept off the city's streets
      const g = terrainHeight(p.x, p.z);
      const onStreet = p.x > 200 && (Math.abs((((p.x - 399) % 38) + 38) % 38 - 19) > 12 || Math.abs((((p.z + 281) % 38) + 38) % 38 - 19) > 12);
      if (p.y - g > 3 && sAcc - lastPillar > 24 && !onStreet) {
        lastPillar = sAcc;
        const h = p.y - 2 - Math.max(g, -14) + 1;
        pillars.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, Math.max(g, -14) - 1 + h / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(3, h, 3)));
        boxes.push({ min: new THREE.Vector3(p.x - 1.6, Math.max(g, -14) - 1, p.z - 1.6), max: new THREE.Vector3(p.x + 1.6, p.y - 2, p.z + 1.6) });
      }
    }
    const mk = (arr: number[], mat: THREE.Material, shadow = false) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = shadow; group.add(m); return m;
    };
    const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide };
    mk(deckP, toonMat('#f2f2f2', { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), true);
    mk(roadP, toonMat('#3b3f47', off));
    mk(lineP, toonMat('#ffffff', { ...off, polygonOffsetUnits: -6 }));
    mk(dashP, toonMat('#ffd23a', { ...off, polygonOffsetUnits: -6 }));
    mk(sideP, toonMat('#ff8514', { side: THREE.DoubleSide }), true);
    mk(railP, toonMat('#d8282e', { side: THREE.DoubleSide }), true);
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toonMat('#b9bcc2'), Math.max(1, pillars.length));
    pillars.forEach((m, k) => pm.setMatrixAt(k, m)); pm.count = pillars.length; pm.castShadow = pm.receiveShadow = true; group.add(pm);
  }
  /** the slip-road (and bridge deck) surface height under (x, z), or -Infinity */
  const rampAt = (x: number, z: number) => {
    let best = -Infinity, bd = 7 * 7;
    for (let i = 0; i < ramp.length; i += 1) {
      const r = ramp[i], dx = x - r.x, dz = z - r.z;
      if (dx > 10 || dx < -10 || dz > 10 || dz < -10) { i += 2; continue; }
      const dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = r.y; }
    }
    return best;
  };

  // --- Skyforge base (Blender hangar) on the home island
  const hangarDoor = new THREE.Vector3(0, 0, 0);
  const launchDir = Math.PI * 0.25;
  {
    const gy = terrainHeight(0, -30);
    const hangar = prop('hangar');
    // ROCKET RONNIE'S lettering on the sign board
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 96;
    const sg = sc.getContext('2d')!; sg.fillStyle = '#1d2b6b'; sg.fillRect(0, 0, 512, 96);
    sg.font = 'italic 900 50px system-ui, sans-serif'; sg.fillStyle = '#ffffff'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillText("ROCKET RONNIE'S", 256, 50);
    sg.fillStyle = '#ff8514'; sg.fillRect(14, 42, 30, 10); sg.fillRect(468, 42, 30, 10);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(32, 6), new THREE.MeshBasicMaterial({ map: st }));
    sign.position.set(0, 23.6, 26.0); hangar.add(sign);
    add(hangar, 0, gy, -30, launchDir);
    hangarDoor.copy(new THREE.Vector3(0, 7, 30).applyMatrix4(hangar.matrixWorld));
    const c = new THREE.Vector3(0, gy, -30);
    boxes.push({ min: new THREE.Vector3(c.x - 19, gy, c.z - 19), max: new THREE.Vector3(c.x + 19, gy + 27, c.z + 19) });
    const tw = new THREE.Vector3(24, 0, -19).applyMatrix4(hangar.matrixWorld);
    boxes.push({ min: new THREE.Vector3(tw.x - 6.5, gy, tw.z - 6.5), max: new THREE.Vector3(tw.x + 6.5, gy + 41, tw.z + 6.5) });
  }

  // rescue base pad: helipad near the hangar
  const basePad = new THREE.Vector3(60, terrainHeight(60, 70), 70);
  {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 0.8, 32), toonMat('#3a414c'));
    pad.receiveShadow = true;
    pad.position.copy(basePad).add(new THREE.Vector3(0, 0.4, 0)); group.add(pad);
    const hc = document.createElement('canvas'); hc.width = 128; hc.height = 128;
    const g = hc.getContext('2d')!; g.strokeStyle = '#fff'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4ff0ff'; g.font = '900 80px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+', 64, 68);
    const t = new THREE.CanvasTexture(hc);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    top.position.copy(basePad).add(new THREE.Vector3(0, 0.85, 0)); group.add(top);
    basePad.y += 1;
  }

  // lighthouse (Blender) with a turning beam
  const lhP = new THREE.Vector3(360, 0, 420);
  {
    const gy = terrainHeight(lhP.x, lhP.z);
    lhP.y = gy;
    add(prop('lighthouse'), lhP.x, gy, lhP.z, 0.4);
    boxes.push({ min: new THREE.Vector3(lhP.x - 5, gy, lhP.z - 5), max: new THREE.Vector3(lhP.x + 5, gy + 42, lhP.z + 5) });
    lhP.y = gy + 42.5;
  }

  // fishing boat out at sea (a rescue spot)
  const boatP = new THREE.Vector3(-120, 0.2, 420);
  const boat = add(prop('boat_fish'), boatP.x, boatP.y, boatP.z, 0.6);
  boatP.y = 2.6;

  // mountain peak
  let peak = new THREE.Vector3(-420, 0, -330);
  {
    let best = -1;
    for (let i = 0; i < 400; i++) {
      const x = -420 + (R() - 0.5) * 160, z = -330 + (R() - 0.5) * 160;
      const h = terrainHeight(x, z);
      if (h > best) { best = h; peak = new THREE.Vector3(x, h, z); }
    }
  }

  // trees and rocks: Blender models, instanced
  {
    const N = quality === 'low' ? 200 : 380;
    const palms: THREE.Matrix4[] = [], rounds: THREE.Matrix4[] = [], pines: THREE.Matrix4[] = [], rocks: THREE.Matrix4[] = [];
    const yAx = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < N * 10 && palms.length + rounds.length + pines.length < N; i++) {
      const x = (R() - 0.5) * SIZE, z = (R() - 0.5) * SIZE;
      const h = terrainHeight(x, z);
      if (h < 1.8 || h > 95) continue;
      if (inCityArea(x, z)) continue; // city
      if (Math.hypot(x, z + 30) < 62 || Math.hypot(x - 60, z - 70) < 22 || Math.hypot(x - 360, z - 420) < 16) continue; // base, pad, lighthouse
      if (Math.hypot(x - CANYON_C.x, z - CANYON_C.z) < 200 && canyonDist(x, z) < 34) continue; // canyon walls
      const s = 0.85 + R() * 0.7;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.28), new THREE.Vector3(s, s, s));
      if (h < 14) palms.push(m.multiply(new THREE.Matrix4().makeScale(1.3, 1.3, 1.3)));
      else if (h < 45) (R() < 0.7 ? rounds : palms).push(m);
      else pines.push(m.multiply(new THREE.Matrix4().makeScale(1.4, 1.4, 1.4)));
    }
    for (let i = 0; i < 2000 && rocks.length < (quality === 'low' ? 60 : 120); i++) {
      const x = (R() - 0.5) * SIZE, z = (R() - 0.5) * SIZE;
      const h = terrainHeight(x, z);
      if (h < -1.5 || h > 120 || Math.hypot(x, z + 30) < 62 || inCityArea(x, z)) continue;
      const s = 1.2 + R() * (h < 2 ? 4 : 2.5);
      rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.2, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.28), new THREE.Vector3(s, s * (0.6 + R() * 0.6), s)));
    }
    // the Jungle Valley mainland: palms on the beach, round trees on the floor, pines up on the ridges
    {
      const VR = rng(91), NV = quality === 'low' ? 260 : 520;
      for (let i = 0, n = 0; i < NV * 12 && n < NV; i++) {
        const x = VALLEY.x0 + VR() * (VALLEY.x1 - VALLEY.x0), z = VALLEY.z0 + VR() * (VALLEY.z1 - VALLEY.z0);
        const h = terrainHeight(x, z);
        if (h < 1.8 || h > 290) continue;
        if (VALLEY_RIVER.info(x, z).d < VALLEY_RIVER.w + 4) continue;
        if (SPIRES.some((sp) => Math.hypot(x - sp.x, z - sp.z) < sp.r * 1.6 + 3)) continue;
        if (Math.abs(terrainHeight(x + 2, z) - h) + Math.abs(terrainHeight(x, z + 2) - h) > 3.2) continue;
        const s = 1 + VR() * 0.8;
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(yAx, VR() * 6.28), new THREE.Vector3(s, s, s));
        if (h < 8) palms.push(m.multiply(new THREE.Matrix4().makeScale(1.3, 1.3, 1.3)));
        else if (h < 120) (VR() < 0.8 ? rounds : palms).push(m.multiply(new THREE.Matrix4().makeScale(1.2, 1.2, 1.2)));
        else pines.push(m.multiply(new THREE.Matrix4().makeScale(1.5, 1.5, 1.5)));
        n++;
      }
    }
    toonOnly.push(...scatter(group, 'palm', palms, true, true), ...scatter(group, 'round_tree', rounds, true, true), ...scatter(group, 'pine', pines, true, true));
    // boulders: toon stone in the comic look, mossy photo granite in the realistic look
    const rk = scatter(group, 'rock', rocks, false);
    toonOnly.push(...rk);
    for (const im of rk) {
      const g0 = im.geometry.clone(); for (const k of Object.keys(g0.attributes)) if (k !== 'position') g0.deleteAttribute(k);
      const sg = mergeVertices(g0, 0.02); sg.computeVertexNormals();
      const r2 = new THREE.InstancedMesh(sg, rockMaterial(), im.count);
      r2.instanceMatrix = im.instanceMatrix; r2.receiveShadow = true; r2.castShadow = true; r2.visible = false;
      r2.computeBoundingSphere(); group.add(r2); realOnly.push(r2);
    }
  }

  // --- rope bridges across Red Canyon (Blender)
  for (const t of [0.33, 0.56, 0.76]) {
    const a = canyonPoint(t), b = canyonPoint(t + 0.01);
    const tx = b.x - a.x, tz = b.y - a.y, tl = Math.hypot(tx, tz);
    const px = -tz / tl, pz = tx / tl;
    const h1 = terrainHeight(a.x + px * 34, a.y + pz * 34), h2 = terrainHeight(a.x - px * 34, a.y - pz * 34);
    const o = prop('rope_bridge');
    o.position.set(a.x, Math.min(h1, h2) - 0.3, a.y);
    o.rotation.y = Math.atan2(px, pz);
    o.scale.set(1, 1, 1.7);
    group.add(o);
  }

  // --- puffy toon clouds (one instanced mesh); flying into one fills the screen with mist
  const cloudU = { real: { value: 0 }, lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, fogC: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 1 } };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudU,
    vertexShader: `varying vec3 vN; varying vec3 vW;
      void main(){ mat4 mm = modelMatrix * instanceMatrix; vec4 w = mm * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(mm) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 lit; uniform vec3 shade; uniform vec3 sunDir; uniform vec3 fogC; uniform float fogNear; uniform float fogFar; uniform float real; varying vec3 vN; varying vec3 vW;
      float cH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float cN(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(cH(i), cH(i + vec3(1,0,0)), f.x), mix(cH(i + vec3(0,1,0)), cH(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(cH(i + vec3(0,0,1)), cH(i + vec3(1,0,1)), f.x), mix(cH(i + vec3(0,1,1)), cH(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){ vec3 n = normalize(vN); float l = dot(n, sunDir); vec3 V = normalize(cameraPosition - vW);
        if (real > 0.5) {
          // soft cumulus: wrapped light, a silver lining towards the sun, wispy see-through edges broken up by noise
          float nz = cN(vW * 0.045) * 0.6 + cN(vW * 0.13) * 0.4;
          float ndv = max(dot(n, V), 0.0);
          float a = smoothstep(0.05, 0.55, ndv * 0.9 + (nz - 0.5) * 0.7);
          float wrap = clamp(l * 0.5 + 0.5, 0.0, 1.0);
          vec3 c = mix(shade * 1.05, lit * 1.1, smoothstep(0.15, 0.95, wrap + (nz - 0.5) * 0.35));
          c += lit * pow(1.0 - ndv, 3.0) * max(dot(-V, sunDir), 0.0) * 0.6;
          float f = smoothstep(fogNear, fogFar * 1.25, length(vW - cameraPosition));
          gl_FragColor = vec4(mix(c, fogC, f * 0.85), a * 0.92);
          return;
        }
        vec3 c = l > 0.15 ? lit : mix(shade, lit, 0.35);
        if (l < -0.35) c = shade;
        c = mix(c, lit * 1.08, pow(1.0 - max(dot(n, V), 0.0), 3.0) * 0.6);
        float f = smoothstep(fogNear, fogFar * 1.25, length(vW - cameraPosition));
        gl_FragColor = vec4(mix(c, fogC, f * 0.85), 1.0); }`,
  });
  interface Lump { c: number; off: THREE.Vector3; s: THREE.Vector3 }
  const cloudC: { p: THREE.Vector3; speed: number; lumps: Lump[] }[] = [];
  const lumps: Lump[] = [];
  const NC = 34;
  for (let i = 0; i < NC; i++) {
    const big = 1 + R() * 0.8;
    const cp = new THREE.Vector3((R() - 0.5) * 1700, 130 + R() * 170, (R() - 0.5) * 1700);
    const cl = { p: cp, speed: 2 + (i % 3), lumps: [] as Lump[] };
    const n = 5 + Math.floor(R() * 5);
    for (let k = 0; k < n; k++) {
      const s = (11 + R() * 13) * big;
      const off = new THREE.Vector3((k - n / 2) * 13 * big + (R() - 0.5) * 8, (R() - 0.3) * 9 * big + (k % 2 ? 6 : 0), (R() - 0.5) * 20 * big);
      const L = { c: i, off, s: new THREE.Vector3(s * 1.25, s * 0.85, s) };
      cl.lumps.push(L); lumps.push(L);
    }
    cloudC.push(cl);
  }
  const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), cloudMat, lumps.length);
  clouds.frustumCulled = false;
  group.add(clouds);
  const cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), cv = new THREE.Vector3();
  // realistic look: photo cloud puffs instead of the toon lumps
  const cloudB = cloudBillboards(lumps.length, cloudU);
  cloudB.visible = false;
  group.add(cloudB);
  const bs = new THREE.Vector3();
  const placeClouds = () => {
    lumps.forEach((L, i) => {
      cm.compose(cv.copy(cloudC[L.c].p).add(L.off), cq, L.s); clouds.setMatrixAt(i, cm);
      cm.compose(cv, cq, bs.set(L.s.x * 2.9, L.s.x * 2.9 * 0.82, 1)); cloudB.setMatrixAt(i, cm);
    });
    clouds.instanceMatrix.needsUpdate = true; cloudB.instanceMatrix.needsUpdate = true;
  };
  placeClouds();

  const life = new Life(group, sea, { bA, bB, deckY }, lhP, quality);
  const extras = new SkyExtras(scene, boxes, peak, quality);

  const applySky = () => {
    const p = env.p;
    sea.setSky(p, env.sunDir);
    for (const rv of [river, valleyRiver]) rv.setSky(new THREE.Color(p.seaSky), new THREE.Color(p.sunCol).multiplyScalar(p.sunSize > 0 ? 1 : 0.3), env.sunDir, p.night || 0);
    (cloudU.lit.value as THREE.Color).set(p.cloud); (cloudU.shade.value as THREE.Color).set(p.cloudShade);
    (cloudU.sunDir.value as THREE.Vector3).copy(env.sunDir);
    (cloudU.fogC.value as THREE.Color).set(p.fog); cloudU.fogNear.value = p.fogNear; cloudU.fogFar.value = p.fogFar;
    cloudU.real.value = envLook.real ? 1 : 0;
    cloudMat.transparent = envLook.real; cloudMat.depthWrite = !envLook.real; cloudMat.needsUpdate = true;
    clouds.count = Math.min(lumps.length, Math.round(lumps.length * Math.min(1, 0.62 * p.cloudCover)));
    cloudB.count = clouds.count;
    clouds.visible = !envLook.real; cloudB.visible = envLook.real;
    // storms bring the clouds down
    cloudC.forEach((c, i) => { c.p.y = p.rain ? 90 + (i % 5) * 18 : 130 + ((i * 53) % 170); });
    placeClouds();
    extras.setSky(p, env.sunDir);
    const night = p.night || 0;
    setWindowGlow(night);
    for (const m of neonMats) m.color.setScalar(night ? 2.1 : 1.15);
    life.setNight(night);
    city.setSky(p, env.sunDir);
  };
  applySky();

  let t = 0;
  return {
    group, boxes, rooftops, hangarDoor, launchDir, basePad, trail, sea, life, extras, city: cityC, plaza: city.plaza, cityLife: city,
    setReal(real: boolean) {
      for (const o of realOnly) o.visible = real;
      for (const o of toonOnly) o.visible = !real;
    },
    setWash(p: THREE.Vector3, k: number) { washU.uWash.value.copy(p); washU.uWashK.value = k; },
    inCanyon(p: THREE.Vector3) {
      if (Math.hypot(p.x - CANYON_C.x, p.z - CANYON_C.z) > 170) return false;
      return canyonDist(p.x, p.z) < 26 && p.y < 50;
    },
    get env() { return env; },
    lighthouse: lhP, boat: boatP, peak,
    bridge: { a: bA, b: bB, deckY },
    groundAt(x: number, z: number, y?: number) { const g = terrainHeight(x, z), r = rampAt(x, z); return r > g && (y === undefined || y > r - 2.5) ? r : g; },
    river, valleyRiver,
    nearestFall(p: THREE.Vector3) { const a = river.nearestFall(p), b = valleyRiver.nearestFall(p); return a.distanceToSquared(p) < b.distanceToSquared(p) ? a : b; },

    setSky(id: SkyId, force = false) {
      if (env.id === id && !force) return;
      env.dispose();
      env = new Env(scene, id, quality);
      applySky();
    },
    cloudAt(p: THREE.Vector3) {
      let best = 0;
      for (let i = 0; i < clouds.count; i++) {
        const L = lumps[i];
        const c = cloudC[L.c].p;
        const dx = (p.x - c.x - L.off.x) / L.s.x, dy = (p.y - c.y - L.off.y) / L.s.y, dz = (p.z - c.z - L.off.z) / L.s.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < 1.4) best = Math.max(best, Math.min(1, (1.4 - d) / 0.9));
      }
      return Math.max(best, extras.cloudAt(p));
    },
    update(dt, cam, focus, vel) {
      t += dt;
      env.update(dt, cam, focus, vel);
      sea.update(dt, cam.position);
      river.update(dt, cam.position);
      valleyRiver.update(dt, cam.position);
      for (const c of cloudC) { c.p.x += dt * c.speed; if (c.p.x > 900) c.p.x = -900; }
      placeClouds();
      boat.position.y = 0.2 + Math.sin(t * 1.3) * 0.25; boat.rotation.z = Math.sin(t * 0.9) * 0.05;
      life.update(dt, t, focus);
      extras.update(dt, cam);
      city.update(dt, cam.position, focus);
      washU.uTime.value = t;
      washU.uWashK.value *= Math.exp(-dt * 4);
    },
  } as World;
}
