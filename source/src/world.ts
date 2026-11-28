import * as THREE from 'three';
import { fbm, rng } from './noise';
import { Env, SkyId } from './env';
import { Sea } from './sea';
import { Life } from './life';
import { prop, propBox, propParts, worldToonGrad } from './props';

// World: sea, islands, a harbour city, a mountain, the Skyforge base.
// +Y up. Sea level is y = 0. Units are metres.

export const WORLD_HALF = 900;

interface Isle { x: number; z: number; r: number; h: number; flat?: number; rough: number }
export const ISLES: Isle[] = [
  { x: 0, z: 0, r: 170, h: 10, flat: 0.75, rough: 0.12 },        // home: Skyforge base
  { x: 380, z: -300, r: 230, h: 7, flat: 0.85, rough: 0.06 },    // Harbour City
  { x: -420, z: -330, r: 250, h: 170, rough: 0.35 },            // Mount Ember
  { x: -330, z: 330, r: 150, h: 45, rough: 0.4 },               // Palm Cove hills
  { x: 330, z: 380, r: 120, h: 28, rough: 0.5 },                // Lighthouse Point
  { x: 30, z: -560, r: 90, h: 60, rough: 0.6 },                 // Spire Rock
  { x: -620, z: 80, r: 80, h: 35, rough: 0.5 },
  { x: 650, z: 60, r: 70, h: 22, rough: 0.5 },
];

export function terrainHeight(x: number, z: number): number {
  let h = -14;
  for (const s of ISLES) {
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
      const ih = s.h * k + (k > 0.98 ? (n - 0.5) * s.h * s.rough : 0);
      h = Math.max(h, ih - 14 * (1 - k));
    } else {
      k = Math.cos(Math.min(1, edge) * Math.PI * 0.5);
      k = Math.pow(k, 1.6);
      const ridge = 1 - Math.abs(fbm(x * 0.02, z * 0.02, 3) * 2 - 1);
      const ih = s.h * k * (1 - s.rough + s.rough * (n * 0.8 + ridge * 0.6)) + 3 * k;
      h = Math.max(h, ih - 14 * (1 - Math.min(1, k * 3)));
    }
  }
  return h;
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
  setSky(id: SkyId): void;
  /** 0..1: how deep inside a cloud a point is */
  cloudAt(p: THREE.Vector3): number;
  groundAt(x: number, z: number): number;
  lighthouse: THREE.Vector3;
  boat: THREE.Vector3;
  peak: THREE.Vector3;
  bridge: { a: THREE.Vector3; b: THREE.Vector3; deckY: number };
}

function colorFor(h: number, slope: number, n: number) {
  const c = new THREE.Color();
  if (h < 1.4) c.setRGB(0.95, 0.86, 0.6);                // sand
  else if (slope > 0.75) c.setRGB(0.58, 0.52, 0.48);      // cliff rock
  else if (h > 120) c.setRGB(0.96, 0.97, 1);              // snow
  else if (h > 80) c.setRGB(0.62, 0.57, 0.53);            // high rock
  else c.setRGB(0.36 + n * 0.14, 0.68 + n * 0.1, 0.3);    // grass
  return c;
}

const toonMat = (c: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: worldToonGrad, ...extra });

