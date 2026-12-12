import * as THREE from 'three';
import { cloudAtlas } from './cloudsprite';

// A jungle river down the side of Palm Cove: it starts in a pool near the hilltop, runs a little way,
// drops over a cliff as a waterfall into a gorge and winds down to the sea. The river carves the
// ground (riverCarve, used by the world's height function) and draws its own flowing water.

export interface Fall { s0: number; s1: number; top: number; foot: number }

/** a river's course: its centre line, width, bed height along it and its waterfalls (where the bed drops steeply) */
export class RiverPath {
  pts: THREE.Vector2[] = []; cum: number[] = []; len = 0;
  curve: THREE.SplineCurve;
  bb: { x0: number; x1: number; z0: number; z1: number };
  centre: THREE.Vector3;
  falls: Fall[] = [];
  private bedS: number[] = [];
  private out = { d: 0, s: 0 };
  /** gorge: [s0, s1, steepness] for steeper banks along part of the course */
  constructor(ctrl: [number, number][], public w: number, bed: (s: number, x: number, z: number) => number, n = 90, private gorge: [number, number, number] = [0, 0, 1], private reach = 110) {
    this.curve = new THREE.SplineCurve(ctrl.map(([x, z]) => new THREE.Vector2(x, z)));
    const pts = this.curve.getSpacedPoints(n);
    let L = 0;
    pts.forEach((p, i) => { if (i) L += p.distanceTo(pts[i - 1]); this.pts.push(p); this.cum.push(L); });
    this.len = L;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of this.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.y); z1 = Math.max(z1, p.y); }
    const m = reach + 10;
    this.bb = { x0: x0 - m, x1: x1 + m, z0: z0 - m, z1: z1 + m };
    this.centre = new THREE.Vector3((this.bb.x0 + this.bb.x1) / 2, 0, (this.bb.z0 + this.bb.z1) / 2);
    // the bed, sampled finely along the course; a waterfall is wherever it drops more than 0.8 m per metre
    const N = 1200;
    for (let i = 0; i <= N; i++) { const q = i / N, pp = this.curve.getPointAt(q); this.bedS.push(bed(q, pp.x, pp.y)); }
    let f: Fall | null = null;
    for (let i = 1; i <= N; i++) {
      const steep = (this.bedS[i - 1] - this.bedS[i]) / (L / N) > 0.8;
      if (steep && !f) f = { s0: (i - 1) / N, s1: i / N, top: this.bedS[i - 1], foot: this.bedS[i] };
      else if (steep && f) { f.s1 = i / N; f.foot = this.bedS[i]; }
      else if (!steep && f) { if (f.top - f.foot > 3) this.falls.push(f); f = null; }
    }
  }
  bed(s: number) {
    const f = Math.max(0, Math.min(1, s)) * (this.bedS.length - 1), i = Math.min(this.bedS.length - 2, Math.floor(f));
    return this.bedS[i] + (this.bedS[i + 1] - this.bedS[i]) * (f - i);
  }
  /** distance from the centre line and how far along it (0..1); d = 1e9 far away */
  info(x: number, z: number) {
    const o = this.out; o.d = 1e9; o.s = 0;
    const bb = this.bb;
    if (x < bb.x0 || x > bb.x1 || z < bb.z0 || z > bb.z1) return o;
    let best = 1e18, bs = 0;
    const P = this.pts, C = this.cum;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], abx = b.x - a.x, abz = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz)));
      const dx = x - a.x - abx * t, dz = z - a.y - abz * t, dd = dx * dx + dz * dz;
      if (dd < best) { best = dd; bs = (C[i] + (C[i + 1] - C[i]) * t) / this.len; }
    }
    o.d = Math.sqrt(best); o.s = bs;
    return o;
  }
  /** the carved ground height at (x, z), or Infinity where the river does not reach */
  carve(x: number, z: number) {
    const r = this.info(x, z);
    if (r.d > this.reach) return Infinity;
    const bed = this.bed(r.s), W = this.w;
    if (r.d < W) return bed - 1.3 * (1 - (r.d / W) * (r.d / W)) * (W / 7);
    const e = r.d - W, g = r.s > this.gorge[0] && r.s < this.gorge[1] ? this.gorge[2] : 1;
    return bed + e * 0.55 * g + e * e * 0.02 * g;
  }
  inFall(s: number) { for (const f of this.falls) if (s > f.s0 - 0.004 && s < f.s1 + 0.004) return f; return null; }
}

