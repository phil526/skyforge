import * as THREE from 'three';
import { riverInfo, RIVER_W } from './river';
import { VALLEY, VALLEY_RIVER, SPIRES } from './valley';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { terrainHeight, CANYON_C } from './world';
import { inCityArea } from './city';
import { propParts } from './props';
import { rockMaterial } from './ground';
import { NESTS, ruinsGeo } from './sentry';
import leavesUrl from '../assets/tex/leaves.webp';
import barkUrl from '../assets/tex/bark.jpg';
import canopyUrl from '../assets/tex/canopy.webp';

// Version 18 realism: a rainforest for the realistic look, after Philip's reference clip.
// Plants and trees are built here from leaf cards that use one photo sheet of nine tropical leaves
// (made in ChatGPT, keyed to alpha): banana, monstera, fern, elephant ear, palm, heliconia, philodendron,
// a sprig of round leaves and grass blades. Undergrowth is laid out around the camera (like the grass),
// jungle trees and palms are scattered once over all the green land. The comic look keeps the old trees.

const loader = new THREE.TextureLoader();
function tex(url: string, srgb = true, repeat = false) {
  const t = loader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export const LEAF = { banana: 0, monstera: 1, fern: 2, ear: 3, palm: 4, heli: 5, philo: 6, sprig: 7, grass: 8 };

interface Builder { pos: number[]; nrm: number[]; uv: number[]; col: number[]; idx: number[] }
const newB = (): Builder => ({ pos: [], nrm: [], uv: [], col: [], idx: [] });
function toGeo(b: Builder) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3();
/**
 * One leaf card: a strip from base to tip that arches and droops, with a slight fold along the midrib.
 * base: where it grows from; yaw: direction it points out; pitch: angle up from flat (rad); droop: how much it bends down along its length.
 * Normals point away from `centre` (plus up) so a plant shades softly like one leafy mass.
 */
function leafCard(b: Builder, cell: number, base: THREE.Vector3, yaw: number, pitch: number, len: number, width: number,
  droop: number, centre: THREE.Vector3, shade = 1, roll = 0, segs = 4, grid = 3) {
  const col = cell % grid, row = Math.floor(cell / grid);
  const u0 = col / grid + 0.004, u1 = (col + 1) / grid - 0.004, vTop = 1 - row / grid - 0.004, vBot = 1 - (row + 1) / grid + 0.004;
  const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  if (roll) side.applyAxisAngle(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), roll);
  const p = base.clone();
  const start = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const s = i / segs;
    const a = pitch - droop * s * s;
    _d.set(Math.sin(yaw) * Math.cos(a), Math.sin(a), Math.cos(yaw) * Math.cos(a));
    if (i > 0) p.addScaledVector(_d, len / segs);
    for (let k = 0; k < 3; k++) {
      const x = (k - 1) * width * 0.5;
      _v.copy(p).addScaledVector(side, x);
      _v.y += Math.abs(x) * 0.18; // midrib fold
      b.pos.push(_v.x, _v.y, _v.z);
      _n.copy(_v).sub(centre); _n.y = Math.max(_n.y, 0) + 0.6 * len; _n.normalize();
      b.nrm.push(_n.x, _n.y, _n.z);
      b.uv.push(u0 + (u1 - u0) * (k / 2), vBot + (vTop - vBot) * s);
      // darker towards the base and the inside of the plant (cheap ambient occlusion)
      const ao = (0.55 + 0.45 * Math.min(1, s * 1.6 + 0.25)) * shade;
      b.col.push(ao, ao, ao);
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < 2; k++) {
    const a0 = start + i * 3 + k, a1 = a0 + 1, b0 = a0 + 3, b1 = b0 + 1;
    b.idx.push(a0, b0, a1, a1, b0, b1);
  }
}

