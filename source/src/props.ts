import * as THREE from 'three';
import { dequantize } from './gltfq';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import glbB64 from '../assets/models/q/world_props.glb';
import landmarksB64 from '../assets/models/q/city_landmarks.glb';
import detailB64 from '../assets/models/q/city_detail.glb';
import missionB64 from '../assets/models/q/mission_props.glb';

// World props modelled in Blender (tools/blender/world_props.py): hangar, city towers, bridge,
// lighthouse, boats, cars, seagull, trees, rocks, wind turbines, cranes, range platform.
// Materials SF_W_<name> become comic toon materials here.

export const worldToonGrad = (() => {
  const d = new Uint8Array([84, 84, 84, 255, 168, 168, 168, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();

function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

// Version 23: detailed facades. One texture covers 12 m x 12 m of wall (4 x 4 windows, 3 m apart), drawn
// once with a fixed seed so the lit-at-night map lines up with the day map pane for pane. Each window has a
// frame, a sill and something inside: curtains, blinds, a plant, a lamp or an empty dark room.
const WIN_PX = 256, WIN_N = 4, WIN_CELL = 12;
function seeded(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
interface Pane { x: number; y: number; w: number; h: number; kind: number; tint: string; lit: number }
function paneLayout(glass: boolean): Pane[] {
  const r = seeded(glass ? 77 : 41), out: Pane[] = [];
  const cs = WIN_PX / WIN_N;
  const tints = ['#d9534f', '#4f7fd9', '#e8c547', '#5cb85c', '#9b6fd0', '#f0f0f0', '#e88a3a'];
  for (let j = 0; j < WIN_N; j++) for (let i = 0; i < WIN_N; i++) {
    const x = i * cs, y = j * cs;
    out.push(glass
      ? { x: x + 2, y: y + 3, w: cs - 4, h: cs - 6, kind: Math.floor(r() * 5), tint: tints[Math.floor(r() * tints.length)], lit: r() < 0.45 ? (r() < 0.8 ? 1 : 2) : 0 }
      : { x: x + cs * 0.2, y: y + cs * 0.16, w: cs * 0.6, h: cs * 0.6, kind: Math.floor(r() * 6), tint: tints[Math.floor(r() * tints.length)], lit: r() < 0.5 ? (r() < 0.8 ? 1 : 2) : 0 });
  }
  return out;
}
function windowTex(glass: boolean) {
  const cv = document.createElement('canvas'); cv.width = cv.height = WIN_PX;
  const g = cv.getContext('2d')!;
  const cs = WIN_PX / WIN_N;
  if (glass) {
    // curtain wall: blue glass, slim mullions, a floor slab line, sky reflections, glimpses of rooms
    g.fillStyle = '#5f86b6'; g.fillRect(0, 0, WIN_PX, WIN_PX);
    for (const p of paneLayout(true)) {
      const gr = g.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
      gr.addColorStop(0, '#8fb6e2'); gr.addColorStop(1, '#4f76a8');
      g.fillStyle = gr; g.fillRect(p.x, p.y, p.w, p.h);
      if (p.kind === 0) { g.fillStyle = 'rgba(30,40,60,.55)'; g.fillRect(p.x + 6, p.y + p.h * 0.55, p.w * 0.5, p.h * 0.3); }          // desk
      if (p.kind === 1) { g.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 0; k < 7; k++) g.fillRect(p.x, p.y + k * 8, p.w, 3); }  // blinds
      if (p.kind === 2) { g.fillStyle = 'rgba(40,110,60,.7)'; g.beginPath(); g.ellipse(p.x + p.w * 0.75, p.y + p.h * 0.7, 8, 12, 0, 0, 7); g.fill(); }
    }
    g.fillStyle = '#d9e2ee';
    for (let k = 0; k <= WIN_N; k++) { g.fillRect(k * cs - 2, 0, 4, WIN_PX); g.fillRect(0, k * cs - 3, WIN_PX, 6); }
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.beginPath(); g.moveTo(20, WIN_PX); g.lineTo(90, 0); g.lineTo(120, 0); g.lineTo(50, WIN_PX); g.fill();
    g.fillStyle = 'rgba(255,255,255,.18)';
    g.beginPath(); g.moveTo(150, WIN_PX); g.lineTo(200, 0); g.lineTo(212, 0); g.lineTo(162, WIN_PX); g.fill();
  } else {
    // wall (white: the building's colour tints it) with faint panel joints, then framed windows
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, WIN_PX, WIN_PX);
    g.fillStyle = 'rgba(0,0,0,.06)';
    for (let k = 0; k < WIN_N; k++) g.fillRect(0, k * cs + cs - 3, WIN_PX, 2);
    for (const p of paneLayout(false)) {
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6);                     // reveal shadow
      g.fillStyle = '#f4f4f4'; g.fillRect(p.x - 2, p.y - 2, p.w + 4, p.h + 4);                               // frame
      g.fillStyle = '#e6e6e6'; g.fillRect(p.x - 5, p.y + p.h + 2, p.w + 10, 4);                              // sill
      const gr = g.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
      gr.addColorStop(0, '#6f97c4'); gr.addColorStop(1, '#34507a');
      g.fillStyle = gr; g.fillRect(p.x, p.y, p.w, p.h);
      if (p.kind === 0 || p.kind === 1) {                                                                    // curtains
        g.fillStyle = p.tint;
        g.fillRect(p.x, p.y, p.w * 0.28, p.h); if (p.kind === 0) g.fillRect(p.x + p.w * 0.72, p.y, p.w * 0.28, p.h);
        g.fillStyle = 'rgba(0,0,0,.18)'; for (let k = 0; k < 3; k++) g.fillRect(p.x + 3 + k * 4, p.y, 1, p.h);
      } else if (p.kind === 2) {                                                                             // blinds
        g.fillStyle = '#efe7d6'; for (let k = 0; k < p.h * 0.6; k += 4) g.fillRect(p.x, p.y + k, p.w, 3);
      } else if (p.kind === 3) {                                                                             // plant on the sill
        g.fillStyle = '#b5653a'; g.fillRect(p.x + p.w * 0.6, p.y + p.h - 8, 9, 8);
        g.fillStyle = '#3f9a4a'; g.beginPath(); g.arc(p.x + p.w * 0.6 + 4.5, p.y + p.h - 12, 7, 0, 7); g.fill();
      } else if (p.kind === 4) {                                                                             // lamp in the room
        g.fillStyle = '#f2d08a'; g.beginPath(); g.moveTo(p.x + p.w * 0.3, p.y + p.h * 0.35); g.lineTo(p.x + p.w * 0.42, p.y + p.h * 0.35); g.lineTo(p.x + p.w * 0.45, p.y + p.h * 0.5); g.lineTo(p.x + p.w * 0.27, p.y + p.h * 0.5); g.fill();
      }
      g.fillStyle = '#f4f4f4'; g.fillRect(p.x + p.w / 2 - 1.5, p.y, 3, p.h); g.fillRect(p.x, p.y + p.h * 0.38, p.w, 3);   // glazing bars
      g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(p.x + 3, p.y + 3, p.w * 0.25, 4);                     // glint
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Lit-window map for night: the same panes as windowTex, about half glowing warm (a few cool TV-blue). */
function litTex(glass: boolean) {
  const cv = document.createElement('canvas'); cv.width = cv.height = WIN_PX;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, WIN_PX, WIN_PX);
  for (const p of paneLayout(glass)) {
    if (!p.lit) continue;
    const gr = g.createRadialGradient(p.x + p.w * 0.5, p.y + p.h * 0.4, 2, p.x + p.w * 0.5, p.y + p.h * 0.5, p.w * 0.8);
    gr.addColorStop(0, p.lit === 2 ? '#cfe8ff' : '#fff1c8'); gr.addColorStop(1, p.lit === 2 ? '#5f8fd0' : '#e8a24a');
    g.fillStyle = gr; g.fillRect(p.x, p.y, p.w, p.h);
    if (!glass && (p.kind === 0 || p.kind === 1)) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(p.x, p.y, p.w * 0.28, p.h); if (p.kind === 0) g.fillRect(p.x + p.w * 0.72, p.y, p.w * 0.28, p.h); }
    if (!glass) { g.fillStyle = '#000'; g.fillRect(p.x + p.w / 2 - 1.5, p.y, 3, p.h); g.fillRect(p.x, p.y + p.h * 0.38, p.w, 3); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Night: windows light up (0 = day, 1 = night). */
export function setWindowGlow(k: number) {
  for (const [name, m] of matCache) {
    if (!name.startsWith('win_')) continue;
    const t = m as THREE.MeshToonMaterial;
    t.emissive.set(k > 0 ? '#ffffff' : '#000000').multiplyScalar(k * 1.25);
  }
}

/** Box-project UVs (metres / 4) so window textures tile at a fixed size on any face. */
function boxUV(g: THREE.BufferGeometry, cell = WIN_CELL) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u: number, v: number;
    if (ay > ax && ay > az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax > az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / cell; uv[i * 2 + 1] = v / cell;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const props = new Map<string, THREE.Object3D>();
const matCache = new Map<string, THREE.Material>();
let winT: THREE.Texture, glassT: THREE.Texture, litWinT: THREE.Texture, litGlassT: THREE.Texture;

function convertMat(src: THREE.MeshStandardMaterial): THREE.Material {
  const name = (src.name || '').replace('SF_W_', '');
  const hit = matCache.get(name);
  if (hit) return hit;
  let m: THREE.Material;
  if (name === 'tl_red' || name === 'tl_amber' || name === 'tl_green') {
    m = new THREE.MeshBasicMaterial({ color: '#ffffff' });   // tinted per instance: lit or dim
  } else if (name === 'tail') {
    m = new THREE.MeshBasicMaterial({ color: src.color.clone().multiplyScalar(0.8) });
    m.userData.base = src.color.clone();
  } else if (name === 'shop_glass') {
    m = new THREE.MeshToonMaterial({ color: src.color, gradientMap: worldToonGrad, emissive: new THREE.Color(0) });
  } else if (name === 'streetlight') {
    m = new THREE.MeshBasicMaterial({ color: src.color.clone() });
    m.userData.base = src.color.clone();
  } else if (name === 'glow' || name === 'lamp' || name === 'redlight') {
    const c = src.color.clone().multiplyScalar(name === 'lamp' ? 2.4 : name === 'redlight' ? 7 : 3.2);
    m = new THREE.MeshBasicMaterial({ color: c });
  } else if (name.startsWith('win_')) {
    const glass = name === 'win_glass' || name === 'win_sky';
    m = new THREE.MeshToonMaterial({ color: src.color, map: glass ? glassT : winT, gradientMap: worldToonGrad, emissiveMap: glass ? litGlassT : litWinT, emissive: new THREE.Color(0) });
  } else {
    m = new THREE.MeshToonMaterial({ color: src.color, gradientMap: worldToonGrad, side: name === 'sail' || name.startsWith('leaf') ? THREE.DoubleSide : THREE.FrontSide });
  }
  m.name = name;
  matCache.set(name, m);
  return m;
}

export async function loadProps() {
  if (props.size) return;
  winT = windowTex(false); glassT = windowTex(true); litWinT = litTex(false); litGlassT = litTex(true);
  for (const b64 of [glbB64, landmarksB64, detailB64, missionB64]) {
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(b64 as unknown as string), '');
  dequantize(gltf.scene);
  for (const child of [...gltf.scene.children]) {
    child.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // city_landmarks.glb ships without normals (smaller); flat-ish toon shading from computed ones
      if (!m.geometry.attributes.normal) m.geometry = toCreasedNormals(m.geometry, 0.7);
      const sm = m.material as THREE.MeshStandardMaterial;
      if (sm.name.startsWith('SF_W_win_')) boxUV(m.geometry);
      m.material = convertMat(sm);
      sm.dispose();
    });
    child.position.set(0, 0, 0);
    props.set(child.name, child);
  }
  }
}

/** A new instance of a prop (geometry + materials shared). */
export function prop(name: string, opts: { cast?: boolean; receive?: boolean } = {}): THREE.Object3D {
  const src = props.get(name);
  if (!src) throw new Error('missing prop ' + name);
  const o = src.clone(true);
  o.userData = { ...src.userData };
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = opts.cast ?? true; m.receiveShadow = opts.receive ?? true; } });
  return o;
}

export function propUserData(name: string) { return props.get(name)?.userData || {}; }

/** Merge all meshes of a prop into geometry groups per material (for InstancedMesh use). */
export function propParts(name: string): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const src = props.get(name)!;
  const out: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  src.updateMatrixWorld(true);
  src.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    out.push({ geo: g, mat: m.material as THREE.Material });
  });
  return out;
}

/** World-space bounding box of a prop instance's vertices at or below maxY (local). */
export function propBox(o: THREE.Object3D, maxY = Infinity): THREE.Box3 {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3();
  const v = new THREE.Vector3();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (v.y > maxY) continue;
      b.expandByPoint(v.applyMatrix4(m.matrixWorld));
    }
  });
  return b;
}

/** A prop copy with its recolourable 'mp_tint' material swapped for a tinted clone (balloons, shirts). */
const tintCache = new Map<string, THREE.Material>();
export function tintedProp(name: string, color: THREE.ColorRepresentation, opts: { cast?: boolean; receive?: boolean } = {}) {
  const o = prop(name, opts);
  const key = new THREE.Color(color).getHexString();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || (m.material as THREE.Material).name !== 'mp_tint') return;
    let t = tintCache.get(key);
    if (!t) { t = (m.material as THREE.Material).clone(); (t as THREE.MeshToonMaterial).color.set(color); tintCache.set(key, t); }
    m.material = t;
  });
  return o;
}

/** Material by name (for recolouring copies, e.g. car paint). */
export function propMat(name: string) { return matCache.get(name); }