// A jungle river down the side of Palm Cove: it starts in a pool near the hilltop, runs a little way,
// drops over a cliff as a waterfall into a gorge and winds down to the sea.
const LIP = 0.3, FOOT = 0.322;
function palmBed(s: number) {
  if (s < LIP) return 30 - 5 * (s / LIP);
  if (s < FOOT) { const k = (s - LIP) / (FOOT - LIP); return 25 - 14 * (k * k * (3 - 2 * k)); }
  const k = (s - FOOT) / (1 - FOOT);
  return 11 - 14 * Math.pow(k, 0.85);
}
export const PALM_RIVER = new RiverPath([[-292, 316], [-271, 337], [-259, 360], [-256, 384], [-262, 406], [-278, 428], [-296, 448], [-312, 472]], 7, palmBed, 90, [LIP - 0.02, 0.55, 1.6]);
/** channel half width (m) of the Palm Cove river */
export const RIVER_W = 7;
export const RIVER_CENTRE = PALM_RIVER.centre;
export function riverInfo(x: number, z: number) { return PALM_RIVER.info(x, z); }
export function riverCarve(x: number, z: number) { return PALM_RIVER.carve(x, z); }

export class River {
  group = new THREE.Group();
  private u: Record<string, THREE.IUniform>;
  private mist: { s: THREE.Sprite; t: number; life: number; x: number; z: number }[] = [];
  fallBase: THREE.Vector3;
  private t = 0;

