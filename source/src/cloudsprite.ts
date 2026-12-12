import * as THREE from 'three';
import cloudsUrl from '../assets/tex/clouds.webp';

// Realistic look: clouds drawn as camera-facing photo cloud puffs (a 2x2 atlas made in ChatGPT),
// lit from above and fading out as the camera flies into them.

let base: THREE.Texture | null = null;
export function cloudAtlas() {
  if (!base) {
    base = new THREE.TextureLoader().load(cloudsUrl);
    base.colorSpace = THREE.SRGBColorSpace;
    base.anisotropy = 2;
  }
  return base;
}

export interface CloudU {
  lit: { value: THREE.Color }; shade: { value: THREE.Color }; sunDir: { value: THREE.Vector3 };
  fogC: { value: THREE.Color }; fogNear: { value: number }; fogFar: { value: number };
}

/** n billboards; place them with setMatrixAt (translation = centre, x/y scale = width/height) */
export function cloudBillboards(n: number, u: CloudU, opts: { dark?: number; alpha?: number } = {}) {
  const g = new THREE.PlaneGeometry(1, 1);
  const cell = new Float32Array(n), rot = new Float32Array(n);
  for (let i = 0; i < n; i++) { cell[i] = i % 4; rot[i] = (((i * 7919) % 100) / 100 - 0.5) * 0.5; }
  g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1));
  g.setAttribute('aRot', new THREE.InstancedBufferAttribute(rot, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...u, map: { value: cloudAtlas() }, dark: { value: opts.dark ?? 0 }, k: { value: opts.alpha ?? 1 }, flash: { value: 0 } },
    vertexShader: `attribute float aCell; attribute float aRot; varying vec2 vUv; varying vec2 vQ; varying vec3 vW; varying float vFade;
      void main(){
        vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length((modelMatrix * instanceMatrix)[0].xyz), sy = length((modelMatrix * instanceMatrix)[1].xyz);
        vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float cs = cos(aRot), sn = sin(aRot);
        vec2 q = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs);
        vec3 w = c + R * q.x * sx + U * q.y * sy;
        vW = w; vQ = position.xy + 0.5;
        vUv = (uv * 0.5) + vec2(mod(aCell, 2.0) * 0.5, (1.0 - floor(aCell / 2.0)) * 0.5);
        float d = distance(c, cameraPosition);
        vFade = smoothstep(sx * 0.25, sx * 0.9, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 lit; uniform vec3 shade; uniform vec3 sunDir; uniform vec3 fogC; uniform float fogNear; uniform float fogFar; uniform float dark; uniform float k; uniform float flash;
      varying vec2 vUv; varying vec2 vQ; varying vec3 vW; varying float vFade;
      void main(){
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.01) discard;
        // the photo already has its own light and shade: tint it by the sky, darker underneath
        float lum = dot(t.rgb, vec3(0.3, 0.55, 0.15));
        vec3 c = mix(shade * 0.95, lit * 1.08, smoothstep(0.25, 0.95, lum * 0.8 + vQ.y * 0.35));
        vec3 V = normalize(cameraPosition - vW);
        c += lit * max(dot(-V, sunDir), 0.0) * (1.0 - t.a) * 0.5;
        c = mix(c, c * vec3(0.42, 0.45, 0.52), dark) + flash * vec3(0.6, 0.7, 0.9);
        float f = smoothstep(fogNear, fogFar * 1.25, length(vW - cameraPosition));
        gl_FragColor = vec4(mix(c, fogC, f * 0.8), t.a * vFade * k);
      }`,
  });
  const im = new THREE.InstancedMesh(g, mat, n);
  im.frustumCulled = false;
  return im;
}
