import * as THREE from 'three';
import { prop, propParts, propMat } from './props';
import { terrainHeight } from './world';
import { Sea } from './sea';

// The living world: seagull flocks (they scatter when you zoom past), boats sailing loops with
// foam wakes, cars and vans driving over the bridge, spinning wind turbines and the lighthouse beam.

interface Flock { pos: THREE.Vector3; c: THREE.Vector3; r: number; alt: number; speed: number; ang: number; panic: number; n: number; first: number; dir: number }
interface BoatRoute { vel: THREE.Vector3; o: THREE.Object3D; c: THREE.Vector2; rx: number; rz: number; speed: number; ang: number; size: number; wakeT: number; bob: number }
interface Car { o: THREE.Object3D; s: number; lane: number; speed: number }

export class Life {
  private birdMeshes: THREE.InstancedMesh[] = [];
  private flocks: Flock[] = [];
  private birdU = { uTime: { value: 0 } };
  private boats: BoatRoute[] = [];
  private cars: Car[] = [];
  private rotors: THREE.Object3D[] = [];
  private beam: THREE.Group;
  private bridgeMid: THREE.Vector3; private bridgeAng: number; private bridgeLen: number; private deckY: number;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private e = new THREE.Euler();

  constructor(private group: THREE.Group, private sea: Sea, bridge: { bA: THREE.Vector3; bB: THREE.Vector3; deckY: number }, lighthouseTop: THREE.Vector3, quality: 'low' | 'high') {
    // ---- seagulls
    const flockDefs: [number, number, number, number, number][] = [
      // x, z, radius, altitude, birds
      [-120, 420, 70, 28, 7], [380, -120, 90, 70, 8], [360, 420, 55, 60, 6], [-330, 260, 80, 75, 7],
      [120, 120, 110, 45, 8], [-420, -200, 120, 150, 6], [600, 40, 60, 40, 6],
    ];
    let total = 0;
    for (const [x, z, r, alt, n] of flockDefs) {
      this.flocks.push({ pos: new THREE.Vector3(x, alt, z), c: new THREE.Vector3(x, 0, z), r, alt, speed: 9 + Math.random() * 4, ang: Math.random() * 6.28, panic: 0, n, first: total, dir: Math.random() < 0.5 ? 1 : -1 });
      total += quality === 'low' ? Math.ceil(n * 0.7) : n;
    }
    if (quality === 'low') this.flocks.forEach((f, i) => { f.n = Math.ceil(f.n * 0.7); f.first = this.flocks.slice(0, i).reduce((a, b) => a + b.n, 0); });
    for (const { geo, mat } of propParts('gull')) {
      const m = (mat as THREE.MeshToonMaterial).clone();
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.birdU.uTime;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n float wing = max(0.0, abs(position.x) - 0.12); transformed.y += sin(uTime * 9.0 + float(gl_InstanceID) * 1.7) * wing * 0.75; transformed.y -= wing * wing * 0.25;');
      };
      m.customProgramCacheKey = () => 'gullflap';
      const im = new THREE.InstancedMesh(geo, m, total);
      im.frustumCulled = false;
      im.castShadow = true;
      this.birdMeshes.push(im);
      group.add(im);
    }

    // ---- boats on loops (ferry passes under the bridge)
    const route = (name: string, cx: number, cz: number, rx: number, rz: number, speed: number, size: number, ang = Math.random() * 6.28) => {
      const o = prop(name, { cast: true, receive: true });
      group.add(o);
      this.boats.push({ vel: new THREE.Vector3(), o, c: new THREE.Vector2(cx, cz), rx, rz, speed, ang, size, wakeT: Math.random(), bob: Math.random() * 6 });
    };
    route('boat_ferry', 20, -10, 225, 160, 7, 30, 5.2);
    route('boat_sail', -150, 450, 85, 60, 5, 9);
    route('boat_sail', 110, 330, 55, 40, 4, 9, 2);
    route('boat_speed', 470, 230, 70, 45, 19, 7);
    route('cargo_ship', -120, 600, 380, 90, 6, 96, 1);
    route('boat_sail', 650, -690, 60, 45, 5, 9, 4);
    route('boat_speed', -300, -40, 70, 90, 16, 7, 3);
    route('boat_fish', -640, -70, 45, 50, 4, 11);

