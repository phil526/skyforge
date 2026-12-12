"""Sentry drone for the Version 17 'Sentry Sweep': a hovering red robot that fires slow glowing bolts.

Robots only (nothing alive). Four ducted rotors, a red armour shell over a gunmetal core, one big red eye
and two little blaster pods under the chin. Parts the game animates are separate objects:
    sentry_body, sentry_eye (pulses), sentry_rotor0..3 (spin about their own up axis).

    python tools/blender/sentry.py            # export assets/models/sentry.glb
    python tools/blender/sentry.py --render   # also render assets/renders/sentry.png
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import (BLEND_DIR, MODEL_DIR, RENDER_DIR, cyl, ell, export_glb, join, mirror_x,  # noqa: E402
                       reset_scene, save_blend, tbox, torus)

reset_scene()
PI = math.pi


def smat(name, rgb, rough=0.45, metal=0.0, emit=0.0):
    m = bpy.data.materials.new('SN_' + name)
    m.use_nodes = True
    lin = [c ** 2.2 for c in rgb]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*lin, 1.0)
    return m


RED = smat('red', (0.78, 0.09, 0.07), 0.32, 0.35)
GUN = smat('gun', (0.2, 0.21, 0.24), 0.4, 0.8)
DARK = smat('dark', (0.06, 0.06, 0.07), 0.55, 0.3)
STEEL = smat('steel', (0.62, 0.64, 0.68), 0.28, 0.9)
EYE = smat('eye', (1.0, 0.16, 0.08), 0.15, 0.0, 6.0)
HAZ = smat('haz', (1.0, 0.72, 0.1), 0.4, 0.1)

parts = []

# ---- body: gunmetal core, red shell on top, fins, chin guns, belly light
body = [
    ell('core', (0.5, 0.56, 0.36), (0, 0, 0), GUN, segs=20, rings=12),
    ell('shell', (0.56, 0.62, 0.3), (0, 0.02, 0.08), RED, segs=20, rings=12, cut_below=0.02),
    tbox('ridge', (0.12, 0.9, 0.08), (0, 0.02, 0.36), RED, top=(0.6, 0.9), bevel=0.02),
    tbox('stripeL', (0.06, 0.7, 0.02), (0.2, 0.0, 0.34), HAZ, bevel=0.005, rot=(0, -0.45, 0)),
    cyl('eyeRing', 0.24, 0.27, 0.12, (0, -0.56, 0.02), DARK, verts=24, rot=(PI / 2, 0, 0)),
    cyl('eyeHood', 0.3, 0.3, 0.06, (0, -0.52, 0.16), RED, verts=24, rot=(PI / 2 - 0.5, 0, 0)),
    tbox('finL', (0.36, 0.22, 0.04), (0.5, 0.15, 0.1), RED, top=(0.5, 1), bevel=0.012, rot=(0, -0.35, 0)),
    cyl('gunL', 0.06, 0.06, 0.42, (0.22, -0.42, -0.24), STEEL, verts=12, rot=(PI / 2, 0, 0)),
    cyl('gunTipL', 0.08, 0.08, 0.08, (0.22, -0.64, -0.24), DARK, verts=12, rot=(PI / 2, 0, 0)),
    tbox('gunMountL', (0.12, 0.2, 0.12), (0.22, -0.26, -0.2), GUN, bevel=0.02),
    cyl('belly', 0.16, 0.1, 0.1, (0, 0, -0.36), DARK, verts=16),
    cyl('antenna', 0.015, 0.015, 0.4, (0.18, 0.3, 0.5), STEEL, verts=6, rot=(-0.3, 0, 0)),
    ell('antTip', (0.035, 0.035, 0.035), (0.18, 0.36, 0.69), EYE, segs=8, rings=6),
]
# the right-hand copies of the _L pieces
body += mirror_x([o for o in body if o.name.endswith('L')])
# rotor arms and ducts at the four corners
DUCTS = [(0.72, 0.5), (-0.72, 0.5), (0.72, -0.42), (-0.72, -0.42)]
for i, (x, y) in enumerate(DUCTS):
    a = math.atan2(y, x)
    ln = math.hypot(x, y) - 0.38
    body.append(tbox(f'arm{i}', (ln, 0.1, 0.06), (math.cos(a) * (0.38 + ln / 2), math.sin(a) * (0.38 + ln / 2), 0.02), GUN, bevel=0.015, rot=(0, 0, a)))
    body.append(torus(f'duct{i}', 0.3, 0.05, (x, y, 0.02), RED, maj=28, mn=8))
    body.append(cyl(f'hub{i}', 0.05, 0.05, 0.08, (x, y, 0.02), DARK, verts=10))
parts.append(join('sentry_body', body))

eye = ell('sentry_eye', (0.17, 0.08, 0.17), (0, -0.6, 0.02), EYE, segs=20, rings=10)
parts.append(join('sentry_eye', [eye]))

for i, (x, y) in enumerate(DUCTS):
    blades = [tbox(f'b{i}_{k}', (0.5, 0.07, 0.012), (0, 0, 0), STEEL, bevel=0.004, rot=(0.25, 0, k * PI / 2)) for k in range(2)]
    r = join(f'sentry_rotor{i}', blades)
    r.location = (x, y, 0.06)
    parts.append(r)

save_blend(os.path.join(BLEND_DIR, 'sentry.blend'))
export_glb(os.path.join(MODEL_DIR, 'sentry.glb'))
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts)
print('sentry parts', len(parts), 'triangles', tris)

if '--render' in sys.argv:
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = 24
    s.cycles.device = 'CPU'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5
    sun.rotation_euler = (0.8, 0.2, -0.6); s.collection.objects.link(sun)
    s.render.resolution_x, s.render.resolution_y = 700, 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    s.collection.objects.link(cam); s.camera = cam
    cam.location = (1.6, -2.4, 1.3)
    cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(RENDER_DIR, exist_ok=True)
    s.render.filepath = os.path.join(RENDER_DIR, 'sentry.png')
    bpy.ops.render.render(write_still=True)
