"""Ronnie, the young pilot, for the Version 17 walk-in start.

A 10-year-old in a red and white flight suit with orange stripes, dark boots and gloves, brown hair and
a cyan headset. Built on the suit's joint layout scaled down (K), so the game can pose him with the same
joint names and the same walk keys. Every piece is named  pilot__<joint>.

    python tools/blender/pilot.py            # build, save .blend, export assets/models/pilot.glb
    python tools/blender/pilot.py --render   # also render a preview to assets/renders/pilot.png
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
K = 0.74  # kid scale against the suit joints


def pmat(name, rgb, rough=0.6, metal=0.0, emit=0.0):
    m = bpy.data.materials.new('PL_' + name)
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


RED = pmat('suit', (0.78, 0.12, 0.10), 0.7)
WHITE = pmat('white', (0.92, 0.92, 0.9), 0.65)
ORANGE = pmat('accent', (1.0, 0.52, 0.08), 0.6)
SKIN = pmat('skin', (0.93, 0.72, 0.58), 0.55)
HAIR = pmat('hair', (0.34, 0.2, 0.11), 0.8)
BOOT = pmat('boot', (0.16, 0.17, 0.2), 0.5)
GLOVE = pmat('glove', (0.2, 0.21, 0.25), 0.55)
CYAN = pmat('glow', (0.25, 0.95, 1.0), 0.2, emit=2.0)
EYE = pmat('eye', (0.08, 0.06, 0.05), 0.2)
EYEW = pmat('eyewhite', (0.97, 0.97, 0.97), 0.3)


def kj(v):
    return Vector((v[0] * K, v[1] * K, v[2] * K))


J = {
    'pelvis': kj((0, 0, 1.0)), 'torso': kj((0, 0, 1.1)), 'head': kj((0, 0, 1.66)),
    'upperarm_L': kj((0.22, 0, 1.55)), 'forearm_L': kj((0.25, 0, 1.25)),
    'upperarm_R': kj((-0.22, 0, 1.55)), 'forearm_R': kj((-0.25, 0, 1.25)),
    'thigh_L': kj((0.1, 0, 0.98)), 'shin_L': kj((0.105, 0, 0.56)), 'foot_L': kj((0.11, 0, 0.13)),
    'thigh_R': kj((-0.1, 0, 0.98)), 'shin_R': kj((-0.105, 0, 0.56)), 'foot_R': kj((-0.11, 0, 0.13)),
}
pieces = []


def grow(objs, c, k):
    for o in objs:
        o.location = c + (o.location - c) * k
        o.scale = (o.scale[0] * k, o.scale[1] * k, o.scale[2] * k)
    return objs


def flat_y(o, k=0.72):
    o.scale = (o.scale[0], o.scale[1] * k, o.scale[2])
    return o


def piece(name, objs):
    pieces.append(join('pilot__' + name, objs))


def limb(name, a, b, r1, r2, m, verts=12):
    """A rounded tube from joint point a down to b."""
    a, b = Vector(a), Vector(b)
    c = (a + b) / 2
    d = a - b
    ang = math.atan2(d.x, d.z)
    return cyl(name, r2, r1, d.length, c, m, verts=verts, rot=(0, ang, 0))


# ---- pelvis: hips + belt
pv = J['pelvis']
piece('pelvis', [
    ell('hips', (0.15, 0.1, 0.1), pv + Vector((0, 0, -0.01)), RED, segs=16, rings=10),
    flat_y(torus('belt', 0.14, 0.016, pv + Vector((0, 0, 0.05)), BOOT, maj=20, mn=6), 0.7),
    tbox('buckle', (0.06, 0.02, 0.04), pv + Vector((0, -0.105, 0.05)), ORANGE, bevel=0.005),
])

# ---- torso: chest with white panels, orange stripe, zip, collar, cyan badge
t = J['torso']
piece('torso', [
    ell('chest', (0.15, 0.098, 0.2), t + Vector((0, 0, 0.19)), RED, segs=18, rings=12),
    ell('chestW', (0.147, 0.096, 0.055), t + Vector((0, -0.004, 0.29)), WHITE, segs=18, rings=8),
    flat_y(torus('stripe', 0.146, 0.009, t + Vector((0, 0, 0.215)), ORANGE, maj=24, mn=5), 0.66),
    tbox('zip', (0.01, 0.01, 0.22), t + Vector((0.03, -0.097, 0.17)), WHITE, bevel=0.002),
    cyl('badge', 0.024, 0.024, 0.01, t + Vector((-0.065, -0.094, 0.29)), CYAN, verts=6, rot=(PI / 2, 0, 0), smooth=False),
    torus('collar', 0.07, 0.022, t + Vector((0, 0, 0.4)), WHITE, maj=18, mn=6),
    ell('neck', (0.045, 0.045, 0.06), t + Vector((0, 0, 0.43)), SKIN, segs=12, rings=8),
    ell('shoulderL', (0.07, 0.07, 0.065), J['upperarm_L'] + Vector((-0.015, 0, 0.0)), RED, segs=12, rings=8),
    ell('shoulderR', (0.07, 0.07, 0.065), J['upperarm_R'] + Vector((0.015, 0, 0.0)), RED, segs=12, rings=8),
])

# ---- head: face, hair, ears, eyes, headset with cyan mic
h = J['head']
hc = h + Vector((0, 0, 0.11))
def top_half(o):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    # torus lies in local XY; after the X turn local +Y points up
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.01], context='VERTS')
    bm.to_mesh(o.data); bm.free()
    return o


headset = [
    top_half(torus('band', 0.113, 0.012, hc + Vector((0, 0.0, -0.01)), BOOT, rot=(PI / 2, 0, 0), maj=24, mn=6)),
    cyl('cupL', 0.042, 0.042, 0.03, hc + Vector((0.112, 0, -0.01)), BOOT, verts=14, rot=(0, PI / 2, 0)),
    cyl('cupR', 0.042, 0.042, 0.03, hc + Vector((-0.112, 0, -0.01)), BOOT, verts=14, rot=(0, PI / 2, 0)),
    cyl('ledL', 0.02, 0.02, 0.006, hc + Vector((0.128, 0, -0.01)), CYAN, verts=10, rot=(0, PI / 2, 0)),
    cyl('ledR', 0.02, 0.02, 0.006, hc + Vector((-0.128, 0, -0.01)), CYAN, verts=10, rot=(0, PI / 2, 0)),
    limb('mic', hc + Vector((0.112, -0.025, -0.035)), hc + Vector((0.075, -0.095, -0.07)), 0.005, 0.005, BOOT, verts=6),
    ell('micTip', (0.012, 0.012, 0.012), hc + Vector((0.072, -0.1, -0.072)), CYAN, segs=8, rings=6),
]
eyes = []
for s in (1, -1):
    eyes += [ell('eyeW', (0.022, 0.012, 0.016), hc + Vector((0.038 * s, -0.098, 0.0)), EYEW, segs=10, rings=8),
             ell('eye', (0.012, 0.008, 0.013), hc + Vector((0.038 * s, -0.108, 0.0)), EYE, segs=8, rings=6),
             tbox('brow', (0.034, 0.01, 0.008), hc + Vector((0.04 * s, -0.104, 0.03)), HAIR, bevel=0.003, rot=(0, -0.15 * s, 0))]
piece('head', grow([
    ell('face', (0.1, 0.105, 0.118), hc, SKIN, segs=20, rings=14),
    ell('nose', (0.012, 0.014, 0.018), hc + Vector((0, -0.108, -0.025)), SKIN, segs=8, rings=6),
    tbox('mouth', (0.03, 0.006, 0.005), hc + Vector((0, -0.1, -0.06)), pmat('mouth', (0.55, 0.25, 0.22), 0.5), bevel=0.002),
    ell('earL', (0.018, 0.03, 0.03), hc + Vector((0.098, 0.005, -0.005)), SKIN, segs=8, rings=6),
    ell('earR', (0.018, 0.03, 0.03), hc + Vector((-0.098, 0.005, -0.005)), SKIN, segs=8, rings=6),
    ell('hair', (0.106, 0.112, 0.085), hc + Vector((0, 0.012, 0.05)), HAIR, segs=18, rings=10, cut_below=-0.1),
    ell('fringe', (0.085, 0.05, 0.035), hc + Vector((0.01, -0.07, 0.075)), HAIR, segs=12, rings=6, rot=(0.3, 0, 0.1)),
    ell('back', (0.095, 0.06, 0.08), hc + Vector((0, 0.06, -0.01)), HAIR, segs=12, rings=8),
    *eyes, *headset,
], h, 1.22))


# ---- arms (left built, right mirrored): sleeve, white cuff, glove
def arm_l(side):
    ua, fa = J['upperarm_' + side], J['forearm_' + side]
    s = 1 if side == 'L' else -1
    hand = fa + Vector((0.02 * s, 0, -0.27 * K / 0.74 * 0.74))
    return ua, fa, hand


for side in ('L', 'R'):
    ua, fa, hand = arm_l(side)
    piece('upperarm_' + side, [
        limb('ua', ua, fa, 0.052, 0.045, RED),
        torus('stripe', 0.05, 0.008, (ua + fa) / 2, ORANGE, maj=14, mn=4),
    ])
    piece('forearm_' + side, [
        limb('fa', fa, hand + Vector((0, 0, 0.06)), 0.045, 0.038, RED),
        torus('cuff', 0.041, 0.012, hand + Vector((0, 0, 0.065)), WHITE, maj=14, mn=5),
        ell('glove', (0.04, 0.03, 0.055), hand + Vector((0, 0, 0.01)), GLOVE, segs=12, rings=8),
        ell('thumb', (0.014, 0.014, 0.025), hand + Vector((0, -0.028, 0.02)), GLOVE, segs=8, rings=6),
    ])

# ---- legs: trousers with knee pads and white stripe, chunky boots
for side in ('L', 'R'):
    th, sh, ft = J['thigh_' + side], J['shin_' + side], J['foot_' + side]
    s = 1 if side == 'L' else -1
    piece('thigh_' + side, [
        limb('thigh', th, sh, 0.07, 0.056, RED),
        tbox('pocket', (0.012, 0.07, 0.08), (th + sh) / 2 + Vector((0.068 * s, 0, 0)), RED, bevel=0.006),
    ])
    piece('shin_' + side, [
        limb('shin', sh, ft + Vector((0, 0, 0.05)), 0.054, 0.046, RED),
        ell('knee', (0.045, 0.03, 0.045), sh + Vector((0, -0.045, 0)), WHITE, segs=10, rings=8),
        tbox('stripeW', (0.012, 0.012, 0.22), (sh + ft) / 2 + Vector((0.05 * s, 0, 0.02)), WHITE, bevel=0.003),
    ])
    piece('foot_' + side, [
        tbox('boot', (0.09, 0.17, 0.09), ft + Vector((0, -0.03, -0.035)), BOOT, bevel=0.025, top=(0.9, 0.75)),
        tbox('sole', (0.095, 0.18, 0.025), ft + Vector((0, -0.03, -0.085)), WHITE, bevel=0.008),
        torus('cuffB', 0.05, 0.012, ft + Vector((0, 0, 0.02)), ORANGE, maj=14, mn=4),
    ])

os.makedirs(MODEL_DIR, exist_ok=True)
save_blend(os.path.join(BLEND_DIR, 'pilot.blend'))
export_glb(os.path.join(MODEL_DIR, 'pilot.glb'))
PARENT = {
    'pelvis': None, 'torso': 'pelvis', 'head': 'torso',
    'upperarm_L': 'torso', 'forearm_L': 'upperarm_L', 'upperarm_R': 'torso', 'forearm_R': 'upperarm_R',
    'thigh_L': 'pelvis', 'shin_L': 'thigh_L', 'foot_L': 'shin_L',
    'thigh_R': 'pelvis', 'shin_R': 'thigh_R', 'foot_R': 'shin_R',
}
import json  # noqa: E402
with open(os.path.join(MODEL_DIR, 'pilot_joints.json'), 'w') as f:
    json.dump({k: {'pos': [round(v.x, 4), round(v.z, 4), round(-v.y, 4)], 'parent': PARENT[k]} for k, v in J.items()}, f, indent=1)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in pieces)
print('pilot pieces', len(pieces), 'triangles', tris, 'height', round(J['head'].z + 0.23, 3))

if '--render' in sys.argv:
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = 24
    s.cycles.device = 'CPU'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5
    sun.rotation_euler = (0.8, 0.2, -0.6); s.collection.objects.link(sun)
    s.render.resolution_x, s.render.resolution_y = 800, 800
    s.render.film_transparent = False
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    s.collection.objects.link(cam)
    s.camera = cam
    for i, (az, nm) in enumerate(((-0.5, 'front'), (2.6, 'back'))):
        r = 2.4
        cam.location = (math.sin(az) * r, -math.cos(az) * r, 0.9)
        d = Vector((0, 0, 0.72)) - cam.location
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        os.makedirs(RENDER_DIR, exist_ok=True)
        s.render.filepath = os.path.join(RENDER_DIR, f'pilot_{nm}.png')
        bpy.ops.render.render(write_still=True)