/** a tapered, slightly bending trunk with flared roots; bark UVs wrap around and run up it */
function trunk(b: Builder, base: THREE.Vector3, h: number, r0: number, r1: number, lean: THREE.Vector2, flare = 1.8, radial = 7, segs = 6) {
  const start = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const s = i / segs;
    const r = THREE.MathUtils.lerp(r0, r1, s) * (1 + flare * Math.pow(1 - s, 6));
    const cx = base.x + lean.x * s * s * h, cz = base.z + lean.y * s * s * h, cy = base.y + s * h;
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const rr = r * (1 + (s < 0.2 ? 0.35 * Math.max(0, Math.sin(a * 3 + base.x)) * (1 - s / 0.2) : 0));
      b.pos.push(cx + Math.cos(a) * rr, cy, cz + Math.sin(a) * rr);
      b.nrm.push(Math.cos(a), 0.15, Math.sin(a));
      b.uv.push(k / radial * Math.max(1, Math.round(r0 * 4)), s * h / 3);
      const ao = 0.55 + 0.45 * Math.min(1, s * 3);
      b.col.push(ao, ao, ao);
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < radial; k++) {
    const a0 = start + i * (radial + 1) + k, a1 = a0 + 1, b0 = a0 + radial + 1, b1 = b0 + 1;
    b.idx.push(a0, b0, a1, a1, b0, b1);
  }
}

// ---------------- plant shapes (undergrowth)
type Shape = (b: Builder, R: () => number) => void;
const O = new THREE.Vector3();
const UNDER: { name: string; shape: Shape; weight: number; scale: [number, number] }[] = [
  { name: 'banana', weight: 1.1, scale: [1.1, 1.8], shape: (b, R) => {
    const top = new THREE.Vector3(0, 1.3, 0);
    trunk(b, O, 1.4, 0.12, 0.09, new THREE.Vector2(0, 0), 0.3, 5, 2);
    for (let i = 0; i < 7; i++) leafCard(b, LEAF.banana, top.clone().setY(1.0 + R() * 0.5), i * 0.9 + R() * 0.4, 1.0 + R() * 0.4, 2.2 + R() * 0.7, 2.2 + R() * 0.4, 1.9, O, 1, (R() - 0.5) * 0.5);
  } },
  { name: 'fern', weight: 1.6, scale: [0.9, 1.5], shape: (b, R) => {
    for (let i = 0; i < 11; i++) leafCard(b, LEAF.fern, new THREE.Vector3(0, 0.05, 0), i * 0.57 + R() * 0.3, 0.95 + R() * 0.45, 1.3 + R() * 0.4, 1.0, 1.7, O, 0.95);
  } },
  { name: 'monstera', weight: 1.0, scale: [1.0, 1.6], shape: (b, R) => {
    for (let i = 0; i < 8; i++) {
      const yaw = i * 0.8 + R() * 0.5, h = 0.5 + R() * 0.7, out = 0.35 + R() * 0.3;
      leafCard(b, LEAF.monstera, new THREE.Vector3(Math.sin(yaw) * out, h, Math.cos(yaw) * out), yaw, 0.35 + R() * 0.4, 1.1 + R() * 0.3, 1.1 + R() * 0.2, 0.7, O, 1, (R() - 0.5) * 0.7, 3);
    }
  } },
  { name: 'ear', weight: 0.9, scale: [1.1, 1.9], shape: (b, R) => {
    for (let i = 0; i < 6; i++) {
      const yaw = i * 1.05 + R() * 0.5, h = 0.8 + R() * 0.8, out = 0.25 + R() * 0.25;
      leafCard(b, LEAF.ear, new THREE.Vector3(Math.sin(yaw) * out, h, Math.cos(yaw) * out), yaw, 0.55 + R() * 0.4, 1.3 + R() * 0.4, 1.3, 0.9, O, 1, (R() - 0.5) * 0.6, 3);
    }
  } },
  { name: 'heli', weight: 0.8, scale: [1.0, 1.6], shape: (b, R) => {
    for (let i = 0; i < 9; i++) leafCard(b, LEAF.heli, new THREE.Vector3((R() - 0.5) * 0.3, 0.1, (R() - 0.5) * 0.3), i * 0.7 + R() * 0.4, 1.25 + R() * 0.2, 1.6 + R() * 0.5, 1.0, 0.8, O, 1, (R() - 0.5) * 0.4, 3);
  } },
  { name: 'philo', weight: 1.1, scale: [0.8, 1.3], shape: (b, R) => {
    for (let i = 0; i < 10; i++) {
      const yaw = i * 0.63 + R() * 0.4, h = 0.15 + R() * 0.45;
      leafCard(b, LEAF.philo, new THREE.Vector3(Math.sin(yaw) * 0.2, h, Math.cos(yaw) * 0.2), yaw, 0.5 + R() * 0.5, 0.8 + R() * 0.3, 0.8, 0.9, O, 0.95, (R() - 0.5) * 0.6, 3);
    }
  } },
  { name: 'shrub', weight: 1.3, scale: [1.0, 1.8], shape: (b, R) => {
    const c = new THREE.Vector3(0, 0.6, 0);
    for (let i = 0; i < 16; i++) {
      const yaw = R() * 6.283, h = 0.1 + R() * 0.9;
      leafCard(b, LEAF.sprig, new THREE.Vector3(Math.sin(yaw) * 0.15, h, Math.cos(yaw) * 0.15), yaw, 0.4 + R() * 0.9, 0.8 + R() * 0.4, 0.8, 0.4, c, 0.9, (R() - 0.5) * 1.2, 2);
    }
  } },
  { name: 'grass', weight: 2.2, scale: [0.7, 1.3], shape: (b, R) => {
    for (let i = 0; i < 4; i++) leafCard(b, LEAF.grass, new THREE.Vector3(0, -0.02, 0), i * 0.785 + R() * 0.3, 1.45, 0.9 + R() * 0.3, 0.9, 0.3, new THREE.Vector3(0, -1, 0), 1, 0, 2);
  } },
];

