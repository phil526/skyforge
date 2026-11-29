import * as THREE from 'three';
import { prop } from './props';
import { fbm } from './noise';
import { Ribbon } from './weaponfx';
import { lightBeam } from './wsfx';
import { SkyPreset } from './env';
import { sfx } from './audio';
import type { Box } from './world';

// The bigger sky: a cloud deck with a sea of clouds on top and sunbeams through the gaps, far-off
// storms with lightning and rain curtains, a rainbow, floating sky islands with waterfalls (Blender),
// a rock arch (Blender), an aircraft carrier to land on (Blender), airliners with contrails (Blender),
// steam over Mount Ember, and the postcards you collect by finding each place.

export const DECK_Y = 430;
const DECK_HALF = 900;          // the density map covers -900..900 and repeats
const DN = 256;

/** soft round puff texture for steam, spray and mist */
function puffTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export interface Landmark { id: string; name: string; emoji: string; blurb: string }
export const LANDMARKS: Landmark[] = [
  { id: 'harbour', name: 'Harbour City', emoji: '🏙️', blurb: 'Weave between the towers' },
  { id: 'lighthouse', name: 'Lighthouse Point', emoji: '🗼', blurb: 'Circle the lighthouse' },
  { id: 'ember', name: 'Mount Ember', emoji: '🌋', blurb: 'Fly over the steaming summit' },
  { id: 'spire', name: 'Spire Rock', emoji: '🪨', blurb: 'Find the tall rock out at sea' },
  { id: 'arch', name: 'The Great Arch', emoji: '🌉', blurb: 'Fly through the rock arch' },
  { id: 'canyon', name: 'Red Canyon', emoji: '🏜️', blurb: 'Fly down inside the canyon' },
  { id: 'skyisles', name: 'Sky Islands', emoji: '🏝️', blurb: 'Visit the floating islands' },
  { id: 'carrier', name: 'Carrier Deck', emoji: '🚢', blurb: 'Land on the big ship' },
  { id: 'clouds', name: 'Sea of Clouds', emoji: '☁️', blurb: 'Climb above the clouds' },
  { id: 'space', name: 'Edge of Space', emoji: '🌌', blurb: 'Fly as high as you can' },
  { id: 'storm', name: 'Storm Chaser', emoji: '⛈️', blurb: 'Get close to a storm' },
  { id: 'rainbow', name: 'Over the Rainbow', emoji: '🌈', blurb: 'Fly through the rainbow' },
];

interface Storm { g: THREE.Group; ang: number; r: number; cloudMat: THREE.MeshLambertMaterial; curtain: THREE.ShaderMaterial; next: number; bolt: THREE.Mesh | null; boltT: number }
interface Isle { o: THREE.Object3D; p: THREE.Vector3; fallMat: THREE.ShaderMaterial; mist: THREE.Sprite[] }
interface Jet { o: THREE.Object3D; r: number; y: number; ang: number; dir: number; speed: number; trails: Ribbon[]; pushT: number }
interface Puff { s: THREE.Sprite; t: number; life: number; v: THREE.Vector3; s0: number; s1: number; a: number }

export class SkyExtras {
  group = new THREE.Group();
  /** 0..1 flash of lightning for the picture (main reads it) */
  flashReq = 0;
  private dens = new Float32Array(DN * DN);
  private deckU: Record<string, THREE.IUniform>;
  private deckTop: THREE.Mesh; private deckBot: THREE.Mesh;
  private th = 0.5;
  private rays: THREE.Mesh[] = [];
  private storms: Storm[] = [];
  private rainbow: THREE.Mesh;
  private rainbowMat: THREE.ShaderMaterial;
  private isles: Isle[] = [];
  private jets: Jet[] = [];
  private puffs: Puff[] = [];
  private puffT = 0;
  private puffMap = puffTex();
  private emberTop: THREE.Vector3;
  private emberGlow: THREE.Sprite;
  private arch: THREE.Object3D;
  private carrierP = new THREE.Vector3(-330, -2, 60);
  private t = 0;
  private night = 0;
  private sunDir = new THREE.Vector3(0, 1, 0);
  private boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#dff4ff').multiplyScalar(3), fog: false });

