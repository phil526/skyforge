import * as THREE from 'three';
import { prop, propBox, propParts, propMat } from './props';

// Harbour City, Version 13: twice the size (the old district plus a new south district), laid out on a
// street grid with roads, pavements, crossings, parks and a plaza with a fountain, street lamps, traffic
// (cars in many colours, vans and red double-decker buses) and people walking the pavements who stop
// and wave when the suit comes close. Buildings, vehicles, people, lamps, benches and the fountain are
// Blender models (tools/blender/world_props.py); everything repeated is instanced to keep draw calls low.

export const CITY_C1 = new THREE.Vector3(380, 0, -300);
export const CITY_C2 = new THREE.Vector3(360, 0, -540);
export const CITY_Y = 7;
const G = 38;                 // block pitch
const ROAD = 9;               // road width
const HB = (G - ROAD) / 2;    // half block (pavement edge)
const WALK = HB - 1.1;        // people walk this far from the block centre
const LANE = 2.3;

export function cityDist(x: number, z: number) {
  return Math.min(Math.hypot(x - CITY_C1.x, z - CITY_C1.z), Math.hypot(x - CITY_C2.x, z - CITY_C2.z));
}
/** inside the city's footprint (no wild trees here) */
export function inCityArea(x: number, z: number) {
  return Math.hypot(x - CITY_C1.x, z - CITY_C1.z) < 185 || Math.hypot(x - CITY_C2.x, z - CITY_C2.z) < 175;
}

interface Cell { i: number; j: number; x: number; z: number; kind: 'tower' | 'park' | 'plaza' }
interface Car { a: number; b: number; s: number; len: number; speed: number; turn: { p0: THREE.Vector3; p1: THREE.Vector3; p2: THREE.Vector3; len: number; u: number; next: number } | null; type: number; slot: number; pos: THREE.Vector3; yaw: number }
interface Ped { cell: Cell | null; u: number; dir: number; speed: number; phase: number; yaw: number; pos: THREE.Vector3; still: boolean; ring: number; wave: number; hop: number; slot: number }

