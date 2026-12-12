import * as THREE from 'three';
import { dequantize } from './gltfq';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbB64 from '../assets/models/q/workshop_props.glb';
import lairB64 from '../assets/models/q/lair_props.glb';
import lairTechB64 from '../assets/models/q/lair_tech.glb';

// Workshop models built in Blender (tools/blender/workshop_props.py): hangar shell, suit rig, doors,
// robot arm pieces, Rivet, drones, crane, benches, tool chests, welder, screens, racks, feeders,
// hologram table, Rivet's dock, Guardian bay. Materials SF_K_<name> become comic toon materials;
// the light materials (glow, lamp, red_l, green_l, amber_l, win) glow above 1.0 so bloom picks them up.
// The GLB has no normals (to keep the file small); they are rebuilt here.

export const wsToonG = (() => {
  const d = new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();

const GLOW: Record<string, number> = { glow: 3, lamp: 2.4, red_l: 5, green_l: 3, amber_l: 3.5, win: 1.5, core: 4, magenta_l: 4 };

const props = new Map<string, THREE.Object3D>();
const mats = new Map<string, THREE.Material>();

function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

function convert(src: THREE.MeshStandardMaterial): THREE.Material {
  // the lair's materials (Version 26, tools/blender/lair.py) are SF_L_<name>: kept apart as L_<name>
  const name = (src.name || '').replace('SF_K_', '').replace('SF_L_', 'L_');
  const hit = mats.get(name);
  if (hit) return hit;
  const base = name.replace(/^L_/, '');
  let m: THREE.Material;
  if (base === 'glass') {
    m = new THREE.MeshBasicMaterial({ color: src.color.clone(), transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  } else if (GLOW[base]) {
    m = new THREE.MeshBasicMaterial({ color: src.color.clone().multiplyScalar(GLOW[base]) });
    m.userData.base = (m as THREE.MeshBasicMaterial).color.clone();
  } else {
    m = new THREE.MeshToonMaterial({ color: src.color, gradientMap: wsToonG });
  }
  m.name = name;
  mats.set(name, m);
  return m;
}

export async function loadWorkshopProps() {
  if (props.size) return;
  for (const b64 of [glbB64, lairB64, lairTechB64]) await loadGlb(b64 as unknown as string);
}
async function loadGlb(b64: string) {
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(b64), '');
  dequantize(gltf.scene);
  for (const child of [...gltf.scene.children]) {
    child.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!m.geometry.getAttribute('normal')) m.geometry.computeVertexNormals();
      const sm = m.material as THREE.MeshStandardMaterial;
      m.material = convert(sm);
      sm.dispose();
    });
    child.position.set(0, 0, 0);
    props.set(child.name, child);
  }
}

/** A new instance of a workshop model (geometry and materials shared). */
export function wsProp(name: string): THREE.Object3D {
  const src = props.get(name);
  if (!src) throw new Error('missing workshop prop ' + name);
  const o = src.clone(true);
  o.userData = { ...src.userData };
  return o;
}

/** A shared material by name (e.g. to make the status lights blink). */
export function wsMat(name: string) { return mats.get(name); }

/** A key that treats look-alike materials as one (the display racks hold whole Suits, each with its own copies). */
export function matSig(m: THREE.Material) {
  const a = m as THREE.MeshToonMaterial & { emissiveIntensity?: number };
  return [m.type, m.name, a.color?.getHexString(), a.emissive?.getHexString(), a.emissiveIntensity, a.map?.uuid, m.transparent, m.opacity, m.side, m.blending, m.depthWrite, a.vertexColors].join('|');
}

/**
 * Bake still models into one mesh per material, to cut draw calls (the hangar furniture alone is
 * hundreds of small meshes). Meshes keep their materials, so blinking lights and live screens still work.
 * Only for things that never move again.
 */
export function mergeStatic(root: THREE.Object3D, key: (m: THREE.Material) => string = (m) => m.uuid) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || m.morphTargetInfluences) return;
    const k = key(m.material) + '#' + m.layers.mask + '#' + m.renderOrder;
    let g = groups.get(k); if (!g) groups.set(k, g = []);
    g.push(m);
  });
  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    let names: string[] | null = null;
    for (const m of list) {
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      const n = Object.keys(g.attributes);
      names = names ? names.filter((x) => n.includes(x) && g.attributes[x].itemSize === geos[0].attributes[x].itemSize) : n;
      g.morphAttributes = {};
      geos.push(g);
    }
    const keep = names!;
    const total = geos.reduce((a, g) => a + g.attributes.position.count, 0);
    const out = new THREE.BufferGeometry();
    for (const name of keep) {
      const size = geos[0].attributes[name].itemSize;
      const arr = new Float32Array(total * size);
      let off = 0;
      for (const g of geos) {
        const a = g.attributes[name] as THREE.BufferAttribute;
        const get = [a.getX, a.getY, a.getZ, a.getW];
        for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) arr[off + i * size + c] = get[c].call(a, i);
        off += a.count * size;
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    if (!keep.includes('normal')) out.computeVertexNormals();
    out.computeBoundingSphere(); out.computeBoundingBox();
    for (const g of geos) g.dispose();
    const first = list[0];
    const mesh = new THREE.Mesh(out, first.material);
    mesh.layers.mask = first.layers.mask; mesh.renderOrder = first.renderOrder;
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
    mesh.name = 'merged:' + (first.material as THREE.Material).name;
    for (const m of list) { m.removeFromParent(); removed++; }
    root.add(mesh);
  }
  return removed;
}
