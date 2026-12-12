import * as THREE from 'three';
import { fbm } from './noise';
import { RiverPath } from './river';

// Jungle Valley (Version 21): a big mainland north of the islands. A wide green valley runs inland
// from a beach, between jungle ridges 250-400 m high, with tall rock spires standing on its floor.
// Its river comes off a high shelf at the head of the valley as a tall waterfall, drops over two
// more rock steps and winds down to the sea. The outer slopes of the ridges fall away to the sea.

/** the mainland's rectangle (x, z) */
export const VALLEY = { x0: -830, x1: 830, z0: 600, z1: 2320 };
export const VALLEY_MOUTH = new THREE.Vector3(0, 0, 720);

const sm = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };

/** the valley's middle line wanders gently left and right */
export function vCentre(z: number) { return 70 * Math.sin((z - 700) / 300) + 28 * Math.sin((z - 700) / 130 + 1.3); }
/** half width of the flat-ish valley floor */
function halfW(z: number) { return 125 + 45 * Math.sin((z - 700) / 210) + 40 * sm((900 - z) / 200); }

/** rock steps across the valley floor (waterfalls where the river crosses them), from the sea inland */
const STEPS = [{ z: 1180, d: 14 }, { z: 1610, d: 18 }, { z: 2085, d: 70 }];
function stepZ(i: number, x: number) { return STEPS[i].z + 20 * Math.sin(x / 57 + i * 2.1); }

/** valley floor height (before the river and bumps) */
export function vFloor(x: number, z: number) {
  let f = 2.2 + 0.017 * (z - 720);
  for (let i = 0; i < STEPS.length; i++) f += STEPS[i].d * sm((z - stepZ(i, x) + 4) / 8);
  return f;
}

/** the river's course: from the high shelf at the head down to the beach */
const RCTRL: [number, number][] = [];
for (let z = 2215; z >= 690; z -= 55) RCTRL.push([vCentre(z) + 34 * Math.sin((z - 700) / 92) * sm((2120 - z) / 80), z]);
export const VALLEY_RIVER = new RiverPath(RCTRL, 12, (_s, x, z) => vFloor(x, z) - 0.9, 220, [0, 0, 1], 70);

/** tall rock spires on the valley floor and lower slopes: x, z, base radius, height */
export const SPIRES: { x: number; z: number; r: number; h: number; lean: number; seed: number }[] = [];
{
  let s = 41;
  const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 400 && SPIRES.length < 16; i++) {
    const z = 820 + R() * 1220, side = R() < 0.5 ? -1 : 1;
    const x = vCentre(z) + side * (25 + R() * (halfW(z) + 50));
    const rv = VALLEY_RIVER.info(x, z);
    if (rv.d < 38) continue;
    let near = false;
    for (const o of SPIRES) if (Math.hypot(o.x - x, o.z - z) < 70) near = true;
    for (let k = 0; k < STEPS.length; k++) if (Math.abs(z - stepZ(k, x)) < 30) near = true;
    if (near) continue;
    SPIRES.push({ x, z, r: 9 + R() * 9, h: 55 + R() * 85, lean: (R() - 0.5) * 0.12, seed: R() * 100 });
  }
}

/** the mainland ground height at (x, z), or -Infinity outside it */
export function valleyHeight(x: number, z: number) {
  if (x < VALLEY.x0 || x > VALLEY.x1 || z < VALLEY.z0 || z > VALLEY.z1) return -Infinity;
  const c = vCentre(z), dx = Math.abs(x - c), hw = halfW(z);
  const f = vFloor(x, z) + (fbm(x * 0.02 + 40, z * 0.02, 3) - 0.5) * 3.2;
  // ridges either side: highest a few hundred metres out, craggy, rising as you go inland
  const ridged = 1 - Math.abs(fbm(x * 0.0045 + 7, z * 0.0045, 3) * 2 - 1);
  const H = (250 + 90 * Math.sin(z / 310) + 70 * ridged) * sm((z - 640) / 360);
  const n = fbm(x * 0.009, z * 0.009 + 11, 4);
  const WR = 250; // floor edge to ridge top
  const u = (dx - hw) / WR;
  let h: number;
  if (u <= 0) h = f;
  else if (u <= 1) h = f + (H * Math.pow(sm(u), 1.25) + (n - 0.5) * 60 * sm(u * 2)) * (0.8 + 0.3 * ridged);
  else {
    // the far side of the ridge drops away to the sea
    const top = f + (H + (n - 0.5) * 60) * (0.8 + 0.3 * ridged);
    h = -14 + (top + 14) * (1 - sm((u - 1) * WR / 300));
  }
  // the head of the valley: a high shelf (the top of the big fall), then a great wall behind it
  h += 200 * sm((z - 2245) / 130) * (0.65 + 0.7 * n) * sm(1.3 - Math.max(0, u));
  // tops stay under the cloud deck (430 m): the highest crags ease off towards 380 m
  if (h > 290) h = 290 + 90 * Math.tanh((h - 290) / 90);
  // beach at the mouth, sea round the edges
  const land = sm((z - 650) / 80) * sm((VALLEY.x1 - Math.abs(x)) / 90) * sm((VALLEY.z1 - z) / 70);
  h = -14 + (h + 14) * land;
  // the river channel
  const rc = VALLEY_RIVER.carve(x, z);
  return rc < h ? rc : h;
}