  constructor(scene: THREE.Scene, boxes: Box[], peak: THREE.Vector3, quality: 'low' | 'high') {
    scene.add(this.group);
    // ---------------- cloud deck: a density map shared by the shader and cloudAt()
    for (let j = 0; j < DN; j++) for (let i = 0; i < DN; i++) {
      // tileable: blend the noise with copies shifted by one tile
      const u = i / DN, v = j / DN, S = 7;
      const f = (a: number, b: number) => fbm(a * S + 11.3, b * S + 4.1, 5);
      const n = f(u, v) * (1 - u) * (1 - v) + f(u - 1, v) * u * (1 - v) + f(u, v - 1) * (1 - u) * v + f(u - 1, v - 1) * u * v;
      this.dens[j * DN + i] = n;
    }
    let lo = 1, hi = 0;
    for (const d of this.dens) { lo = Math.min(lo, d); hi = Math.max(hi, d); }
    for (let i = 0; i < this.dens.length; i++) this.dens[i] = (this.dens[i] - lo) / (hi - lo);
    const tex = new THREE.DataTexture(new Uint8Array(this.dens.length * 4).map((_, k) => Math.round(this.dens[k >> 2] * 255)), DN, DN, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.deckU = {
      dens: { value: tex }, th: { value: 0.5 }, lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, sunDir: { value: this.sunDir },
      fogC: { value: new THREE.Color() }, fogNear: { value: 300 }, fogFar: { value: 1600 }, time: { value: 0 }, halfW: { value: DECK_HALF }, top: { value: 1 },
    };
    const vs = `uniform sampler2D dens; uniform float th; uniform float halfW; uniform float top; uniform float time; varying vec3 vW; varying float vD;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vec2 uv = (w.xz + halfW) / (2.0 * halfW) + vec2(time * 0.0016, 0.0);
        float d = texture2D(dens, uv).r; vD = d;
        // the sea of clouds bulges up into soft domes; the underside stays flat
        w.y += top * max(0.0, d - th) * 70.0;
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const fs = `uniform sampler2D dens; uniform float th; uniform float halfW; uniform float top; uniform float time; uniform vec3 lit; uniform vec3 shade; uniform vec3 sunDir; uniform vec3 fogC; uniform float fogNear; uniform float fogFar; varying vec3 vW; varying float vD;
      void main(){
        vec2 uv = (vW.xz + halfW) / (2.0 * halfW) + vec2(time * 0.0016, 0.0);
        float d = texture2D(dens, uv).r;
        if (d < th) discard;
        float e = 1.0 / 256.0;
        float gx = texture2D(dens, uv + vec2(e, 0.0)).r - texture2D(dens, uv - vec2(e, 0.0)).r;
        float gz = texture2D(dens, uv + vec2(0.0, e)).r - texture2D(dens, uv - vec2(0.0, e)).r;
        vec3 n = normalize(vec3(-gx * 10.0, 1.0, -gz * 10.0));
        vec3 c;
        if (top > 0.5) {
          float l = dot(n, sunDir);
          c = l > 0.25 ? lit : mix(shade, lit, 0.45);
          c = mix(c, lit * 1.06, smoothstep(th + 0.25, th + 0.45, d) * 0.5);
        } else {
          // underside: grey, brighter towards the gaps
          c = mix(shade * 0.9, mix(shade, lit, 0.5), 1.0 - smoothstep(th, th + 0.2, d));
        }
        // comic ink edge round the gaps
        c *= 1.0 - (1.0 - smoothstep(th, th + 0.012, d)) * 0.35;
        float f = smoothstep(fogNear, fogFar * 1.6, length(vW - cameraPosition));
        gl_FragColor = vec4(mix(c, fogC, f * 0.85), 1.0);
      }`;
    const seg = quality === 'low' ? 110 : 170;
    const topG = new THREE.PlaneGeometry(DECK_HALF * 3.2, DECK_HALF * 3.2, seg, seg).rotateX(-Math.PI / 2);
    const topM = new THREE.ShaderMaterial({ uniforms: this.deckU, vertexShader: vs, fragmentShader: fs });
    this.deckTop = new THREE.Mesh(topG, topM); this.deckTop.position.y = DECK_Y; this.deckTop.frustumCulled = false;
    const botU = { ...this.deckU, top: { value: 0 } };
    const botM = new THREE.ShaderMaterial({ uniforms: botU, vertexShader: vs, fragmentShader: fs, side: THREE.BackSide });
    this.deckBot = new THREE.Mesh(new THREE.PlaneGeometry(DECK_HALF * 3.2, DECK_HALF * 3.2, 1, 1).rotateX(-Math.PI / 2), botM);
    this.deckBot.position.y = DECK_Y - 6; this.deckBot.frustumCulled = false;
    this.group.add(this.deckTop, this.deckBot);

    // ---------------- sunbeams through the biggest gaps
    const gaps: THREE.Vector2[] = [];
    const cands: { x: number; z: number; d: number }[] = [];
    for (let z = -720; z <= 720; z += 45) for (let x = -720; x <= 720; x += 45) {
      if (Math.hypot(x, z) > 760) continue;
      cands.push({ x, z, d: this.densAt(x, z) });
    }
    cands.sort((a, b) => a.d - b.d);
    for (const c of cands) {
      if (gaps.length >= 7) break;
      if (gaps.some((g) => Math.hypot(g.x - c.x, g.y - c.z) < 260)) continue;
      gaps.push(new THREE.Vector2(c.x, c.z));
    }
    for (const g of gaps) {
      const m = lightBeam(new THREE.Vector3(g.x, DECK_Y - 8, g.y), new THREE.Vector3(g.x, 0, g.y + 1), 20, 46, new THREE.Color('#fff1cf'), 1.6);
      this.rays.push(m); this.group.add(m);
    }

    // ---------------- storms far out at sea
    for (const [ang, r] of [[2.45, 720], [-0.9, 760]] as const) {
      const g = new THREE.Group();
      const cloudMat = new THREE.MeshLambertMaterial({ color: '#545c6c', emissive: new THREE.Color(0) });
      const lump = new THREE.IcosahedronGeometry(1, 1);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, rr = 25 + (i % 3) * 22;
        const m = new THREE.Mesh(lump, cloudMat);
        const s = 34 + ((i * 37) % 20);
        m.scale.set(s * 1.3, s * 0.8, s);
        m.position.set(Math.cos(a) * rr, 175 + ((i * 13) % 40), Math.sin(a) * rr);
        g.add(m);
      }
      const curtain = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float time; varying vec2 vUv;
          float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
          void main(){ float col = floor(vUv.x * 90.0); float s = fract(vUv.y * 5.0 + time * (1.6 + h(col)) + h(col + 3.0));
            float streak = smoothstep(0.0, 0.1, s) * smoothstep(0.55, 0.25, s);
            float a = (0.16 + 0.22 * streak) * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
            gl_FragColor = vec4(vec3(0.62, 0.68, 0.78), a); }`,
      });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(62, 80, 180, 28, 1, true).translate(0, 90, 0), curtain);
      g.add(cyl);
      this.group.add(g);
      this.storms.push({ g, ang, r, cloudMat, curtain, next: 2 + Math.random() * 4, bolt: null, boltT: 0 });
    }
    // ---------------- a rainbow beside the first storm, facing the islands
    this.rainbowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { k: { value: 1 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float k; varying vec3 vP;
        vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
        void main(){ float r = (length(vP.xy) - 200.0) / 44.0; if (r < 0.0 || r > 1.0) discard;
          vec3 c = hue(0.78 * (1.0 - r));
          float a = smoothstep(0.0, 0.15, r) * smoothstep(1.0, 0.85, r) * smoothstep(0.0, 60.0, vP.y) * 0.42 * k;
          gl_FragColor = vec4(c * a, 1.0); }`,
    });
    this.rainbow = new THREE.Mesh(new THREE.RingGeometry(200, 244, 72, 1, 0, Math.PI), this.rainbowMat);
    this.group.add(this.rainbow);

    // ---------------- floating sky islands (Blender) with waterfalls
    const isleDefs: [number, number, number, number][] = [[-190, 205, -210, 0.4], [240, 250, 130, 2.2], [-70, 185, 340, 4.1]];
    for (const [x, y, z, ry] of isleDefs) {
      const o = prop('sky_island'); o.position.set(x, y, z); o.rotation.y = ry; this.group.add(o);
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + ry, rr = 8 + (i * 7) % 16;
        const pm = prop('palm'); pm.position.set(x + Math.cos(a) * rr, y - 0.2, z + Math.sin(a) * rr); pm.rotation.y = a * 3; pm.scale.setScalar(1.1 + (i % 2) * 0.3);
        this.group.add(pm);
      }
      // collision: a flat top you can land and walk on, and the rock underneath
      boxes.push({ min: new THREE.Vector3(x - 24, y - 7, z - 24), max: new THREE.Vector3(x + 24, y, z + 24) });
      boxes.push({ min: new THREE.Vector3(x - 19, y - 30, z - 19), max: new THREE.Vector3(x + 19, y - 7, z + 19) });
      boxes.push({ min: new THREE.Vector3(x - 8, y - 62, z - 8), max: new THREE.Vector3(x + 8, y - 30, z + 8) });
      // waterfall pouring off the lip (local -z), curving out and turning to mist as it falls
      const fallMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; float f = 1.0 - uv.y; p.z -= f * f * 26.0 + f * 4.0; p.x *= 1.0 + f * 1.4; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
        fragmentShader: `uniform float time; varying vec2 vUv;
          float h(float x){ return fract(sin(x * 57.3) * 43758.5); }
          void main(){ float col = floor(vUv.x * 14.0); float s = fract(vUv.y * 6.0 + time * 1.4 + h(col));
            vec3 c = mix(vec3(0.55, 0.85, 1.0), vec3(1.0), smoothstep(0.6, 0.9, s));
            float a = (0.75 + 0.25 * s) * smoothstep(0.0, 0.55, vUv.y) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
            gl_FragColor = vec4(c, a); }`,
      });
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(9, 120, 1, 24).translate(0, -60, 0), fallMat);
      const lip = new THREE.Vector3(0, -0.6, -34.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      fall.position.set(x + lip.x, y + lip.y, z + lip.z); fall.rotation.y = ry;
      this.group.add(fall);
      // the stream across the top to the edge
      const stream = new THREE.Mesh(new THREE.PlaneGeometry(4, 22).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7fd6ff' }));
      const sp = new THREE.Vector3(0, 0.12, -24).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      stream.position.set(x + sp.x, y + sp.y, z + sp.z); stream.rotation.y = ry; this.group.add(stream);
      const mist: THREE.Sprite[] = [];
      const bottom = new THREE.Vector3(0, -95, -60).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, y, z));
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffMap, color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }));
        s.position.copy(bottom).add(new THREE.Vector3((i - 2) * 6, -i * 4, (i % 2) * 5)); s.scale.setScalar(26);
        this.group.add(s); mist.push(s);
      }
      this.isles.push({ o, p: new THREE.Vector3(x, y, z), fallMat, mist });
    }

    // ---------------- the Great Arch (Blender), standing in the sea west of home
    this.arch = prop('rock_arch'); this.arch.scale.setScalar(1.5); this.arch.position.set(-545, -8, -95); this.arch.rotation.y = 0.5;
    this.group.add(this.arch); this.arch.updateMatrixWorld(true);
    const archBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
      const b = new THREE.Box3();
      for (const xx of [x0, x1]) for (const yy of [y0, y1]) for (const zz of [z0, z1]) b.expandByPoint(new THREE.Vector3(xx, yy, zz).applyMatrix4(this.arch.matrixWorld));
      boxes.push({ min: b.min, max: b.max });
    };
    // local (unscaled) arch units: legs at x = +-26 (radius 12), span apex 38 +- 9
    archBox(-38, -16, -2, 18, -10, 10); archBox(16, 38, -2, 18, -10, 10);
    archBox(-14, 14, 29, 48, -8, 8);
    archBox(-30, -14, 18, 42, -8, 8); archBox(14, 30, 18, 42, -8, 8);

    // ---------------- aircraft carrier (Blender), anchored off the west shore: a deck you can land on
    const car = prop('carrier'); car.position.copy(this.carrierP); this.group.add(car);
    boxes.push({ min: new THREE.Vector3(this.carrierP.x - 14, -4, this.carrierP.z - 72), max: new THREE.Vector3(this.carrierP.x + 18, this.carrierP.y + 14, this.carrierP.z + 68) });
    boxes.push({ min: new THREE.Vector3(this.carrierP.x + 13, this.carrierP.y + 14, this.carrierP.z - 29), max: new THREE.Vector3(this.carrierP.x + 19, this.carrierP.y + 33, this.carrierP.z - 7) });

    // ---------------- airliners (Blender) high above, leaving contrails
    for (const [r, y, dir, ang] of [[640, 570, 1, 0], [560, 620, -1, 2.5]] as const) {
      const o = prop('airliner', { cast: false });
      this.group.add(o);
      const trails = [-7.5, 7.5].map(() => { const rb = new Ribbon(70, 2.6, new THREE.Color(0.55, 0.57, 0.6), 9); this.group.add(rb.mesh); return rb; });
      this.jets.push({ o, r, y, ang, dir, speed: 62, trails, pushT: 0 });
    }

    // ---------------- steam drifting up from Mount Ember, and a warm glow in the crater
    this.emberTop = peak.clone().add(new THREE.Vector3(0, 6, 0));
    this.emberGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffMap, color: new THREE.Color('#ff8a3a').multiplyScalar(2), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.emberGlow.position.copy(peak).add(new THREE.Vector3(0, 4, 0)); this.emberGlow.scale.setScalar(36);
    this.group.add(this.emberGlow);
  }

  /** cloud density 0..1 at a world x, z (same map as the shader) */
  densAt(x: number, z: number) {
    const u = (((x + DECK_HALF) / (2 * DECK_HALF) + this.t * 0.0016) % 1 + 1) % 1 * DN - 0.5, v = (((z + DECK_HALF) / (2 * DECK_HALF)) % 1 + 1) % 1 * DN - 0.5;
    const i0 = Math.floor(u), j0 = Math.floor(v), fu = u - i0, fv = v - j0;
    const at = (i: number, j: number) => this.dens[(((j % DN) + DN) % DN) * DN + (((i % DN) + DN) % DN)];
    return at(i0, j0) * (1 - fu) * (1 - fv) + at(i0 + 1, j0) * fu * (1 - fv) + at(i0, j0 + 1) * (1 - fu) * fv + at(i0 + 1, j0 + 1) * fu * fv;
  }

  /** 0..1 how deep in the cloud deck (or a storm cloud) a point is */
  cloudAt(p: THREE.Vector3) {
    let best = 0;
    if (p.y > DECK_Y - 12 && p.y < DECK_Y + 50) {
      const d = this.densAt(p.x, p.z);
      if (d > this.th) {
        const topY = DECK_Y + (d - this.th) * 70;
        const inside = p.y < topY + 3 ? Math.min(1, (topY + 3 - p.y) / 8, (p.y - (DECK_Y - 12)) / 6) : 0;
        best = Math.max(best, inside * Math.min(1, (d - this.th) / 0.06));
      }
    }
    for (const s of this.storms) {
      const dx = p.x - s.g.position.x, dz = p.z - s.g.position.z;
      const r = Math.hypot(dx, dz);
      if (r < 90 && p.y > 140 && p.y < 230) best = Math.max(best, Math.min(1, (90 - r) / 40) * 0.9);
    }
    return best;
  }

  setSky(p: SkyPreset, sunDir: THREE.Vector3) {
    this.sunDir.copy(sunDir);
    this.night = p.night || 0;
    (this.deckU.lit.value as THREE.Color).set(p.cloud); (this.deckU.shade.value as THREE.Color).set(p.cloudShade);
    (this.deckU.fogC.value as THREE.Color).set(p.fog); this.deckU.fogNear.value = p.fogNear; this.deckU.fogFar.value = p.fogFar;
    this.th = p.rain ? 0.3 : this.night ? 0.44 : 0.4;
    this.deckU.th.value = this.th;
    ((this.deckBot.material as THREE.ShaderMaterial).uniforms.th).value = this.th;
    // sunbeams on clear days only, slanted away from the sun
    const beams = !p.rain && !this.night && p.sunSize > 0;
    const dir = new THREE.Vector3(-sunDir.x * 0.55, -1, -sunDir.z * 0.55).normalize();
    for (const r of this.rays) {
      r.visible = beams;
      r.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      ((r.material as THREE.ShaderMaterial).uniforms.k).value = p.elev < 0.3 ? 1.1 : 1.6;
    }
    this.rainbow.visible = !p.rain && !this.night;
    this.rainbowMat.uniforms.k.value = p.elev < 0.12 ? 0.7 : 1;
    for (const s of this.storms) s.cloudMat.color.set(this.night ? '#3a4260' : p.rain ? '#5c6474' : '#7a8292');
    (this.emberGlow.material as THREE.SpriteMaterial).opacity = this.night ? 0.9 : 0.45;
  }

  private puff(p: THREE.Vector3, v: THREE.Vector3, life: number, s0: number, s1: number, a: number, color: string) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffMap, color, transparent: true, opacity: 0, depthWrite: false }));
    s.position.copy(p); s.scale.setScalar(s0);
    this.group.add(s);
    this.puffs.push({ s, t: 0, life, v, s0, s1, a });
  }

  update(dt: number, cam: THREE.Camera) {
    this.t += dt;
    const t = this.t;
    this.deckU.time.value = t;
    this.flashReq = Math.max(0, this.flashReq - dt * 3);
    // storms drift slowly round the edge of the map; now and then a lightning bolt
    for (const s of this.storms) {
      s.ang += dt * 0.004;
      s.g.position.set(Math.cos(s.ang) * s.r, 0, Math.sin(s.ang) * s.r);
      s.curtain.uniforms.time.value = t;
      s.next -= dt;
      if (s.bolt) {
        s.boltT -= dt;
        (s.bolt.material as THREE.MeshBasicMaterial).opacity = Math.max(0, s.boltT / 0.25);
        if (s.boltT <= 0) { s.bolt.removeFromParent(); s.bolt.geometry.dispose(); s.bolt = null; s.cloudMat.emissive.setRGB(0, 0, 0); }
      }
      if (s.next <= 0) {
        s.next = 3 + Math.random() * 6;
        const a = Math.random() * 6.28, rr = Math.random() * 45;
        const pts: THREE.Vector3[] = [];
        let x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        for (let i = 0; i <= 9; i++) { pts.push(new THREE.Vector3(x, 160 - i * 17.5, z)); x += (Math.random() - 0.5) * 16; z += (Math.random() - 0.5) * 16; }
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 40, 1.1, 4, false);
        s.bolt = new THREE.Mesh(geo, this.boltMat.clone()); (s.bolt.material as THREE.MeshBasicMaterial).transparent = true;
        s.g.add(s.bolt); s.boltT = 0.25;
        s.cloudMat.emissive.set('#9fb4ff').multiplyScalar(0.6);
        const dist = cam.position.distanceTo(s.g.position);
        const far = Math.min(1, dist / 1400);
        this.flashReq = Math.max(this.flashReq, 0.08 + (1 - far) * 0.3);
        setTimeout(() => sfx.thunder(far), Math.min(4000, dist / 0.34));
      }
    }
    // the rainbow stands between the first storm and home, facing the middle of the map
    const st = this.storms[0].g.position;
    this.rainbow.position.set(st.x * 0.72, -2, st.z * 0.72);
    this.rainbow.lookAt(0, -2, 0);
    // waterfalls flow, their mist breathes
    for (const is of this.isles) {
      is.fallMat.uniforms.time.value = t;
      is.mist.forEach((m, i) => { const k = 0.5 + 0.5 * Math.sin(t * 0.7 + i * 1.3); m.scale.setScalar(22 + k * 10); (m.material as THREE.SpriteMaterial).opacity = 0.3 + 0.15 * k; });
    }
    // airliners circle high up; contrails stream behind the engines
    for (const j of this.jets) {
      j.ang += j.dir * dt * j.speed / j.r;
      const x = Math.cos(j.ang) * j.r, z = Math.sin(j.ang) * j.r;
      const fx = -Math.sin(j.ang) * j.dir, fz = Math.cos(j.ang) * j.dir;
      j.o.position.set(x, j.y, z);
      j.o.rotation.set(0, Math.atan2(fx, fz), -j.dir * 0.12, 'YXZ');
      j.pushT -= dt;
      j.o.updateMatrixWorld(true);
      if (j.pushT <= 0) {
        j.pushT = 0.13;
        j.trails.forEach((rb, i) => rb.push(new THREE.Vector3(i ? 7.5 : -7.5, -1.8, -8).applyMatrix4(j.o.matrixWorld), t));
      }
      for (const rb of j.trails) rb.update(t, cam);
    }
    // steam off Mount Ember
    this.puffT -= dt;
    if (this.puffT <= 0) {
      this.puffT = 0.7;
      this.puff(this.emberTop.clone().add(new THREE.Vector3((Math.random() - 0.5) * 10, 0, (Math.random() - 0.5) * 10)), new THREE.Vector3(3 + Math.random() * 2, 7 + Math.random() * 3, 1), 12, 18, 70, this.night ? 0.35 : 0.55, this.night ? '#8a93b0' : '#f2efe8');
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]; p.t += dt;
      const u = p.t / p.life;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.s0 + (p.s1 - p.s0) * u);
      (p.s.material as THREE.SpriteMaterial).opacity = p.a * Math.min(1, u * 6) * (1 - u);
      if (u >= 1) { p.s.removeFromParent(); p.s.material.dispose(); this.puffs.splice(i, 1); }
    }
    (this.emberGlow.material as THREE.SpriteMaterial).opacity = (this.night ? 0.8 : 0.4) + Math.sin(t * 1.3) * 0.08;
  }

  /** the landmark the suit is at right now (for postcards), or null */
  landmarkAt(p: THREE.Vector3, landed: boolean, onRoof: boolean, extra: { city: THREE.Vector3; lighthouse: THREE.Vector3; peak: THREE.Vector3; inCanyon: boolean }): string | null {
    if (p.y > 820) return 'space';
    const d = this.densAt(p.x, p.z);
    if (p.y > DECK_Y + 30 && p.y < 700) return 'clouds';
    void d;
    if (Math.hypot(p.x - extra.city.x, p.z - extra.city.z) < 150 && p.y < 120) return 'harbour';
    if (p.distanceTo(extra.lighthouse) < 70) return 'lighthouse';
    if (Math.hypot(p.x - extra.peak.x, p.z - extra.peak.z) < 90 && p.y > extra.peak.y - 20) return 'ember';
    if (Math.hypot(p.x - 30, p.z + 560) < 100 && p.y < 160) return 'spire';
    if (extra.inCanyon) return 'canyon';
    if (this.isles.some((i) => i.p.distanceTo(p) < 75)) return 'skyisles';
    if (landed && onRoof && Math.abs(p.x - this.carrierP.x - 2) < 17 && Math.abs(p.z - this.carrierP.z) < 70) return 'carrier';
    // through the arch: inside the opening in the arch's own frame
    const loc = this.arch.worldToLocal(p.clone());
    if (Math.abs(loc.x) < 14 && loc.y > 0 && loc.y < 29 && Math.abs(loc.z) < 6) return 'arch';
    for (const s of this.storms) if (Math.hypot(p.x - s.g.position.x, p.z - s.g.position.z) < 160) return 'storm';
    if (this.rainbow.visible) {
      const l = this.rainbow.worldToLocal(p.clone());
      const r = Math.hypot(l.x, l.y);
      if (l.y > 0 && r > 196 && r < 248 && Math.abs(l.z) < 14) return 'rainbow';
    }
    return null;
  }

  dispose() { this.group.removeFromParent(); }
}