/** Instance a Blender prop many times (one InstancedMesh per material). */
function scatter(group: THREE.Group, name: string, mats: THREE.Matrix4[], shadow = true) {
  const parts = propParts(name);
  for (const { geo, mat } of parts) {
    const im = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = shadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
}

export function buildWorld(scene: THREE.Scene, quality: 'low' | 'high', sky: SkyId = 'golden'): World {
  const group = new THREE.Group();
  scene.add(group);
  const boxes: Box[] = [];
  const rooftops: THREE.Vector3[] = [];
  let env = new Env(scene, sky, quality);

  // --- terrain (flat-shaded toon, takes shadows)
  const SEG = quality === 'low' ? 120 : 170;
  const SIZE = WORLD_HALF * 2;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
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
    const c = colorFor(cy, slope * 2.2, fbm(cx * 0.05, cz * 0.05, 2));
    for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = c.r; cols[(i + k) * 3 + 1] = c.g; cols[(i + k) * 3 + 2] = c.b; }
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const terrain = new THREE.Mesh(nonIdx, toonMat('#ffffff', { vertexColors: true }));
  terrain.receiveShadow = true;
  group.add(terrain);

  // --- sea
  const sea = new Sea(terrainHeight, WORLD_HALF, quality);
  group.add(sea.mesh);

  const R = rng(7);
  const add = (o: THREE.Object3D, x: number, y: number, z: number, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; group.add(o); o.updateMatrixWorld(true); return o; };
  const collide = (b: THREE.Box3, pad = 0) => { if (!b.isEmpty()) boxes.push({ min: b.min.clone().subScalar(pad), max: b.max.clone().addScalar(pad) }); };

  // --- Harbour City: Blender towers, tallest in the middle
  const tall = ['tower_glass', 'tower_stepped', 'tower_round', 'tower_twist'];
  const mid = ['tower_mid_a', 'tower_mid_b', 'tower_round', 'tower_stepped'];
  const low = ['tower_low_a', 'tower_low_b', 'tower_mid_b', 'tower_mid_a'];
  const cityC = new THREE.Vector3(380, 0, -300);
  for (let gx = -4; gx <= 4; gx++) for (let gz = -4; gz <= 4; gz++) {
    if (R() < 0.16) continue;
    const x = cityC.x + gx * 34 + (R() - 0.5) * 5, z = cityC.z + gz * 34 + (R() - 0.5) * 5;
    const dc = Math.hypot(gx, gz);
    if (dc > 4.6) continue;
    const gy = terrainHeight(x, z);
    if (gy < 2) continue;
    const list = dc < 1.6 ? tall : dc < 3.1 ? mid : low;
    const name = list[Math.floor(R() * list.length)];
    const o = add(prop(name), x, gy - 1, z, Math.floor(R() * 4) * Math.PI / 2);
    const roof = (o.userData.roof as number[]) || [0, 20, 0];
    const ry = roof[1];
    collide(propBox(o, ry + 0.3));
    const up = new THREE.Box3();
    o.traverse((c) => { const m = c as THREE.Mesh; if (!m.isMesh) return; const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute; const v = new THREE.Vector3(); for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); if (v.y > ry + 0.3 && v.y < ry + 30) up.expandByPoint(v.applyMatrix4(m.matrixWorld)); } });
    collide(up);
    rooftops.push(new THREE.Vector3(roof[0], roof[1], roof[2]).applyMatrix4(o.matrixWorld));
  }
  rooftops.sort((a, b) => b.y - a.y);
  // harbour cranes on the city's sea front
  for (const [x, z, ry] of [[548, -330, Math.PI / 2], [552, -250, Math.PI / 2], [400, -112, 0]] as const) {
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
      if (Math.hypot(x - 380, z + 300) < 170) continue; // city
      if (Math.hypot(x, z + 30) < 62 || Math.hypot(x - 60, z - 70) < 22 || Math.hypot(x - 360, z - 420) < 16) continue; // base, pad, lighthouse
      const s = 0.85 + R() * 0.7;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.28), new THREE.Vector3(s, s, s));
      if (h < 14) palms.push(m.multiply(new THREE.Matrix4().makeScale(1.3, 1.3, 1.3)));
      else if (h < 45) (R() < 0.7 ? rounds : palms).push(m);
      else pines.push(m.multiply(new THREE.Matrix4().makeScale(1.4, 1.4, 1.4)));
    }
    for (let i = 0; i < 2000 && rocks.length < (quality === 'low' ? 60 : 120); i++) {
      const x = (R() - 0.5) * SIZE, z = (R() - 0.5) * SIZE;
      const h = terrainHeight(x, z);
      if (h < -1.5 || h > 120 || Math.hypot(x, z + 30) < 62) continue;
      const s = 1.2 + R() * (h < 2 ? 4 : 2.5);
      rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.2, z), new THREE.Quaternion().setFromAxisAngle(yAx, R() * 6.28), new THREE.Vector3(s, s * (0.6 + R() * 0.6), s)));
    }
    scatter(group, 'palm', palms); scatter(group, 'round_tree', rounds); scatter(group, 'pine', pines); scatter(group, 'rock', rocks, false);
  }

  // --- puffy toon clouds (one instanced mesh); flying into one fills the screen with mist
  const cloudU = { lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, fogC: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 1 } };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudU,
    vertexShader: `varying vec3 vN; varying vec3 vW;
      void main(){ mat4 mm = modelMatrix * instanceMatrix; vec4 w = mm * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(mm) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 lit; uniform vec3 shade; uniform vec3 sunDir; uniform vec3 fogC; uniform float fogNear; uniform float fogFar; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n = normalize(vN); float l = dot(n, sunDir); vec3 V = normalize(cameraPosition - vW);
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
  const placeClouds = () => {
    lumps.forEach((L, i) => { cm.compose(cv.copy(cloudC[L.c].p).add(L.off), cq, L.s); clouds.setMatrixAt(i, cm); });
    clouds.instanceMatrix.needsUpdate = true;
  };
  placeClouds();

  const life = new Life(group, sea, { bA, bB, deckY }, lhP, quality);

  const applySky = () => {
    const p = env.p;
    sea.setSky(p, env.sunDir);
    (cloudU.lit.value as THREE.Color).set(p.cloud); (cloudU.shade.value as THREE.Color).set(p.cloudShade);
    (cloudU.sunDir.value as THREE.Vector3).copy(env.sunDir);
    (cloudU.fogC.value as THREE.Color).set(p.fog); cloudU.fogNear.value = p.fogNear; cloudU.fogFar.value = p.fogFar;
    clouds.count = Math.min(lumps.length, Math.round(lumps.length * Math.min(1, 0.62 * p.cloudCover)));
    // storms bring the clouds down
    cloudC.forEach((c, i) => { c.p.y = p.rain ? 90 + (i % 5) * 18 : 130 + ((i * 53) % 170); });
    placeClouds();
  };
  applySky();

  let t = 0;
  return {
    group, boxes, rooftops, hangarDoor, launchDir, basePad, sea, life,
    get env() { return env; },
    lighthouse: lhP, boat: boatP, peak,
    bridge: { a: bA, b: bB, deckY },
    groundAt: terrainHeight,
    setSky(id: SkyId) {
      if (env.id === id) return;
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
      return best;
    },
    update(dt, cam, focus, vel) {
      t += dt;
      env.update(dt, cam, focus, vel);
      sea.update(dt, cam.position);
      for (const c of cloudC) { c.p.x += dt * c.speed; if (c.p.x > 900) c.p.x = -900; }
      placeClouds();
      boat.position.y = 0.2 + Math.sin(t * 1.3) * 0.25; boat.rotation.z = Math.sin(t * 0.9) * 0.05;
      life.update(dt, t, focus);
    },
  } as World;
}