export interface City {
  towerBoxes: THREE.Box3[];
  plaza: THREE.Vector3;
  update(dt: number, cam: THREE.Vector3, player: THREE.Vector3 | null): void;
  setNight(k: number): void;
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
  collide: (b: THREE.Box3, pad?: number) => void, rooftops: THREE.Vector3[], R: () => number, bridgeEnd: THREE.Vector3): City {
  const hi = quality === 'high';
  // ---------------- blocks
  const cells: Cell[] = [];
  const cellAt = new Map<string, Cell>();
  const avoid = [bridgeEnd, new THREE.Vector3(548, 0, -330), new THREE.Vector3(552, 0, -250), new THREE.Vector3(400, 0, -112)];
  for (let j = -11; j <= 5; j++) for (let i = -6; i <= 6; i++) {
    const x = CITY_C1.x + i * G, z = CITY_C1.z + j * G;
    if (Math.hypot(x - CITY_C1.x, z - CITY_C1.z) > 160 && Math.hypot(x - CITY_C2.x, z - CITY_C2.z) > 150) continue;
    let ok = true;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) if (ground(x + dx * (G / 2 + 2), z + dz * (G / 2 + 2)) < CITY_Y - 0.05) { ok = false; break; }
    if (!ok || avoid.some((a) => Math.hypot(a.x - x, a.z - z) < 36)) continue;
    const c: Cell = { i, j, x, z, kind: 'tower' };
    cells.push(c); cellAt.set(`${i},${j}`, c);
  }
  // the plaza: the block nearest the new district's middle; a few parks elsewhere
  let plazaCell = cells[0];
  for (const c of cells) if (Math.hypot(c.x - CITY_C2.x, c.z - CITY_C2.z) < Math.hypot(plazaCell.x - CITY_C2.x, plazaCell.z - CITY_C2.z)) plazaCell = c;
  plazaCell.kind = 'plaza';
  for (const c of cells) if (c.kind === 'tower' && Math.hypot(c.x - CITY_C1.x, c.z - CITY_C1.z) > 45 && R() < 0.13) c.kind = 'park';

  // ---------------- towers (instanced per model)
  const tall = ['tower_glass', 'tower_stepped', 'tower_round', 'tower_twist'];
  const mid = ['tower_mid_a', 'tower_mid_b', 'tower_round', 'tower_stepped'];
  const low = ['tower_low_a', 'tower_low_b', 'tower_mid_b', 'tower_mid_a'];
  const towerBoxes: THREE.Box3[] = [];
  const byModel = new Map<string, THREE.Matrix4[]>();
  for (const c of cells) {
    if (c.kind !== 'tower') continue;
    const d = cityDist(c.x, c.z);
    const list = d < 62 ? tall : d < 118 ? mid : low;
    const name = list[Math.floor(R() * list.length)];
    const o = prop(name);
    o.position.set(c.x, CITY_Y - 1, c.z); o.rotation.y = Math.floor(R() * 4) * Math.PI / 2;
    o.updateMatrixWorld(true);
    const roof = (o.userData.roof as number[]) || [0, 20, 0];
    const ry = roof[1];
    const tb = propBox(o, ry + 0.3);
    collide(tb); towerBoxes.push(tb);
    const up = new THREE.Box3();
    o.traverse((ch) => { const m = ch as THREE.Mesh; if (!m.isMesh) return; const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute; const v = new THREE.Vector3(); for (let k = 0; k < pa.count; k++) { v.fromBufferAttribute(pa, k); if (v.y > ry + 0.3 && v.y < ry + 30) up.expandByPoint(v.applyMatrix4(m.matrixWorld)); } });
    collide(up);
    rooftops.push(new THREE.Vector3(roof[0], roof[1], roof[2]).applyMatrix4(o.matrixWorld));
    const key = `${name}|${c.z > -420 ? 1 : 2}`;   // per district, so a district behind the camera is skipped
    let l = byModel.get(key); if (!l) byModel.set(key, l = []);
    l.push(o.matrixWorld.clone());
  }
  rooftops.sort((a, b) => b.y - a.y);
  for (const [key, mats] of byModel) {
    const inst = new Inst(group, key.split('|')[0], mats.length, { shadow: true });
    mats.forEach((m, k) => inst.set(k, m)); inst.done();
    for (const im of inst.meshes) { im.computeBoundingSphere(); im.frustumCulled = true; }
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
    addSeg(nw, ne); addSeg(sw, se); addSeg(nw, sw); addSeg(ne, se);
  }

  // ---------------- the ground layer: roads, lane lines, crossings, pavements, parks, plaza (one mesh)
  const pos: number[] = [], col: number[] = [];
  const cAsph = new THREE.Color('#3f4550'), cLine = new THREE.Color('#f4f4f0'), cYel = new THREE.Color('#ffd23a'), cPave = new THREE.Color('#c9c6bf'),
    cPave2 = new THREE.Color('#b7b3ab'), cGrass = new THREE.Color('#5cae4a'), cStone = new THREE.Color('#e0d2b6'), cStone2 = new THREE.Color('#c9b48e');
  /** a flat quad: centre, half extents along a unit direction d (u) and its side (v), height above the ground */
  const quad = (cx: number, cz: number, dx: number, dz: number, hu: number, hv: number, h: number, c: THREE.Color) => {
    const sx = dz, sz = -dx;
    const pts = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => [cx + dx * u + sx * v, cz + dz * u + sz * v]);
    const y = pts.map(([x, z]) => Math.max(ground(x, z), CITY_Y - 0.4) + h);
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(pts[k][0], y[k], pts[k][1]); col.push(c.r, c.g, c.b); }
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
    }
  }
  for (const c of cells) {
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
  gg.computeVertexNormals();
  const groundMesh = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // ---------------- street lamps (one per road, alternating sides), parks, plaza
  {
    const lamps: THREE.Matrix4[] = [];
    segs.forEach(([a, b], k) => {
      if (!hi && k % 2) return;
      const A = nodes[a], B = nodes[b];
      const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z);
      const side = k % 2 ? 1 : -1;
      const x = (A.x + B.x) / 2 + dz * side * (ROAD / 2 + 0.9), z = (A.z + B.z) / 2 - dx * side * (ROAD / 2 + 0.9);
      // the arm reaches over the road (model +Z towards the road)
      const yaw = Math.atan2(-dz * side, dx * side);
      lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY_Y + 0.1, z), tmpQ.setFromAxisAngle(UP, yaw).clone(), ONE));
    });
    const li = new Inst(group, 'street_lamp', lamps.length, { shadow: false });
    lamps.forEach((m, k) => li.set(k, m)); li.done();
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

  // ---------------- traffic
  const NCAR = hi ? 90 : 46;
  const types = [{ name: 'car', n: Math.round(NCAR * 0.7), speed: 11 }, { name: 'van', n: Math.round(NCAR * 0.15), speed: 9.5 }, { name: 'bus', n: Math.round(NCAR * 0.15), speed: 8 }];
  const carInst = types.map((t) => new Inst(group, t.name, t.n, { shadow: false, tint: ['car_paint'] }));
  const paints = ['#e23a3a', '#2f7fe0', '#ffd23a', '#f4f4f6', '#3fa34d', '#ff8514', '#1d2b6b', '#9a5fd0', '#2b2f3a', '#56c6d8'].map((c) => new THREE.Color(c));
  const cars: Car[] = [];
  types.forEach((t, ti) => {
    for (let k = 0; k < t.n; k++) {
      const [a, b] = segs[Math.floor(R() * segs.length)];
      const fw = R() < 0.5;
      cars.push({ a: fw ? a : b, b: fw ? b : a, s: R() * (G - 10), len: G - 10, speed: t.speed * (0.85 + R() * 0.3), turn: null, type: ti, slot: k, pos: new THREE.Vector3(), yaw: 0 });
      if (ti === 0) carInst[0].color(k, 'car_paint', paints[k % paints.length]);
    }
  });
  carInst.forEach((c) => c.done());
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

  // ---------------- people
  const NPED = hi ? 360 : 170;
  const tintKeys = ['ped_cloth', 'ped_skin', 'ped_hair', 'ped_pants'];
  const pBody = new Inst(group, 'ped_body', NPED, { tint: tintKeys });
  const pLeg = new Inst(group, 'ped_leg', NPED * 2, { tint: tintKeys });
  const pArm = new Inst(group, 'ped_arm', NPED, { tint: tintKeys });
  const cloth = ['#e23a3a', '#2f7fe0', '#ffd23a', '#3fa34d', '#ff8514', '#9a5fd0', '#f4f4f6', '#56c6d8', '#ff6fae', '#1d2b6b'].map((c) => new THREE.Color(c));
  const skin = ['#f5d0b5', '#e8b48f', '#c98d63', '#9a643f', '#6e4428', '#f0c4a4'].map((c) => new THREE.Color(c));
  const hair = ['#2a1d15', '#5a3a22', '#c9a25a', '#1a1a1e', '#a0522d', '#d8d8d8'].map((c) => new THREE.Color(c));
  const pants = ['#2f4f86', '#22242a', '#7a6a4f', '#5b6272', '#3a5a3a', '#2f4f86'].map((c) => new THREE.Color(c));
  const peds: Ped[] = [];
  const walkCells = cells;
  for (let k = 0; k < NPED; k++) {
    const atPlaza = k < (hi ? 30 : 16);
    const cell = atPlaza ? plazaCell : walkCells[Math.floor(R() * walkCells.length)];
    const pc = cloth[Math.floor(R() * cloth.length)], ps = skin[Math.floor(R() * skin.length)], ph = hair[Math.floor(R() * hair.length)], pp = pants[Math.floor(R() * pants.length)];
    for (const inst of [pBody, pArm]) { inst.color(k, 'ped_cloth', pc); inst.color(k, 'ped_skin', ps); inst.color(k, 'ped_hair', ph); inst.color(k, 'ped_pants', pp); }
    for (const l of [k * 2, k * 2 + 1]) { pLeg.color(l, 'ped_pants', pp); }
    peds.push({ cell, u: R() * 100, dir: R() < 0.5 ? 1 : -1, speed: 1.0 + R() * 0.6, phase: R() * 6.28, yaw: 0, pos: new THREE.Vector3(), still: R() < 0.1, ring: atPlaza ? 7.5 + R() * 4.5 : 0, wave: 0, hop: 0, slot: k });
  }
  pBody.done(); pLeg.done(); pArm.done();
  /** where a walker is on its block's pavement loop (or round the fountain) */
  const pedPoint = (p: Ped, out: THREE.Vector3) => {
    const c = p.cell!;
    if (p.ring) { const a = p.u / p.ring; return out.set(c.x + Math.cos(a) * p.ring, CITY_Y + 0.1, c.z + Math.sin(a) * p.ring); }
    const L = WALK * 8;
    let u = ((p.u % L) + L) % L;
    const side = Math.floor(u / (WALK * 2)); u -= side * WALK * 2;
    const t = u - WALK;
    if (side === 0) out.set(c.x + t, 0, c.z - WALK);
    else if (side === 1) out.set(c.x + WALK, 0, c.z + t);
    else if (side === 2) out.set(c.x - t, 0, c.z + WALK);
    else out.set(c.x - WALK, 0, c.z - t);
    out.y = CITY_Y + 0.1;
    return out;
  };

  const lampMat = propMat('streetlight') as THREE.MeshBasicMaterial | undefined;
  let t = 0, pedsOn = true, carsOn = true;
  const prev = new THREE.Vector3(), legM = new THREE.Matrix4(), bodyM = new THREE.Matrix4();
  const hipL = new THREE.Vector3(-0.1, 0.88, 0), hipR = new THREE.Vector3(0.1, 0.88, 0), shoulder = new THREE.Vector3(0.28, 1.4, 0);

  return {
    towerBoxes, plaza,
    setNight(k: number) { if (lampMat?.userData.base) lampMat.color.copy(lampMat.userData.base).multiplyScalar(k > 0 ? 3.4 : 1); },
    update(dt: number, cam: THREE.Vector3, player: THREE.Vector3 | null) {
      t += dt;
      const dc = cityDist(cam.x, cam.z);
      // ---- traffic (hidden when far away)
      const carsVis = dc < 900;
      if (carsVis !== carsOn) { carsOn = carsVis; carInst.forEach((c) => c.visible(carsVis)); }
      if (carsVis) {
        for (const c of cars) {
          prev.copy(c.pos);
          if (!c.turn) {
            c.s += c.speed * dt;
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
            tr.u += c.speed * 0.8 * dt / Math.max(1, tr.len);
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
        }
        carInst.forEach((ci) => ci.done());
      }
      // ---- people (only when close enough to see them)
      const pedVis = dc < 420;
      if (pedVis !== pedsOn) { pedsOn = pedVis; pBody.visible(pedVis); pLeg.visible(pedVis); pArm.visible(pedVis); }
      if (!pedVis) return;
      const near = player && player.y < CITY_Y + 24;
      for (const p of peds) {
        pedPoint(p, prev);
        let walking = !p.still;
        let wantYaw = p.yaw;
        const toP = near ? Math.hypot(player!.x - prev.x, player!.z - prev.z) : 1e9;
        if (toP < 18) {
          // the suit is here! stop, turn to look, wave (and the odd excited hop)
          walking = false;
          wantYaw = Math.atan2(player!.x - prev.x, player!.z - prev.z);
          p.wave = Math.min(1, p.wave + dt * 3);
          if (p.hop <= 0 && Math.random() < dt * 0.6) p.hop = 0.45;
        } else p.wave = Math.max(0, p.wave - dt * 2);
        if (walking) {
          p.u += p.speed * p.dir * dt;
          pedPoint(p, p.pos);
          const mdx = p.pos.x - prev.x, mdz = p.pos.z - prev.z;
          if (mdx * mdx + mdz * mdz > 1e-8) wantYaw = Math.atan2(mdx, mdz);
          p.phase += dt * p.speed * 5.2;
        } else {
          p.pos.copy(prev);
          p.phase += (Math.round(p.phase / Math.PI) * Math.PI - p.phase) * Math.min(1, dt * 6);
        }
        let d = wantYaw - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        p.yaw += d * Math.min(1, dt * 8);
        let hy = 0;
        if (p.hop > 0) { p.hop -= dt; const u = 1 - p.hop / 0.45; hy = Math.sin(Math.max(0, u) * Math.PI) * 0.35; }
        const sw = Math.sin(p.phase) * 0.55 * (walking ? 1 : 0.0);
        const bob = walking ? Math.abs(Math.cos(p.phase)) * 0.045 : 0;
        bodyM.compose(tmpV.set(p.pos.x, p.pos.y + bob + hy, p.pos.z), tmpQ.setFromAxisAngle(UP, p.yaw), ONE);
        pBody.set(p.slot, bodyM);
        legM.makeTranslation(hipL.x, hipL.y, hipL.z).multiply(xRot.makeRotationX(sw));
        pLeg.set(p.slot * 2, tmpM.multiplyMatrices(bodyM, legM));
        legM.makeTranslation(hipR.x, hipR.y, hipR.z).multiply(xRot.makeRotationX(-sw));
        pLeg.set(p.slot * 2 + 1, tmpM.multiplyMatrices(bodyM, legM));
        const armSwing = xRot.makeRotationX(-sw * 0.8);
        const waveA = p.wave * (2.5 + Math.sin(t * 9 + p.slot) * 0.35);
        tmpM2.makeTranslation(shoulder.x, shoulder.y, shoulder.z).multiply(new THREE.Matrix4().makeRotationZ(waveA)).multiply(armSwing);
        pArm.set(p.slot, tmpM.multiplyMatrices(bodyM, tmpM2));
      }
      pBody.done(); pLeg.done(); pArm.done();
    },
  };
}
