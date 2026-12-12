import * as THREE from 'three';
import { dequantize } from './gltfq';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import glbB64 from '../assets/models/q/world_props.glb';
import landmarksB64 from '../assets/models/q/city_landmarks.glb';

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

/** Window texture: wall colour is white so the material colour tints it; panes are dark blue with sky glints. */
function windowTex(glass: boolean) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  if (glass) {
    g.fillStyle = '#6f97c4'; g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) {
      g.fillStyle = Math.random() < 0.25 ? '#cfe8ff' : Math.random() < 0.5 ? '#86b0dc' : '#5a82b2';
      g.fillRect(x + 1, y + 1, 14, 14);
    }
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(8, 64); g.lineTo(26, 0); g.lineTo(34, 0); g.lineTo(16, 64); g.fill();
  } else {
    for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) {
      g.fillStyle = '#2c3c58'; g.fillRect(x + 3, y + 4, 10, 9);
      g.fillStyle = Math.random() < 0.3 ? '#bfe3ff' : '#5f86b0'; g.fillRect(x + 4, y + 5, 8, 7);
      g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(x + 4, y + 5, 3, 2);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  return t;
}

/** Lit-window map for night: the same pane layout as windowTex, some panes glowing warm, the rest dark. */
function litTex(glass: boolean) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);
  const warm = ['#ffd890', '#ffe7b8', '#fff2d0', '#bfe6ff'];
  for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) {
    if (Math.random() > (glass ? 0.4 : 0.5)) continue;
    g.fillStyle = warm[Math.floor(Math.random() * warm.length)];
    if (glass) g.fillRect(x + 1, y + 1, 14, 14); else g.fillRect(x + 4, y + 5, 8, 7);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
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
function boxUV(g: THREE.BufferGeometry, cell = 4) {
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
  for (const b64 of [glbB64, landmarksB64]) {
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

/** Material by name (for recolouring copies, e.g. car paint). */
export function propMat(name: string) { return matCache.get(name); }
