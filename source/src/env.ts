import * as THREE from 'three';

// Time of day + weather: sky dome with sun disc and glow, sun light with soft-edged shadows that
// follow the player, fog, and rain streaks.

export type SkyId = 'golden' | 'day' | 'sunset' | 'rain' | 'night';
export const SKIES: { id: SkyId; name: string; icon: string }[] = [
  { id: 'golden', name: 'Golden hour', icon: '🌅' },
  { id: 'day', name: 'Sunny day', icon: '☀️' },
  { id: 'sunset', name: 'Sunset', icon: '🌇' },
  { id: 'rain', name: 'Rain storm', icon: '🌧️' },
  { id: 'night', name: 'Starry night', icon: '🌙' },
];

export interface SkyPreset {
  top: string; mid: string; bot: string; sunCol: string; sunI: number; elev: number; azim: number;
  hemiSky: string; hemiGround: string; hemiI: number; fog: string; fogNear: number; fogFar: number;
  seaDeep: string; seaShallow: string; seaSky: string; glare: number; rain: number; cloud: string; cloudShade: string; sunSize: number;
  bloom: number; cloudCover: number;
  /** 1 = night: stars, a moon instead of the sun, lit windows */
  night?: number;
}

export const PRESET: Record<SkyId, SkyPreset> = {
  golden: {
    top: '#3d74cf', mid: '#ffc994', bot: '#ffe2bc', sunCol: '#ffd08f', sunI: 3.1, elev: 0.26, azim: 1.25,
    hemiSky: '#ffe3c4', hemiGround: '#55684a', hemiI: 1.05, fog: '#efc9a2', fogNear: 420, fogFar: 1700,
    seaDeep: '#174f86', seaShallow: '#46c9c4', seaSky: '#f6c89a', glare: 0.85, rain: 0, cloud: '#fff2e0', cloudShade: '#d2a99c', sunSize: 1, bloom: 0.75, cloudCover: 1,
  },
  day: {
    top: '#2f7fe0', mid: '#a6d6ff', bot: '#e2f4ff', sunCol: '#fff4dc', sunI: 2.6, elev: 0.95, azim: 0.9,
    hemiSky: '#dff1ff', hemiGround: '#5a7a52', hemiI: 1.35, fog: '#bfe2ff', fogNear: 380, fogFar: 1600,
    seaDeep: '#1683c4', seaShallow: '#4fe0d6', seaSky: '#bfe4ff', glare: 0.6, rain: 0, cloud: '#ffffff', cloudShade: '#aec4dc', sunSize: 0.8, bloom: 0.6, cloudCover: 1,
  },
  sunset: {
    top: '#28306e', mid: '#ff7d52', bot: '#ffb47a', sunCol: '#ff9c5c', sunI: 2.6, elev: 0.07, azim: 1.35,
    hemiSky: '#ffb08a', hemiGround: '#3d3f55', hemiI: 0.95, fog: '#e88a6a', fogNear: 260, fogFar: 1350,
    seaDeep: '#23386e', seaShallow: '#3b9aa8', seaSky: '#ff9a6a', glare: 1.25, rain: 0, cloud: '#ffd2b4', cloudShade: '#9a5f78', sunSize: 1.5, bloom: 0.9, cloudCover: 1,
  },
  rain: {
    top: '#4a5566', mid: '#8a96a6', bot: '#9aa5b3', sunCol: '#dfe6f0', sunI: 1.1, elev: 0.8, azim: 0.9,
    hemiSky: '#c3ccd8', hemiGround: '#4a5548', hemiI: 1.45, fog: '#8f9aa8', fogNear: 120, fogFar: 900,
    seaDeep: '#22465e', seaShallow: '#4a8c90', seaSky: '#9aa5b3', glare: 0, rain: 1, cloud: '#c8d0da', cloudShade: '#6d7888', sunSize: 0, bloom: 0.55, cloudCover: 1.6,
  },
  night: {
    top: '#070d26', mid: '#1b2a57', bot: '#27386a', sunCol: '#bcd2ff', sunI: 0.9, elev: 0.62, azim: 2.3,
    hemiSky: '#6d82c0', hemiGround: '#1c2438', hemiI: 0.95, fog: '#1b2850', fogNear: 320, fogFar: 1500,
    seaDeep: '#0b1d3d', seaShallow: '#1d5168', seaSky: '#304a86', glare: 0.15, rain: 0, cloud: '#7686b4', cloudShade: '#34406a', sunSize: 0.7, bloom: 0.85, cloudCover: 0.8, night: 1,
  },
};

