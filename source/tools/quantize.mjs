// OLD STEP, replaced 3 Dec 2026 by scripts/pack-models.sh (meshoptimizer: about half the size again).
// Shrinks the Blender GLBs for the single-file build: 14-bit positions, 8-bit normals (KHR_mesh_quantization).
// Each node keeps its original transform in extras (t0/r0/s0) and src/gltfq.ts turns the meshes back into
// floats at load time, so the game code sees exactly the same models as before.
//   needs @gltf-transform/core, /functions, /extensions (v4) next to this script
//   node quantize.mjs assets/models assets/models/q
import fs from 'fs';
import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, prune } from '@gltf-transform/functions';
const [srcDir, dstDir] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of fs.readdirSync(srcDir).filter((x) => x.endsWith('.glb'))) {
  const src = path.join(srcDir, f), dst = path.join(dstDir, f);
  if (fs.existsSync(dst) && fs.statSync(dst).mtimeMs > fs.statSync(src).mtimeMs) continue;
  const doc = await io.read(src);
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    n.setExtras({ ...n.getExtras(), t0: n.getTranslation(), r0: n.getRotation(), s0: n.getScale() });
  }
  await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
  await io.write(dst, doc);
  console.log(f, fs.statSync(src).size, '->', fs.statSync(dst).size);
}