// ---------------- trees (scattered once)
/** a crown clump: photo canopy cards crossed upright plus a few tipped ones, so it reads as a leafy mass from any side and from above */
function clump(b: Builder, c: THREE.Vector3, size: number, R: () => number, shade = 1) {
  const centre = c.clone().setY(c.y - size * 0.25);
  const y0 = R() * 3.14;
  for (let k = 0; k < 3; k++) {
    const yaw = y0 + k * 1.047;
    leafCard(b, Math.floor(R() * 4), c.clone().add(new THREE.Vector3(0, -size * 0.5, 0)), yaw, Math.PI / 2, size, size, 0, centre, shade * (0.85 + R() * 0.2), 0, 1, 2);
  }
  for (let k = 0; k < 2; k++) {
    const yaw = R() * 6.283, pitch = 0.25 + R() * 0.3;
    const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    leafCard(b, Math.floor(R() * 4), c.clone().addScaledVector(d, -size * 0.5).add(new THREE.Vector3(0, size * 0.15, 0)), yaw, pitch, size, size, 0, centre, shade, (R() - 0.5) * 0.6, 1, 2);
  }
}

function jungleTree(R: () => number, tall: boolean) {
  const bark = newB(), leaves = newB();
  const h = tall ? 18 : 9;
  const lean = new THREE.Vector2((R() - 0.5) * 0.1, (R() - 0.5) * 0.1);
  trunk(bark, O, h, tall ? 0.75 : 0.4, tall ? 0.38 : 0.22, lean, 1.4, 7, 5);
  const top = new THREE.Vector3(lean.x * h, h, lean.y * h);
  const nb = tall ? 4 : 3;
  const ends: THREE.Vector3[] = [top.clone().add(new THREE.Vector3(0, tall ? 2.2 : 1.4, 0))];
  for (let i = 0; i < nb; i++) {
    const yaw = (i / nb) * 6.283 + R() * 0.8, up = 0.5 + R() * 0.4, L = (tall ? 4.2 : 2.6) * (0.75 + R() * 0.4);
    const start = top.clone().setY(h * (0.8 + R() * 0.15));
    const end = start.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(up) * L, Math.sin(up) * L, Math.cos(yaw) * Math.cos(up) * L));
    const br = newB();
    trunk(br, O, L, tall ? 0.26 : 0.15, 0.1, new THREE.Vector2(0, 0), 0, 4, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize());
    const off = bark.pos.length / 3;
    for (let k = 0; k < br.pos.length; k += 3) {
      _v.set(br.pos[k], br.pos[k + 1], br.pos[k + 2]).applyQuaternion(q).add(start);
      bark.pos.push(_v.x, _v.y, _v.z);
      _n.set(br.nrm[k], br.nrm[k + 1], br.nrm[k + 2]).applyQuaternion(q);
      bark.nrm.push(_n.x, _n.y, _n.z);
    }
    bark.uv.push(...br.uv); bark.col.push(...br.col); for (const ix of br.idx) bark.idx.push(ix + off);
    ends.push(end);
  }
  for (const [i, e] of ends.entries()) clump(leaves, e, (tall ? 7.5 : 5) * (i ? 0.85 + R() * 0.3 : 1.1), R, i ? 0.95 : 1.05);
  return { bark: toGeo(bark), leaves: toGeo(leaves), canopy: true };
}

