import * as THREE from 'three';
import { dequantize } from './gltfq';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import glbB64 from '../assets/models/q/suit_parts.glb';
import jointsJson from '../assets/models/suit_joints.json';
import { Loadout, PAINTS, SlotId } from './parts';

// ------------------------------------------------------------------ asset library (parsed once)
type PieceMap = Map<string, { seg: string; node: THREE.Object3D }[]>; // key slot__option
let library: PieceMap | null = null;

function b64ToBuf(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export async function loadSuitLibrary(): Promise<void> {
  if (library) return;
  const gltf = await new GLTFLoader().parseAsync(b64ToBuf(glbB64 as unknown as string), '');
  dequantize(gltf.scene);
  const map: PieceMap = new Map();
  for (const child of [...gltf.scene.children]) {
    const [slot, option, seg] = child.name.split('__');
    if (!seg) continue;
    const key = slot + '__' + option;
    if (!map.has(key)) map.set(key, []);
    child.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) addOutlineNormals(m.geometry);
    });
    map.get(key)!.push({ seg, node: child });
  }
  library = map;
}

/** Smooth normals (welded by position) for the ink outline, so hard edges don't crack. */
function addOutlineNormals(g: THREE.BufferGeometry) {
  if (g.getAttribute('onormal')) return;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const acc = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = acc.get(k) || new THREE.Vector3();
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
    acc.set(k, v);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = acc.get(key(i))!.clone().normalize();
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  g.setAttribute('onormal', new THREE.BufferAttribute(out, 3));
}