/** Version 18: the realistic look uses natural daylight colours (clear blue sky, white sun, blue-grey haze) */
export const envLook = { real: true };
const REAL: Partial<Record<SkyId, Partial<SkyPreset>>> = {
  golden: { top: '#3f7fd0', mid: '#cfd9e0', bot: '#efe1cc', sunCol: '#ffe2b8', sunI: 3.3, hemiSky: '#dde8f2', hemiGround: '#5d6a46', hemiI: 1.7,
    fog: '#c9d2d6', fogNear: 120, fogFar: 1700, seaDeep: '#0f4a6e', seaShallow: '#2f8f8a', seaSky: '#b9cfe0', glare: 0.55, cloud: '#fffaf2', cloudShade: '#b8c0cc', bloom: 0.6 },
  day: { top: '#2f73d2', mid: '#9cc4e6', bot: '#dbe7ee', sunCol: '#fff6e8', sunI: 3.4, elev: 0.9, hemiSky: '#d8e7f5', hemiGround: '#5a6a42', hemiI: 1.75,
    fog: '#b8cddc', fogNear: 120, fogFar: 1700, seaDeep: '#0d4f73', seaShallow: '#2b9a92', seaSky: '#a9cbe6', glare: 0.45, cloud: '#ffffff', cloudShade: '#aab8c8', bloom: 0.5 },
};

export class Env {
  p: SkyPreset;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Mesh;
  sunDir = new THREE.Vector3();
  rain: THREE.LineSegments | null = null;
  private rainPos: Float32Array | null = null;
  private skyU: Record<string, THREE.IUniform>;
  private shadowSize: number;

