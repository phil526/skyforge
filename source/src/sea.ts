import * as THREE from 'three';
import { SkyPreset, envLook } from './env';

// Comic sea: rolling swell, toon-banded light, sun glints, turquoise shallows and foam lines
// along every beach (from a baked depth map), plus foam wakes behind boats and the suit.

const N_WAKE = 40;

export class Sea {
  mesh: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  private wakes: THREE.Vector4[] = [];
  private wi = 0;
  private cell: number;

  constructor(heightAt: (x: number, z: number) => number, half: number, quality: 'low' | 'high', zMax = half) {
    // depth map: 0 = land / beach, 1 = 20 m deep or more (covers x -half..half, z -half..zMax)
    const R = quality === 'high' ? 320 : 224, RZ = Math.round(R * (zMax + half) / (2 * half));
    const data = new Uint8Array(R * RZ);
    for (let j = 0; j < RZ; j++) for (let i = 0; i < R; i++) {
      const x = -half + (i + 0.5) / R * half * 2, z = -half + (j + 0.5) / RZ * (zMax + half);
      const h = heightAt(x, z);
      data[j * R + i] = Math.round(Math.max(0, Math.min(1, -h / 20)) * 255);
    }
    const depthTex = new THREE.DataTexture(data, R, RZ, THREE.RedFormat, THREE.UnsignedByteType);
    depthTex.minFilter = depthTex.magFilter = THREE.LinearFilter; depthTex.wrapS = depthTex.wrapT = THREE.ClampToEdgeWrapping;
    depthTex.needsUpdate = true;
    for (let i = 0; i < N_WAKE; i++) this.wakes.push(new THREE.Vector4(0, 0, 1, 0));
    this.u = {
      time: { value: 0 }, depthTex: { value: depthTex }, halfW: { value: half }, zMax: { value: zMax },
      deep: { value: new THREE.Color() }, shallow: { value: new THREE.Color() }, skyC: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() },
      fogC: { value: new THREE.Color() }, fogNear: { value: 300 }, fogFar: { value: 1500 },
      wakes: { value: this.wakes }, chop: { value: 1 }, real: { value: 1 }, skyTop: { value: new THREE.Color() },
    };
    const SEG = quality === 'high' ? 180 : 110;
    // a grid that is dense near the middle and stretches out to the horizon
    const HALF = 3200;
    const g = new THREE.PlaneGeometry(2, 2, SEG, SEG); g.rotateX(-Math.PI / 2);
    const gp = g.getAttribute('position') as THREE.BufferAttribute;
    const warp = (u: number) => HALF * u * (0.3 + 0.7 * u * u);
    for (let i = 0; i < gp.count; i++) { gp.setX(i, warp(gp.getX(i))); gp.setZ(i, warp(gp.getZ(i))); }
    this.cell = HALF * 0.3 * 2 / SEG;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `
        uniform float time; uniform float chop; varying vec3 vW; varying vec3 vN; varying float vCrest;
        vec3 wave(vec2 p, vec2 dir, float len, float amp, float spd, inout vec3 n) {
          float k = 6.2831 / len; float f = k * (dot(dir, p) - spd * time);
          n.x -= dir.x * k * amp * cos(f); n.z -= dir.y * k * amp * cos(f);
          return vec3(0.0, amp * sin(f), 0.0);
        }
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec3 n = vec3(0.0, 1.0, 0.0);
          float fade = 1.0 - smoothstep(500.0, 1100.0, length(w.xz - cameraPosition.xz));
          vec3 o = vec3(0.0);
          o += wave(w.xz, normalize(vec2(1.0, 0.35)), 70.0, 0.55 * chop, 6.0, n);
          o += wave(w.xz, normalize(vec2(-0.4, 1.0)), 44.0, 0.35 * chop, 5.0, n);
          o += wave(w.xz, normalize(vec2(0.8, -0.7)), 31.0, 0.2 * chop, 4.2, n);
          w.y += o.y * fade;
          vCrest = o.y / (1.1 * chop + 0.01);
          vW = w.xyz; vN = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(n), fade));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float time; uniform sampler2D depthTex; uniform float halfW; uniform float zMax; uniform vec3 deep; uniform vec3 shallow; uniform vec3 skyC;
        uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 fogC; uniform float fogNear; uniform float fogFar; uniform vec4 wakes[${N_WAKE}]; uniform float chop; uniform float real; uniform vec3 skyTop;
        varying vec3 vW; varying vec3 vN; varying float vCrest;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 uv = (vW.xz + halfW) / vec2(2.0 * halfW, zMax + halfW);
          float depth = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 1.0 : texture2D(depthTex, uv).r;
          float dist = length(vW - cameraPosition);
          // ripples
          vec2 rp = vW.xz * 0.18;
          float r1 = noise(rp + vec2(time * 0.6, time * 0.3)), r2 = noise(rp * 2.3 - vec2(time * 0.4, -time * 0.7));
          float near = 1.0 - smoothstep(60.0, 380.0, dist);
          vec3 n = normalize(vN + vec3(r1 - 0.5, 0.0, r2 - 0.5) * 0.35 * near);
          vec3 V = normalize(cameraPosition - vW);
          if (real > 0.5) {
            // realistic water: fine ripples, sky reflected by the angle you look at it, a soft sun path, clear shallows
            vec2 q = vW.xz;
            float e = 0.35;
            float a1 = noise(q * 0.35 + vec2(time * 0.35, time * 0.2)), a2 = noise(q * 0.35 + vec2(e, 0.0) + vec2(time * 0.35, time * 0.2)), a3 = noise(q * 0.35 + vec2(0.0, e) + vec2(time * 0.35, time * 0.2));
            float b1 = noise(q * 1.1 - vec2(time * 0.5, -time * 0.8)), b2 = noise(q * 1.1 + vec2(e, 0.0) - vec2(time * 0.5, -time * 0.8)), b3 = noise(q * 1.1 + vec2(0.0, e) - vec2(time * 0.5, -time * 0.8));
            float c1 = noise(q * 3.3 + vec2(time * 1.1, time * 0.6)), c2 = noise(q * 3.3 + vec2(e, 0.0) + vec2(time * 1.1, time * 0.6)), c3 = noise(q * 3.3 + vec2(0.0, e) + vec2(time * 1.1, time * 0.6));
            float nf = 1.0 - smoothstep(30.0, 600.0, dist);
            vec3 rn = vec3((a1 - a2) * 0.9 + (b1 - b2) * 0.5 + (c1 - c2) * 0.25 * nf, 0.0, (a1 - a3) * 0.9 + (b1 - b3) * 0.5 + (c1 - c3) * 0.25 * nf) * (0.45 + 0.4 * nf);
            vec3 n2 = normalize(vN + rn);
            float shoreD = smoothstep(0.0, 0.5, depth);
            vec3 body = mix(shallow * 1.1, deep, shoreD) * (0.55 + 0.45 * max(dot(n2, sunDir), 0.0));
            vec3 R = reflect(-V, n2);
            vec3 skyR = mix(skyC, skyTop, clamp(R.y * 1.6, 0.0, 1.0));
            float fr = 0.03 + 0.97 * pow(1.0 - max(dot(n2, V), 0.0), 5.0);
            vec3 col = mix(body, skyR, clamp(fr * 1.1, 0.0, 0.92));
            float sp = max(dot(R, sunDir), 0.0);
            col += sunCol * (pow(sp, 900.0) * 6.0 + pow(sp, 90.0) * 0.35);
            // soft lapping foam right at the beach and behind the suit
            float sh = 1.0 - smoothstep(0.0, 0.03, depth);
            float lap = smoothstep(0.6, 0.9, sin(depth * 160.0 - time * 1.6 + noise(vW.xz * 0.15) * 5.0)) * (1.0 - smoothstep(0.0, 0.06, depth));
            float fm = max(sh * 0.7, lap * 0.35) * step(0.0005, depth + 0.0006) * smoothstep(0.3, 0.7, noise(vW.xz * 0.7));
            for (int i = 0; i < ${N_WAKE}; i++) {
              vec4 w = wakes[i];
              if (w.w <= 0.0) continue;
              float d = length(vW.xz - w.xy) / w.z;
              fm = max(fm, w.w * 0.6 * (1.0 - smoothstep(0.4, 1.0, d)) * smoothstep(0.45, 0.75, noise(vW.xz * 1.3 + w.xy)));
            }
            col = mix(col, vec3(0.92, 0.95, 0.96), clamp(fm, 0.0, 1.0));
            float fogR = smoothstep(fogNear, fogFar, dist);
            gl_FragColor = vec4(mix(col, fogC, fogR), 1.0);
            return;
          }
          // colour: shallows to deep, light in two toon bands
          vec3 water = mix(shallow, deep, smoothstep(0.0, 0.55, depth));
          float ndl = dot(n, sunDir);
          water *= ndl > 0.35 ? 1.0 : 0.82;
          float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
          water = mix(water, skyC, clamp(fres * 0.9, 0.0, 0.8));
          // sun glints: hard comic sparkles
          vec3 H = normalize(sunDir + V);
          float spec = pow(max(dot(n, H), 0.0), 220.0);
          water += sunCol * smoothstep(0.25, 0.6, spec) * 0.9;
          water += sunCol * smoothstep(0.75, 1.0, max(dot(reflect(-V, n), sunDir), 0.0)) * 0.25;
          // twinkles: little stars of light that pop on and off across the water close by
          float tw = hash(floor(vW.xz * 0.45));
          float twk = step(0.993, tw) * pow(max(0.0, sin(time * (1.5 + tw * 4.0) + tw * 60.0)), 14.0);
          water += sunCol * twk * near * 1.6 * step(0.0, sunDir.y);
          // foam: beach lines that roll in, crests, wakes
          float shore = 1.0 - smoothstep(0.0, 0.09, depth);
          float bands = smoothstep(0.55, 0.75, sin(depth * 140.0 - time * 2.4 + noise(vW.xz * 0.08) * 4.0));
          float foam = shore * (depth < 0.018 ? 1.0 : bands) * step(0.0005, depth + 0.0006);
          foam = max(foam, smoothstep(0.8, 1.0, vCrest + (r1 - 0.5) * 0.4) * 0.5 * chop * near * step(0.55, r2));
          for (int i = 0; i < ${N_WAKE}; i++) {
            vec4 w = wakes[i];
            if (w.w <= 0.0) continue;
            float d = length(vW.xz - w.xy) / w.z;
            foam = max(foam, w.w * (1.0 - smoothstep(0.55, 1.0, d)) * step(0.35, noise(vW.xz * 0.9 + w.xy)) );
          }
          vec3 col = mix(water, vec3(1.0), clamp(foam, 0.0, 1.0) * 0.92);
          float fog = smoothstep(fogNear, fogFar, dist);
          gl_FragColor = vec4(mix(col, fogC, fog), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false;
  }

  setSky(p: SkyPreset, sunDir: THREE.Vector3) {
    const u = this.u;
    (u.deep.value as THREE.Color).set(p.seaDeep); (u.shallow.value as THREE.Color).set(p.seaShallow); (u.skyC.value as THREE.Color).set(p.seaSky);
    (u.sunCol.value as THREE.Color).set(p.sunCol).multiplyScalar(p.sunSize > 0 ? 1 : 0.3);
    (u.fogC.value as THREE.Color).set(p.fog); u.fogNear.value = p.fogNear; u.fogFar.value = p.fogFar;
    (u.sunDir.value as THREE.Vector3).copy(sunDir);
    u.chop.value = p.rain ? 1.6 : 1;
    u.real.value = envLook.real ? 1 : 0;
    (u.skyTop.value as THREE.Color).set(p.top);
  }

  /** Leave a patch of foam (x, z) of radius r. */
  wake(x: number, z: number, r: number, s = 1) {
    const w = this.wakes[this.wi]; this.wi = (this.wi + 1) % N_WAKE;
    w.set(x, z, r, s);
  }

  update(dt: number, camPos: THREE.Vector3) {
    this.u.time.value += dt;
    const c = this.cell;
    this.mesh.position.set(Math.round(camPos.x / c) * c, 0, Math.round(camPos.z / c) * c);
    for (const w of this.wakes) {
      if (w.w <= 0) continue;
      w.w -= dt * 0.35; w.z += dt * 1.6;
    }
  }
}
