"""Old stone ruins for the sentry nests (Version 18 realistic jungle, after Philip's reference clip).

An overgrown stepped platform with a stair, broken pillars (one fallen) and tumbled low walls, all cut from
irregular blocks so nothing looks machine-perfect. Original design. One mesh, one material; the game paints
it with the mossy granite photo (projected, so no UVs are needed).

    python tools/blender/ruins.py            # export assets/models/ruins.glb
    python tools/blender/ruins.py --render   # also render assets/renders/ruins.png
"""
import math
import os
import random
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import (BLEND_DIR, MODEL_DIR, RENDER_DIR, cyl, export_glb, join, reset_scene, save_blend, tbox)  # noqa: E402

reset_scene()
random.seed(18)
PI = math.pi

m = bpy.data.materials.new('RU_stone')
m.use_nodes = True
m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.32, 0.31, 0.28, 1)
m.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = 0.9
m.diffuse_color = (0.32, 0.31, 0.28, 1)

parts = []
n = [0]


def block(size, loc, rz=0.0, tilt=0.0):
    n[0] += 1
    j = lambda a: a * (0.92 + random.random() * 0.12)
    parts.append(tbox(f'k{n[0]}', (j(size[0]), j(size[1]), j(size[2])), loc, m,
                      top=(0.97, 0.97), bevel=min(size) * 0.12, segs=1, rot=(tilt * (random.random() - 0.5), tilt * (random.random() - 0.5), rz + (random.random() - 0.5) * 0.06)))


# stepped platform: three tiers built from slabs, a few missing at the corners
for tier, (half, h) in enumerate([(6.0, 0.7), (4.6, 0.65), (3.3, 0.6)]):
    z = sum(x[1] for x in [(6.0, 0.7), (4.6, 0.65), (3.3, 0.6)][:tier]) + h / 2
    step = 1.5
    k = int(half * 2 / step)
    for i in range(k):
        for jj in range(k):
            x = -half + step / 2 + i * step
            y = -half + step / 2 + jj * step
            edge = i in (0, k - 1) or jj in (0, k - 1)
            if edge and random.random() < 0.16:
                continue  # broken away
            sink = -0.12 * random.random() if edge else 0
            block((step * 0.98, step * 0.98, h), (x, y, z + sink), tilt=0.08 if edge else 0.02)

# a stair up the front (-Y is the game's forward after export)
for s in range(5):
    block((2.6, 0.7, 0.42), (0, -6.0 - 0.6 + s * 0.6 - 0.0, 0.21 + s * 0.4), tilt=0.03)

# broken pillars on the top tier, one fallen across the steps
for (x, y, hgt) in [(-2.3, -2.3, 3.6), (2.3, -2.3, 1.7), (-2.3, 2.3, 2.4), (2.3, 2.3, 4.2)]:
    base_z = 1.95
    drums = max(1, int(hgt / 0.9))
    for d in range(drums):
        n[0] += 1
        parts.append(cyl(f'p{n[0]}', 0.48, 0.46, 0.86, (x + (random.random() - 0.5) * 0.05, y, base_z + 0.45 + d * 0.9), m,
                         verts=10, rot=((random.random() - 0.5) * 0.04, (random.random() - 0.5) * 0.04, random.random()), bevel=0.0, smooth=False))
    block((1.2, 1.2, 0.3), (x, y, base_z + 0.15))
for d in range(3):
    n[0] += 1
    parts.append(cyl(f'f{n[0]}', 0.46, 0.46, 0.86, (4.4 + d * 0.88, -4.6 + d * 0.15, 0.55 + 0.05 * d), m,
                     verts=10, rot=(0, PI / 2, 0.15), bevel=0.0, smooth=False))

# tumbled low walls round the back and sides
for (x0, y0, ang, count) in [(-7.5, -3.5, PI / 2, 6), (7.6, 0.5, PI / 2, 5), (-3.5, 7.4, 0, 7)]:
    for c in range(count):
        dx, dy = math.cos(ang) * c * 1.15, math.sin(ang) * c * 1.15
        rows = random.choice([1, 2, 2, 3])
        for r in range(rows):
            block((1.1, 0.7, 0.55), (x0 + dx + (random.random() - 0.5) * 0.15, y0 + dy, 0.27 + r * 0.55), rz=ang, tilt=0.12)
# loose blocks lying about
for _ in range(9):
    a = random.random() * 2 * PI
    r = 7.5 + random.random() * 3
    block((0.9, 0.6, 0.5), (math.cos(a) * r, math.sin(a) * r, 0.2), rz=random.random() * PI, tilt=0.5)

ob = join('ruins', parts)
save_blend(os.path.join(BLEND_DIR, 'ruins.blend'))
export_glb(os.path.join(MODEL_DIR, 'ruins.glb'), [ob])
print('ruins triangles', sum(len(p.vertices) - 2 for p in ob.data.polygons))

if '--render' in sys.argv:
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = 24
    s.cycles.device = 'CPU'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5
    sun.rotation_euler = (0.8, 0.2, -0.6); s.collection.objects.link(sun)
    s.render.resolution_x, s.render.resolution_y = 800, 600
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    s.collection.objects.link(cam); s.camera = cam
    cam.location = (14, -16, 10)
    cam.rotation_euler = (Vector((0, 0, 1)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(RENDER_DIR, exist_ok=True)
    s.render.filepath = os.path.join(RENDER_DIR, 'ruins.png')
    bpy.ops.render.render(write_still=True)