/** a rough, leaning rock spire: rings of noisy points tapering up to a ragged top with a green cap */
export function spireGeometry(sp: typeof SPIRES[number], groundAt: (x: number, z: number) => number) {
  const RAD = 14, RINGS = 14;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  let gy = 1e9;
  for (let a = 0; a < 8; a++) gy = Math.min(gy, groundAt(sp.x + Math.cos(a * 0.785) * sp.r, sp.z + Math.sin(a * 0.785) * sp.r));
  const base = gy - 4, top = gy + sp.h;
  for (let j = 0; j <= RINGS; j++) {
    const v = j / RINGS;
    const y = base + (top - base) * v;
    const rr = sp.r * (1.25 - 0.55 * v + 0.25 * Math.sin(v * 7 + sp.seed) * (1 - v)) * (j === RINGS ? 0.82 : 1);
    const ox = sp.lean * (y - base), oz = sp.lean * 0.6 * (y - base);
    for (let i = 0; i <= RAD; i++) {
      const a = (i / RAD) * Math.PI * 2;
      const k = 0.78 + 0.45 * fbm(Math.cos(a) * 1.7 + sp.seed, v * 4 + Math.sin(a) * 1.7, 3);
      pos.push(sp.x + ox + Math.cos(a) * rr * k, y + (j === RINGS ? (k - 1) * 6 : 0), sp.z + oz + Math.sin(a) * rr * k);
      const green = j >= RINGS - 1 ? 1 : 0;
      const sh = 0.88 + 0.22 * fbm(a * 3 + sp.seed, y * 0.08, 2);
      if (green) col.push(0.3 * sh, 0.55 * sh, 0.24 * sh); else col.push(0.56 * sh, 0.52 * sh, 0.47 * sh);
    }
  }
  for (let j = 0; j < RINGS; j++) for (let i = 0; i < RAD; i++) {
    const a = j * (RAD + 1) + i, b = a + RAD + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // a cap on top
  const ci = pos.length / 3;
  pos.push(sp.x + sp.lean * (top - base), top + 3, sp.z + sp.lean * 0.6 * (top - base)); col.push(0.32, 0.58, 0.26);
  const tr = RINGS * (RAD + 1);
  for (let i = 0; i < RAD; i++) idx.push(tr + i, ci, tr + i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // collision: three stacked boxes that shrink towards the top
  const boxes: { min: THREE.Vector3; max: THREE.Vector3 }[] = [];
  for (let k = 0; k < 3; k++) {
    const y0 = base + (top - base) * k / 3, y1 = base + (top - base) * (k + 1) / 3;
    const r = sp.r * (1.15 - 0.5 * (k + 0.5) / 3) * 0.95, cx = sp.x + sp.lean * (y0 + y1 - 2 * base) / 2, cz = sp.z + sp.lean * 0.6 * (y0 + y1 - 2 * base) / 2;
    boxes.push({ min: new THREE.Vector3(cx - r, y0, cz - r), max: new THREE.Vector3(cx + r, y1, cz + r) });
  }
  return { geo: g, boxes, top: new THREE.Vector3(sp.x + sp.lean * (top - base), top, sp.z + sp.lean * 0.6 * (top - base)) };
}

/** colour of the mainland ground: sand, jungle green, darker high forest, grey cliffs */
export function valleyColour(h: number, slope: number, n: number, out: THREE.Color) {
  if (h < 1.6) return out.setRGB(0.93, 0.85, 0.6);
  if (slope > 0.82) return out.setRGB(0.55 + n * 0.08, 0.51 + n * 0.06, 0.46);
  if (h > 300) return out.setRGB(0.42 + n * 0.12, 0.5 + n * 0.1, 0.36);
  return out.setRGB(0.3 + n * 0.12, 0.6 + n * 0.1 - Math.min(0.12, h / 2500), 0.26);
}

/** is (x, z) on the mainland (for the flight limits) */
export function inValley(x: number, z: number) { return Math.abs(x) < 800 && z > 480 && z < 2290; }