  constructor(private scene: THREE.Scene, public id: SkyId, quality: 'low' | 'high') {
    const p = this.p = envLook.real ? { ...PRESET[id], ...(REAL[id] || {}) } : PRESET[id];
    this.sunDir.set(Math.cos(p.elev) * Math.sin(p.azim), Math.sin(p.elev), Math.cos(p.elev) * Math.cos(p.azim)).normalize();
    this.skyU = {
      top: { value: new THREE.Color(p.top) }, mid: { value: new THREE.Color(p.mid) }, bot: { value: new THREE.Color(p.bot) },
      sunDir: { value: this.sunDir }, sunCol: { value: new THREE.Color(p.sunCol) }, sunSize: { value: p.sunSize }, time: { value: 0 },
      night: { value: p.night || 0 }, space: { value: 0 }, real: { value: envLook.real ? 1 : 0 },
    };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunSize; uniform float night; uniform float space; uniform float time; uniform float real; varying vec3 vP;
        float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 d = normalize(vP);
          // high up the horizon dips below you, like looking down on a round world
          float y = d.y + space * 0.09;
          vec3 c = y > 0.0 ? mix(mid, top, pow(clamp(y * 1.5, 0.0, 1.0), 0.7)) : mix(mid, bot, clamp(-y * 4.0, 0.0, 1.0));
          // edge of space: the sky above goes deep navy to black, with a thin glowing band at the horizon
          vec3 spaceC = mix(vec3(0.05, 0.1, 0.28), vec3(0.0, 0.0, 0.03), clamp(y * 2.2, 0.0, 1.0));
          c = mix(c, spaceC, space * smoothstep(-0.02, 0.12, y));
          c += vec3(0.45, 0.75, 1.0) * space * exp(-abs(y) * 45.0) * 0.8;
          float sd = max(dot(d, sunDir), 0.0);
          float moon = night;
          // warm band around the sun along the horizon
          c = mix(c, sunCol, pow(sd, 6.0) * 0.45 * sunSize * (1.0 - clamp(y * 2.0, 0.0, 1.0)) * (1.0 - moon) * (1.0 - space));
          c += sunCol * pow(sd, 60.0) * 0.6 * sunSize * (1.0 - moon * 0.6);
          // stars: at night and up at the edge of space
          float st = max(night, space) * smoothstep(0.0, 0.25, y);
          if (st > 0.0) {
            vec3 g = floor(d * 220.0);
            float h = hash(g);
            float tw = 0.7 + 0.3 * sin(h * 80.0 + time * (1.0 + h * 3.0));
            vec3 f = fract(d * 220.0) - 0.5;
            float dotS = smoothstep(0.22, 0.0, length(f)) * step(0.985, h);
            c += vec3(1.0, 0.97, 0.9) * dotS * tw * st * 1.4;
          }
          // the sun (or the moon at night): a hard comic disc with a ring
          float disc = smoothstep(0.9988 - 0.0008 * sunSize, 0.9993 - 0.0008 * sunSize, sd);
          float ring = smoothstep(0.9965, 0.9970, sd) * (1.0 - smoothstep(0.9974, 0.9979, sd));
          vec3 discC = mix(vec3(1.0, 0.98, 0.9) * 3.0, vec3(0.92, 0.95, 1.0) * 1.8, moon);
          // moon craters: a few darker patches across the disc
          if (moon > 0.0) { vec3 q = (d - sunDir) * 900.0; discC *= 1.0 - 0.18 * smoothstep(0.3, 0.6, sin(q.x * 1.3) * sin(q.y * 1.7 + q.z)); }
          if (real > 0.5) {
            // realistic: a soft bright sun with a wide haze glow, a paler sky near the horizon, no comic ring
            c = mix(c, mix(c, vec3(0.86, 0.9, 0.93), 0.55), (1.0 - smoothstep(0.0, 0.25, abs(y))) * (1.0 - moon) * (1.0 - space));
            c += sunCol * (pow(sd, 8.0) * 0.25 + pow(sd, 300.0) * 1.2) * step(0.01, sunSize) * (1.0 - moon);
            c = mix(c, discC * 1.4, smoothstep(0.9994, 0.9997, sd) * step(0.01, sunSize));
          } else {
            c = mix(c, discC, disc * step(0.01, sunSize));
            c += sunCol * ring * 0.5 * step(0.01, sunSize) * (1.0 - moon);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    // realistic look: thickening blue-grey air with distance (aerial haze) instead of a flat fog band
    scene.fog = envLook.real && !p.night ? new THREE.FogExp2(p.fog, p.rain ? 0.0024 : 0.00115) : new THREE.Fog(p.fog, p.fogNear, p.fogFar);
    scene.background = new THREE.Color(p.fog);
    this.hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiI);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(p.sunCol, p.sunI);
    this.sun.castShadow = true;
    const S = this.shadowSize = quality === 'high' ? 70 : 50;
    this.sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 10; sc.far = 900;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);
    if (p.rain) this.makeRain(quality === 'high' ? 1800 : 900);
  }

  private makeRain(n: number) {
    const g = new THREE.BufferGeometry();
    this.rainPos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 120, y = Math.random() * 80 - 30, z = (Math.random() - 0.5) * 120;
      this.rainPos.set([x, y, z, x, y - 2.2, z], i * 6);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#dfe8f4', transparent: true, opacity: 0.45, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  private rainOff = new THREE.Vector3();
  /** 0..1 how far into the edge of space the camera is */
  get space() { return this.skyU.space.value as number; }
  update(dt: number, cam: THREE.Camera, focus: THREE.Vector3, vel?: THREE.Vector3) {
    this.sky.position.copy(cam.position);
    // climbing past ~500 m the sky turns to the edge of space
    const sp = Math.max(0, Math.min(1, (cam.position.y - 480) / 380));
    this.skyU.space.value = sp * sp * (3 - 2 * sp);
    this.skyU.time.value += dt;
    // shadow box follows the player; snapped to texels so edges don't crawl
    const S = this.shadowSize;
    const texel = (S * 2) / this.sun.shadow.mapSize.x;
    const f = focus;
    this.sun.target.position.set(Math.round(f.x / texel) * texel, Math.round(f.y / texel) * texel, Math.round(f.z / texel) * texel);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 450);
    this.sun.target.updateMatrixWorld();
    if (this.rain && this.rainPos) {
      const P = this.rainPos;
      const fall = 38 * dt;
      // drops fall and slant against the flight direction so they streak past
      const vx = (vel ? -vel.x * 0.04 : 0) + 3, vz = vel ? -vel.z * 0.04 : 0;
      const c = cam.position;
      for (let i = 0; i < P.length; i += 6) {
        P[i + 1] -= fall; P[i + 4] -= fall;
        P[i] += vx * dt; P[i + 3] = P[i] - vx * 0.06; P[i + 2] += vz * dt; P[i + 5] = P[i + 2] - vz * 0.06;
        // wrap around the camera
        let dx = P[i] - c.x, dz = P[i + 2] - c.z, dy = P[i + 1] - c.y;
        if (dx > 60) dx -= 120; else if (dx < -60) dx += 120;
        if (dz > 60) dz -= 120; else if (dz < -60) dz += 120;
        if (dy < -35) dy += 80; else if (dy > 45) dy -= 80;
        P[i] = c.x + dx; P[i + 2] = c.z + dz; P[i + 1] = c.y + dy;
        P[i + 3] = P[i] - vx * 0.06; P[i + 4] = P[i + 1] + 2.2; P[i + 5] = P[i + 2] - vz * 0.06;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
      void this.rainOff;
    }
  }

  dispose() {
    this.scene.remove(this.sky, this.hemi, this.sun, this.sun.target);
    if (this.rain) { this.scene.remove(this.rain); this.rain.geometry.dispose(); }
    this.sky.geometry.dispose();
  }
}