// ------------------------------------------------------------------ materials
let gradientMap: THREE.DataTexture | null = null;
export function toonGradient() {
  if (gradientMap) return gradientMap;
  const d = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  gradientMap = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

const outlineVS = `
attribute vec3 onormal;
uniform float width;
void main(){
  vec3 p = position + onormal * width;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const outlineFS = `uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }`;

export interface SuitMats {
  primary: THREE.MeshToonMaterial; secondary: THREE.MeshToonMaterial; accent: THREE.MeshToonMaterial;
  dark: THREE.MeshToonMaterial; glow: THREE.MeshBasicMaterial; visor: THREE.MeshBasicMaterial; outline: THREE.ShaderMaterial;
}

/** Version 17: realistic look (smooth light, no ink outlines) or the comic look */
export const suitLook = { real: true };
/** 1 in the realistic look: painted-metal light on the armour instead of comic highlights */
export const suitRealU = { value: 1 };
/** shared clock for suit shaders (visor glint, flame flicker) */
export const suitTime = { value: 0 };
/** glow colours are pushed above 1.0 so the bloom pass makes them shine */
export const GLOW_HDR = 3.2;
const FLAME_HDR = 1.5;

/** Sky colours the suit reflects (set by the flight sky and the workshop). */
export const suitEnv = {
  top: { value: new THREE.Color('#7fb4f0') }, hor: { value: new THREE.Color('#f4efe6') }, gnd: { value: new THREE.Color('#5a5650') },
};
export function setSuitEnv(top: THREE.ColorRepresentation, hor: THREE.ColorRepresentation, gnd: THREE.ColorRepresentation) {
  suitEnv.top.value.set(top); suitEnv.hor.value.set(hor); suitEnv.gnd.value.set(gnd);
}

export type Finish = 'gloss' | 'chrome' | 'matte' | 'carbon';
export const FINISHES: { id: Finish; name: string }[] = [
  { id: 'gloss', name: 'Gloss' }, { id: 'chrome', name: 'Chrome' }, { id: 'matte', name: 'Matte' }, { id: 'carbon', name: 'Carbon' },
];
const FINISH_NUM: Record<Finish, number> = { gloss: 0, chrome: 1, matte: 2, carbon: 3 };

/** Per-suit shader inputs: finish, weathering, the energy pulse and the wash line. */
interface LookU {
  uFinish: { value: number }; uSoot: { value: number }; uWet: { value: number }; uCleanY: { value: number };
  uRootInv: { value: THREE.Matrix4 }; uGlowC: { value: THREE.Color }; uBoost: { value: number }; uDetail: { value: number };
}
function makeLook(): LookU {
  return {
    uFinish: { value: 0 }, uSoot: { value: 0 }, uWet: { value: 0 }, uCleanY: { value: 1e4 },
    uRootInv: { value: new THREE.Matrix4() }, uGlowC: { value: new THREE.Color('#40f2ff') }, uBoost: { value: 0 }, uDetail: { value: 1 },
  };
}

// small GLSL kit: hash noise, triplanar panel lines with bolts, carbon weave, sky reflection
const SUIT_GLSL = `
float sfH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sfN(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sfH(i), sfH(i + vec3(1,0,0)), f.x), mix(sfH(i + vec3(0,1,0)), sfH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sfH(i + vec3(0,0,1)), sfH(i + vec3(1,0,1)), f.x), mix(sfH(i + vec3(0,1,1)), sfH(i + vec3(1,1,1)), f.x), f.y), f.z); }
// x = groove, y = bolt head, z = bolt ring
vec3 sfGrid(vec2 uv, float seed){
  vec2 g = uv * vec2(6.5, 8.5);
  g.x += step(0.5, fract(floor(g.y) * 0.5)) * 0.5;
  vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
  vec2 fw = fwidth(g);
  vec2 d = 0.5 - abs(f);
  float wid = 0.022;
  float line = max(1.0 - smoothstep(wid, wid + fw.x * 1.2, d.x), 1.0 - smoothstep(wid, wid + fw.y * 1.2, d.y));
  vec2 bc = (abs(f) - vec2(0.39, 0.36)) / vec2(1.0, 1.31);
  float bd = length(bc);
  float on = step(0.55, sfH(vec3(cell, seed)));
  float fb = max(fw.x, fw.y);
  float head = on * (1.0 - smoothstep(0.028, 0.028 + fb, bd));
  float ring = on * (1.0 - smoothstep(0.045, 0.045 + fb, bd)) - head;
  float fade = 1.0 - smoothstep(0.12, 0.3, fb);
  return vec3(line, head, ring) * fade;
}
vec3 sfPanels(vec3 p, vec3 n){
  vec3 w = pow(abs(n), vec3(6.0)); w /= (w.x + w.y + w.z + 1e-4);
  return sfGrid(p.zy, 1.0) * w.x + sfGrid(p.xz, 2.0) * w.y + sfGrid(p.xy, 3.0) * w.z;
}
float sfWeave(vec3 p, vec3 n){
  vec3 w = pow(abs(n), vec3(6.0)); w /= (w.x + w.y + w.z + 1e-4);
  vec2 uv = (p.zy * w.x + p.xz * w.y + p.xy * w.z) * 55.0;
  vec2 c = floor(uv); vec2 f = fract(uv);
  float dir = mod(c.x + c.y, 2.0);
  float t = mix(f.x, f.y, dir);
  float fade = 1.0 - smoothstep(0.25, 0.6, max(fwidth(uv.x), fwidth(uv.y)));
  return mix(0.5, 0.25 + 0.75 * sin(t * 3.14159), fade);
}
vec3 sfSky(vec3 r, vec3 top, vec3 hor, vec3 gnd, float sharp){
  float y = r.y;
  vec3 up = mix(hor, top, smoothstep(0.0, mix(0.6, 0.25, sharp), y));
  vec3 dn = mix(hor * 0.7, gnd, smoothstep(0.0, mix(0.25, 0.04, sharp), -y));
  vec3 c = mix(dn, up, smoothstep(-0.01 - 0.05 * (1.0 - sharp), 0.01 + 0.05 * (1.0 - sharp), y));
  return c + vec3(0.6) * sharp * (1.0 - smoothstep(0.0, 0.03, abs(y - 0.02)));
}
`;

/**
 * Comic paint on the suit: toon colour plus, by kind (0 = armour plates, 1 = under-suit):
 * panel grooves and bolts, a finish (gloss / chrome / matte / carbon), a reflection of the sky,
 * energy lines pulsing out from the core, soot and rain, the paint sweep and the wash line.
 */
function shiny(m: THREE.MeshToonMaterial, gloss: number, sweepY: { value: number }, look: LookU, kind: number) {
  m.userData.prev = new THREE.Color();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGloss = { value: gloss };
    sh.uniforms.uSweepY = sweepY;
    sh.uniforms.uPrev = { value: m.userData.prev };
    sh.uniforms.uTime = suitTime;
    sh.uniforms.uSkyTop = suitEnv.top; sh.uniforms.uSkyHor = suitEnv.hor; sh.uniforms.uSkyGnd = suitEnv.gnd;
    sh.uniforms.uReal = suitRealU;
    Object.assign(sh.uniforms, look);
    sh.vertexShader = 'varying float vWY; varying vec3 vLP; varying vec3 vLN; varying vec3 vRP; uniform mat4 uRootInv;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 sfW = modelMatrix * vec4(transformed, 1.0); vWY = sfW.y; vRP = (uRootInv * sfW).xyz; vLP = transformed; vLN = objectNormal;`);
    sh.fragmentShader = `uniform float uGloss; uniform float uSweepY; uniform vec3 uPrev; uniform float uTime; uniform vec3 uSkyTop; uniform vec3 uSkyHor; uniform vec3 uSkyGnd;
      uniform float uFinish; uniform float uSoot; uniform float uWet; uniform float uCleanY; uniform vec3 uGlowC; uniform float uBoost; uniform float uDetail; uniform float uReal;
      varying float vWY; varying vec3 vLP; varying vec3 vLN; varying vec3 vRP;
      ${SUIT_GLSL}\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(uPrev, diffuseColor.rgb, step(uSweepY, vWY));
        float fChrome = step(0.5, uFinish) * step(uFinish, 1.5), fMatte = step(1.5, uFinish) * step(uFinish, 2.5), fCarbon = step(2.5, uFinish);
        vec3 pn = ${kind === 0 ? 'sfPanels(vLP, normalize(vLN)) * uDetail' : 'vec3(0.0)'};
        // carbon weave on the white and grey parts
        float wv = sfWeave(vLP, normalize(vLN));
        float carb = fCarbon * ${kind === 1 ? '1.0' : gloss < 0.8 ? '1.0' : '0.0'};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.075, 0.085) + diffuseColor.rgb * 0.06 + vec3(0.11) * wv, carb);
        diffuseColor.rgb *= 1.0 - 0.5 * pn.x;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), pn.y * 0.55);
        diffuseColor.rgb *= 1.0 - 0.45 * pn.z;
        // weathering: soot round the nozzles and feet, dust, washed off above the clean line
        float sn = sfN(vLP * 22.0) * 0.6 + sfN(vLP * 61.0) * 0.4;
        float sootMask = smoothstep(0.8, 0.15, vRP.y) * 1.2 + smoothstep(-0.08, -0.17, vRP.z) * step(0.95, vRP.y) * step(vRP.y, 1.65) * 0.8 + 0.22;
        float soot = clamp(uSoot * sootMask * smoothstep(0.25, 0.65, sn + uSoot * 0.25), 0.0, 1.0) * step(vWY, uCleanY);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.05, 0.05), soot * 0.85);
        diffuseColor.rgb *= 1.0 - 0.22 * uWet;
        diffuseColor.rgb *= 1.0 - 0.12 * fMatte * sfN(vLP * 140.0);
        if (uReal > 0.5) {
          // realistic: industrial paint. Toy-bright colours toned down, whites become pale grey enamel,
          // deeper panel seams, a film of dust low down and in the seams, faint streaky grime
          float lumR = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(vec3(lumR), diffuseColor.rgb, 0.78);
          diffuseColor.rgb = min(diffuseColor.rgb, vec3(0.62)) + max(diffuseColor.rgb - 0.62, 0.0) * 0.35;
          diffuseColor.rgb *= 1.0 - 0.35 * pn.x;
          float dn = sfN(vLP * 9.0) * 0.5 + sfN(vLP * 33.0) * 0.3 + sfN(vec3(vLP.x * 80.0, vLP.y * 12.0, vLP.z * 80.0)) * 0.2;
          float dust = clamp(smoothstep(0.7, 0.05, vRP.y) * 0.7 + pn.x * 0.6 + (dn - 0.5) * 0.5, 0.0, 1.0) * (1.0 - fChrome * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.18, 0.15), dust * 0.32);
        }`)
      .replace('#include <opaque_fragment>', `
      { float bd = abs(vWY - uSweepY); outgoingLight += vec3(1.6, 1.4, 1.1) * (1.0 - smoothstep(0.0, 0.035, bd)) + diffuseColor.rgb * 0.6 * (1.0 - smoothstep(0.0, 0.2, bd)) * step(vWY, uSweepY + 0.2); }
      { float cd = abs(vWY - uCleanY); outgoingLight += vec3(0.9, 1.6, 1.9) * (1.0 - smoothstep(0.0, 0.03, cd)) * step(uCleanY, 100.0); }
      #include <opaque_fragment>`).replace('#include <opaque_fragment>', `
      {
        vec3 Nv = normalize(normal); vec3 Vv = normalize(vViewPosition);
        float g = uGloss * (1.0 - fMatte * 0.85) * (1.0 - soot * 0.9) * (1.0 + uWet * 0.6) * mix(1.0, 0.7, carb);
        vec3 Lk = normalize(vec3(0.45, 0.8, 0.5));
        float sp = pow(max(dot(Nv, normalize(Lk + Vv)), 0.0), mix(70.0, 140.0, fChrome));
        outgoingLight += vec3(1.0) * smoothstep(0.5, 0.56, sp) * 0.75 * g * (1.0 - uReal);
        vec3 Rv = reflect(-Vv, Nv);
        if (uReal > 0.5) {
          // realistic: painted metal under a clear coat. The real sun's highlight (sharp coat + broad metal),
          // sky reflected by the viewing angle, edge wear and a little grime in the low parts.
          #if NUM_DIR_LIGHTS > 0
            vec3 Ls = directionalLights[0].direction; vec3 Lc = directionalLights[0].color;
          #else
            vec3 Ls = Lk; vec3 Lc = vec3(1.0);
          #endif
          vec3 Hs = normalize(Ls + Vv);
          float nh = max(dot(Nv, Hs), 0.0), nl = max(dot(Nv, Ls), 0.0);
          float coat = pow(nh, mix(220.0, 600.0, fChrome)) * mix(1.6, 3.5, fChrome) * (0.45 + 0.75 * sfN(vLP * 47.0));
          float broad = pow(nh, 24.0) * 0.12;
          outgoingLight += Lc * nl * (coat + broad * (1.0 + fChrome * 2.0)) * g * (1.0 - fMatte * 0.8);
          vec3 Rw2 = inverseTransformDirection(Rv, viewMatrix);
          float f0 = mix(0.04, 0.6, fChrome);
          float frs = f0 + (1.0 - f0) * pow(1.0 - max(dot(Nv, Vv), 0.0), 5.0);
          vec3 skyR = sfSky(Rw2, uSkyTop, uSkyHor, uSkyGnd, 0.0);
          outgoingLight = mix(outgoingLight, outgoingLight * (1.0 - frs * 0.5) + skyR * frs * 0.75, g * (1.0 - fMatte * 0.7) * (1.0 - fChrome));
          float wear = smoothstep(0.62, 0.8, sfN(vLP * 38.0) * 0.6 + sfN(vLP * 120.0) * 0.4) * (1.0 - fChrome);
          outgoingLight = mix(outgoingLight, outgoingLight * 0.55 + vec3(0.25, 0.26, 0.28) * nl, wear * 0.35 * ${kind === 0 ? '1.0' : '0.3'});
          outgoingLight *= 0.86 + 0.14 * smoothstep(0.2, 1.4, vRP.y);
        }
        vec3 Rw = inverseTransformDirection(Rv, viewMatrix);
        float fr = pow(1.0 - max(dot(Nv, Vv), 0.0), 3.0);
        vec3 sky = sfSky(Rw, uSkyTop, uSkyHor, uSkyGnd, fChrome);
        // chrome: dark tinted base with a sharp mirrored sky; others: a soft sheen of the sky
        float upR = smoothstep(-0.03, 0.06, Rw.y);
        vec3 chromeC = mix(diffuseColor.rgb * 0.16 + uSkyGnd * 0.12, diffuseColor.rgb * 1.2 + uSkyTop * 0.12 + vec3(0.35) * (1.0 - smoothstep(0.05, 0.35, Rw.y)), upR);
        // the room's reflections: hard light and dark bands that slide over the plates as the suit turns
        float streak = smoothstep(-0.2, 0.2, sin(Rw.x * 5.0 + Rw.y * 9.0 + Rw.z * 3.0));
        chromeC = mix(chromeC * 0.4, chromeC * 1.2, streak);
        chromeC += vec3(0.9) * (1.0 - smoothstep(0.0, 0.025, abs(Rw.y - 0.015)));
        outgoingLight = mix(outgoingLight, outgoingLight * 0.25 + chromeC, fChrome * (1.0 - soot * 0.8));
        float comic = 1.0 - uReal;
        outgoingLight += sky * diffuseColor.rgb * (0.12 + 0.4 * fr) * g * (1.0 - fChrome) * (1.0 - fMatte) * comic;
        float band = smoothstep(-0.05, 0.05, Rv.y) - smoothstep(0.18, 0.3, Rv.y);
        outgoingLight += (diffuseColor.rgb * band * 0.22 * g + vec3(0.12) * smoothstep(0.35, 0.6, Rv.y) * g) * comic;
        float rim = pow(1.0 - max(dot(Nv, Vv), 0.0), 3.0);
        outgoingLight += mix(vec3(0.55, 0.8, 1.0), uSkyHor, 0.4) * smoothstep(0.45, 0.6, rim) * 0.35 * g * comic;
        // rain: streaks running down the plates
        float col = floor(vLP.x * 45.0 + vLP.z * 31.0);
        float drip = smoothstep(0.9, 1.0, fract(vLP.y * 5.0 + uTime * (0.5 + sfH(vec3(col, 1.0, 2.0)) * 0.6) + sfH(vec3(col, 3.0, 4.0))));
        outgoingLight += vec3(0.55, 0.65, 0.75) * drip * step(0.6, sfH(vec3(col, 5.0, 6.0))) * uWet * (1.0 - fr);
        // energy: lines through the under-suit (and faintly the grooves) pulse out from the core
        float cd = length(vRP - vec3(0.0, 1.47, 0.15));
        float pulse = pow(0.5 + 0.5 * sin(uTime * 2.6 - cd * 9.0), 6.0);
        ${kind === 1 ? `
        vec3 an = abs(normalize(vLN));
        float ec = an.x > an.z ? vLP.z : vLP.x;
        float ef = fract(ec * 11.0 + 0.5);
        float el = (1.0 - smoothstep(0.035, 0.035 + fwidth(ec * 11.0) * 1.2, abs(ef - 0.5))) * step(an.y, 0.7) * uDetail;
        outgoingLight += uGlowC * el * (0.22 + 1.2 * pulse + uBoost * 0.9) * (1.0 - soot * 0.7);` : `
        outgoingLight += uGlowC * pn.x * pulse * pulse * 0.55 * (1.0 - soot);`}
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'shiny19_' + gloss + '_' + kind;
  return m;
}

/**
 * Living visor: glow-colour glass with the sky reflected in it, faint HUD scan lines and a blip,
 * a glint that sweeps across, and a flickering power-on.
 */
function visorMat(on: { value: number }) {
  const m = new THREE.MeshBasicMaterial({ color: '#40f2ff' });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = suitTime; sh.uniforms.uOn = on;
    sh.uniforms.uSkyTop = suitEnv.top; sh.uniforms.uSkyHor = suitEnv.hor; sh.uniforms.uSkyGnd = suitEnv.gnd;
    sh.vertexShader = 'varying vec3 vSP; varying vec3 vVN; varying vec3 vVP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSP = position; vVN = normalize(normalMatrix * normal); vVP = (modelViewMatrix * vec4(position, 1.0)).xyz;`);
    sh.fragmentShader = `uniform float uTime; uniform float uOn; uniform vec3 uSkyTop; uniform vec3 uSkyHor; uniform vec3 uSkyGnd;
      varying vec3 vSP; varying vec3 vVN; varying vec3 vVP;
      ${SUIT_GLSL}\n` + sh.fragmentShader.replace('#include <opaque_fragment>', `
      float sw = fract(uTime * 0.28) * 3.0 - 1.0;
      float b = 1.0 - smoothstep(0.0, 0.035, abs(vSP.x * 2.2 + (vSP.y - 1.75) * 3.0 - sw * 1.2));
      vec3 lit = outgoingLight * (0.75 + 0.25 * smoothstep(1.62, 1.8, vSP.y));
      // HUD: scan lines drifting up and a blip crossing the glass
      lit *= 0.9 + 0.1 * step(0.5, fract(vSP.y * 260.0 - uTime * 1.5));
      float blip = (1.0 - smoothstep(0.0, 0.006, abs(vSP.x - (fract(uTime * 0.35) * 0.24 - 0.12)))) * step(abs(vSP.y - 1.8), 0.012);
      lit += vec3(1.4) * blip;
      // the sky reflected in the glass
      vec3 Nv = normalize(vVN); vec3 Vv = normalize(-vVP);
      vec3 Rw = inverseTransformDirection(reflect(-Vv, Nv), viewMatrix);
      float fr = pow(1.0 - max(dot(Nv, Vv), 0.0), 2.0);
      lit = mix(lit, sfSky(Rw, uSkyTop, uSkyHor, uSkyGnd, 1.0) * 1.1, 0.18 + 0.4 * fr);
      lit += vec3(2.5) * b;
      // power-on: dark glass, a few flickers, then full glow
      float fl = uOn >= 1.0 ? 1.0 : step(0.35, sfH(vec3(floor(uTime * 24.0), 1.0, 7.0))) * uOn;
      outgoingLight = mix(outgoingLight * 0.08 + sfSky(Rw, uSkyTop, uSkyHor, uSkyGnd, 1.0) * 0.25, lit, fl);
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'visor15';
  return m;
}

function makeMats(sweepY: { value: number }, look: LookU, visorOn: { value: number }): SuitMats {
  const g = toonGradient();
  const toon = (c: string, gloss: number, kind = 0) => shiny(new THREE.MeshToonMaterial({ color: c, gradientMap: g }), gloss, sweepY, look, kind);
  return {
    primary: toon('#cc1a1a', 1), secondary: toon('#f0f0f2', 0.7), accent: toon('#ff8514', 1), dark: toon('#33363f', 0.45, 1),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(GLOW_HDR) }),
    visor: visorMat(visorOn),
    outline: new THREE.ShaderMaterial({ vertexShader: outlineVS, fragmentShader: outlineFS, side: THREE.BackSide, uniforms: { width: { value: 0.009 }, color: { value: new THREE.Color('#14161c') } } }),
  };
}

// ---- thruster flames: layered plasma with flicker, soft edges and shock diamonds when boosting
const flameVS = `varying float vA; varying float vF; varying vec3 vL;
  void main(){ vA = uv.y; vL = position; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`;
const flameFS = `uniform vec3 uCol; uniform float uTime; uniform float uCore; uniform float uHot; varying float vA; varying float vF; varying vec3 vL;
  void main(){
    float flick = 0.82 + 0.18 * sin(vA * 26.0 - uTime * 46.0 + vL.x * 40.0);
    // ragged, licking edges: the plume breaks up into tongues toward the tip
    float ang = atan(vL.x, vL.z);
    float turb = 0.7 + 0.3 * sin(vA * 38.0 - uTime * 55.0 + ang * 5.0) * sin(vA * 17.0 - uTime * 31.0 - ang * 3.0);
    float a = pow(1.0 - vA, 1.4) * smoothstep(0.05, 0.7, vF) * flick * mix(1.0, turb, smoothstep(0.15, 0.7, vA));
    // boost turns the plume hot white-blue, with bright bands (shock diamonds) running down it
    float band = uHot * 0.35 * pow(0.5 + 0.5 * sin(vA * 34.0 - uTime * 8.0), 6.0) * (1.0 - vA);
    vec3 col = mix(uCol, uCol * vec3(0.55, 0.5, 0.85), smoothstep(0.35, 1.0, vA));
    col = mix(col, vec3(1.6, 1.8, 2.4), uHot * 0.65 * (1.0 - vA * 0.5));
    vec3 c = mix(col, vec3(2.0, 2.0, 2.1), uCore * (1.0 - vA)) + vec3(band);
    a = min(1.0, a + band);
    gl_FragColor = vec4(c * a, a);
  }`;
function flameMaterial(core: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color('#40e8ff').multiplyScalar(FLAME_HDR) }, uTime: suitTime, uCore: { value: core }, uHot: { value: 0 } },
    vertexShader: flameVS, fragmentShader: flameFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

let haloTex: THREE.Texture | null = null;
function haloTexture() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  return haloTex;
}

// ------------------------------------------------------------------ decals (stickers projected onto the armour)
export type DecalKind = 'none' | 'number' | 'stars' | 'bolts' | 'stripes' | 'name';
export const DECALS: { id: DecalKind; name: string }[] = [
  { id: 'none', name: 'None' }, { id: 'number', name: 'Number' }, { id: 'stars', name: 'Stars' },
  { id: 'bolts', name: 'Bolts' }, { id: 'stripes', name: 'Stripes' }, { id: 'name', name: 'Name' },
];
type Pic = 'num' | 'star' | 'bolt' | 'stripe' | 'name';
interface DecalSpec { slot: SlotId; from: [number, number, number]; dir: [number, number, number]; w: number; h: number; pic: Pic; roll?: number; col: 'secondary' | 'accent' }
const SIDE = (x: number, y: number, slot: SlotId, w: number, h: number, pic: Pic, col: DecalSpec['col'], roll = 0, dy = -0.35): DecalSpec[] => [
  { slot, from: [x, y, 0], dir: [-1, dy, 0], w, h, pic, col, roll },
  { slot, from: [-x, y, 0], dir: [1, dy, 0], w, h, pic, col, roll },
];
const DECAL_SPECS: Record<DecalKind, DecalSpec[]> = {
  none: [],
  number: SIDE(0.75, 1.76, 'chest', 0.13, 0.13, 'num', 'secondary'),
  stars: [...SIDE(0.75, 1.76, 'chest', 0.1, 0.1, 'star', 'accent'), { slot: 'chest', from: [0.1, 1.5, 0.7], dir: [0, 0, -1], w: 0.075, h: 0.075, pic: 'star', col: 'accent' }],
  bolts: [...SIDE(0.75, 1.76, 'chest', 0.1, 0.11, 'bolt', 'accent'), { slot: 'legs', from: [0.12, 0.8, 0.7], dir: [0, 0, -1], w: 0.1, h: 0.14, pic: 'bolt', col: 'accent' }, { slot: 'legs', from: [-0.12, 0.8, 0.7], dir: [0, 0, -1], w: 0.1, h: 0.14, pic: 'bolt', col: 'accent' }],
  stripes: [{ slot: 'helmet', from: [0, 2.4, -0.02], dir: [0, -1, 0], w: 0.13, h: 0.42, pic: 'stripe', col: 'accent' }, { slot: 'legs', from: [0.12, 0.78, 0.7], dir: [0, 0, -1], w: 0.08, h: 0.36, pic: 'stripe', col: 'accent' }, { slot: 'legs', from: [-0.12, 0.78, 0.7], dir: [0, 0, -1], w: 0.08, h: 0.36, pic: 'stripe', col: 'accent' }],
  name: [...SIDE(0.75, 1.76, 'chest', 0.13, 0.13, 'num', 'secondary'), { slot: 'legs', from: [0.12, 0.82, 0.7], dir: [0, 0, -1], w: 0.15, h: 0.045, pic: 'name', col: 'secondary' }, { slot: 'legs', from: [-0.12, 0.82, 0.7], dir: [0, 0, -1], w: 0.15, h: 0.045, pic: 'name', col: 'secondary' }],
};
const decalTex = new Map<string, THREE.Texture>();
/** white artwork with a black comic outline; the material tints it */
function decalTexture(pic: Pic, label: string) {
  const key = pic + ':' + label;
  if (decalTex.has(key)) return decalTex.get(key)!;
  const wide = pic === 'name';
  const c = document.createElement('canvas'); c.width = wide ? 512 : 256; c.height = wide ? 154 : 256;
  const g = c.getContext('2d')!;
  g.lineJoin = 'round'; g.strokeStyle = '#111317'; g.fillStyle = '#ffffff';
  const W = c.width, H = c.height;
  const ink = (path: () => void, lw: number) => { g.beginPath(); path(); g.lineWidth = lw; g.stroke(); g.fill(); };
  if (pic === 'num' || pic === 'name') {
    const txt = pic === 'num' ? label : label.toUpperCase();
    g.font = `900 ${pic === 'num' ? (txt.length > 1 ? 150 : 200) : 118}px Impact, "Arial Black", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const sx = pic === 'name' ? Math.min(1, (W - 30) / g.measureText(txt).width) : 1;
    g.save(); g.translate(W / 2, H / 2 + 6); g.scale(sx, 1);
    g.lineWidth = pic === 'num' ? 26 : 20; g.strokeText(txt, 0, 0); g.fillText(txt, 0, 0); g.restore();
  } else if (pic === 'star') {
    ink(() => { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 46 : 112; g.lineTo(128 + Math.cos(a) * r, 136 + Math.sin(a) * r); } g.closePath(); }, 18);
  } else if (pic === 'bolt') {
    const pts = [[150, 14], [62, 140], [118, 140], [92, 242], [196, 104], [138, 104], [176, 14]];
    ink(() => { pts.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); }, 16);
  } else {
    // two racing stripes with a thin line between
    g.lineWidth = 12;
    for (const x of [44, 160]) { g.beginPath(); g.rect(x, 6, 52, 244); g.stroke(); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  decalTex.set(key, t);
  return t;
}

// ------------------------------------------------------------------ attach points (glTF coords, see suit_parts.py)
export const MUZZLE: Record<string, { joint: string; pos: THREE.Vector3 }> = {
  laser: { joint: 'forearm_R', pos: new THREE.Vector3(-0.405, 1.12, 0.34) },
  rockets: { joint: 'forearm_R', pos: new THREE.Vector3(-0.415, 1.12, 0.24) },
  missiles: { joint: 'torso', pos: new THREE.Vector3(-0.24, 1.73, 0.07) },
  plasma: { joint: 'torso', pos: new THREE.Vector3(-0.24, 1.73, 0.11) },
};
const PACK_NOZZLES: Record<string, THREE.Vector3[]> = {
  twinjets: [new THREE.Vector3(0.09, 1.16, -0.22), new THREE.Vector3(-0.09, 1.16, -0.22)],
  rocket: [new THREE.Vector3(0, 1.13, -0.25)],
  wings: [],
};

type Joints = Record<string, THREE.Object3D>;
interface Euler3 { x?: number; y?: number; z?: number }
export type Pose = Record<string, Euler3>;

export const POSES: Record<string, Pose> = {
  stand: {
    upperarm_L: { z: 0.12 }, upperarm_R: { z: -0.12 }, forearm_L: { x: -0.12 }, forearm_R: { x: -0.12 },
    thigh_L: { z: 0.04 }, thigh_R: { z: -0.04 }, wing_L: { z: -0.5 }, wing_R: { z: 0.5 },
  },
  hero: {
    upperarm_L: { z: 0.35, x: 0.1 }, upperarm_R: { z: -0.35, x: 0.1 }, forearm_L: { x: -0.25 }, forearm_R: { x: -0.25 },
    thigh_L: { z: 0.12 }, thigh_R: { z: -0.12 }, shin_L: { z: -0.06 }, shin_R: { z: 0.06 }, foot_L: { z: -0.06 }, foot_R: { z: 0.06 },
    torso: { x: 0.04 }, head: { x: -0.06 }, wing_L: { z: -0.2 }, wing_R: { z: 0.2 },
  },
  hover: {
    upperarm_L: { z: 0.45, x: 0.15 }, upperarm_R: { z: -0.45, x: 0.15 }, forearm_L: { x: -0.35 }, forearm_R: { x: -0.35 },
    thigh_L: { x: -0.15, z: 0.08 }, thigh_R: { x: -0.05, z: -0.08 }, shin_L: { x: 0.35 }, shin_R: { x: 0.2 }, foot_L: { x: 0.2 }, foot_R: { x: 0.15 },
    wing_L: { z: 0.1 }, wing_R: { z: -0.1 },
  },
  // body is pitched forward ~80 degrees by the flight code; this is relative to the body
  fly: {
    upperarm_L: { z: 0.22, x: 0.25 }, upperarm_R: { z: -0.22, x: 0.25 }, forearm_L: { x: -0.1 }, forearm_R: { x: -0.1 },
    thigh_L: { z: 0.05, x: 0.05 }, thigh_R: { z: -0.05, x: 0.05 }, shin_L: { x: 0.18 }, shin_R: { x: 0.12 }, foot_L: { x: 0.5 }, foot_R: { x: 0.5 },
    head: { x: -0.9 }, wing_L: { z: 0.25 }, wing_R: { z: -0.25 },
  },
  crouch: {
    thigh_L: { x: -1.0, z: 0.14 }, thigh_R: { x: -1.0, z: -0.14 }, shin_L: { x: 1.55 }, shin_R: { x: 1.55 }, foot_L: { x: -0.55 }, foot_R: { x: -0.55 },
    torso: { x: 0.45 }, head: { x: -0.35 }, upperarm_L: { x: -0.2, z: 0.5 }, upperarm_R: { x: -0.2, z: -0.5 }, forearm_L: { x: -1.0 }, forearm_R: { x: -1.0 },
    wing_L: { z: 0.1 }, wing_R: { z: -0.1 },
  },
  aim: {
    upperarm_L: { z: 0.2 }, forearm_L: { x: -0.4 }, upperarm_R: { x: -1.5, z: 0.05 }, forearm_R: { x: 0 }, head: { y: -0.15 },
    thigh_L: { z: 0.1, x: -0.12 }, thigh_R: { z: -0.1, x: 0.12 }, wing_L: { z: -0.5 }, wing_R: { z: 0.5 },
  },
  wings: {
    upperarm_L: { z: 0.5 }, upperarm_R: { z: -0.5 }, forearm_L: { x: -0.2 }, forearm_R: { x: -0.2 },
    thigh_L: { z: 0.1 }, thigh_R: { z: -0.1 }, wing_L: { z: 0.55 }, wing_R: { z: -0.55 }, head: { x: -0.1 },
  },
  punch: { // fly variant with the right arm forward (firing)
    upperarm_R: { x: -2.9, z: -0.05 }, forearm_R: { x: 0 },
  },
  aim2: { // standing: both arms straight out in front (firing the wrist blasters)
    upperarm_L: { x: -1.5, z: 0.12 }, forearm_L: { x: 0 }, upperarm_R: { x: -1.5, z: -0.12 }, forearm_R: { x: 0 },
  },
  punch2: { // both arms forward (firing the wrist blasters)
    upperarm_R: { x: -2.9, z: -0.12 }, forearm_R: { x: 0 }, upperarm_L: { x: -2.9, z: 0.12 }, forearm_L: { x: 0 },
  },
};

interface Anim { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; done?: () => void; out?: boolean; s0: number }

export class Suit {
  root = new THREE.Group();
  joints: Joints = {};
  /** world height of the paint-sweep line (far below = finished) */
  sweepY = { value: -1e4 };
  look = makeLook();
  visorOn = { value: 1 };
  mats = makeMats(this.sweepY, this.look, this.visorOn);
  current: Partial<Record<SlotId, string>> = {};
  private sweep: { t: number; dur: number; top: number; bot: number; id: string; glowSet: boolean } | null = null;
  /** when set, animated part changes are handed to it (the workshop's robot arms); return false to fly in */
  fitter: ((slot: SlotId, parts: THREE.Object3D[]) => boolean) | null = null;
  private parts = new Map<SlotId | 'base', THREE.Object3D[]>();
  private anims: Anim[] = [];
  private pose: Pose = POSES.stand;
  private poseBlend: Record<string, THREE.Euler> = {};
  flames: THREE.Group[] = [];
  private flameMat: THREE.ShaderMaterial;
  private flameCore: THREE.ShaderMaterial;
  private diamondMat: THREE.MeshBasicMaterial;
  outline = true;
  muzzleObj = new THREE.Object3D();
  onSnap: ((worldPos: THREE.Vector3, slot: SlotId) => void) | null = null;
  // Version 15 looks
  finish: Finish = 'gloss';
  decal: DecalKind = 'none';
  decalLabel = '1';
  /** soot from the thrusters (0..1) and rain on the armour (0..1) */
  soot = 0;
  wet = 0;
  private decalMeshes: THREE.Mesh[] = [];
  private decalMats: { m: THREE.MeshToonMaterial; col: DecalSpec['col'] }[] = [];
  private visorT = 1;
  private wash: { t: number; top: number; bot: number } | null = null;
  private gimbal = new THREE.Vector2();
  private gimbalGoal = new THREE.Vector2();
  private halos: THREE.Sprite[] = [];
  private glowHex = PAINTS.skyforge.glow;
  /** extra glow (charging the big laser etc.) */
  glowMul = 1;

  constructor() {
    const J = jointsJson as Record<string, { pos: number[]; parent: string | null }>;
    for (const name of Object.keys(J)) { const o = new THREE.Group(); o.name = name; this.joints[name] = o; }
    for (const [name, j] of Object.entries(J)) {
      const o = this.joints[name];
      const p = new THREE.Vector3().fromArray(j.pos);
      if (j.parent) { o.position.copy(p.sub(new THREE.Vector3().fromArray(J[j.parent].pos))); this.joints[j.parent].add(o); }
      else { o.position.copy(p); this.root.add(o); }
      this.poseBlend[name] = new THREE.Euler();
    }
    this.flameMat = flameMaterial(0.35);
    this.flameCore = flameMaterial(1);
    this.diamondMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    this.addBase();
  }

  /** world-space rest position of a joint */
  private restPos(joint: string) {
    return new THREE.Vector3().fromArray((jointsJson as any)[joint].pos);
  }

  private instance(node: THREE.Object3D, seg: string): THREE.Object3D {
    const c = node.clone(true);
    const pivot = this.restPos(seg);
    c.position.sub(pivot);
    const extra: THREE.Mesh[] = [];
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (Array.isArray(m.material) ? m.material[0] : m.material).name.replace('SF_', '');
      m.material = (this.mats as any)[name] || this.mats.primary;
      if (this.outline && name !== 'glow' && name !== 'visor') extra.push(m);
    });
    for (const m of extra) {
      const ol = new THREE.Mesh(m.geometry, this.mats.outline);
      ol.raycast = () => {};
      m.add(ol);
    }
    return c;
  }

  private addBase() {
    const lib = library!;
    const list: THREE.Object3D[] = [];
    for (const { seg, node } of lib.get('base__suit') || []) {
      const inst = this.instance(node, seg);
      this.joints[seg].add(inst); list.push(inst);
    }
    this.parts.set('base', list);
  }

  hideBase() { (this.parts.get('base') || []).forEach((o) => o.removeFromParent()); this.parts.set('base', []); }

  setPaint(id: string, fromSweep = false) {
    if (!fromSweep) { this.sweep = null; this.sweepY.value = -1e4; }
    const p = PAINTS[id] || PAINTS.skyforge;
    this.mats.primary.color.set(p.primary); this.mats.secondary.color.set(p.secondary);
    this.mats.accent.color.set(p.accent); this.mats.dark.color.set(p.dark);
    this.mats.glow.color.set(p.glow).multiplyScalar(GLOW_HDR); this.mats.visor.color.set(p.glow);
    (this.flameMat.uniforms.uCol.value as THREE.Color).set(p.glow).multiplyScalar(FLAME_HDR);
    (this.flameCore.uniforms.uCol.value as THREE.Color).set(p.glow).multiplyScalar(FLAME_HDR);
    this.look.uGlowC.value.set(p.glow).multiplyScalar(1.4);
    this.glowHex = p.glow;
    for (const h of this.halos) h.material.color.set(p.glow);
    this.tintDecals();
    this.current.paint = id;
  }

  private tintDecals() {
    const p = PAINTS[this.current.paint || 'skyforge'] || PAINTS.skyforge;
    for (const d of this.decalMats) {
      let c = d.col === 'accent' ? p.accent : p.secondary;
      // keep stickers readable: white on a white suit turns dark instead
      if (d.col === 'secondary' && new THREE.Color(p.secondary).getHSL({ h: 0, s: 0, l: 0 }).l > 0.8 && new THREE.Color(p.primary).getHSL({ h: 0, s: 0, l: 0 }).l > 0.8) c = p.dark;
      d.m.color.set(c);
    }
  }

  setFinish(f: Finish) { this.finish = f; this.look.uFinish.value = FINISH_NUM[f] ?? 0; }

  /** Stickers: projected onto the armour where the rays from the spec hit it. label = the Mark number or the name. */
  setDecal(kind: DecalKind, label = this.decalLabel, nameLabel = 'RONNIE') {
    this.decal = kind; this.decalLabel = label; this.nameLabel = nameLabel;
    this.rebuildDecals();
  }
  private nameLabel = 'RONNIE';

  private rebuildDecals() {
    for (const d of this.decalMeshes) { d.removeFromParent(); d.geometry.dispose(); }
    for (const d of this.decalMats) d.m.dispose();
    this.decalMeshes = []; this.decalMats = [];
    const specs = DECAL_SPECS[this.decal] || [];
    if (!specs.length) return;
    // project in the rest pose so the rays line up with the parts
    const saved = Object.values(this.joints).map((j) => j.rotation.clone());
    for (const j of Object.values(this.joints)) j.rotation.set(0, 0, 0);
    this.root.updateWorldMatrix(true, true);
    const rc = new THREE.Raycaster();
    const helper = new THREE.Object3D();
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    for (const sp of specs) {
      const targets: THREE.Mesh[] = [];
      for (const part of this.parts.get(sp.slot) || []) part.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material !== this.mats.outline && m.material !== this.mats.glow && m.material !== this.mats.visor) targets.push(m); });
      if (!targets.length) continue;
      const from = new THREE.Vector3(...sp.from).applyMatrix4(this.root.matrixWorld);
      const dir = new THREE.Vector3(...sp.dir).applyQuaternion(rootQ).normalize();
      rc.set(from, dir); rc.far = 2 * this.root.scale.x;
      const hit = rc.intersectObjects(targets, false)[0];
      if (!hit || !hit.face) continue;
      const mesh = hit.object as THREE.Mesh;
      const n = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
      // face the decal back along the ray (blend with the surface normal so it sits flat on the plate)
      const look = dir.clone().negate().lerp(n, 0.5).normalize();
      helper.position.copy(hit.point);
      helper.up.set(0, 1, 0).applyQuaternion(rootQ);
      if (Math.abs(look.dot(helper.up)) > 0.9) helper.up.set(0, 0, -1).applyQuaternion(rootQ);
      helper.lookAt(hit.point.clone().add(look));
      if (sp.roll) helper.rotateZ(sp.roll);
      const S = this.root.scale.x;
      // the left side reads back to front unless the artwork is mirrored for it
      const g = new DecalGeometry(mesh, hit.point, helper.rotation, new THREE.Vector3(sp.w * S, sp.h * S, 0.14 * S));
      if (!g.getAttribute('position') || g.getAttribute('position').count === 0) { g.dispose(); continue; }
      g.applyMatrix4(mesh.matrixWorld.clone().invert());
      const label = sp.pic === 'name' ? this.nameLabel : this.decalLabel;
      const m = new THREE.MeshToonMaterial({ map: decalTexture(sp.pic, label), gradientMap: toonGradient(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const dm = new THREE.Mesh(g, m); dm.raycast = () => {}; dm.renderOrder = 1;
      mesh.add(dm);
      this.decalMeshes.push(dm); this.decalMats.push({ m, col: sp.col });
    }
    Object.values(this.joints).forEach((j, i) => j.rotation.copy(saved[i]));
    this.root.updateWorldMatrix(true, true);
    this.tintDecals();
  }

  /** flicker the visor on, like the suit powering up */
  powerVisor() { this.visorT = 0; this.visorOn.value = 0; }

  /** wipe the soot off with a bright line running down the suit */
  washClean(dur = 1.6) {
    if (this.soot < 0.02) return;
    this.root.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(this.root);
    this.wash = { t: -0.0001, top: b.max.y + 0.05, bot: b.min.y - 0.05 };
    this.washDur = dur;
  }
  private washDur = 1.6;

  /** steer the thruster nozzles: x = pitch, y = turn (-1..1) */
  setGimbal(x: number, y: number) { this.gimbalGoal.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))); }


  /** Repaint with a colour line sweeping down the suit (dur seconds). */
  paintSweep(id: string, dur = 1.4) {
    const m = this.mats;
    for (const k of ['primary', 'secondary', 'accent', 'dark'] as const) (m[k].userData.prev as THREE.Color).copy(m[k].color);
    this.root.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(this.root);
    this.sweep = { t: 0, dur, top: b.max.y + 0.05, bot: b.min.y - 0.05, id, glowSet: false };
    const p = PAINTS[id] || PAINTS.skyforge;
    m.primary.color.set(p.primary); m.secondary.color.set(p.secondary); m.accent.color.set(p.accent); m.dark.color.set(p.dark);
    this.current.paint = id;
    this.sweepY.value = this.sweep.top;
  }
  get sweeping() { return this.sweep ? this.sweepY.value : null; }

  /** Swap a slot's option. animate = parts fly in and clunk on. */
  setPart(slot: SlotId, option: string, animate = false) {
    if (slot === 'paint') { if (animate) this.paintSweep(option); else this.setPaint(option); return; }
    if (this.current[slot] === option && this.parts.has(slot)) return;
    const old = this.parts.get(slot) || [];
    for (const o of old) {
      if (animate) this.anims.push({ obj: o, from: o.position.clone(), to: o.position.clone().add(new THREE.Vector3(0, -0.4, -0.3)), t: 0, dur: 0.18, out: true, s0: o.scale.x });
      else o.removeFromParent();
    }
    this.current[slot] = option;
    const list: THREE.Object3D[] = [];
    const entries = library!.get(slot + '__' + option) || [];
    const made: { inst: THREE.Object3D; seg: string; joint: THREE.Object3D }[] = [];
    entries.forEach(({ seg, node }) => {
      const joint = this.joints[seg];
      if (!joint) return;
      const inst = this.instance(node, seg);
      joint.add(inst);
      list.push(inst);
      made.push({ inst, seg, joint });
    });
    if (animate && !(made.length && this.fitter && this.fitter(slot, list))) {
      made.forEach(({ inst, seg, joint }, i) => {
        const to = inst.position.clone();
        // fly in from outside the body along the joint's direction, plus up
        const dir = this.restPos(seg).setY(0).multiplyScalar(2.2).add(new THREE.Vector3(0, 0.55, 0.35));
        const from = to.clone().add(dir.length() < 0.1 ? new THREE.Vector3(0, 0.6, 0.5) : dir);
        inst.position.copy(from);
        inst.scale.setScalar(1.2);
        this.anims.push({
          obj: inst, from, to, t: -i * 0.05, dur: 0.38, s0: 1.2,
          done: i === 0 ? () => { this.onSnap?.(joint.getWorldPosition(new THREE.Vector3()), slot); } : undefined,
        });
      });
    }
    this.parts.set(slot, list);
    if (this.decal !== 'none' && (DECAL_SPECS[this.decal] || []).some((d) => d.slot === slot)) {
      // wait for flying-in parts to land before projecting
      if (animate) setTimeout(() => { if (this.parts.get(slot) === list) this.rebuildDecals(); }, 900); else this.rebuildDecals();
    }
    if (slot === 'boots' || slot === 'pack') this.rebuildFlames();
    if (slot === 'weapon') this.placeMuzzle();
  }

  setLoadout(lo: Loadout, animate = false) {
    for (const k of Object.keys(lo) as SlotId[]) this.setPart(k, lo[k], animate);
  }

  private placeMuzzle() {
    const w = this.current.weapon || 'none';
    const m = MUZZLE[w];
    this.muzzleObj.removeFromParent();
    if (!m) return;
    this.joints[m.joint].add(this.muzzleObj);
    this.muzzleObj.position.copy(m.pos).sub(this.restPos(m.joint));
  }

  private makeFlame(len: number, rad: number) {
    const g = new THREE.Group();
    // outer plasma, inner white-hot core, a glowing nozzle and shock diamonds for boost
    const outer = new THREE.Mesh(new THREE.ConeGeometry(rad * 1.25, len * 1.1, 14, 1, true), this.flameMat);
    outer.rotation.x = Math.PI; outer.position.y = -len * 0.55;
    const mid = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.8, len * 0.8, 12, 1, true), this.flameMat);
    mid.rotation.x = Math.PI; mid.position.y = -len * 0.4;
    const core = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.42, len * 0.5, 10, 1, true), this.flameCore);
    core.rotation.x = Math.PI; core.position.y = -len * 0.25;
    const nozzle = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.75, 10, 6), this.mats.glow);
    g.add(outer, mid, core, nozzle);
    const dia = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(rad * (0.52 - i * 0.07), 8, 6), this.diamondMat);
      d.scale.set(1, 0.55, 1); d.position.y = -len * (0.18 + i * 0.15);
      d.userData.y0 = d.position.y; d.userData.i = i;
      dia.add(d);
    }
    dia.visible = false;
    g.add(dia);
    g.userData.dia = dia;
    // soft glow round the nozzle
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: this.mats.visor.color.clone(), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.userData.r = rad * 5;
    halo.position.y = -rad * 0.4;
    g.add(halo); this.halos.push(halo);
    g.userData.halo = halo;
    g.visible = false;
    return g;
  }

  private rebuildFlames() {
    for (const f of this.flames) f.removeFromParent();
    this.flames = []; this.halos = [];
    const boots = this.current.boots || 'hover';
    for (const side of ['L', 'R']) {
      const f = this.makeFlame(0.5, boots === 'jet' ? 0.07 : 0.055);
      const foot = this.joints['foot_' + side];
      foot.add(f);
      f.position.set(0, -0.13, boots === 'jet' ? 0 : 0.02);
      this.flames.push(f);
    }
    const pack = this.current.pack || 'twinjets';
    for (const p of PACK_NOZZLES[pack] || []) {
      const f = this.makeFlame(0.6, pack === 'rocket' ? 0.1 : 0.06);
      this.joints.torso.add(f);
      f.position.copy(p).sub(this.restPos('torso'));
      this.flames.push(f);
    }
  }

  /** thrust 0..1, boost adds length. */
  private hot = 0;
  setFlames(thrust: number, boost: boolean, t: number, dt = 1 / 60) {
    // the hot white-blue colour fades in and out rather than snapping
    this.hot += ((boost ? 1 : 0) - this.hot) * (1 - Math.exp(-dt * (boost ? 8 : 3)));
    this.flameMat.uniforms.uHot.value = this.hot; this.flameCore.uniforms.uHot.value = this.hot;
    const showDia = boost || thrust > 0.75;
    this.diamondMat.opacity = 0.5 + this.hot * 0.4;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = thrust > 0.02;
      const flick = 0.85 + Math.sin(t * 50 + i * 1.7) * 0.1 + Math.random() * 0.08;
      const L = (0.35 + thrust * 0.9 + (boost ? 1.2 : 0)) * flick;
      const fx = 1 + (boost ? 0.35 : 0);
      f.scale.set(fx, L, fx);
      const halo = f.userData.halo as THREE.Sprite;
      const hr = (halo.userData.r as number) * (0.7 + thrust * 0.5 + this.hot * 0.5) * flick;
      halo.scale.set(hr / fx, hr / L, 1);
      halo.material.opacity = 0.35 + 0.3 * thrust + 0.25 * this.hot;
      const dia = f.userData.dia as THREE.Object3D;
      dia.visible = showDia;
      if (showDia) for (const d of dia.children) {
        // each diamond pulses and drifts a little, so the chain shimmers
        const k = d.userData.i as number;
        const pulse = 0.75 + 0.35 * Math.sin(t * 38 - k * 1.3 + i);
        d.scale.set(pulse * (boost ? 1 : 0.7), 0.55 * pulse, pulse * (boost ? 1 : 0.7));
        d.position.y = (d.userData.y0 as number) * (1 + 0.04 * Math.sin(t * 21 + k));
        d.visible = boost || k < 3;
      }
    }
  }

  private poseRate = 8;
  /** rate = how fast the joints follow (higher for quick moves like walking) */
  setPose(name: string | Pose, rate = 8) { this.pose = typeof name === 'string' ? POSES[name] : name; this.poseRate = rate; }

  update(dt: number) {
    if (this.sweep) {
      const w = this.sweep;
      w.t += dt;
      const u = Math.min(1, w.t / w.dur);
      const e = u * u * (3 - 2 * u);
      this.sweepY.value = w.top + (w.bot - w.top) * e;
      if (!w.glowSet && u > 0.45) { w.glowSet = true; this.setPaint(w.id, true); }
      if (u >= 1) { this.sweep = null; this.sweepY.value = -1e4; }
    }
    this.mats.outline.visible = !suitLook.real;
    // pose blending
    const k = 1 - Math.exp(-dt * this.poseRate);
    for (const [name, j] of Object.entries(this.joints)) {
      const target = this.pose[name] || {};
      const e = this.poseBlend[name];
      e.x += ((target.x || 0) - e.x) * k; e.y += ((target.y || 0) - e.y) * k; e.z += ((target.z || 0) - e.z) * k;
      j.rotation.copy(e);
    }
    // nozzles swivel as you steer: the feet angle into the turn, the pack jets follow
    this.gimbal.lerp(this.gimbalGoal, 1 - Math.exp(-dt * 6));
    const gx = this.gimbal.x, gy = this.gimbal.y;
    if (Math.abs(gx) + Math.abs(gy) > 0.002) {
      for (const sd of ['L', 'R']) { const f = this.joints['foot_' + sd]; f.rotation.x += gx * 0.28; f.rotation.z += gy * 0.22; }
      for (const f of this.flames) if (f.parent === this.joints.torso) f.rotation.set(gx * 0.3, 0, gy * 0.3);
    }
    // shader inputs: where the suit is, soot and rain, boost surge, the core's heartbeat
    this.look.uRootInv.value.copy(this.root.matrixWorld).invert();
    this.look.uSoot.value = this.soot; this.look.uWet.value = this.wet; this.look.uBoost.value = this.hot;
    const beat = Math.pow(0.5 + 0.5 * Math.sin(suitTime.value * 2.6), 6);
    this.mats.glow.color.set(this.glowHex).multiplyScalar(GLOW_HDR * (0.85 + 0.35 * beat + 0.3 * this.hot) * this.glowMul);
    if (this.visorT < 1) { this.visorT = Math.min(1, this.visorT + dt / 0.9); this.visorOn.value = this.visorT; }
    if (this.wash) {
      const w = this.wash; w.t += dt;
      const u = Math.min(1, w.t / this.washDur), e = u * u * (3 - 2 * u);
      this.look.uCleanY.value = w.top + (w.bot - w.top) * e;
      if (u >= 1) { this.wash = null; this.soot = 0; this.look.uCleanY.value = 1e4; }
    }
    // part animations
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      a.t += dt;
      const u = Math.max(0, Math.min(1, a.t / a.dur));
      if (a.out) {
        a.obj.position.lerpVectors(a.from, a.to, u);
        a.obj.scale.setScalar(a.s0 * (1 - u));
        if (u >= 1) { a.obj.removeFromParent(); this.anims.splice(i, 1); }
        continue;
      }
      const c1 = 1.70158, c3 = c1 + 1;
      const e = u <= 0 ? 0 : 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); // ease out back
      a.obj.position.lerpVectors(a.from, a.to, e);
      a.obj.scale.setScalar(a.s0 + (1 - a.s0) * Math.min(1, u * 1.3));
      if (u >= 1) { a.obj.position.copy(a.to); a.obj.scale.setScalar(1); a.done?.(); this.anims.splice(i, 1); }
    }
  }

  get animating() { return this.anims.length > 0; }

  /** The fitted instances for a slot (each one is a child of its joint). */
  getParts(slot: SlotId): THREE.Object3D[] { return this.parts.get(slot) || []; }
  /** The joint a fitted instance hangs from. */
  segOf(inst: THREE.Object3D) { return inst.parent?.name || ''; }

  /** Hide everything except base (for the suit-up sequence). */
  stripAll() {
    for (const [slot, list] of this.parts) { if (slot === 'base') continue; list.forEach((o) => o.removeFromParent()); }
    for (const k of Object.keys(this.current)) if (k !== 'paint') delete (this.current as any)[k];
    for (const k of [...this.parts.keys()]) if (k !== 'base') this.parts.delete(k);
  }

  dispose() { this.root.removeFromParent(); }
}
