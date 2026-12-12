import * as THREE from 'three';
import { worldToonGrad } from './props';
import { wsToonG } from './wsprops';
import { toonG } from './missions';
import { toonGradient, suitLook, suitRealU } from './suit';
import { fxSoft } from './fx';

// Version 17: the realistic look (default) or the comic look (a switch in the pause menu).
// The toon materials light through a 3-step ramp; in the realistic look the ramp turns smooth and filtered,
// so the same materials shade softly like ordinary lit surfaces. Ink outlines and halftone dots go too.

function setGrad(t: THREE.DataTexture, real: boolean) {
  const d = t.image.data as Uint8Array;
  if (!t.userData.comic) t.userData.comic = Array.from(d);
  const c = t.userData.comic as number[];
  // soft wrap lighting: dark side still lifted a little, full light towards the sun
  const ramp = [Math.round(c[0] * 0.62), Math.round((c[4] + 255) * 0.5 * 0.82), 255];
  for (let i = 0; i < 3; i++) { const v = real ? ramp[i] : c[i * 4]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  t.minFilter = t.magFilter = real ? THREE.LinearFilter : THREE.NearestFilter;
  t.needsUpdate = true;
}

export function applyLook(real: boolean, renderer: THREE.WebGLRenderer) {
  suitLook.real = real;
  suitRealU.value = real ? 1 : 0;
  fxSoft.value = real ? 1 : 0;
  realU.value = real ? 1 : 0;
  for (const t of [worldToonGrad, wsToonG, toonG, toonGradient()]) setGrad(t, real);
  renderer.shadowMap.type = real ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
}

// ---- surface detail for the realistic look: world-space grit/colour variation and a soft sun sheen on
// every plain toon material of the islands and city (the suit has its own shader and is left alone)
export const realU = { value: 1 };
const R_GLSL = `
uniform float uReal; varying vec3 vRWorld;
float rH3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rN(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rH3(i), rH3(i + vec3(1,0,0)), f.x), mix(rH3(i + vec3(0,1,0)), rH3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rH3(i + vec3(0,0,1)), rH3(i + vec3(1,0,1)), f.x), mix(rH3(i + vec3(0,1,1)), rH3(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
export function patchReal(m: THREE.Material) {
  if (m.userData.rp || !(m as THREE.MeshToonMaterial).isMeshToonMaterial || Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) return;
  m.userData.rp = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uReal = realU;
    sh.vertexShader = 'varying vec3 vRWorld;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 rpw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        rpw = instanceMatrix * rpw;
      #endif
      vRWorld = (modelMatrix * rpw).xyz;`);
    sh.fragmentShader = R_GLSL + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 rp = vRWorld;
          float v = (rN(rp * 0.31) - 0.5) * 0.26 + (rN(rp * 1.9) - 0.5) * 0.14 + (rN(rp * 8.5) - 0.5) * 0.09;
          diffuseColor.rgb *= 1.0 + v * uReal; }`)
      .replace('#include <opaque_fragment>', `
        #if NUM_DIR_LIGHTS > 0
        { vec3 rV = normalize(vViewPosition);
          vec3 rHv = normalize(directionalLights[0].direction + rV);
          float rs = pow(max(dot(normal, rHv), 0.0), 36.0) * 0.18;
          float rf = pow(1.0 - clamp(dot(normal, rV), 0.0, 1.0), 4.0) * 0.1;
          outgoingLight += (directionalLights[0].color * rs + vec3(0.55, 0.7, 0.9) * rf) * uReal; }
        #endif
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'rp1';
  m.needsUpdate = true;
}
export function patchScene(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) patchReal(m);
  });
}