  private fallBases: THREE.Vector3[] = [];
  constructor(scene: THREE.Scene, quality: 'low' | 'high', ground: (x: number, z: number) => number, private path: RiverPath = PALM_RIVER) {
    scene.add(this.group);
    const P = path, RIVER_W = P.w, RIVER_LEN = P.len, CTRL = P.curve;
    // the water: a ribbon down the river; it turns into a falling sheet over the cliff
    const steps: number[] = [];
    for (let s = 0; s <= 1.0001; s += quality === 'high' ? 0.004 : 0.007) steps.push(Math.min(1, s));
    for (const f of P.falls) for (let k = 0; k <= 24; k++) steps.push(f.s0 + (f.s1 - f.s0) * (k / 24));
    steps.sort((a, b) => a - b);
    const HW = RIVER_W + 1.6, AC = 6;
    // where the river meets the sea: the water fades out there
    let sCoast = 1;
    { const cc = CTRL;
      for (let q = P.falls.length ? P.falls[P.falls.length - 1].s1 : 0; q <= 1; q += 0.005) { const pp = cc.getPointAt(q); const gx = ground(pp.x + 9, pp.y), gz = ground(pp.x - 9, pp.y); if (Math.max(gx, gz, ground(pp.x, pp.y + 9), ground(pp.x, pp.y - 9)) < 0.4) { sCoast = q; break; } } }
    const pos: number[] = [], uv: number[] = [], fall: number[] = [], idx: number[] = [];
    const c = CTRL;
    let row = 0;
    for (const s of steps) {
      if (s > sCoast + 0.02) break;
      const p = c.getPointAt(s), tg = c.getTangentAt(s);
      const y = P.bed(s) + 0.15;
      const fl = P.inFall(s);
      const f = fl ? 1 : 0;
      // the water bulges out a little over the lip
      const out = fl && s > fl.s0 && s < fl.s1 ? Math.sin(((s - fl.s0) / (fl.s1 - fl.s0)) * Math.PI) * 1.4 * Math.min(2, (fl.top - fl.foot) / 14) : 0;
      for (let k = 0; k <= AC; k++) {
        const a = k / AC - 0.5;
        const vx = p.x - tg.y * a * 2 * HW + tg.x * out, vz = p.y + tg.x * a * 2 * HW + tg.y * out;
        // never let the water's edges float above lower ground; out at sea tuck it under the waves
        let vy = y;
        if (!f) {
          const gh = ground(vx, vz);
          if (Math.abs(a) * 2 * HW > RIVER_W) vy = Math.min(vy, gh - 0.05);
        }
        pos.push(vx, vy, vz);
        uv.push(k / AC, s * RIVER_LEN);
        fall.push(f);
      }
      if (row) for (let k = 0; k < AC; k++) {
        const i0 = (row - 1) * (AC + 1) + k, i1 = row * (AC + 1) + k;
        idx.push(i0, i1, i0 + 1, i0 + 1, i1, i1 + 1);
      }
      row++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aFall', new THREE.Float32BufferAttribute(fall, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(1, 1, 1) },
      skyC: { value: new THREE.Color('#9fc4e0') }, footS: { value: new THREE.Vector3(...[0, 1, 2].map((i) => P.falls[i] ? P.falls[i].s1 * RIVER_LEN : -1e5)) }, night: { value: 0 }, coastS: { value: sCoast * RIVER_LEN },
      hw2: { value: HW * 2 },
    }]);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, fog: true, side: THREE.DoubleSide, transparent: true,
      vertexShader: `attribute float aFall; varying vec2 vUv; varying vec3 vW; varying float vFall;
        #include <fog_pars_vertex>
        void main(){ vUv = uv; vFall = aFall; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyC; uniform vec3 footS; uniform float night; uniform float coastS; uniform float hw2;
        varying vec2 vUv; varying vec3 vW; varying float vFall;
        #include <fog_pars_fragment>
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          float across = vUv.x * hw2, along = vUv.y; float wk = hw2 / 17.2;
          vec3 V = normalize(cameraPosition - vW);
          vec3 col;
          if (vFall > 0.5) {
            // falling water: white streaks racing down, darker gaps between them, ragged sides
            float side = abs(vUv.x - 0.5) * 17.2;
            float rag = vn(vec2(along * 0.6 - time * 2.0, vUv.x * 9.0));
            if (side > 5.2 + rag * 2.2) discard;
            float st = vn(vec2(across * 1.6, along * 0.35 - time * 3.2)) * 0.5 + vn(vec2(across * 4.0, along * 0.9 - time * 5.0)) * 0.3 + vn(vec2(across * 9.0, along * 2.0 - time * 7.0)) * 0.2;
            col = mix(vec3(0.08, 0.12, 0.11), vec3(0.85, 0.88, 0.9), smoothstep(0.25, 0.8, st));
            col = mix(col, vec3(0.9), smoothstep(4.2, 6.5, side + rag));
            col *= 0.75 + 0.35 * max(dot(vec3(0.0, 0.3, 1.0), sunDir), 0.2);
          } else {
            // flowing river: ripples carried downstream, the sky in it, sun glints
            float t = time;
            vec2 q = vec2(across * 0.7, along * 0.35 - t * 0.9);
            float e = 0.08;
            float n0 = vn(q) * 0.6 + vn(q * 2.7 + 3.1) * 0.4;
            float nx = vn(q + vec2(e, 0.0)) * 0.6 + vn((q + vec2(e, 0.0)) * 2.7 + 3.1) * 0.4;
            float nz = vn(q + vec2(0.0, e)) * 0.6 + vn((q + vec2(0.0, e)) * 2.7 + 3.1) * 0.4;
            vec3 n = normalize(vec3((n0 - nx) * 2.2, 1.0, (n0 - nz) * 2.2));
            float fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
            vec3 body = mix(vec3(0.014, 0.026, 0.012), vec3(0.05, 0.07, 0.03), n0);
            col = mix(body, skyC * 0.8, clamp(fr, 0.0, 0.8));
            vec3 H = normalize(sunDir + V);
            col += sunCol * pow(max(dot(n, H), 0.0), 260.0) * 2.2 * (1.0 - night);
            // white water at the foot of the fall, thinning out downstream; foam lines at the banks
            float pool = 0.0;
            for (int i = 0; i < 3; i++) { float fs = footS[i]; if (along > fs - 1.0) pool = max(pool, exp(-(along - fs) / (6.0 * wk)) * 0.75); }
            float fn = vn(vec2(across * 1.3, along * 0.6 - t * 1.6)) * 0.55 + vn(vec2(across * 3.7 + 1.7, along * 1.7 - t * 2.4)) * 0.3 + vn(vec2(across * 9.0, along * 4.0 - t * 3.0)) * 0.15;
            float fo = smoothstep(0.42, 0.85, fn + pool * 0.5);
            float bank = smoothstep(0.36, 0.5, abs(vUv.x - 0.5)) * 0.5;
            col = mix(col, vec3(0.75, 0.78, 0.78), clamp(fo * (pool * 1.2 + bank + 0.05), 0.0, 0.9));
          }
          gl_FragColor = vec4(col, 1.0 - smoothstep(coastS - 14.0, coastS + 2.0, along));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = false;
    this.group.add(mesh);

    // mist rising from the plunge pool
    for (const f of P.falls) { const pf = c.getPointAt(Math.min(1, f.s1 + 0.01)); this.fallBases.push(new THREE.Vector3(pf.x, f.foot, pf.y)); }
    this.fallBase = this.fallBases[0] ? this.fallBases[0].clone() : new THREE.Vector3(0, -999, 0);
    const atlas = cloudAtlas().clone();
    atlas.repeat.set(0.5, 0.5); atlas.offset.set(0, 0.5);
    for (let i = 0; i < (quality === 'high' ? 10 : 5) * Math.max(1, P.falls.length); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: atlas, color: '#eef3f2', transparent: true, depthWrite: false, opacity: 0 }));
      this.group.add(s);
      this.mist.push({ s, t: Math.random() * 4, life: 3.5 + Math.random() * 2, x: 0, z: 0 });
    }
  }

  setSky(skyC: THREE.Color, sunCol: THREE.Color, sunDir: THREE.Vector3, night: number) {
    (this.u.skyC.value as THREE.Color).copy(skyC);
    (this.u.sunCol.value as THREE.Color).copy(sunCol);
    (this.u.sunDir.value as THREE.Vector3).copy(sunDir);
    this.u.night.value = night;
  }

  /** the nearest plunge pool to a point (for the waterfall roar) */
  nearestFall(p: THREE.Vector3) {
    let best = this.fallBase, bd = 1e18;
    for (const f of this.fallBases) { const d = f.distanceToSquared(p); if (d < bd) { bd = d; best = f; } }
    return best;
  }

  update(dt: number, cam: THREE.Vector3) {
    this.t += dt;
    this.u.time.value = this.t;
    const nf = this.fallBases.length || 1;
    this.mist.forEach((m, i) => {
      const fb = this.fallBases[i % nf] || this.fallBase;
      const near = cam.distanceTo(fb) < 700;
      m.s.visible = near;
      if (!near) return;
      const big = this.fallBases.length ? Math.max(1, Math.min(2.2, (this.path.falls[i % nf].top - this.path.falls[i % nf].foot) / 14)) : 1;
      m.t += dt;
      if (m.t > m.life) { m.t = 0; m.x = (Math.random() - 0.5) * 9 * big; m.z = (Math.random() - 0.5) * 9 * big; }
      const k = m.t / m.life;
      m.s.position.set(fb.x + m.x, fb.y + 0.5 + k * 9 * big, fb.z + m.z);
      m.s.scale.setScalar((6 + k * 12) * big);
      (m.s.material as THREE.SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.22;
    });
  }
}
