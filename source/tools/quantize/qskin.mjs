// Quantize the skinned Ronnie GLB (gltf-transform folds the position scale into the inverse bind matrices;
// walkin.ts reads the rest pose back through the skeleton). UVs dropped where nothing is textured.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, prune } from '@gltf-transform/functions';
const [src, dst] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const a = p.getAttribute('TEXCOORD_0');
  if (!p.getMaterial()?.getBaseColorTexture()) { if (a) p.setAttribute('TEXCOORD_0', null); }
  else if (a) { const u = a.getArray(); let lo = 9, hi = -9; for (let i = 0; i < u.length; i++) { lo = Math.min(lo, u[i]); hi = Math.max(hi, u[i]); u[i] = Math.min(1, Math.max(0, u[i])); } console.log('uv range', lo, hi); }
}
for (const m of doc.getRoot().listMaterials()) if (m.getBaseColorTexture()) { m.setBaseColorTexture(null); m.setExtras({ ...m.getExtras(), atlas: true }); }
for (const t of doc.getRoot().listTextures()) t.dispose();
await doc.transform(prune({ keepAttributes: true }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeWeight: 8 }));
await io.write(dst, doc);
console.log(src, fs.statSync(src).size, '->', fs.statSync(dst).size);