    // ---- traffic on the bridge
    this.bridgeMid = bridge.bA.clone().add(bridge.bB).multiplyScalar(0.5);
    this.bridgeAng = Math.atan2(bridge.bB.x - bridge.bA.x, bridge.bB.z - bridge.bA.z);
    this.bridgeLen = bridge.bA.distanceTo(bridge.bB) + 36;
    this.deckY = bridge.deckY + 1.13;
    const paints = ['#e23a3a', '#2a6fe0', '#ffd23a', '#33b35a', '#ffffff', '#ff8514', '#9b59d0', '#20c4c8'];
    const nCars = quality === 'low' ? 6 : 10;
    for (let i = 0; i < nCars; i++) {
      const o = prop(i % 4 === 3 ? 'van' : 'car');
      const paint = propMat('car_paint');
      if (paint) {
        const pm = (paint as THREE.MeshToonMaterial).clone(); pm.color.set(paints[i % paints.length]);
        o.traverse((c) => { const mm = c as THREE.Mesh; if (mm.isMesh && (mm.material as THREE.Material).name === 'car_paint') mm.material = pm; });
      }
      group.add(o);
      this.cars.push({ o, s: (i / nCars + Math.random() * 0.05) % 1, lane: i % 2 ? 1 : -1, speed: 13 + Math.random() * 5 });
    }

    // ---- wind turbines on the hills
    const spots: THREE.Vector3[] = [];
    const want: [number, number, number][] = [[-330, 330, 4], [330, 380, 2], [-620, 80, 1]];
    for (const [cx, cz, n] of want) {
      const cands: THREE.Vector3[] = [];
      for (let i = 0; i < 300; i++) {
        const x = cx + (Math.random() - 0.5) * 220, z = cz + (Math.random() - 0.5) * 220;
        const h = terrainHeight(x, z);
        if (h > 14 && h < 60 && Math.hypot(x - 360, z - 420) > 40) cands.push(new THREE.Vector3(x, h, z));
      }
      cands.sort((a, b) => b.y - a.y);
      for (const c of cands) {
        if (spots.length >= 12 || cands.indexOf(c) > 60) break;
        if (spots.filter((s) => s.distanceTo(c) < 45).length) continue;
        if (spots.filter((s) => Math.hypot(s.x - cx, s.z - cz) < 260).length >= n) break;
        spots.push(c);
      }
    }
    for (const s of spots) {
      const t = prop('turbine');
      t.position.copy(s).setY(s.y - 0.5); t.rotation.y = 0.9;
      const rotor = prop('turbine_rotor');
      rotor.position.set(0, 38.6, 2.3);
      rotor.rotation.z = Math.random() * 6;
      t.add(rotor);
      group.add(t);
      this.rotors.push(rotor);
    }
    this.turbineSpots = spots;