function palmTree(R: () => number) {
  const bark = newB(), leaves = newB();
  const h = 11 + R() * 3;
  const lean = new THREE.Vector2(0.18, 0.05);
  trunk(bark, O, h, 0.26, 0.2, lean, 0.5, 7, 8);
  const top = new THREE.Vector3(lean.x * h, h, lean.y * h);
  for (let i = 0; i < 12; i++) {
    const yaw = i * 0.52 + R() * 0.3;
    leafCard(leaves, LEAF.palm, top.clone(), yaw, 0.5 + R() * 0.5, 4.2 + R() * 1.2, 2.6, 1.6, top.clone().setY(h - 2), 1, (R() - 0.5) * 0.4, 4);
  }
  return { bark: toGeo(bark), leaves: toGeo(leaves), canopy: false };
}

// ---------------- materials
const windU = { value: 0 };
const sunDirU = { value: new THREE.Vector3(0, 1, 0) };
function foliageMat(map: THREE.Texture, sway: number, tint: THREE.ColorRepresentation = '#ffffff') {
  const m = new THREE.MeshStandardMaterial({ map, color: tint, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windU; sh.uniforms.uSunD = sunDirU;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 fw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #else
        vec4 fw = vec4(0.0);
      #endif
      float fs = sin(uWind * 1.4 + fw.x * 0.21 + fw.z * 0.17) * 0.7 + sin(uWind * 2.9 + position.x * 1.7 + fw.z) * 0.3;
      float fh = max(position.y, 0.0);
      transformed.x += fs * ${sway.toFixed(3)} * fh * fh;
      transformed.z += fs * ${(sway * 0.6).toFixed(3)} * fh * fh;
      transformed.y += sin(uWind * 3.7 + position.x * 2.0 + position.z * 2.0 + fw.x) * 0.02 * fh;`);
    // both faces light the same way (no dark backsides), sunlight glows through the leaves when looking towards the sun
    sh.fragmentShader = 'uniform vec3 uSunD;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), diffuseColor.rgb, 0.82);`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', `
        { vec3 fv = normalize(vViewPosition);
          vec3 sv = normalize((viewMatrix * vec4(uSunD, 0.0)).xyz);
          float through = pow(max(dot(-fv, sv), 0.0), 3.0);
          outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.6) * through * 0.22; }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fol' + sway;
  return m;
}

const hash = (x: number, z: number, k: number) => { const v = Math.sin(x * (127.1 + k * 13.7) + z * (311.7 + k * 7.3)) * 43758.5453; return v - Math.floor(v); };

export class Jungle {
  group = new THREE.Group();
  private under: THREE.InstancedMesh[] = [];
  private underCap: number;
  private radius: number;
  private at = new THREE.Vector3(1e9, 0, 1e9);
  private cum: number[] = [];
  private CELL = 2.2;
  /** static scatter split into map tiles so tiles off screen or far away are skipped */
  private chunks: { im: THREE.InstancedMesh; x: number; z: number; far: number }[] = [];
  private far: number;
  private shadowR: number;

  constructor(scene: THREE.Scene, quality: 'low' | 'high', private hangarYaw: number, private path: THREE.Vector3[] = []) {
    const leafTex = tex(leavesUrl);
    leafTex.generateMipmaps = true;
    const barkTex = tex(barkUrl, true, true);
    scene.add(this.group);
    this.radius = quality === 'high' ? 70 : 46;
    this.underCap = quality === 'high' ? 1500 : 650;
    this.far = quality === 'high' ? 720 : 460;
    this.shadowR = quality === 'high' ? 170 : 0;

    // undergrowth: one instanced mesh per shape
    let R = mulberry(11);
    let tw = 0;
    for (const u of UNDER) { tw += u.weight; this.cum.push(tw); }
    this.cum = this.cum.map((c) => c / tw);
    const leafMat = foliageMat(leafTex, 0.035, '#b9c7a6');
    const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.95, vertexColors: true });
    for (const u of UNDER) {
      const b = newB(); u.shape(b, R);
      const g = toGeo(b);
      const im = new THREE.InstancedMesh(g, leafMat, this.underCap);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.underCap * 3), 3);
      im.count = 0; im.frustumCulled = false; im.castShadow = quality === 'high'; im.receiveShadow = true;
      this.group.add(im); this.under.push(im);
    }

    // trees: placed once over the green land
    R = mulberry(5);
    const kinds = [jungleTree(R, true), jungleTree(R, true), jungleTree(R, false), palmTree(R), palmTree(R)];
    const canopyTex = tex(canopyUrl);
    const treeLeaf = foliageMat(canopyTex, 0.0012, '#b4c2a2');
    const epiLeaf = foliageMat(leafTex, 0.0012, '#aebd9c'); void epiLeaf;
    const palmLeaf = foliageMat(leafTex, 0.004, '#c2cdb0');
    const mats: THREE.Matrix4[][] = kinds.map(() => []);
    const N = quality === 'high' ? 2600 : 1100;
    const yAx = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < N * 12 && mats.reduce((a, m) => a + m.length, 0) < N; i++) {
      const x = (R() - 0.5) * 1800, z = (R() - 0.5) * 1800;
      const h = this.green(x, z, 3, 7);
      if (h < 0) continue;
      // clumps: forest patches are denser
      const patch = noise2(x * 0.012, z * 0.012);
      if (R() > 0.25 + patch * 0.9) continue;
      const k = h < 8 ? (R() < 0.75 ? 3 + (R() < 0.5 ? 1 : 0) : 2) : (R() < 0.12 ? 3 : Math.floor(R() * 3));
      const s = 0.8 + R() * 0.55;
      mats[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.4, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.283), new THREE.Vector3(s, s * (0.85 + R() * 0.35), s)));
    }
    // the Jungle Valley mainland: thick forest on the valley floor and up the ridges
    {
      const VR = mulberry(77), NV = quality === 'high' ? 2400 : 950;
      let placed = 0;
      for (let i = 0; i < NV * 10 && placed < NV; i++) {
        const x = VALLEY.x0 + VR() * (VALLEY.x1 - VALLEY.x0), z = VALLEY.z0 + VR() * (VALLEY.z1 - VALLEY.z0);
        const h = this.green(x, z, 3.5, 7);
        if (h < 0) continue;
        if (VR() > 0.3 + noise2(x * 0.01, z * 0.01) * 0.9) continue;
        const k = h < 6 ? 3 + (VR() < 0.5 ? 1 : 0) : (VR() < 0.08 ? 3 : Math.floor(VR() * 3));
        const s = 0.85 + VR() * 0.6;
        mats[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.4, z), new THREE.Quaternion().setFromAxisAngle(yAx, VR() * 6.283), new THREE.Vector3(s, s * (0.85 + VR() * 0.35), s)));
        placed++;
      }
    }
    // old stone ruins at each sentry nest
    if (ruinsGeo) {
      const rmat = rockMaterial();
      for (const [nx, nz] of NESTS) {
        let gy = 1e9;
        for (let a = 0; a < 8; a++) gy = Math.min(gy, terrainHeight(nx + Math.cos(a * 0.785) * 8, nz + Math.sin(a * 0.785) * 8));
        if (gy < 0.5) continue;
        const mesh = new THREE.Mesh(ruinsGeo, rmat);
        mesh.position.set(nx, gy - 0.25, nz); mesh.rotation.y = nx * 0.01;
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
    // mossy boulders half sunk in the jungle floor
    {
      const rm: THREE.Matrix4[] = [];
      for (let i = 0; i < 6000 && rm.length < (quality === 'high' ? 520 : 260); i++) {
        const x = (R() - 0.5) * 1800, z = (R() - 0.5) * 1800;
        const h = this.green(x, z, 1.6, 2.6);
        if (h < 0) continue;
        const s = 0.6 + R() * R() * 3.2;
        rm.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - s * 0.35, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.5, R() * 6.283, (R() - 0.5) * 0.5)), new THREE.Vector3(s * (0.8 + R() * 0.5), s * (0.5 + R() * 0.5), s)));
      }
      const rmat = rockMaterial();
      for (const { geo } of propParts('rock')) {
        // smooth the low-poly prop so the photo stone reads as a weathered boulder
        const g = geo.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
        const sm = mergeVertices(g, 0.02); sm.computeVertexNormals();
        this.addChunked(sm, rmat, rm, this.far * 0.45);
      }
    }
    // leafy bushes and young trees filling the gaps between the big trees (one crown clump each)
    {
      const bm: THREE.Matrix4[][] = [[], []];
      const NB = quality === 'high' ? 5200 : 2200;
      for (let i = 0; i < NB * 8 && bm[0].length + bm[1].length < NB; i++) {
        const x = (R() - 0.5) * 1800, z = (R() - 0.5) * 1800;
        const h = this.green(x, z, 2, 4.5);
        if (h < 0) continue;
        if (R() > 0.35 + noise2(x * 0.012, z * 0.012) * 0.8) continue;
        const s = 0.7 + R() * 0.8;
        bm[R() < 0.5 ? 0 : 1].push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.283), new THREE.Vector3(s, s * (0.8 + R() * 0.5), s)));
      }
      const VR = mulberry(78), NVB = quality === 'high' ? 2600 : 1000;
      for (let i = 0, n = 0; i < NVB * 8 && n < NVB; i++) {
        const x = VALLEY.x0 + VR() * (VALLEY.x1 - VALLEY.x0), z = VALLEY.z0 + VR() * (VALLEY.z1 - VALLEY.z0);
        const h = this.green(x, z, 2.5, 4.5);
        if (h < 0 || VR() > 0.35 + noise2(x * 0.012, z * 0.012) * 0.8) continue;
        const s = 0.7 + VR() * 0.8;
        bm[VR() < 0.5 ? 0 : 1].push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(yAx, VR() * 6.283), new THREE.Vector3(s, s * (0.8 + VR() * 0.5), s)));
        n++;
      }
      for (let k = 0; k < 2; k++) {
        const b = newB(); clump(b, new THREE.Vector3(0, k ? 3.2 : 2.0, 0), k ? 6 : 4.2, R, 0.95);
        this.addChunked(toGeo(b), treeLeaf, bm[k], this.far * 0.6);
      }
    }
    kinds.forEach((kd, i) => {
      if (!mats[i].length) return;
      for (const [geo, mat] of [[kd.bark, barkMat], [kd.leaves, i >= 3 ? palmLeaf : treeLeaf]] as const) {
        this.addChunked(geo, mat, mats[i], this.far);
      }
    });
  }

  /** ground height where plants may grow, or -1 */
  green(x: number, z: number, bareSlope = 0.9, pathR = 2.0) {
    const h = terrainHeight(x, z);
    const valley = z > VALLEY.z0;
    if (h < 1.6 || h > (valley ? 290 : 78)) return -1;
    if (valley) {
      if (VALLEY_RIVER.info(x, z).d < VALLEY_RIVER.w + 2 + pathR * 0.6) return -1;
      for (const sp of SPIRES) if (Math.abs(x - sp.x) < sp.r * 1.5 + 2 && Math.abs(z - sp.z) < sp.r * 1.5 + 2) return -1;
      const d = Math.abs(terrainHeight(x + 1, z) - h) + Math.abs(terrainHeight(x, z + 1) - h);
      return d > bareSlope ? -1 : h;
    }
    // keep the jungle trail clear (wider for trees)
    for (let i = 0; i < this.path.length - 1; i++) {
      const a = this.path[i], b = this.path[i + 1], abx = b.x - a.x, abz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
      if (Math.hypot(x - a.x - abx * t, z - a.z - abz * t) < pathR) return -1;
    }
    const lx = x, lz = z + 30;
    const c = Math.cos(-this.hangarYaw), s = Math.sin(-this.hangarYaw);
    const rx = lx * c + lz * s, rz = -lx * s + lz * c;
    if (Math.abs(rx) < 50 && rz > -32 && rz < 124) return -1;
    if (Math.hypot(x - 60, z - 70) < 20 || Math.hypot(x - 360, z - 420) < 14) return -1;
    if (inCityArea(x, z)) return -1;
    if (riverInfo(x, z).d < RIVER_W + 1.2 + pathR * 0.6) return -1;
    if (Math.hypot(x - CANYON_C.x, z - CANYON_C.z) < 210) return -1;
    // clearings round the old ruins where the sentry nests are
    for (const [nx, nz] of NESTS) if (Math.hypot(x - nx, z - nz) < 14 + pathR * 1.4) return -1;
    const d = Math.abs(terrainHeight(x + 1, z) - h) + Math.abs(terrainHeight(x, z + 1) - h);
    if (d > bareSlope) return -1;
    return h;
  }

  private addChunked(geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], far: number) {
    const CH = 240, byKey = new Map<string, THREE.Matrix4[]>();
    const p = new THREE.Vector3();
    for (const m of list) {
      p.setFromMatrixPosition(m);
      const k = Math.floor(p.x / CH) + ',' + Math.floor(p.z / CH);
      let a = byKey.get(k); if (!a) byKey.set(k, a = []); a.push(m);
    }
    for (const [k, a] of byKey) {
      const [i, j] = k.split(',').map(Number);
      const im = new THREE.InstancedMesh(geo, mat, a.length);
      a.forEach((m, n) => im.setMatrixAt(n, m));
      im.castShadow = false; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
      this.chunks.push({ im, x: (i + 0.5) * CH, z: (j + 0.5) * CH, far });
    }
  }

  setSun(d: THREE.Vector3) { sunDirU.value.copy(d); }

  update(dt: number, focus: THREE.Vector3, visible: boolean) {
    windU.value += dt;
    this.group.visible = visible;
    if (!visible) return;
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - focus.x, c.z - focus.z) - 170;
      c.im.visible = d < c.far;
      c.im.castShadow = d < this.shadowR;
    }
    const alt = focus.y - Math.max(terrainHeight(focus.x, focus.z), 0);
    const showUnder = alt < 90;
    for (const im of this.under) im.visible = showUnder;
    if (!showUnder || Math.hypot(focus.x - this.at.x, focus.z - this.at.z) < 7) return;
    this.at.copy(focus);
    const C = this.CELL, Rr = this.radius, n = Math.ceil(Rr / C);
    const cx = Math.round(focus.x / C), cz = Math.round(focus.z / C);
    const counts = this.under.map(() => 0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), yA = new THREE.Vector3(0, 1, 0);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const gx = cx + i, gz = cz + j;
      const h1 = hash(gx, gz, 1), h2 = hash(gx, gz, 2), h3 = hash(gx, gz, 3), h4 = hash(gx, gz, 4);
      const x = (gx + h1 - 0.5) * C, z = (gz + h2 - 0.5) * C;
      const dd = Math.hypot(x - focus.x, z - focus.z);
      if (dd > Rr) continue;
      // density: thick jungle in patches, thinner at the edge of the ring
      const dens = 0.62 + noise2(x * 0.03, z * 0.03) * 0.45;
      if (h3 > dens || (dd > Rr * 0.75 && h3 > dens * 0.6)) continue;
      const y = this.green(x, z);
      if (y < 0) continue;
      let k = 0; while (k < this.cum.length - 1 && h4 > this.cum[k]) k++;
      if (counts[k] >= this.underCap) continue;
      const u = UNDER[k];
      const s = u.scale[0] + (u.scale[1] - u.scale[0]) * h1;
      q.setFromAxisAngle(yA, h2 * 6.283);
      m.compose(p.set(x, y - 0.05, z), q, sc.set(s, s * (0.85 + h3 * 0.3), s));
      this.under[k].setMatrixAt(counts[k], m);
      // leaf shade under the canopy, with sunny flecks
      const dn = noise2(x * 0.07, z * 0.07) * 0.6 + noise2(x * 0.23 + 4, z * 0.23) * 0.4;
      const sun = dn < 0.5 ? 0.55 : dn > 0.64 ? 1 : 0.55 + (dn - 0.5) / 0.14 * 0.45;
      const g = (0.82 + h2 * 0.3) * sun;
      col.setRGB(g * (0.92 + h1 * 0.12), g, g * (0.85 + h3 * 0.1));
      this.under[k].setColorAt(counts[k], col);
      counts[k]++;
    }
    this.under.forEach((im, k) => {
      im.count = counts[k];
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
  }
}

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function noise2(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, 9), b = hash(ix + 1, iz, 9), c = hash(ix, iz + 1, 9), d = hash(ix + 1, iz + 1, 9);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
void _s;
