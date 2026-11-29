import * as THREE from 'three';

// The GLBs are shipped quantized (tools/quantize.mjs: 14-bit positions, 8-bit normals) to keep the single
// HTML file small. This turns every mesh back into plain floats in its original node space, so the rest of
// the game sees the same models as the Blender export (origins, scales and all).
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, n: number) {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) {
    out[i * n] = a.getX(i); if (n > 1) out[i * n + 1] = a.getY(i); if (n > 2) out[i * n + 2] = a.getZ(i); if (n > 3) out[i * n + 3] = a.getW(i);
  }
  return new THREE.BufferAttribute(out, n);
}

export function dequantize(root: THREE.Object3D) {
  const m0 = new THREE.Matrix4(), d = new THREE.Matrix4();
  root.traverse((node) => {
    const u = node.userData as { t0?: number[]; r0?: number[]; s0?: number[] };
    if (!u.t0) return;
    node.updateMatrix();
    m0.compose(new THREE.Vector3().fromArray(u.t0), new THREE.Quaternion().fromArray(u.r0 || [0, 0, 0, 1]), new THREE.Vector3().fromArray(u.s0 || [1, 1, 1]));
    d.copy(m0).invert().multiply(node.matrix);
    node.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry.clone();
      for (const name of Object.keys(g.attributes)) {
        const a = g.attributes[name] as THREE.BufferAttribute;
        if (!(a.array instanceof Float32Array) || (a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || a.normalized) g.setAttribute(name, toFloat(a, a.itemSize));
      }
      if (o === node) g.applyMatrix4(d);
      else { o.updateMatrix(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(d, o.matrix)); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); }
      m.geometry = g;
    });
    m0.decompose(node.position, node.quaternion, node.scale);
    delete u.t0; delete u.r0; delete u.s0;
  });
}
