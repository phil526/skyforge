import * as THREE from 'three';
import { DISTRICTS } from './city';
import floorUrl from '../assets/tex/floor.jpg';
import rockUrl from '../assets/tex/rock.jpg';
import grassUrl from '../assets/tex/grass.jpg';
import aerialUrl from '../assets/tex/aerial.jpg';

// Version 18 realism: photo-textured ground for the realistic look (textures made in ChatGPT, made to tile).
// The terrain keeps its height colours (sand, grass, rock, snow, red canyon bands) as a base; the shader
// lays real detail over them: forest floor and grass on the green ground, mossy granite on slopes (projected
// from three sides so cliffs don't smear), sand grain on beaches. Far away it fades back to the base colour.

const loader = new THREE.TextureLoader();
function rep(url: string) {
  const t = loader.load(url);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
let texs: { floor: THREE.Texture; rock: THREE.Texture; grass: THREE.Texture; aerial: THREE.Texture } | null = null;
function T() { return texs || (texs = { floor: rep(floorUrl), rock: rep(rockUrl), grass: rep(grassUrl), aerial: rep(aerialUrl) }); }

const COMMON = `
uniform sampler2D tFloor; uniform sampler2D tRock; uniform sampler2D tGrass; uniform sampler2D tAerial; uniform vec3 uCity[8]; uniform vec3 uBase; uniform vec2 uPath[8];
varying vec3 vGW; varying vec3 vGN;
float gH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gH(i), gH(i+vec2(1,0)), f.x), mix(gH(i+vec2(0,1)), gH(i+vec2(1,1)), f.x), f.y); }
vec3 tri(sampler2D t, vec3 p, vec3 n, float s){
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return texture2D(t, p.zy * s).rgb * w.x + texture2D(t, p.xz * s).rgb * w.y + texture2D(t, p.xy * s).rgb * w.z;
}
`;
const VERT = (sh: THREE.WebGLProgramParametersWithUniforms) => {
  sh.vertexShader = 'varying vec3 vGW; varying vec3 vGN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
    vec4 gw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      gw = instanceMatrix * gw;
      vGN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
    #else
      vGN = normalize(mat3(modelMatrix) * objectNormal);
    #endif
    vGW = (modelMatrix * gw).xyz;`);
};

/** jungle: where the forest grows (matches Jungle.green): not the base, the city or the canyon */
export interface GroundOpts { baseYaw: number; canyon: THREE.Vector3; path: THREE.Vector3[] }
export function groundMaterial(o: GroundOpts) {
  const t = T();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tFloor = { value: t.floor }; sh.uniforms.tRock = { value: t.rock }; sh.uniforms.tGrass = { value: t.grass }; sh.uniforms.tAerial = { value: t.aerial };
    sh.uniforms.uCity = { value: Array.from({ length: 8 }, (_, i) => { const d = DISTRICTS[i]; return d ? new THREE.Vector3(d.x, d.z, d.r + 25) : new THREE.Vector3(1e5, 1e5, 0); }) };
    sh.uniforms.uBase = { value: new THREE.Vector3(o.baseYaw, o.canyon.x, o.canyon.z) };
    sh.uniforms.uPath = { value: o.path.slice(0, 8).map((p) => new THREE.Vector2(p.x, p.z)) };
    VERT(sh);
    sh.fragmentShader = COMMON + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 base = diffuseColor.rgb;
        // forest mask: jungle everywhere green except the base, the city and Red Canyon
        vec2 bl = vec2(vGW.x, vGW.z + 30.0);
        float cy = cos(-uBase.x), sy = sin(-uBase.x);
        vec2 br = vec2(bl.x * cy + bl.y * sy, -bl.x * sy + bl.y * cy);
        float inBase = step(abs(br.x), 56.0) * step(-38.0, br.y) * step(br.y, 130.0);
        float inCity = 0.0;
        for (int i = 0; i < 8; i++) inCity = max(inCity, step(length(vGW.xz - uCity[i].xy), uCity[i].z));
        float forest = (1.0 - inBase) * (1.0 - inCity) * step(215.0, length(vGW.xz - uBase.yz));
        vec3 n = normalize(vGN);
        float dist = length(vGW - cameraPosition);
        float big = gN(vGW.xz * 0.045) * 0.6 + gN(vGW.xz * 0.19) * 0.4;
        // green ground: grass and forest floor in patches; two scales so the tiling doesn't show
        vec3 fl = mix(texture2D(tFloor, vGW.xz * 0.21).rgb, texture2D(tFloor, vGW.xz * 0.061 + 0.37).rgb, 0.35);
        vec3 gr = mix(texture2D(tGrass, vGW.xz * 0.25).rgb, texture2D(tGrass, vGW.xz * 0.07 + 0.61).rgb, 0.35);
        gr *= vec3(0.74, 0.8, 0.62);
        // under the forest mostly leaf litter with mossy patches; out in the open mostly grass
        vec3 green = mix(gr, fl, max(smoothstep(0.35, 0.7, big), forest * (0.55 + 0.4 * smoothstep(0.3, 0.6, gN(vGW.xz * 0.11)))));
        // far away: the leafy colour of the canopy and fields
        vec3 farG = mix(gr, vec3(0.16, 0.27, 0.09), 0.4) * (0.85 + big * 0.3);
        // the forest seen from above: a canopy photo beyond the undergrowth ring (two scales, never tiles visibly)
        vec3 can = mix(texture2D(tAerial, vGW.xz * 0.016).rgb, texture2D(tAerial, vGW.xz * 0.0047 + 0.31).rgb, 0.4) * vec3(0.82, 0.88, 0.8);
        farG = mix(farG, can, forest * smoothstep(0.25, 0.45, big + 0.15));
        green = mix(green, farG, smoothstep(55.0, 110.0, dist));
        // rock: mossy granite projected from three sides, tinted by the base colour (red canyon bands stay red)
        vec3 rk = tri(tRock, vGW, n, 0.11);
        float lum = dot(base, vec3(0.333));
        vec3 tint = base / max(lum, 0.01);
        vec3 rock = rk * mix(vec3(1.0), tint * 0.85, clamp(length(tint - vec3(1.0)) * 1.2, 0.0, 1.0)) * (0.6 + lum * 0.6);
        // sand: fine grain from the floor photo, beach coloured
        float sg = dot(fl, vec3(0.333));
        vec3 sand = base * (0.75 + sg * 1.1);
        // pick by the base colour: green -> green ground, light warm -> sand, very light -> snow, rest -> rock
        float isGreen = smoothstep(0.08, 0.18, base.g - max(base.r, base.b) * 0.75);
        float isSand = smoothstep(0.7, 0.85, base.r) * smoothstep(0.72, 0.8, base.g) * smoothstep(0.5, 0.35, abs(base.b - 0.6)) * (1.0 - isGreen) * step(base.b, 0.75);
        float isSnow = smoothstep(0.9, 0.95, base.b);
        vec3 c = mix(rock, sand, isSand);
        c = mix(c, green, isGreen);
        c = mix(c, base * (0.92 + gN(vGW.xz * 0.5) * 0.12), isSnow);
        // steep ground always shows rock
        float steep = smoothstep(0.55, 0.75, 1.0 - n.y) * (1.0 - isSnow);
        c = mix(c, rk * (0.75 + lum * 0.35) * mix(vec3(1.0), tint * 0.9, step(0.3, length(tint - vec3(1.0)))), steep);
        // the jungle trail: bare trodden earth, edges broken up
        float pd = 1e5;
        for (int i = 0; i < 7; i++) {
          vec2 a = uPath[i], b = uPath[i + 1], ab = b - a;
          float t = clamp(dot(vGW.xz - a, ab) / dot(ab, ab), 0.0, 1.0);
          pd = min(pd, length(vGW.xz - a - ab * t));
        }
        float trail = 1.0 - smoothstep(1.1, 2.4, pd + (gN(vGW.xz * 0.9) - 0.5) * 1.4);
        vec3 dirt = mix(texture2D(tFloor, vGW.xz * 0.33).rgb, texture2D(tFloor, vGW.xz * 0.11 + 0.5).rgb, 0.4) * vec3(1.08, 1.0, 0.92);
        c = mix(c, dirt, trail * isGreen);
        diffuseColor.rgb = c;
        // sun flecks under the jungle canopy: most of the floor in leaf shade, bright dapples between
        float dn = gN(vGW.xz * 0.07) * 0.55 + gN(vGW.xz * 0.23 + 4.0) * 0.3 + gN(vGW.xz * 0.9) * 0.15;
        float canopy = forest * isGreen * (1.0 - steep) * (1.0 - trail * 0.6) * (1.0 - smoothstep(60.0, 140.0, dist));
        gDap = mix(1.0, mix(0.32, 1.0, smoothstep(0.52, 0.66, dn)), canopy);
      }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse *= gDap; reflectedLight.directSpecular *= gDap;
      reflectedLight.indirectDiffuse *= mix(1.0, 0.82, 1.0 - gDap);`).replace('void main() {', 'float gDap = 1.0;\nvoid main() {');
  };
  m.customProgramCacheKey = () => 'ground19';
  return m;
}

/** mossy rock for boulders (props with no UVs): projected granite photo, lit like real stone */
export function rockMaterial() {
  const t = T();
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tFloor = { value: t.floor }; sh.uniforms.tRock = { value: t.rock }; sh.uniforms.tGrass = { value: t.grass };
    VERT(sh);
    sh.fragmentShader = COMMON + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 n = normalize(vGN);
        vec3 rk = tri(tRock, vGW, n, 0.35);
        // moss on top faces
        float moss = smoothstep(0.55, 0.9, n.y) * smoothstep(0.35, 0.6, gN(vGW.xz * 0.8));
        diffuseColor.rgb = mix(rk, rk * vec3(0.55, 0.85, 0.35), moss * 0.7); }`);
  };
  m.customProgramCacheKey = () => 'rock18';
  return m;
}
