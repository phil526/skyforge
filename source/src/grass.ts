import * as THREE from 'three';
import { terrainHeight } from './world';
import { inCityArea } from './city';

// Version 17 realism: tufts of grass and small ferns on the green ground near the camera, swaying in the wind.
// One instanced mesh; the tufts are laid out on a world grid around the focus point and re-laid when it moves.

const CELL = 1.6;

function tuftGeometry() {
  // a clump of thin tapered blades, base colour dark, tips light (vertex colours)
  const pos: number[] = [], col: number[] = [];
  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + Math.random() * 0.6;
    const r = 0.05 + Math.random() * 0.16;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const h = 0.32 + Math.random() * 0.42, w = 0.035 + Math.random() * 0.03;
    const lean = 0.12 + Math.random() * 0.25;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    // two triangles: wide base, narrowing to a point
    const mx = (bx + tx) * 0.5 + Math.cos(a) * 0.04, mz = (bz + tz) * 0.5 + Math.sin(a) * 0.04, mh = h * 0.55;
    const tri = (ax: number, ay: number, az: number, bx2: number, by: number, bz2: number, cx: number, cy: number, cz: number) => {
      pos.push(ax, ay, az, bx2, by, bz2, cx, cy, cz);
      for (const y of [ay, by, cy]) { const k = Math.min(1, y / 0.6); col.push(0.55 + 0.5 * k, 0.6 + 0.45 * k, 0.5 + 0.4 * k); }
    };
    tri(bx - px, 0, bz - pz, bx + px, 0, bz + pz, mx + px * 0.6, mh, mz + pz * 0.6);
    tri(bx - px, 0, bz - pz, mx + px * 0.6, mh, mz + pz * 0.6, mx - px * 0.6, mh, mz - pz * 0.6);
    tri(mx - px * 0.6, mh, mz - pz * 0.6, mx + px * 0.6, mh, mz + pz * 0.6, tx, h, tz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // normals straight up so the blades light like the ground they grow from
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export class Grass {
  mesh: THREE.InstancedMesh;
  private at = new THREE.Vector3(1e9, 0, 1e9);
  private wind = { value: 0 };
  private count: number;
  private radius: number;

  constructor(scene: THREE.Scene, quality: 'low' | 'high', private hangarYaw: number) {
    this.count = quality === 'high' ? 4200 : 1800;
    this.radius = quality === 'high' ? 52 : 34;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.wind;
      sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 gw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uWind * 1.7 + gw.x * 0.35 + gw.z * 0.27) * 0.6 + sin(uWind * 3.1 + gw.x * 1.3) * 0.25;
        transformed.x += sway * 0.12 * position.y * position.y * 3.0;
        transformed.z += sway * 0.06 * position.y * position.y * 3.0;`);
      // both faces of a blade light like the ground under it (no dark backsides)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    this.mesh = new THREE.InstancedMesh(tuftGeometry(), mat, this.count);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  private grassy(x: number, z: number) {
    const h = terrainHeight(x, z);
    if (h < 1.8 || h > 75) return -1;
    // the Skyforge base: hangar, apron and runway, and the rescue pad
    const lx = x, lz = z + 30;
    const c = Math.cos(-this.hangarYaw), s = Math.sin(-this.hangarYaw);
    const rx = lx * c + lz * s, rz = -lx * s + lz * c;
    if (Math.abs(rx) < 48 && rz > -28 && rz < 120) return -1;
    if (Math.hypot(x - 60, z - 70) < 18) return -1;
    if (inCityArea(x, z)) return -1;
    // steep slopes stay bare
    const d = Math.abs(terrainHeight(x + 1, z) - h) + Math.abs(terrainHeight(x, z + 1) - h);
    if (d > 0.9) return -1;
    return h;
  }

  update(dt: number, focus: THREE.Vector3, visible: boolean) {
    this.wind.value += dt;
    this.mesh.visible = visible && focus.y - Math.max(terrainHeight(focus.x, focus.z), 0) < 60;
    if (!this.mesh.visible) return;
    if (Math.hypot(focus.x - this.at.x, focus.z - this.at.z) < 6) return;
    this.at.copy(focus);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const R = this.radius, n = Math.ceil(R / CELL);
    const cx = Math.round(focus.x / CELL), cz = Math.round(focus.z / CELL);
    let k = 0;
    for (let i = -n; i <= n && k < this.count; i++) for (let j = -n; j <= n && k < this.count; j++) {
      const gx = cx + i, gz = cz + j;
      // a fixed random scatter per world cell, so tufts don't jump when the grid moves
      const h1 = Math.abs(Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(gx * 269.5 + gz * 183.3) * 43758.5453) % 1;
      const h3 = Math.abs(Math.sin(gx * 419.2 + gz * 371.9) * 43758.5453) % 1;
      if (h3 < 0.35) continue;
      const x = (gx + h1 - 0.5) * CELL, z = (gz + h2 - 0.5) * CELL;
      const dd = Math.hypot(x - focus.x, z - focus.z);
      if (dd > R || (dd > R * 0.7 && h3 < 0.6)) continue;
      const y = this.grassy(x, z);
      if (y < 0) continue;
      const s = 0.7 + h1 * 0.9;
      q.setFromAxisAngle(p.set(0, 1, 0), h2 * 6.283);
      m.compose(p.set(x, y - 0.03, z), q, sc.set(s, s * (0.8 + h3 * 0.6), s));
      this.mesh.setMatrixAt(k, m);
      col.setRGB(0.34 + h1 * 0.14, 0.6 + h2 * 0.14, 0.16 + h3 * 0.08);
      this.mesh.setColorAt(k, col);
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); }
}
