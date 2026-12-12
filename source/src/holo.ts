import * as THREE from 'three';

// Version 26: the hologram look for the training deck. A dark room drawn with glowing grid lines that
// pulse outwards in rings; used for the deck seen through the lair's glass wall and for the deck you
// fly in (the arena high above the islands).

const VS = /* glsl */`
  varying vec3 vW;
  varying vec3 vN;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FS = /* glsl */`
  uniform float uTime, uCell, uK, uBoot;
  uniform vec3 uCol, uBase, uCentre;
  varying vec3 vW;
  varying vec3 vN;
  float grid(vec2 p, float w) {
    vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
    return 1.0 - min(min(g.x, g.y) / w, 1.0);
  }
  void main() {
    vec3 n = abs(vN);
    vec2 uv = n.y > 0.5 ? vW.xz : n.x > 0.5 ? vW.zy : vW.xy;
    float fine = grid(uv / uCell, 1.0);
    float bold = grid(uv / (uCell * 4.0), 1.6);
    float d = length(vW - uCentre);
    float ring = smoothstep(0.0, 0.6, sin(d * 0.35 - uTime * 2.2)) * 0.5;
    // the boot-up sweep: lines switch on in a wave from the centre
    float on = step(d, uBoot * 90.0);
    float k = (fine * 0.35 + bold * (0.9 + ring)) * on * uK;
    vec3 c = uBase + uCol * k;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function holoGridMaterial(cell = 2, side: THREE.Side = THREE.BackSide) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uCell: { value: cell }, uK: { value: 1 }, uBoot: { value: 1 },
      uCol: { value: new THREE.Color(0.25, 1.6, 2.2) }, uBase: { value: new THREE.Color('#05101c') }, uCentre: { value: new THREE.Vector3() },
    },
    vertexShader: VS, fragmentShader: FS, side,
  });
}

/** a see-through hologram skin for drones and blocks: cyan fresnel glow with scan lines */
export function holoSkin(col = new THREE.Color(0.3, 1.5, 2.2)) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCol: { value: col } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); vY = w.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uCol;
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), vV)), 2.0);
        float scan = 0.6 + 0.4 * step(0.5, fract(vY * 6.0 - uTime * 3.0));
        gl_FragColor = vec4(uCol * (0.25 + f * 1.4) * scan, 0.35 + f * 0.6);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