    // ---- lighthouse beam
    this.beam = new THREE.Group();
    const bg = new THREE.ConeGeometry(7, 70, 16, 1, true); bg.translate(0, -35, 0); bg.rotateZ(Math.PI / 2);
    const bm = this.beamMat = new THREE.ShaderMaterial({
      uniforms: { k: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying float vX; void main(){ vX = position.x / 70.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float k; varying float vX; void main(){ gl_FragColor = vec4(vec3(1.0, 0.95, 0.6) * 0.22 * k * (1.0 - vX), 1.0); }',
    });
    for (const s of [1, -1]) { const b = new THREE.Mesh(bg, bm); b.rotation.y = s > 0 ? 0 : Math.PI; this.beam.add(b); }
    this.beam.position.copy(lighthouseTop).add(new THREE.Vector3(0, -5.6, 0));
    group.add(this.beam);
  }
  turbineSpots: THREE.Vector3[] = [];
  private beamMat!: THREE.ShaderMaterial;
  /** night: the lighthouse beam shines brighter */
  setNight(k: number) { this.beamMat.uniforms.k.value = 1 + k * 2.2; }
  /** Called when a flock scatters (for squawks). */
  onScatter: ((p: THREE.Vector3) => void) | null = null;
  /** Where world sounds come from: flock centres and boats (with velocity, for Doppler). */
  get flockSpots() { return this.flocks.map((f) => f.pos); }
  get boatSpots() { return this.boats.map((b) => ({ p: b.o.position, v: b.vel, big: b.size > 20 })); }
  get bridgeCentre() { return this.bridgeMid; }

  update(dt: number, t: number, focus: THREE.Vector3) {
    this.birdU.uTime.value = t;
    // birds
    const m = this.m, q = this.q, v = this.v;
    const sc = new THREE.Vector3(2.4, 2.4, 2.4);
    for (const f of this.flocks) {
      const fc = f.c;
      const bx = fc.x + Math.cos(f.ang) * f.r, bz = fc.z + Math.sin(f.ang) * f.r;
      const d = Math.hypot(focus.x - bx, focus.z - bz, (focus.y - f.alt - terrainHeight(fc.x, fc.z) * 0) * 0.6);
      if (d < 45) { if (f.panic < 0.6) this.onScatter?.(f.pos); f.panic = 1; }
      f.panic = Math.max(0, f.panic - dt * 0.18);
      f.ang += f.dir * dt * f.speed * (1 + f.panic * 1.6) / f.r;
      const heading = f.ang + f.dir * Math.PI / 2;
      const alt = f.alt + f.panic * 35;
      f.pos.set(bx, alt, bz);
      for (let i = 0; i < f.n; i++) {
        const row = Math.ceil(i / 2), side = i === 0 ? 0 : (i % 2 ? 1 : -1);
        const lx = side * row * 3.2 * (1 + f.panic), lz = -row * 3.6 * (1 + f.panic * 0.6);
        const ch = Math.cos(heading), sh = Math.sin(heading);
        // forward = (cos h, sin h) in xz; right = (-sin h, cos h)
        const px = bx + ch * lz - sh * lx, pz = bz + sh * lz + ch * lx;
        const py = alt + Math.sin(t * 1.3 + i * 1.1) * 1.2 + (f.panic ? Math.sin(t * 7 + i) * f.panic * 2 : 0);
        // model forward is +z: yaw so +z points along heading
        this.e.set(0, Math.atan2(ch, sh), -f.dir * 0.35 - Math.sin(t * 2 + i) * 0.1, 'YXZ');
        q.setFromEuler(this.e);
        m.compose(v.set(px, py, pz), q, sc);
        for (const im of this.birdMeshes) im.setMatrixAt(f.first + i, m);
      }
    }
    for (const im of this.birdMeshes) im.instanceMatrix.needsUpdate = true;
    // boats
    for (const b of this.boats) {
      b.ang += dt * b.speed / ((b.rx + b.rz) / 2);
      const x = b.c.x + Math.cos(b.ang) * b.rx, z = b.c.y + Math.sin(b.ang) * b.rz;
      const dx = -Math.sin(b.ang) * b.rx, dz = Math.cos(b.ang) * b.rz;
      b.vel.set(dx, 0, dz).multiplyScalar(b.speed / ((b.rx + b.rz) / 2));
      b.o.position.set(x, Math.sin(t * 1.4 + b.bob) * 0.25 - (b.size > 20 ? 0.6 : 0.2), z);
      b.o.rotation.set(Math.sin(t * 1.1 + b.bob) * 0.03, Math.atan2(dx, dz), Math.sin(t * 0.9 + b.bob) * 0.05);
      b.wakeT -= dt;
      if (b.wakeT <= 0 && b.o.position.distanceToSquared(focus) < 500 * 500) {
        b.wakeT = b.speed > 12 ? 0.3 : 0.55;
        const back = v.set(dx, 0, dz).normalize();
        this.sea.wake(x - back.x * b.size * 0.45, z - back.z * b.size * 0.45, b.size * 0.42, b.speed > 12 ? 1 : 0.8);
      }
    }
    // cars
    const ca = Math.cos(this.bridgeAng), sa = Math.sin(this.bridgeAng);
    for (const c of this.cars) {
      c.s += dt * c.speed / this.bridgeLen;
      if (c.s > 1) c.s -= 1;
      const along = (c.lane > 0 ? c.s : 1 - c.s) - 0.5;
      const L = along * this.bridgeLen, off = c.lane * 2.4;
      c.o.position.set(this.bridgeMid.x + sa * L + ca * off, this.deckY, this.bridgeMid.z + ca * L - sa * off);
      c.o.rotation.y = this.bridgeAng + (c.lane > 0 ? 0 : Math.PI);
      c.o.visible = Math.abs(along) < 0.49;
    }
    for (const r of this.rotors) r.rotation.z += dt * 1.1;
    this.beam.rotation.y += dt * 0.9;
  }
}
